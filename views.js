// The four views. Each returns nodes; nothing here saves or changes data.
import * as M from './model.js';
import { h, table, timeChart } from './charts.js';
import { quickBar, settleFrom } from './quick.js';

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
  if (e.type === 'cups') return `${e.payer}, ${e.estimate ? `≈ ${Math.round(M.cupsOf(e))} cups, estimated` : cupsText(M.cupsOf(e))}`;
  if (e.type === 'purchase') return `Beans bought, ${+e.kg.toFixed(2)} kg`;
  if (e.type === 'income' && e.payer) return `${e.payer}, other income`;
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

// "mid-April": a date said the way people plan, not to the day.
function about(iso, today) {
  const d = +iso.slice(8), ym = iso.slice(0, 7), name = M.monthText(ym);
  if (ym >= `${+today.slice(0, 4) + 1}${today.slice(4, 7)}`) return name; // a year or more away: month and year
  return `${d <= 10 ? 'early' : d <= 20 ? 'mid' : 'late'}-${name.replace(/ \d+$/, '')}`;
}
// How long the beans last at this year's pace, on a strip of months from now.
function runwayStrip(data, today, s) {
  const r = M.runway(data, today);
  if (!r.until || s.stock <= 0) return h('p', { className: 'sub' }, s.stock <= 0 ? 'No beans left in the estimate.' : 'Not enough history yet to say how long the beans last.');
  const months = []; for (let m = today.slice(0, 7); months.length < 8 && m <= M.nextMonth(r.until.slice(0, 7)); m = M.nextMonth(m)) months.push(m);
  const span = ms(M.nextMonth(months.at(-1)) + '-01') - ms(months[0] + '-01'), fill = Math.min(1, (ms(r.until) - ms(today)) / span);
  const bar = h('div'); bar.style.width = (fill * 100).toFixed(1) + '%';
  const ticks = h('div', { className: 'ticks', 'aria-hidden': 'true' }, months.map(m => h('span', {}, M.monthShort(m).replace(/ \d+$/, ''))));
  ticks.style.gridTemplateColumns = `repeat(${months.length}, minmax(0, 1fr))`;
  return h('div', { className: 'runway' }, h('div', { className: 'track', 'aria-hidden': 'true' }, bar), ticks,
    h('p', { className: 'sub' }, `${kg(s.stock)} at this year’s pace: ${r.usedKg.toFixed(1)} kg used in the last 12 months, about ${r.perMonth.toFixed(1)} kg a month.`));
}
const ledgerWho = e => e.type === 'cups' || (e.type === 'income' && e.payer) ? e.payer : e.type === 'expense' ? e.category : e.type === 'purchase' ? 'Beans bought' : M.NAMES[e.type];
function ledgerWhat(e) {
  if (e.type === 'cups') return `${e.estimate ? `≈ ${Math.round(M.cupsOf(e))} cups` : cupsText(M.cupsOf(e))} for ${M.monthsText(e.months)}, ${e.estimate ? 'estimated, ' : ''}${e.paid_on ? 'paid' : 'not paid yet'}`;
  if (e.type === 'purchase') return `${+e.kg.toFixed(2)} kg${e.discount ? `, ${eur(e.discount)} discount` : ''}`;
  if (e.type === 'weigh') return `${kg(e.kg)} of beans left`;
  if (e.type === 'adjust') return e.note || (e.kg < 0 ? 'Used' : 'Added back');
  return e.note || (e.type === 'income' ? 'Other income' : '');
}
function ledgerRow(e) {
  return h('li', {}, h('a', { href: '#/edit/' + e.id }, h('span', { className: 'w' }, M.dayText(M.entryDate(e)).replace(/ \d+$/, '')), h('span', { className: 't' }, ledgerWho(e)),
    h('span', { className: 'd' }, ledgerWhat(e)), h('span', { className: 'a' }, e.type === 'weigh' || e.type === 'adjust' ? '' : amount(e))));
}

