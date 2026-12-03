// The three views. Each returns nodes; nothing here saves or changes data.
import * as M from './model.js';
import { h, table, timeChart } from './charts.js';
import { settleFrom } from './quick.js';

export const eur = v => (v < -0.004 ? '−' : '') + '€' + Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const kg = v => (v < -0.004 ? '−' : '') + Math.abs(v).toFixed(2) + ' kg';
export const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
export const cupsText = n => plural(+n.toFixed(1), 'cup');
const eurAxis = (v, d) => (v < 0 ? '−' : '') + '€' + Math.abs(v).toFixed(d);
const ms = d => Date.parse(d + 'T00:00:00Z');
const isOwed = e => e.type === 'cups' && !e.paid_on;
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const spentOn = e => e.type === 'purchase' ? e.paid : e.type === 'expense' ? e.amount : 0;
const receivedFor = e => (e.type === 'cups' && e.paid_on) || e.type === 'income' ? e.amount : 0;
const h1 = t => h('h1', { id: 'h1', tabIndex: -1 }, t);
// The figures behind a chart, folded away, with the caveat that belongs to them.
const numbers = (note, ...a) => h('details', { className: 'quiet-details' }, h('summary', {}, 'Show the numbers'), note && h('p', { className: 'sub' }, note), h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': a[0] }, table(...a)));

export function describe(e) {
  if (e.type === 'cups') return `${e.payer}, ${e.estimate ? `≈ ${Math.round(M.cupsOf(e))} cups, estimated` : cupsText(M.cupsOf(e))}`;
  if (e.type === 'purchase') return `Beans bought, ${+e.kg.toFixed(2)} kg`;
  if (e.type === 'income' && e.payer) return `${e.payer}, other income`;
  return e.type === 'expense' ? e.category : M.NAMES[e.type];
}
function amount(e) {
  if (e.type === 'weigh') return kg(e.kg);
  if (e.type === 'adjust') return (e.kg > 0 ? '+' : '') + kg(e.kg);
  if (isOwed(e)) return eur(e.amount);
  return receivedFor(e) ? '+' + eur(e.amount) : eur(-spentOn(e));
}
const newest = data => data.entries.map((e, i) => [e, i]).sort(([a, i], [b, j]) => { const x = M.entryDate(a), y = M.entryDate(b); return x === y ? j - i : x < y ? 1 : -1; }).map(([e]) => e);
const cupsLeft = (data, stock) => `About ${Math.max(0, Math.round(stock * 1000 / data.settings.dose))} cups`;

// How far back the charts on Money and Beans look.
function period(ctx) {
  return h('div', { className: 'pills', role: 'group', 'aria-label': 'Period' }, [['12', '12 months'], ['all', 'All time']].map(([v, t]) =>
    h('button', { type: 'button', id: 'period_' + v, 'aria-pressed': String(v === ctx.state.range), onclick: () => { ctx.state.range = v; ctx.render(); } }, t)));
}
function from(ctx) {
  if (ctx.state.range === 'all') return '0000-00';
  const [y, m] = ctx.today().slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m - Number(ctx.state.range), 1)).toISOString().slice(0, 7);
}
const showAll = ctx => () => { ctx.state.range = 'all'; ctx.render(); document.getElementById('period_all')?.focus(); };
const nothing = text => h('p', { className: 'empty' }, text);

