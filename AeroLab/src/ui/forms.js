import { h } from './dom.js';
import { state, save } from './store.js';
import { rerender } from './app.js';

const get = (path) => path.split('.').reduce((o, k) => o[k], state);
export function set(path, value) {
  const keys = path.split('.'), last = keys.pop();
  keys.reduce((o, k) => o[k], state)[last] = value;
  save(); rerender();
}
const wrap = (label, control, hint) => h('label', { class: 'field' }, h('span', {}, label), control, hint && h('small', {}, hint));

export function numberField(label, path, { min, max, step = 'any', unit, hint, optional } = {}) {
  const input = h('input', {
    type: 'number', id: path, min, max, step, value: get(path), inputmode: 'decimal',
    onchange: (e) => {
      if (optional && e.target.value === '') return set(path, '');
      let v = Number(e.target.value);
      if (e.target.value === '' || !Number.isFinite(v)) return rerender();
      if (min !== undefined) v = Math.max(min, v);
      if (max !== undefined) v = Math.min(max, v);
      set(path, v);
    },
  });
  return wrap(unit ? `${label} (${unit})` : label, input, hint);
}
export function selectField(label, path, options, hint, after) {
  const entries = Object.entries(options).map(([k, v]) => [k, v.label ?? v]);
  return wrap(label, h('select', { id: path, value: get(path), onchange: (e) => { after?.(e.target.value); set(path, e.target.value); } },
    entries.map(([k, l]) => h('option', { value: k }, l))), hint);
}
export const checkField = (label, path) => h('label', { class: 'inline' },
  h('input', { type: 'checkbox', id: path, checked: get(path), onchange: (e) => set(path, e.target.checked) }), ` ${label}`);
export function slider(label, value, { min, max, step, unit = '', oninput, digits = 0 }) {
  const out = h('b', {}, `${(+value).toFixed(digits)} ${unit}`);
  return h('label', { class: 'field' }, h('span', {}, label, ' ', out),
    h('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: (e) => { out.textContent = `${(+e.target.value).toFixed(digits)} ${unit}`; oninput(+e.target.value); } }));
}
export const grid = (...kids) => h('div', { class: 'fields' }, ...kids);