export function overview(ctx) {
  const { data } = ctx.state, today = ctx.today(), s = M.summary(data, today), r = M.runway(data, today);
  const owedBy = Object.create(null);
  for (const e of data.entries) if (isOwed(e)) owedBy[e.payer] = (owedBy[e.payer] || 0) + Math.round(e.amount * 100);
  const owers = Object.entries(owedBy).sort((a, b) => b[1] - a[1]);
  const cell = (k, v, sub, href, cls = '') => h(href ? 'a' : 'div', { className: 'n ' + cls, href }, h('span', { className: 'k' }, k), h('b', {}, v), h('span', { className: 'sub' }, sub));
  return [h('h1', { id: 'h1', tabIndex: -1, className: 'sr' }, 'Ledger'),
    h('section', { className: 'numbers', 'aria-label': 'The numbers' },
      cell('Coffee fund', eur(s.position), `${s.position < 0 ? 'behind' : 'ahead'}: how that adds up`, '#/money', 'fund'),
      cell('Cash', eur(s.cash), 'paid in minus spent'),
      cell('Still owed', eur(s.owed), owers.length ? `by ${owers.length === 1 ? '1 person' : owers.length + ' people'}` : 'nobody owes anything'),
      cell('Beans', `${s.stock.toFixed(1)} kg`, s.stock <= 0 ? 'none left in the estimate' : r.until ? `≈ ${Math.round(s.stock * 1000 / data.settings.dose)} cups, until about ${about(r.until, today)}` : cupsLeft(data, s.stock), '#/beans')),
    quickBar(ctx),
    h('div', { className: 'cols' },
      h('section', { className: 'stack' }, head('Ledger', h('a', { className: 'more', href: '#/entries' }, 'All entries')),
        data.entries.length ? h('ul', { className: 'ledger' }, newest(data).slice(0, 8).map(ledgerRow)) : nothing('No entries yet. The first payment or tally goes in the bar above.')),
      h('div', { className: 'stack' },
        h('section', { className: 'stack' }, h('div', { className: 'head' }, h('h2', { id: 'owedH', tabIndex: -1 }, 'Still owed'), h('span', { className: 'sub' }, owers.length ? 'Click someone to settle up.' : '')),
          owers.length ? h('ul', { className: 'owers' }, owers.map(([p, c]) => h('li', {}, h('button', { type: 'button', 'aria-label': `Settle up with ${p}, ${eur(c / 100)}`, onclick: () => settleFrom(ctx, p, c) },
            h('span', { className: 'ini', 'aria-hidden': 'true' }, M.initials(p)), h('span', { className: 'sub' }, p.split(' ')[0]), h('b', {}, eur(c / 100))))))
            : nothing('Nobody owes anything.')),
        h('section', { className: 'stack' }, h('h2', {}, r.until && s.stock > 0 ? `Beans predicted to last until ${about(r.until, today)}` : 'Beans'), runwayStrip(data, today, s))))];
}

