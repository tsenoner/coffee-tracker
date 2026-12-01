// Small hand-written helpers and one SVG chart. All text goes through textContent.
const NS = 'http://www.w3.org/2000/svg';
const ATTR_ONLY = ['list', 'form']; // read-only as properties
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && !ATTR_ONLY.includes(k)) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(2).filter(x => x != null && x !== false));
  return el;
}
function s(tag, at = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in at) e.setAttribute(k, at[k]);
  if (text != null) e.textContent = text;
  return e;
}

// rows: arrays of cells, or { cells, total }. The first cell of a row is its header.
export function table(caption, head, rows, cls = '') {
  return h('table', { className: cls }, h('caption', { className: 'sr' }, caption),
    h('thead', {}, h('tr', {}, head.map(x => h('th', { scope: 'col' }, x)))),
    h('tbody', {}, rows.map(r => h('tr', { className: r.total ? 'total' : '' },
      (r.cells || r).map((c, i) => i ? h('td', {}, c) : h('th', { scope: 'row' }, c))))));
}

function ticks(lo, hi) {
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / 3, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw * 0.999), out = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i++) out.push(+(i * step).toFixed(6));
  return out;
}
function monthStarts(t0, t1, n) {
  const all = [], d = new Date(t0);
  for (let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), i = 0; t <= t1; t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + ++i, 1)) if (t >= t0) all.push(t);
  if (all.length <= n) return all;
  return [...new Set(Array.from({ length: n }, (_, i) => all[Math.round(i * (all.length - 1) / (n - 1))]))];
}
const label = t => new Date(t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// points: [{ t (ms), y, read, dot?: 1 circle | 2 diamond }]
export function timeChart(points, { title, fmt, line = true, onAll }) {
  if (!points.length) return h('div', {}, h('p', {}, 'Nothing in this period. ', onAll && h('button', { type: 'button', className: 'link', onclick: onAll }, 'Show all time')));
  const last = points[points.length - 1];
  const read = h('p', { className: 'readout' }, last.read), plot = h('div', { className: 'plot' });
  let drawn = 0;
  const draw = () => {
    const W = plot.clientWidth, H = plot.clientHeight;
    if (!W || W === drawn) return;
    drawn = W;
    const ys = points.map(p => p.y), top = Math.max(0, ...ys), low = Math.min(0, ...ys),
      tk = ticks(low > -0.03 * top ? 0 : low, top), lo = tk[0], hi = tk[tk.length - 1];
    const L = 8 + 7 * Math.max(...tk.map(v => fmt(v).length)), R = 10, T = 10, B = 26;
    const t0 = points[0].t, t1 = last.t;
    const X = t => t1 === t0 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': title });
    for (const v of tk) svg.append(s('line', { class: v === 0 ? 'zero' : 'g', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v)));
    const xs = t1 === t0 ? [t0] : monthStarts(t0, t1, W < 480 ? 3 : 5);
    for (const t of xs) { const x = X(t); svg.append(s('text', { x, y: H - 6, 'text-anchor': x < L + 30 ? 'start' : x > W - R - 30 ? 'end' : 'middle' }, label(t))); }
    if (line && points.length > 1) svg.append(s('path', { class: 'l', d: points.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.y).toFixed(1)).join('') }));
    for (const p of points) {
      const x = X(p.t), y = Y(p.y);
      if (p.dot === 2) svg.append(s('path', { class: 'd2', d: `M${x},${y - 7}l7,7l-7,7l-7,-7z` }));
      else if (p.dot || points.length === 1) svg.append(s('circle', { class: 'd1', cx: x, cy: y, r: 5.5 }));
    }
    const cross = s('line', { class: 'x', y1: T, y2: H - B, visibility: 'hidden' }), hit = s('rect', { class: 'hit', x: 0, y: 0, width: W, height: H });
    const show = ev => {
      const x = ev.clientX - svg.getBoundingClientRect().left;
      const p = points.reduce((a, q) => Math.abs(X(q.t) - x) < Math.abs(X(a.t) - x) ? q : a);
      cross.setAttribute('x1', X(p.t)); cross.setAttribute('x2', X(p.t)); cross.setAttribute('visibility', 'visible');
      read.textContent = p.read;
    };
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); read.textContent = last.read; });
    svg.append(cross, hit); plot.replaceChildren(svg);
  };
  new ResizeObserver(draw).observe(plot);
  return h('div', {}, read, plot);
}
