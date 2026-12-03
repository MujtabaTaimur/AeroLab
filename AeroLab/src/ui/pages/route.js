import { h, card, tile, table, badge, fmt, hms, download } from '../dom.js';
import { state, save } from '../store.js';
import { numberField, selectField, grid, set } from '../forms.js';
import { currentRoute, runSim, envOf, weatherIsLive } from '../model.js';
import { parseRouteFile, processRoute, toGPX } from '../../engine/route.js';
import { samplePoints, weatherUrl, parseWeather, weatherAt } from '../../engine/weather.js';
import { chartGroup, lineChart } from '../charts.js';
import { routeMap } from '../map.js';
import { loadDemo } from './basic.js';
import { rerender } from '../app.js';

let uploadError = '';

async function upload(file) {
  try {
    if (file.size > 30e6) throw new Error('File is larger than 30 MB.');
    const data = /\.fit$/i.test(file.name) ? await file.arrayBuffer() : await file.text();
    const points = parseRouteFile(file.name, data).filter((p) => p.lat !== null && p.lon !== null);
    processRoute(points);
    const name = file.name.replace(/\.[^.]+$/, '');
    state.routeRaw = { id: `r${Date.now()}`, name, points: points.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.ele, time: p.time })) };
    uploadError = '';
    save();
  } catch (err) { uploadError = err.message; }
  rerender();
}

export function rideControls() {
  const r = state.ride;
  const plan = {
    constant: [numberField('Power', 'ride.power', { min: 0, max: 2000, unit: 'W' })],
    gradient: [numberField('Climbing power', 'ride.climb', { min: 0, max: 2000, unit: 'W' }), numberField('Flat power', 'ride.flat', { min: 0, max: 2000, unit: 'W' }),
      numberField('Descending power', 'ride.descent', { min: 0, max: 2000, unit: 'W' }), numberField('Climb above', 'ride.climbAbove', { min: 0, max: 20, unit: '%' }), numberField('Descent below', 'ride.descentBelow', { min: -20, max: 0, unit: '%' })],
    intervals: [numberField('Work time', 'ride.work', { min: 1, max: 7200, unit: 's' }), numberField('Work power', 'ride.workPower', { min: 0, max: 2000, unit: 'W' }),
      numberField('Recovery time', 'ride.rest', { min: 0, max: 7200, unit: 's' }), numberField('Recovery power', 'ride.restPower', { min: 0, max: 2000, unit: 'W' })],
    distance: [h('label', { class: 'field' }, h('span', {}, 'From km, watts (one per line)'), h('textarea', { id: 'ride.table', rows: 4, value: r.table, onchange: (e) => set('ride.table', e.target.value) }))],
  };
  return grid(
    selectField('Mode', 'ride.mode', { power: 'Rider power → speed', speed: 'Fixed speed → power' }),
    r.mode === 'speed' ? numberField('Speed', 'ride.speedKmh', { min: 3, max: 100, unit: 'km/h' }) : [
      selectField('Power profile', 'ride.planType', { constant: 'Constant', gradient: 'Pace by gradient', intervals: 'Intervals', distance: 'By distance' }),
      plan[r.planType],
      numberField('Braking speed limit', 'ride.maxKmh', { min: 15, max: 120, unit: 'km/h', hint: 'Applies on descents; corners are not modelled' }),
      numberField('Maximum drive force', 'ride.maxForce', { min: 80, max: 1200, unit: 'N', hint: 'Limits starts and very steep climbs' })]);
}

