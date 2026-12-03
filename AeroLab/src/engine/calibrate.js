import { relativeAir, cdaAtYaw } from './wind.js';
import { forces, bearingForce, G } from './resistance.js';
import { haversine, bearing, straightRoute } from './route.js';
import { simulate } from './simulate.js';
import { mulberry32 } from './uncertainty.js';
import { parseFIT } from './fit.js';

const tag = (body, name) => body.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>\\s*([^<]*?)\\s*</`))?.[1];
const num = (x) => (x === undefined || x === null || String(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const seconds = (x) => (x == null || x === '' ? null : num(x) ?? (Number.isFinite(Date.parse(x)) ? Date.parse(x) / 1000 : null));

export function parseRide(name, text) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'gpx') {
    return [...text.matchAll(/<trkpt\b([^>]*?)>([\s\S]*?)<\/trkpt>/g)].map(([, a, b]) => ({
      lat: num(a.match(/\blat\s*=\s*["']([^"']+)/)?.[1]), lon: num(a.match(/\blon\s*=\s*["']([^"']+)/)?.[1]),
      t: seconds(tag(b, 'time')), ele: num(tag(b, 'ele')), power: num(tag(b, 'power') ?? tag(b, 'PowerInWatts')), speed: num(tag(b, 'speed')), dist: null,
    }));
  }
  if (ext === 'tcx') {
    return [...text.matchAll(/<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g)].map(([, b]) => ({
      lat: num(tag(b, 'LatitudeDegrees')), lon: num(tag(b, 'LongitudeDegrees')), t: seconds(tag(b, 'Time')), ele: num(tag(b, 'AltitudeMeters')),
      power: num(tag(b, 'Watts')), speed: num(tag(b, 'Speed')), dist: num(tag(b, 'DistanceMeters')),
    }));
  }
  if (ext === 'csv') {
    const lines = text.trim().split(/\r?\n/);
    const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
    const head = lines[0].split(sep).map((x) => x.trim().toLowerCase().replace(/"/g, ''));
    const col = (...names) => head.findIndex((x) => names.includes(x));
    const i = {
      t: col('t_s', 'time_s', 'seconds', 'secs', 'time', 'timestamp'), lat: col('lat', 'latitude'), lon: col('lon', 'lng', 'longitude'),
      ele: col('ele_m', 'ele', 'altitude', 'altitude_m', 'elevation', 'elevation_m'), power: col('power_w', 'power', 'watts'),
      mps: col('v_mps', 'speed_mps', 'speed_ms'), kmh: col('speed_kmh', 'speed_kph'), m: col('s_m', 'distance_m'), km: col('distance_km'),
    };
    return lines.slice(1).map((line) => {
      const c = line.split(sep).map((x) => x.replace(/"/g, ''));
      const get = (k) => (i[k] < 0 ? null : num(c[i[k]]));
      return {
        t: i.t < 0 ? null : seconds(c[i.t]), lat: get('lat'), lon: get('lon'), ele: get('ele'), power: get('power'),
        speed: get('mps') ?? (get('kmh') == null ? null : get('kmh') / 3.6), dist: get('m') ?? (get('km') == null ? null : get('km') * 1000),
      };
    });
  }
  if (ext === 'fit') {
    const { points, warnings } = parseFIT(text);
    return Object.assign(points, { warnings });
  }
  throw new Error('Unsupported file type. Use FIT, GPX, TCX or CSV.');
}

const lerp = (a, b, f) => (a == null || b == null ? null : a + (b - a) * f);
const around = (a, i, r) => {
  const h = Math.min(r, i, a.length - 1 - i);
  let sum = 0;
  for (let j = i - h; j <= i + h; j++) sum += a[j];
  return sum / (2 * h + 1);
};

export function prepareRide(raw, { maxGap = 5, minSpeed = 2, minSegment = 30 } = {}) {
  const pts = raw.filter((p) => p.t != null).sort((a, b) => a.t - b.t).filter((p, i, a) => !i || p.t > a[i - 1].t);
  if (pts.length < 60) throw new Error('The file needs at least 60 timestamped samples.');
  if (pts.at(-1).t - pts[0].t > 86400) throw new Error('The recording spans more than 24 hours.');
  const count = (k) => pts.filter((p) => p[k] != null).length / pts.length;
  if (count('power') < 0.5) throw new Error('No usable power data. CdA fitting needs a power meter recording.');
  if (count('ele') < 0.9) throw new Error('No usable elevation data. Gradient cannot be separated from drag without it.');
  const hasGps = count('lat') > 0.9 && count('lon') > 0.9;
  const hasDist = count('dist') > 0.9, hasSpeed = count('speed') > 0.9;
  if (!hasGps && !hasDist && !hasSpeed) throw new Error('The file needs GPS positions, distance or speed.');

  let d = 0;
  const base = pts.map((p, i) => {
    if (i) {
      const q = pts[i - 1];
      if (hasDist && p.dist != null && q.dist != null) d += Math.max(0, p.dist - q.dist);
      else if (hasSpeed && p.speed != null) d += p.speed * (p.t - q.t);
      else if (p.lat != null && q.lat != null) d += haversine(q, p);
    }
    return { ...p, s: d };
  });

  const grid = [];
  for (let t = base[0].t, j = 0; t <= base.at(-1).t; t += 1) {
    while (j < base.length - 2 && base[j + 1].t <= t) j++;
    const a = base[j], b = base[j + 1], f = (t - a.t) / (b.t - a.t);
    const gap = b.t - a.t > maxGap;
    grid.push({ t, gap, s: lerp(a.s, b.s, f), ele: lerp(a.ele, b.ele, f), power: lerp(a.power, b.power, f), speed: lerp(a.speed, b.speed, f), lat: lerp(a.lat, b.lat, f), lon: lerp(a.lon, b.lon, f) });
  }
  grid.forEach((g, i) => {
    const a = grid[Math.max(0, i - 1)], b = grid[Math.min(grid.length - 1, i + 1)];
    g.v = hasSpeed && g.speed != null ? g.speed : (b.s - a.s) / (b.t - a.t || 1);
    const p = grid[Math.max(0, i - 3)], q = grid[Math.min(grid.length - 1, i + 3)];
    g.heading = hasGps && p.lat != null && q.lat != null ? bearing(p, q) : 0;
  });

  const segments = [];
  let cur = [];
  const close = () => { if (cur.length >= minSegment) segments.push(cur); cur = []; };
  for (const g of grid) {
    if (g.gap || g.power == null || g.ele == null || !(g.v >= minSpeed) || g.v > 35 || g.power < 0 || g.power > 2500) close();
    else cur.push(g);
  }
  close();
  if (!segments.length) throw new Error('No continuous moving section of 30 s or more with power and elevation.');
  const used = segments.reduce((n, x) => n + x.length, 0);
  const speeds = segments.flat().map((x) => x.v).sort((a, b) => a - b);
  const intervals = pts.slice(1).map((p, i) => p.t - pts[i].t).sort((a, b) => a - b);
  const warnings = [...(raw.warnings || [])];
  if (intervals[Math.floor(intervals.length * 0.9)] > 1.5) warnings.push('Samples are often more than 1 s apart (“smart recording”). Set the head unit to 1-second recording for better fits.');
  return {
    segments, hasGps, used, duration: grid.length, warnings,
    distance: segments.reduce((m, x) => m + x.at(-1).s - x[0].s, 0),
    speedRange: [speeds[Math.floor(speeds.length * 0.05)], speeds[Math.floor(speeds.length * 0.95)]],
    startUnix: base[0].t > 1e8 ? base[0].t : null,
  };
}

export function buildRows(ride, cfg, env, window = 30) {
  const rows = [];
  ride.segments.forEach((seg, k) => {
    const v = seg.map((x) => x.v), h = seg.map((x) => x.ele);
    for (let i = 0; i + window < seg.length; i += window) {
      const j = i + window;
      let work = 0, aero = 0, roll = 0, bear = 0, dist = 0;
      for (let n = i; n < j; n++) {
        const a = seg[n], b = seg[n + 1];
        const ds = b.s - a.s, speed = (a.v + b.v) / 2, e = env(a);
        const air = relativeAir(speed, e.windSpeed, e.windFrom, a.heading);
        work += (a.power + b.power) / 2;
        aero += 0.5 * e.rho * cdaAtYaw(1, air.yaw, cfg.yawK || 0) * air.speed * air.along * ds;
        roll += cfg.mass * G * ds;
        bear += bearingForce(speed) * ds;
        dist += ds;
      }
      if (dist < 50) continue;
      const dKE = 0.5 * cfg.massEff * (around(v, j, 2) ** 2 - around(v, i, 2) ** 2);
      const dh = around(h, j, 3) - around(h, i, 3);
      const y = cfg.eta * work - dKE - cfg.mass * G * dh - bear;
      rows.push({ y: y / dist, x1: aero / dist, x2: roll / dist, speed: dist / window, segment: k, t: seg[i].t });
    }
  });
  return rows;
}

export function solveRows(rows, prior) {
  let w = rows.map(() => 1), cda = 0, crr = prior.mean, scale = 1, cov = [[0, 0], [0, 0]];
  const fixed = prior.sd === 0;
  for (let it = 0; it < 12; it++) {
    let a = 0, b = 0, c = 0, p = 0, q = 0;
    rows.forEach((r, i) => {
      a += w[i] * r.x1 * r.x1; b += w[i] * r.x1 * r.x2; c += w[i] * r.x2 * r.x2;
      p += w[i] * r.x1 * r.y; q += w[i] * r.x2 * r.y;
    });
    if (!(a > 1e-9)) throw new Error('The data contain no aerodynamic signal (no relative airflow).');
    const v = scale * scale;
    if (fixed) {
      cda = (p - b * crr) / a;
      cov = [[v / a, 0], [0, 0]];
    } else {
      const lam = Number.isFinite(prior.sd) ? v / prior.sd ** 2 : 0;
      const C = c + lam, Q = q + lam * prior.mean, det = a * C - b * b;
      if (!(det > 1e-9 * a * C)) throw new Error('CdA and Crr cannot be separated from this data. Fix Crr, or ride a wider range of speeds.');
      cda = (p * C - b * Q) / det; crr = (a * Q - b * p) / det;
      cov = [[(v * C) / det, (-v * b) / det], [(-v * b) / det, (v * a) / det]];
    }
    const res = rows.map((r) => r.y - cda * r.x1 - crr * r.x2);
    const abs = res.map(Math.abs).sort((x, y) => x - y);
    scale = Math.max(1.4826 * abs[abs.length >> 1], 0.05);
    w = res.map((e) => Math.min(1, (1.345 * scale) / (Math.abs(e) || 1e-12)));
  }
  const residuals = rows.map((r) => r.y - cda * r.x1 - crr * r.x2);
  return {
    cda, crr, sdCda: Math.sqrt(cov[0][0]), sdCrr: Math.sqrt(cov[1][1]),
    correlation: fixed ? 0 : cov[0][1] / Math.sqrt(cov[0][0] * cov[1][1]),
    rmsPower: Math.sqrt(residuals.reduce((s, e, i) => s + (e * rows[i].speed) ** 2, 0) / rows.length),
    downweighted: w.filter((x) => x < 0.5).length / w.length,
  };
}

export const SYSTEMATICS = [
  ['Power meter ±1.5 %', (c, e, s) => [{ ...c, eta: c.eta * (1 + s * 0.015) }, e]],
  ['Drivetrain efficiency ±0.8 points', (c, e, s) => [{ ...c, eta: c.eta + s * 0.008 }, e]],
  ['Total mass ±1 %', (c, e, s) => [{ ...c, mass: c.mass * (1 + s * 0.01), massEff: c.massEff * (1 + s * 0.01) }, e]],
  ['Air density ±1 %', (c, e, s) => [c, (x) => { const w = e(x); return { ...w, rho: w.rho * (1 + s * 0.01) }; }]],
  ['Wind speed ±30 % (at least ±0.7 m/s)', (c, e, s) => [c, (x) => { const w = e(x); return { ...w, windSpeed: Math.max(0, w.windSpeed + s * Math.max(0.7, 0.3 * w.windSpeed)) }; }]],
  ['Wind direction ±25°', (c, e, s) => [c, (x) => { const w = e(x); return { ...w, windFrom: w.windFrom + s * 25 }; }]],
];

export function fitRide(ride, cfg, env, { prior, window = 30 } = {}) {
  const rows = buildRows(ride, cfg, env, window);
  if (rows.length < 10) throw new Error(`Only ${rows.length} usable ${window} s windows; at least 10 are needed (more is much better).`);
  const best = solveRows(rows, prior);
  const refit = (c, e, p = prior) => solveRows(buildRows(ride, c, e, window), p).cda;
  const budget = [{ label: 'Scatter in the data', sigma: best.sdCda }];
  for (const [label, perturb] of SYSTEMATICS) {
    const [up, down] = [1, -1].map((s) => refit(...perturb(cfg, env, s)));
    budget.push({ label, sigma: Math.abs(up - down) / 2 });
  }
  if (prior.sd === 0) {
    const [up, down] = [1.15, 0.85].map((k) => refit(cfg, env, { mean: prior.mean * k, sd: 0 }));
    budget.push({ label: 'Fixed Crr ±15 %', sigma: Math.abs(up - down) / 2 });
  }
  budget.sort((a, b) => b.sigma - a.sigma);
  const sigma = Math.sqrt(budget.reduce((s, x) => s + x.sigma ** 2, 0));

  const half = rows.length >> 1;
  let halves = null;
  try { halves = [solveRows(rows.slice(0, half), prior).cda, solveRows(rows.slice(half), prior).cda]; } catch {}

  const warnings = [];
  if (best.cda < 0.15 || best.cda > 0.7) warnings.push('CdA is outside the plausible range for a cyclist. Check wind, mass, elevation and power source.');
  if (prior.sd !== 0 && (best.crr < 0.002 || best.crr > 0.015)) warnings.push('Fitted Crr is implausible, so CdA is probably wrong too. Fix Crr instead.');
  if (Math.abs(best.correlation) > 0.9) warnings.push('CdA and Crr are almost inseparable in this data; trust neither individually.');
  if (rows.length < 40) warnings.push('Less than about 20 minutes of usable data: treat the result as rough.');
  if (halves && Math.abs(halves[0] - halves[1]) > 0.1 * best.cda) warnings.push('The two halves of the ride disagree by more than 10 %: conditions or position changed, or the inputs are wrong.');
  if (best.downweighted > 0.15) warnings.push('Many windows fit poorly (braking, traffic, drafting or noisy elevation).');
  if (!ride.hasGps) warnings.push('No GPS positions, so heading is unknown: wind direction is not meaningful.');
  return { ...best, sigma, budget, halves, rows: rows.length, warnings };
}

export function validateFit(ride, cfg, env, fit) {
  const p = { ...cfg, cda: fit.cda, crr: fit.crr };
  const out = { x: [], vMeas: [], vPred: [], pMeas: [], pPred: [], eleMeas: [], eleVirtual: [] };
  let offset = 0, actual = 0, predicted = 0, stalled = false;
  for (const seg of ride.segments) {
    const s0 = seg[0].s, length = seg.at(-1).s - s0;
    const v = seg.map((x) => x.v), h = seg.map((x) => x.ele);
    const grade = seg.map((_, i) => {
      const a = Math.max(0, i - 5), b = Math.min(seg.length - 1, i + 5);
      return Math.max(-0.25, Math.min(0.25, (around(h, b, 3) - around(h, a, 3)) / Math.max(1, seg[b].s - seg[a].s)));
    });
    const cond = (i) => { const e = env(seg[i]); return { grade: grade[i], rho: e.rho, windSpeed: e.windSpeed, windFrom: e.windFrom, heading: seg[i].heading }; };
    const vCap = Math.max(...v) * 1.02;

    let u = v[0], d = 0, t = 0, k = 0;
    const predV = [];
    const limit = seg.length * 3;
    while (k < seg.length && t < limit) {
      while (k < seg.length && d >= seg[k].s - s0 - 1e-9) { predV[k] = u; k++; }
      if (k >= seg.length) break;
      const i = Math.max(0, k - 1);
      const F = forces(u, p, cond(i)).total;
      const drive = Math.min((p.eta * seg[i].power) / Math.max(u, 0.1), 350);
      u = Math.min(vCap, Math.max(0.5, u + (0.25 * (drive - F)) / p.massEff));
      d += 0.25 * u; t += 0.25;
    }
    if (t >= limit) stalled = true;
    actual += seg.length - 1; predicted += t;

    let virtual = h[0];
    for (let i = 0; i < seg.length; i++) {
      const a = (v[Math.min(seg.length - 1, i + 3)] - v[Math.max(0, i - 3)]) / Math.max(1, Math.min(seg.length - 1, i + 3) - Math.max(0, i - 3));
      const F = forces(v[i], p, cond(i));
      if (i) {
        const prev = seg[i - 1], ds = seg[i].s - prev.s, speed = (v[i] + v[i - 1]) / 2;
        const G0 = forces(speed, p, { ...cond(i - 1), grade: 0 });
        const work = (p.eta * (seg[i].power + prev.power)) / 2 - G0.total * ds - 0.5 * p.massEff * (v[i] ** 2 - v[i - 1] ** 2);
        virtual += work / (p.mass * G);
      }
      out.x.push(offset + seg[i].s - s0);
      out.vMeas.push(v[i] * 3.6); out.vPred.push((predV[i] ?? u) * 3.6);
      out.pMeas.push(around(seg.map((x) => x.power), i, 5));
      out.pPred.push(Math.max(0, ((F.total + p.massEff * a) * v[i]) / p.eta));
      out.eleMeas.push(h[i]); out.eleVirtual.push(virtual);
    }
    offset += length;
  }
  const rms = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length);
  return { series: out, actualTime: actual, predictedTime: predicted, stalled, speedRmse: rms(out.vMeas, out.vPred), powerRmse: rms(out.pMeas, out.pPred) };
}

export function syntheticRide({ cda = 0.3, crr = 0.0045, mass = 85, massEff = 87, eta = 0.972, wind = 0, windFrom = 270, noise = true, seed = 7 } = {}) {
  const rnd = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const route = straightRoute(24000);
  route.ds = 10;
  route.ele = Array(2401).fill(0);
  route.eleRaw = route.ele;
  route.ele = route.ele.map((_, i) => 100 + 18 * Math.sin((i * route.ds) / 450) + 8 * Math.sin((i * route.ds) / 170));
  route.grade = route.ele.map((_, i) => (route.ele[Math.min(i + 1, route.ele.length - 1)] - route.ele[Math.max(i - 1, 0)]) / (route.ds * (i === 0 || i === route.ele.length - 1 ? 1 : 2)));
  route.heading = route.ele.map((_, i) => 90 * (Math.floor((i * route.ds) / 3000) % 4));
  const env = () => ({ rho: 1.2, windSpeed: wind, windFrom, tempC: 18 });
  const plan = { type: 'intervals', work: 180, rest: 120, workPower: 300, restPower: 130 };
  const r = simulate(route, { cda, crr, mass, massEff, eta, maxForce: 350 }, env, { mode: 'power', plan, maxSpeed: 25, startSpeed: 5 }, { maxDt: 0.5 });
  const sm = r.samples;
  const out = [];
  let lat = 51, lon = -1, prevS = 0;
  for (let t = 0, j = 0; t <= r.summary.time; t++) {
    while (j < sm.t.length - 2 && sm.t[j + 1] < t) j++;
    const f = (t - sm.t[j]) / (sm.t[j + 1] - sm.t[j] || 1);
    const s = lerp(sm.s[j], sm.s[j + 1], f), head = (sm.heading[j] * Math.PI) / 180;
    lat += ((s - prevS) * Math.cos(head)) / 111195;
    lon += ((s - prevS) * Math.sin(head)) / (111195 * Math.cos((lat * Math.PI) / 180));
    prevS = s;
    out.push({
      t, lat, lon, dist: s,
      ele: lerp(sm.ele[j], sm.ele[j + 1], f) + (noise ? 0.15 * gauss() : 0),
      speed: lerp(sm.v[j], sm.v[j + 1], f) + (noise ? 0.05 * gauss() : 0),
      power: Math.max(0, planPowerAt(plan, t) * (noise ? 1 + 0.03 * gauss() : 1)),
    });
  }
  return out;
}
const planPowerAt = (plan, t) => (t % (plan.work + plan.rest) < plan.work ? plan.workPower : plan.restPower);
