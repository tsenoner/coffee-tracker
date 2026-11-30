// Small hand-written SVG charts. All text goes through textContent.
const NS = 'http://www.w3.org/2000/svg';
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false)); return el;
}
function s(tag, at = {}, text) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; }
const tip = () => document.getElementById('tip');
export const hideTip = () => { tip().hidden = true; };
function showTip(ev, text) {
  const t = tip(); t.textContent = text; t.hidden = false;
  t.style.left = Math.max(4, Math.min(ev.clientX + 12, innerWidth - t.offsetWidth - 4)) + 'px';
  t.style.top = Math.max(4, ev.clientY - t.offsetHeight - 10) + 'px';
}
function ticks(lo, hi) {
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw);
  const out = []; for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i++) out.push(+(i * step).toFixed(6)); return out;
}
const W = 560, H = 240, L = 52, R = 14, T = 12, B = 28;

// pts: [{t(ms), y, tip, dot?: 1|2}]. Set line:false for dots only, zero:true to include 0.
export function timeChart(pts, { label, fmt, zero = true, line = true, lastLabel = true }) {
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  if (!pts.length) { svg.append(s('text', { x: L, y: 60 }, 'No data in this range yet.')); return svg; }
  const ys = pts.map(p => p.y), tk = ticks(Math.min(...ys, ...(zero ? [0] : [])), Math.max(...ys, ...(zero ? [0] : [])));
  const lo = tk[0], hi = tk[tk.length - 1], t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const X = t => t1 === t0 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  for (const v of tk) svg.append(s('line', { class: 'gridline', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v)));
  for (let i = 0; i < 4; i++) { const t = t0 + (t1 - t0) * i / 3; if (i && t1 === t0) break; svg.append(s('text', { x: X(t), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === 3 ? 'end' : 'middle' }, new Date(t).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }))); }
  if (line) svg.append(s('path', { class: 'l1', d: pts.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.y).toFixed(1)).join('') }));
  for (const p of pts) if (p.dot) svg.append(s('circle', { class: 'd' + p.dot, cx: X(p.t), cy: Y(p.y), r: 5 }));
  const z = pts[pts.length - 1];
  if (lastLabel) svg.append(s('text', { class: 'val', x: X(z.t) - 4, y: Math.max(12, Y(z.y) - 10), 'text-anchor': 'end' }, fmt(z.y)));
  const c = s('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' }); svg.append(c);
  const hit = s('rect', { class: 'hit', x: L, y: 0, width: W - L - R, height: H }); svg.append(hit);
  hit.addEventListener('pointermove', ev => {
    const b = svg.getBoundingClientRect(), x = (ev.clientX - b.left) / b.width * W;
    const p = pts.reduce((a, q) => Math.abs(X(q.t) - x) < Math.abs(X(a.t) - x) ? q : a);
    c.setAttribute('x1', X(p.t)); c.setAttribute('x2', X(p.t)); c.setAttribute('visibility', 'visible'); showTip(ev, p.tip);
  });
  hit.addEventListener('pointerleave', () => { c.setAttribute('visibility', 'hidden'); hideTip(); });
  return svg;
}
export function barChart(rows, { label, fmt }) {
  const rh = 40, ht = rows.length * rh + 4, svg = s('svg', { viewBox: `0 0 ${W} ${ht}`, role: 'img', 'aria-label': label });
  const max = Math.max(...rows.map(r => r.v), 1);
  rows.forEach((r, i) => {
    const y = i * rh + 8, w = Math.max(4, r.v / max * (W - 200));
    const bar = s('rect', { class: 'b1', x: 100, y, width: w, height: 20, rx: 4 });
    bar.addEventListener('pointermove', e => showTip(e, `${r.k}: ${fmt(r.v)}`)); bar.addEventListener('pointerleave', hideTip);
    svg.append(s('text', { x: 92, y: y + 15, 'text-anchor': 'end' }, r.k), bar, s('text', { class: 'val', x: 108 + w, y: y + 15 }, fmt(r.v)));
  });
  return svg;
}
export function table(head, rows, cls = '') {
  return h('table', { className: cls }, h('thead', {}, h('tr', {}, head.map((x, i) => h('th', { className: i ? 'n' : '', scope: 'col' }, x)))),
    h('tbody', {}, rows.map(r => h('tr', { className: r.total ? 'total' : '' }, (r.cells || r).map((c, i) => h('td', { className: i ? 'n' : '' }, c))))));
}
// Text keeps full contrast: the tint is capped at 45 % of the series colour.
export function heat(rowKeys, cols, get) {
  const max = Math.max(1, ...rowKeys.flatMap(r => cols.map(c => get(r, c) || 0)));
  return h('table', { className: 'heat' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Payer'), cols.map(c => h('th', { scope: 'col' }, c.slice(2).replace('-', '/'))))),
    h('tbody', {}, rowKeys.map(r => h('tr', {}, h('th', { scope: 'row' }, r), cols.map(c => {
      const v = get(r, c), td = h('td', {}, v ? String(Math.round(v)) : '');
      if (v) td.style.background = `color-mix(in srgb, var(--s1) ${Math.round(8 + v / max * 37)}%, var(--card))`;
      return td;
    })))));
}
