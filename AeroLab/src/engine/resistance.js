import { relativeAir, dragAlong } from './wind.js';
export const G = 9.80665;

export const TYRES = {
  raceTubeless: { label: 'Race, tubeless', crr: 0.0035 },
  raceLatex: { label: 'Race, latex tube', crr: 0.0039 },
  raceButyl: { label: 'Race, butyl tube', crr: 0.0046 },
  training: { label: 'Training / all-season', crr: 0.0056 },
  gravel: { label: 'Gravel', crr: 0.0075 },
};
export const SURFACES = {
  smooth: { label: 'Smooth tarmac', k: 0.9 },
  normal: { label: 'Normal road', k: 1 },
  rough: { label: 'Rough tarmac', k: 1.25 },
  poor: { label: 'Poor surface', k: 1.55 },
  gravel: { label: 'Gravel', k: 2.1 },
};
export const CHAINS = {
  waxed: { label: 'Waxed, new', eta: 0.98 },
  clean: { label: 'Clean, lubricated', eta: 0.972 },
  dirty: { label: 'Dirty or worn', eta: 0.95 },
};

export function estimateCrr({ tyre = 'raceLatex', surface = 'normal', pressureBar = 6, widthMm = 28, wet = false }, tC = 20) {
  const base = TYRES[tyre].crr;
  const kSurface = SURFACES[surface].k;
  const kPressure = Math.pow(6 / Math.max(pressureBar, 1.5), 0.3);
  const kWidth = Math.pow(28 / widthMm, 0.2);
  const kTemp = Math.min(1.25, Math.max(0.85, 1 - 0.006 * (tC - 20)));
  return base * kSurface * kPressure * kWidth * kTemp * (wet ? 1.1 : 1);
}

export function drivetrainEfficiency({ chain = 'clean', crossChain = false, oneBy = false }) {
  return CHAINS[chain].eta - (crossChain ? 0.007 : 0) - (oneBy ? 0.003 : 0);
}

export const effectiveMass = (mass, frontWheelKg, rearWheelKg, k = 0.85) =>
  mass + k * (frontWheelKg + rearWheelKg);

export const bearingForce = (v) => 0.091 + 0.0087 * v;

export function forces(v, p, c) {
  const theta = Math.atan(c.grade || 0);
  const air = relativeAir(v, c.windSpeed || 0, c.windFrom || 0, c.heading || 0);
  const aero = dragAlong(c.rho, p.cda, air, p.yawK || 0);
  const roll = p.crr * p.mass * G * Math.cos(theta);
  const grav = p.mass * G * Math.sin(theta);
  const bearing = p.bearings === false ? 0 : bearingForce(v);
  return { aero, roll, grav, bearing, total: aero + roll + grav + bearing, air };
}
