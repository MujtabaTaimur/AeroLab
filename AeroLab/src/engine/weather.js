import { airDensity, isaPressure, pressureAtAltitude } from './atmosphere.js';
const RAD = Math.PI / 180;

export function constantEnvironment(w, refEle = 0) {
  const p0 = w.mode === 'standard' ? isaPressure(refEle) : w.pressureHpa * 100;
  const tC = w.mode === 'standard' ? 15 : w.tempC;
  const rh = w.mode === 'standard' ? 0 : w.humidity / 100;
  return (s, t, ele) => {
    const pressure = pressureAtAltitude(p0, refEle, ele, tC);
    return {
      tempC: tC, pressure, rh, rho: airDensity(tC, pressure, rh),
      windSpeed: (w.mode === 'standard' ? 0 : w.windSpeed) * w.windFactor, windFrom: w.windFrom,
    };
  };
}

const HOURLY = ['temperature_2m', 'relative_humidity_2m', 'surface_pressure', 'precipitation', 'cloud_cover',
  'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'];

export function samplePoints(route, count = 6) {
  const n = route.lat.length;
  return Array.from({ length: count }, (_, i) => {
    const j = Math.round((i / (count - 1)) * (n - 1));
    return { s: j * route.ds, lat: route.lat[j], lon: route.lon[j], ele: route.ele[j] };
  });
}

export function weatherUrl(points, start, end, historical) {
  const base = historical ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast';
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(3)).join(','),
    longitude: points.map((p) => p.lon.toFixed(3)).join(','),
    elevation: points.map((p) => Math.round(p.ele)).join(','),
    hourly: HOURLY.join(','), wind_speed_unit: 'ms', timezone: 'UTC',
    start_date: start.toISOString().slice(0, 10), end_date: end.toISOString().slice(0, 10),
  });
  return `${base}?${q}`;
}

export function parseWeather(json, points) {
  const list = Array.isArray(json) ? json : [json];
  return list.map((loc, i) => {
    const h = loc.hourly;
    if (!h || h.temperature_2m.every((v) => v === null)) throw new Error('The weather service has no data for that date.');
    return {
      ...points[i], times: h.time.map((t) => Date.parse(`${t}Z`) / 1000),
      ...Object.fromEntries(HOURLY.map((k) => [k, h[k]])),
    };
  });
}

const lerp = (a, b, f) => a + (b - a) * f;
function bracket(arr, x) {
  if (x <= arr[0]) return [0, 0, 0];
  const last = arr.length - 1;
  if (x >= arr[last]) return [last, last, 0];
  let i = 0;
  while (arr[i + 1] < x) i++;
  return [i, i + 1, (x - arr[i]) / (arr[i + 1] - arr[i])];
}

export function weatherAt(series, s, unixTime) {
  const [a, b, fs] = bracket(series.map((p) => p.s), s);
  const at = (p) => {
    const [i, j, ft] = bracket(p.times, unixTime);
    const v = (k) => lerp(p[k][i] ?? 0, p[k][j] ?? 0, ft);
    const vec = (k) => p.wind_speed_10m[k] ?? 0;
    const dir = (k) => (p.wind_direction_10m[k] ?? 0) * RAD;
    return {
      tempC: v('temperature_2m'), rh: v('relative_humidity_2m') / 100, pressure: v('surface_pressure') * 100,
      precip: v('precipitation'), cloud: v('cloud_cover'), gust: v('wind_gusts_10m'), ele: p.ele,
      u: lerp(vec(i) * Math.sin(dir(i)), vec(j) * Math.sin(dir(j)), ft),
      n: lerp(vec(i) * Math.cos(dir(i)), vec(j) * Math.cos(dir(j)), ft),
    };
  };
  const A = at(series[a]), B = at(series[b]);
  const out = Object.fromEntries(Object.keys(A).map((k) => [k, lerp(A[k], B[k], fs)]));
  out.windSpeed10 = Math.hypot(out.u, out.n);
  out.windFrom = (Math.atan2(out.u, out.n) / RAD + 360) % 360;
  return out;
}

export function apiEnvironment(series, startUnix, windFactor) {
  return (s, t, ele) => {
    const w = weatherAt(series, s, startUnix + t);
    const pressure = pressureAtAltitude(w.pressure, w.ele, ele, w.tempC);
    return {
      tempC: w.tempC, pressure, rh: w.rh, rho: airDensity(w.tempC, pressure, w.rh),
      windSpeed: w.windSpeed10 * windFactor, windFrom: w.windFrom, gust: w.gust, precip: w.precip, cloud: w.cloud,
    };
  };
}
