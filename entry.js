// The add and edit dialog. Drafts live in memory only and survive closing the dialog.
import * as M from './model.js';
import { h } from './charts.js';
import { eur, kg, cupsText, describe } from './views.js';

const $ = id => document.getElementById(id);
const FIRST = ['cups', 'purchase'], OTHER = ['weigh', 'expense', 'income', 'adjust'];
const HINT = {
  paid: 'After any discount.', discount: 'Only used to show the normal price.',
  weigh: 'All beans at the end of the day, including any bought that day. This replaces the estimate.',
  adjust: 'For something known, such as an event.',
};
const numText = x => x == null ? '' : String(x);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// Fields that only make sense together.
const GROUPS = [['payer', 'newpayer'], ['month', 'from', 'to'], ['pay', 'paid_on'], ['cups', 'unit']];
const price = p => +p.toFixed(2) === p ? eur(p) : '€' + p;

export function entryDialog(ctx) {
  const dlg = $('entry'), body = $('entryBody'), drafts = new Map();
  let d = null, saving = false;
  const data = () => ctx.state.data, thisM = () => ctx.today().slice(0, 7);

  // ---------- drafts ----------
  function fresh(key, type, old) {
    const v = { note: old?.note || '' }, on = old?.date || ctx.today();
    const draft = { key, type, old, id: old ? old.id : crypto.randomUUID(), v, touched: new Set(), dirty: false, errors: {}, open: false, alert: '', restored: false, count: null };
    if (type === 'cups') {
      Object.assign(v, { payer: old?.payer || '', newpayer: '', cups: old ? numText(+M.cupsOf(old).toFixed(2)) : '', unit: 'cups', price: String(old?.price ?? data().settings.price), pay: !old ? 'today' : old.paid_on ? 'day' : 'no', paid_on: old?.paid_on || '' });
      const guess = M.guessMonth(data(), v.payer, thisM());
      v.from = old?.months[0] || guess; v.to = old?.months.at(-1) || guess;
      v.month = v.from === v.to && [M.prevMonth(thisM()), thisM()].includes(v.from) ? v.from : old ? 'other' : guess;
      draft.open = !!old && (!!old.note || old.price !== data().settings.price);
    } else if (type !== 'other') {
      Object.assign(v, { date: on, kg: numText(old && Math.abs(old.kg)), paid: numText(old?.paid), discount: old?.discount ? numText(old.discount) : '', amount: numText(old?.amount), category: old?.category || 'Filters', sign: old?.kg > 0 ? 'back' : 'used' });
      draft.open = !!old && (!!old.note || !!old.discount);
    }
    return draft;
  }
  function open(kind, arg) {
    const old = kind === 'edit' ? data().entries.find(e => e.id === arg) : null, key = kind + ':' + arg;
    if (kind === 'edit' && !old) { drafts.delete(key); return false; }
    let draft = drafts.get(key);
    if (draft && !draft.old && data().entries.some(e => e.id === draft.id)) { drafts.delete(key); ctx.toast('Your earlier entry was saved.', { link: ['Check it', '#/edit/' + draft.id] }); draft = null; }
    if (draft?.dirty) { draft.restored = !dlg.open; draft = rebase(draft); } else drafts.set(key, draft = fresh(key, old ? old.type : arg, old && structuredClone(old)));
    d = draft;
    const was = dlg.open;
    render();
    if (!was) {
      dlg.showModal();
      body.scrollTop = 0;
      (d.old ? $('entryTitle') : body.querySelector('#f_payer_set :checked') || body.querySelector('#f_payer_set input') || $('entryTitle')).focus();
    }
    return true;
  }
  const drop = () => { drafts.delete(d.key); };
  // The entry changed underneath: take the new version and keep only what was typed here.
  function rebase(draft) {
    const cur = draft.old && data().entries.find(e => e.id === draft.id);
    if (!cur || same(cur, draft.old) || ctx.sent(cur)) return draft;
    const next = Object.assign(fresh(draft.key, cur.type, structuredClone(cur)), { restored: draft.restored, alert: draft.alert });
    if (cur.type === draft.type) {
      for (const k of draft.touched) for (const g of GROUPS.find(g => g.includes(k)) || [k]) next.v[g] = draft.v[g];
      Object.assign(next, { touched: draft.touched, dirty: draft.dirty, open: draft.open || next.open, count: draft.count });
    } else if (draft.touched.has('note')) { next.v.note = draft.v.note; next.touched.add('note'); next.dirty = next.open = true; }
    drafts.set(draft.key, next);
    return next;
  }
  function touch(k) {
    d.dirty = true; d.touched.add(k);
    const f = { newpayer: 'payer', from: 'months', to: 'months', month: 'months' }[k] || k;
    const had = d.errors[f] || d.alert; delete d.errors[f]; delete d.errors[k]; d.alert = '';
    return had;
  }

  // ---------- fields ----------
  const err = f => d.errors[f] && h('p', { className: 'error', id: 'e_' + f }, d.errors[f]);
  const bad = (f, hint) => ({ 'aria-invalid': d.errors[f] ? 'true' : null, 'aria-describedby': [d.errors[f] && 'e_' + f, hint && 'h_' + f].filter(Boolean).join(' ') || null });
  function text(k, label, { hint, date, num = true } = {}) {
    const el = h('input', { id: 'f_' + k, type: date ? 'date' : 'text', inputMode: date || !num ? '' : 'decimal', autocomplete: 'off', value: d.v[k] ?? '', ...bad(k, hint),
      oninput: () => {
        d.v[k] = el.value;
        if (touch(k)) { el.removeAttribute('aria-invalid'); $('e_' + k)?.remove(); body.querySelector('.alertbox')?.remove(); }
        receipt();
      } });
    return h('div', { className: 'field' }, h('label', { htmlFor: 'f_' + k }, label), el, hint && h('p', { className: 'sub', id: 'h_' + k }, hint), err(k));
  }
  function chips(k, legend, opts, { set, f = k, value = d.v[k] } = {}) {
    const one = list => h('div', { className: 'chips' }, list.map(([v, t]) => h('label', { className: 'chip' },
      h('input', { type: 'radio', name: 'f_' + k, id: `f_${k}_${v}`, value: v, checked: value === v, ...bad(f), onchange: () => { if (set) set(v); else { d.v[k] = v; touch(k); } render(); } }), h('span', {}, t))));
    return h('fieldset', { className: 'group', id: `f_${k}_set` }, h('legend', {}, legend), one(opts), err(f));
  }
  function select(k, label, opts, set) {
    const el = h('select', { id: 'f_' + k, ...bad('months'), onchange: () => { d.v[k] = el.value; touch(k); set?.(); render(); } }, opts.map(([v, t]) => h('option', { value: v, selected: d.v[k] === v }, t)));
    return h('div', { className: 'field' }, h('label', { htmlFor: 'f_' + k }, label), el);
  }
  const more = (label, ...kids) => h('details', { open: d.open, ontoggle: ev => { d.open = ev.target.open; } }, h('summary', {}, label), ...kids);
  const note = () => text('note', 'Note', { num: false });

  function payers() {
    const latest = Object.create(null);
    for (const e of data().entries) if (e.payer) latest[e.payer] = [latest[e.payer] || '', M.entryDate(e)].sort()[1];
    return [...new Set([...data().payers, d.old?.payer].filter(Boolean))].sort((a, b) => (latest[b] || '').localeCompare(latest[a] || ''));
  }
  function guess() {
    if (['month', 'from', 'to'].some(k => d.touched.has(k)) || d.old) return;
    d.v.month = d.v.from = d.v.to = M.guessMonth(data(), d.v.payer === '+' ? '' : d.v.payer, thisM());
  }
  function monthInfo() {
    const p = d.v.payer, ms = months();
    if (!p || p === '+' || d.old) return null;
    const mine = data().entries.filter(e => e.type === 'cups' && e.payer === p), same = mine.filter(e => ms.length === 1 && e.months.includes(ms[0]));
    if (same.length) return `${p} already has ${cupsText(same.reduce((t, e) => t + M.cupsOf(e) / e.months.length, 0))} for ${M.monthText(ms[0])}.`;
    const last = mine.flatMap(e => e.months).sort().at(-1);
    return last ? `${p}’s last recorded month: ${M.monthText(last)}.` : null;
  }
  // Cups, or the euros paid: people often hand over an amount, not a count.
  function amountField() {
    const v = d.v, eurs = v.unit === 'eur', to = eurs ? 'cups' : 'eur', f = text('cups', eurs ? 'Amount paid, €' : 'Cups');
    const swap = () => {
      const x = M.parseNum(v.cups), p = M.parseNum(v.price);
      if (x !== null && p > 0) v.cups = numText(M.switchUnit(x, to, p));
      v.unit = to; touch('unit'); render(); $('f_cups').focus();
    };
    f.querySelector('input').after(h('button', { type: 'button', className: 'link', id: 'f_unit', onclick: swap }, eurs ? 'Enter cups instead' : 'Enter euros instead'));
    return f;
  }
  function cupsFields() {
    const v = d.v, tm = thisM(), list = [...new Set([M.prevMonth(tm), tm, ...(d.old || v.month === 'other' ? [] : [v.month])])].sort(), info = monthInfo();
    const name = m => m.slice(0, 4) === tm.slice(0, 4) ? M.monthText(m).replace(/ \d+$/, '') : M.monthText(m);
    const out = [chips('payer', 'Who', [...payers().map(p => [p, p]), ['+', 'New']], { set: p => { v.payer = p; touch('payer'); guess(); } })];
    if (v.payer === '+') out.push(text('newpayer', 'New payer name', { num: false }));
    const pick = chips('month', 'Month drunk', [...list.map(m => [m, name(m)]), ['other', 'Other or several']], { f: 'months', set: m => { if (m === 'other' && v.month !== 'other') v.from = v.to = v.month; v.month = m; touch('month'); } });
    if (v.month === 'other') {
      const all = [], first = ['2023-01', v.from, ...data().entries.flatMap(e => e.months || [])].sort()[0], last = [tm, v.from, v.to].sort().at(-1);
      for (let m = first; m <= last; m = M.nextMonth(m)) all.push([m, M.monthText(m)]);
      all.reverse();
      pick.append(h('div', { className: 'pair' }, select('from', 'First month', all, () => { if (d.old ? v.to < v.from : !d.touched.has('to')) v.to = v.from; }), select('to', 'Last month', all)));
      const o = d.old?.months;
      if (o && kept() && o.some((m, i) => i && m !== M.nextMonth(o[i - 1]))) pick.append(h('p', { className: 'sub' }, `Covers ${M.monthsText(o)}. Changing a month replaces this with every month in between.`));
    }
    if (info) pick.append(h('p', { className: 'sub' }, info));
    out.push(pick, amountField(), chips('pay', 'Payment', [['today', 'Paid today'], ['day', 'Another day'], ['no', 'Not paid']]));
    if (v.pay === 'day') out.push(text('paid_on', 'Paid on', { date: true }));
    out.push(more('Price and note', text('price', 'Price per cup, €'), note()));
    return out;
  }
  function fields() {
    const date = () => text('date', 'Date', { date: true }), kgField = hint => text('kg', 'Beans, kg', { hint });
    const cats = [...new Set(['Filters', 'Equipment', 'Other', d.old?.category].filter(Boolean))].map(c => [c, c]);
    switch (d.type) {
      case 'cups': return cupsFields();
      case 'purchase': return [date(), kgField(), text('paid', 'Paid, €', { hint: HINT.paid }), more('Discount and note', text('discount', 'Discount, €', { hint: HINT.discount }), note())];
      case 'weigh': return [date(), kgField(HINT.weigh), more('Note', note())];
      case 'expense': return [chips('category', 'What for', cats), text('amount', 'Amount, €'), date(), more('Note', note())];
      case 'income': return [text('amount', 'Amount, €'), date(), more('Note', note())];
      case 'adjust': return [chips('sign', 'What happened', [['used', 'Used'], ['back', 'Added back']]), kgField(HINT.adjust), date(), more('Note', note())];
      default: return [];
    }
  }
  function typePicker() {
    const other = !FIRST.includes(d.type), go = t => ctx.switchType(t);
    return [chips('type', 'What do you want to add?', [...FIRST.map(t => [t, M.NAMES[t]]), ['other', 'Other']], { set: go, value: other ? 'other' : d.type, f: 'none' }),
      other && chips('kind', 'Which kind?', OTHER.map(t => [t, M.NAMES[t]]), { set: go, value: d.type, f: 'type' })];
  }
  function extras() {
    const del = h('button', { type: 'button', className: 'danger', id: 'deleteEntry', onclick: remove }, 'Delete entry');
    if (d.old.type !== 'adjust') return h('div', { className: 'extras' }, del);
    return h('div', { className: 'extras actions' }, h('button', { type: 'button', className: 'quiet', id: 'wasCount', onclick: () => { d.count = ''; render(); $('f_count').focus(); } }, 'Was a count'), del);
  }
  function countForm() {
    const el = h('input', { id: 'f_count', inputMode: 'decimal', autocomplete: 'off', value: d.count, ...bad('count', true), oninput: () => { d.count = el.value; d.dirty = true; if (d.errors.count) { delete d.errors.count; el.removeAttribute('aria-invalid'); $('e_count')?.remove(); } } });
    return [h('div', { className: 'field' }, h('label', { htmlFor: 'f_count' }, `Weight on ${M.dayText(d.old.date)}, kg`), el, h('p', { className: 'sub', id: 'h_count' }, 'Changes this to a weigh-in and removes its note.'), err('count')),
      h('div', { className: 'actions' }, h('button', { className: 'primary' }, 'Change to weigh-in'), h('button', { type: 'button', className: 'link', onclick: () => { d.count = null; d.dirty = d.touched.size > 0; delete d.errors.count; render(); $('wasCount').focus(); } }, 'Cancel'))];
  }
  function render() {
    const id = body.contains(document.activeElement) ? document.activeElement.id : null, counting = d.count !== null;
    $('entryTitle').textContent = d.old ? 'Edit ' + M.NAMES[d.type].toLowerCase() : 'Add entry';
    const inner = counting ? countForm() : [
      d.restored && !ctx.pending(d.id) && h('p', { className: 'note' }, 'Draft restored. ', h('button', { type: 'button', className: 'link', onclick: () => { const { key, type, old } = d; drop(); drafts.set(key, d = fresh(key, type, old && (data().entries.find(e => e.id === old.id) || old))); render(); $('entryTitle').focus(); } }, 'Start again')),
      ...(d.old ? [] : typePicker()), ...fields(), d.old && extras()].filter(Boolean);
    body.replaceChildren(h('fieldset', { disabled: saving }, d.alert && h('p', { className: 'alertbox', role: 'alert' }, d.alert), h('p', { className: 'sub', id: 'dayNote', role: 'status', hidden: true }), ...inner));
    $('entrySave').hidden = $('receipt').hidden = counting;
    $('entrySave').textContent = saving ? 'Saving…' : 'Save';
    $('entrySave').setAttribute('aria-disabled', String(saving));
    if (id) $(id)?.focus({ preventScroll: true });
    receipt();
  }

  // ---------- reading ----------
  const kept = () => { const o = d.old?.months; return !!o && d.v.month === 'other' && o[0] === d.v.from && o.at(-1) === d.v.to; };
  function months() {
    const v = d.v;
    if (kept()) return [...d.old.months];
    if (v.month !== 'other') return v.month ? [v.month] : [];
    const out = []; for (let m = v.from; m && m <= v.to; m = M.nextMonth(m)) out.push(m);
    return out;
  }
  // The same values feed the receipt and the save.
  function read() {
    const v = d.v, n = k => M.parseNum(v[k] ?? '') ?? NaN, e = { type: d.type }, errors = {};
    if (d.type === 'cups') {
      const typed = v.newpayer.trim();
      e.payer = v.payer === '+' ? data().payers.find(p => p.toLowerCase() === typed.toLowerCase()) || typed : v.payer;
      if (v.payer === '+' && !typed) errors.newpayer = 'Enter the new name.';
      e.months = months();
      if (v.month === 'other' && v.to < v.from) errors.months = 'The last month is before the first.';
      e.price = n('price'); e.amount = M.amountFor(n('cups'), v.unit, e.price);
      if (d.old && v.unit !== 'eur' && n('cups') === +M.cupsOf(d.old).toFixed(2) && e.price === d.old.price) e.amount = d.old.amount;
      e.paid_on = v.pay === 'no' ? null : v.pay === 'today' ? ctx.today() : v.paid_on || null;
      if (v.pay === 'day' && !v.paid_on) errors.paid_on = 'Choose the day it was paid, or choose Not paid.';
    } else e.date = v.date;
    if (['purchase', 'weigh'].includes(d.type)) e.kg = n('kg');
    if (d.type === 'adjust') { const x = n('kg'); e.kg = x > 0 ? (v.sign === 'used' ? -x : x) : NaN; }
    if (d.type === 'purchase') { e.paid = n('paid'); e.discount = v.discount.trim() ? n('discount') : 0; }
    if (d.type === 'expense') e.category = v.category;
    if (['expense', 'income'].includes(d.type)) e.amount = n('amount');
    e.note = (v.note || '').trim();
    for (const { field, message } of M.check(e)) if (!errors[field] && !(field === 'payer' && errors.newpayer)) errors[field] = message;
    if (d.type === 'cups' && v.unit === 'eur' && errors.cups) errors.cups = 'Enter the amount paid, above 0.';
    return { e, errors };
  }
  function estimate(date) {
    const rest = { ...data(), entries: data().entries.filter(e => !(e.type === 'weigh' && e.date === date)) };
    return M.stockSeries(rest, date).points.find(p => p.date === date)?.kg;
  }
  function summaryLine() {
    const { e, errors } = read();
    if (Object.keys(errors).length) return 'Fill in the fields below.';
    const on = e.type === 'cups' ? e.paid_on : e.date, day = on && M.dayText(on), later = on > ctx.today() ? ' This date is in the future.' : '';
    const est = e.type === 'weigh' && !d.old ? estimate(e.date) : null;
    return {
      cups: () => `${e.payer}, ${M.monthsText(e.months)}, ${cupsText(M.cupsOf(e))} × ${price(e.price)} = ${eur(e.amount)}, ${!on ? 'not paid' : d.v.pay === 'today' ? `paid today (${day})` : 'paid ' + day}`,
      purchase: () => `${+e.kg.toFixed(2)} kg for ${eur(e.paid)} = ${eur(e.paid / e.kg)} per kg, ${day}`,
      weigh: () => `${kg(e.kg)} on ${day}` + (est == null ? '' : `. The estimate for that day is ${kg(est)}.`),
      expense: () => `${e.category}, ${eur(e.amount)}, ${day}`,
      income: () => `${eur(e.amount)} in, ${day}`,
      adjust: () => `${kg(Math.abs(e.kg))} ${e.kg < 0 ? 'used' : 'added back'}, ${day}`,
    }[e.type]() + (later && '.' + later);
  }
  function receipt() { $('receipt').textContent = summaryLine(); }

  // ---------- saving ----------
  async function run(op, done, again = 'Press Save again.') {
    const draft = d, at = body.contains(document.activeElement) ? document.activeElement.id : null;
    saving = true; draft.alert = ''; render();
    const r = await ctx.commit(op);
    saving = false;
    const here = dlg.open && d === draft;
    if (r.ok) { drafts.delete(draft.key); if (here) ctx.close(); else if (dlg.open) render(); done(r.rec); return; }
    draft.alert = r.uncertain ? `GitHub did not answer. It may have been saved. ${again}` : `${r.message} Nothing was saved.${r.expired ? ' Lock and open again with a new token.' : ''}`;
    draft.dirty = true;
    if (r.stale) {
      const next = rebase(draft); if (here) d = next;
      // A name that is no longer in the ledger must be chosen again.
      if (next.type === 'cups' && next.v.payer && next.v.payer !== '+' && !data().payers.includes(next.v.payer)) next.v.payer = '';
    }
    if (here) { render(); body.scrollTop = 0; if (at) ($(at) || $('entrySave')).focus({ preventScroll: true }); }
    else { if (dlg.open) render(); ctx.toast(draft.alert, { link: ['Open draft', draft.old ? '#/edit/' + draft.id : '#/add/' + draft.type] }); }
  }
  const changed = () => Object.assign(new Error('This entry was changed somewhere else. The new version is now shown, with what you typed kept.'), { stale: true });
  const gone = () => Object.assign(new Error('That entry was deleted elsewhere.'), { stale: true });
  function remove() {
    if (saving) return;
    const { id, old } = d;
    run({ id, message: 'Delete ' + old.type, make: () => null }, rec => ctx.toast(`Deleted: ${describe(old)}, ${old.type === 'cups' ? M.monthsText(old.months) : M.dayText(old.date)}.`, { rec }), 'Press Delete entry again.');
  }
  function showErrors() {
    if (['price', 'discount', 'note'].some(k => d.errors[k])) d.open = true;
    render();
    const first = body.querySelector('[aria-invalid=true]:checked') || body.querySelector('[aria-invalid=true]');
    first?.focus(); first?.scrollIntoView({ block: 'center' });
  }
  $('entryForm').addEventListener('submit', ev => {
    ev.preventDefault();
    if (saving) return;
    const { id, old, type } = d;
    if (d.count !== null) {
      const n = M.parseNum(d.count);
      if (n === null || n < 0) { d.errors.count = 'Enter the weight in kg, 0 or more.'; return showErrors(); }
      return run({ id, message: 'Change adjustment to weigh-in', make: (cur, retry) => { if (!cur) throw gone(); if (!same(cur, old) && !retry) throw changed(); return { ...cur, type: 'weigh', kg: n, note: '' }; } }, rec => ctx.toast('Changed to a weigh-in.', { rec }), 'Press Change to weigh-in again.');
    }
    const { e, errors } = read();
    if (Object.keys(errors).length) { d.errors = errors; return showErrors(); }
    const what = describe(e) + (e.type === 'cups' ? ', ' + eur(e.amount) : e.type === 'purchase' ? ', ' + eur(e.paid) : ['expense', 'income'].includes(e.type) ? ', ' + eur(e.amount) : ', ' + kg(Math.abs(e.kg)));
    const newPayer = e.type === 'cups' && d.v.payer === '+' ? e.payer : null;
    if (old) run({ id, newPayer, message: 'Edit ' + type, make: (cur, retry) => { if (!cur) throw gone(); if (!same(cur, old) && !retry) throw changed(); return { ...cur, ...e, id }; } }, rec => ctx.toast(`Changed: ${what}.`, { rec }));
    else run({ id, add: true, newPayer, message: 'Add ' + type, make: (cur, retry) => { if (cur && !retry) throw changed(); return { id, ...e }; } }, rec => ctx.toast(`Added: ${what}.`, { rec, link: ['Add another', '#/add/' + type] }), 'Press Save again: it will not be added twice.');
  });
  $('entryClose').addEventListener('click', () => { if (!saving) ctx.close(); });
  dlg.addEventListener('cancel', ev => { ev.preventDefault(); if (!saving) ctx.close(); });
  // The close event comes late: skip it when the page closed the dialog itself.
  let own = false;
  dlg.addEventListener('close', () => { if (own) own = false; else ctx.closed(); });

  return {
    open,
    hide: () => { if (dlg.open) { own = true; dlg.close(); } },
    isOpen: () => dlg.open,
    editing: () => dlg.open && !!d.old,
    receipt: () => receipt(),
    dirty: () => saving || [...drafts.values()].some(x => x.dirty && (!x.old || data().entries.some(e => e.id === x.id))),
    // Other changes were saved, undone or loaded while the dialog is open. An untouched new entry just redraws.
    refresh() {
      if (!dlg.open || saving) return;
      if (d.old) { const next = rebase(d); if (next !== d) { d = next; render(); } } else if (!d.dirty) render();
    },
    // Untouched defaults of add drafts follow the calendar; everything else stays.
    newDay(was, now) {
      let changed = false; const current = d;
      for (d of drafts.values()) {
        if (d.old || d.type === 'other') continue;
        if (d.type === 'cups') { const m = d.v.month; guess(); changed ||= d === current && m !== d.v.month; }
        else if (!d.touched.has('date')) { const r = M.rollDefaults({ date: d.v.date }, was, now); if (r.date) { d.v.date = r.date; changed ||= d === current; } }
      }
      d = current;
      if (!dlg.open) return;
      render();
      if (changed) { const n = $('dayNote'); n.hidden = false; n.textContent = 'New day: the dates were updated.'; }
    },
  };
}
