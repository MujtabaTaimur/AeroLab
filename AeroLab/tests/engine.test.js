import test from 'node:test';
import assert from 'node:assert/strict';
import { airDensity, isaPressure } from '../src/engine/atmosphere.js';
import { relativeAir, dragAlong } from '../src/engine/wind.js';
import { forces, G, effectiveMass, estimateCrr } from '../src/engine/resistance.js';
import { simulate, speedForPower, powerForSpeed, rk45Step, planPower } from '../src/engine/simulate.js';
import { processRoute, parseGPX, parseCSV, parseTCX, straightRoute, demoPoints, haversine, toGPX } from '../src/engine/route.js';
import { constantEnvironment, weatherAt } from '../src/engine/weather.js';
import { estimateAero, skeletonFromAngles, PRESETS, jointAngles } from '../src/engine/aero.js';
import { monteCarlo, sensitivity } from '../src/engine/uncertainty.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);
const P = { mass: 80, massEff: 81.4, cda: 0.32, crr: 0.004, eta: 0.97, maxForce: 350 };
const calm = () => ({ rho: 1.2, windSpeed: 0, windFrom: 0, tempC: 20 });
const ride = (power, extra = {}) => ({ mode: 'power', plan: { type: 'constant', power }, maxSpeed: 30, startSpeed: 0, ...extra });
const C = { grade: 0, rho: 1.2, windSpeed: 0, windFrom: 0, heading: 0 };

test('air density matches reference values', () => {
  close(airDensity(15, 101325, 0), 1.225, 0.0005);
  assert.ok(airDensity(30, 101325, 1) < airDensity(30, 101325, 0), 'humid air is lighter');
  close(isaPressure(1000), 89875, 20);
});

test('wind vector: headwind, tailwind, crosswind', () => {
  close(relativeAir(10, 5, 0, 0).speed, 15, 1e-9);
  close(relativeAir(10, 5, 180, 0).speed, 5, 1e-9);
  const x = relativeAir(10, 5, 90, 0);
  close(x.speed, Math.hypot(10, 5), 1e-9); close(x.yaw, 26.565, 0.001);
  close(relativeAir(10, 5, 270, 270).head, 5, 1e-9);
  assert.ok(dragAlong(1.2, 0.3, relativeAir(3, 8, 180, 0)) < 0, 'fast tailwind pushes');
});

test('drag, rolling and gravity against hand calculation', () => {
  const f = forces(10, P, { ...C, grade: 0.05 });
  const th = Math.atan(0.05);
  close(f.aero, 0.5 * 1.2 * 0.32 * 100, 1e-9);
  close(f.roll, 0.004 * 80 * G * Math.cos(th), 1e-9);
  close(f.grav, 80 * G * Math.sin(th), 1e-9);
  close(effectiveMass(80, 0.8, 1, 1), 81.8, 1e-9);
});

test('power and speed solvers are inverses', () => {
  for (const [w, grade] of [[100, 0], [250, 0.08], [400, -0.03]]) {
    const c = { ...C, grade };
    close(powerForSpeed(speedForPower(w, P, c), P, c), w, 1e-6);
  }
});

test('RK45 integrates exponential decay accurately', () => {
  let y = [1];
  for (let i = 0; i < 10; i++) y = rk45Step((t, s) => [-s[0]], i / 10, y, 0.1).y;
  close(y[0], Math.exp(-1), 1e-8);
});

test('long flat ride converges to steady-state speed', () => {
  const r = simulate(straightRoute(20000), P, calm, ride(250));
  close(r.samples.v.at(-1), speedForPower(250, P, C), 1e-3);
  assert.ok(r.summary.balanceError < 1e-3, `energy balance ${r.summary.balanceError}`);
});

test('analytic case: frictionless constant force gives v = sqrt(2 a s)', () => {
  const p = { mass: 80, massEff: 80, cda: 0, crr: 0, eta: 1, maxForce: 80, bearings: false };
  const r = simulate(straightRoute(100), p, calm, ride(100000, { maxSpeed: 100 }));
  close(r.samples.v.at(-1), Math.sqrt(200), 1e-3);
  close(r.summary.time, Math.sqrt(200), 1e-2);
});

test('starting on a steep climb is finite; zero power stalls', () => {
  const up = simulate(straightRoute(500, 0.15), P, calm, ride(250));
  assert.ok(!up.summary.stalled && up.samples.v.every(Number.isFinite));
  assert.ok(up.summary.balanceError < 5e-3);
  assert.ok(simulate(straightRoute(500, 0.05), P, calm, ride(0)).summary.stalled);
});

test('descent respects the braking speed and closes the energy balance', () => {
  const r = simulate(straightRoute(5000, -0.08), P, calm, ride(0, { maxSpeed: 15 }));
  assert.ok(Math.max(...r.samples.v) <= 15 + 1e-9);
  assert.ok(r.summary.energy.brake > 0 && r.summary.balanceError < 5e-3);
});

test('physical ordering: lower CdA and tailwind are faster', () => {
  const route = straightRoute(5000);
  const t = (p, env) => simulate(route, p, env, ride(220)).summary.time;
  const wind = (from) => () => ({ rho: 1.2, windSpeed: 4, windFrom: from, tempC: 20 });
  assert.ok(t({ ...P, cda: 0.28 }, calm) < t(P, calm));
  assert.ok(t(P, wind(180)) < t(P, calm) && t(P, calm) < t(P, wind(0)));
});