// "mid-April": a date said the way people plan, not to the day.
function about(iso, today) {
  const d = +iso.slice(8), ym = iso.slice(0, 7), name = M.monthText(ym);
  if (ym >= `${+today.slice(0, 4) + 1}${today.slice(4, 7)}`) return name; // a year or more away: month and year
  return `${d <= 10 ? 'early' : d <= 20 ? 'mid' : 'late'}-${name.replace(/ \d+$/, '')}`;
}
// How long the beans last at this year's pace, on a strip of months from now.
function runwayStrip(data, today, s, sub) {
  const r = M.runway(data, today);
  if (!r.until || s.stock <= 0) return h('p', { className: 'sub' }, s.stock <= 0 ? 'No beans left in the estimate.' : 'Not enough history yet to say how long the beans last.');
  const months = []; for (let m = today.slice(0, 7); months.length < 8 && m <= M.nextMonth(r.until.slice(0, 7)); m = M.nextMonth(m)) months.push(m);
  const span = ms(M.nextMonth(months.at(-1)) + '-01') - ms(months[0] + '-01'), fill = Math.min(1, (ms(r.until) - ms(today)) / span);
  const bar = h('div'); bar.style.width = (fill * 100).toFixed(1) + '%';
  const ticks = h('div', { className: 'ticks', 'aria-hidden': 'true' }, months.map(m => h('span', {}, M.monthShort(m).replace(/ \d+$/, ''))));
  ticks.style.gridTemplateColumns = `repeat(${months.length}, minmax(0, 1fr))`;
  return h('div', { className: 'runway' }, h('div', { className: 'track', 'aria-hidden': 'true' }, bar), ticks,
    h('p', { className: 'sub' }, sub || `${kg(s.stock)} at this year’s pace: ${r.usedKg.toFixed(1)} kg used in the last 12 months, about ${r.perMonth.toFixed(1)} kg a month.`));
}
const who = e => e.type === 'cups' || (e.type === 'income' && e.payer) ? e.payer : e.type === 'expense' ? e.category : e.type === 'purchase' ? 'Beans bought' : M.NAMES[e.type];
// The quieter text of a ledger row, in a few words. The day is the group's heading, so it is not repeated. A note
// says what a cost or a weigh-in was, so it shows there; for cups it waits in the pane, unless a search is on.
// Cups not paid yet are marked by their Mark paid button, so the words are only in the full text.
function what(e, year, withNote) {
  const first = e.type === 'cups' ? `${e.estimate ? `≈ ${Math.round(M.cupsOf(e))} cups` : cupsText(M.cupsOf(e))}, ${M.monthsBrief(e.months, year)}${e.paid_on || !withNote ? '' : ', not paid'}`
    : e.type === 'purchase' ? `${+e.kg.toFixed(2)} kg` : e.type === 'adjust' ? (e.kg < 0 ? 'Used' : 'Added back') : e.type === 'income' && e.payer ? 'Other income' : '';
  return [first, (withNote || e.type !== 'cups') && e.note].filter(Boolean).join(', ');
}
// One row shape for the whole ledger: who or what, a few quieter words, one value on the right.
function row(ctx, e) {
  const on = ctx.editingId() === e.id, year = ctx.today().slice(0, 4), cls = [on && 'on', ctx.state.flash?.has(e.id) && 'flash'].filter(Boolean).join(' ');
  return h('li', { className: cls }, h('a', { href: '#/edit/' + e.id, 'aria-current': on ? 'true' : null }, h('span', { className: 't' }, who(e)), h('span', { className: 'a' }, amount(e)),
    h('span', { className: 'd', title: what(e, year, true) }, what(e, year, !!ctx.state.query.trim()))),
    isOwed(e) && h('button', { type: 'button', className: 'quiet', 'data-pay': e.id, 'aria-label': `Mark paid: ${e.payer}, ${M.monthsText(e.months)}, ${eur(e.amount)}`, onclick: () => ctx.markPaid(e) }, 'Mark paid'));
}
const rows = (ctx, es) => h('ul', { className: 'ledger' }, es.map(e => row(ctx, e)));
const whole = v => (v < -0.5 ? '−' : '') + '€' + Math.round(Math.abs(v)).toLocaleString('en-GB');

