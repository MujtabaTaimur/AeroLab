import { h, card, tile, badge, table, fmt, hms, download } from '../dom.js';
import { state, save, replaceState, wipe, storedBytes } from '../store.js';
import { numberField, selectField, checkField, grid } from '../forms.js';
import { runSim, paramsOf, aeroOf, currentRoute, weatherIsLive, totalMass } from '../model.js';
import { speedForPower, powerForSpeed, crankTorque } from '../../engine/simulate.js';
import { TYRES, SURFACES, CHAINS } from '../../engine/resistance.js';
import { FRAMES } from '../../engine/aero.js';
import { demoPoints } from '../../engine/route.js';
import { lineChart, chartGroup } from '../charts.js';
import { rerender } from '../app.js';

export function loadDemo() {
  state.routeRaw = { id: 'demo', name: 'Demo loop (invented, not a real road)', points: demoPoints() };
  save(); rerender();
}

export function dashboard() {
  const p = paramsOf(), aero = aeroOf();
  const flat = { grade: 0, rho: 1.225, windSpeed: 0, windFrom: 0, heading: 0 };
  const route = currentRoute(), r = route && runSim();
  const out = [
    h('p', { class: 'lead' }, 'Each figure is marked measured, estimated, assumed or simulated. ', h('a', { href: '#math' }, 'How the numbers are calculated')),
    h('div', { class: 'tiles' },
      tile('CdA', fmt(p.cda, 3), `m² ± ${fmt(p.cdaSigma, 3)}`, aero.kind),
      tile('Rolling resistance Crr', fmt(p.crr, 4), '', state.tyres.crrOverride ? state.tyres.crrSource : 'Estimated'),
      tile('Total mass', fmt(p.mass, 1), 'kg', 'Assumed'),
      tile(`Flat, still air at ${state.ride.power} W`, fmt(speedForPower(+state.ride.power, p, flat) * 3.6), 'km/h', 'Simulated'),
      tile('Power for 35 km/h, flat', fmt(powerForSpeed(35 / 3.6, p, flat), 0), 'W', 'Simulated')),
  ];
  if (!r) {
    out.push(card('Start here',
      h('ol', {}, h('li', {}, h('a', { href: '#setup' }, 'Enter your rider and bike')), h('li', {}, h('a', { href: '#position' }, 'Set your riding position')),
        h('li', {}, h('a', { href: '#route' }, 'Upload a route'), ' or try the demo')),
      h('button', { onclick: loadDemo }, 'Load demo route')));
    return out;
  }
  const g = chartGroup(route.distance), sm = r.samples;
  out.push(card(`Current simulation: ${route.name}`,
    h('div', { class: 'tiles' },
      tile('Finish time', hms(r.summary.time), '', 'Simulated'), tile('Distance', fmt(route.distance / 1000, 2), 'km', state.routeRaw.id === 'demo' ? 'Assumed' : 'Measured'),
      tile('Average speed', fmt(r.summary.avgSpeed * 3.6), 'km/h', 'Simulated'), tile('Average power', fmt(r.summary.avgPower, 0), 'W', 'Simulated'),
      tile('Rider work', fmt(r.summary.energy.pedal / 1000, 0), 'kJ', 'Simulated'), tile('Weather', weatherIsLive() ? 'Open-Meteo' : state.weather.mode === 'standard' ? 'Standard air' : 'Your scenario', '', weatherIsLive() ? 'Estimated' : 'Assumed')),
    r.summary.stalled && h('p', { class: 'error' }, 'The rider stalls before the finish. Increase power or maximum pedal force.'),
    lineChart({ title: 'Speed', unit: 'km/h', group: g, series: [{ name: 'Speed', color: 'var(--series-1)', xs: sm.s, ys: sm.v.map((v) => v * 3.6) }] }),
    lineChart({ title: 'Elevation', unit: 'm', group: g, height: 150, series: [{ name: 'Elevation', color: 'var(--series-3)', xs: sm.s, ys: sm.ele }] }),
    h('p', {}, h('a', { href: '#performance' }, 'Open full analysis →'))));
  return out;
}

