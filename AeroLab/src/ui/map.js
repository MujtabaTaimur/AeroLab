import { h, s, fmt } from './dom.js';
import { indexAt } from './charts.js';

const RAMP = ['#86b6ef', '#5598e7', '#2a78d6', '#1c5cab', '#104281'];
const merc = (lat, lon) => [(lon + 180) / 360, (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2];

export function routeMap(route, group, result) {
  const W = 720, H = 440;
  const pts = route.lat.map((la, i) => merc(la, route.lon[i]));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((W - 80) / (maxX - minX || 1e-6), (H - 80) / (maxY - minY || 1e-6));
  const X = (x) => W / 2 + (x - (minX + maxX) / 2) * scale, Y = (y) => H / 2 + (y - (minY + maxY) / 2) * scale;
  const dist = (i) => i * route.ds;

  const metrics = { grade: { label: 'Gradient', unit: '%', get: (i) => route.grade[i] * 100 } };
  if (result) {
    const sm = result.samples, at = (k, f = 1) => (i) => sm[k][indexAt(sm.s, dist(i))] * f;
    metrics.speed = { label: 'Speed', unit: 'km/h', get: at('v', 3.6) };
    metrics.power = { label: 'Power', unit: 'W', get: at('power') };
  }

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'map', role: 'img', 'aria-label': 'Route map' });
  const tiles = s('g'), line = s('g'), over = s('g');
  const marker = s('circle', { r: 7, class: 'marker', visibility: 'hidden' });
  svg.append(tiles, line, over, marker);
  const legend = h('div', { class: 'readout' }), info = h('div', { class: 'readout' });

  function paint(key) {
    const met = metrics[key];
    const n = pts.length, stride = Math.max(1, Math.floor(n / 500));
    const values = pts.map((_, i) => met.get(i));
    const sorted = [...values].sort((a, b) => a - b);
    const lo = sorted[Math.floor(n * 0.02)], hi = sorted[Math.floor(n * 0.98)];
    const segs = [];
    for (let i = 0; i < n - 1; i += stride) {
      const j = Math.min(n - 1, i + stride);
      const k = Math.max(0, Math.min(4, Math.floor(((values[i] - lo) / (hi - lo || 1)) * 5)));
      segs.push(s('line', { x1: X(xs[i]), y1: Y(ys[i]), x2: X(xs[j]), y2: Y(ys[j]), stroke: RAMP[k], 'stroke-width': 4, 'stroke-linecap': 'round' }));
    }
    line.replaceChildren(...segs);
    legend.replaceChildren(h('span', {}, `${met.label}: ${fmt(lo)} `), ...RAMP.map((c) => h('i', { style: `background:${c}` })), h('span', {}, ` ${fmt(hi)} ${met.unit}`));
  }

  const decor = [
    s('circle', { cx: X(xs[0]), cy: Y(ys[0]), r: 5, class: 'start' }),
    s('text', { x: X(xs[0]) + 8, y: Y(ys[0]) - 6, class: 'tick' }, 'Start'),
  ];
  for (let km = 5; km * 1000 < route.distance; km += Math.max(5, Math.round(route.distance / 50000) * 5)) {
    const i = Math.round((km * 1000) / route.ds);
    decor.push(s('circle', { cx: X(xs[i]), cy: Y(ys[i]), r: 3, class: 'start' }), s('text', { x: X(xs[i]) + 6, y: Y(ys[i]) + 4, class: 'tick' }, `${km} km`));
  }
  if (result) {
    const sm = result.samples;
    for (let k = 1; k <= 5; k++) {
      const i = Math.round(((k - 0.5) / 5) * (pts.length - 1)), j = indexAt(sm.s, dist(i));
      if (sm.wind[j] < 0.1) continue;
      decor.push(s('g', { transform: `translate(${X(xs[i]) + 18},${Y(ys[i]) + 18}) rotate(${sm.windFrom[j] + 180})` },
        s('path', { d: 'M0,11 L0,-11 M-5,-4 L0,-11 L5,-4', class: 'windarrow' })));
    }
    decor.push(s('text', { x: 10, y: H - 10, class: 'tick' }, 'Arrows: direction the wind blows towards. North is up.'));
  }
  over.replaceChildren(...decor);

  function showTiles(on) {
    tiles.replaceChildren();
    if (!on) return;
    const z = Math.max(1, Math.min(17, Math.floor(Math.log2(scale / 256))));
    const n = 2 ** z;
    const x0 = (minX + maxX) / 2 - W / 2 / scale, y0 = (minY + maxY) / 2 - H / 2 / scale;
    for (let tx = Math.floor(x0 * n); tx <= Math.floor((x0 + W / scale) * n); tx++) {
      for (let ty = Math.floor(y0 * n); ty <= Math.floor((y0 + H / scale) * n); ty++) {
        tiles.append(s('image', { href: `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`, x: X(tx / n), y: Y(ty / n), width: scale / n + 0.5, height: scale / n + 0.5, opacity: 0.6 }));
      }
    }
    tiles.append(s('text', { x: W - 8, y: 14, class: 'tick', 'text-anchor': 'end' }, '© OpenStreetMap contributors'));
  }

  svg.addEventListener('click', (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * H;
    let best = 0, bd = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = (X(xs[i]) - px) ** 2 + (Y(ys[i]) - py) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    group.setCursor(dist(best));
  });

  group.on(() => {
    if (group.cursor == null) return;
    const i = Math.max(0, Math.min(pts.length - 1, Math.round(group.cursor / route.ds)));
    marker.setAttribute('cx', X(xs[i])); marker.setAttribute('cy', Y(ys[i])); marker.setAttribute('visibility', 'visible');
    const bits = [`${fmt(group.cursor / 1000, 2)} km`, `${fmt(route.ele[i], 0)} m`, `gradient ${fmt(route.grade[i] * 100)} %`, `heading ${fmt(route.heading[i], 0)}°`];
    if (result) {
      const sm = result.samples, j = indexAt(sm.s, group.cursor);
      bits.push(`${fmt(sm.v[j] * 3.6)} km/h`, `${fmt(sm.power[j], 0)} W`, `wind ${fmt(sm.wind[j])} m/s from ${fmt((sm.windFrom[j] + 360) % 360, 0)}°`, `${fmt(sm.temp[j])} °C`);
    }
    info.textContent = bits.join('  ·  ');
  });

  paint(result ? 'speed' : 'grade');
  return h('div', {},
    h('div', { class: 'row' },
      h('label', { class: 'inline' }, 'Colour by ', h('select', { onchange: (e) => paint(e.target.value) },
        Object.entries(metrics).map(([k, m]) => h('option', { value: k, selected: k === (result ? 'speed' : 'grade') }, m.label)))),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', onchange: (e) => showTiles(e.target.checked) }), ' Street map (loads from openstreetmap.org)')),
    legend, svg, info);
}
