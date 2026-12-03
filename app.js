import * as M from './model.js';
import { h } from './charts.js';
import { GitHubStore, DemoStore } from './store.js';
import { demoData } from './demo.js';
import { overview, money, beans, isFilter, eur } from './views.js';
import { entryDialog, KINDS } from './entry.js';
import { freshQuick, quickBar } from './quick.js';

const $ = id => document.getElementById(id), KEY = 'coffee-tracker';
const VIEWS = { overview, money, beans };
const TITLES = { overview: 'Ledger', money: 'Money', beans: 'Beans' };
// quick: what is typed in "New entry", kept here so it survives redraws. sheet: on a phone, whether the pane is up.
// more: whether the ledger shows every entry or only the newest. last: what was saved last, with its Undo.
// flash: the ids of the rows that save touched, lit up for a moment. five: the people offered by name in the pane.
const state = { store: null, data: null, view: null, range: '12', query: '', filter: 'all', more: false, busy: false, drawn: null, quick: null, sheet: false, last: null, flash: null, five: null };
const today = () => { const n = new Date(); return new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const clone = x => x == null ? null : structuredClone(x), same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const stale = m => Object.assign(new Error(m), { stale: true });

// ---------- messages ----------
function say(text) {
  $('status').textContent = ''; setTimeout(() => { $('status').textContent = text; }, 50);
}
// Focus must not fall back to the page top when its element disappears.
function refocus() { if (document.activeElement === document.body) $('h1')?.focus({ preventScroll: true }); }
function alertMsg(text) { $('alert').firstElementChild.textContent = text; $('alert').hidden = !text; }
// What was saved last, with its Undo, and the rows it touched lit up for a moment. Beside the ledger it shows in
// the entry pane, in the line above Save (quick.js). Where the pane is not on screen, on a phone with the sheet
// down, it shows as a message over the page.
let flashing;
function toast(text, { rec, link } = {}) {
  state.last = { text, rec, link };
  state.flash = new Set(rec ? [rec, ...(rec.more || [])].filter(r => r.after).map(r => r.id) : []);
  clearTimeout(flashing); flashing = setTimeout(() => { state.flash = null; }, 2500);
  say(text); render(); showLast();
}
const hideToast = () => { state.last = null; showLast(); };
function showLast() {
  const l = state.last, inPane = state.view === 'overview' && (!dialog.isOpen() || closing) && (wide.matches || state.sheet);
  $('toast').hidden = !l || inPane;
  if (!l || inPane) return;
  $('toast').replaceChildren(...[h('p', {}, l.text),
    l.rec && h('button', { type: 'button', onclick: () => undo(l.rec) }, 'Undo'),
    l.link && h('a', { href: l.link[1], onclick: hideToast }, l.link[0]),
    h('button', { type: 'button', onclick: () => { hideToast(); $('h1')?.focus({ preventScroll: true }); } }, 'Dismiss')].filter(Boolean));
  document.documentElement.style.setProperty('--toast', $('toast').offsetHeight + 24 + 'px');
}

// ---------- saving ----------
// make(current) returns the new entry, or null to delete it. It can run more than once.
// more: other entries changed in the same save, as [{ id, make }], such as owed cups a payment settles.
// Saves that GitHub did not answer, with the state from before the first attempt.
const unanswered = new Map();
async function commit({ id, add, message, make, newPayer = null, more = [] }) {
  if (state.busy) return { ok: false, message: 'Another change is still being saved.' };
  state.busy = true;
  const key = `${add ? 'Add' : message} ${id}`, at = state.data.entries.findIndex(e => e.id === id);
  const first = unanswered.get(key) || { id, sent: [], local: clone(state.data.entries[at]), index: at };
  let rec;
  const settle = data => { state.data = data; unanswered.delete(key); refresh(); return { ok: true, rec }; };
  try {
    return settle(await state.store.save(d => {
      const i = d.entries.findIndex(e => e.id === id), cur = i < 0 ? null : d.entries[i], retry = first.sent.some(x => same(x.after, cur)), next = make(clone(cur), retry);
      rec = { id, before: add && (retry || !cur) ? null : clone(retry ? first.local : cur || first.local), after: null, index: i < 0 || retry ? first.index : i, payer: null };
      if (next?.type === 'cups' && !d.payers.includes(next.payer)) {
        const p = M.payerFor(d.payers, next.payer, newPayer);
        if (p.missing) throw stale(`“${p.missing}” is no longer a name in the ledger. The list is up to date now: choose the name again.`);
        next.payer = p.payer; if (p.added) { d.payers.push(p.payer); rec.payer = p.payer; }
      } else if (retry && next && first.sent.some(x => x.payer === next.payer)) rec.payer = next.payer;
      if (next) { if (cur) d.entries[i] = next; else d.entries.push(next); } else if (cur) d.entries.splice(i, 1);
      // A corrected name must not leave the unanswered one behind.
      if (retry && cur?.payer && first.sent.some(x => x.payer === cur.payer) && !d.entries.some(e => e.payer === cur.payer)) d.payers = d.payers.filter(p => p !== cur.payer);
      rec.after = clone(next);
      // On a retry the other entries may already be changed; keep the state from before the first attempt.
      const prior = retry ? first.sent.find(x => same(x.after, cur))?.more : null;
      rec.more = more.map((m, k) => {
        const j = d.entries.findIndex(e => e.id === m.id), c = j < 0 ? null : d.entries[j], n = m.make(clone(c), retry);
        if (n) { if (c) d.entries[j] = n; else d.entries.push(n); } else if (c) d.entries.splice(j, 1);
        return { id: m.id, before: prior?.[k]?.before ?? clone(c), after: clone(n), index: j };
      });
    }, message));
  } catch (e) {
    if (e.uncertain) { first.sent.push(rec); unanswered.set(key, first); }
    const maybe = e.uncertain || unanswered.has(key);
    if (e.stale || maybe) try {
      const data = await state.store.load(), landed = r => same(data.entries.find(x => x.id === r.id), r.after);
      if (e.uncertain && landed(rec) && (rec.more || []).every(landed)) return settle(data);
      state.data = data; refresh();
    } catch { /* the first error is the one to show */ }
    return { ok: false, message: e.message, uncertain: maybe && !e.stale, stale: e.stale, expired: e.status === 401 };
  } finally { state.busy = false; }
}
const refresh = () => { render(); dialog.refresh(); };
// Returns { ok, message } so the dialog can show the outcome where the person is looking.
async function undo(rec) {
  if (state.busy) return { ok: false, message: 'Another change is still being saved.' };
  state.busy = true; alertMsg('');
  try {
    state.data = await state.store.save(d => {
      // All entries of the change go back together, or none do.
      for (const r of [rec, ...(rec.more || [])]) {
        const i = d.entries.findIndex(e => e.id === r.id), cur = i < 0 ? null : d.entries[i];
        if (same(cur, r.before)) continue;
        if (!same(cur, r.after)) throw stale('This entry was changed since. Nothing was undone.');
        if (!r.before) d.entries.splice(i, 1);
        else if (cur) d.entries[i] = clone(r.before);
        else d.entries.splice(Math.min(r.index < 0 ? d.entries.length : r.index, d.entries.length), 0, clone(r.before));
      }
      if (rec.payer && !d.entries.some(e => e.payer === rec.payer)) d.payers = d.payers.filter(p => p !== rec.payer);
    }, 'Undo');
    refresh(); toast('Undone.'); refocus();
    return { ok: true };
  } catch (e) {
    const message = e.uncertain ? 'GitHub did not answer. The undo may have been saved. Press Undo again.' : e.message + (e.stale ? '' : ' Nothing was undone.');
    alertMsg(message); return { ok: false, message };
  } finally { state.busy = false; }
}
async function markPaid(e) {
  if (state.busy) return;
  const view = state.view;
  alertMsg(''); say('Saving…');
  const buttons = [...document.querySelectorAll('[data-pay]')], at = buttons.findIndex(b => b.dataset.pay === e.id);
  if (at >= 0) { buttons[at].textContent = 'Saving…'; buttons[at].setAttribute('aria-disabled', 'true'); }
  const r = await commit({ id: e.id, message: 'Mark paid', make: (cur, retry) => {
    if (!cur) throw stale('That entry was deleted elsewhere.');
    if (cur.paid_on && retry) return cur;
    if (cur.paid_on) throw stale('It was already marked paid.');
    return { ...cur, paid_on: today() };
  } });
  if (r.ok) toast(`Marked paid: ${e.payer}, ${eur(e.amount)}.`, { rec: r.rec });
  else { render(); alertMsg(r.uncertain ? 'GitHub did not answer. It may have been saved. Press Mark paid again.' : r.message + ' Nothing was saved.'); }
  // Take focus only if it was lost with the button.
  const now = document.activeElement;
  if (dialog.isOpen() || view !== state.view || (now !== document.body && !now.dataset.pay)) return;
  const left = document.querySelectorAll('[data-pay]');
  (left[Math.min(Math.max(at, 0), left.length - 1)] || $('owedH') || $('h1'))?.focus({ preventScroll: true });
}

// ---------- views and routes ----------
const ctx = { state, today, commit, undo, pending: id => [...unanswered.values()].some(u => u.id === id), sent: e => [...unanswered.values()].some(u => u.sent.some(x => same(x.after, e))), toast, markPaid, render, close: closeDialog, syncPane, showAdd, closeSheet,
  editingId: () => dialog.editingId(),
  setFilter(f) { state.filter = f; history.replaceState(null, '', f === 'all' ? '#/' : '#/?show=' + f); } };
const dialog = entryDialog(ctx);
const scrolls = {};
let openedInApp = false, opener = null, closing = false, leaving = false;

function render() {
  if (!state.view) return;
  const y = scrollY, el = $('view').contains(document.activeElement) ? document.activeElement : null, id = el?.id;
  const at = id === 'q' ? el.selectionStart : null, href = el?.getAttribute('href'), pay = el?.dataset.pay;
  const stops = () => [...$('view').querySelectorAll('a,button,summary,select,input,[tabindex]')], nth = el ? stops().indexOf(el) : -1;
  const opened = [...$('view').querySelectorAll('details')].map(x => x.open), sameView = $('view').dataset.view === state.view;
  $('view').replaceChildren(...VIEWS[state.view](ctx));
  if (sameView) [...$('view').querySelectorAll('details')].forEach((x, i) => { x.open = !!opened[i]; });
  $('view').dataset.view = state.view;
  scrollTo(0, y);
  const to = id ? $(id) : href || pay ? [...$('view').querySelectorAll('a,button')].find(x => href ? x.getAttribute('href') === href : x.dataset.pay === pay) : sameView && nth >= 0 && stops()[nth]?.tagName === el.tagName ? stops()[nth] : null;
  to?.focus({ preventScroll: true });
  if (to && at !== null) to.setSelectionRange(at, at);
  if (state.view === 'overview') {
    const host = $('paneAdd'), on = host.contains(document.activeElement) ? document.activeElement.id : null;
    host.replaceChildren(quickBar(ctx));
    if (on) $(on)?.focus({ preventScroll: true });
  }
  syncPane();
}
// The entry pane sits outside the view, beside the ledger: "New entry", or the entry being edited in its place.
// On a phone it is a sheet over the page, up while editing or after Add entry.
function syncPane() {
  const home = state.view === 'overview', edit = dialog.isOpen();
  $('main').dataset.view = state.view || '';
  $('pane').hidden = !home; $('entryForm').hidden = !edit; $('paneAdd').hidden = edit; $('addBtn').hidden = !home;
  $('pane').toggleAttribute('data-open', home && (edit || state.sheet));
  fitPane(); showLast();
}
// Beside the ledger the pane never reaches below the window: it scrolls inside itself, with Save at its foot.
const wide = matchMedia('(min-width:56.25em)');
function fitPane() {
  const p = $('pane');
  if (!p.hidden) p.style.maxHeight = wide.matches ? Math.max(280, innerHeight - Math.max(p.getBoundingClientRect().top, 0) - 16) + 'px' : '';
}
addEventListener('scroll', fitPane, { passive: true });
addEventListener('resize', fitPane);
// Show "New entry", leaving an edit if one is open.
function showAdd() {
  if (dialog.isOpen()) { dialog.hide(); history.replaceState(null, '', '#/'); document.title = TITLES.overview + ' · Coffee'; }
  state.sheet = true; syncPane();
}
function closeSheet() { state.sheet = false; syncPane(); $('addBtn').focus({ preventScroll: true }); }
function parse() {
  const [path, query] = location.hash.replace(/^#\/?/, '').split('?'), [a, b] = path.split('/');
  if (a === 'add') return { add: ['pay', 'tally', ...KINDS].includes(b) ? b : 'pay' };
  if (a === 'edit' && b) return { dialog: 'edit', arg: b };
  const show = new URLSearchParams(query || '').get('show');
  // "#/entries" was the full list's own page; it is the Ledger now.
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
  closing = false; history.scrollRestoration = 'manual';
  if (!state.data) return;
  const r = parse();
  // Every kind is added in the Ledger's entry pane: an Add link opens it at that kind.
  if (r.add) {
    if (dialog.isOpen()) dialog.hide();
    state.quick = { ...freshQuick(r.add), focus: true }; state.sheet = true;
    history.replaceState(null, '', '#/');
    document.title = TITLES.overview + ' · Coffee';
    if (state.view === 'overview') render(); else showView('overview');
    return;
  }
  if (r.dialog) {
    if (state.view !== 'overview') showView('overview');
    if (!dialog.isOpen()) { if (!ev) history.replaceState({ cold: true }, ''); openedInApp = !!ev && !history.state?.cold; }
    opener = location.hash;
    state.last = null; // opening an entry moves on from what was saved before
    if (!dialog.open(r.dialog, r.arg)) { location.replace('#/'); return alertMsg('That entry no longer exists.'); }
    document.title = 'Edit entry · Coffee';
    render(); // the row being edited is marked in the ledger
    return;
  }
  const wasOpen = dialog.isOpen();
  if (wasOpen) dialog.hide();
  document.title = TITLES[r.view] + ' · Coffee';
  const refilter = r.view === 'overview' && r.show !== state.filter;
  if (refilter) { state.filter = r.show; if (r.show !== 'all') state.query = ''; }
  if (r.view !== state.view) showView(r.view); else if (refilter || wasOpen) render();
  if (wasOpen) ([...document.links].find(a => a.getAttribute('href') === opener && a.getClientRects().length) || $('h1'))?.focus({ preventScroll: true });
}
function closeDialog() { if (closing) return; closing = true; if (openedInApp) history.back(); else location.replace('#/'); }
history.scrollRestoration = 'manual';
addEventListener('hashchange', route);
new ResizeObserver(() => document.documentElement.style.setProperty('--head', document.querySelector('header').offsetHeight + 'px')).observe(document.querySelector('header'));

// ---------- new day ----------
// A page left open overnight still holds yesterday's defaults.
function newDay() {
  const now = today();
  if (!state.data || state.busy || now === state.drawn) return;
  if (dialog.editing()) return dialog.receipt(); // an open edit keeps its values
  if (!dialog.isOpen() && document.activeElement?.id === 'q') return;
  dialog.newDay(state.drawn, now);
  state.drawn = now; state.five = null;
  render();
}
for (const [t, ev] of [[window, 'focus'], [window, 'pageshow'], [document, 'visibilitychange']]) t.addEventListener(ev, newDay);
setInterval(newDay, 60000);

// ---------- coming back ----------
// A tab left open keeps the ledger it loaded, so fetch the latest when the page is shown again.
// Not while saving or typing in the dialog; a load that something else overtook is dropped.
let loadedAt = 0;
async function reload() {
  if (!state.store || document.hidden || state.busy || Date.now() - loadedAt < 10000 || (dialog.isOpen() && dialog.dirty())) return;
  loadedAt = Date.now();
  const seen = state.data;
  try {
    const data = await state.store.load();
    if (state.data !== seen || state.busy || same(data, state.data)) return;
    state.data = data; refresh();
  } catch { /* keep what is shown; saving loads the latest anyway */ }
}
for (const [t, ev] of [[window, 'focus'], [window, 'pageshow'], [document, 'visibilitychange']]) t.addEventListener(ev, reload);

// ---------- light and dark ----------
// The system decides until someone picks; the pick is remembered on this device.
const THEME = 'coffee-theme', dark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'dark';
function showTheme() {
  const d = isDark();
  // The icon shows where the switch leads: a sun in the dark, a moon in the light.
  $('theme').dataset.to = d ? 'light' : 'dark';
  $('theme').title = d ? 'Switch to light mode' : 'Switch to dark mode';
  $('theme').setAttribute('aria-label', $('theme').title);
}
try { const t = localStorage.getItem(THEME); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch { /* private mode */ }
showTheme();
dark.addEventListener('change', showTheme);
$('theme').addEventListener('click', () => {
  const t = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME, t); } catch { /* private mode */ }
  showTheme();
});

// ---------- opening, footer ----------
const saved = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY)); } catch { return null; } };
const forget = () => { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); };
async function open(store, where, sample) {
  state.data = await store.load(); state.store = store; state.drawn = today(); loadedAt = Date.now();
  $('unlock').hidden = $('opening').hidden = true;
  $('nav').hidden = $('foot').hidden = false; $('sample').hidden = !sample; $('where').textContent = sample ? where : `Data in ${where} on GitHub`;
  route();
  if (!dialog.isOpen()) $('h1')?.focus({ preventScroll: true });
}
function unlockForm(message, retry, field) {
  for (const id of ['repo', 'token']) if (id === field) { $(id).setAttribute('aria-invalid', 'true'); $(id).setAttribute('aria-describedby', 'unlockErr'); } else { $(id).removeAttribute('aria-invalid'); $(id).removeAttribute('aria-describedby'); }
  $('unlock').hidden = false; $('opening').hidden = true;
  $('unlockErr').textContent = message || ''; $('unlockErr').hidden = !message; $('retry').hidden = !retry;
}
function leave() { leaving = true; history.replaceState(null, '', location.pathname); location.reload(); }
addEventListener('beforeunload', ev => { if (!leaving && dialog.dirty()) ev.preventDefault(); });
$('lock').addEventListener('click', () => { if (dialog.dirty() && !confirm('Lock and discard the unsaved draft?')) return; forget(); leave(); });
$('leaveSample').addEventListener('click', leave);
// A link to a filtered list starts with an empty search.
document.addEventListener('click', ev => { if (ev.target.closest('a[href*="?show="]')) { state.query = ''; scrolls.overview = 0; } });
// Opening another entry while one is open replaces it in the history, so one Close or Esc leaves editing.
document.addEventListener('click', ev => {
  const a = ev.target.closest('a[href^="#/edit/"]');
  if (!a || !dialog.isOpen() || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button) return;
  ev.preventDefault(); location.replace(a.getAttribute('href'));
});
$('addBtn').addEventListener('click', () => { showAdd(); $('paneTitle')?.focus({ preventScroll: true }); });
$('retry').addEventListener('click', () => location.reload());
$('demo').addEventListener('click', () => open(new DemoStore(demoData()), 'Sample data', true));
$('alert').querySelector('button').addEventListener('click', () => { alertMsg(''); $('h1')?.focus({ preventScroll: true }); });
$('skip').addEventListener('click', () => $('main').focus());
$('csv').addEventListener('click', () => {
  // A leading quote stops spreadsheet apps from running text as a formula.
  const q = x => { let t = String(x ?? ''); if (typeof x !== 'number' && /^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replaceAll('"', '""')}"`; };
  const cols = ['id', 'type', 'date', 'paid_on', 'payer', 'months', 'amount', 'price', 'kg', 'paid', 'discount', 'category', 'estimate', 'note'];
  const csv = [cols.join(','), ...state.data.entries.map(e => cols.map(c => q(c === 'months' ? e.months?.join(' ') : e[c])).join(','))].join('\n');
  const u = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  h('a', { href: u, download: 'coffee.csv' }).click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
});
$('unlockForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const c = { repo: $('repo').value.trim(), token: $('token').value.trim() }, btn = $('openBtn');
  if (btn.getAttribute('aria-disabled') === 'true') return;
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) { unlockForm('Write the repo as owner/name.', false, 'repo'); return $('repo').focus(); }
  if (!c.token) { unlockForm('Paste the token.', false, 'token'); return $('token').focus(); }
  btn.textContent = 'Opening…'; btn.setAttribute('aria-disabled', 'true'); $('demo').disabled = true;
  try {
    await open(new GitHubStore(c), c.repo, false);
    $('token').value = ''; forget(); ($('remember').checked ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(c));
  } catch (e) { unlockForm(e.message); }
  btn.textContent = 'Open'; btn.removeAttribute('aria-disabled'); $('demo').disabled = false;
});
$('repo').value = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] + '/coffee-data' : '';
const c = saved();
if (c?.repo && c?.token) {
  $('opening').hidden = false; $('repo').value = c.repo;
  open(new GitHubStore(c), c.repo, false).catch(e => unlockForm(e.message, true));
} else unlockForm();
