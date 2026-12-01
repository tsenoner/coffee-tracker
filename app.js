import * as M from './model.js';
import { h, timeChart, barChart, table, heat, hideTip } from './charts.js';
import { GitHubStore, DemoStore } from './store.js';
import { demoData } from './demo.js';
const $ = id => document.getElementById(id), KEY = 'coffee-tracker';
const eur = v => (v < -0.004 ? '−' : '') + '€' + Math.abs(v).toFixed(2), eur0 = v => (v < 0 ? '−' : '') + '€' + Math.abs(v).toFixed(0), kg = v => v.toFixed(2) + ' kg';
const ms = d => Date.parse(d + 'T00:00:00Z');
const today = () => { const n = new Date(); return new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const thisMonth = () => today().slice(0, 7), lastMonth = () => M.prevMonth(thisMonth());
const NAMES = { cups: 'Cups', purchase: 'Beans bought', expense: 'Other cost', income: 'Other income', weigh: 'Weigh-in', adjust: 'Known use' };
const HINTS = {
  cups: 'Pick the month the coffee was drunk. Leave "paid on" empty if it is still owed.',
  purchase: 'Amount paid is after any discount. The discount is only used to show the normal price.',
  expense: 'Filters, equipment and so on.', income: 'Donations and other money in.',
  weigh: 'Weigh all beans at the end of the day, including any bought that day. This replaces the estimated stock.',
  adjust: 'Beans used for something known, such as an event. Use a minus sign to remove them.' };
let store, data, type = 'cups', editing = null, busy = false, drawn = null;

function msg(text, err) { const m = $('msg'); m.textContent = text; m.className = err ? 'err' : ''; m.hidden = false; clearTimeout(msg.t); msg.t = setTimeout(() => { m.hidden = true; }, err ? 8000 : 3000); }
const saved = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY)); } catch { return null; } };
const forget = () => { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); };

async function open(s, where) {
  data = await s.load(); store = s;
  $('unlock').hidden = true; $('app').hidden = $('top').hidden = false; $('where').textContent = where;
  type = 'cups'; editing = null; form(); render();
}
async function save(change, message, done) {
  if (busy) return false; busy = true;
  try { data = await store.save(change, message); render(); msg(done); return true; }
  catch (e) { msg(e.message + ' Nothing was saved.', true); return false; }
  finally { busy = false; }
}

