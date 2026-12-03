import { h, card, tile, table, fmt, hms, download, badge } from '../dom.js';
import { state, save } from '../store.js';
import { currentRoute, runSim, paramsOf, snapshot, scenarioState, weatherIsLive } from '../model.js';
import { chartGroup, lineChart, barList, indexAt } from '../charts.js';
import { routeMap } from '../map.js';
import { crankTorque } from '../../engine/simulate.js';
import { monteCarlo, sensitivity, percentile, DEFAULT_SIGMA } from '../../engine/uncertainty.js';
import { loadDemo } from './basic.js';
import { rerender } from '../app.js';

const needRoute = () => card('No route loaded', h('p', {}, 'Upload a route or use the demo to run a simulation.'),
  h('div', { class: 'row' }, h('a', { class: 'button', href: '#route' }, 'Upload route'), h('button', { class: 'secondary', onclick: loadDemo }, 'Load demo route')));

let compareId = '';

export function toCSV(sm) {
  const keys = Object.keys(sm);
  const units = { t: 's', s: 'm', v: 'm/s', a: 'm/s2', power: 'W', aero: 'N', roll: 'N', grav: 'N', bearing: 'N', inertia: 'N', drivetrain: 'N', grade: 'ratio', ele: 'm', heading: 'deg', rho: 'kg/m3', wind: 'm/s', windFrom: 'deg', headwind: 'm/s', crosswind: 'm/s', yaw: 'deg', temp: 'C', energy: 'J', brake: 'W' };
  return [keys.map((k) => `${k}_${units[k]}`).join(','), ...sm.t.map((_, i) => keys.map((k) => +sm[k][i].toFixed(5)).join(','))].join('\n');
}