test('fixed-speed mode reports the analytic power', () => {
  const r = simulate(straightRoute(1000), P, calm, { mode: 'speed', speed: 10 });
  close(r.summary.avgPower, powerForSpeed(10, P, C), 1e-6);
  close(r.summary.time, 100, 1e-9);
});

test('power plans', () => {
  const g = { type: 'gradient', climbAbove: 0.03, descentBelow: -0.02, climb: 300, flat: 220, descent: 100 };
  assert.deepEqual([planPower(g, 0, 0, 0.05), planPower(g, 0, 0, 0), planPower(g, 0, 0, -0.05)], [300, 220, 100]);
  assert.equal(planPower({ type: 'distance', table: [[0, 200], [2, 300]] }, 2500, 0, 0), 300);
  assert.equal(planPower({ type: 'intervals', work: 60, rest: 30, workPower: 300, restPower: 100 }, 0, 75, 0), 100);
});

test('route parsing: GPX, TCX, CSV', () => {
  const gpx = '<gpx><trk><trkseg><trkpt lat="51" lon="0"><ele>10</ele><time>2026-01-01T10:00:00Z</time></trkpt><trkpt lat="51.01" lon="0"><ele>20</ele></trkpt></trkseg></trk></gpx>';
  assert.equal(parseGPX(gpx).length, 2);
  assert.equal(parseGPX(gpx)[0].ele, 10);
  assert.equal(parseCSV('latitude,longitude,altitude\n51,0,10\n51.01,0,20')[1].ele, 20);
  assert.equal(parseTCX('<Trackpoint><Position><LatitudeDegrees>51</LatitudeDegrees><LongitudeDegrees>1</LongitudeDegrees></Position><AltitudeMeters>5</AltitudeMeters></Trackpoint>')[0].lon, 1);
  close(haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), 111195, 2);
});

test('route processing removes noise and recovers gradient', () => {
  const pts = Array.from({ length: 201 }, (_, i) => ({ lat: 51 + (i * 20) / 111195, lon: 0, ele: 100 + i * 20 * 0.05 }));
  pts[100] = { ...pts[100], ele: 400 };
  pts.splice(50, 0, { ...pts[49] });
  pts.splice(150, 0, { lat: 51.2, lon: 0.2, ele: 0 });
  const r = processRoute(pts);
  assert.equal(r.report.duplicates, 1); assert.equal(r.report.jumps, 1);
  close(r.distance, 4000, 5);
  close(Math.max(...r.grade), 0.05, 0.006); close(Math.min(...r.grade), 0.05, 0.006);
  close(r.ascent, 200, 3);
  assert.equal(parseGPX(toGPX(r)).length, r.lat.length);
  assert.throws(() => processRoute([{ lat: 1, lon: 1 }]));
});

test('weather interpolates wind as a vector across north', () => {
  const mk = (s, dir) => ({ s, ele: 0, times: [0, 3600], temperature_2m: [10, 20], relative_humidity_2m: [50, 50], surface_pressure: [1000, 1000],
    precipitation: [0, 0], cloud_cover: [0, 0], wind_speed_10m: [5, 5], wind_direction_10m: [dir, dir], wind_gusts_10m: [8, 8] });
  const w = weatherAt([mk(0, 350), mk(1000, 10)], 500, 1800);
  assert.ok(w.windFrom < 1 || w.windFrom > 359, `got ${w.windFrom}`);
  close(w.tempC, 15, 1e-9);
});

test('position model: ordering and plausible ranges', () => {
  const rider = { height: 1.8, mass: 75, shoulderWidth: 0.42 };
  const cda = Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, estimateAero(skeletonFromAngles(1.8, p), rider, {}, p.armSpacing).cda]));
  assert.ok(cda.upright > cda.hoods && cda.hoods > cda.drops && cda.drops > cda.aero && cda.aero > cda.tt, JSON.stringify(cda));
  assert.ok(cda.upright < 0.46 && cda.tt > 0.2, JSON.stringify(cda));
  close(jointAngles(skeletonFromAngles(1.8, PRESETS.drops)).torso, 27, 1e-6);
  close(jointAngles(skeletonFromAngles(1.8, PRESETS.drops)).elbow, 140, 1e-6);
});

test('demo route simulates, and uncertainty is ordered and repeatable', async () => {
  const route = processRoute(demoPoints());
  const env = constantEnvironment({ mode: 'manual', tempC: 15, pressureHpa: 1013, humidity: 60, windSpeed: 4, windFrom: 270, windFactor: 0.65 }, route.ele[0]);
  const base = { route, params: { ...P, crr: estimateCrr({}) }, env, ride: ride(220) };
  const r = simulate(base.route, base.params, env, base.ride);
  assert.ok(r.summary.balanceError < 2e-3, `balance ${r.summary.balanceError}`);
  const a = await monteCarlo(base, { runs: 30 }), b = await monteCarlo(base, { runs: 30 });
  assert.deepEqual(a.times, b.times);
  assert.ok(a.p5 < a.p50 && a.p50 < a.p95);
  const s = sensitivity(base);
  assert.ok(s[0].swing >= s.at(-1).swing);
});
