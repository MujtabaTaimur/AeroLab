const SVG = 'http://www.w3.org/2000/svg';
function build(el, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.dataset.v = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((c) => c !== null && c !== undefined && c !== false).map((c) => (c.nodeType ? c : String(c))));
  if (attrs && attrs.value !== undefined) el.value = attrs.value;
  return el;
}
export const h = (tag, attrs, ...kids) => build(document.createElement(tag), attrs, kids);
export const s = (tag, attrs, ...kids) => build(document.createElementNS(SVG, tag), attrs, kids);

export const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d).replace(/^-(?=0(\.0*)?$)/, '') : '–');
export function hms(sec) {
  if (!Number.isFinite(sec)) return '–';
  const t = Math.round(sec), hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}
export const card = (title, ...kids) => h('section', { class: 'card' }, title && h('h2', {}, title), ...kids);
export const badge = (kind) => h('span', { class: `badge ${kind.toLowerCase()}` }, kind);
export const tile = (label, value, unit, kind) => h('div', { class: 'tile' },
  h('div', { class: 'tile-label' }, label), h('div', { class: 'tile-value' }, value, h('small', {}, unit ? ` ${unit}` : '')), kind && badge(kind));
export const table = (head, rows) => h('div', { class: 'scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, c)))),
  h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))));

export function download(name, data, type = 'text/plain') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