// The Ledger: where things stand in one band (the fund, what is not paid and by whom, how long the beans last),
// then the whole book. Clicking the unpaid figure shows those entries; clicking a name starts their payment.
// The entry pane beside the book lives outside the view (see app.js), so it keeps its place when this redraws.
export function overview(ctx) {
  const { data } = ctx.state, today = ctx.today(), s = M.summary(data, today), r = M.runway(data, today);
  const owers = M.owedByPayer(data), first = p => p.split(' ')[0], label = p => owers.filter(([x]) => first(x) === first(p)).length > 1 ? p : first(p), shown = owers.slice(0, 6);
  const band = h('section', { className: 'band', 'aria-label': 'Where things stand' },
    h('div', { className: 'band-fund' }, h('b', { title: eur(s.position) }, whole(s.position)),
      h('a', { href: '#/money' }, 'Coffee fund')),
    h('div', {}, h('h2', { id: 'owedH', tabIndex: -1 }, owers.length ? h('a', { href: '#/?show=owed', title: 'Show what is not paid' }, `${eur(s.owed)} not paid`) : 'Nobody owes anything'),
      owers.length > 0 && h('ul', { className: 'owers' }, shown.map(([p, c]) => h('li', {}, h('button', { type: 'button', title: `Settle up with ${p}`, 'aria-label': `Settle up with ${p}, ${eur(c / 100)}`, onclick: () => settleFrom(ctx, p, c) }, label(p), ' ', (c / 100).toFixed(2)))),
        owers.length > shown.length && h('li', {}, h('a', { href: '#/?show=owed' }, `and ${owers.length - shown.length} more`)))),
    h('div', { className: 'band-beans' }, h('h2', {}, h('a', { href: '#/beans' }, r.until && s.stock > 0 ? `Beans until ${about(r.until, today)}` : 'Beans')),
      runwayStrip(data, today, s, s.stock > 0 && r.until ? `${s.stock.toFixed(1)} kg, about ${Math.max(0, Math.round(s.stock * 1000 / data.settings.dose))} cups` : null)));
  return [h('h1', { id: 'h1', tabIndex: -1, className: 'sr' }, 'Ledger'), band, book(ctx)];
}

const FILTERS = { all: 'All', owed: 'Not paid', cups: 'Cups', purchase: 'Beans', expense: 'Costs', income: 'Income', weigh: 'Weigh-ins', adjust: 'Known use', spending: 'All spending' };
const keep = (f, e) => f === 'all' || (f === 'owed' ? isOwed(e) : f === 'spending' ? ['purchase', 'expense'].includes(e.type) : e.type === f);
export const isFilter = f => Object.hasOwn(FILTERS, f);
const FIRST = 30;
const CLOSE = 0.3; // kg

// The kinds in the Kind menu. The other filters ("owed", "spending") come from links and the Not paid switch.
const KINDS = { all: 'All kinds', cups: 'Cups', purchase: 'Beans', expense: 'Costs', income: 'Income', weigh: 'Weigh-ins', adjust: 'Known use' };

