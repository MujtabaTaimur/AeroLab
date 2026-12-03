import { h, card, tile, table, badge, fmt, hms, download } from '../dom.js';
import { state, save } from '../store.js';
import { paramsOf, aeroOf } from '../model.js';
import { parseRide, prepareRide, fitRide, validateFit, syntheticRide } from '../../engine/calibrate.js';
import { constantEnvironment, apiEnvironment, weatherUrl, parseWeather } from '../../engine/weather.js';
import { estimateAero, skeletonFromAngles } from '../../engine/aero.js';
import { equipmentOf } from '../model.js';
import { lineChart, chartGroup, barList } from '../charts.js';
import { rerender } from '../app.js';

let ride = null, rideName = '', synthetic = false, result = null, message = '', apiWx = null, opts = null;

const defaultsFromSetup = () => {
  const p = paramsOf(), w = state.weather;
  return {
    mass: p.mass, crr: +p.crr.toFixed(5), crrMode: 'fixed', crrSd: 0.001, powerAt: 'crank', window: 30, source: 'manual',
    tempC: w.tempC, pressureHpa: w.pressureHpa, humidity: w.humidity, windSpeed: w.windSpeed, windFrom: w.windFrom, windFactor: w.windFactor,
  };
};
const change = (key, value) => { opts[key] = value; result = null; message = ''; rerender(); };
const input = (label, key, min, max, hint) => h('label', { class: 'field' }, h('span', {}, label),
  h('input', { type: 'number', id: `cal-${key}`, step: 'any', min, max, value: opts[key], onchange: (e) => { const v = Number(e.target.value); if (e.target.value === '' || !Number.isFinite(v)) return rerender(); change(key, Math.min(max, Math.max(min, v))); } }), hint && h('small', {}, hint));
const select = (label, key, options, hint) => h('label', { class: 'field' }, h('span', {}, label),
  h('select', { id: `cal-${key}`, value: opts[key], onchange: (e) => change(key, e.target.value) }, Object.entries(options).map(([k, v]) => h('option', { value: k }, v))), hint && h('small', {}, hint));

function load(raw, name, isSynthetic) {
  ride = prepareRide(raw); rideName = name; synthetic = isSynthetic; result = null; apiWx = null; message = '';
  opts = defaultsFromSetup();
  if (isSynthetic) Object.assign(opts, { windSpeed: 0, source: 'synthetic' });
}

function environment() {
  if (opts.source === 'synthetic') return () => ({ rho: 1.2, windSpeed: 0, windFrom: 0 });
  if (opts.source === 'api') {
    if (!apiWx) throw new Error('Press “Fetch weather for this ride” first.');
    const at = apiEnvironment(apiWx, ride.startUnix, +opts.windFactor);
    return (x) => at(x.s, x.t - ride.startUnix, x.ele);
  }
  const at = constantEnvironment({ ...opts, mode: 'manual' }, ride.segments[0][0].ele);
  return (x) => at(0, 0, x.ele);
}

async function fetchRideWeather() {
  const current = ride;
  message = 'Fetching…'; rerender();
  try {
    const all = current.segments.flat();
    const points = Array.from({ length: 6 }, (_, i) => all[Math.round((i / 5) * (all.length - 1))]).map((x) => ({ s: x.s, lat: x.lat, lon: x.lon, ele: x.ele }));
    const start = new Date(current.startUnix * 1000), end = new Date(all.at(-1).t * 1000);
    const res = await fetch(weatherUrl(points, start, end, Date.now() - start.getTime() > 5 * 86400e3));
    if (!res.ok) throw new Error(`service returned ${res.status}`);
    const series = parseWeather(await res.json(), points);
    if (ride !== current) return;
    apiWx = series; result = null; message = 'Weather loaded for the ride’s date and place (hourly model values, not measurements at the road).';
  } catch (err) { message = `Weather not loaded: ${err.message}`; }
  rerender();
}

function runFit() {
  try {
    const p = paramsOf();
    const cfg = { mass: +opts.mass, massEff: +opts.mass + (p.massEff - p.mass), eta: opts.powerAt === 'hub' ? 1 : p.eta, yawK: p.yawK };
    const env = environment();
    const prior = { mean: +opts.crr, sd: opts.crrMode === 'fixed' ? 0 : opts.crrMode === 'free' ? Infinity : Math.max(1e-5, +opts.crrSd) };
    const fit = fitRide(ride, cfg, env, { prior, window: +opts.window });
    result = { fit, check: validateFit(ride, cfg, env, fit) };
    message = '';
  } catch (err) { result = null; message = err.message; }
  rerender();
}

