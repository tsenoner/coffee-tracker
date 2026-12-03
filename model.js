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
// Euros as typed ("18,30", "18.30", "€18,30", "1.234,50") in whole cents; null when unclear.
// The last separator is the decimal mark; a lone separator before three digits ("1.500") is ambiguous.
export function parseMoney(s) {
  const t = String(s ?? '').replace(/€|eur/gi, '').replace(/\s/g, '');
  if (!/^[\d.,]*\d[\d.,]*$/.test(t)) return null;
  const at = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  if (at < 0) return Number(t) * 100;
  const sep = t[at], whole = t.slice(0, at), frac = t.slice(at + 1), grouped = /[.,]/.test(whole);
  if (frac.length > 2 || whole.includes(sep) || (grouped && !/^\d{1,3}([.,]\d{3})+$/.test(whole))) return null;
  return Number(whole.replace(/[.,]/g, '') || 0) * 100 + Number(frac.padEnd(2, '0'));
}
// Cups bought by an amount in cents; dividing whole cents avoids 18.3 / 0.6 = 30.500000000000004.
export const cupsFor = (cents, price) => cents / Math.round(price * 100);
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
  const out = Object.create(null);
  for (const e of of(d, 'cups')) for (const m of e.months)
    (out[e.payer] ??= Object.create(null))[m] = (out[e.payer][m] || 0) + cupsOf(e) / e.months.length;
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
  const cat = Object.create(null);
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

export const NAMES = { cups: 'Cups', purchase: 'Beans bought', expense: 'Other cost', income: 'Other income', weigh: 'Weigh-in', adjust: 'Known use' };

// Every problem with an entry, as { field, message }, in form order.
export function check(e) {
  const out = [], bad = (field, message) => out.push({ field, message });
  const pos = x => Number.isFinite(x) && x > 0, isDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x || '');
  if (!TYPES.includes(e.type)) { bad('type', 'Choose what kind of entry this is.'); return out; }
  if (e.type === 'cups') {
    if (!e.payer) bad('payer', 'Choose a name.');
    if (!e.months?.length || !e.months.every(m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m))) bad('months', 'Choose the month.');
    if (!pos(e.price)) bad('price', 'Enter a price above 0.');
    else if (!pos(e.amount)) bad('cups', 'Enter the number of cups, above 0.');
    if (e.paid_on && !isDate(e.paid_on)) bad('paid_on', 'Enter a date.');
    return out;
  }
  if (!isDate(e.date)) bad('date', 'Enter a date.');
  if (e.type === 'purchase' && !pos(e.kg)) bad('kg', 'Enter the weight in kg, above 0.');
  if (e.type === 'purchase' && !(Number.isFinite(e.paid) && e.paid >= 0)) bad('paid', 'Enter the amount paid, 0 or more.');
  if (e.type === 'purchase' && e.discount !== undefined && !(Number.isFinite(e.discount) && e.discount >= 0)) bad('discount', 'The discount must be 0 or more.');
  if ((e.type === 'expense' || e.type === 'income') && !pos(e.amount)) bad('amount', 'Enter an amount above 0.');
  if (e.type === 'weigh' && !(Number.isFinite(e.kg) && e.kg >= 0)) bad('kg', 'Enter the weight in kg, 0 or more.');
  if (e.type === 'adjust' && !(Number.isFinite(e.kg) && e.kg !== 0)) bad('kg', 'Enter the weight in kg, above 0.');
  return out;
}
export const validate = e => check(e)[0]?.message ?? null;

// The payer a cups entry is saved under. A name not in the ledger is only added when it was typed as a new
// name; otherwise it comes from an outdated list (a renamed person) and must be chosen again.
export function payerFor(payers, name, typed) {
  if (payers.includes(name)) return { payer: name };
  const known = payers.find(p => sameName(p, name));
  if (known) return { payer: known };
  return name === typed ? { payer: name, added: true } : { missing: name };
}

