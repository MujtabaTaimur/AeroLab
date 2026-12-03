import { h, s, fmt, download, hms } from './dom.js';

export function indexAt(arr, x) {
  let lo = 0, hi = arr.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= x) lo = m; else hi = m - 1; }
  return lo;
}

export function chartGroup(distance) {
  const listeners = new Set();
  const g = {
    full: [0, distance], domain: [0, distance], cursor: null,
    on(fn) { listeners.add(fn); },
    setCursor(v) { g.cursor = v; listeners.forEach((f) => f('cursor')); },
    setDomain(a, b) {
      const w = Math.max(50, Math.min(distance, b - a));
      const start = Math.max(0, Math.min(distance - w, a));
      g.domain = [start, start + w]; listeners.forEach((f) => f('domain'));
    },
    reset() { g.setDomain(0, distance); },
  };
  return g;
}

const niceTicks = (a, b, n = 5) => {
  const span = b - a || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const out = [];
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-6; v += step) out.push(+v.toFixed(10));
  return out;
};

const timeTicks = (a, b) => {
  const step = [10, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 43200].find((x) => (b - a) / x <= 7) || 86400;
  return Array.from({ length: Math.floor(b / step) - Math.ceil(a / step) + 1 }, (_, i) => (Math.ceil(a / step) + i) * step);
};

function exportImage(svg, name, kind) {
  const copy = svg.cloneNode(true);
  const live = [svg, ...svg.querySelectorAll('*')], dead = [copy, ...copy.querySelectorAll('*')];
  live.forEach((el, i) => {
    const cs = getComputedStyle(el);
    for (const p of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'font-size', 'font-family', 'opacity']) dead[i].style.setProperty(p, cs.getPropertyValue(p));
  });
  const box = svg.viewBox.baseVal;
  copy.setAttribute('width', box.width); copy.setAttribute('height', box.height);
  const text = new XMLSerializer().serializeToString(copy);
  if (kind === 'svg') return download(`${name}.svg`, text, 'image/svg+xml');
  const img = new Image();
  img.onload = () => {
    const c = h('canvas', { width: box.width * 2, height: box.height * 2 });
    const ctx = c.getContext('2d');
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--surface'); ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => download(`${name}.png`, b));
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
}

