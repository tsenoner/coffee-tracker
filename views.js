// The four views. Each returns nodes; nothing here saves or changes data.
import * as M from './model.js';
import { h, table, timeChart } from './charts.js';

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
const head = (title, ...right) => h('div', { className: 'head' }, h('h2', {}, title), ...right);
const numbers = (...a) => h('details', {}, h('summary', {}, 'Show the numbers'), h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': a[0] }, table(...a)));

export function describe(e) {
  if (e.type === 'cups') return `${e.payer}, ${cupsText(M.cupsOf(e))}`;
  if (e.type === 'purchase') return `Beans bought, ${+e.kg.toFixed(2)} kg`;
  return e.type === 'expense' ? e.category : M.NAMES[e.type];
}
function details(e) {
  const parts = e.type === 'cups' ? [M.monthsText(e.months), e.paid_on ? 'paid ' + M.dayText(e.paid_on) : 'not paid'] : [M.dayText(e.date)];
  if (e.discount) parts.push(eur(e.discount) + ' discount');
  if (e.note) parts.push(e.note);
  return parts.join(', ');
}
function amount(e) {
  if (e.type === 'weigh') return kg(e.kg);
  if (e.type === 'adjust') return (e.kg > 0 ? '+' : '') + kg(e.kg);
  if (isOwed(e)) return eur(e.amount);
  return receivedFor(e) ? '+' + eur(e.amount) : eur(-spentOn(e));
}
function row(ctx, e) {
  return h('li', {}, h('a', { href: '#/edit/' + e.id }, h('span', { className: 't' }, describe(e)), h('span', { className: 'a' }, amount(e)), h('span', { className: 'd' }, details(e))),
    isOwed(e) && h('button', { type: 'button', className: 'quiet', 'data-pay': e.id, 'aria-label': `Mark paid: ${e.payer}, ${M.monthsText(e.months)}, ${eur(e.amount)}`, onclick: () => ctx.markPaid(e) }, 'Mark paid'));
}
const list = (ctx, es) => h('ul', { className: 'list' }, es.map(e => row(ctx, e)));
const newest = data => data.entries.map((e, i) => [e, i]).sort(([a, i], [b, j]) => { const x = M.entryDate(a), y = M.entryDate(b); return x === y ? j - i : x < y ? 1 : -1; }).map(([e]) => e);
const owedList = data => data.entries.filter(isOwed).sort((a, b) => a.months.at(-1) < b.months.at(-1) ? -1 : 1);
const cupsLeft = (data, stock) => `About ${Math.max(0, Math.round(stock * 1000 / data.settings.dose))} cups`;

function period(ctx) {
  const opts = { all: 'All time', 12: 'Last 12 months', 24: 'Last 24 months' };
  const sel = h('select', { id: 'period', onchange: ev => { ctx.state.range = ev.target.value; ctx.render(); } }, Object.entries(opts).map(([v, t]) => h('option', { value: v, selected: v === ctx.state.range }, t)));
  return h('div', { className: 'period' }, h('label', { htmlFor: 'period' }, 'Period'), sel);
}
function from(ctx) {
  if (ctx.state.range === 'all') return '0000-00';
  const [y, m] = ctx.today().slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(y, m - Number(ctx.state.range), 1)).toISOString().slice(0, 7);
}
const showAll = ctx => () => { ctx.state.range = 'all'; ctx.render(); document.getElementById('period')?.focus(); };
const nothing = text => h('p', { className: 'empty' }, text);