// How long the beans last at the last year's pace. Use over the year is the stock a year ago, plus what was
// bought since, minus the stock now, so weigh-ins, known use and unrecorded cups all count.
export function runway(d, today) {
  const pts = stockSeries(d, today).points.filter(p => p.date <= today), now = pts.at(-1);
  if (!now) return { usedKg: 0, perMonth: 0, until: null };
  const first = pts.find(p => p.date >= iso(utc(today) - 365 * DAY)) || pts[0], days = (utc(today) - utc(first.date)) / DAY;
  const used = first.kg + sum(of(d, 'purchase').filter(e => e.date > first.date && e.date <= today), e => e.kg) - now.kg, perDay = days > 0 ? used / days : 0;
  return { usedKg: used, perMonth: perDay * 365 / 12, until: perDay > 0 && now.kg > 0 ? iso(utc(today) + Math.round(now.kg / perDay) * DAY) : null };
}
// Estimated cups (estimate: true), such as a lump sum for coffee nobody wrote down at the time, spread over the
// months it stands for. In a grid of months they show as one span with the shown part of their cups, unless the
// same person also has recorded cups in those months.
export function estimateSpans(d, months) {
  const out = {}, cups = of(d, 'cups');
  for (const e of cups.filter(e => e.estimate)) {
    const shown = e.months.filter(m => months.includes(m));
    if (!shown.length || cups.some(x => !x.estimate && x.payer === e.payer && x.months.some(m => shown.includes(m)))) continue;
    out[e.payer] = { months: shown, cups: cupsOf(e) * shown.length / e.months.length };
  }
  return out;
}

// A payment that also settles what the payer owes: their unpaid cups, and the cents left for new cups.
// restCents below 0 means the payment does not cover the debt.
export function settlement(d, payer, paidCents) {
  const owed = of(d, 'cups').filter(e => e.payer === payer && !e.paid_on), owedCents = sum(owed, e => Math.round(e.amount * 100));
  return { owed, owedCents, restCents: paidCents - owedCents, months: [...new Set(owed.flatMap(e => e.months))].sort() };
}