// Money on one screen: the result over time and who drank it on the left, how it adds up and what was spent on
// the right. Sections without boxes, like the Ledger, so columns of different heights leave no ragged gaps.
export function money(ctx) {
  const { data } = ctx.state, f = from(ctx), title = h('h1', { id: 'h1', tabIndex: -1, className: 'sr' }, 'Money');
  if (!data.entries.length) return [title, nothing('Nothing recorded yet.')];
  const s = M.summary(data, ctx.today()), res = M.resultSeries(data).filter(x => x.month >= f);
  const step = (k, v, cls) => h('div', { className: cls || '' }, h('dt', {}, k), h('dd', {}, eur(v)));
  const spent = [['Beans', s.spentBeans], ...Object.entries(s.cat)].sort((a, b) => b[1] - a[1]), max = Math.max(...spent.map(x => x[1]), 0.01);
  const bar = v => { const d = h('div'); d.style.width = (v / max * 100).toFixed(1) + '%'; return h('div', { className: 'track', 'aria-hidden': 'true' }, v > 0 && d); };
  const right = (...a) => h('span', { className: 'sub' }, ...a), big = (v, after) => [h('b', {}, v), ' ', after];
  const running = h('section', { className: 'stack' },
    h('div', { className: 'head' }, h('h2', {}, 'Running result'), h('div', { className: 'head-r' }, res.length > 0 && right(...big(eur(res.at(-1).total), 'now')), period(ctx))),
    timeChart(res.map(x => ({ t: ms(x.month + '-01'), y: x.total, read: `${M.monthText(x.month)}: ${eur(x.total)}, ${x.change >= 0 ? '+' : ''}${eur(x.change)} that month` })),
      { title: res.length ? `Running result, ${M.monthText(res[0].month)} to ${M.monthText(res.at(-1).month)}, now ${eur(res.at(-1).total)}` : '', fmt: eurAxis, onAll: showAll(ctx),
        rest: 'Earned on recorded cups, by month. Above zero is ahead.' }),
    res.length > 0 && h('details', { className: 'quiet-details' }, h('summary', {}, 'Show the numbers'),
      h('p', { className: 'sub' }, 'Uses the average price of all beans bought, so a new purchase can shift earlier months. Leaves out unrecorded coffee and other income.'),
      h('div', { className: 'scroll', role: 'region', tabIndex: 0, 'aria-label': 'Running result by month' }, table('Running result by month', ['Month', 'Change', 'Total'], res.map(x => [M.monthShort(x.month), eur(x.change), eur(x.total)]).reverse()))));
  const adds = h('section', { className: 'stack', id: 'adds' }, h('div', { className: 'head' }, h('h2', {}, 'How that adds up'), right('All time')),
    h('dl', { className: 'steps' }, step('Cups, including unpaid', s.cupMoney), step('Beans in those cups', -s.beanCost), Object.entries(s.cat).map(([k, v]) => step(k, -v)), step('Earned on recorded cups', s.beforeOwn, 'total'),
      step('Unrecorded coffee and known use', s.unrecordedCost), step('Other income', s.income), step('Coffee fund now', s.position, 'total fund')),
    h('p', { className: 'sub' }, 'The coffee fund is cash, plus money owed, plus beans left at cost.'));
  const spending = h('section', { className: 'stack' }, h('div', { className: 'head' }, h('h2', {}, 'Spending'), right(...big(eur(s.spentBeans + s.expenses), 'all time'))),
    h('ul', { className: 'spend' }, spent.map(([k, v]) => h('li', {}, h('span', {}, k), h('span', {}, eur(v)), bar(v)))),
    h('div', { className: 'actions' }, h('a', { className: 'more', href: '#/entries?show=spending' }, 'See all spending'), h('a', { className: 'more', href: '#/add/expense' }, 'Add a cost')));
  return [title, h('div', { className: 'cols money-cols' }, h('div', { className: 'col' }, running, cupsGrid(ctx, f)), h('div', { className: 'col' }, adds, spending))];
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
  const rw = M.runway(data, today);
  return [h('div', { className: 'head' }, h1('Beans'), period(ctx)),
    h('div', { className: 'grid2' },
      h('section', { className: 'surface stack' }, h('h2', {}, kg(s.stock) + ' left'),
        h('p', { className: 'sub' }, s.stock < 0 ? 'Below zero: a purchase or weigh-in is missing.' : `Estimate. ${cupsLeft(data, s.stock)}. ${s.lastWeigh ? `Weighed ${M.dayText(s.lastWeigh.date)}.` : 'Never weighed.'}`),
        addWeigh('Add a weigh-in')),
      h('section', { className: 'surface stack' }, h('h2', {}, rw.until && s.stock > 0 ? `Predicted to last until ${about(rw.until, today)}` : 'How long they last'), runwayStrip(data, today, s))),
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