export function routePage() {
  const route = currentRoute();
  const out = [card('Load a route',
    h('div', { class: 'row' },
      h('label', { class: 'button' }, 'Upload FIT, GPX, TCX or CSV', h('input', { type: 'file', accept: '.gpx,.tcx,.csv,.fit', hidden: true, onchange: (e) => e.target.files[0] && upload(e.target.files[0]) })),
      h('button', { class: 'secondary', onclick: loadDemo }, 'Load demo route')),
    uploadError && h('p', { class: 'error' }, uploadError),
    grid(selectField('Elevation processing', 'routeCfg.method', { smoothed: 'Spike removal + smoothing', raw: 'Raw file elevation', flat: 'Ignore elevation (flat)' }),
      numberField('Smoothing length (σ)', 'routeCfg.sigma', { min: 5, max: 300, unit: 'm' })))];
  if (!route) return out;
  const r = runSim(), g = chartGroup(route.distance), xs = route.ele.map((_, i) => i * route.ds);
  const rep = route.report;
  out.push(
    card(route.name,
      h('div', { class: 'tiles' }, tile('Distance', fmt(route.distance / 1000, 2), 'km'), tile('Ascent', fmt(route.ascent, 0), 'm', 'Estimated'), tile('Descent', fmt(route.descent, 0), 'm', 'Estimated'),
        tile('Steepest', fmt(Math.max(...route.grade) * 100), '%', 'Estimated'), route.recordedTime && tile('Recorded time in file', hms(route.recordedTime), '', 'Measured')),
      !route.hasEle && h('p', { class: 'error' }, 'This file has no elevation, so the road is treated as flat.'),
      h('p', { class: 'muted' }, `Cleaning: ${rep.input} points read, ${rep.duplicates} duplicates, ${rep.jumps} GPS jumps and ${rep.invalid} invalid removed; ${rep.clamped} gradients limited to ±25 %.`),
      routeMap(route, g, r),
      lineChart({ title: 'Elevation', unit: 'm', group: g, series: [{ name: 'Used', color: 'var(--series-1)', xs, ys: route.ele }, { name: 'Raw', color: 'var(--series-2)', xs, ys: route.eleRaw, dash: '4 3' }] }),
      lineChart({ title: 'Gradient', unit: '%', group: g, height: 160, series: [{ name: 'Gradient', color: 'var(--series-1)', xs, ys: route.grade.map((v) => v * 100) }] }),
      h('button', { class: 'secondary', onclick: () => download(`${route.name}-processed.gpx`, toGPX(route), 'application/gpx+xml') }, 'Export processed GPX')),
    card('Ride plan', rideControls(),
      h('div', { class: 'tiles' }, tile('Finish time', hms(r.summary.time), '', 'Simulated'), tile('Average speed', fmt(r.summary.avgSpeed * 3.6), 'km/h', 'Simulated'),
        tile('Maximum speed', fmt(r.summary.maxSpeed * 3.6), 'km/h', 'Simulated'), tile('Average power', fmt(r.summary.avgPower, 0), 'W', 'Simulated')),
      r.summary.stalled && h('p', { class: 'error' }, `The rider stalls at ${fmt(r.summary.distance / 1000, 2)} km.`),
      h('p', {}, h('a', { href: '#performance' }, 'Open full analysis →'))));
  return out;
}

let fetchStatus = '';
async function fetchWeather() {
  const route = currentRoute();
  const start = state.weather.start ? new Date(state.weather.start) : new Date();
  const routeId = state.routeRaw.id;
  fetchStatus = 'Fetching…'; rerender();
  try {
    const estimate = runSim()?.summary.time ?? route.distance / 7;
    const end = new Date(start.getTime() + (estimate * 1.5 + 3600) * 1000);
    const historical = start.getTime() < Date.now() - 5 * 86400e3;
    const points = samplePoints(route, 6);
    const res = await fetch(weatherUrl(points, start, end, historical));
    if (!res.ok) throw new Error(res.status === 400 ? 'Date is outside what the service offers (about 16 days ahead).' : `Service returned ${res.status}.`);
    const series = parseWeather(await res.json(), points);
    state.apiWeather = { routeId, series, startUnix: start.getTime() / 1000, fetched: new Date().toISOString(), kind: historical ? 'Historical reanalysis' : 'Forecast model' };
    state.weather.mode = 'api'; fetchStatus = ''; save();
  } catch (err) { fetchStatus = `Weather not loaded: ${err.message} Your manual values are used instead.`; }
  rerender();
}