export function overview(ctx) {
  const { data } = ctx.state;
  if (!data.entries.length) return [h1('Overview'), h('div', { className: 'empty' }, h('p', {}, 'No entries yet.'), h('a', { className: 'more', href: '#/add' }, 'Add the first entry'))];
  const s = M.summary(data, ctx.today()), owed = owedList(data), up = s.beforeOwn, even = Math.abs(up) < 0.5;
  const latest = newest(data).filter(e => !isOwed(e)).slice(0, 4);
  return [h1('Overview'),
    h('div', { className: 'top' },
      h('section', { className: 'hero', 'aria-label': 'Result' },
        h('p', {}, h('span', { className: 'say' }, even ? 'The coffee fund is breaking even' : `The coffee fund is ${up > 0 ? 'ahead' : 'behind'} by `), h('b', {}, even ? eur(up) : eur(Math.abs(up)))),
        h('p', { className: 'sub' }, 'Earned on recorded cups, all time. Before unrecorded coffee.'),
        h('a', { className: 'more', href: '#/money' }, 'How that adds up')),
      h('a', { className: 'tile', href: '#/money' }, h('span', {}, 'Cash'), h('b', {}, eur(s.cash)), h('span', { className: 'sub' }, 'Paid in minus spent, all time')),
      h('a', { className: 'tile', href: '#/beans' }, h('span', {}, 'Beans left'), h('b', {}, kg(s.stock)),
        h('span', { className: 'sub' }, s.stock < 0 ? 'Below zero: a purchase or weigh-in is missing.' : `Estimate. ${cupsLeft(data, s.stock)}, ${s.lastWeigh ? 'weighed ' + M.dayText(s.lastWeigh.date) : 'never weighed'}`))),
    h('div', { className: 'two' },
      h('section', { className: 'stack' }, h('div', { className: 'head' }, h('h2', { id: 'owedH', tabIndex: -1 }, 'Still owed'), owed.length > 0 && h('span', { className: 'num' }, eur(s.owed))),
        owed.length ? list(ctx, owed.slice(0, 5)) : nothing('Nobody owes anything.'),
        owed.length > 5 && h('a', { className: 'more', href: '#/entries?show=owed' }, `All ${owed.length} owed`)),
      h('section', { className: 'stack' }, head('Latest', h('a', { className: 'more', href: '#/entries' }, 'All entries')), list(ctx, latest)))];
}

