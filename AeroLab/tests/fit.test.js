import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFIT, fitCrc } from '../src/engine/fit.js';
import { parseRouteFile, processRoute } from '../src/engine/route.js';
import { parseRide, prepareRide, fitRide, syntheticRide } from '../src/engine/calibrate.js';
import { makeFit } from './make-fit.js';

const T0 = 1795000000;
const pts = [
  { t: T0, lat: 51.5, lon: -1.25, ele: 101.4, dist: 0, speed: 8.25, power: 230 },
  { t: T0 + 1, lat: 51.5001, lon: -1.25, ele: 101.6, dist: 11.12, speed: 8.5, power: null },
  { t: T0 + 2, lat: null, lon: null, ele: null, dist: 22.2, speed: 8.4, power: 0 },
];
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `expected ${b}, got ${a}`);

test('CRC matches the published check value for this polynomial (CRC-16/ARC)', () => {
  assert.equal(fitCrc(new TextEncoder().encode('123456789')), 0xbb3d);
});

test('decodes scaling, signs, missing values, both byte orders and developer fields', () => {
  for (const options of [{}, { bigEndian: true }, { developer: true }]) {
    const { points, warnings } = parseFIT(makeFit(pts, options));
    assert.deepEqual(warnings, []);
    assert.equal(points.length, 3);
    near(points[0].lat, 51.5, 1e-6); near(points[0].lon, -1.25, 1e-6); near(points[0].ele, 101.4, 0.11);
    near(points[1].dist, 11.12, 0.005); near(points[0].speed, 8.25, 1e-9);
    assert.equal(points[0].t, T0);
    assert.deepEqual([points[0].power, points[1].power, points[2].power], [230, null, 0]);
    assert.deepEqual([points[2].lat, points[2].ele], [null, null]);
  }
});

test('compressed timestamps roll over correctly', () => {
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const base = 1000 * 32 + 30;
  const body = [0x40, 0, 0, 20, 0, 2, 253, 4, 0x86, 7, 2, 0x84, 0x41, 0, 0, 20, 0, 1, 7, 2, 0x84,
    0, ...u32(base), 100, 0, 0x80 | (1 << 5) | 31, 101, 0, 0x80 | (1 << 5) | 2, 102, 0];
  const all = [12, 0x20, 0, 0, ...u32(body.length), 46, 70, 73, 84, ...body];
  const crc = fitCrc(all);
  const { points, warnings } = parseFIT(new Uint8Array([...all, crc & 255, crc >> 8]));
  assert.deepEqual(warnings, []);
  assert.deepEqual(points.map((p) => p.t - points[0].t), [0, 1, 4]);
  assert.deepEqual(points.map((p) => p.power), [100, 101, 102]);
});

test('damaged, truncated, chained and non-FIT input', () => {
  const good = makeFit(pts);
  const bad = good.slice(); bad[bad.length - 1] ^= 0xff;
  assert.match(parseFIT(bad).warnings[0], /checksum/);
  const cut = parseFIT(good.slice(0, good.length - 15));
  assert.equal(cut.points.length, 2); assert.match(cut.warnings[0], /cut short/);
  assert.equal(parseFIT(new Uint8Array([...good, ...good])).points.length, 6);
  assert.throws(() => parseFIT(new TextEncoder().encode('<gpx></gpx> not fit')), /not a FIT/);
  assert.throws(() => parseFIT(makeFit([])), /no ride records/);
});

test('FIT works for both route import and CdA fitting', () => {
  const synthetic = syntheticRide({ noise: false }).map((p) => ({ ...p, t: p.t + T0 }));
  const file = makeFit(synthetic).buffer;
  const route = processRoute(parseRouteFile('ride.FIT', file));
  near(route.distance, 24000, 100);
  const ride = prepareRide(parseRide('ride.fit', file));
  const fit = fitRide(ride, { mass: 85, massEff: 87, eta: 0.972 }, () => ({ rho: 1.2, windSpeed: 0, windFrom: 0 }), { prior: { mean: 0.0045, sd: 0 } });
  near(fit.cda, 0.3, 0.006);
  assert.equal(ride.startUnix, T0);
});
