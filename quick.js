// The Ledger's quick entry bar: one line for the common jobs, a payment or tally cups.
// Enter saves; the kind, month and payment stay for the next one, and the person picker opens again.
import * as M from './model.js';
import { h } from './charts.js';
import { eur, cupsText } from './views.js';

const $ = id => document.getElementById(id);
export const freshQuick = () => ({ job: 'pay', payer: '', newName: '', amount: '', month: '', when: 'today', day: '', settle: false, picker: false, query: '', error: '', saving: false });

// Start a payment from someone who owes, settling it (Still owed on the Ledger).
export function settleFrom(ctx, payer, owedCents) {
  ctx.state.quick = { ...freshQuick(), payer, amount: (owedCents / 100).toFixed(2).replace('.', ','), settle: true };
  ctx.render();
  $('qb_amount')?.focus();
}

export function quickBar(ctx) {
  const q = ctx.state.quick ??= freshQuick(), data = () => ctx.state.data, today = ctx.today(), thisM = today.slice(0, 7);
  const box = h('section', { className: 'quick', 'aria-label': 'Quick entry' }), pay = () => q.job === 'pay';
  const recent = () => {
    const latest = Object.create(null);
    for (const e of data().entries) if (e.payer) latest[e.payer] = [latest[e.payer] || '', M.entryDate(e)].sort()[1];
    return [...data().payers].sort((a, b) => (latest[b] || '').localeCompare(latest[a] || ''));
  };
  const month = () => q.month || (pay() ? M.guessMonth(data(), q.payer === '+' ? '' : q.payer, thisM) : M.prevMonth(thisM));
  const owedNow = () => (pay() && q.payer && q.payer !== '+' ? M.settlement(data(), q.payer, 0) : null);

  // Everything the save needs, and the line that says it back.
  function read() {
    const price = data().settings.price, typed = q.newName.trim();
    const payer = q.payer === '+' ? data().payers.find(p => M.sameName(p, typed)) || typed : q.payer;
    const cents = pay() ? M.parseMoney(q.amount) : (M.parseNum(q.amount) > 0 ? Math.round(M.parseNum(q.amount) * price * 100) : null);
    const paidOn = pay() ? (q.when === 'today' ? today : q.day) : null, m = month();
    const need = [!payer && 'who', !(cents > 0) && (pay() ? 'amount' : 'cups'), pay() && q.when === 'day' && !q.day && 'day paid'].filter(Boolean);
    if (need.length) return { line: `Still needed: ${need.join(', ')}.`, ok: false };
    if (pay() && q.when === 'day' && q.day > today) return { line: 'The day paid must be today or earlier.', ok: false };
    const e = { type: 'cups', payer, months: [m], amount: cents / 100, price, paid_on: paidOn, note: '' };
    const s = q.settle && pay() ? M.settlement(data(), payer, cents) : null, settle = s && s.owed.length ? s : null;
    if (settle && settle.restCents < 0) return { line: `That is less than the ${eur(settle.owedCents / 100)} ${payer} owes. Enter at least that, or turn off Settle.`, ok: false };
    // "€20.00 ≈ 33.3 cups" when the cups are rounded, "€18.30 = 30.5 cups" when exact.
    const c = cents / (price * 100), sign = +c.toFixed(1) === +c.toFixed(6) ? '=' : '≈';
    const paidWord = !paidOn ? 'not paid yet' : paidOn === today ? 'paid today' : 'paid ' + M.dayText(paidOn);
    const line = settle
      ? `${payer}, ${eur(cents / 100)} ${paidWord}: ${eur(settle.owedCents / 100)} settles ${M.monthsText(settle.months)}` + (settle.restCents > 0 ? `, ${eur(settle.restCents / 100)} for ${M.monthText(m)}.` : '.')
      : pay() ? `${payer}, ${eur(cents / 100)} ${sign} ${cupsText(c)} for ${M.monthText(m)}, ${paidWord}.` : `${payer}, ${cupsText(c)} = ${eur(cents / 100)} for ${M.monthText(m)}, not paid yet.`;
    return { line, ok: true, e, settle, newPayer: q.payer === '+' && !data().payers.some(p => M.sameName(p, typed)) ? payer : null };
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
    const res = await ctx.commit({ id, add: true, newPayer, more, message: settle ? 'Add payment, settle owed cups' : 'Add cups',
      make: (cur, retry) => { if (cur && !retry) throw Object.assign(new Error('This entry was changed somewhere else.'), { stale: true }); return entry && { id, ...entry }; } });
    q.saving = false;
    if (res.ok) {
      ctx.toast(`Added: ${e.payer}, ${pay() ? eur(e.amount) : cupsText(e.amount / e.price)}${settle ? `, settling ${eur(settle.owedCents / 100)}` : ''}.`, { rec: res.rec });
      Object.assign(q, { payer: '', newName: '', amount: '', settle: false, query: '', picker: true });
      ctx.render(); $('qb_find')?.focus();
    } else {
      q.error = res.uncertain ? 'GitHub did not answer. It may have been saved: check the ledger before saving again.' : `${res.message} Nothing was saved.`;
      if (res.stale && q.payer !== '+' && !data().payers.includes(q.payer)) q.payer = '';
      ctx.render();
    }
  }

  function pick(p) { Object.assign(q, { payer: p, newName: '', settle: false, picker: false, query: '', error: '' }); draw(); $('qb_amount')?.focus(); }
  function picker() {
    const all = recent(), typed = q.query.trim(), hits = typed ? M.findPeople(all, typed) : all.slice(0, 6);
    const list = h('ul', { className: 'qb-list', id: 'qb_people' }, hits.map(p => {
      const s = M.settlement(data(), p, 0);
      return h('li', {}, h('button', { type: 'button', onclick: () => pick(p) }, h('span', { className: 'ini', 'aria-hidden': 'true' }, M.initials(p)), h('span', {}, p), s.owedCents ? h('span', { className: 'sub' }, `owes ${eur(s.owedCents / 100)}`) : null));
    }));
    const canAdd = typed && !all.some(p => M.sameName(p, typed));
    const add = () => { Object.assign(q, { payer: '+', newName: typed, picker: false, query: '' }); draw(); $('qb_amount')?.focus(); };
    const find = h('input', { id: 'qb_find', type: 'text', autocomplete: 'off', spellcheck: false, placeholder: 'Type a name or initials', 'aria-label': 'Find a person', 'aria-controls': 'qb_people', value: q.query,
      oninput: () => { q.query = find.value; const sel = find.selectionStart; draw(); const f = $('qb_find'); f.focus(); f.setSelectionRange(sel, sel); },
      onkeydown: ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); if (hits[0]) pick(hits[0]); else if (canAdd) add(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); q.picker = false; q.query = ''; draw(); $('qb_who')?.focus(); }
      } });
    return h('div', { className: 'qb-pop', role: 'group', 'aria-label': 'Choose a person' }, find,
      hits.length ? list : h('p', { className: 'sub' }, `No one matches “${typed}”.`),
      canAdd && h('button', { type: 'button', className: 'link', onclick: add }, `Add “${typed}” as new person`));
  }

  function parts() {
    const r = read(), m = month(), owed = owedNow(), name = q.payer === '+' ? q.newName : q.payer;
    const seg = (job, label) => h('button', { type: 'button', 'aria-pressed': String(q.job === job), onclick: () => { Object.assign(q, { job, settle: false, month: '', error: '' }); draw(); } }, label);
    const months = [...new Set([M.prevMonth(M.prevMonth(thisM)), M.prevMonth(thisM), thisM, m])].sort();
    // One click instead of a menu: the few months and days that come up, as buttons.
    const opt = (on, label, title, onclick) => h('button', { type: 'button', className: 'qb-opt', 'aria-pressed': String(on), title, onclick }, label);
    const short = x => x.slice(0, 4) === thisM.slice(0, 4) ? M.monthShort(x).replace(/ \d+$/, '') : M.monthShort(x);
    const amount = h('input', { id: 'qb_amount', inputMode: 'decimal', autocomplete: 'off', placeholder: '0', value: q.amount, 'aria-label': pay() ? 'Amount paid, in euros' : 'Cups from the tally sheet',
      oninput: () => { q.amount = amount.value; q.error = ''; line.textContent = read().line; line.className = 'qb-line'; },
      onkeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } } });
    const line = h('p', { className: q.error ? 'qb-line bad' : 'qb-line', role: 'status' }, q.error || r.line);
    // Two groups that wrap as wholes: who and how much, then when and Save. A narrow window moves the whole
    // second group down, Save at its right end, instead of stranding Save on a line of its own.
    return [
      h('div', { className: 'qb-row' }, h('div', { className: 'qb-group' },
        h('div', { className: 'qb-seg', role: 'group', 'aria-label': 'Kind of entry' }, seg('pay', 'Payment'), seg('tally', 'Tally')),
        h('button', { type: 'button', id: 'qb_who', className: 'qb-who', 'aria-expanded': String(q.picker), onclick: () => { q.picker = !q.picker; q.query = ''; draw(); if (q.picker) $('qb_find')?.focus(); } },
          h('span', { className: name ? 'ini on' : 'ini', 'aria-hidden': 'true' }, name ? M.initials(name) : '?'),
          h('span', {}, name ? (q.payer === '+' ? `New: ${name}` : name) : pay() ? 'Who paid?' : 'Who drank?')),
        h('label', { className: 'qb-amount' }, h('span', { className: 'sub' }, pay() ? 'Amount' : 'Cups'), pay() && h('span', { className: 'cur', 'aria-hidden': 'true' }, '€'), amount)),
        h('div', { className: 'qb-group end' }, h('div', { className: 'qb-pill qb-opts', role: 'group', 'aria-label': 'Month drunk' }, h('span', { className: 'sub', 'aria-hidden': 'true' }, 'For'),
          months.map(x => opt(x === m, short(x), M.monthText(x), () => { q.month = x; draw(); }))),
        pay() ? h('div', { className: 'qb-pill qb-opts', role: 'group', 'aria-label': 'Day paid' }, h('span', { className: 'sub', 'aria-hidden': 'true' }, 'Paid'),
          opt(q.when === 'today', 'Today', M.dayText(today), () => { q.when = 'today'; draw(); }),
          opt(q.when === 'day', 'Other day', 'Pick the day it was paid', () => { q.when = 'day'; draw(); $('qb_day')?.focus(); }))
          : h('span', { className: 'qb-pill dashed' }, 'Not paid yet'),
        pay() && q.when === 'day' && h('input', { id: 'qb_day', type: 'date', className: 'qb-day', max: today, value: q.day, 'aria-label': 'Day paid', onchange: ev => { q.day = ev.target.value; draw(); } }),
        owed && owed.owedCents > 0 && h('button', { type: 'button', id: 'qb_settle', className: 'qb-settle', 'aria-pressed': String(q.settle), onclick: () => { q.settle = !q.settle; draw(); } },
          `${q.settle ? '✓ ' : ''}Settle ${eur(owed.owedCents / 100)} owed`),
        h('button', { type: 'button', id: 'qb_save', className: 'primary qb-save', 'aria-disabled': String(q.saving), onclick: save }, q.saving ? 'Saving…' : 'Save'))),
      line,
      q.picker && picker(),
      h('p', { className: 'qb-more' }, h('a', { href: '#/add/purchase' }, 'Beans bought, weigh-in or other entry'))
    ];
  }
  function draw() {
    const id = box.contains(document.activeElement) ? document.activeElement.id : null;
    box.replaceChildren(...parts().filter(Boolean));
    if (id && id !== 'qb_find') $(id)?.focus({ preventScroll: true });
  }
  draw();
  return box;
}