export function lineChart({ title, unit, series, group, time, height = 210, digits = 1, xLabel, exportable = true }) {
  const W = 720, H = height, m = { l: 48, r: 12, t: 8, b: 30 };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': `${title} (${unit})` });
  const readout = h('div', { class: 'readout', 'aria-live': 'off' });
  const toX = (d) => (time ? time.t[indexAt(time.s, d)] : d);
  const toD = (x) => (time ? time.s[indexAt(time.t, x)] : x);
  const domain = () => (group ? group.domain.map(toX) : [series[0].xs[0], series[0].xs.at(-1)]);
  let sx, sy, ix, cursorLine, dots, selection;

  const label = (x) => (xLabel ? fmt(x, 0) : time ? hms(x) : fmt(x / 1000, domain()[1] - domain()[0] < 5000 ? 2 : 1));

  function draw() {
    const [x0, x1] = domain();
    let lo = Infinity, hi = -Infinity;
    const visible = series.map((se) => {
      const a = indexAt(se.xs, x0), b = Math.min(se.xs.length - 1, indexAt(se.xs, x1) + 1);
      const stride = Math.max(1, Math.floor((b - a) / 800));
      const idx = [];
      for (let i = a; i <= b; i += stride) idx.push(i);
      if (idx.at(-1) !== b) idx.push(b);
      for (const i of idx) { lo = Math.min(lo, se.ys[i]); hi = Math.max(hi, se.ys[i]); }
      return idx;
    });
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    sx = (x) => m.l + ((x - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
    sy = (y) => H - m.b - ((y - lo) / (hi - lo)) * (H - m.t - m.b);
    ix = (px) => x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0);
    const clip = `c${Math.random().toString(36).slice(2)}`;
    const nodes = [s('clipPath', { id: clip }, s('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b }))];
    for (const v of niceTicks(lo, hi, 4)) {
      nodes.push(s('line', { class: v === 0 ? 'axis' : 'grid', x1: m.l, x2: W - m.r, y1: sy(v), y2: sy(v) }),
        s('text', { class: 'tick', x: m.l - 6, y: sy(v) + 4, 'text-anchor': 'end' }, String(+v.toPrecision(6))));
    }
    for (const v of time ? timeTicks(x0, x1) : niceTicks(xLabel ? x0 : x0 / 1000, xLabel ? x1 : x1 / 1000, 6)) {
      const x = time || xLabel ? v : v * 1000;
      nodes.push(s('text', { class: 'tick', x: sx(x), y: H - 14, 'text-anchor': 'middle' }, time ? hms(v) : String(v)));
    }
    nodes.push(s('text', { class: 'tick', x: W - m.r, y: H - 2, 'text-anchor': 'end' }, xLabel || (time ? 'time' : 'distance, km')));
    series.forEach((se, k) => {
      const d = visible[k].map((i, j) => `${j ? 'L' : 'M'}${sx(se.xs[i]).toFixed(1)},${sy(se.ys[i]).toFixed(1)}`).join('');
      nodes.push(s('path', { d, fill: 'none', stroke: se.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-dasharray': se.dash, 'clip-path': `url(#${clip})` }));
    });
    cursorLine = s('line', { class: 'cursor', y1: m.t, y2: H - m.b, visibility: 'hidden' });
    dots = series.map((se) => s('circle', { r: 4, fill: se.color, class: 'dot', visibility: 'hidden' }));
    selection = s('rect', { class: 'selection', y: m.t, height: H - m.t - m.b, width: 0 });
    nodes.push(selection, cursorLine, ...dots);
    svg.replaceChildren(...nodes);
    mark();
  }

  function mark(localX) {
    const x = localX ?? (group?.cursor == null ? null : toX(group.cursor));
    const inside = x != null && x >= domain()[0] && x <= domain()[1];
    cursorLine.setAttribute('visibility', inside ? 'visible' : 'hidden');
    if (inside) { cursorLine.setAttribute('x1', sx(x)); cursorLine.setAttribute('x2', sx(x)); }
    const parts = series.map((se, k) => {
      let value = null;
      if (inside) {
        const i = indexAt(se.xs, x);
        value = se.ys[i];
        dots[k].setAttribute('cx', sx(se.xs[i])); dots[k].setAttribute('cy', sy(value));
      }
      dots[k].setAttribute('visibility', inside ? 'visible' : 'hidden');
      return h('span', {}, series.length > 1 && h('i', { style: `background:${se.color}` }), series.length > 1 ? `${se.name} ` : '', value == null ? '' : h('b', {}, `${fmt(value, digits)} ${unit}`));
    });
    readout.replaceChildren(...parts, inside ? h('span', { class: 'muted' }, `at ${label(x)}${xLabel || time ? '' : ' km'}`) : '');
  }

  const pointer = (e) => {
    const r = svg.getBoundingClientRect();
    return Math.max(m.l, Math.min(W - m.r, ((e.clientX - r.left) / r.width) * W));
  };
  let drag = null;
  svg.addEventListener('pointerdown', (e) => {
    if (!group) return;
    drag = { px: pointer(e), pan: e.shiftKey, domain: [...group.domain] };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', (e) => {
    const px = pointer(e);
    if (drag?.pan) {
      const shift = ((drag.px - px) / (W - m.l - m.r)) * (drag.domain[1] - drag.domain[0]);
      group.setDomain(drag.domain[0] + shift, drag.domain[1] + shift);
      return;
    }
    if (drag) { selection.setAttribute('x', Math.min(px, drag.px)); selection.setAttribute('width', Math.abs(px - drag.px)); }
    if (group) group.setCursor(toD(ix(px))); else mark(ix(px));
  });
  svg.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const px = pointer(e), d = drag; drag = null;
    selection.setAttribute('width', 0);
    if (!d.pan && Math.abs(px - d.px) > 8) group.setDomain(toD(ix(Math.min(px, d.px))), toD(ix(Math.max(px, d.px))));
  });
  svg.addEventListener('dblclick', () => group?.reset());
  group?.on((what) => (what === 'domain' ? draw() : mark()));
  draw();

  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return h('figure', { class: 'chartbox' },
    h('figcaption', {}, h('strong', {}, `${title} (${unit})`),
      exportable && h('span', { class: 'tools' },
        h('button', { class: 'link', onclick: () => exportImage(svg, name, 'svg') }, 'SVG'),
        h('button', { class: 'link', onclick: () => exportImage(svg, name, 'png') }, 'PNG'))),
    readout, svg);
}

export function barList(items, unit, digits = 1) {
  const max = Math.max(...items.map((i) => Math.abs(i.value)), 1e-9);
  return h('div', { class: 'bars' }, items.map((i) => h('div', { class: 'bar-row', title: `${i.label}: ${fmt(i.value, digits)} ${unit}` },
    h('span', {}, i.label),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar', style: `width:${(Math.abs(i.value) / max) * 100}%;background:${i.color || 'var(--series-1)'}` })),
    h('b', {}, `${fmt(i.value, digits)} ${unit}`))));
}
