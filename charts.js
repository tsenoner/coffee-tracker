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
// A note: one line until it has focus, then as tall as its text. Enter does not break the line; it saves.
export function noteBox({ id, value, oninput, onenter, ...rest }) {
  const el = h('textarea', { id, rows: 1, autocomplete: 'off', placeholder: 'Optional', value, ...rest });
  // As tall as its text, and kept in view: the pane it sits in scrolls, with Save pinned over its foot.
  const grow = () => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; el.scrollIntoView({ block: 'nearest' }); };
  el.addEventListener('focus', grow);
  el.addEventListener('input', () => { oninput(el.value.replace(/\s*\n\s*/g, ' ')); grow(); });
  el.addEventListener('blur', () => { el.style.height = ''; el.scrollTop = 0; });
  el.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); onenter(); } });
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

// points: [{ t (ms), y, read, dot?: 1 circle | 2 diamond, tag?: a word beside the mark }]. rest: the line shown
// while nobody points at the chart. forecast: { t, y }, where the line is expected to end, drawn dashed from the
// last point.
export function timeChart(points, { title, fmt, line = true, onAll, rest, forecast }) {
  if (!points.length) return h('div', {}, h('p', {}, 'Nothing in this period. ', onAll && h('button', { type: 'button', className: 'link', onclick: onAll }, 'Show all time')));
  const last = points[points.length - 1], idle = rest ?? last.read;
  const read = h('p', { className: 'readout' }, idle), plot = h('div', { className: 'plot' });
  let drawn = 0;
  const draw = () => {
    const W = plot.clientWidth, H = plot.clientHeight;
    if (!W || W === drawn) return;
    drawn = W;
    // Reserve the tallest readout, so the plot does not move while reading values.
    read.style.minHeight = ''; let tall = 0;
    const longest = [...points].sort((a, b) => b.read.length - a.read.length).slice(0, 8);
    for (const p of [...longest, { read: idle }]) { read.textContent = p.read; tall = Math.max(tall, read.offsetHeight); }
    read.textContent = idle; read.style.minHeight = tall + 'px';
    const ys = points.map(p => p.y), top = Math.max(0, ...ys), low = Math.min(0, ...ys),
      tk = ticks(low > -0.03 * top ? 0 : low, top), lo = tk[0], hi = tk[tk.length - 1];
    const dec = [0, 1, 2, 3].find(d => tk.every(v => Math.abs(+v.toFixed(d) - v) < 1e-9)) ?? 3;
    const L = 8 + 7 * Math.max(...tk.map(v => fmt(v, dec).length)), R = 10, T = 10, B = 26;
    const t0 = points[0].t, t1 = Math.max(last.t, forecast?.t ?? 0);
    const X = t => t1 === t0 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': title });
    for (const v of tk) svg.append(s('line', { class: v === 0 ? 'zero' : 'g', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }), s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v, dec)));
    const xs = t1 === t0 ? [t0] : monthStarts(t0, t1, W < 480 ? 3 : 5);
    let free = Infinity; // labels are placed from the last one back, skipping any that would touch
    for (const t of [...new Set([t0, ...xs])].reverse()) {
      const x = X(t), w = 58, a = x < L + w / 2 ? 'start' : x > W - R - w / 2 ? 'end' : 'middle', left = a === 'start' ? x : a === 'end' ? x - w : x - w / 2;
      if (left + w + 8 > free) continue;
      free = left; svg.append(s('text', { x, y: H - 6, 'text-anchor': a }, label(t)));
    }
    if (line && points.length > 1) svg.append(s('path', { class: 'l', d: points.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ',' + Y(p.y).toFixed(1)).join('') }));
    if (forecast) svg.append(s('path', { class: 'f', d: `M${X(last.t).toFixed(1)},${Y(last.y).toFixed(1)}L${X(forecast.t).toFixed(1)},${Y(forecast.y).toFixed(1)}` }),
      s('circle', { class: 'fe', cx: X(forecast.t), cy: Y(forecast.y), r: 4 }));
    const tags = [];
    for (const p of points) {
      const x = X(p.t), y = Y(p.y);
      if (p.dot === 2) svg.append(s('path', { class: 'd2', d: `M${x},${y - 7}l7,7l-7,7l-7,-7z` }));
      else if (p.dot || points.length === 1) svg.append(s('circle', { class: 'd1', cx: x, cy: y, r: 5.5 }));
      if (p.tag) tags.push([p, x, y]);
    }
    // A word beside the latest mark of each kind says what the shapes mean: left of a circle, right of a diamond,
    // the other side where it would leave the plot, and left out where it would sit on another word.
    const taken = [];
    for (const [p, x, y] of tags) {
      const w = 7 * p.tag.length, wantEnd = p.dot !== 2, end = wantEnd ? x - 10 - w >= L : x + 10 + w > W - R;
      const box = { l: end ? x - 10 - w : x + 10, r: end ? x - 10 : x + 10 + w, y: Math.max(T + 10, y - 8) };
      if (taken.some(b => b.l < box.r + 4 && box.l < b.r + 4 && Math.abs(b.y - box.y) < 14)) continue;
      taken.push(box); svg.append(s('text', { class: 'tag', x: end ? box.r : box.l, y: box.y, 'text-anchor': end ? 'end' : 'start' }, p.tag));
    }
    const cross = s('line', { class: 'x', y1: T, y2: H - B, visibility: 'hidden' }), hit = s('rect', { class: 'hit', x: 0, y: 0, width: W, height: H });
    const show = ev => {
      const x = ev.clientX - svg.getBoundingClientRect().left;
      const p = points.reduce((a, q) => Math.abs(X(q.t) - x) < Math.abs(X(a.t) - x) ? q : a);
      cross.setAttribute('x1', X(p.t)); cross.setAttribute('x2', X(p.t)); cross.setAttribute('visibility', 'visible');
      read.textContent = p.read;
    };
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); read.textContent = idle; });
    svg.append(cross, hit); plot.replaceChildren(svg);
  };
  new ResizeObserver(draw).observe(plot);
  return h('div', {}, read, plot);
}