// Every entry, newest day first. Cups not paid yet sit at the end of the month they were drunk, with a Mark paid
// button; the band above names who owes. Search, the Not paid switch and the Kind menu narrow the list.
function book(ctx) {
  const { state } = ctx, out = h('div', { className: 'days' }), pills = h('div', { className: 'pills', role: 'group', 'aria-label': 'Show' }), count = h('p', { className: 'sub', role: 'status' });
  if (!state.data.entries.length) return h('section', { className: 'book' }, nothing('No entries yet. Add the first payment or tally.'));
  const year = ctx.today().slice(0, 4), dayHead = d => `${+d.slice(8)} ${d.slice(0, 4) === year ? M.monthText(d.slice(0, 7)).replace(/ \d+$/, '') : M.monthText(d.slice(0, 7))}`;
  let timer, menu = false, drawing = false;
  const at = id => document.getElementById(id)?.focus();
  const draw = wait => {
    const narrowed = state.filter !== 'all' || !!state.query.trim();
    const es = newest(state.data).filter(e => keep(state.filter, e) && M.matches(e, state.query));
    // Unless asked for more, only the newest entries are drawn; trim() then keeps as many as fit the window.
    const open = narrowed || state.more, some = open ? es : es.slice(0, FIRST), days = new Map(), whole = new Map();
    for (const e of some) { const k = M.entryDate(e); days.set(k, [...(days.get(k) || []), e]); }
    // A day's totals count the whole day, also when only part of it is shown.
    for (const e of es) { const k = M.entryDate(e); if (days.has(k)) whole.set(k, [...(whole.get(k) || []), e]); }
    const totals = (a, words) => [[sum(a, receivedFor), words[0]], [sum(a, spentOn), words[1]]].filter(([v]) => v > 0);
    const owing = a => sum(a.filter(isOwed), e => e.amount), owes = owing(es);
    const text = !narrowed ? '' : [es.length === 1 ? '1 entry' : es.length + ' entries', ...(state.filter === 'cups' ? [cupsText(sum(es, M.cupsOf))] : []), ...totals(es, ['received', 'spent']).map(([v, w]) => `${eur(v)} ${w}`), ...(owes ? [eur(owes) + ' not paid'] : [])].join(', ');
    clearTimeout(timer); timer = setTimeout(() => { count.textContent = text; count.hidden = !text; }, wait ? 400 : 0);
    const kind = !['all', 'owed'].includes(state.filter), set = (v, back) => { menu = false; ctx.setFilter(v); draw(); at(back); };
    drawing = true;
    pills.replaceChildren(
      h('button', { type: 'button', id: 'show_owed', 'aria-pressed': String(state.filter === 'owed'), onclick: () => set(state.filter === 'owed' ? 'all' : 'owed', 'show_owed') }, 'Not paid'),
      h('span', { className: 'menuwrap', onfocusout: ev => { if (menu && !drawing && !ev.currentTarget.contains(ev.relatedTarget)) { menu = false; draw(); } },
        onkeydown: ev => { if (ev.key === 'Escape' && menu) { menu = false; draw(); at('show_kind'); } } },
        h('button', { type: 'button', id: 'show_kind', className: 'drop', 'aria-pressed': String(kind), 'aria-expanded': String(menu), 'aria-haspopup': 'true',
          onclick: () => { menu = !menu; draw(); if (menu) pills.querySelector('.qb-menu [aria-pressed=true], .qb-menu button')?.focus(); else at('show_kind'); } }, kind ? FILTERS[state.filter] : 'Kind'),
        menu && h('div', { className: 'qb-menu', role: 'group', 'aria-label': 'Kind of entry' }, Object.entries(KINDS).map(([v, t]) =>
          h('button', { type: 'button', 'aria-pressed': String(v === 'all' ? !kind : state.filter === v), onclick: () => set(v, 'show_kind') }, t)))));
    drawing = false;
    const day = (title, right, list) => h('section', { className: 'day' }, h('div', { className: 'head' }, h('h2', {}, title), h('span', { className: 'sub' }, right)), rows(ctx, list));
    out.replaceChildren(...[...days].map(([d, a]) => day(dayHead(d), [...totals(whole.get(d), ['in', 'out']).map(([v, w]) => `${w} ${eur(v)}`), ...(owing(whole.get(d)) ? [`not paid ${eur(owing(whole.get(d)))}`] : [])].join(', '), a)),
      ...(!open && es.length > 3 ? [h('button', { type: 'button', className: 'link', id: 'older', onclick: () => { const from = out.querySelectorAll('.ledger>li:not([hidden])').length; state.more = true; draw(); out.querySelectorAll('.ledger a')[from]?.focus({ preventScroll: true }); } }, `Show all ${state.data.entries.length} entries`)] : []),
      ...(es.length ? [] : [h('div', { className: 'empty' }, h('p', {}, 'No entries match.'), h('button', { type: 'button', className: 'link', onclick: () => { state.query = q.value = ''; ctx.setFilter('all'); draw(); q.focus(); } }, 'Clear search and filter'))]));
    if (out.isConnected) trim(); else queueMicrotask(trim);
  };
  // Opened plain, the Ledger is one page: entries that would not fit the window wait behind "Show all".
  function trim() {
    if (!out.isConnected || state.more || state.filter !== 'all' || state.query.trim()) return;
    // Down to the foot of the window, or of the entry pane beside the list where that reaches further.
    const rows = [...out.querySelectorAll('.ledger>li')], pane = document.getElementById('pane').getBoundingClientRect();
    const limit = Math.max(innerHeight - 170, pane.height ? pane.bottom + scrollY - 56 : 0);
    // A row that was just saved is never left behind "Show all".
    const keep = Math.max(rows.filter(li => li.getBoundingClientRect().bottom + scrollY <= limit).length, Math.min(3, rows.length), rows.findLastIndex(li => li.classList.contains('flash')) + 1);
    rows.forEach((li, i) => { li.hidden = i >= keep; });
    for (const d of out.querySelectorAll('.day')) d.hidden = !d.querySelector('li:not([hidden])');
    const more = document.getElementById('older');
    if (more) more.hidden = keep === state.data.entries.length;
  }
  const q = h('input', { id: 'q', type: 'search', autocomplete: 'off', placeholder: 'Search', title: 'Search names, notes, amounts and months', 'aria-label': 'Search the ledger', value: state.query, oninput: () => { state.query = q.value; draw(true); } });
  draw();
  return h('section', { className: 'book', 'aria-label': 'All entries' }, h('div', { className: 'find' }, q, pills), count, out);
}