export function money(ctx) {
  const { data } = ctx.state, f = from(ctx);
  if (!data.entries.length) return [h1('Money'), nothing('Nothing recorded yet.')];
  const s = M.summary(data, ctx.today()), res = M.resultSeries(data).filter(x => x.month >= f);
  const step = (k, v, total) => h('div', { className: total ? 'total' : '' }, h('dt', {}, k), h('dd', {}, eur(v)));
  const spent = [['Beans', s.spentBeans], ...Object.entries(s.cat)].sort((a, b) => b[1] - a[1]), max = Math.max(...spent.map(x => x[1]), 0.01);
  const bar = v => { const d = h('div'); d.style.width = (v / max * 100).toFixed(1) + '%'; return h('div', { className: 'track', 'aria-hidden': 'true' }, v > 0 && d); };
  const all = h('span', { className: 'sub' }, 'All time');
  return [h1('Money'),
    h('div', { className: 'two' },
      h('section', { className: 'surface stack', id: 'adds' }, head('How that adds up', all),
        h('dl', { className: 'steps' }, step('Cups, including unpaid', s.cupMoney), step('Beans in those cups', -s.beanCost), Object.entries(s.cat).map(([k, v]) => step(k, -v)), step('Earned on recorded cups', s.beforeOwn, true),
          step('Unrecorded coffee and known use', s.unrecordedCost), step('Other income', s.income), step('Position now', s.position, true)),
        h('p', { className: 'sub' }, 'Position is cash, plus money owed, plus beans left at cost.')),
      h('section', { className: 'surface stack' }, head('Spending', all.cloneNode(true)),
        h('ul', { className: 'spend' }, spent.map(([k, v]) => h('li', {}, h('span', {}, k), h('span', {}, eur(v)), bar(v))), h('li', { className: 'total' }, h('span', {}, 'Total'), h('span', {}, eur(s.spentBeans + s.expenses)))),
        h('div', { className: 'actions' }, h('a', { className: 'more', href: '#/entries?show=spending' }, 'See all spending'), h('a', { className: 'more', href: '#/add/expense' }, 'Add a cost')))),
    h('div', { className: 'head' }, h('h2', {}, 'Over time'), period(ctx)),
    h('section', { className: 'surface stack' }, h('h3', {}, 'Running result'),
      timeChart(res.map(x => ({ t: ms(x.month + '-01'), y: x.total, read: `${M.monthText(x.month)}: ${eur(x.total)}, ${x.change >= 0 ? '+' : ''}${eur(x.change)} that month` })),
        { title: res.length ? `Running result, ${M.monthText(res[0].month)} to ${M.monthText(res.at(-1).month)}, now ${eur(res.at(-1).total)}` : '', fmt: eurAxis, onAll: showAll(ctx) }),
      h('p', { className: 'sub' }, 'Uses the average price of all beans bought, so a new purchase can shift earlier months. Leaves out unrecorded coffee and other income.'),
      res.length > 0 && numbers('Running result by month', ['Month', 'Change', 'Total'], res.map(x => [M.monthShort(x.month), eur(x.change), eur(x.total)]).reverse())),
    cupsTable(ctx, f)];
}
function cupsTable(ctx, f) {
  const by = M.cupsByPayerMonth(ctx.state.data), months = [...new Set(Object.values(by).flatMap(o => Object.keys(o)))].filter(m => m >= f).sort().reverse();
  const total = p => sum(months, m => by[p][m] || 0), payers = Object.keys(by).filter(p => total(p)).sort((a, b) => total(b) - total(a));
  const max = Math.max(1, ...payers.flatMap(p => months.map(m => by[p][m] || 0))), n = v => v ? String(Math.round(v)) : '';
  const cell = v => { const s = h('td', {}, n(v)); if (v) s.style.background = `color-mix(in srgb, var(--s1) ${Math.round(4 + v / max * 21)}%, var(--surface))`; return s; };
  const short = M.shortNames(payers), col = p => h('th', { scope: 'col' }, short[p] === p ? p : [h('abbr', { title: p, 'aria-hidden': 'true' }, short[p]), h('span', { className: 'sr' }, p)]);
  const body = h('tbody'), LIMIT = 12;
  const fill = k => body.replaceChildren(...months.slice(0, k).map(m => h('tr', {}, h('th', { scope: 'row' }, M.monthShort(m)), payers.map(p => cell(by[p][m])), h('td', {}, n(sum(payers, p => by[p][m] || 0))))));
  fill(LIMIT);
  const more = months.length > LIMIT && h('button', { type: 'button', className: 'link', onclick: ev => { fill(months.length); ev.target.remove(); body.rows[LIMIT].cells[0].tabIndex = -1; body.rows[LIMIT].cells[0].focus(); } }, `Show all ${months.length} months`);
  return h('section', { className: 'surface stack' }, h('h3', {}, 'Cups by payer and month'),
    months.length ? h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': 'Cups by payer and month' }, h('table', { className: 'grid-months' }, h('caption', { className: 'sr' }, 'Cups by payer and month, by the month drunk'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Month'), payers.map(col), h('th', { scope: 'col' }, 'Total'))), body,
      h('tfoot', {}, h('tr', { className: 'total' }, h('th', { scope: 'row' }, 'Total'), payers.map(p => h('td', {}, n(total(p)))), h('td', {}, n(sum(payers, total)))))))
      : h('p', {}, 'Nothing in this period. ', h('button', { type: 'button', className: 'link', onclick: showAll(ctx) }, 'Show all time')),
    more);
}

