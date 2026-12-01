// Pure calculations. No DOM, no network.
export const TYPES = ['cups', 'purchase', 'expense', 'income', 'weigh', 'adjust'];
const DAY = 86400000;
const utc = iso => Date.parse(iso + 'T00:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);
export const monthEnd = m => { const [y, k] = m.split('-').map(Number); return iso(Date.UTC(y, k, 0)); };
export const nextMonth = m => { const [y, k] = m.split('-').map(Number); return iso(Date.UTC(y, k, 1)).slice(0, 7); };
export const prevMonth = m => { const [y, k] = m.split('-').map(Number); return iso(Date.UTC(y, k - 2, 1)).slice(0, 7); };
// Form defaults after the day changes: only values still at the old default move.
export function rollDefaults(v, was, now) {
  const out = {}, oldM = prevMonth(was.slice(0, 7)), newM = prevMonth(now.slice(0, 7));
  for (const k of ['date', 'paid_on']) if (v[k] === was && was !== now) out[k] = now;
  if (oldM !== newM && v.from === oldM && v.to === oldM) out.from = out.to = newM;
  return out;
}
export const round2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
export const cupsOf = e => e.amount / e.price;
export const listPrice = p => p.paid + (p.discount || 0);
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const of = (d, t) => d.entries.filter(e => e.type === t);

// Accepts "1,5" and "1.5"; null when not a number.
export function parseNum(s) {
  const t = String(s).trim().replace(',', '.');
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : null;
}

export const entryDate = e => e.type === 'cups' ? (e.paid_on || monthEnd(e.months[e.months.length - 1])) : e.date;

// Average price actually paid per kg, over all purchases.
export function avgPerKg(d) {
  const p = of(d, 'purchase'); const kg = sum(p, e => e.kg);
  return kg ? sum(p, e => e.paid) / kg : 0;
}

// Cups spread evenly over the months they cover.
export function cupsByPayerMonth(d) {
  const out = {};
  for (const e of of(d, 'cups')) for (const m of e.months)
    (out[e.payer] ??= {})[m] = (out[e.payer][m] || 0) + cupsOf(e) / e.months.length;
  return out;
}

// kg used per day by recorded cups, by the month drunk.
function dailyUse(d) {
  const use = {};
  for (const e of of(d, 'cups')) for (const m of e.months)
    use[m] = (use[m] || 0) + cupsOf(e) / e.months.length * d.settings.dose / 1000;
  for (const m in use) use[m] /= Number(monthEnd(m).slice(8));
  return use;
}

// Daily stock estimate. A weigh-in replaces the estimate at the end of its day.
export function stockSeries(d, until) {
  const ev = d.entries.filter(e => ['purchase', 'weigh', 'adjust'].includes(e.type));
  const use = dailyUse(d);
  const starts = [...ev.map(e => e.date), ...Object.keys(use).map(m => m + '-01')].sort();
  if (!starts.length) return { points: [], gaps: [] };
  const byDay = {};
  for (const e of ev) (byDay[e.date] ??= []).push(e);
  const points = [], gaps = [];
  let kg = 0, prev = null, acc = { bought: 0, recorded: 0, adjusted: 0 };
  const last = [until, starts[starts.length - 1]].sort()[1];
  for (let t = utc(starts[0]); t <= utc(last); t += DAY) {
    const day = iso(t), today = byDay[day] || [], u = use[day.slice(0, 7)] || 0;
    kg -= u; acc.recorded += u;
    for (const e of today) {
      if (e.type === 'purchase') { kg += e.kg; acc.bought += e.kg; }
      if (e.type === 'adjust') { kg += e.kg; acc.adjusted -= e.kg; }
    }
    const w = today.filter(e => e.type === 'weigh').pop();
    if (w) {
      if (prev) gaps.push({ from: prev.date, to: day, start: prev.kg, end: w.kg, ...acc, unrecorded: prev.kg + acc.bought - w.kg - acc.recorded - acc.adjusted });
      kg = w.kg; prev = w; acc = { bought: 0, recorded: 0, adjusted: 0 };
    }
    points.push({ date: day, kg, weighed: !!w, bought: sum(today.filter(e => e.type === 'purchase'), e => e.kg) });
  }
  return { points, gaps, lastWeigh: prev };
}

export function summary(d, today) {
  const cups = of(d, 'cups'), paid = cups.filter(e => e.paid_on), avg = avgPerKg(d);
  const cupMoney = sum(cups, e => e.amount), cupCount = sum(cups, cupsOf);
  const spentBeans = sum(of(d, 'purchase'), e => e.paid), income = sum(of(d, 'income'), e => e.amount);
  const cat = {};
  for (const e of of(d, 'expense')) cat[e.category] = (cat[e.category] || 0) + e.amount;
  const expenses = sum(Object.values(cat), x => x);
  const s = stockSeries(d, today), pts = s.points.filter(p => p.date <= today);
  const stock = pts.length ? pts[pts.length - 1].kg : 0;
  const cash = sum(paid, e => e.amount) + income - spentBeans - expenses, owed = cupMoney - sum(paid, e => e.amount);
  const beanCost = cupCount * d.settings.dose / 1000 * avg;
  const beforeOwn = cupMoney - beanCost - expenses, position = cash + owed + stock * avg;
  return { cash, owed, avg, stock, cupMoney, cupCount, beanCost, margin: cupMoney - beanCost, cat, expenses, income, spentBeans,
    beforeOwn, position, unrecordedCost: position - beforeOwn - income, lastWeigh: s.lastWeigh, gaps: s.gaps,
    discounts: sum(of(d, 'purchase'), e => e.discount || 0) };
}

// Cumulative result on recorded cups, before unrecorded coffee and extra income.
export function resultSeries(d) {
  const m = {}, avg = avgPerKg(d), bump = (k, v) => { m[k] = (m[k] || 0) + v; };
  for (const e of of(d, 'cups')) for (const k of e.months) bump(k, (e.amount - cupsOf(e) * d.settings.dose / 1000 * avg) / e.months.length);
  for (const e of of(d, 'expense')) bump(e.date.slice(0, 7), -e.amount);
  const ks = Object.keys(m).sort(), out = []; let c = 0;
  for (let k = ks[0]; k && k <= ks[ks.length - 1]; k = nextMonth(k)) { c += m[k] || 0; out.push({ month: k, change: m[k] || 0, total: c }); }
  return out;
}

export const purchases = d => of(d, 'purchase').sort((a, b) => a.date < b.date ? -1 : 1)
  .map(e => ({ date: e.date, kg: e.kg, paid: e.paid, perKg: e.paid / e.kg, listPerKg: listPrice(e) / e.kg, note: e.note || '' }));

export function validate(e) {
  const date = /^\d{4}-\d{2}-\d{2}$/, pos = x => Number.isFinite(x) && x > 0;
  if (!TYPES.includes(e.type)) return 'Unknown entry type.';
  if (e.type === 'cups') {
    if (!e.payer) return 'Choose who drank the coffee.';
    if (!e.months?.length || !e.months.every(m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m))) return 'Choose the month.';
    if (!pos(e.amount) || !pos(e.price)) return 'Enter the number of cups.';
    if (e.paid_on && !date.test(e.paid_on)) return 'Check the payment date.';
    return null;
  }
  if (!date.test(e.date || '')) return 'Enter a date.';
  if (e.type === 'purchase' && (!pos(e.kg) || !Number.isFinite(e.paid) || e.paid < 0 || !((e.discount || 0) >= 0))) return 'Enter kg, the amount paid, and a discount of 0 or more.';
  if ((e.type === 'expense' || e.type === 'income') && !pos(e.amount)) return 'Enter an amount above 0.';
  if (e.type === 'weigh' && !(Number.isFinite(e.kg) && e.kg >= 0)) return 'Enter the weight in kg.';
  if (e.type === 'adjust' && !(Number.isFinite(e.kg) && e.kg !== 0)) return 'Enter the kg to add or remove.';
  return null;
}
