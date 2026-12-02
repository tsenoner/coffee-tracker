// The add and edit dialog. Drafts live in memory only and survive closing the dialog.
import * as M from './model.js';
import { h } from './charts.js';
import { eur, kg, cupsText, describe } from './views.js';

const $ = id => document.getElementById(id);
const OTHER = ['weigh', 'expense', 'income', 'adjust'], RECENT = 5;
// What the summary line asks for while a field is missing or wrong.
const NEEDED = { payer: 'who', newpayer: 'name', months: 'month', eur: 'amount', cups: 'cups', price: 'price', paid_on: 'day paid', date: 'date', kg: 'weight', paid: 'amount paid', amount: 'amount', discount: 'discount', category: 'what for' };
const HINT = {
  paid: 'After any discount.', discount: 'Only used to show the normal price.',
  weigh: 'All beans at the end of the day, including any bought that day. This replaces the estimate.',
  adjust: 'For something known, such as an event.',
};
const numText = x => x == null ? '' : String(x);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// Fields that only make sense together.
const GROUPS = [['payer', 'newpayer'], ['month', 'from', 'to'], ['pay', 'paid_on'], ['eur', 'cups', 'unit']];
const price = p => +p.toFixed(2) === p ? eur(p) : '€' + p;

export function entryDialog(ctx) {
  const dlg = $('entry'), body = $('entryBody'), drafts = new Map();
  let d = null, saving = false;
  const data = () => ctx.state.data, thisM = () => ctx.today().slice(0, 7);

  // ---------- drafts ----------
  function fresh(key, type, old) {
    const v = { note: old?.note || '' }, on = old?.date || ctx.today();
    const draft = { key, type, old, id: old ? old.id : crypto.randomUUID(), v, touched: new Set(), dirty: false, errors: {}, open: false, alert: '', restored: false, count: null, order: [], showAll: false, added: null };
    if (type === 'cups') {
      // A payment is money handed over (euros, paid); a tally is cups from the paper sheet (not paid yet).
      const job = old && !old.paid_on ? 'tally' : 'pay';
      Object.assign(v, { job, payer: old?.payer || '', newpayer: '', find: '', eur: old?.paid_on ? old.amount.toFixed(2) : '', cups: old ? numText(+M.cupsOf(old).toFixed(2)) : '',
        unit: job === 'pay' ? 'eur' : 'cups', price: String(old?.price ?? data().settings.price), pay: old?.paid_on ? 'day' : 'today', paid_on: old?.paid_on || '' });
      draft.order = payers(old);
      const guess = M.guessMonth(data(), v.payer, thisM());
      v.from = old?.months[0] || guess; v.to = old?.months.at(-1) || guess;
      v.month = v.from === v.to && [M.prevMonth(thisM()), thisM()].includes(v.from) ? v.from : old ? 'other' : guess;
      draft.open = !!old && (!!old.note || old.price !== data().settings.price);
    } else if (type !== 'other') {
      Object.assign(v, { date: on, kg: numText(old && Math.abs(old.kg)), paid: numText(old?.paid), discount: old?.discount ? numText(old.discount) : '', amount: numText(old?.amount), category: old?.category || 'Filters', sign: old?.kg > 0 ? 'back' : 'used', from: old?.type === 'income' ? old.payer || '' : '' });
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
    if (!was) d.added = null; // "Added …" belongs to the run that just ended
    render();
    if (!was) {
      dlg.showModal();
      body.scrollTop = 0;
      // Not the search field: on a phone its keyboard would cover the recent people.
      (d.old ? $('entryTitle') : body.querySelector('#people :checked') || body.querySelector('#people input') || $('entryTitle')).focus();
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
  function chips(k, legend, opts, { set, f = k, value = d.v[k], seg = false } = {}) {
    const one = list => h('div', { className: seg ? 'chips seg' : 'chips' }, list.map(([v, t]) => h('label', { className: 'chip' },
      h('input', { type: 'radio', name: 'f_' + k, id: `f_${k}_${v}`, value: v, checked: value === v, ...bad(f), onchange: () => { if (set) set(v); else { d.v[k] = v; touch(k); } render(); } }), h('span', {}, t))));
    return h('fieldset', { className: 'group', id: `f_${k}_set` }, h('legend', {}, legend), one(opts), err(f));
  }
  function select(k, label, opts, set) {
    const el = h('select', { id: 'f_' + k, ...bad('months'), onchange: () => { d.v[k] = el.value; touch(k); set?.(); render(); } }, opts.map(([v, t]) => h('option', { value: v, selected: d.v[k] === v }, t)));
    return h('div', { className: 'field' }, h('label', { htmlFor: 'f_' + k }, label), el);
  }
  const more = (label, ...kids) => h('details', { open: d.open, ontoggle: ev => { d.open = ev.target.open; } }, h('summary', {}, label), ...kids);
  const note = () => text('note', 'Note', { num: false });

  // Everyone, most recent activity first. Worked out when a draft starts, so rows never jump while it is open.
  function payers(old = d?.old) {
    const latest = Object.create(null);
    for (const e of data().entries) if (e.payer) latest[e.payer] = [latest[e.payer] || '', M.entryDate(e)].sort()[1];
    return [...new Set([...data().payers, old?.payer].filter(Boolean))].sort((a, b) => (latest[b] || '').localeCompare(latest[a] || ''));
  }
  function guess() {
    if (['month', 'from', 'to'].some(k => d.touched.has(k)) || d.old) return;
    d.v.month = d.v.from = d.v.to = d.v.job === 'tally' ? M.prevMonth(thisM()) : M.guessMonth(data(), d.v.payer === '+' ? '' : d.v.payer, thisM());
  }
  function setJob(j) {
    const v = d.v, p = M.parseNum(v.price);
    if (v.job === j) return;
    v.job = j; touch('job');
    if (j === 'tally') v.unit = 'cups';
    else if (v.unit === 'cups') { const c = M.parseNum(v.cups); v.eur = c > 0 && p > 0 ? M.round2(c * p).toFixed(2) : ''; if (!v.cups) v.unit = 'eur'; }
    guess();
  }
  // Who: the most recent people, a search over everyone, and adding someone new. Plain radios, so arrow keys
  // and screen readers work as usual; a checked person always stays visible.
  let said;
  const announce = t => { clearTimeout(said); said = setTimeout(() => { $('entryStatus').textContent = t; }, 500); };
  function whoField() {
    const v = d.v, all = d.order, list = h('div', { className: 'people', id: 'people' }), count = h('p', { className: 'sub', id: 'findCount' });
    // A different person's debt is a different decision, so the settle tick starts over.
    const pick = p => { v.payer = p; v.find = ''; v.settle = false; touch('payer'); guess(); render(); };
    const add = h('button', { type: 'button', className: 'link', id: 'addPerson', onclick: () => { v.payer = '+'; v.newpayer = v.find.trim(); v.find = ''; v.settle = false; touch('payer'); guess(); render(); $('f_newpayer').focus(); } });
    const more = h('button', { type: 'button', className: 'link', id: 'showAll', onclick: () => { d.showAll = !d.showAll; fill(); } });
    const row = p => h('label', { className: 'person' }, h('input', { type: 'radio', name: 'f_payer', id: 'f_payer_' + p, value: p, checked: v.payer === p, ...bad('payer'), onchange: () => pick(p) }), h('span', {}, p));
    const hits = () => { const q = v.find.trim(); return q ? M.findPeople(all, q) : d.showAll ? [...all].sort((a, b) => a.localeCompare(b)) : all.slice(0, RECENT); };
    function fill() {
      const q = v.find.trim(), shown = hits(), rows = v.payer && v.payer !== '+' && !shown.includes(v.payer) ? [...shown, v.payer] : shown;
      list.replaceChildren(...rows.map(row)); list.hidden = !rows.length;
      count.hidden = !q; count.textContent = !q ? '' : shown.length ? `${shown.length} of ${all.length} people` : `No one matches “${q}”.`;
      add.hidden = !q || all.some(p => M.sameName(p, q)); add.textContent = `Add “${q}” as new person`;
      more.hidden = !!q || all.length <= RECENT; more.textContent = d.showAll ? 'Show fewer' : `Show everyone (${all.length})`;
    }
    const find = h('input', { id: 'f_find', type: 'text', autocomplete: 'off', spellcheck: false, value: v.find, 'aria-describedby': 'findCount',
      oninput: () => { v.find = find.value; fill(); announce(count.textContent); },
      onkeydown: ev => {
        // Enter would save the whole form: pick the top match instead.
        if (ev.key === 'Enter') { ev.preventDefault(); const top = hits()[0]; if (top) { pick(top); $(v.job === 'tally' ? 'f_cups' : 'f_eur')?.focus(); } else if (!add.hidden) add.click(); }
        else if (ev.key === 'Escape' && find.value) { ev.preventDefault(); ev.stopPropagation(); v.find = find.value = ''; fill(); }
      } });
    fill();
    return h('fieldset', { className: 'group', id: 'f_payer_set' }, h('legend', {}, v.job === 'tally' ? 'Who drank?' : 'Who paid?'),
      h('div', { className: 'field find' }, h('label', { htmlFor: 'f_find' }, 'Find a person'), find, count), list, add, more, err('payer'));
  }
  function monthInfo() {
    const p = d.v.payer, ms = months();
    if (!p || p === '+' || d.old) return null;
    const mine = data().entries.filter(e => e.type === 'cups' && e.payer === p), same = mine.filter(e => ms.length === 1 && e.months.includes(ms[0]));
    if (same.length) return `${p} already has ${cupsText(same.reduce((t, e) => t + M.cupsOf(e) / e.months.length, 0))} for ${M.monthText(ms[0])}.`;
    const last = mine.flatMap(e => e.months).sort().at(-1);
    return last ? `${p}’s last recorded month: ${M.monthText(last)}.` : null;
  }
  // A payment shows euros and cups side by side: the one typed last is exact and the other follows.
  // A tally takes cups only, with what they cost underneath.
  function amountFields() {
    const v = d.v, p = () => M.parseNum(v.price);
    if (v.job === 'tally') {
      const f = text('cups', 'Cups'), owed = h('p', { className: 'sub', id: 'h_owed' });
      const show = () => { const c = M.parseNum(v.cups); owed.textContent = c > 0 && p() > 0 ? `= ${eur(M.round2(c * p()))} owed` : ''; };
      f.querySelector('input').addEventListener('input', show); f.querySelector('input').after(owed); show();
      d.resync = show;
      return f;
    }
    const fe = text('eur', 'Amount paid, €'), fc = text('cups', 'Cups'), ie = fe.querySelector('input'), ic = fc.querySelector('input');
    const mark = () => { ie.classList.toggle('derived', v.unit !== 'eur'); ic.classList.toggle('derived', v.unit !== 'cups'); };
    const sync = from => {
      v.unit = from;
      if (from === 'eur') { const c = M.parseMoney(v.eur); ic.value = v.cups = c > 0 && p() > 0 ? numText(+M.cupsFor(c, p()).toFixed(2)) : ''; }
      else { const c = M.parseNum(v.cups); ie.value = v.eur = c > 0 && p() > 0 ? M.round2(c * p()).toFixed(2) : ''; }
      mark(); receipt();
    };
    ie.addEventListener('input', () => { d.touched.add('unit'); sync('eur'); }); ic.addEventListener('input', () => { d.touched.add('unit'); sync('cups'); });
    // Select on focus, so typing replaces the old number instead of adding to it.
    for (const i of [ie, ic]) i.addEventListener('focus', () => i.select());
    mark(); d.resync = () => sync(v.unit);
    return h('div', { className: 'field' }, h('div', { className: 'pair money' }, fe, fc), h('p', { className: 'sub' }, 'Fill in either one; the other follows.'));
  }
  // When money comes in from someone who owes, offer to settle that first. Off until ticked:
  // a forgotten tick leaves the debt visible under Still owed, a wrong one would hide it.
  function settleBox() {
    const v = d.v;
    if (v.job !== 'pay' || !v.payer || v.payer === '+' || d.old) return null;
    const s = M.settlement(data(), v.payer, 0);
    if (!s.owed.length) return null;
    return h('div', { className: 'note settle' },
      h('p', {}, `${v.payer} owes ${eur(s.owedCents / 100)} for ${M.monthsText(s.months)} (${cupsText(s.owed.reduce((t, e) => t + M.cupsOf(e), 0))}).`),
      h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'f_settle', checked: !!v.settle, onchange: ev => { v.settle = ev.target.checked; touch('settle'); receipt(); } }), h('span', {}, 'Settle that from this payment')));
  }
  function cupsFields() {
    const v = d.v, tm = thisM(), list = [...new Set([M.prevMonth(tm), tm, ...(d.old || v.month === 'other' ? [] : [v.month])])].sort(), info = monthInfo();
    const out = [d.old && chips('job', 'Paid?', [['pay', 'Paid'], ['tally', 'Not paid yet']], { set: setJob, seg: true }), whoField()];
    if (v.payer === '+') out.push(text('newpayer', 'New person', { num: false, hint: 'Their full name, as others in the lab will see it.' }));
    out.push(settleBox());
    out.push(amountFields());
    const pick = chips('month', 'Month drunk', [...list.map(m => [m, M.monthText(m)]), ['other', 'Other or several']], { f: 'months', set: m => { if (m === 'other' && v.month !== 'other') v.from = v.to = v.month; v.month = m; touch('month'); } });
    if (v.month === 'other') {
      const all = [], first = ['2023-01', v.from, ...data().entries.flatMap(e => e.months || [])].sort()[0], last = [tm, v.from, v.to].sort().at(-1);
      for (let m = first; m <= last; m = M.nextMonth(m)) all.push([m, M.monthText(m)]);
      all.reverse();
      pick.append(h('div', { className: 'pair' }, select('from', 'First month', all, () => { if (d.old ? v.to < v.from : !d.touched.has('to')) v.to = v.from; }), select('to', 'Last month', all)));
      const o = d.old?.months;
      if (o && kept() && o.some((m, i) => i && m !== M.nextMonth(o[i - 1]))) pick.append(h('p', { className: 'sub' }, `Covers ${M.monthsText(o)}. Changing a month replaces this with every month in between.`));
    }
    if (info) pick.append(h('p', { className: 'sub' }, info));
    out.push(pick);
    if (v.job === 'tally') out.push(h('p', { className: 'sub' }, 'Not paid yet: it will show under Still owed.'));
    else {
      out.push(chips('pay', 'Paid', [['today', `Today, ${M.dayText(ctx.today())}`], ['day', 'Another day']]));
      if (v.pay === 'day') out.push(text('paid_on', 'Paid on', { date: true }));
    }
    const pr = text('price', 'Price per cup, €');
    pr.querySelector('input').addEventListener('input', () => d.resync?.());
    out.push(more('Price and note', pr, note()));
    return out.filter(Boolean);
  }
  function fields() {
    const date = () => text('date', 'Date', { date: true }), kgField = hint => text('kg', 'Beans, kg', { hint });
    // Other income can name who paid: a lump sum for coffee they never tracked then shows up beside their cups.
    const fromField = () => {
      const el = h('select', { id: 'f_from', onchange: () => { d.v.from = el.value; touch('from'); receipt(); } },
        h('option', { value: '' }, 'Nobody in particular'), payers().map(p => h('option', { value: p, selected: d.v.from === p }, p)));
      return h('div', { className: 'field' }, h('label', { htmlFor: 'f_from' }, 'From whom (optional)'), el, h('p', { className: 'sub' }, 'For a lump sum someone paid for coffee they did not track.'));
    };
    const cats = [...new Set(['Filters', 'Equipment', 'Other', d.old?.category].filter(Boolean))].map(c => [c, c]);
    switch (d.type) {
      case 'cups': return cupsFields();
      case 'purchase': return [date(), kgField(), text('paid', 'Paid, €', { hint: HINT.paid }), more('Discount and note', text('discount', 'Discount, €', { hint: HINT.discount }), note())];
      case 'weigh': return [date(), kgField(HINT.weigh), more('Note', note())];
      case 'expense': return [chips('category', 'What for', cats), text('amount', 'Amount, €'), date(), more('Note', note())];
      case 'income': return [text('amount', 'Amount, €'), fromField(), date(), more('Note', note())];
      case 'adjust': return [chips('sign', 'What happened', [['used', 'Used'], ['back', 'Added back']]), kgField(HINT.adjust), date(), more('Note', note())];
      default: return [];
    }
  }
  // The job sets the unit, the month and whether it is paid, so a tally can't pick up "paid today" by accident.
  function typePicker() {
    const other = !['cups', 'purchase'].includes(d.type), go = t => ctx.switchType(t);
    const set = t => { if (t === 'pay' || t === 'tally') { if (d.type !== 'cups') go('cups'); setJob(t); } else go(t); };
    return [chips('type', 'What are you recording?', [['pay', 'Payment'], ['tally', 'Tally'], ['purchase', 'Beans'], ['other', 'Other']], { set, value: d.type === 'cups' ? d.v.job : other ? 'other' : d.type, f: 'none', seg: true }),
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
      d.added && h('p', { className: 'note' }, d.added.text, d.added.rec && [' ', h('button', { type: 'button', className: 'link', id: 'undoAdded', onclick: undoAdded }, 'Undo')]),
      ...(d.old ? [] : typePicker()), ...fields(), d.old && extras()].filter(Boolean);
    body.replaceChildren(h('fieldset', { disabled: saving }, d.alert && h('p', { className: 'alertbox', role: 'alert' }, d.alert), h('p', { className: 'sub', id: 'dayNote', role: 'status', hidden: true }), ...inner));
    $('entrySave').hidden = $('receipt').hidden = counting;
    $('entryAnother').hidden = counting || !!d.old;
    $('entrySave').textContent = saving ? 'Saving…' : 'Save';
    for (const b of ['entrySave', 'entryAnother']) $(b).setAttribute('aria-disabled', String(saving));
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
      const typed = v.newpayer.trim(), pay = v.job === 'pay', euros = pay && v.unit === 'eur';
      e.payer = v.payer === '+' ? data().payers.find(p => M.sameName(p, typed)) || typed : v.payer;
      if (v.payer === '+' && !typed) errors.newpayer = 'Enter the new person’s name.';
      e.months = months();
      if (v.month === 'other' && v.to < v.from) errors.months = 'The last month is before the first.';
      e.price = n('price');
      if (euros) {
        const c = M.parseMoney(v.eur);
        e.amount = c === null ? NaN : c / 100;
        if (!v.eur.trim()) errors.eur = 'Enter the amount paid, like 18,30.';
        else if (c === null) errors.eur = 'Enter euros and cents, like 18,30.';
        else if (c <= 0) errors.eur = 'The amount must be more than €0.';
      } else {
        e.amount = M.round2(n('cups') * e.price);
        if (d.old && n('cups') === +M.cupsOf(d.old).toFixed(2) && e.price === d.old.price) e.amount = d.old.amount;
      }
      e.paid_on = !pay ? null : v.pay === 'today' ? ctx.today() : v.paid_on || null;
      if (pay && v.pay === 'day' && !v.paid_on) errors.paid_on = 'Choose the day it was paid.';
      else if (pay && v.pay === 'day' && v.paid_on > ctx.today()) errors.paid_on = 'The day paid must be today or earlier.';
    } else e.date = v.date;
    if (['purchase', 'weigh'].includes(d.type)) e.kg = n('kg');
    if (d.type === 'adjust') { const x = n('kg'); e.kg = x > 0 ? (v.sign === 'used' ? -x : x) : NaN; }
    if (d.type === 'purchase') { e.paid = n('paid'); e.discount = v.discount.trim() ? n('discount') : 0; }
    if (d.type === 'expense') e.category = v.category;
    if (['expense', 'income'].includes(d.type)) e.amount = n('amount');
    // undefined, not '', so an edit that clears it drops the field.
    if (d.type === 'income') e.payer = v.from || undefined;
    e.note = (v.note || '').trim();
    for (const { field, message } of M.check(e)) if (!errors[field] && !(field === 'payer' && errors.newpayer)) errors[field] = message;
    // With euros typed, the cups box only follows; its problems are the amount's.
    if (d.type === 'cups' && v.job === 'pay' && v.unit === 'eur') delete errors.cups;
    // Settling: the owed cups get this payment's date and only the rest becomes new cups.
    let settle = null;
    if (d.type === 'cups' && v.settle && v.job === 'pay' && !d.old && v.payer && v.payer !== '+') {
      const s = M.settlement(data(), e.payer, Math.round(e.amount * 100)), f = v.unit === 'eur' ? 'eur' : 'cups';
      if (s.owed.length) settle = s;
      if (settle && s.restCents < 0 && Number.isFinite(e.amount) && !errors[f]) errors[f] = `That is less than the ${eur(s.owedCents / 100)} owed. Enter at least that, or untick Settle.`;
    }
    return { e, errors, settle };
  }
  function estimate(date) {
    const rest = { ...data(), entries: data().entries.filter(e => !(e.type === 'weigh' && e.date === date)) };
    return M.stockSeries(rest, date).points.find(p => p.date === date)?.kg;
  }
  function summaryLine() {
    const { e, errors, settle } = read();
    const order = Object.keys(NEEDED), keys = Object.keys(errors).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (keys.length) return 'Still needed: ' + [...new Set(keys.map(k => NEEDED[k] || k))].join(', ') + '.';
    const on = e.type === 'cups' ? e.paid_on : e.date, day = on && M.dayText(on), later = on > ctx.today() ? ' This date is in the future.' : '';
    const est = e.type === 'weigh' && !d.old ? estimate(e.date) : null;
    return {
      cups: () => {
        const paid = !on ? 'not paid yet' : d.v.pay === 'today' ? `paid today (${day})` : 'paid ' + day, at = e.price === data().settings.price ? '' : ` at ${price(e.price)}`;
        // "€20.00 ≈ 33.3 cups" when the cups are rounded, "€18.30 = 30.5 cups" when exact.
        const asCups = amount => { const c = amount / e.price; return `${eur(amount)} ${+c.toFixed(1) === +c.toFixed(6) ? '=' : '≈'} ${cupsText(c)}${at}`; };
        if (settle) {
          const rest = settle.restCents / 100, owed = `${eur(settle.owedCents / 100)} settles ${M.monthsText(settle.months)}`;
          return `${e.payer}, ${eur(e.amount)} ${paid}: ${owed}` + (rest > 0 ? `, ${asCups(rest)} for ${M.monthsText(e.months)}` : '');
        }
        const what = d.v.job === 'pay' && d.v.unit === 'eur' ? asCups(e.amount) : `${cupsText(M.cupsOf(e))}${at} = ${eur(e.amount)}`;
        return `${e.payer}, ${M.monthsText(e.months)}, ${what}, ${paid}`;
      },
      purchase: () => `${+e.kg.toFixed(2)} kg for ${eur(e.paid)} = ${eur(e.paid / e.kg)} per kg, ${day}`,
      weigh: () => `${kg(e.kg)} on ${day}` + (est == null ? '' : `. The estimate for that day is ${kg(est)}.`),
      expense: () => `${e.category}, ${eur(e.amount)}, ${day}`,
      income: () => `${eur(e.amount)} in${e.payer ? ' from ' + e.payer : ''}, ${day}`,
      adjust: () => `${kg(Math.abs(e.kg))} ${e.kg < 0 ? 'used' : 'added back'}, ${day}`,
    }[e.type]() + (later && '.' + later);
  }
  function receipt() { $('receipt').textContent = summaryLine(); }

  // ---------- saving ----------
  // stay: the text of what was added, to keep the dialog open for the next one.
  async function run(op, done, again = 'Press Save again.', stay = null) {
    const draft = d, at = body.contains(document.activeElement) ? document.activeElement.id : null;
    saving = true; draft.alert = ''; render();
    const r = await ctx.commit(op);
    saving = false;
    const here = dlg.open && d === draft;
    if (r.ok) {
      drafts.delete(draft.key);
      if (here && stay) return another(draft, r.rec, stay);
      if (here) ctx.close(); else if (dlg.open) render(); done(r.rec); return;
    }
    draft.alert = r.uncertain ? `GitHub did not answer. It may have been saved. ${again}` : `${r.message} Nothing was saved.${r.expired ? ' Lock and open again with a new token.' : ''}`;
    draft.dirty = true;
    if (r.stale) {
      const next = rebase(draft); if (here) d = next;
      // A name that is no longer in the ledger must be chosen again, from the current list.
      if (next.type === 'cups') { next.order = payers(next.old); if (next.v.payer && next.v.payer !== '+' && !data().payers.includes(next.v.payer)) next.v.payer = ''; }
    }
    if (here) { render(); body.scrollTop = 0; if (at) ($(at) || $('entrySave')).focus({ preventScroll: true }); }
    else { if (dlg.open) render(); ctx.toast(draft.alert, { link: ['Open draft', draft.old ? '#/edit/' + draft.id : '#/add/' + draft.type] }); }
  }
  // Save and add another: a fresh entry of the same kind that keeps the job and payment, and for a tally the month.
  // Who and the amount start empty; the kept values go when the dialog closes.
  function another(prev, rec, what) {
    const pv = prev.v;
    d = fresh(prev.key, prev.type);
    if (prev.type === 'cups') {
      Object.assign(d.v, { job: pv.job, unit: pv.job === 'tally' ? 'cups' : 'eur', pay: pv.pay, paid_on: pv.paid_on, price: pv.price });
      if (pv.job === 'tally') { Object.assign(d.v, { month: pv.month, from: pv.from, to: pv.to }); d.touched.add('month'); } else guess();
      d.order = prev.order;
    } else if (pv.date) d.v.date = pv.date;
    d.added = { text: `Added: ${what}.`, rec };
    drafts.set(d.key, d); render(); body.scrollTop = 0;
    $('entryStatus').textContent = d.added.text;
    (body.querySelector('#people input') || $('entryTitle')).focus();
  }
  async function undoAdded() {
    const a = d.added;
    if (!a?.rec || saving) return;
    const r = await ctx.undo(a.rec);
    if (d.added === a) d.added = r.ok ? { text: 'Undone.' } : null;
    if (!r.ok) d.alert = r.message;
    render();
    $('entryStatus').textContent = r.ok ? 'Undone.' : r.message;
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
    const { id, old, type } = d, stay = ev.submitter?.id === 'entryAnother' && !old;
    if (d.count !== null) {
      const n = M.parseNum(d.count);
      if (n === null || n < 0) { d.errors.count = 'Enter the weight in kg, 0 or more.'; return showErrors(); }
      return run({ id, message: 'Change adjustment to weigh-in', make: (cur, retry) => { if (!cur) throw gone(); if (!same(cur, old) && !retry) throw changed(); return { ...cur, type: 'weigh', kg: n, note: '' }; } }, rec => ctx.toast('Changed to a weigh-in.', { rec }), 'Press Change to weigh-in again.');
    }
    const { e, errors, settle } = read();
    if (Object.keys(errors).length) { d.errors = errors; return showErrors(); }
    const newPayer = e.type === 'cups' && d.v.payer === '+' ? e.payer : null;
    if (old) {
      const what = describe(e) + (e.type === 'cups' ? ', ' + eur(e.amount) : e.type === 'purchase' ? ', ' + eur(e.paid) : ['expense', 'income'].includes(e.type) ? ', ' + eur(e.amount) : ', ' + kg(Math.abs(e.kg)));
      return run({ id, newPayer, message: 'Edit ' + type, make: (cur, retry) => { if (!cur) throw gone(); if (!same(cur, old) && !retry) throw changed(); return { ...cur, ...e, id }; } }, rec => ctx.toast(`Changed: ${what}.`, { rec }));
    }
    // With settling, the owed cups are marked paid in the same save, and only the rest is added (if any).
    const entry = settle ? (settle.restCents > 0 ? { ...e, amount: settle.restCents / 100 } : null) : e;
    const more = settle ? settle.owed.map(o => ({ id: o.id, make: (cur, retry) => {
      if (!cur) throw gone();
      if (cur.paid_on && !(retry && cur.paid_on === e.paid_on)) throw Object.assign(new Error('Some of those cups were marked paid elsewhere. What is owed is up to date now.'), { stale: true });
      return { ...cur, paid_on: e.paid_on };
    } })) : [];
    const what = settle ? `${e.payer}, ${eur(e.amount)}, settling ${eur(settle.owedCents / 100)}` : describe(e) + (e.type === 'cups' ? ', ' + eur(e.amount) : e.type === 'purchase' ? ', ' + eur(e.paid) : ['expense', 'income'].includes(e.type) ? ', ' + eur(e.amount) : ', ' + kg(Math.abs(e.kg)));
    run({ id, add: true, newPayer, more, message: settle ? 'Add payment, settle owed cups' : 'Add ' + type, make: (cur, retry) => { if (cur && !retry) throw changed(); return entry && { id, ...entry }; } },
      rec => ctx.toast(`Added: ${what}.`, { rec }), 'Press Save again: it will not be added twice.', stay ? what : null);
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
      if (d.old) { const next = rebase(d); if (next !== d) { d = next; render(); } } else if (!d.dirty) { if (d.type === 'cups') d.order = payers(); render(); }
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