export function performancePage() {
  const route = currentRoute();
  if (!route) return needRoute();
  const r = runSim(), sm = r.samples, g = chartGroup(route.distance);
  const other = state.scenarios.find((x) => x.id === compareId);
  const o = other && runSim(scenarioState(other));
  const pair = (label, fn) => [{ name: o ? 'Current' : label, color: 'var(--series-1)', xs: sm.s, ys: fn(sm) },
    ...(o ? [{ name: other.name, color: 'var(--series-2)', xs: o.samples.s, ys: fn(o.samples), dash: '5 3' }] : [])];
  const chart = (title, unit, fn, extra = {}) => lineChart({ title, unit, group: g, series: pair(title, fn), ...extra });
  const forceSeries = [['Aerodynamic', 'aero'], ['Rolling', 'roll'], ['Gravity', 'grav'], ['Acceleration (m·a)', 'inertia'], ['Drivetrain loss', 'drivetrain']]
    .map(([name, k], i) => ({ name, color: `var(--series-${i + 1})`, xs: sm.s, ys: sm[k] }));

  const stats = h('div');
  const inspector = h('div');
  function selectionStats() {
    const [a, b] = g.domain;
    const i = indexAt(sm.s, a), j = Math.max(i + 1, indexAt(sm.s, b));
    const dt = sm.t[j] - sm.t[i], d = sm.s[j] - sm.s[i];
    stats.replaceChildren(h('div', { class: 'tiles' },
      tile('Selected', `${fmt(sm.s[i] / 1000, 2)}–${fmt(sm.s[j] / 1000, 2)}`, 'km'), tile('Time', hms(dt)), tile('Average speed', fmt((d / dt) * 3.6), 'km/h', 'Simulated'),
      tile('Average rider power', fmt((sm.energy[j] - sm.energy[i]) / dt, 0), 'W', 'Simulated'), tile('Elevation change', fmt(sm.ele[j] - sm.ele[i], 0), 'm')));
  }
  function inspect() {
    if (g.cursor == null) { inspector.replaceChildren(h('p', { class: 'muted' }, 'Hover a chart or click the map to inspect a point.')); return; }
    const i = indexAt(sm.s, g.cursor);
    inspector.replaceChildren(table(['At this point', ''], [
      ['Distance / time', `${fmt(sm.s[i] / 1000, 2)} km / ${hms(sm.t[i])}`], ['Speed / acceleration', `${fmt(sm.v[i] * 3.6)} km/h / ${fmt(sm.a[i], 3)} m/s²`],
      ['Rider power / crank torque', `${fmt(sm.power[i], 0)} W / ${fmt(crankTorque(sm.power[i], state.rider.cadence))} N·m at ${state.rider.cadence} rpm`],
      ['Forces: aero, rolling, gravity', `${fmt(sm.aero[i])}, ${fmt(sm.roll[i])}, ${fmt(sm.grav[i])} N`], ['Gradient', `${fmt(sm.grade[i] * 100)} %`],
      ['Headwind / crosswind / yaw', `${fmt(sm.headwind[i])} m/s / ${fmt(sm.crosswind[i])} m/s / ${fmt(sm.yaw[i])}°`], ['Air density', `${fmt(sm.rho[i], 3)} kg/m³`]]));
  }
  g.on((what) => (what === 'domain' ? selectionStats() : inspect()));
  selectionStats(); inspect();

  const e = r.summary.energy;
  const splitKm = route.distance > 80000 ? 10 : route.distance > 30000 ? 5 : 2;
  const splits = [];
  for (let a = 0; a < r.summary.distance - 1; a += splitKm * 1000) {
    const i = indexAt(sm.s, a), j = indexAt(sm.s, Math.min(a + splitKm * 1000, route.distance));
    if (j <= i) continue;
    const dt = sm.t[j] - sm.t[i];
    splits.push([`${fmt(sm.s[i] / 1000)}–${fmt(sm.s[j] / 1000)}`, hms(dt), fmt(((sm.s[j] - sm.s[i]) / dt) * 3.6), fmt((sm.energy[j] - sm.energy[i]) / dt, 0), fmt(((sm.ele[j] - sm.ele[i]) / (sm.s[j] - sm.s[i])) * 100)]);
  }

  return [
    card(null,
      h('div', { class: 'tiles' }, tile('Finish time', hms(r.summary.time), '', 'Simulated'), tile('Average speed', fmt(r.summary.avgSpeed * 3.6), 'km/h', 'Simulated'),
        tile('Average power', fmt(r.summary.avgPower, 0), 'W', 'Simulated'), tile('Rider work', fmt(e.pedal / 1000, 0), 'kJ', 'Simulated'),
        o && tile(`Versus ${other.name}`, `${r.summary.time <= o.summary.time ? '−' : '+'}${hms(Math.abs(r.summary.time - o.summary.time))}`, r.summary.time <= o.summary.time ? 'faster now' : 'slower now', 'Simulated')),
      h('p', { class: 'muted' }, `Weather: ${weatherIsLive() ? 'Open-Meteo' : 'scenario values'} · energy-balance residual ${(r.summary.balanceError * 100).toFixed(3)} % over ${r.summary.steps} steps. This checks the arithmetic, not agreement with the real world.`),
      r.summary.stalled && h('p', { class: 'error' }, `The rider stalls at ${fmt(r.summary.distance / 1000, 2)} km; later results are not available.`),
      h('div', { class: 'row no-print' },
        h('label', { class: 'inline' }, 'Compare with ', h('select', { id: 'compare', value: compareId, onchange: (ev) => { compareId = ev.target.value; rerender(); } },
          h('option', { value: '' }, state.scenarios.length ? 'nothing' : 'save a scenario in the Laboratory first'), state.scenarios.map((x) => h('option', { value: x.id }, x.name)))),
        h('button', { class: 'secondary', onclick: () => g.setDomain(g.domain[0] - (g.domain[1] - g.domain[0]) / 2, g.domain[1] - (g.domain[1] - g.domain[0]) / 2) }, '◀ Pan'),
        h('button', { class: 'secondary', onclick: () => { const [a, b] = g.domain, q = (b - a) / 4; g.setDomain(a + q, b - q); } }, 'Zoom in'),
        h('button', { class: 'secondary', onclick: () => g.reset() }, 'Whole route'),
        h('button', { class: 'secondary', onclick: () => g.setDomain(g.domain[0] + (g.domain[1] - g.domain[0]) / 2, g.domain[1] + (g.domain[1] - g.domain[0]) / 2) }, 'Pan ▶'),
        h('button', { class: 'secondary', onclick: () => download('simulation.csv', toCSV(sm), 'text/csv') }, 'CSV'),
        h('button', { class: 'secondary', onclick: () => download('simulation.json', JSON.stringify({ route: route.name, params: r.params, summary: r.summary, samples: sm }), 'application/json') }, 'JSON'),
        h('button', { class: 'secondary', onclick: () => window.print() }, 'Print / PDF')),
      h('p', { class: 'muted no-print' }, 'Drag across a chart to select a segment; shift-drag pans; double-click resets.')),
    card('Selection', stats),
    h('div', { class: 'split wide' }, card('Map', routeMap(route, g, r)), card('Inspector', inspector)),
    card('Along the route',
      chart('Speed', 'km/h', (x) => x.v.map((v) => v * 3.6)),
      lineChart({ title: 'Speed against time', unit: 'km/h', group: g, time: { s: sm.s, t: sm.t }, series: [{ name: 'Speed', color: 'var(--series-1)', xs: sm.t, ys: sm.v.map((v) => v * 3.6) }] }),
      chart('Rider power', 'W', (x) => x.power, { digits: 0 }),
      chart('Aerodynamic drag', 'N', (x) => x.aero),
      chart('Elevation', 'm', (x) => x.ele, { height: 160 }),
      chart('Cumulative rider energy', 'kJ', (x) => x.energy.map((v) => v / 1000), { height: 170 })),
    card('Force breakdown',
      lineChart({ title: 'Forces', unit: 'N', group: g, height: 280, series: forceSeries }),
      h('p', { class: 'muted' }, 'Positive opposes motion. Drivetrain loss is expressed as an equivalent force at the wheel.')),
    card('Where the rider’s energy went',
      barList([{ label: 'Aerodynamic', value: e.aero / 1000, color: 'var(--series-1)' }, { label: 'Rolling', value: e.roll / 1000, color: 'var(--series-2)' }, { label: 'Net gravity', value: e.gravity / 1000, color: 'var(--series-3)' },
        { label: 'Drivetrain', value: e.drivetrain / 1000, color: 'var(--series-5)' }, { label: 'Braking', value: e.brake / 1000, color: 'var(--series-7)' }, { label: 'Bearings', value: e.bearing / 1000, color: 'var(--series-7)' }], 'kJ', 0)),
    card('Splits', table(['km', 'Time', 'km/h', 'Avg W', 'Avg gradient %'], splits)),
  ];
}