export function beans(ctx) {
  const { data } = ctx.state, f = from(ctx), today = ctx.today();
  const s = M.summary(data, today), st = M.stockSeries(data, today), addWeigh = t => h('a', { className: 'more', href: '#/add/weigh' }, t);
  if (!st.points.length) return [h1('Beans'), h('div', { className: 'empty' }, h('p', {}, 'Nothing recorded yet.'), h('a', { className: 'more', href: '#/add/purchase' }, 'Add beans bought'))];
  const inR = d => d.slice(0, 7) >= f, pts = st.points.filter(p => p.date <= today && inR(p.date)), gaps = st.gaps.filter(g => inR(g.to)).reverse(), pu = M.purchases(data).filter(p => inR(p.date));
  const cups = x => Math.round(x * 1000 / data.settings.dose), weighs = data.entries.filter(e => e.type === 'weigh').length, g = gaps[0];
  const span = g => { const t = d => M.dayText(d).replace(' ', '\u00a0'); return `${g.from.slice(0, 4) === g.to.slice(0, 4) ? t(g.from).slice(0, -5) : t(g.from)} – ${t(g.to)}`; };
  const verdict = g && `Between ${M.dayText(g.from)} and ${M.dayText(g.to)}, ` + (Math.abs(g.unrecorded) < 0.05 ? 'use matches what was recorded.' : g.unrecorded > 0
    ? `${kg(g.unrecorded)} more was used than recorded, about ${cups(g.unrecorded)} cups.` : `${kg(-g.unrecorded)} less was used than recorded. Check the weigh-ins.`);
  const priceRead = p => `${M.dayText(p.date)}: ${eur(p.perKg)} per kg${p.listPerKg > p.perKg + .005 ? ` (${eur(p.listPerKg)} before discount)` : ''}, ${+p.kg.toFixed(2)} kg for ${eur(p.paid)}${p.note ? ', ' + p.note : ''}`;
  return [h1('Beans'),
    h('div', { className: 'head' }, h('div', {}, h('h2', {}, kg(s.stock) + ' left (estimate)'),
      h('p', { className: 'sub' }, s.stock < 0 ? 'Below zero: a purchase or weigh-in is missing.' : `${cupsLeft(data, s.stock)}. ${s.lastWeigh ? `Weighed ${M.dayText(s.lastWeigh.date)}.` : 'Never weighed.'}`), h('p', {}, addWeigh('Add a weigh-in'))), period(ctx)),
    h('section', { className: 'surface stack' }, h('div', { className: 'head' }, h('h3', {}, 'Beans in stock'), h('div', { className: 'legend' }, pts.some(p => p.bought) && h('span', { className: 'bought' }, 'bought'), pts.some(p => p.weighed) && h('span', { className: 'weighed' }, 'weighed'))),
      timeChart(pts.map(p => ({ t: ms(p.date), y: p.kg, dot: p.weighed ? 2 : p.bought ? 1 : 0, read: `${M.dayText(p.date)}: ${kg(p.kg)}${p.bought ? `, bought ${+p.bought.toFixed(2)} kg` : ''}${p.weighed ? ', weighed' : ''}` })),
        { title: pts.length ? `Beans in stock, ${M.dayText(pts[0].date)} to ${M.dayText(pts.at(-1).date)}, now ${kg(pts.at(-1).kg)}` : '', fmt: (v, d) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + ' kg', onAll: showAll(ctx) }),
      h('p', { className: 'sub' }, 'Estimate by month drunk. Below zero means something was recorded late or miscounted.'),
      pts.length > 0 && numbers('Beans in stock', ['Date', 'kg'], pts.filter((p, i) => p.weighed || p.bought || p.date.endsWith('-01') || i === pts.length - 1).map(p => [M.dayText(p.date) + (p.weighed ? ', weighed' : p.bought ? ', bought' : ''), p.kg.toFixed(2)]).reverse())),
    h('div', { className: 'two' },
      h('section', { className: 'surface stack' }, h('h3', {}, 'Weigh-ins against recorded use'),
        gaps.length ? [h('p', {}, verdict), h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': 'Weigh-ins against recorded use' }, table('Weigh-ins against recorded use', ['Period', 'Recorded', 'Not recorded', 'Cups'], gaps.map(g => [span(g), kg(g.recorded), kg(g.unrecorded), String(cups(g.unrecorded))]))),
          h('p', { className: 'sub' }, 'Not recorded means your own cups, cups not written down, and spills, together.')]
          : weighs < 2 ? [h('p', {}, 'Add two weigh-ins to compare them with recorded use.'), addWeigh('Add a weigh-in')]
            : h('p', {}, 'No pair of weigh-ins in this period. ', h('button', { type: 'button', className: 'link', onclick: showAll(ctx) }, 'Show all time'))),
      h('section', { className: 'surface stack' }, h('h3', {}, 'Price per kg'),
        !M.purchases(data).length ? h('p', {}, 'No beans bought yet.') : timeChart(pu.map(p => ({ t: ms(p.date), y: p.perKg, dot: 1, read: priceRead(p) })), { title: pu.length ? `Price per kg of ${plural(pu.length, 'purchase')}, latest ${eur(pu.at(-1).perKg)}` : '', fmt: eurAxis, line: false, onAll: showAll(ctx) }),
        pu.length > 0 && numbers('Price per kg by purchase', ['Date', 'kg', 'Paid', 'Per kg', 'Before discount', 'Note'], pu.map(p => [M.dayText(p.date), String(+p.kg.toFixed(2)), eur(p.paid), eur(p.perKg), eur(p.listPerKg), p.note]).reverse())))];
}