// What each person still owes, in cents, largest first.
export function owedByPayer(d) {
  const by = Object.create(null);
  for (const e of of(d, 'cups')) if (!e.paid_on) by[e.payer] = (by[e.payer] || 0) + Math.round(e.amount * 100);
  return Object.entries(by).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
// The people entered most often: by cups entries in the last 12 months, then the latest one, then the name.
// The order only changes when the counts do, so the faces in the entry pane stay put through a tally sheet.
export function frequentPayers(d, today, n) {
  const from = `${+today.slice(0, 4) - 1}${today.slice(4)}`, count = Object.create(null), latest = Object.create(null);
  for (const e of of(d, 'cups')) {
    const on = entryDate(e);
    if (on > from) count[e.payer] = (count[e.payer] || 0) + 1;
    if (on > (latest[e.payer] || '')) latest[e.payer] = on;
  }
  return [...new Set([...d.payers, ...Object.keys(latest)])]
    .sort((a, b) => (count[b] || 0) - (count[a] || 0) || (latest[b] || '').localeCompare(latest[a] || '') || a.localeCompare(b)).slice(0, n);
}

// The month after this payer's latest recorded one, unless that was long ago.
export function guessMonth(d, payer, thisM) {
  const last = prevMonth(thisM), got = of(d, 'cups').filter(e => e.payer === payer).flatMap(e => e.months).sort();
  if (!payer || !got.length) return last;
  const g = nextMonth(got[got.length - 1]);
  if (g > thisM) return thisM;
  return g < prevMonth(prevMonth(prevMonth(thisM))) ? last : g;
}

const monthName = (m, style) => new Date(utc(m + '-01')).toLocaleDateString('en-GB', { month: style, timeZone: 'UTC' });
export const monthText = m => monthName(m, 'long') + ' ' + m.slice(0, 4);
export const monthShort = m => monthName(m, 'short') + ' ' + m.slice(0, 4);
export const dayText = d => `${+d.slice(8)} ${monthShort(d.slice(0, 7))}`;
export function monthsText(ms) {
  const a = ms[0], z = ms[ms.length - 1], y = m => m.slice(0, 4);
  if (a === z) return monthText(a);
  if (ms.every((m, i) => !i || m === nextMonth(ms[i - 1]))) return `${y(a) === y(z) ? monthName(a, 'long') : monthText(a)} to ${monthText(z)}`;
  return ms.map((m, i) => monthName(m, 'short') + (ms[i + 1] && y(ms[i + 1]) === y(m) ? '' : ' ' + y(m))).join(', ');
}
// The same for a ledger row, where space is tight: short names, and no year when it is this one.
export function monthsBrief(ms, year) {
  const y = m => m.slice(0, 4), one = m => monthName(m, 'short') + (y(m) === year ? '' : ' ' + y(m)), a = ms[0], z = ms[ms.length - 1];
  if (a === z) return one(a);
  if (ms.every((m, i) => !i || m === nextMonth(ms[i - 1]))) return `${one(a)} to ${one(z)}`;
  return ms.map((m, i) => ms[i + 1] && y(ms[i + 1]) === y(m) ? monthName(m, 'short') : one(m)).join(', ');
}

// The letters in a person's circle: first and last initial, or the start of a one-word name ("Ga" for Gagneurlab).
export function initials(name) {
  const w = String(name).trim().split(/\s+/);
  return w.length > 1 ? ([...w[0]][0] + [...w.at(-1)][0]).toUpperCase() : [...w[0]].slice(0, 2).join('');
}

// Labels where space is tight: "Michael Heinzinger" becomes "MH". One-word names stay as they are,
// and a name whose initials clash with another name's label keeps its full name.
export function shortNames(names) {
  const ini = n => { const w = n.trim().split(/\s+/); return w.length < 2 ? n : ([...w[0]][0] + [...w[w.length - 1]][0]).toUpperCase(); };
  const label = Object.fromEntries(names.map(n => [n, ini(n)])), count = {};
  for (const n of names) count[label[n]] = (count[label[n]] || 0) + 1;
  for (const n of names) if (count[label[n]] > 1 && label[n] !== n) label[n] = n;
  return label;
}

// Labels for the people buttons: the first name, or the full name where two people share a first name.
export function chipNames(names) {
  const first = n => foldName(n).split(' ')[0], count = {};
  for (const n of names) count[first(n)] = (count[first(n)] || 0) + 1;
  return Object.fromEntries(names.map(n => [n, count[first(n)] > 1 ? n : n.trim().split(/\s+/)[0]]));
}

// Names compared the way people type them: no case, accents, apostrophes or hyphens.
const FOLD = { ø: 'o', ł: 'l', ß: 'ss', æ: 'ae', œ: 'oe', đ: 'd', ı: 'i', þ: 'th' };
export const foldName = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[øłßæœđıþ]/g, c => FOLD[c])
  .replace(/['’]/g, '').replace(/[-‐]/g, ' ').replace(/\s+/g, ' ').trim();
export const sameName = (a, b) => foldName(a) === foldName(b);
// People matching a search: every typed word starts a word of the name. First-name matches come first,
// then other words, then initials ("aff"); ties keep the given order, which is most recent first.
export function findPeople(names, query) {
  const q = foldName(query).split(' ').filter(Boolean);
  if (!q.length) return [];
  const rank = n => {
    const w = foldName(n).split(' ');
    if (q.every(t => w.some(x => x.startsWith(t)))) return w[0].startsWith(q[0]) ? 0 : 1;
    return q.length === 1 && q[0].length > 1 && w.length > 1 && w.map(x => x[0]).join('').startsWith(q[0]) ? 2 : -1;
  };
  return names.map((n, i) => [n, rank(n), i]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
}

const plain = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
// Every word of the query must appear somewhere in the entry.
export function matches(e, query) {
  const nums = [e.amount, e.paid, e.kg, e.discount, e.type === 'cups' ? cupsOf(e) : null].filter(x => x != null)
    .flatMap(x => [x.toFixed(2), String(+x.toFixed(2))]).flatMap(x => [x, x.replace('.', ',')]);
  const when = [...(e.months || []).flatMap(m => [m, monthText(m)]), ...[e.date, e.paid_on].filter(Boolean).flatMap(d => [d, dayText(d), monthText(d.slice(0, 7))])];
  const hay = plain([NAMES[e.type], e.payer, e.category, e.note, ...when, ...nums, e.type === 'cups' ? (e.paid_on ? 'paid' : 'owed') : ''].filter(Boolean).join(' '));
  return plain(query).split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}