export function setup() {
  const p = paramsOf();
  return [
    card('Rider', grid(
      numberField('Rider mass', 'rider.mass', { min: 30, max: 200, unit: 'kg' }),
      numberField('Height', 'rider.height', { min: 1.2, max: 2.3, step: 0.01, unit: 'm' }),
      numberField('Shoulder width', 'rider.shoulderWidth', { min: 0.3, max: 0.6, step: 0.01, unit: 'm' }),
      numberField('Threshold power (reference only)', 'rider.ftp', { min: 50, max: 600, unit: 'W' }),
      numberField('Cadence', 'rider.cadence', { min: 30, max: 140, unit: 'rpm' }))),
    card('Bicycle', grid(
      numberField('Bicycle mass', 'bike.bikeMass', { min: 5, max: 40, unit: 'kg' }),
      numberField('Clothing, bottles, luggage', 'bike.gearMass', { min: 0, max: 40, unit: 'kg' }),
      numberField('Front wheel + tyre', 'bike.frontWheel', { min: 0.4, max: 4, unit: 'kg', hint: 'Part of the bicycle mass; used for rotational inertia' }),
      numberField('Rear wheel + tyre', 'bike.rearWheel', { min: 0.4, max: 5, unit: 'kg' }),
      selectField('Frame', 'bike.frame', FRAMES)),
    h('p', { class: 'muted' }, `Total ${fmt(totalMass(state))} kg; effective mass for acceleration ${fmt(p.massEff)} kg. Helmet, clothing and wheels are on the Position page.`)),
    card('Tyres and surface', grid(
      selectField('Tyre', 'tyres.tyre', TYRES), selectField('Road surface', 'tyres.surface', SURFACES, 'One surface for the whole route'),
      numberField('Pressure', 'tyres.pressureBar', { min: 1.5, max: 9, unit: 'bar' }), numberField('Width', 'tyres.widthMm', { min: 20, max: 65, unit: 'mm' }),
      numberField('Your own Crr (optional)', 'tyres.crrOverride', { min: 0.001, max: 0.03, optional: true, hint: 'Overrides the estimate' }),
      selectField('Source of your Crr', 'tyres.crrSource', { Measured: 'Measured by me', Assumed: 'Manufacturer or published figure', Estimated: 'Fitted from ride data' })),
    checkField('Wet road', 'tyres.wet'),
    h('p', {}, `Crr used at 20 °C: ${fmt(p.crr, 5)} `, badge(state.tyres.crrOverride ? state.tyres.crrSource : 'Estimated'))),
    card('Drivetrain', grid(selectField('Chain', 'drive.chain', CHAINS)), checkField('Cross-chained', 'drive.crossChain'), ' ', checkField('Single chainring (1×)', 'drive.oneBy'),
      h('p', {}, `Efficiency ${fmt(p.eta * 100)} % `, badge('Assumed'), `. Crank torque at ${state.ride.power} W and ${state.rider.cadence} rpm: ${fmt(crankTorque(+state.ride.power, +state.rider.cadence))} N·m.`)),
  ];
}

export function settings() {
  return [
    card('Appearance', grid(selectField('Theme', 'theme', { light: 'Light', dark: 'Dark' }))),
    card('Where your data lives',
      h('p', {}, `Everything, including photographs (downscaled), is in this browser's local storage for this address: about ${fmt(storedBytes() / 1024, 0)} KB now. There is no server or account. Clearing site data removes it.`),
      table(['Leaves your computer only if you…', 'What is sent', 'To'], [
        ['press “Fetch weather”', 'Up to 6 route points (about 100 m precision), elevation, date', 'open-meteo.com'],
        ['press “Fetch weather for this ride” in Calibration', 'The same, for 6 points of the recorded ride', 'open-meteo.com'],
        ['tick “Street map” on a map', 'Which map tiles cover the route', 'openstreetmap.org']]),
      h('div', { class: 'row' },
        h('button', { onclick: () => download('aerolab-backup.json', JSON.stringify(state), 'application/json') }, 'Export all (JSON)'),
        h('label', { class: 'button' }, 'Import JSON', h('input', { type: 'file', accept: '.json', hidden: true, onchange: async (e) => {
          try {
            const data = JSON.parse(await e.target.files[0].text());
            if (!data || !data.rider || !data.position) throw new Error('Not an AeroLab backup.');
            data.positions = (data.positions || []).filter((p) => !p.photo || String(p.photo).startsWith('data:image/'));
            replaceState(data); rerender();
          } catch (err) { alert(`Import failed: ${err.message}`); }
        } })),
        h('button', { class: 'danger', onclick: () => { if (confirm('Delete all riders, photos, routes and scenarios stored by AeroLab in this browser? This cannot be undone.')) { wipe(); rerender(); } } }, 'Delete all data'))),
    card('Delete individual items',
      state.routeRaw ? h('p', {}, `Route: ${state.routeRaw.name} `, h('button', { class: 'link', onclick: () => { state.routeRaw = null; state.apiWeather = null; save(); rerender(); } }, 'Delete')) : h('p', { class: 'muted' }, 'No route stored.'),
      h('p', { class: 'muted' }, 'Position photos are deleted on the Position page; scenarios in the Laboratory.')),
  ];
}
