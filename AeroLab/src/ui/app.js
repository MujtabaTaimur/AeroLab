import { h } from './dom.js';
import { state, storageError } from './store.js';
import { dashboard, setup, settings } from './pages/basic.js';
import { positionPage } from './pages/position.js';
import { routePage, weatherPage } from './pages/route.js';
import { performancePage, labPage } from './pages/analysis.js';
import { mathPage } from './pages/math.js';
import { calibrationPage } from './pages/calibrate.js';
import { airflowPage } from './pages/airflow.js';

const GROUPS = [
  ['Setup', [['dashboard', 'Overview', dashboard], ['setup', 'Rider and bike', setup], ['position', 'Position', positionPage]]],
  ['Simulation', [['route', 'Route', routePage], ['weather', 'Weather', weatherPage], ['performance', 'Results', performancePage], ['lab', 'Laboratory', labPage]]],
  ['Testing', [['calibration', 'Calibration', calibrationPage], ['airflow', 'Airflow camera', airflowPage]]],
  ['Reference', [['math', 'Maths', mathPage], ['settings', 'Settings', settings]]],
];
const PAGES = GROUPS.flatMap(([, pages]) => pages);
const current = () => PAGES.find(([id]) => id === location.hash.slice(1)) || PAGES[0];

export function rerender() {
  const [id, title, render] = current();
  const main = document.getElementById('main'), focus = document.activeElement?.id, y = window.scrollY;
  document.documentElement.dataset.theme = state.theme;
  document.getElementById('nav').replaceChildren(...GROUPS.flatMap(([group, pages]) => [
    h('div', { class: 'navgroup' }, group),
    ...pages.map(([k, label]) => h('a', { href: `#${k}`, 'aria-current': k === id ? 'page' : null }, label)),
  ]));
  let content;
  try { content = render(); }
  catch (err) { console.error(err); content = h('div', { class: 'card error' }, `This page could not be calculated: ${err.message}. Check your inputs, or reset data under Settings.`); }
  main.replaceChildren(h('h1', {}, title), storageError ? h('div', { class: 'card error' }, storageError) : '', ...[content].flat().filter(Boolean));
  if (focus) document.getElementById(focus)?.focus();
  window.scrollTo(0, y);
}
window.addEventListener('hashchange', () => { rerender(); window.scrollTo(0, 0); });
rerender();