// ---------- entry form ----------
function form() {
  drawn = today();
  $('tabs').replaceChildren(...M.TYPES.map(t => h('button', { type: 'button', 'aria-pressed': String(t === type), onclick: () => { type = t; editing = null; form(); } }, NAMES[t])));
  const e = editing || {}, field = (id, label, props = {}, cls) => h('label', { className: cls || '' }, label, h('input', { id: 'f_' + id, ...props }));
  const num = (id, label, v) => field(id, label, { inputMode: 'decimal', autocomplete: 'off', value: v ?? '' });
  const date = (v, id = 'date', label = 'Date') => field(id, label, { type: 'date', value: v ?? '' });
  const f = [];
  if (type === 'cups') {
    const opts = [...new Set([...data.payers, e.payer].filter(Boolean))];
    const recent = p => Math.max(0, ...data.entries.filter(x => x.payer === p).map(x => ms(M.entryDate(x))));
    opts.sort((a, b) => recent(b) - recent(a));
    const sel = h('select', { id: 'f_payer' }, opts.map(p => h('option', { value: p }, p)), h('option', { value: '+' }, 'New payer…')); if (e.payer) sel.value = e.payer;
    const nw = field('newpayer', 'New payer name', { autocomplete: 'off' }); const tog = () => { nw.hidden = sel.value !== '+'; }; sel.addEventListener('change', tog); tog();
    const months = []; for (let m = '2023-01'; m <= thisMonth(); m = M.nextMonth(m)) months.push(m); months.reverse();
    const ms1 = (id, label, v) => { const x = h('select', { id: 'f_' + id }, [...new Set([...months, v])].map(m => h('option', { value: m }, m))); x.value = v; return h('label', {}, label, x); };
    const a = e.months?.[0] || lastMonth(), z = e.months?.at(-1) || a;
    f.push(h('label', {}, 'Who', sel), nw, ms1('from', 'Month drunk', a), ms1('to', 'To (same if one)', z), num('cups', 'Cups', e.amount ? +M.cupsOf(e).toFixed(2) : ''), num('price', '€ per cup', e.price ?? data.settings.price), date(editing ? e.paid_on : today(), 'paid_on', 'Paid on'));
    // Keep the end month in step with the start month until it is set on purpose.
    f[2].querySelector('select').addEventListener('change', ev => { const t = $('f_to'); if (t.value < ev.target.value || !editing) t.value = ev.target.value; });
  } else {
    f.push(date(e.date || today()));
    if (['purchase', 'weigh', 'adjust'].includes(type)) f.push(num('kg', 'kg', e.kg));
    if (type === 'purchase') f.push(num('paid', '€ paid', e.paid), num('discount', '€ discount', e.discount ?? 0));
    if (type === 'expense') f.push(h('label', {}, 'Category', (() => { const x = h('select', { id: 'f_category' }, [...new Set(['Filters', 'Equipment', 'Other', e.category].filter(Boolean))].map(c => h('option', { value: c }, c))); if (e.category) x.value = e.category; return x; })()));
    if (type === 'expense' || type === 'income') f.push(num('amount', '€', e.amount));
  }
  f.push(field('note', 'Note', { value: e.note || '', autocomplete: 'off' }, 'wide'), h('button', { className: 'primary' }, editing ? 'Save change' : 'Add'));
  if (editing) f.push(h('button', { type: 'button', onclick: () => { editing = null; form(); } }, 'Cancel'));
  $('entry').replaceChildren(...f, h('p', { className: 'muted hint' }, HINTS[type]));
}
// A page left open overnight still holds yesterday's defaults.
function newDay() {
  const now = today(); if (!data || editing || busy || now === drawn) return;
  const ids = ['date', 'paid_on', 'from', 'to'].filter(id => $('f_' + id));
  const next = M.rollDefaults(Object.fromEntries(ids.map(id => [id, $('f_' + id).value])), drawn, now);
  for (const id of ['from', 'to']) if ($('f_' + id)) for (let m = M.nextMonth(drawn.slice(0, 7)); m <= thisMonth(); m = M.nextMonth(m)) $('f_' + id).prepend(h('option', { value: m }, m));
  for (const id in next) $('f_' + id).value = next[id];
  drawn = now; render();
  if (Object.keys(next).length) msg('New day: the form dates were updated.');
}
function read() {
  const v = id => $('f_' + id)?.value.trim() ?? '', n = id => M.parseNum(v(id)) ?? NaN, e = { type, note: v('note') };
  if (type !== 'cups') e.date = v('date');
  if (type === 'cups') {
    e.payer = v('payer') === '+' ? v('newpayer') : v('payer');
    // An unchanged month range keeps gaps such as "Jun, Jul, Aug, Oct".
    const o = editing?.months; e.months = [];
    if (o && o[0] === v('from') && o.at(-1) === v('to')) e.months = [...o]; else for (let m = v('from'); m <= v('to'); m = M.nextMonth(m)) e.months.push(m);
    e.price = n('price'); e.amount = M.round2(n('cups') * e.price); e.paid_on = v('paid_on') || null;
    // An unchanged cup count keeps the exact amount that was paid.
    if (editing?.type === 'cups' && n('cups') === +M.cupsOf(editing).toFixed(2) && e.price === editing.price) e.amount = editing.amount;
  }
  if (['purchase', 'weigh', 'adjust'].includes(type)) e.kg = n('kg');
  if (type === 'purchase') { e.paid = n('paid'); e.discount = v('discount') ? n('discount') : 0; }
  if (type === 'expense') e.category = v('category');
  if (type === 'expense' || type === 'income') e.amount = n('amount');
  return e;
}
$('entry').addEventListener('submit', async ev => {
  ev.preventDefault();
  const e = read(), bad = M.validate(e); if (bad) return msg(bad, true);
  const old = editing; e.id = old ? old.id : crypto.randomUUID();
  const ok = await save(d => {
    if (old) { const i = d.entries.findIndex(x => x.id === old.id); if (i < 0) throw new Error('That entry was deleted elsewhere.'); d.entries[i] = e; } else d.entries.push(e);
    if (e.type === 'cups' && !d.payers.includes(e.payer)) d.payers.push(e.payer);
  }, `${old ? 'Edit' : 'Add'} ${type}`, old ? 'Change saved.' : 'Added.');
  if (ok) { editing = null; form(); }
});