function apply(withCrr) {
  const { fit } = result;
  state.position.fit = { cda: fit.cda, sigma: fit.sigma, name: rideName };
  state.position.source = 'fitted';
  if (withCrr) { state.tyres.crrOverride = +fit.crr.toFixed(5); state.tyres.crrSource = 'Estimated'; }
  save();
  message = `Simulations now use the fitted CdA${withCrr ? ' and Crr' : ''}.`;
  rerender();
}

function results() {
  const { fit, check } = result, sm = check.series;
  const g = chartGroup(sm.x.at(-1));
  const pair = (title, unit, a, b, an, bn, digits = 1) => lineChart({ title, unit, group: g, digits, series: [{ name: an, color: 'var(--series-1)', xs: sm.x, ys: a }, { name: bn, color: 'var(--series-2)', xs: sm.x, ys: b, dash: '5 3' }] });
  const geo = estimateAero(skeletonFromAngles(state.rider.height, state.position.pose), state.rider, equipmentOf(state), state.position.pose.armSpacing);
  return [
    card('Result',
      synthetic && h('p', { class: 'error' }, 'SYNTHETIC data with a built-in CdA of 0.300 m². This demonstrates the method; it says nothing about you.'),
      h('div', { class: 'tiles' },
        tile('Fitted CdA', fmt(fit.cda, 3), 'm²', 'Estimated'), tile('95 % range', `${fmt(fit.cda - 1.96 * fit.sigma, 3)}–${fmt(fit.cda + 1.96 * fit.sigma, 3)}`, 'm²', 'Estimated'),
        tile('Crr', fmt(fit.crr, 4), opts.crrMode === 'fixed' ? 'fixed by you' : `± ${fmt(fit.sdCrr, 4)}`, opts.crrMode === 'fixed' ? 'Assumed' : 'Estimated'),
        tile('Windows used', fit.rows, `of ${opts.window} s`), tile('Typical misfit', fmt(fit.rmsPower, 0), 'W per window'),
        fit.halves && tile('First half / second half', `${fmt(fit.halves[0], 3)} / ${fmt(fit.halves[1], 3)}`, 'm²')),
      fit.warnings.map((w) => h('p', { class: 'error' }, `⚠ ${w}`)),
      h('p', { class: 'muted' }, `For comparison, the posture model estimates ${fmt(geo.cda, 3)} ± ${fmt(geo.sigma, 3)} m². The simulator currently uses ${fmt(aeroOf().cda, 3)} m².`),
      h('div', { class: 'row' },
        h('button', { disabled: synthetic || fit.cda < 0.12 || fit.cda > 0.8, onclick: () => apply(false) }, 'Use this CdA'),
        opts.crrMode !== 'fixed' && h('button', { class: 'secondary', disabled: synthetic || fit.crr < 0.001 || fit.crr > 0.03 || fit.cda < 0.12 || fit.cda > 0.8, onclick: () => apply(true) }, 'Use CdA and Crr'),
        h('button', { class: 'secondary', onclick: () => download('cda-fit.json', JSON.stringify({ ride: rideName, synthetic, inputs: opts, fit }, null, 2), 'application/json') }, 'Export result')),
      synthetic && h('p', { class: 'muted' }, 'Synthetic results cannot be applied to your setup.')),
    card('Where the uncertainty comes from',
      barList(fit.budget.map((x) => ({ label: x.label, value: x.sigma })), 'm²', 4),
      h('p', { class: 'muted' }, 'Each bar is the change in fitted CdA for one assumed standard deviation of that input; they are combined in quadrature. Errors not listed (drafting, a changing position, barometer drift) are not covered.')),
    card('Does the model reproduce the ride?',
      h('div', { class: 'tiles' },
        tile('Recorded moving time', hms(check.actualTime), '', synthetic ? 'Simulated' : 'Measured'), tile('Predicted from your power', hms(check.predictedTime), '', 'Simulated'),
        tile('Speed error (RMS)', fmt(check.speedRmse), 'km/h'), tile('Power error (RMS)', fmt(check.powerRmse, 0), 'W')),
      check.stalled && h('p', { class: 'error' }, 'The predicted ride fell far behind in at least one section; the model does not describe that section.'),
      h('p', { class: 'muted' }, 'These use the same ride the fit was made from, so they are not independent proof. For that, fit one ride and compare a different one.'),
      pair('Elevation: recorded and virtual', 'm', sm.eleMeas, sm.eleVirtual, 'Recorded', 'Virtual'),
      h('p', { class: 'muted' }, 'Virtual elevation is the height profile implied by your power and speed with the fitted values. Steady drift apart suggests wrong CdA, Crr or wind; sudden steps suggest braking or drafting. Each continuous section restarts at the recorded height.'),
      pair('Speed', 'km/h', sm.vMeas, sm.vPred, 'Recorded', 'Predicted'),
      pair('Power', 'W', sm.pMeas, sm.pPred, 'Recorded (11 s average)', 'Required by model', 0)),
  ];
}

