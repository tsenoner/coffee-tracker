// The entry pane's "New entry": every kind of entry, laid out like the edit form beside it. A payment is two
// decisions, who and how much: the kind, the month and the day are filled in, and the day and the note stay
// folded into one quiet line until they are needed. Enter saves; the kind, the month and the day stay for the
// next one, so a tally sheet is one name and one number per person. The line above Save says the entry back
// before saving, and what was saved, with Undo, after.
import * as M from './model.js';
import { h, noteBox } from './charts.js';
import { eur, kg, cupsText, describe } from './views.js';

const $ = id => document.getElementById(id);
export const LABELS = { pay: 'Payment', tally: 'Tally', purchase: 'Beans bought', weigh: 'Weigh-in', expense: 'Other cost', income: 'Other income', adjust: 'Known use' };
const MORE = ['purchase', 'weigh', 'expense', 'income', 'adjust'];
// What the folded day line says while the day is today.
const TODAY = { pay: 'Paid today', purchase: 'Bought today', weigh: 'Weighed today', expense: 'Paid today', income: 'Received today', adjust: 'Happened today' };
export const freshQuick = (kind = 'pay') => ({ kind, payer: '', newName: '', amount: '', kg: '', discount: '', category: 'Filters', sign: 'used', note: '',
  month: '', when: 'today', day: '', dayOpen: false, noteOpen: false, settle: false, picker: false, found: false, menu: false, query: '', error: '', saving: false, focus: false });
const dayBefore = iso => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };

// Start a payment from someone who owes, settling it (Still owed on the Ledger).
export function settleFrom(ctx, payer, owedCents) {
  ctx.state.quick = { ...freshQuick('pay'), payer, amount: (owedCents / 100).toFixed(2).replace('.', ','), settle: true };
  ctx.showAdd();
  ctx.render();
  $('qb_amount')?.focus();
}