// ---------- view ----------
function card(title, sub, ...kids) { return h('section', { className: 'card' }, h('h2', {}, title), h('p', { className: 'muted' }, sub), ...kids); }
const more = t => h('details', {}, h('summary', {}, 'Show as table'), h('div', { className: 'scroll' }, t));
function render() {
  hideTip();
  const s = M.summary(data, today()), tile = (k, v, sub) => h('div', { className: 'card' }, h('span', {}, k), h('b', {}, v), h('span', {}, sub));
  $('tiles').replaceChildren(
    tile('Earned on recorded cups', eur(s.beforeOwn), 'after beans, filters and equipment; before unrecorded coffee'),
    tile('Position now', eur(s.position), 'cash + owed + beans at cost'),
    tile('Cash', eur(s.cash), s.owed > .004 ? eur(s.owed) + ' still owed' : 'nothing owed'),
    tile('Beans left (estimate)', kg(s.stock), `about ${Math.max(0, Math.round(s.stock * 1000 / data.settings.dose))} cups · ` + (s.lastWeigh ? 'weighed ' + s.lastWeigh.date : 'never weighed')));
  const r = $('range').value; let from = '0000-00';
  if (r !== 'all') { const [y, m] = thisMonth().split('-').map(Number); from = new Date(Date.UTC(y, m - Number(r), 1)).toISOString().slice(0, 7); }
  const inR = x => x.slice(0, 7) >= from;
  const res = M.resultSeries(data).filter(x => inR(x.month)), st = M.stockSeries(data, today()), sp = st.points.filter(p => inR(p.date) && p.date <= today()), pu = M.purchases(data).filter(p => inR(p.date));
  const by = M.cupsByPayerMonth(data), cols = [...new Set(Object.values(by).flatMap(o => Object.keys(o)))].filter(inR).sort();
  const payers = Object.keys(by).filter(p => cols.some(c => by[p][c])).sort((a, b) => cols.reduce((t, c) => t + (by[b][c] || 0) - (by[a][c] || 0), 0));
  const row = (a, b, total) => ({ cells: [a, b], total });
  const spent = [['Beans', s.spentBeans], ...Object.entries(s.cat)].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
  const perKg = pu.map(p => ({ t: ms(p.date), y: p.perKg, dot: 1, tip: `${p.date}\n${eur(p.perKg)}/kg paid${p.listPerKg > p.perKg + .005 ? `\n${eur(p.listPerKg)}/kg before discount` : ''}\n${p.kg} kg for ${eur(p.paid)}${p.note ? '\n' + p.note : ''}` }));
  const gaps = st.gaps.filter(g => inR(g.to));
  $('charts').replaceChildren(
    card('Is it making money?', 'Running result on recorded cups, before unrecorded coffee and donations',
      timeChart(res.map(x => ({ t: ms(x.month + '-01'), y: x.total, tip: `${x.month}\ntotal ${eur(x.total)}\nthis month ${eur(x.change)}` })), { label: 'Running result by month', fmt: eur0 }), more(table(['Month', 'Change', 'Total'], res.map(x => [x.month, eur(x.change), eur(x.total)])))),
    card('How that adds up', 'All time', table(['Step', '€'], [row('Paid for cups', eur(s.cupMoney)), row('Beans in those cups', eur(-s.beanCost)), ...Object.entries(s.cat).map(([k, v]) => row(k, eur(-v))), row('Earned on recorded cups', eur(s.beforeOwn), true), row('Unrecorded coffee and known use', eur(s.unrecordedCost)), row('Other income', eur(s.income)), row('Position now', eur(s.position), true)])),
    card('Beans in stock', 'Estimate by month drunk; below zero means something was recorded late or miscounted', h('div', { className: 'legend' }, h('span', {}, h('i', { className: 'i1' }), 'bought'), h('span', {}, h('i', { className: 'i2' }), 'weighed')),
      timeChart(sp.map(p => ({ t: ms(p.date), y: p.kg, dot: p.weighed ? 2 : p.bought ? 1 : 0, tip: `${p.date}\n${kg(p.kg)}${p.bought ? `\nbought ${p.bought} kg` : ''}${p.weighed ? '\nweighed' : ''}` })), { label: 'Beans in stock over time', fmt: v => v.toFixed(1) }),
      more(table(['Date', 'kg'], sp.filter((p, i) => p.weighed || p.bought || p.date.endsWith('-01') || i === sp.length - 1).map(p => [p.date, p.kg.toFixed(2)])))),
    card('Bean price', '€ per kg actually paid', timeChart(perKg, { label: 'Price per kg by purchase', fmt: v => '€' + v.toFixed(0), zero: false }), more(table(['Date', 'kg', 'Paid', '€/kg', 'before discount'], pu.map(p => [p.date, String(p.kg), eur(p.paid), eur(p.perKg), eur(p.listPerKg)])))),
    card('Cups by payer and month', 'By the month drunk', h('div', { className: 'scroll' }, heat(payers, cols, (p, c) => by[p][c]))),
    card('Where the money went', 'All time', barChart(spent, { label: 'Spending by category', fmt: eur })),
    card('Unrecorded coffee', 'Between two weigh-ins: your own cups, unlogged cups and spills together', gaps.length ? h('div', { className: 'scroll' }, table(['Period', 'Recorded', 'Unrecorded', 'in cups'], gaps.map(g => [`${g.from} → ${g.to}`, kg(g.recorded), kg(g.unrecorded), String(Math.round(g.unrecorded * 1000 / data.settings.dose))]))) : h('p', {}, 'Add two weigh-ins and this fills itself in.')));
  for (const x of document.querySelectorAll('.heat')) x.parentElement.scrollLeft = x.parentElement.scrollWidth;
  const k = $('kind').value, rows = data.entries.filter(e => !k || e.type === k).sort((a, b) => M.entryDate(a) < M.entryDate(b) ? 1 : -1);
  $('list').replaceChildren(h('thead', {}, h('tr', {}, ['Date', 'Type', 'What', '€', 'kg', 'Note', ''].map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows.map(e => h('tr', {},
    h('td', {}, e.type === 'cups' && !e.paid_on ? 'owed' : M.entryDate(e)), h('td', {}, NAMES[e.type]),
    h('td', {}, e.type === 'cups' ? `${e.payer}, ${e.months.length > 1 ? e.months[0] + ' … ' + e.months.at(-1) : e.months[0]}, ${+M.cupsOf(e).toFixed(1)} cups` : e.category || ''),
    h('td', { className: 'n' }, e.type === 'purchase' ? eur(-e.paid) : e.type === 'expense' ? eur(-e.amount) : e.amount ? eur(e.amount) : ''),
    h('td', { className: 'n' }, e.kg != null ? String(e.kg) : ''), h('td', { className: 'note' }, (e.discount ? `${eur(e.discount)} discount. ` : '') + (e.note || '')),
    h('td', {}, h('div', { className: 'row acts' }, h('button', { type: 'button', className: 'small', onclick: () => { editing = e; type = e.type; form(); scrollTo({ top: 0 }); } }, 'Edit'),
      e.type === 'adjust' && h('button', { type: 'button', className: 'small', onclick: () => toCount(e) }, 'Was a count'),
      h('button', { type: 'button', className: 'small', onclick: () => { if (confirm('Delete this entry?')) save(d => { d.entries = d.entries.filter(x => x.id !== e.id); }, 'Delete ' + e.type, 'Deleted.'); } }, 'Delete')))))));
}
function toCount(e) {
  const v = prompt('How many kg were there when you weighed the beans on ' + e.date + '?'); if (v === null) return;
  const n = M.parseNum(v); if (n === null || n < 0) return msg('Enter a weight in kg.', true);
  save(d => { const x = d.entries.find(y => y.id === e.id); if (x) Object.assign(x, { type: 'weigh', kg: n, note: '' }); }, 'Change adjustment to weigh-in', 'Changed to a weigh-in.');
}

// ---------- wiring ----------
$('kind').append(h('option', { value: '' }, 'all'), ...M.TYPES.map(t => h('option', { value: t }, NAMES[t])));
for (const [t, ev] of [[window, 'focus'], [window, 'pageshow'], [document, 'visibilitychange']]) t.addEventListener(ev, newDay);
setInterval(newDay, 60000);
$('kind').addEventListener('change', render); $('range').addEventListener('change', render);
$('lock').addEventListener('click', () => { forget(); location.reload(); });
$('demo').addEventListener('click', () => open(new DemoStore(demoData()), 'sample data, not saved'));
$('csv').addEventListener('click', () => {
  // A leading quote stops spreadsheet apps from running text as a formula.
  const q = x => { let t = String(x ?? ''); if (typeof x !== 'number' && /^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replaceAll('"', '""')}"`; };
  const cols = ['id', 'type', 'date', 'paid_on', 'payer', 'months', 'amount', 'price', 'kg', 'paid', 'discount', 'category', 'note'];
  const csv = [cols.join(','), ...data.entries.map(e => cols.map(c => q(c === 'months' ? e.months?.join(' ') : e[c])).join(','))].join('\n');
  const u = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); h('a', { href: u, download: 'coffee.csv' }).click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
});
$('unlockForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const c = { repo: $('repo').value.trim(), token: $('token').value.trim() };
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) return msg('Write the repo as owner/name.', true);
  try { await open(new GitHubStore(c), c.repo); $('token').value = ''; forget(); ($('remember').checked ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(c)); } catch (e) { msg(e.message, true); }
});
$('repo').value = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] + '/coffee-data' : '';
const c = saved(); if (c?.repo && c?.token) { $('repo').value = c.repo; open(new GitHubStore(c), c.repo).catch(e => msg(e.message, true)); }