export function calibrationPage() {
  const out = [card('Fit CdA from a recorded ride',
    h('p', {}, 'Upload a ride with power, speed or GPS, and elevation (FIT, TCX, GPX or CSV). A coast-down recording with zero power also works.'),
    h('ul', { class: 'muted' },
      h('li', {}, 'Best data: 20+ minutes on a quiet loop, calm air, one position throughout, no drafting, little braking, a range of speeds.'),
      h('li', {}, 'Zero your power meter first, and use a head unit with a barometric altimeter.'),
      h('li', {}, 'CSV columns: t_s (or time), power_w, ele_m, and v_mps / speed_kmh / distance_m or lat, lon.')),
    h('div', { class: 'row' },
      h('label', { class: 'button' }, 'Upload ride', h('input', { type: 'file', id: 'ride-file', accept: '.tcx,.gpx,.csv,.fit', hidden: true, onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          if (f.size > 40e6) throw new Error('File is larger than 40 MB.');
          load(parseRide(f.name, /\.fit$/i.test(f.name) ? await f.arrayBuffer() : await f.text()), f.name, false);
        } catch (err) { ride = null; result = null; message = err.message; }
        rerender();
      } })),
      h('button', { class: 'secondary', onclick: () => { const p = paramsOf(); load(syntheticRide({ crr: p.crr, mass: p.mass, massEff: p.massEff, eta: p.eta }), 'Synthetic example', true); rerender(); } }, 'Try synthetic example')),
    h('p', { class: 'muted' }, 'The recording stays in memory and is forgotten when you reload. Only a result you choose to use is saved.'),
    message && h('p', { class: message.startsWith('Simulations') || message.startsWith('Weather loaded') || message === 'Fetching…' ? 'muted' : 'error', role: 'status' }, message))];
  if (!ride) return out;

  out.push(card(`Ride: ${rideName}`,
    ride.warnings.map((w) => h('p', { class: 'error' }, `⚠ ${w}`)),
    h('div', { class: 'tiles' }, tile('Usable data', hms(ride.used), `of ${hms(ride.duration)}`), tile('Distance used', fmt(ride.distance / 1000), 'km'),
      tile('Continuous sections', ride.segments.length), tile('Speed range (5–95 %)', `${fmt(ride.speedRange[0] * 3.6, 0)}–${fmt(ride.speedRange[1] * 3.6, 0)}`, 'km/h')),
    h('div', { class: 'fields' },
      input('Total mass on that ride (kg)', 'mass', 35, 250, 'Rider + bike + everything carried'),
      select('Power meter location', 'powerAt', { crank: 'Pedals, crank or spider', hub: 'Rear hub' }),
      select('Rolling resistance', 'crrMode', { fixed: 'Fixed at the value below', prior: 'Fit, guided by a prior', free: 'Fit freely' }, 'Fixed is the most stable'),
      input('Crr (value or prior mean)', 'crr', 0.001, 0.03),
      opts.crrMode === 'prior' && input('Prior standard deviation', 'crrSd', 0.00001, 0.01),
      select('Window length', 'window', { 20: '20 s', 30: '30 s', 60: '60 s' }),
      !synthetic && select('Conditions during the ride', 'source', ride.startUnix && ride.hasGps ? { manual: 'I enter them', api: 'Open-Meteo for that time and place' } : { manual: 'I enter them' })),
    !synthetic && opts.source === 'manual' && h('div', { class: 'fields' },
      input('Temperature (°C)', 'tempC', -30, 50), input('Station pressure at start (hPa)', 'pressureHpa', 600, 1080), input('Humidity (%)', 'humidity', 0, 100),
      input('Wind speed at 10 m (m/s)', 'windSpeed', 0, 35), input('Wind from (°)', 'windFrom', 0, 360)),
    !synthetic && h('div', { class: 'fields' }, input('Wind at rider / 10 m wind', 'windFactor', 0.1, 1.2)),
    opts.source === 'api' && h('div', {}, h('p', { class: 'muted' }, 'Fetching sends 6 points of this ride and its date to open-meteo.com.'), h('button', { class: 'secondary', onclick: fetchRideWeather }, 'Fetch weather for this ride')),
    h('div', { class: 'row' }, h('button', { onclick: runFit }, 'Fit CdA'))));
  if (result) out.push(...results());
  return out;
}