export function quickBar(ctx) {
  const q = ctx.state.quick ??= freshQuick(), data = () => ctx.state.data, today = ctx.today(), thisM = today.slice(0, 7), yday = dayBefore(today);
  const box = h('section', { className: 'quick', 'aria-labelledby': 'paneTitle' });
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
      Object.assign(q, { payer: '', newName: '', amount: '', kg: '', discount: '', note: '', noteOpen: false, dayOpen: false, settle: false, query: '', picker: cups() && q.found });
      ctx.render(); $(!cups() ? 'qb_amount' : q.picker ? 'qb_find' : 'qb_face_0')?.focus();
    } else {
      q.error = res.uncertain ? 'GitHub did not answer. It may have been saved: check the ledger before saving again.' : `${res.message} Nothing was saved.`;
      if (res.stale && q.payer && q.payer !== '+' && !data().payers.includes(q.payer)) q.payer = '';
      ctx.render();
    }
  }

  function setKind(k) {
    if (q.kind === k) { q.menu = false; draw(); return; }
    // Payment and tally share a person; other kinds start clean. The day stays.
    Object.assign(q, { kind: k, amount: '', kg: '', discount: '', settle: false, month: '', menu: false, picker: false, error: '', ...(cups() && (k === 'pay' || k === 'tally') ? {} : { payer: '', newName: '', found: false }),
      ...(q.when === 'day' && !q.day ? { when: 'today' } : {}) });
    draw(); $('qb_amount')?.focus();
  }
  function pick(p, found = false) { ctx.state.last = null; Object.assign(q, { payer: p, newName: '', settle: false, picker: false, found, query: '', error: '' }); draw(); $('qb_amount')?.focus(); }
  // Search everyone. For other income the first choice is nobody in particular, and no one new is added.
  function picker() {
    const all = recent(), typed = q.query.trim(), hits = typed ? M.findPeople(all, typed) : all.slice(0, 6), income = q.kind === 'income';
    const list = h('ul', { className: 'qb-list', id: 'qb_people' }, income && !typed && h('li', {}, h('button', { type: 'button', onclick: () => pick('', true) }, h('span', {}, 'Nobody in particular'))), hits.map(p => {
      const s = M.settlement(data(), p, 0);
      return h('li', {}, h('button', { type: 'button', onclick: () => pick(p, true) }, h('span', { className: 'ini', 'aria-hidden': 'true' }, M.initials(p)), h('span', {}, p), !income && s.owedCents ? h('span', { className: 'sub' }, `owes ${eur(s.owedCents / 100)}`) : null));
    }));
    const canAdd = !income && typed && !all.some(p => M.sameName(p, typed));
    const add = () => { ctx.state.last = null; Object.assign(q, { payer: '+', newName: typed, picker: false, found: true, query: '' }); draw(); $('qb_amount')?.focus(); };
    const find = h('input', { id: 'qb_find', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Type a name or initials', 'aria-label': 'Find a person', 'aria-controls': 'qb_people', value: q.query,
      oninput: () => { q.query = find.value; const sel = find.selectionStart; draw(); const f = $('qb_find'); f.focus(); f.setSelectionRange(sel, sel); },
      onkeydown: ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); if (hits[0]) pick(hits[0], true); else if (canAdd) add(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); q.picker = false; q.query = ''; draw(); $('qb_who')?.focus(); }
      } });
    return h('div', { className: 'finder', role: 'group', 'aria-label': 'Choose a person' }, find,
      hits.length || income ? list : h('p', { className: 'sub' }, `No one matches “${typed}”.`),
      canAdd && h('button', { type: 'button', className: 'link', onclick: add }, `Add “${typed}” as new person`));
  }

  function parts() {
    const r = read(), m = month(), owed = owedNow(), name = q.payer === '+' ? q.newName : q.payer;
    // Until something new is typed or picked, the line says what was saved last, with Undo beside it.
    const last = !q.error && !q.payer && !q.amount && !q.kg && !q.discount && !q.note ? ctx.state.last : null;
    const line = h('p', { className: q.error ? 'qb-line bad' : last ? 'qb-line done' : 'qb-line', role: 'status' }, q.error || (last ? last.text : r.line));
    const undo = last?.rec ? h('button', { type: 'button', className: 'link qb-undo', id: 'qb_undo', onclick: () => ctx.undo(last.rec) }, 'Undo')
      : last?.link ? h('a', { className: 'qb-undo', href: last.link[1] }, last.link[0]) : null;
    const say = () => { if (ctx.state.last) { ctx.state.last = null; undo?.remove(); } q.error = ''; line.textContent = read().line; line.className = 'qb-line'; };
    const opt = (on, label, title, onclick, id) => h('button', { type: 'button', className: 'opt', id, 'aria-pressed': String(on), title, onclick }, label);
    const opts = (label, ...kids) => h('div', { className: 'opts', role: 'group', 'aria-label': label }, ...kids);
    const row = (label, ...ctl) => h('div', { className: 'row' }, h('span', { className: 'row-k' }, label), h('div', { className: 'row-v' }, ...ctl));
    const u = t => h('span', { className: 'u', 'aria-hidden': 'true' }, t);
    // Typing only updates the lines that say it back: a full redraw would move the caret.
    const input = (k, label, { num = true, place = '', after } = {}) => {
      const el = h('input', { id: 'qb_' + k, inputMode: num ? 'decimal' : 'text', autocomplete: 'off', placeholder: place, value: q[k], 'aria-label': label,
        oninput: () => { q[k] = el.value; say(); after?.(); },
        onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } } });
      return el;
    };

    // The kind: a switch for the two that are entered all the time, and under it a quiet way to the rarer ones.
    // A rare kind, once picked, shows there under its own name.
    const kindBtn = k => h('button', { type: 'button', id: 'qb_k_' + k, 'aria-pressed': String(q.kind === k), onclick: () => setKind(k) }, LABELS[k]);
    const rare = MORE.includes(q.kind);
    const more = h('div', { className: 'qb-menuwrap' },
      h('button', { type: 'button', id: 'qb_kind', className: rare ? 'opt drop' : 'link', 'aria-pressed': rare ? 'true' : null, 'aria-expanded': String(q.menu), 'aria-haspopup': 'true',
        onclick: () => { q.menu = !q.menu; q.picker = false; draw(); if (q.menu) box.querySelector('.qb-menu button')?.focus(); } }, rare ? LABELS[q.kind] : 'Something else'),
      q.menu && h('div', { className: 'qb-menu', role: 'group', 'aria-label': 'Other kinds of entry', onkeydown: ev => { if (ev.key === 'Escape') { q.menu = false; draw(); $('qb_kind')?.focus(); } } },
        MORE.map(k => h('button', { type: 'button', 'aria-pressed': String(q.kind === k), onclick: () => setKind(k) }, LABELS[k]))));

    // Who: the five people entered most often by name, the chosen one always among them, and Others to search everyone.
    const toggle = () => { q.picker = !q.picker; q.menu = false; q.query = ''; draw(); if (q.picker) $('qb_find')?.focus(); };
    const faces = () => {
      // Worked out once a day, so the names keep their places while entries are added.
      const five = (ctx.state.five ??= M.frequentPayers(data(), today, 5)).filter(p => data().payers.includes(p));
      if (q.payer && !five.includes(q.payer)) five.splice(Math.min(4, five.length), 1, q.payer);
      const names = M.chipNames(five.filter(p => p !== '+'));
      const face = (p, i) => {
        const full = p === '+' ? q.newName || 'New person' : p;
        return h('button', { type: 'button', className: 'face', id: 'qb_face_' + i, 'aria-pressed': String(q.payer === p), title: p === '+' ? `New: ${full}` : full, onclick: () => (p === '+' ? $('qb_amount')?.focus() : pick(p)) }, names[p] || full);
      };
      return h('div', { className: 'faces', role: 'group', 'aria-label': pay() ? 'Who paid' : 'Who drank' }, five.map(face),
        h('button', { type: 'button', className: 'face find', id: 'qb_who', 'aria-expanded': String(q.picker), onclick: toggle }, h('span', { className: 'mag', 'aria-hidden': 'true' }), q.picker ? 'Close' : 'Others'));
    };

    // The one number that matters most, large, with what it means underneath.
    const unit = q.kind === 'tally' ? 'cups' : ['weigh', 'adjust'].includes(q.kind) ? 'kg' : '€';
    const label = { pay: 'Amount paid', tally: 'Cups from the tally sheet', purchase: 'Paid for the beans', weigh: 'Beans left', expense: 'Amount', income: 'Amount', adjust: q.sign === 'used' ? 'Beans used' : 'Beans added back' }[q.kind];
    const says = () => {
      const price = data().settings.price, c = M.parseMoney(q.amount), x = n('amount'), per = `${eur(price)} a cup`;
      if (pay()) { const k = c / (price * 100); return c > 0 ? `${+k.toFixed(1) === +k.toFixed(6) ? '=' : '≈'} ${cupsText(k)}` : per; }
      if (q.kind === 'tally') return x > 0 ? `= ${eur(M.round2(x * price))}` : per;
      if (q.kind === 'purchase') return c !== null && n('kg') > 0 ? `${eur(c / 100 / n('kg'))} per kg` : 'After any discount';
      return { weigh: 'All beans, including any bought that day', adjust: 'For something known, such as an event', income: 'A donation, or a lump sum for coffee nobody wrote down' }[q.kind] || '';
    };
    const sub = h('p', { className: 'sub big-sub' }, says());
    const fit = el => { el.style.width = Math.max(1, [...el.value].length) + 0.6 + 'ch'; };
    const amount = input('amount', label, { place: '0', after: () => { fit(amount); sub.textContent = says(); } });
    amount.classList.add('n'); amount.removeAttribute('aria-label'); fit(amount);
    const big = h('div', { className: 'big' }, h('label', { htmlFor: 'qb_amount' }, label), h('div', { className: 'big-n' }, unit === '€' && u('€'), amount, unit !== '€' && u(unit)), sub);

    // Short rows: the month for cups, then one quiet line for the day and the note, which open when asked for.
    const short = x => x.slice(0, 4) === thisM.slice(0, 4) ? M.monthShort(x).replace(/ \d+$/, '') : M.monthShort(x);
    const months = () => row('For', opts('Month drunk', ...[...new Set([M.prevMonth(M.prevMonth(thisM)), M.prevMonth(thisM), thisM, m])].sort().map(x => opt(x === m, short(x), M.monthText(x), () => { q.month = x; draw(); }, 'qb_m_' + x))));
    // "Other day" turns into the date field in its own place.
    const days = label => row(label, opts(label,
      opt(q.when === 'today', 'Today', M.dayText(today), () => { q.when = 'today'; draw(); }, 'qb_today'),
      opt(q.when === 'yesterday', 'Yesterday', M.dayText(yday), () => { q.when = 'yesterday'; draw(); }, 'qb_yday'),
      q.when === 'day' ? h('input', { id: 'qb_day', type: 'date', max: pay() ? today : null, value: q.day, 'aria-label': label, onchange: ev => { q.day = ev.target.value; draw(); } })
        : opt(false, 'Other day', 'Pick a day', () => { q.when = 'day'; draw(); $('qb_day')?.focus(); }, 'qb_other')));
    const note = row('Note', noteBox({ id: 'qb_note', value: q.note, 'aria-label': 'Note', onenter: save, oninput: v => { q.note = v; say(); } }));
    note.classList.add('note-row');
    // The day row shows once asked for, or while the day is not today; the note row once asked for, or while it has text.
    const dayShown = q.dayOpen || q.when !== 'today', noteShown = q.noteOpen || !!q.note, unfold = (k, id) => () => { q[k] = true; draw(); $(id)?.focus(); };
    const tail = label => [label && dayShown && days(label), noteShown && note, (!label || !dayShown || !noteShown) && h('div', { className: 'row-quiet' },
      !label ? h('span', {}, 'Not paid yet') : !dayShown && h('button', { type: 'button', className: 'link', id: 'qb_dayopen', title: 'Pick another day', onclick: unfold('dayOpen', 'qb_today') }, TODAY[q.kind]),
      !noteShown && h('button', { type: 'button', className: 'link', id: 'qb_noteopen', onclick: unfold('noteOpen', 'qb_note') }, 'Add a note'))];
    const list = {
      pay: () => [months(), ...tail('Paid')],
      tally: () => [months(), ...tail(null)],
      purchase: () => [row('Beans', input('kg', 'Beans in kg', { place: '0', after: () => { sub.textContent = says(); } }), u('kg')), row('Discount', u('€'), input('discount', 'Discount', { place: '0' })), ...tail('Date')],
      weigh: () => tail('Date'),
      expense: () => [row('What for', opts('What for', ...['Filters', 'Equipment', 'Other'].map(c => opt(q.category === c, c, null, () => { q.category = c; draw(); }, 'qb_cat_' + c)))), ...tail('Date')],
      income: () => [row('From', h('button', { type: 'button', className: 'opt', id: 'qb_who', 'aria-expanded': String(q.picker), onclick: toggle }, name || 'Nobody in particular')), q.picker && picker(), ...tail('Date')],
      adjust: () => [row('Beans', opts('What happened', opt(q.sign === 'used', 'Used', null, () => { q.sign = 'used'; draw(); }, 'qb_sign_used'), opt(q.sign === 'back', 'Added back', null, () => { q.sign = 'back'; draw(); }, 'qb_sign_back'))), ...tail('Date')],
    }[q.kind]();

    return [
      h('div', { className: 'pane-head' }, h('h2', { id: 'paneTitle', tabIndex: -1 }, 'New entry'), h('button', { type: 'button', className: 'link pane-close', onclick: () => ctx.closeSheet() }, 'Close')),
      h('div', { className: 'kinds' }, h('div', { className: 'seg-big', role: 'group', 'aria-label': 'Kind of entry' }, kindBtn('pay'), kindBtn('tally')), more),
      cups() && h('div', {}, faces(), q.picker && picker()),
      big,
      h('div', { className: 'rows' }, list),
      h('div', { className: 'pane-foot' }, h('div', { className: 'qb-status' }, line, undo,
        owed && owed.owedCents > 0 && h('button', { type: 'button', id: 'qb_settle', className: 'qb-settle', 'aria-pressed': String(q.settle), onclick: () => { q.settle = !q.settle; draw(); } },
          `${q.settle ? '✓ ' : ''}Settle ${eur(owed.owedCents / 100)} owed`)),
        h('button', { type: 'button', id: 'qb_save', className: 'primary', 'aria-disabled': String(q.saving), onclick: save }, q.saving ? 'Saving…' : 'Save')),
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
