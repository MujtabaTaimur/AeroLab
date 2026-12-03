import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRide, prepareRide, fitRide, validateFit, syntheticRide } from '../src/engine/calibrate.js';

const cfg = { mass: 85, massEff: 87, eta: 0.972, yawK: 0 };
const still = () => ({ rho: 1.2, windSpeed: 0, windFrom: 270 });
const fixed = { mean: 0.0045, sd: 0 };
const within = (a, b, rel, what) => assert.ok(Math.abs(a - b) <= rel * b, `${what}: expected ${b} within ${rel * 100} %, got ${a}`);

test('recovers known CdA from clean data', () => {
  const ride = prepareRide(syntheticRide({ noise: false }));
  const fit = fitRide(ride, cfg, still, { prior: fixed });
  within(fit.cda, 0.3, 0.01, 'CdA');
  const v = validateFit(ride, cfg, still, fit);
  within(v.predictedTime, v.actualTime, 0.01, 'ride time');
  assert.ok(v.speedRmse < 1, `speed rmse ${v.speedRmse}`);
  assert.ok(Math.abs(v.series.eleVirtual.at(-1) - v.series.eleMeas.at(-1)) < 3, 'virtual elevation closes');
});

test('recovers CdA with sensor noise and several random seeds', () => {
  for (const seed of [1, 2, 3]) {
    const fit = fitRide(prepareRide(syntheticRide({ seed })), cfg, still, { prior: fixed });
    within(fit.cda, 0.3, 0.03, `CdA seed ${seed}`);
    assert.ok(Math.abs(fit.cda - 0.3) < 2 * fit.sigma, 'truth inside the 95 % range');
  }
});

test('recovers CdA in known wind; ignoring the wind biases it', () => {
  const ride = prepareRide(syntheticRide({ wind: 3, windFrom: 270 }));
  const right = fitRide(ride, cfg, () => ({ rho: 1.2, windSpeed: 3, windFrom: 270 }), { prior: fixed });
  within(right.cda, 0.3, 0.03, 'with wind');
  const wrong = fitRide(ride, cfg, still, { prior: fixed });
  assert.ok(Math.abs(wrong.cda - 0.3) > Math.abs(right.cda - 0.3));
});

test('fits CdA and Crr together, free or with a prior', () => {
  const ride = prepareRide(syntheticRide({ crr: 0.006, noise: false }));
  const free = fitRide(ride, cfg, still, { prior: { mean: 0.004, sd: Infinity } });
  within(free.cda, 0.3, 0.03, 'CdA free'); within(free.crr, 0.006, 0.08, 'Crr free');
  const prior = fitRide(ride, cfg, still, { prior: { mean: 0.004, sd: 0.001 } });
  assert.ok(prior.crr > 0.004 && prior.crr <= free.crr + 1e-4);
  const tight = fitRide(ride, cfg, still, { prior: { mean: 0.004, sd: 0.00005 } });
  assert.ok(tight.crr > 0.004 && tight.crr < prior.crr, 'a tight prior pulls Crr towards its mean');
});

test('stops and gaps are excluded; bad files are refused', () => {
  const raw = syntheticRide({ noise: false });
  for (let i = 600; i < 700; i++) raw[i] = { ...raw[i], speed: 0, power: 0 };
  const ride = prepareRide(raw.filter((_, i) => i < 1200 || i > 1260));
  assert.ok(ride.segments.length >= 3);
  within(fitRide(ride, cfg, still, { prior: fixed }).cda, 0.3, 0.02, 'CdA with stop');
  assert.throws(() => prepareRide(raw.map((p) => ({ ...p, power: null }))), /power/);
  assert.throws(() => prepareRide(raw.map((p) => ({ ...p, ele: null }))), /elevation/);
  assert.throws(() => prepareRide(raw.slice(0, 10)), /60/);
});

test('reads power from GPX, TCX and CSV', () => {
  const gpx = parseRide('a.gpx', '<trkpt lat="51" lon="0"><ele>5</ele><time>2026-01-01T10:00:00Z</time><extensions><power>212</power><gpxtpx:TrackPointExtension><gpxtpx:speed>8.5</gpxtpx:speed></gpxtpx:TrackPointExtension></extensions></trkpt>');
  assert.equal(gpx[0].power, 212); assert.equal(gpx[0].speed, 8.5);
  const tcx = parseRide('a.tcx', '<Trackpoint><Time>2026-01-01T10:00:00Z</Time><DistanceMeters>12</DistanceMeters><AltitudeMeters>3</AltitudeMeters><Extensions><ns3:TPX><ns3:Speed>9</ns3:Speed><ns3:Watts>250</ns3:Watts></ns3:TPX></Extensions></Trackpoint>');
  assert.deepEqual([tcx[0].power, tcx[0].speed, tcx[0].dist], [250, 9, 12]);
  const csv = parseRide('a.csv', 't_s,s_m,v_mps,power_W,ele_m\n0,0,5,200,10');
  assert.deepEqual([csv[0].t, csv[0].dist, csv[0].speed, csv[0].power, csv[0].ele], [0, 0, 5, 200, 10]);
  assert.equal(parseRide('a.csv', 'seconds,speed_kmh,watts,altitude\n1,36,100,2')[0].speed, 10);
});
