import { simulate } from './simulate.js';

export const DEFAULT_SIGMA = {
  cda: { label: 'CdA', sigma: 0.08, unit: '%', rel: true },
  crr: { label: 'Rolling resistance', sigma: 0.15, unit: '%', rel: true },
  power: { label: 'Rider power', sigma: 0.03, unit: '%', rel: true },
  mass: { label: 'Total mass', sigma: 0.01, unit: '%', rel: true },
  eta: { label: 'Drivetrain efficiency', sigma: 0.008, unit: '%', rel: true },
  windSpeed: { label: 'Wind speed', sigma: 0.3, unit: '%', rel: true },
  windFrom: { label: 'Wind direction', sigma: 25, unit: '°', rel: false },
  grade: { label: 'Gradient / elevation', sigma: 0.08, unit: '%', rel: true },
};

export function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rnd) => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());

const scalePlan = (plan, k) => ({
  ...plan,
  ...Object.fromEntries(['power', 'climb', 'flat', 'descent', 'workPower', 'restPower'].filter((x) => x in plan).map((x) => [x, plan[x] * k])),
  ...(plan.table ? { table: plan.table.map(([d, w]) => [d, w * k]) } : {}),
});

export function perturbedTime(base, z, sig = DEFAULT_SIGMA) {
  const { route, params, env, ride } = base;
  const rel = (k) => Math.max(0.05, 1 + (z[k] || 0) * sig[k].sigma);
  const p = {
    ...params,
    cda: params.cda * rel('cda'),
    mass: params.mass * rel('mass'),
    massEff: params.massEff + params.mass * (rel('mass') - 1),
    eta: Math.min(0.995, params.eta * rel('eta')),
    crr: params.crr * rel('crr'),
    crrAt: params.crrAt && ((t) => params.crrAt(t) * rel('crr')),
  };
  const dDir = (z.windFrom || 0) * sig.windFrom.sigma;
  const e = (s, t, ele) => {
    const w = env(s, t, ele);
    return { ...w, windSpeed: w.windSpeed * rel('windSpeed'), windFrom: w.windFrom + dDir };
  };
  const r = z.grade ? { ...route, grade: route.grade.map((g) => g * rel('grade')) } : route;
  const rd = ride.mode === 'power' ? { ...ride, plan: scalePlan(ride.plan, rel('power')) } : ride;
  const { summary } = simulate(r, p, e, rd, { tol: 1e-3, maxDt: 5 });
  return summary.stalled ? Infinity : summary.time;
}

export const percentile = (sorted, q) => {
  const x = q * (sorted.length - 1), i = Math.floor(x);
  return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (x - i);
};

export async function monteCarlo(base, { runs = 200, seed = 1, sig = DEFAULT_SIGMA, onProgress } = {}) {
  const rnd = mulberry32(seed), times = [];
  for (let i = 0; i < runs; i++) {
    const z = Object.fromEntries(Object.keys(sig).map((k) => [k, gauss(rnd)]));
    times.push(perturbedTime(base, z, sig));
    if (i % 10 === 9) { onProgress?.((i + 1) / runs); await new Promise((r) => setTimeout(r)); }
  }
  const finished = times.filter(Number.isFinite).sort((a, b) => a - b);
  const stalled = times.length - finished.length;
  if (!finished.length) throw new Error('Every perturbed ride stalled before the finish.');
  times.length = 0; times.push(...finished);
  return {
    times, stalled, mean: times.reduce((a, b) => a + b, 0) / times.length,
    p5: percentile(times, 0.05), p50: percentile(times, 0.5), p95: percentile(times, 0.95),
  };
}

export function sensitivity(base, sig = DEFAULT_SIGMA) {
  return Object.keys(sig).map((k) => {
    const low = perturbedTime(base, { [k]: -1 }, sig), high = perturbedTime(base, { [k]: 1 }, sig);
    return { key: k, label: sig[k].label, low, high, swing: Number.isFinite(high - low) ? Math.abs(high - low) : 0 };
  }).sort((a, b) => b.swing - a.swing);
}