const FILTERS = { all: 'All entries', owed: 'Still owed', spending: 'All spending', ...M.NAMES };
const keep = (f, e) => f === 'all' || (f === 'owed' ? isOwed(e) : f === 'spending' ? ['purchase', 'expense'].includes(e.type) : e.type === f);
export const isFilter = f => Object.hasOwn(FILTERS, f);

export function entries(ctx) {
  const { state } = ctx, out = h('div', { className: 'entries' }), count = h('p', { className: 'sub', role: 'status' });
  if (!state.data.entries.length) return [h1('Entries'), nothing('Nothing recorded yet.')];
  let timer;
  const draw = wait => {
    const es = newest(state.data).filter(e => keep(state.filter, e) && M.matches(e, state.query)), owed = owedList(state.data).filter(e => es.includes(e)), groups = new Map();
    for (const e of es) if (!isOwed(e)) { const k = M.entryDate(e).slice(0, 7); groups.set(k, [...(groups.get(k) || []), e]); }
    const totals = (a, words) => [[sum(a, receivedFor), words[0]], [sum(a, spentOn), words[1]]].filter(([v]) => v > 0);
    const n = es.filter(e => e.type === 'cups'), owes = sum(es.filter(isOwed), e => e.amount);
    const text = [es.length === 1 ? '1 entry' : es.length + ' entries', ...(state.filter === 'cups' ? [cupsText(sum(n, M.cupsOf))] : []), ...totals(es, ['received', 'spent']).map(([v, w]) => `${eur(v)} ${w}`), ...(owes ? [eur(owes) + ' owed'] : [])].join(', ');
    clearTimeout(timer); timer = setTimeout(() => { count.textContent = text; }, wait ? 400 : 0);
    out.replaceChildren(...(owed.length ? [h('section', { className: 'month' }, h('div', { className: 'head' }, h('h2', { id: 'owedH', tabIndex: -1 }, 'Still owed'), h('span', { className: 'num' }, eur(owes))), list(ctx, owed))] : []),
      ...[...groups].map(([m, a]) => h('section', { className: 'month' }, head(M.monthText(m), h('span', { className: 'sub' }, totals(a, ['in', 'out']).map(([v, w]) => `${w} ${eur(v)}`).join(', '))), list(ctx, a))),
      ...(es.length ? [] : [h('div', { className: 'empty' }, h('p', {}, 'No entries match.'), h('button', { type: 'button', className: 'link', onclick: () => { state.query = q.value = ''; sel.value = 'all'; ctx.setFilter('all'); draw(); q.focus(); } }, 'Clear search and filter'))]));
  };
  const q = h('input', { id: 'q', type: 'search', autocomplete: 'off', placeholder: 'Payer, note, amount or month', value: state.query, oninput: () => { state.query = q.value; draw(true); } });
  const sel = h('select', { id: 'show', onchange: () => { ctx.setFilter(sel.value); draw(); } }, Object.entries(FILTERS).map(([v, t]) => h('option', { value: v, selected: v === state.filter }, t)));
  draw();
  return [h1('Entries'), h('div', {}, h('div', { className: 'filters' }, h('div', { className: 'field' }, h('label', { htmlFor: 'q' }, 'Search'), q), h('div', { className: 'field' }, h('label', { htmlFor: 'show' }, 'Show'), sel))), count, out];
}