const QUICK = {
  cda: { label: 'CdA', unit: 'm²', step: 0.005, digits: 3, get: () => paramsOf().cda, apply: (c, v) => { c.position.source = 'manual'; c.position.manualCda = v; }, delta: -0.03 },
  power: { label: 'Power', unit: 'W', step: 5, digits: 0, get: () => +state.ride.power, apply: (c, v) => { c.ride.planType = 'constant'; c.ride.mode = 'power'; c.ride.power = v; }, delta: 20 },
  mass: { label: 'Rider mass', unit: 'kg', step: 0.5, digits: 1, get: () => +state.rider.mass, apply: (c, v) => { c.rider.mass = v; }, delta: -3 },
  crr: { label: 'Crr', unit: '', step: 0.0002, digits: 4, get: () => paramsOf().crr, apply: (c, v) => { c.tyres.crrOverride = v; }, delta: -0.001 },
  pressure: { label: 'Tyre pressure', unit: 'bar', step: 0.2, digits: 1, get: () => +state.tyres.pressureBar, apply: (c, v) => { c.tyres.pressureBar = v; c.tyres.crrOverride = ''; }, delta: 1 },
  wind: { label: 'Wind speed (10 m)', unit: 'm/s', step: 0.5, digits: 1, get: () => +state.weather.windSpeed, apply: (c, v) => { c.weather.mode = 'manual'; c.weather.windSpeed = v; }, delta: 3 },
  windFrom: { label: 'Wind from', unit: '°', step: 15, digits: 0, get: () => +state.weather.windFrom, apply: (c, v) => { c.weather.mode = 'manual'; c.weather.windFrom = v; }, delta: 90 },
};
const what = { key: 'cda', value: null, speed: 40 };
let uncertainty = null;