// Money on one screen. It opens with one sentence on where the fund stands and what it is made of; then the
// result over time and who drank it on the left, and how it all adds up on the right. Sections without boxes.
export function money(ctx) {
  const { data } = ctx.state, f = from(ctx), title = h('h1', { id: 'h1', tabIndex: -1, className: 'sr' }, 'Money');
  if (!data.entries.length) return [title, nothing('Nothing recorded yet.')];
  const s = M.summary(data, ctx.today()), res = M.resultSeries(data).filter(x => x.month >= f);
  const step = (k, v, cls) => h('div', { className: cls || '' }, h('dt', {}, k), h('dd', {}, eur(v)));
  const spent = [['Beans', s.spentBeans], ...Object.entries(s.cat)].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const lead = h('section', { className: 'lead' }, h('h2', {}, `The coffee fund is ${eur(Math.abs(s.position))} ${s.position < 0 ? 'behind' : 'ahead'}`),
    h('p', { className: 'sub' }, `Cash of ${eur(s.cash)}, plus ${eur(s.owed)} not paid yet, plus beans left worth ${eur(s.stock * s.avg)}.`));
  const right = (...a) => h('span', { className: 'sub' }, ...a), big = (v, after) => [h('b', {}, v), ' ', after];
  const running = h('section', { className: 'stack' },
    h('div', { className: 'head' }, h('h2', {}, 'Running result'), h('div', { className: 'head-r' }, res.length > 0 && right(...big(eur(res.at(-1).total), 'now')), period(ctx))),
    timeChart(res.map(x => ({ t: ms(x.month + '-01'), y: x.total, read: `${M.monthText(x.month)}: ${eur(x.total)}, ${x.change >= 0 ? '+' : ''}${eur(x.change)} that month` })),
      { title: res.length ? `Running result, ${M.monthText(res[0].month)} to ${M.monthText(res.at(-1).month)}, now ${eur(res.at(-1).total)}` : '', fmt: eurAxis, onAll: showAll(ctx),
        rest: 'Earned on recorded cups, by month. Above zero is ahead.' }),
    res.length > 0 && numbers('Uses the average price of all beans bought, so a new purchase can shift earlier months. Leaves out unrecorded coffee and other income.',
      'Running result by month', ['Month', 'Change', 'Total'], res.map(x => [M.monthShort(x.month), eur(x.change), eur(x.total)]).reverse()));
  const adds = h('section', { className: 'stack', id: 'adds' }, h('div', { className: 'head' }, h('h2', {}, 'How that adds up'), right('All time')),
    h('dl', { className: 'steps' }, step('Cups, including unpaid', s.cupMoney), step('Beans in those cups', -s.beanCost), Object.entries(s.cat).map(([k, v]) => step(k, -v)), step('Earned on recorded cups', s.beforeOwn, 'total'),
      step('Unrecorded coffee and known use', s.unrecordedCost), step('Other income', s.income), step('Coffee fund now', s.position, 'total fund')),
    spent.length > 0 && h('p', { className: 'sub' }, `Spent so far: ${spent.map(([k, v]) => `${eur(v)} on ${k === 'Other' ? 'other things' : k.toLowerCase()}`).join(', ')}.`),
    h('div', { className: 'actions' }, h('a', { className: 'more', href: '#/?show=spending' }, 'See all spending'), h('a', { className: 'more', href: '#/add/expense' }, 'Add a cost')));
  return [title, lead, h('div', { className: 'cols money-cols' }, h('div', { className: 'col' }, running, cupsGrid(ctx, f)), h('div', { className: 'col' }, adds))];
}
// Cups per person over the last six months of the period, darker for more. Estimated cups, such as a lump sum for
// coffee nobody wrote down, are one dashed span over their months with their total, not made-up monthly numbers.
function cupsGrid(ctx, f) {
  const data = ctx.state.data, by = M.cupsByPayerMonth(data);
  const months = [...new Set(Object.values(by).flatMap(o => Object.keys(o)))].filter(m => m >= f).sort().slice(-6), spans = M.estimateSpans(data, months);
  const total = p => sum(months, m => by[p]?.[m] || 0), people = Object.keys(by).filter(p => total(p)).sort((a, b) => total(b) - total(a));
  const max = Math.max(1, ...people.flatMap(p => months.filter(m => !spans[p]?.months.includes(m)).map(m => by[p]?.[m] || 0)));
  const heat = v => { const c = h('td', {}, v ? String(Math.round(v)) : ''); if (v) c.style.background = `rgb(var(--heat) / ${(0.14 + v / max * 0.6).toFixed(2)})`; return c; };
  const span = s => h('td', { className: 'est', colSpan: s.months.length, title: `An estimate spread over ${M.monthsText(s.months)}, not counted month by month` }, `≈ ${Math.round(s.cups)} cups, estimated`);
  const cells = p => months.map(m => !spans[p]?.months.includes(m) ? heat(by[p]?.[m] || 0) : m === spans[p].months[0] ? span(spans[p]) : null);
  return h('section', { className: 'stack' }, h('div', { className: 'head' }, h('h2', {}, 'Cups by person and month'), h('span', { className: 'sub' }, 'By the month drunk')),
    months.length ? h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': 'Cups by person and month' },
      h('table', { className: 'heat' }, h('caption', { className: 'sr' }, 'Cups by person and month, by the month drunk'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Who'), months.map(m => h('th', { scope: 'col' }, M.monthShort(m).replace(/ \d+$/, ''))))),
        h('tbody', {}, people.map(p => h('tr', {}, h('th', { scope: 'row' }, p), cells(p))))))
      : h('p', {}, 'Nothing in this period. ', h('button', { type: 'button', className: 'link', onclick: showAll(ctx) }, 'Show all time')));
}
// Beans on one screen, laid out like Money. It opens with one sentence on how long the beans last. On the left the
// stock over time, continued as a dashed line to the day it runs out at this year's pace; on the right how the
// weigh-ins compare with recorded use, and what the beans cost. Sections without boxes.
export function beans(ctx) {
  const { data } = ctx.state, f = from(ctx), today = ctx.today(), title = h('h1', { id: 'h1', tabIndex: -1, className: 'sr' }, 'Beans');
  const s = M.summary(data, today), st = M.stockSeries(data, today), add = (t, kind) => h('a', { className: 'more', href: '#/add/' + kind }, t);
  if (!st.points.length) return [title, h('div', { className: 'empty' }, h('p', {}, 'Nothing recorded yet.'), add('Add beans bought', 'purchase'))];
  const inR = d => d.slice(0, 7) >= f, pts = st.points.filter(p => p.date <= today && inR(p.date)), gaps = st.gaps.filter(g => inR(g.to)).reverse();
  const cups = x => Math.round(x * 1000 / data.settings.dose), weighs = data.entries.filter(e => e.type === 'weigh').length, g = gaps[0];
  const span = g => { const t = d => M.dayText(d).replace(' ', ' '); return `${g.from.slice(0, 4) === g.to.slice(0, 4) ? t(g.from).slice(0, -5) : t(g.from)} – ${t(g.to)}`; };
  // Scales and half-empty bags are not exact: up to CLOSE kg either way counts as matching.
  const verdict = g && `Between ${M.dayText(g.from)} and ${M.dayText(g.to)}, ` + (Math.abs(g.unrecorded) < CLOSE ? 'use matches what was recorded.' : g.unrecorded > 0
    ? `${kg(g.unrecorded)} more was used than recorded, about ${cups(g.unrecorded)} cups.` : `${kg(-g.unrecorded)} less was used than recorded. Check the weigh-ins.`);
  const rw = M.runway(data, today), all = M.purchases(data), lastP = all.at(-1), before = all.slice(-3, -1).reverse();
  const lead = h('section', { className: 'lead' },
    h('h2', {}, s.stock <= 0 ? 'No beans left in the estimate' : rw.until ? `Beans last until about ${about(rw.until, today)}` : `${kg(s.stock)} of beans in stock`),
    h('p', { className: 'sub' }, (s.stock < 0 ? 'Below zero: a purchase or weigh-in is missing. '
      : [`${kg(s.stock)} now, ${cupsLeft(data, s.stock).toLowerCase()}`, rw.until && s.stock > 0 && `at this year’s pace of ${rw.perMonth.toFixed(1)} kg a month`].filter(Boolean).join(', ') + '. ')
      + (s.lastWeigh ? `Weighed ${M.dayText(s.lastWeigh.date)}.` : 'Never weighed.')),
    h('div', { className: 'actions' }, add('Add a weigh-in', 'weigh'), add('Add beans bought', 'purchase')));
  // The forecast is drawn only from today's point, and only when the end is near enough to read on the chart.
  const lastB = pts.findLast(p => p.bought), lastW = pts.findLast(p => p.weighed), now = pts.at(-1);
  const fc = rw.until && s.stock > 0 && now?.date === today && ms(rw.until) - ms(today) < 550 * 864e5 ? { t: ms(rw.until), y: 0 } : null;
  const stock = h('section', { className: 'stack tall' },
    h('div', { className: 'head' }, h('h2', {}, 'Beans in stock'), period(ctx)),
    timeChart(pts.map(p => ({ t: ms(p.date), y: p.kg, dot: p.weighed ? 2 : p.bought ? 1 : 0, tag: [p === lastB && 'bought', p === lastW && 'weighed'].filter(Boolean).join(', '),
      read: `${M.dayText(p.date)}: ${kg(p.kg)}${p.bought ? `, bought ${+p.bought.toFixed(2)} kg` : ''}${p.weighed ? ', weighed' : ''}` })),
      { title: pts.length ? `Beans in stock, ${M.dayText(pts[0].date)} to ${M.dayText(now.date)}, now ${kg(now.kg)}${fc ? `, predicted to run out about ${about(rw.until, today)}` : ''}` : '',
        fmt: (v, d) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + ' kg', onAll: showAll(ctx), forecast: fc,
        rest: now && fc ? `${M.dayText(now.date)}: ${kg(now.kg)}. Dashed: empty about ${about(rw.until, today)} at this year’s pace.` : undefined }),
    pts.length > 0 && numbers('An estimate, counted by the month drunk. Below zero means something was recorded late or miscounted.',
      'Beans in stock', ['Date', 'kg'], pts.filter((p, i) => p.weighed || p.bought || p.date.endsWith('-01') || i === pts.length - 1).map(p => [M.dayText(p.date) + (p.weighed ? ', weighed' : p.bought ? ', bought' : ''), p.kg.toFixed(2)]).reverse()));
  const against = h('section', { className: 'stack' }, h('h2', {}, 'Weigh-ins against recorded use'),
    gaps.length ? [h('p', {}, verdict), h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': 'Weigh-ins against recorded use' }, table('Weigh-ins against recorded use', ['Period', 'Recorded', 'Not recorded', 'Cups'], gaps.map(g => [span(g), kg(g.recorded), kg(g.unrecorded), String(cups(g.unrecorded))]))),
      h('p', { className: 'sub' }, 'Not recorded means your own cups, cups not written down, and spills, together.')]
      : weighs < 2 ? h('p', { className: 'sub' }, 'Two weigh-ins are needed to compare them with recorded use.')
        : h('p', {}, 'No pair of weigh-ins in this period. ', h('button', { type: 'button', className: 'link', onclick: showAll(ctx) }, 'Show all time')));
  // Three purchases do not need a chart: the last price as a sentence, the two before it, and every purchase on request.
  const price = h('section', { className: 'stack' }, h('h2', {}, 'Price per kg'),
    !lastP ? h('p', { className: 'sub' }, 'No beans bought yet.') : [
      h('p', {}, `The last beans cost ${eur(lastP.perKg)} per kg: ${+lastP.kg.toFixed(2)} kg for ${eur(lastP.paid)} on ${M.dayText(lastP.date)}${lastP.listPerKg > lastP.perKg + .005 ? `, ${eur(lastP.listPerKg)} before discount` : ''}.`),
      before.length > 0 && h('p', { className: 'sub' }, `Before that: ${before.map(p => `${eur(p.perKg)} on ${M.dayText(p.date)}`).join(', ')}.`),
      numbers(null, 'Price per kg by purchase', ['Date', 'kg', 'Paid', 'Per kg', 'Before discount', 'Note'], all.map(p => [M.dayText(p.date), String(+p.kg.toFixed(2)), eur(p.paid), eur(p.perKg), eur(p.listPerKg), p.note]).reverse())]);
  return [title, lead, h('div', { className: 'cols money-cols' }, h('div', { className: 'col' }, stock), h('div', { className: 'col' }, against, price))];
}
