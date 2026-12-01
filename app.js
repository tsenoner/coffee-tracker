import * as M from './model.js';
import { h } from './charts.js';
import { GitHubStore, DemoStore } from './store.js';
import { demoData } from './demo.js';
import { overview, money, beans, entries, isFilter, eur } from './views.js';
import { entryDialog } from './entry.js';

const $ = id => document.getElementById(id), KEY = 'coffee-tracker';
const VIEWS = { overview, money, beans, entries };
const TITLES = { overview: 'Overview', money: 'Money', beans: 'Beans', entries: 'Entries' };
const state = { store: null, data: null, view: null, range: '12', query: '', filter: 'all', busy: false, drawn: null };
const today = () => { const n = new Date(); return new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const clone = x => x == null ? null : structuredClone(x), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const stale = m => Object.assign(new Error(m), { stale: true });

// ---------- messages ----------
function say(text) { $('status').textContent = ''; requestAnimationFrame(() => { $('status').textContent = text; }); }
function alertMsg(text) { $('alert').firstElementChild.textContent = text; $('alert').hidden = !text; }
const hideToast = () => { $('toast').hidden = true; };
function toast(text, { rec, link } = {}) {
  $('toast').replaceChildren(...[h('p', {}, text),
    rec && h('button', { type: 'button', onclick: () => undo(rec) }, 'Undo'),
    link && h('a', { href: link[1], onclick: hideToast }, link[0]),
    h('button', { type: 'button', onclick: hideToast }, 'Dismiss')].filter(Boolean));
  $('toast').hidden = false; say(text);
}

// ---------- saving ----------
// make(current) returns the new entry, or null to delete it. It can run more than once.
async function commit({ id, add, message, make }) {
  if (state.busy) return { ok: false, message: 'Another change is still being saved.' };
  state.busy = true;
  const local = state.data.entries.find(e => e.id === id), knew = new Set(state.data.payers);
  let rec;
  try {
    state.data = await state.store.save(d => {
      const i = d.entries.findIndex(e => e.id === id), cur = i < 0 ? null : d.entries[i], next = make(clone(cur));
      // After an unanswered save, the stored entry may already be the new one.
      rec = { id, before: add ? null : clone(!cur || same(cur, next) ? local : cur), after: clone(next), index: i < 0 ? state.data.entries.indexOf(local) : i, payer: null };
      if (next) { if (cur) d.entries[i] = next; else d.entries.push(next); } else if (cur) d.entries.splice(i, 1);
      if (next?.type === 'cups') {
        if (!d.payers.includes(next.payer)) d.payers.push(next.payer);
        if (!knew.has(next.payer)) rec.payer = next.payer;
      }
    }, message);
    render();
    return { ok: true, rec };
  } catch (e) {
    if (e.stale) try { state.data = await state.store.load(); render(); } catch { /* the first error is the one to show */ }
    return { ok: false, message: e.message, uncertain: e.uncertain, expired: e.status === 401 };
  } finally { state.busy = false; }
}
async function undo(rec) {
  if (state.busy) return;
  state.busy = true; alertMsg('');
  try {
    state.data = await state.store.save(d => {
      const i = d.entries.findIndex(e => e.id === rec.id), cur = i < 0 ? null : d.entries[i];
      if (!same(cur, rec.before)) {
        if (!same(cur, rec.after)) throw stale('This entry was changed since. Nothing was undone.');
        if (!rec.before) d.entries.splice(i, 1);
        else if (cur) d.entries[i] = clone(rec.before);
        else d.entries.splice(Math.min(rec.index < 0 ? d.entries.length : rec.index, d.entries.length), 0, clone(rec.before));
      }
      if (rec.payer && !d.entries.some(e => e.payer === rec.payer)) d.payers = d.payers.filter(p => p !== rec.payer);
    }, 'Undo');
    render(); toast('Undone.');
  } catch (e) { alertMsg(e.uncertain ? 'GitHub did not answer. The undo may have been saved. Press Undo again.' : e.message + (e.stale ? '' : ' Nothing was undone.')); }
  finally { state.busy = false; }
}
async function markPaid(e) {
  if (state.busy) return;
  alertMsg(''); say('Saving…');
  const buttons = [...document.querySelectorAll('[data-pay]')], at = buttons.findIndex(b => b.dataset.pay === e.id);
  if (at >= 0) { buttons[at].textContent = 'Saving…'; buttons[at].setAttribute('aria-disabled', 'true'); }
  const r = await commit({ id: e.id, message: 'Edit cups', make: cur => {
    if (!cur) throw stale('That entry was deleted elsewhere.');
    if (cur.paid_on) throw stale('It was already marked paid.');
    return { ...cur, paid_on: today() };
  } });
  if (r.ok) toast(`Marked paid: ${e.payer}, ${eur(e.amount)}.`, { rec: r.rec });
  else { render(); alertMsg(r.uncertain ? 'GitHub did not answer. It may have been saved. Press Mark paid again.' : r.message + ' Nothing was saved.'); }
  if (dialog.isOpen()) return;
  const left = document.querySelectorAll('[data-pay]');
  (left[Math.min(Math.max(at, 0), left.length - 1)] || $('owedH') || $('h1'))?.focus({ preventScroll: true });
}

// ---------- views and routes ----------
const ctx = { state, today, commit, toast, markPaid, render, close: closeDialog, closed, switchType,
  setFilter(f) { state.filter = f; history.replaceState(null, '', f === 'all' ? '#/entries' : '#/entries?show=' + f); } };
const dialog = entryDialog(ctx);
const scrolls = {};
let openedInApp = false, opener = null;

function render() {
  if (!state.view) return;
  const y = scrollY, id = $('view').contains(document.activeElement) ? document.activeElement.id : '';
  const at = id === 'q' ? document.activeElement.selectionStart : null;
  $('view').replaceChildren(...VIEWS[state.view](ctx));
  scrollTo(0, y);
  if (id && $(id)) { $(id).focus({ preventScroll: true }); if (at !== null) $(id).setSelectionRange(at, at); }
}
function parse() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), [a, b] = path.split('/');
  if (a === 'add') return { dialog: 'add', arg: [...M.TYPES, 'other'].includes(b) ? b : 'cups' };
  if (a === 'edit' && b) return { dialog: 'edit', arg: b };
  const show = new URLSearchParams(query || '').get('show');
  return { view: Object.hasOwn(VIEWS, a) ? a : 'overview', show: isFilter(show) ? show : 'all' };
}
function showView(view) {
  const first = state.view === null;
  if (!first) scrolls[state.view] = scrollY;
  state.view = view;
  render();
  for (const a of $('nav').querySelectorAll('a')) if (a.hash === (view === 'overview' ? '#/' : '#/' + view)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  if (first) return;
  $('h1').focus({ preventScroll: true });
  scrollTo(0, scrolls[view] || 0);
}
function route(ev) {
  if (!state.data) return;
  const r = parse();
  $('menu').open = false;
  if (r.dialog) {
    if (!state.view) showView('overview');
    if (!dialog.isOpen()) { openedInApp = !!ev; opener = location.hash; hideToast(); }
    if (!dialog.open(r.dialog, r.arg)) { location.replace('#/entries'); return alertMsg('That entry no longer exists.'); }
    document.title = (r.dialog === 'add' ? 'Add' : 'Edit') + ' entry · Coffee';
    return;
  }
  const wasOpen = dialog.isOpen();
  if (wasOpen) dialog.hide();
  document.title = TITLES[r.view] + ' · Coffee';
  const refilter = r.view === 'entries' && r.show !== state.filter;
  if (refilter) { state.filter = r.show; if (r.show !== 'all') state.query = ''; }
  if (r.view !== state.view) showView(r.view); else if (refilter) render();
  if (wasOpen) ([...document.links].find(a => a.getAttribute('href') === opener && a.getClientRects().length) || $('h1'))?.focus({ preventScroll: true });
}
function closeDialog() { if (openedInApp) history.back(); else location.replace('#/'); }
// The browser may close the dialog by itself; the address must follow.
function closed() { if (parse().dialog) closeDialog(); }
function switchType(t) { history.replaceState(null, '', '#/add/' + t); route(true); }
history.scrollRestoration = 'manual';
addEventListener('hashchange', route);

// ---------- new day ----------
// A page left open overnight still holds yesterday's defaults.
function newDay() {
  const now = today();
  if (!state.data || state.busy || now === state.drawn || dialog.editing()) return;
  if (!dialog.isOpen() && document.activeElement?.id === 'q') return;
  dialog.newDay(state.drawn, now);
  state.drawn = now;
  if (!dialog.isOpen()) render();
}
for (const [t, ev] of [[window, 'focus'], [window, 'pageshow'], [document, 'visibilitychange']]) t.addEventListener(ev, newDay);
setInterval(newDay, 60000);

// ---------- opening, menu ----------
const saved = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY)); } catch { return null; } };
const forget = () => { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); };
async function open(store, where, sample) {
  state.data = await store.load(); state.store = store; state.drawn = today();
  $('unlock').hidden = $('opening').hidden = true;
  $('nav').hidden = $('menu').hidden = false; $('sample').hidden = !sample; $('where').textContent = where;
  route();
}
function unlockForm(message, retry) {
  $('unlock').hidden = false; $('opening').hidden = true;
  $('unlockErr').textContent = message || ''; $('unlockErr').hidden = !message; $('retry').hidden = !retry;
}
const lock = () => { forget(); history.replaceState(null, '', location.pathname); location.reload(); };
addEventListener('beforeunload', ev => { if (dialog.dirty()) ev.preventDefault(); });
for (const id of ['lock', 'leaveSample']) $(id).addEventListener('click', lock);
$('retry').addEventListener('click', () => location.reload());
$('demo').addEventListener('click', () => open(new DemoStore(demoData()), 'Sample data', true));
$('alert').querySelector('button').addEventListener('click', () => alertMsg(''));
$('skip').addEventListener('click', () => $('main').focus());
document.addEventListener('click', ev => { if (!$('menu').contains(ev.target)) $('menu').open = false; });
$('menu').addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('menu').open) { $('menu').open = false; $('menu').firstElementChild.focus(); } });
$('csv').addEventListener('click', () => {
  $('menu').open = false;
  // A leading quote stops spreadsheet apps from running text as a formula.
  const q = x => { let t = String(x ?? ''); if (typeof x !== 'number' && /^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replaceAll('"', '""')}"`; };
  const cols = ['id', 'type', 'date', 'paid_on', 'payer', 'months', 'amount', 'price', 'kg', 'paid', 'discount', 'category', 'note'];
  const csv = [cols.join(','), ...state.data.entries.map(e => cols.map(c => q(c === 'months' ? e.months?.join(' ') : e[c])).join(','))].join('\n');
  const u = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  h('a', { href: u, download: 'coffee.csv' }).click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
});
$('unlockForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const c = { repo: $('repo').value.trim(), token: $('token').value.trim() }, btn = $('openBtn');
  if (btn.getAttribute('aria-disabled') === 'true') return;
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) { unlockForm('Write the repo as owner/name.'); return $('repo').focus(); }
  if (!c.token) { unlockForm('Paste the token.'); return $('token').focus(); }
  btn.textContent = 'Opening…'; btn.setAttribute('aria-disabled', 'true');
  try {
    await open(new GitHubStore(c), c.repo, false);
    $('token').value = ''; forget(); ($('remember').checked ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(c));
  } catch (e) { unlockForm(e.message); }
  btn.textContent = 'Open'; btn.removeAttribute('aria-disabled');
});
$('repo').value = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] + '/coffee-data' : '';
const c = saved();
if (c?.repo && c?.token) {
  $('opening').hidden = false; $('repo').value = c.repo;
  open(new GitHubStore(c), c.repo, false).catch(e => unlockForm(e.message, true));
} else unlockForm();