function whatIf() {
  const q = QUICK[what.key];
  const base = q.get();
  const value = what.value ?? +(base + q.delta).toFixed(q.digits);
  const alt = { ...snapshot(), positions: state.positions };
  q.apply(alt, value);
  const a = runSim(), b = runSim(alt);
  const dt = b.summary.time - a.summary.time;
  const pa = a.params, pb = b.params;
  const env = a.env(0, 0, a.route.ele[0]);
  const v = what.speed / 3.6;
  const aeroW = (p) => (0.5 * env.rho * p.cda * v ** 3) / p.eta;
  const sentence = what.key === 'cda'
    ? `Changing CdA from ${fmt(base, 3)} to ${fmt(value, 3)} m² at ${what.speed} km/h in still air (ρ = ${fmt(env.rho, 3)} kg/m³) changes the rider power spent on drag from ${fmt(aeroW(pa), 0)} to ${fmt(aeroW(pb), 0)} W (${fmt(aeroW(pb) - aeroW(pa))} W). `
    : '';
  return card('What if…',
    h('div', { class: 'fields' },
      h('label', { class: 'field' }, h('span', {}, 'Change'), h('select', { id: 'wk', value: what.key, onchange: (e) => { what.key = e.target.value; what.value = null; rerender(); } }, Object.entries(QUICK).map(([k, x]) => h('option', { value: k }, x.label)))),
      h('label', { class: 'field' }, h('span', {}, `New value ${q.unit && `(${q.unit})`} · now ${fmt(base, q.digits)}`), h('input', { type: 'number', id: 'wv', step: q.step, value, onchange: (e) => { const n = Number(e.target.value); if (Number.isFinite(n) && e.target.value !== '' && (n > 0 || ['wind', 'windFrom'].includes(what.key))) what.value = n; rerender(); } })),
      what.key === 'cda' && h('label', { class: 'field' }, h('span', {}, 'Reference speed (km/h)'), h('input', { type: 'number', id: 'ws', value: what.speed, onchange: (e) => { what.speed = Math.min(100, Math.max(5, Number(e.target.value) || 40)); rerender(); } }))),
    h('p', { class: 'result' }, sentence, `On this route the predicted time goes from ${hms(a.summary.time)} to ${hms(b.summary.time)}: ${Math.abs(dt) < 0.5 ? 'no meaningful change' : `${hms(Math.abs(dt))} ${dt < 0 ? 'faster' : 'slower'}`}. `, badge('Simulated')),
    what.key.startsWith('wind') && weatherIsLive() && h('p', { class: 'muted' }, 'Wind what-ifs replace fetched weather with your uniform scenario, so part of the difference is the change of source.'));
}

function uncertaintyCard() {
  const r = runSim(), out = h('div'), status = h('span', { class: 'muted' });
  const show = () => {
    if (!uncertainty) return;
    const { mc, tornado, key } = uncertainty;
    const bins = 24, lo = mc.times[0], hi = mc.times.at(-1), counts = Array(bins).fill(0);
    for (const t of mc.times) counts[Math.min(bins - 1, Math.floor(((t - lo) / (hi - lo || 1)) * bins))]++;
    const peak = Math.max(...counts);
    out.replaceChildren(
      key !== r ? h('p', { class: 'error' }, 'Inputs have changed since this run.') : '',
      h('div', { class: 'tiles' }, tile('Fast case (5th percentile)', hms(mc.p5), '', 'Simulated'), tile('Median', hms(mc.p50), '', 'Simulated'), tile('Slow case (95th percentile)', hms(mc.p95), '', 'Simulated'), tile('Middle half', `${hms(percentile(mc.times, 0.25))}–${hms(percentile(mc.times, 0.75))}`)),
      h('div', { class: 'hist', role: 'img', 'aria-label': 'Distribution of finish times' }, counts.map((c, i) => h('i', { style: `height:${(c / peak) * 100}%`, title: `${hms(lo + (i * (hi - lo)) / bins)}: ${c} runs` }))),
      h('div', { class: 'row spread muted' }, h('span', {}, hms(lo)), h('span', {}, hms(hi))),
      mc.stalled ? h('p', { class: 'error' }, `${mc.stalled} runs stalled and are excluded from these percentiles.`) : '',
      h('h3', {}, 'What drives the uncertainty (finish-time swing for ±1σ)'),
      barList(tornado.map((x) => ({ label: x.label, value: x.swing })), 's', 0),
      h('p', {}, `${tornado[0].label} dominates for this route and these assumed uncertainties.`));
  };
  show();
  if (r.summary.stalled) return card('Uncertainty and sensitivity', h('p', { class: 'error' }, 'The current ride stalls before the finish, so there is no finish time to analyse.'));
  return card('Uncertainty and sensitivity',
    table(['Input', 'Assumed 1σ'], Object.values(DEFAULT_SIGMA).map((x) => [x.label, x.rel ? `${fmt(x.sigma * 100)} %` : `${x.sigma}${x.unit}`])),
    h('p', { class: 'muted' }, `Inputs are treated as independent and constant over the ride. CdA uses ${fmt((r.params.cdaSigma / r.params.cda) * 100, 0)} % from its source. Uncertainty in the model itself is not included, so real spread is wider.`),
    h('button', { onclick: async (e) => {
      e.target.disabled = true;
      const sig = { ...DEFAULT_SIGMA, cda: { ...DEFAULT_SIGMA.cda, sigma: r.params.cdaSigma / r.params.cda } };
      const mc = await monteCarlo(r, { runs: 200, sig, onProgress: (p) => { status.textContent = ` ${Math.round(p * 100)} %`; } });
      uncertainty = { mc, tornado: sensitivity(r, sig), key: r };
      status.textContent = ''; e.target.disabled = false; show();
    } }, 'Run 200 Monte Carlo simulations'), status, out);
}