export function weatherPage() {
  const w = state.weather, route = currentRoute();
  const out = [card('Conditions',
    grid(selectField('Source', 'weather.mode', { manual: 'My scenario', standard: 'Standard atmosphere, no wind', api: 'Open-Meteo along the route' }),
      w.mode === 'manual' && [numberField('Temperature', 'weather.tempC', { min: -30, max: 50, unit: '°C' }), numberField('Station pressure at route start', 'weather.pressureHpa', { min: 600, max: 1080, unit: 'hPa', hint: 'Not the sea-level value' }),
        numberField('Humidity', 'weather.humidity', { min: 0, max: 100, unit: '%' }), numberField('Wind speed (10 m forecast height)', 'weather.windSpeed', { min: 0, max: 35, unit: 'm/s' }),
        numberField('Wind from', 'weather.windFrom', { min: 0, max: 360, unit: '°', hint: '0 = north, 90 = east' })],
      w.mode !== 'standard' && numberField('Wind at rider height / 10 m wind', 'weather.windFactor', { min: 0.1, max: 1.2, step: 0.05, hint: 'Open ground about 0.6–0.7; sheltered lanes lower' })))];
  if (w.mode === 'api') {
    const live = weatherIsLive();
    out.push(card('Route weather',
      !route ? h('p', {}, h('a', { href: '#route' }, 'Load a route first.')) : h('div', {},
        h('p', { class: 'muted' }, 'Fetching sends 6 points of this route and the date to open-meteo.com.'),
        h('div', { class: 'row' }, h('label', { class: 'inline' }, 'Start ', h('input', { type: 'datetime-local', id: 'weather.start', value: w.start, onchange: (e) => set('weather.start', e.target.value) })), h('button', { onclick: fetchWeather }, 'Fetch weather'))),
      fetchStatus && h('p', { class: fetchStatus.startsWith('Fetching') ? 'muted' : 'error' }, fetchStatus),
      !live && h('p', { class: 'error' }, 'No weather fetched for this route yet. Simulations are using your manual values.'),
      live && (() => {
        const api = state.apiWeather;
        return h('div', {},
          h('p', {}, `Source: Open-Meteo, ${api.kind.toLowerCase()} · fetched ${new Date(api.fetched).toLocaleString()} · ride start ${new Date(api.startUnix * 1000).toLocaleString()} `, badge('Estimated')),
          h('p', { class: 'muted' }, 'Model values on a grid of a few kilometres, hourly. They do not capture hedges, buildings, valleys or individual gusts, and gusts are not simulated. Reliability falls with forecast lead time.'),
          table(['km', 'Expected arrival', 'Temp °C', 'Pressure hPa', 'Humidity %', 'Wind m/s (10 m)', 'From °', 'Gust m/s', 'Rain mm', 'Cloud %'], (() => {
            const r = runSim();
            return api.series.map((p) => {
              let i = 0; while (i < r.samples.s.length - 1 && r.samples.s[i] < p.s) i++;
              const t = api.startUnix + r.samples.t[i], x = weatherAt(api.series, p.s, t);
              return [fmt(p.s / 1000), new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), fmt(x.tempC), fmt(x.pressure / 100, 0), fmt(x.rh * 100, 0), fmt(x.windSpeed10), fmt(x.windFrom, 0), fmt(x.gust), fmt(x.precip), fmt(x.cloud, 0)];
            });
          })()));
      })()));
  }
  if (route) {
    const r = runSim(), g = chartGroup(route.distance), sm = r.samples;
    const line = (title, unit, ys, digits = 1) => lineChart({ title, unit, group: g, height: 150, digits, series: [{ name: title, color: 'var(--series-1)', xs: sm.s, ys }] });
    out.push(card('Along the route', line('Air density', 'kg/m³', sm.rho, 3), line('Wind at rider', 'm/s', sm.wind), line('Headwind component', 'm/s', sm.headwind), line('Crosswind component', 'm/s', sm.crosswind), line('Temperature', '°C', sm.temp)));
  } else {
    const e = envOf(state, { ele: [0] })(0, 0, 0);
    out.push(card('Air density', h('div', { class: 'tiles' }, tile('Density at sea level', fmt(e.rho, 4), 'kg/m³', 'Simulated'))));
  }
  return out;
}
