// The edit dialog: a switch, the people, one big number, then short rows. Every Add link goes to the Ledger's
// quick bar now (see route in app.js), so in practice this edits; its add mode is only a fallback.
// Drafts live in memory only and survive closing the dialog.
import * as M from './model.js';
import { h } from './charts.js';
import { eur, kg, cupsText, describe } from './views.js';

const $ = id => document.getElementById(id);
export const KINDS = ['purchase', 'weigh', 'expense', 'income', 'adjust'];
// What the summary line asks for while a field is missing or wrong.
const NEEDED = { payer: 'who', newpayer: 'name', months: 'month', amt: 'amount', price: 'price', paid_on: 'day paid', date: 'date', kg: 'weight', paid: 'amount paid', amount: 'amount', discount: 'discount', category: 'what for' };
const numText = x => x == null ? '' : String(x);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// Fields that only make sense together. The amount's unit follows paid or not.
const GROUPS = [['payer', 'newpayer'], ['day', 'other'], ['amt', 'job']];
const price = p => +p.toFixed(2) === p ? eur(p) : '€' + p;
const dayBefore = iso => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

export function entryDialog(ctx) {
  const dlg = $('entry'), body = $('entryBody'), drafts = new Map();
  let d = null, saving = false, subs = [];
  const data = () => ctx.state.data, thisM = () => ctx.today().slice(0, 7);
  const dayKey = () => d.type === 'cups' ? 'paid_on' : 'date';

  // ---------- drafts ----------
  function fresh(key, type, old) {
    const v = { note: old?.note || '', other: false, find: '', finding: false };
    const draft = { key, type, old, id: old ? old.id : crypto.randomUUID(), v, touched: new Set(), dirty: false, errors: {}, alert: '', restored: false, count: null, order: payers(old), grid: null };
    if (type === 'cups') {
      const job = old && !old.paid_on ? 'tally' : 'pay';
      Object.assign(v, { job, payer: old?.payer || '', newpayer: '', price: String(old?.price ?? data().settings.price),
        amt: !old ? '' : job === 'pay' ? old.amount.toFixed(2) : numText(+M.cupsOf(old).toFixed(2)),
        month: !old ? M.guessMonth(data(), '', thisM()) : old.months.length > 1 ? 'keep' : old.months[0], day: old?.paid_on || ctx.today() });
    } else {
      Object.assign(v, { day: old?.date || ctx.today(), kg: numText(old && Math.abs(old.kg)), paid: numText(old?.paid), discount: old?.discount ? numText(old.discount) : '',
        amount: numText(old?.amount), category: old?.category || 'Filters', sign: old?.kg > 0 ? 'back' : 'used', from: old?.type === 'income' ? old.payer || '' : '' });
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
      // A new entry starts in the big number, except on touch screens, where the keyboard would cover the rows.
      (!d.old && matchMedia('(pointer: fine)').matches && body.querySelector('.big input') || $('entryTitle')).focus();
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
      Object.assign(next, { touched: draft.touched, dirty: draft.dirty, count: draft.count });
    } else if (draft.touched.has('note')) { next.v.note = draft.v.note; next.touched.add('note'); next.dirty = true; }
    drafts.set(draft.key, next);
    return next;
  }
  function touch(k) {
    d.dirty = true; d.touched.add(k);
    const f = { newpayer: 'payer', month: 'months', day: dayKey(), other: dayKey(), job: 'amt' }[k] || k;
    const had = d.errors[f] || d.alert; delete d.errors[f]; delete d.errors[k]; d.alert = '';
    return had;
  }
  // Everyone, most recent activity first. Worked out when a draft starts, so faces never jump while it is open.
  function payers(old = d?.old) {
    const latest = Object.create(null);
    for (const e of data().entries) if (e.payer) latest[e.payer] = [latest[e.payer] || '', M.entryDate(e)].sort()[1];
    return [...new Set([...data().payers, old?.payer].filter(Boolean))].sort((a, b) => (latest[b] || '').localeCompare(latest[a] || ''));
  }

  // ---------- pieces ----------
  const err = f => d.errors[f] && h('p', { className: 'error', id: 'e_' + f }, d.errors[f]);
  const bad = f => ({ 'aria-invalid': d.errors[f] ? 'true' : null, 'aria-describedby': d.errors[f] ? 'e_' + f : null });
  const fit = el => { if (el.classList.contains('n')) el.style.width = Math.max(1, [...el.value].length) + 0.6 + 'ch'; };
  // Typing only updates the line under the big number and the summary: a full redraw would move the caret.
  function input(k, { f = k, num = true, place = '' } = {}) {
    const el = h('input', { id: 'f_' + k, type: 'text', inputMode: num ? 'decimal' : 'text', autocomplete: 'off', value: d.v[k] ?? '', placeholder: place, ...bad(f),
      oninput: () => {
        d.v[k] = el.value; fit(el);
        if (touch(k)) { el.removeAttribute('aria-invalid'); $('e_' + f)?.remove(); body.querySelector('.alertbox')?.remove(); }
        for (const s of subs) s();
        receipt();
      } });
    return el;
  }
  const row = (label, ctl, f, forId) => h('div', { className: 'row' }, h(forId ? 'label' : 'span', { className: 'row-k', htmlFor: forId || null }, label), h('div', { className: 'row-v' }, ctl), f && err(f));
  const rows = (...kids) => h('div', { className: 'rows' }, ...kids);
  // A few choices as buttons, one click each. key gives them ids, so focus stays put when the dialog redraws.
  const opts = (label, list, value, set, key) => h('div', { className: 'opts', role: 'group', 'aria-label': label },
    list.map(([v, t, title, off]) => h('button', { type: 'button', className: 'opt', id: `o_${key}_${v}`, 'aria-pressed': String(value === v), title, disabled: !!off, onclick: () => set(v) }, t)));
  const seg = (label, list, value, set, key) => h('div', { className: 'seg-big', role: 'group', 'aria-label': label },
    list.map(([v, t]) => h('button', { type: 'button', id: `o_${key}_${v}`, 'aria-pressed': String(value === v), onclick: () => set(v) }, t)));
  // The one number that matters most, large, with what it means underneath.
  function big(k, label, { unit = '€', sub } = {}) {
    const el = input(k, { place: '0' }), line = h('p', { className: 'sub big-sub' });
    el.classList.add('n'); fit(el);
    el.addEventListener('focus', () => el.select());
    if (sub) { const show = () => { line.textContent = sub(); }; show(); subs.push(show); }
    return h('div', { className: 'big' }, h('label', { htmlFor: 'f_' + k }, label),
      h('div', { className: 'big-n' }, unit === '€' && h('span', { 'aria-hidden': 'true' }, '€'), el, unit !== '€' && unit && h('span', { 'aria-hidden': 'true' }, unit)), line, err(k));
  }
  const noteRow = () => row('Note', input('note', { num: false, place: 'Optional' }), 'note', 'f_note');
  // Today, yesterday, or a day picked in the date field.
  function dayRow(label) {
    const v = d.v, t = ctx.today(), y = dayBefore(t), f = dayKey();
    const pick = v.other ? 'other' : v.day === t ? 'today' : v.day === y ? 'yesterday' : 'other';
    const set = w => { v.other = w === 'other'; if (w === 'today') v.day = t; if (w === 'yesterday') v.day = y; touch('day'); render(); if (w === 'other') $('f_day')?.focus(); };
    const date = pick === 'other' && h('input', { id: 'f_day', type: 'date', max: d.type === 'cups' ? t : null, value: v.day, 'aria-label': label, ...bad(f),
      onchange: ev => { v.day = ev.target.value; touch('day'); render(); } });
    return row(label, [opts(label, [['today', 'Today', M.dayText(t)], ['yesterday', 'Yesterday', M.dayText(y)], ['other', 'Other day']], pick, set, 'day'), date], f);
  }
  // Search everyone; Enter takes the top match. With nobody, the first choice is no one at all.
  function finder(k, { nobody = false } = {}) {
    const v = d.v, list = h('ul', { className: 'qb-list' }), none = h('p', { className: 'sub' });
    const add = h('button', { type: 'button', className: 'link', onclick: () => choose('+') });
    const hits = () => { const q = v.find.trim(); return q ? M.findPeople(d.order, q) : [...d.order].sort((a, b) => a.localeCompare(b)); };
    function choose(p) {
      if (p === '+') { v.payer = '+'; v.newpayer = v.find.trim(); } else v[k] = p;
      v.finding = false; v.find = ''; touch(k); render();
      (p === '+' ? $('f_newpayer') : body.querySelector('.big input'))?.focus();
    }
    const item = (p, t) => h('li', {}, h('button', { type: 'button', onclick: () => choose(p) }, p && h('span', { className: 'ini', 'aria-hidden': 'true' }, M.initials(p)), h('span', {}, t)));
    function fill() {
      const q = v.find.trim(), shown = hits();
      list.replaceChildren(...(nobody && !q ? [item('', 'Nobody in particular')] : []), ...shown.map(p => item(p, p)));
      none.hidden = !q || shown.length > 0; none.textContent = `No one matches “${q}”.`;
      add.hidden = k !== 'payer' || !q || d.order.some(p => M.sameName(p, q)); add.textContent = `Add “${q}” as new person`;
    }
    const find = h('input', { id: 'f_find', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Type a name or initials', 'aria-label': 'Find a person', value: v.find,
      oninput: () => { v.find = find.value; fill(); },
      onkeydown: ev => {
        // Enter would save the whole entry: pick the top match instead.
        if (ev.key === 'Enter') { ev.preventDefault(); const top = hits()[0]; if (top) choose(top); else if (!add.hidden) choose('+'); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); v.finding = false; v.find = ''; render(); }
      } });
    fill();
    return h('div', { className: 'finder' }, find, list, none, add);
  }
  // Who: five faces, the chosen one always among them, and Others to search everyone.
  function who() {
    const v = d.v, five = d.order.slice(0, 5);
    if (v.payer && !five.includes(v.payer)) five.splice(4, 1, v.payer);
    const pick = p => { v.payer = p; v.finding = false; v.find = ''; touch('payer'); render(); };
    const face = p => {
      const name = p === '+' ? v.newpayer.trim() || 'New person' : p;
      return h('button', { type: 'button', className: 'face', id: 'o_payer_' + (p === '+' ? 'new' : five.indexOf(p)), 'aria-pressed': String(v.payer === p), title: name, onclick: () => pick(p) },
        h('span', { className: 'ini', 'aria-hidden': 'true' }, p === '+' ? (v.newpayer.trim() ? M.initials(v.newpayer) : '+') : M.initials(p)), h('span', { className: 'nm' }, name.split(' ')[0]));
    };
    const others = h('button', { type: 'button', className: 'face find', id: 'o_payer_find', 'aria-expanded': String(v.finding), onclick: () => { v.finding = !v.finding; v.find = ''; render(); if (v.finding) $('f_find')?.focus(); } },
      h('span', { className: 'ini', 'aria-hidden': 'true' }, h('span', { className: 'mag' })), h('span', { className: 'nm' }, v.finding ? 'Close' : 'Others'));
    return h('div', {},
      h('div', { className: 'faces', role: 'group', 'aria-label': v.job === 'tally' ? 'Who drank' : 'Who paid', ...bad('payer') }, five.map(face), others),
      v.finding && finder('payer'), err('payer'),
      v.payer === '+' && rows(row('New person', input('newpayer', { num: false, place: 'Full name' }), 'newpayer', 'f_newpayer')));
  }
  // The month drunk: the last three months as buttons, any other from a year of months.
  function monthRows() {
    const v = d.v, tm = thisM(), short = m => m.slice(0, 4) === tm.slice(0, 4) ? M.monthShort(m).replace(/ \d+$/, '') : M.monthShort(m);
    const list = [...new Set([M.prevMonth(M.prevMonth(tm)), M.prevMonth(tm), tm, ...(v.month && v.month !== 'keep' ? [v.month] : [])])].sort().map(m => [m, short(m), M.monthText(m)]);
    if (d.old?.months.length > 1) list.unshift(['keep', M.monthsText(d.old.months), 'As recorded']);
    list.push(['grid', 'Other…', 'Pick any month']);
    const set = m => {
      if (m === 'grid') d.grid = d.grid ? null : +(v.month !== 'keep' && v.month || tm).slice(0, 4);
      else { v.month = m; d.grid = null; touch('month'); }
      render();
    };
    const out = [row('For', opts('Month drunk', list, d.grid ? 'grid' : v.month, set, 'month'), 'months')];
    if (d.grid) {
      const y = d.grid, ms = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
      const step = (dy, t) => h('button', { type: 'button', className: 'opt', id: 'o_year_' + dy, 'aria-label': t, disabled: dy > 0 && y >= +tm.slice(0, 4), onclick: () => { d.grid = y + dy; render(); } }, dy < 0 ? '‹' : '›');
      out.push(h('div', { className: 'mgrid' }, h('div', { className: 'mgrid-y' }, step(-1, 'Year before'), h('b', {}, String(y)), step(1, 'Year after')),
        h('div', { className: 'mgrid-m' }, opts(`Months of ${y}`, ms.map(m => [m, M.monthShort(m).replace(/ \d+$/, ''), M.monthText(m), m > tm]), v.month, set, 'grid'))));
    }
    return out;
  }
  function cupsFields() {
    const v = d.v, pay = v.job === 'pay', p = () => M.parseNum(v.price);
    // Paid shows euros, not paid shows cups from the tally sheet; switching carries the amount over.
    const setJob = j => {
      if (v.job === j) return;
      const c = M.parseMoney(v.amt), n = M.parseNum(v.amt);
      v.amt = j === 'tally' ? (c > 0 && p() > 0 ? numText(+M.cupsFor(c, p()).toFixed(2)) : '') : (n > 0 && p() > 0 ? M.round2(n * p()).toFixed(2) : '');
      v.job = j; touch('job'); render();
    };
    const sub = () => {
      const x = pay ? M.parseMoney(v.amt) : M.parseNum(v.amt);
      if (!(x > 0) || !(p() > 0)) return '';
      if (!pay) return `= ${eur(M.round2(x * p()))}`;
      const c = x / (p() * 100);
      return `${+c.toFixed(1) === +c.toFixed(6) ? '=' : '≈'} ${cupsText(c)}`;
    };
    return [
      seg('Paid?', [['pay', 'Paid'], ['tally', 'Not paid yet']], v.job, setJob, 'job'),
      who(),
      big('amt', pay ? 'Amount paid' : 'Cups from the tally sheet', { unit: pay ? '€' : 'cups', sub }),
      rows(...monthRows(), pay ? dayRow('Paid') : row('Paid', h('span', { className: 'sub' }, 'Not yet, so it shows under Still owed')),
        d.old && d.old.price !== data().settings.price && row('Price per cup', [h('span', { className: 'u' }, '€'), input('price')], 'price', 'f_price'),
        noteRow()),
    ];
  }
  function fields() {
    const v = d.v, n = k => M.parseNum(v[k] ?? '');
    const u = t => h('span', { className: 'u' }, t);
    switch (d.type) {
      case 'cups': return cupsFields();
      case 'purchase': return [big('paid', 'Paid for the beans', { sub: () => n('paid') >= 0 && n('kg') > 0 ? `${eur(n('paid') / n('kg'))} per kg` : 'After any discount' }),
        rows(row('Beans', [input('kg'), u('kg')], 'kg', 'f_kg'), row('Discount', [u('€'), input('discount', { place: '0' })], 'discount', 'f_discount'), dayRow('Date'), noteRow())];
      case 'weigh': return [big('kg', 'Beans left', { unit: 'kg', sub: () => 'All beans, including any bought that day' }), rows(dayRow('Date'), noteRow())];
      case 'expense': {
        const cats = [...new Set(['Filters', 'Equipment', 'Other', d.old?.category].filter(Boolean))].map(c => [c, c]);
        return [big('amount', 'Amount'), rows(row('What for', opts('What for', cats, v.category, c => { v.category = c; touch('category'); render(); }, 'category'), 'category'), dayRow('Date'), noteRow())];
      }
      case 'income': return [big('amount', 'Amount', { sub: () => 'A donation, or a lump sum for coffee nobody wrote down' }),
        rows(row('From', h('button', { type: 'button', className: 'opt', id: 'o_from', 'aria-expanded': String(v.finding), onclick: () => { v.finding = !v.finding; v.find = ''; render(); if (v.finding) $('f_find')?.focus(); } }, v.from || 'Nobody in particular')),
          v.finding && finder('from', { nobody: true }), dayRow('Date'), noteRow())];
      case 'adjust': return [seg('What happened', [['used', 'Used'], ['back', 'Added back']], v.sign, s => { v.sign = s; touch('sign'); render(); }, 'sign'),
        big('kg', v.sign === 'used' ? 'Beans used' : 'Beans added back', { unit: 'kg', sub: () => 'For something known, such as an event' }), rows(dayRow('Date'), noteRow())];
      default: return [];
    }
  }
  const kindPicker = () => h('div', { className: 'kinds' }, opts('Kind of entry', KINDS.map(t => [t, M.NAMES[t]]), d.type, t => ctx.switchType(t), 'kind'),
    h('p', { className: 'sub' }, 'Payments and tallies go in the bar on the Ledger.'));
  function extras() {
    const del = h('button', { type: 'button', className: 'danger', id: 'deleteEntry', onclick: remove }, 'Delete entry');
    if (d.old.type !== 'adjust') return h('div', { className: 'extras' }, del);
    return h('div', { className: 'extras actions' }, h('button', { type: 'button', className: 'quiet', id: 'wasCount', onclick: () => { d.count = ''; render(); $('f_count').focus(); } }, 'Was a count'), del);
  }
  function countForm() {
    const el = h('input', { id: 'f_count', inputMode: 'decimal', autocomplete: 'off', value: d.count, ...bad('count'), oninput: () => { d.count = el.value; d.dirty = true; if (d.errors.count) { delete d.errors.count; el.removeAttribute('aria-invalid'); $('e_count')?.remove(); } } });
    return [h('div', { className: 'field' }, h('label', { htmlFor: 'f_count' }, `Weight on ${M.dayText(d.old.date)}, kg`), el, h('p', { className: 'sub' }, 'Changes this to a weigh-in and removes its note.'), err('count')),
      h('div', { className: 'actions' }, h('button', { className: 'primary' }, 'Change to weigh-in'), h('button', { type: 'button', className: 'link', onclick: () => { d.count = null; d.dirty = d.touched.size > 0; delete d.errors.count; render(); $('wasCount').focus(); } }, 'Cancel'))];
  }
  function render() {
    const id = body.contains(document.activeElement) ? document.activeElement.id : null, counting = d.count !== null;
    subs = [];
    $('entryTitle').textContent = !d.old ? 'Add entry' : d.type === 'cups' ? (d.old.paid_on ? 'Edit payment' : 'Edit tally') : 'Edit ' + M.NAMES[d.type].toLowerCase();
    const inner = counting ? countForm() : [
      d.restored && !ctx.pending(d.id) && h('p', { className: 'note' }, 'Draft restored. ', h('button', { type: 'button', className: 'link', onclick: () => { const { key, type, old } = d; drop(); drafts.set(key, d = fresh(key, type, old && (data().entries.find(e => e.id === old.id) || old))); render(); $('entryTitle').focus(); } }, 'Start again')),
      !d.old && kindPicker(), ...fields(), d.old && extras()].filter(Boolean);
    body.replaceChildren(h('fieldset', { disabled: saving }, d.alert && h('p', { className: 'alertbox', role: 'alert' }, d.alert), h('p', { className: 'sub', id: 'dayNote', role: 'status', hidden: true }), ...inner));
    $('entrySave').hidden = $('receipt').hidden = counting;
    $('entrySave').textContent = saving ? 'Saving…' : 'Save';
    $('entrySave').setAttribute('aria-disabled', String(saving));
    if (id) $(id)?.focus({ preventScroll: true });
    receipt();
  }

  // ---------- reading ----------
  // The same values feed the summary line and the save.
  function read() {
    const v = d.v, n = k => M.parseNum(v[k] ?? '') ?? NaN, e = { type: d.type }, errors = {};
    if (d.type === 'cups') {
      const typed = v.newpayer.trim(), pay = v.job === 'pay';
      e.payer = v.payer === '+' ? data().payers.find(p => M.sameName(p, typed)) || typed : v.payer;
      if (v.payer === '+' && !typed) errors.newpayer = 'Enter the new person’s name.';
      e.months = v.month === 'keep' ? [...d.old.months] : v.month ? [v.month] : [];
      e.price = n('price');
      if (pay) {
        const c = M.parseMoney(v.amt);
        e.amount = c === null ? NaN : c / 100;
        if (!v.amt.trim()) errors.amt = 'Enter the amount paid, like 18,30.';
        else if (c === null) errors.amt = 'Enter euros and cents, like 18,30.';
        else if (c <= 0) errors.amt = 'The amount must be more than €0.';
      } else {
        const c = n('amt');
        e.amount = M.round2(c * e.price);
        if (d.old && c === +M.cupsOf(d.old).toFixed(2) && e.price === d.old.price) e.amount = d.old.amount;
        if (!(c > 0)) errors.amt = 'Enter the number of cups, above 0.';
      }
      e.paid_on = pay ? v.day || null : null;
      if (pay && !v.day) errors.paid_on = 'Choose the day it was paid.';
      else if (pay && v.day > ctx.today()) errors.paid_on = 'The day paid must be today or earlier.';
    } else e.date = v.day;
    if (['purchase', 'weigh'].includes(d.type)) e.kg = n('kg');
    if (d.type === 'adjust') { const x = n('kg'); e.kg = x > 0 ? (v.sign === 'used' ? -x : x) : NaN; }
    if (d.type === 'purchase') { e.paid = n('paid'); e.discount = v.discount.trim() ? n('discount') : 0; }
    if (d.type === 'expense') e.category = v.category;
    if (['expense', 'income'].includes(d.type)) e.amount = n('amount');
    // undefined, not '', so an edit that clears it drops the field.
    if (d.type === 'income') e.payer = v.from || undefined;
    e.note = (v.note || '').trim();
    for (const { field, message } of M.check(e)) {
      const f = d.type === 'cups' && field === 'cups' ? 'amt' : field;
      if (!errors[f] && !(f === 'payer' && errors.newpayer)) errors[f] = message;
    }
    return { e, errors };
  }
  function estimate(date) {
    const rest = { ...data(), entries: data().entries.filter(e => !(e.type === 'weigh' && e.date === date)) };
    return M.stockSeries(rest, date).points.find(p => p.date === date)?.kg;
  }
  function summaryLine() {
    const { e, errors } = read();
    const order = Object.keys(NEEDED), keys = Object.keys(errors).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const need = k => k === 'amt' && d.v.job === 'tally' ? 'cups' : NEEDED[k] || k;
    if (keys.length) return 'Still needed: ' + [...new Set(keys.map(need))].join(', ') + '.';
    const on = e.type === 'cups' ? e.paid_on : e.date, day = on && M.dayText(on), later = on > ctx.today() ? ' This date is in the future.' : '';
    const est = e.type === 'weigh' && !d.old ? estimate(e.date) : null;
    return {
      cups: () => {
        const paid = !on ? 'not paid yet' : on === ctx.today() ? `paid today (${day})` : 'paid ' + day, at = e.price === data().settings.price ? '' : ` at ${price(e.price)}`;
        // "€20.00 ≈ 33.3 cups" when the cups are rounded, "€18.30 = 30.5 cups" when exact.
        const c = e.amount / e.price, what = d.v.job === 'pay' ? `${eur(e.amount)} ${+c.toFixed(1) === +c.toFixed(6) ? '=' : '≈'} ${cupsText(c)}${at}` : `${cupsText(c)}${at} = ${eur(e.amount)}`;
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
  async function run(op, done, again = 'Press Save again.') {
    const draft = d, at = body.contains(document.activeElement) ? document.activeElement.id : null;
    saving = true; draft.alert = ''; render();
    const r = await ctx.commit(op);
    saving = false;
    const here = dlg.open && d === draft;
    if (r.ok) {
      drafts.delete(draft.key);
      if (here) ctx.close(); else if (dlg.open) render();
      done(r.rec); return;
    }
    draft.alert = r.uncertain ? `GitHub did not answer. It may have been saved. ${again}` : `${r.message} Nothing was saved.${r.expired ? ' Lock and open again with a new token.' : ''}`;
    draft.dirty = true;
    if (r.stale) {
      const next = rebase(draft); if (here) d = next;
      // A name that is no longer in the ledger must be chosen again, from the current list.
      next.order = payers(next.old);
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
    render();
    const first = body.querySelector('[aria-invalid=true]'), target = first?.matches('input') ? first : first?.querySelector('button');
    target?.focus(); first?.scrollIntoView({ block: 'center' });
  }
  const amountOf = e => e.type === 'cups' || ['expense', 'income'].includes(e.type) ? eur(e.amount) : e.type === 'purchase' ? eur(e.paid) : kg(Math.abs(e.kg));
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
    const newPayer = e.type === 'cups' && d.v.payer === '+' ? e.payer : null, what = `${describe(e)}, ${amountOf(e)}`;
    if (old) return run({ id, newPayer, message: 'Edit ' + type, make: (cur, retry) => { if (!cur) throw gone(); if (!same(cur, old) && !retry) throw changed(); return { ...cur, ...e, id }; } }, rec => ctx.toast(`Changed: ${what}.`, { rec }));
    run({ id, add: true, newPayer, message: 'Add ' + type, make: (cur, retry) => { if (cur && !retry) throw changed(); return { id, ...e }; } },
      rec => ctx.toast(`Added: ${what}.`, { rec }), 'Press Save again: it will not be added twice.');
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
      if (d.old) { const next = rebase(d); if (next !== d) { d = next; render(); } } else if (!d.dirty) { d.order = payers(); render(); }
    },
    // An untouched day on a new entry follows the calendar; everything else stays.
    newDay(was, now) {
      let moved = false; const current = d;
      for (d of drafts.values()) if (!d.old && !d.touched.has('day') && d.v.day === was && was !== now) { d.v.day = now; moved ||= d === current; }
      d = current;
      if (!dlg.open) return;
      render();
      if (moved) { const n = $('dayNote'); n.hidden = false; n.textContent = 'New day: the date was updated.'; }
    },
  };
}