export function labPage() {
  if (!currentRoute()) return needRoute();
  const current = runSim();
  const name = h('input', { type: 'text', placeholder: 'Scenario name', 'aria-label': 'Scenario name' });
  const rows = [{ id: '', name: 'Current settings', r: current }, ...state.scenarios.map((sc) => ({ ...sc, r: runSim(scenarioState(sc)) }))];
  return [
    card('Scenarios',
      h('p', { class: 'muted' }, 'Save the current settings, change anything elsewhere in the app, and compare. All scenarios are re-simulated on the current route.'),
      h('div', { class: 'row' }, name, h('button', { onclick: () => { state.scenarios.push({ id: `s${Date.now()}`, name: name.value.trim() || `Scenario ${state.scenarios.length + 1}`, config: snapshot() }); save(); rerender(); } }, 'Save current as scenario')),
      table(['Scenario', 'CdA m²', 'Crr', 'Time', 'Δ vs current', 'km/h', 'Avg W', 'kJ', ''], rows.map((x) => {
        const d = x.r.summary.time - current.summary.time;
        return [x.name, fmt(x.r.params.cda, 3), fmt(x.r.params.crr, 4), x.r.summary.stalled ? 'stalled' : hms(x.r.summary.time), x.id ? `${d < 0 ? '−' : '+'}${hms(Math.abs(d))}` : '–',
          fmt(x.r.summary.avgSpeed * 3.6), fmt(x.r.summary.avgPower, 0), fmt(x.r.summary.energy.pedal / 1000, 0),
          x.id ? h('span', {},
            h('button', { class: 'link', onclick: () => { Object.assign(state, structuredClone(x.config)); save(); rerender(); } }, 'Load'), ' ',
            h('button', { class: 'link', onclick: () => { state.scenarios = state.scenarios.filter((y) => y.id !== x.id); save(); rerender(); } }, 'Delete')) : ''];
      })),
      h('h3', {}, 'CdA by configuration'),
      barList(rows.map((x) => ({ label: x.name, value: x.r.params.cda })), 'm²', 3),
      h('button', { class: 'secondary', onclick: () => download('scenarios.csv', ['name,cda_m2,crr,time_s,avg_speed_mps,avg_power_w,work_j', ...rows.map((x) => [`"${x.name.replace(/"/g, '""')}"`, x.r.params.cda, x.r.params.crr, x.r.summary.time, x.r.summary.avgSpeed, x.r.summary.avgPower, x.r.summary.energy.pedal].join(','))].join('\n'), 'text/csv') }, 'Export comparison CSV')),
    whatIf(),
    uncertaintyCard(),
  ];
}
