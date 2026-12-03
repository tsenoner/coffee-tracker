// The Ledger's quick entry bar: every kind of entry, in two lines that keep their shape whatever is picked.
// Line one says what, who or which, and how much; line two says when, with a note. Enter saves; the kind and
// the day stay for the next one, and for payments and tallies the person picker opens again.
import * as M from './model.js';
import { h } from './charts.js';
import { eur, kg, cupsText, describe } from './views.js';

const $ = id => document.getElementById(id);
export const LABELS = { pay: 'Payment', tally: 'Tally', purchase: 'Beans bought', weigh: 'Weigh-in', expense: 'Other cost', income: 'Other income', adjust: 'Known use' };
const MORE = ['purchase', 'weigh', 'expense', 'income', 'adjust'];
export const freshQuick = (kind = 'pay') => ({ kind, payer: '', newName: '', amount: '', kg: '', discount: '', category: 'Filters', sign: 'used', note: '',
  month: '', when: 'today', day: '', settle: false, picker: false, menu: false, query: '', error: '', saving: false, focus: false });
const dayBefore = iso => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

// Start a payment from someone who owes, settling it (Still owed on the Ledger).
export function settleFrom(ctx, payer, owedCents) {
  ctx.state.quick = { ...freshQuick('pay'), payer, amount: (owedCents / 100).toFixed(2).replace('.', ','), settle: true };
  ctx.render();
  $('qb_amount')?.focus();
}

export function quickBar(ctx) {
  const q = ctx.state.quick ??= freshQuick(), data = () => ctx.state.data, today = ctx.today(), thisM = today.slice(0, 7), yday = dayBefore(today);
  const box = h('section', { className: 'quick', 'aria-label': 'Quick entry' });
  const pay = () => q.kind === 'pay', cups = () => q.kind === 'pay' || q.kind === 'tally', person = () => cups() || q.kind === 'income';
  const n = k => M.parseNum(q[k]) ?? NaN, money = k => { const c = M.parseMoney(q[k]); return c === null ? NaN : c / 100; };
  const recent = () => {
    const latest = Object.create(null);
    for (const e of data().entries) if (e.payer) latest[e.payer] = [latest[e.payer] || '', M.entryDate(e)].sort()[1];
    return [...data().payers].sort((a, b) => (latest[b] || '').localeCompare(latest[a] || ''));
  };
  const month = () => q.month || (pay() ? M.guessMonth(data(), q.payer === '+' ? '' : q.payer, thisM) : M.prevMonth(thisM));
  const day = () => q.when === 'today' ? today : q.when === 'yesterday' ? yday : q.day;
  const dayWord = d => d === today ? 'today' : d === yday ? 'yesterday' : M.dayText(d);
  const owedNow = () => (pay() && q.payer && q.payer !== '+' ? M.settlement(data(), q.payer, 0) : null);

  // Everything the save needs, and the line that says it back.
  function read() {
    const typed = q.newName.trim(), d = day(), later = d > today;
    if (cups()) {
      const price = data().settings.price, payer = q.payer === '+' ? data().payers.find(p => M.sameName(p, typed)) || typed : q.payer;
      const cents = pay() ? M.parseMoney(q.amount) : (n('amount') > 0 ? Math.round(n('amount') * price * 100) : null);
      const paidOn = pay() ? d : null, m = month();
      const need = [!payer && 'who', !(cents > 0) && (pay() ? 'amount' : 'cups'), pay() && !d && 'day paid'].filter(Boolean);
      if (need.length) return { line: `Still needed: ${need.join(', ')}.`, ok: false };
      if (pay() && later) return { line: 'The day paid must be today or earlier.', ok: false };
      const e = { type: 'cups', payer, months: [m], amount: cents / 100, price, paid_on: paidOn, note: q.note.trim() };
      const s = q.settle && pay() ? M.settlement(data(), payer, cents) : null, settle = s && s.owed.length ? s : null;
      if (settle && settle.restCents < 0) return { line: `That is less than the ${eur(settle.owedCents / 100)} ${payer} owes. Enter at least that, or turn off Settle.`, ok: false };
      // "€20.00 ≈ 33.3 cups" when the cups are rounded, "€18.30 = 30.5 cups" when exact.
      const c = cents / (price * 100), sign = +c.toFixed(1) === +c.toFixed(6) ? '=' : '≈', paid = paidOn ? 'paid ' + dayWord(paidOn) : 'not paid yet';
      const line = settle
        ? `${payer}, ${eur(cents / 100)} ${paid}: ${eur(settle.owedCents / 100)} settles ${M.monthsText(settle.months)}` + (settle.restCents > 0 ? `, ${eur(settle.restCents / 100)} for ${M.monthText(m)}.` : '.')
        : pay() ? `${payer}, ${eur(cents / 100)} ${sign} ${cupsText(c)} for ${M.monthText(m)}, ${paid}.` : `${payer}, ${cupsText(c)} = ${eur(cents / 100)} for ${M.monthText(m)}, not paid yet.`;
      return { line, ok: true, e, settle, newPayer: q.payer === '+' && !data().payers.some(p => M.sameName(p, typed)) ? payer : null };
    }
    const e = { type: q.kind, date: d, note: q.note.trim() };
    if (q.kind === 'purchase') Object.assign(e, { kg: n('kg'), paid: money('amount'), discount: q.discount.trim() ? money('discount') : 0 });
    if (q.kind === 'weigh') e.kg = n('amount');
    if (q.kind === 'adjust') e.kg = n('amount') > 0 ? (q.sign === 'used' ? -1 : 1) * n('amount') : NaN;
    if (q.kind === 'expense') Object.assign(e, { amount: money('amount'), category: q.category });
    if (q.kind === 'income') { e.amount = money('amount'); if (q.payer) e.payer = q.payer; }
    const words = { kg: q.kind === 'purchase' ? 'beans in kg' : 'kg', paid: 'amount', amount: 'amount', discount: 'discount', date: 'date' };
    const need = [...new Set(M.check(e).map(p => words[p.field] || p.field))];
    if (need.length) return { line: `Still needed: ${need.join(', ')}.`, ok: false };
    const when = dayWord(d), line = {
      purchase: () => `${+e.kg.toFixed(2)} kg of beans for ${eur(e.paid)} = ${eur(e.paid / e.kg)} per kg, ${when}.`,
      weigh: () => `${kg(e.kg)} of beans left ${when}. This replaces the estimate.`,
      expense: () => `${e.category}, ${eur(e.amount)}, ${when}.`,
      income: () => `${eur(e.amount)} in${e.payer ? ' from ' + e.payer : ''}, ${when}.`,
      adjust: () => `${kg(Math.abs(e.kg))} ${e.kg < 0 ? 'used' : 'added back'}, ${when}.`,
    }[q.kind]() + (later ? ' This date is in the future.' : '');
    return { line, ok: true, e, settle: null, newPayer: null };
  }

  async function save() {
    if (q.saving) return;
    const r = read();
    if (!r.ok) { q.error = r.line; draw(); return; }
    const { e, settle, newPayer } = r, id = crypto.randomUUID();
    const entry = settle ? (settle.restCents > 0 ? { ...e, amount: settle.restCents / 100 } : null) : e;
    const more = settle ? settle.owed.map(o => ({ id: o.id, make: (cur, retry) => {
      if (!cur) throw Object.assign(new Error('Some of those cups were deleted elsewhere.'), { stale: true });
      if (cur.paid_on && !(retry && cur.paid_on === e.paid_on)) throw Object.assign(new Error('Some of those cups were marked paid elsewhere. What is owed is up to date now.'), { stale: true });
      return { ...cur, paid_on: e.paid_on };
    } })) : [];
    q.saving = true; q.error = ''; draw();
    const res = await ctx.commit({ id, add: true, newPayer, more, message: settle ? 'Add payment, settle owed cups' : 'Add ' + e.type,
      make: (cur, retry) => { if (cur && !retry) throw Object.assign(new Error('This entry was changed somewhere else.'), { stale: true }); return entry && { id, ...entry }; } });
    q.saving = false;
    if (res.ok) {
      ctx.toast(cups() ? `Added: ${e.payer}, ${pay() ? eur(e.amount) : cupsText(e.amount / e.price)}${settle ? `, settling ${eur(settle.owedCents / 100)}` : ''}.` : `Added: ${describe(e)}, ${e.type === 'purchase' ? eur(e.paid) : ['expense', 'income'].includes(e.type) ? eur(e.amount) : kg(Math.abs(e.kg))}.`, { rec: res.rec });
      // The kind, day, month, category and direction stay; what was typed goes.
      Object.assign(q, { payer: '', newName: '', amount: '', kg: '', discount: '', note: '', settle: false, query: '', picker: cups() });
      ctx.render(); $(cups() ? 'qb_find' : 'qb_amount')?.focus();
    } else {
      q.error = res.uncertain ? 'GitHub did not answer. It may have been saved: check the ledger before saving again.' : `${res.message} Nothing was saved.`;
      if (res.stale && q.payer && q.payer !== '+' && !data().payers.includes(q.payer)) q.payer = '';
      ctx.render();
    }
  }

  function setKind(k) {
    if (q.kind === k) { q.menu = false; draw(); return; }
    // Payment and tally share a person; other kinds start clean. The day stays.
    Object.assign(q, { kind: k, amount: '', kg: '', discount: '', settle: false, month: '', menu: false, picker: false, error: '', ...(cups() && (k === 'pay' || k === 'tally') ? {} : { payer: '', newName: '' }),
      ...(q.when === 'day' && !q.day ? { when: 'today' } : {}) });
    draw(); $('qb_amount')?.focus();
  }
  function pick(p) { Object.assign(q, { payer: p, newName: '', settle: false, picker: false, query: '', error: '' }); draw(); $('qb_amount')?.focus(); }
  // Search everyone. For other income the first choice is nobody in particular, and no one new is added.
  function picker() {
    const all = recent(), typed = q.query.trim(), hits = typed ? M.findPeople(all, typed) : all.slice(0, 6), income = q.kind === 'income';
    const list = h('ul', { className: 'qb-list', id: 'qb_people' }, income && !typed && h('li', {}, h('button', { type: 'button', onclick: () => pick('') }, h('span', {}, 'Nobody in particular'))), hits.map(p => {
      const s = M.settlement(data(), p, 0);
      return h('li', {}, h('button', { type: 'button', onclick: () => pick(p) }, h('span', { className: 'ini', 'aria-hidden': 'true' }, M.initials(p)), h('span', {}, p), !income && s.owedCents ? h('span', { className: 'sub' }, `owes ${eur(s.owedCents / 100)}`) : null));
    }));
    const canAdd = !income && typed && !all.some(p => M.sameName(p, typed));
    const add = () => { Object.assign(q, { payer: '+', newName: typed, picker: false, query: '' }); draw(); $('qb_amount')?.focus(); };
    const find = h('input', { id: 'qb_find', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Type a name or initials', 'aria-label': 'Find a person', 'aria-controls': 'qb_people', value: q.query,
      oninput: () => { q.query = find.value; const sel = find.selectionStart; draw(); const f = $('qb_find'); f.focus(); f.setSelectionRange(sel, sel); },
      onkeydown: ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); if (hits[0]) pick(hits[0]); else if (canAdd) add(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); q.picker = false; q.query = ''; draw(); $('qb_who')?.focus(); }
      } });
    return h('div', { className: 'qb-pop', role: 'group', 'aria-label': 'Choose a person' }, find,
      hits.length || income ? list : h('p', { className: 'sub' }, `No one matches “${typed}”.`),
      canAdd && h('button', { type: 'button', className: 'link', onclick: add }, `Add “${typed}” as new person`));
  }

  function parts() {
    const r = read(), m = month(), owed = owedNow(), name = q.payer === '+' ? q.newName : q.payer;
    const opt = (on, label, title, onclick, id) => h('button', { type: 'button', className: 'qb-opt', id, 'aria-pressed': String(on), title, onclick }, label);
    const opts = (label, ...kids) => h('div', { className: 'qb-pill qb-opts', role: 'group', 'aria-label': label }, h('span', { className: 'sub', 'aria-hidden': 'true' }, label), ...kids);
    const subj = el => { el.classList.add('qb-subj'); return el; };
    const field = (k, label, { unit, place = '', num = true, cls = '' } = {}) => {
      const el = h('input', { id: 'qb_' + k, inputMode: num ? 'decimal' : 'text', autocomplete: 'off', placeholder: place, value: q[k], 'aria-label': label,
        oninput: () => { q[k] = el.value; q.error = ''; line.textContent = read().line; line.className = 'qb-line'; },
        onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } } });
      return h('label', { className: 'qb-pill ' + cls }, h('span', { className: 'sub' }, label), unit === '€' && h('span', { className: 'cur', 'aria-hidden': 'true' }, '€'), el, unit && unit !== '€' && h('span', { className: 'u', 'aria-hidden': 'true' }, unit));
    };
    const line = h('p', { className: q.error ? 'qb-line bad' : 'qb-line', role: 'status' }, q.error || r.line);

    // Line one: the kind, then who or which, then how much, then Save.
    const kindBtn = k => h('button', { type: 'button', 'aria-pressed': String(q.kind === k), onclick: () => setKind(k) }, LABELS[k]);
    const more = h('span', { className: 'qb-menuwrap' },
      h('button', { type: 'button', id: 'qb_kind', className: 'qb-kind', 'aria-pressed': String(MORE.includes(q.kind)), 'aria-expanded': String(q.menu), 'aria-haspopup': 'true',
        onclick: () => { q.menu = !q.menu; q.picker = false; draw(); if (q.menu) box.querySelector('.qb-menu button')?.focus(); } }, MORE.includes(q.kind) ? LABELS[q.kind] : 'More…'),
      q.menu && h('div', { className: 'qb-pop qb-menu', role: 'group', 'aria-label': 'Other kinds of entry', onkeydown: ev => { if (ev.key === 'Escape') { q.menu = false; draw(); $('qb_kind')?.focus(); } } },
        MORE.map(k => h('button', { type: 'button', 'aria-pressed': String(q.kind === k), onclick: () => setKind(k) }, LABELS[k]))));
    const who = h('button', { type: 'button', id: 'qb_who', className: 'qb-who qb-subj', 'aria-expanded': String(q.picker), onclick: () => { q.picker = !q.picker; q.menu = false; q.query = ''; draw(); if (q.picker) $('qb_find')?.focus(); } },
      h('span', { className: name ? 'ini on' : 'ini', 'aria-hidden': 'true' }, name ? M.initials(name) : '?'),
      h('span', {}, q.kind === 'income' ? (name ? `From ${name}` : 'From nobody in particular') : name ? (q.payer === '+' ? `New: ${name}` : name) : pay() ? 'Who paid?' : 'Who drank?'));
    const subject = {
      purchase: () => field('kg', 'Beans', { unit: 'kg', place: '0' }),
      weigh: () => h('span', { className: 'qb-pill dashed' }, 'All the beans left, in kg'),
      expense: () => opts('For', ...['Filters', 'Equipment', 'Other'].map(c => opt(q.category === c, c, null, () => { q.category = c; draw(); }, 'qb_cat_' + c))),
      adjust: () => opts('Beans', opt(q.sign === 'used', 'Used', null, () => { q.sign = 'used'; draw(); }, 'qb_sign_used'), opt(q.sign === 'back', 'Added back', null, () => { q.sign = 'back'; draw(); }, 'qb_sign_back')),
    }[q.kind]?.();
    const amount = field('amount', { pay: 'Amount', tally: 'Cups', purchase: 'Paid', weigh: 'Left', expense: 'Amount', income: 'Amount', adjust: 'Weight' }[q.kind],
      { unit: q.kind === 'tally' ? '' : ['weigh', 'adjust'].includes(q.kind) ? 'kg' : '€', place: '0', cls: 'qb-amount' });
    const saveBtn = h('button', { type: 'button', id: 'qb_save', className: 'primary qb-save', 'aria-disabled': String(q.saving), onclick: save }, q.saving ? 'Saving…' : 'Save');

    // Line two: the month for cups, the day for everything paid or dated, then a note.
    const short = x => x.slice(0, 4) === thisM.slice(0, 4) ? M.monthShort(x).replace(/ \d+$/, '') : M.monthShort(x);
    const months = [...new Set([M.prevMonth(M.prevMonth(thisM)), M.prevMonth(thisM), thisM, m])].sort();
    // "Other day" turns into the date field in its own place, so the line keeps its length.
    const days = label => opts(label,
      opt(q.when === 'today', 'Today', M.dayText(today), () => { q.when = 'today'; draw(); }, 'qb_today'),
      opt(q.when === 'yesterday', 'Yesterday', M.dayText(yday), () => { q.when = 'yesterday'; draw(); }, 'qb_yday'),
      q.when === 'day' ? h('input', { id: 'qb_day', type: 'date', className: 'qb-day', max: pay() ? today : null, value: q.day, 'aria-label': label, onchange: ev => { q.day = ev.target.value; draw(); } })
        : opt(false, 'Other day', 'Pick a day', () => { q.when = 'day'; draw(); $('qb_day')?.focus(); }, 'qb_other'));
    const second = cups()
      ? [opts('For', ...months.map(x => opt(x === m, short(x), M.monthText(x), () => { q.month = x; draw(); }, 'qb_m_' + x))), pay() ? days('Paid') : h('span', { className: 'qb-pill dashed' }, 'Not paid yet')]
      : [days('Date'), q.kind === 'purchase' && field('discount', 'Discount', { unit: '€', place: '0', cls: 'qb-small' })];
    const note = field('note', 'Note', { num: false, place: 'Optional', cls: 'qb-note' });

    return [
      h('div', { className: 'qb-row' }, h('div', { className: 'qb-seg', role: 'group', 'aria-label': 'Kind of entry' }, kindBtn('pay'), kindBtn('tally'), more), subject ? subj(subject) : who, amount, saveBtn),
      h('div', { className: 'qb-row' }, ...second, note),
      h('div', { className: 'qb-status' }, line,
        owed && owed.owedCents > 0 && h('button', { type: 'button', id: 'qb_settle', className: 'qb-settle', 'aria-pressed': String(q.settle), onclick: () => { q.settle = !q.settle; draw(); } },
          `${q.settle ? '✓ ' : ''}Settle ${eur(owed.owedCents / 100)} owed`)),
      q.picker && person() && picker(),
    ];
  }
  function draw() {
    const id = box.contains(document.activeElement) ? document.activeElement.id : null;
    box.replaceChildren(...parts().filter(Boolean));
    if (id && id !== 'qb_find') $(id)?.focus({ preventScroll: true });
  }
  draw();
  if (q.focus) { q.focus = false; queueMicrotask(() => $('qb_amount')?.focus()); }
  return box;
}
