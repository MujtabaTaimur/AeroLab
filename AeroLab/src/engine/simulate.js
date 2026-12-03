import { forces, G } from './resistance.js';

export function powerForSpeed(v, p, c, a = 0) {
  const wheel = (forces(v, p, c).total + p.massEff * a) * v;
  return wheel > 0 ? wheel / p.eta : wheel;
}

export function speedForPower(power, p, c) {
  const f = (v) => p.eta * power - forces(v, p, c).total * v;
  let lo = 1e-6, hi = 5;
  while (f(hi) > 0 && hi < 200) hi *= 1.5;
  if (f(lo) < 0) return 0;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid; else hi = mid;
  }
  return lo;
}

export function planPower(plan, s, t, grade) {
  switch (plan.type) {
    case 'gradient':
      if (grade > plan.climbAbove) return plan.climb;
      if (grade < plan.descentBelow) return plan.descent;
      return plan.flat;
    case 'intervals': {
      const cycle = plan.work + plan.rest;
      return t % cycle < plan.work ? plan.workPower : plan.restPower;
    }
    case 'distance': {
      let w = plan.table[0]?.[1] ?? 0;
      for (const [km, watts] of plan.table) if (s >= km * 1000) w = watts;
      return w;
    }
    default:
      return plan.power;
  }
}

export function routeAt(route, s) {
  const { ds, grade, heading, ele } = route;
  const n = ele.length;
  const x = Math.min(Math.max(s / ds, 0), n - 1);
  const i = Math.min(Math.floor(x), n - 2);
  const f = x - i;
  return {
    grade: grade[i] + (grade[i + 1] - grade[i]) * f,
    ele: ele[i] + (ele[i + 1] - ele[i]) * f,
    heading: heading[i],
  };
}

const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const A = [
  [], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];

export function rk45Step(f, t, y, h) {
  const k = [f(t, y)];
  let y5;
  for (let i = 1; i < 7; i++) {
    const yi = y.map((v, j) => v + h * A[i].reduce((acc, a, m) => acc + a * k[m][j], 0));
    if (i === 6) y5 = yi;
    k.push(f(t + C[i] * h, yi));
  }
  const y4 = y.map((v, j) => v + h * B4.reduce((acc, b, m) => acc + b * k[m][j], 0));
  return { y: y5, err: y5.map((v, j) => v - y4[j]) };
}

const KEYS = ['t', 's', 'v', 'a', 'power', 'aero', 'roll', 'grav', 'bearing', 'inertia', 'drivetrain',
  'grade', 'ele', 'heading', 'rho', 'wind', 'windFrom', 'headwind', 'crosswind', 'yaw', 'temp', 'energy', 'brake'];
const emptySamples = () => Object.fromEntries(KEYS.map((k) => [k, []]));

export function simulate(route, params, env, ride, opts = {}) {
  const tol = opts.tol ?? 1e-5;
  const maxDt = opts.maxDt ?? 2;
  const L = route.distance;

  const context = (s, t) => {
    const r = routeAt(route, s);
    const e = env(s, t, r.ele);
    const p = params.crrAt ? { ...params, crr: params.crrAt(e.tempC) } : params;
    return { r, e, p, c: { grade: r.grade, heading: r.heading, rho: e.rho, windSpeed: e.windSpeed, windFrom: e.windFrom } };
  };

  const samples = emptySamples();
  const record = (t, s, v, a, power, ctx, F, energy, brakeW) => {
    const row = {
      t, s, v, a, power, aero: F.aero, roll: F.roll, grav: F.grav, bearing: F.bearing,
      inertia: ctx.p.massEff * a, drivetrain: v > 0.1 ? power * (1 - ctx.p.eta) / v : 0,
      grade: ctx.r.grade, ele: ctx.r.ele, heading: ctx.r.heading, rho: ctx.e.rho,
      wind: ctx.e.windSpeed, windFrom: ctx.e.windFrom, headwind: F.air.head, crosswind: F.air.cross,
      yaw: F.air.yaw, temp: ctx.e.tempC, energy, brake: brakeW,
    };
    for (const k of KEYS) samples[k].push(row[k]);
  };

  if (ride.mode === 'speed') return simulateFixedSpeed(route, ride, context, record, samples);

  const vMax = ride.maxSpeed ?? 22;
  const fMax = params.maxForce ?? 350;

  const model = (t, y) => {
    const s = y[0], v = Math.max(y[1], 0);
    const ctx = context(s, t);
    const F = forces(v, ctx.p, ctx.c);
    const power = Math.max(0, planPower(ride.plan, s, t, ctx.r.grade));
    const wheel = ctx.p.eta * power;
    const drive = wheel <= 0 ? 0 : Math.min(wheel / Math.max(v, 1e-9), fMax);
    let net = drive - F.total;
    let brakeW = 0;
    if (v <= 0 && net < 0) net = 0;
    if (v >= vMax - 1e-9 && net > 0) { brakeW = net * v; net = 0; }
    const pedal = drive * v / ctx.p.eta;
    return { ctx, F, power: pedal, brakeW, a: net / ctx.p.massEff };
  };
  const deriv = (t, y) => {
    const m = model(t, y);
    const v = Math.max(y[1], 0);
    return [v, m.a, m.power, m.F.aero * v, m.F.roll * v, m.F.bearing * v, m.F.grav * v, m.brakeW];
  };

  const v0 = Math.min(ride.startSpeed ?? 0, vMax);
  let y = [0, v0, 0, 0, 0, 0, 0, 0];
  let t = 0, h = 0.1, steps = 0, stalled = false, maxV = v0;
  const first = model(0, y);
  record(0, 0, v0, first.a, first.power, first.ctx, first.F, 0, first.brakeW);

  while (y[0] < L - 1e-6) {
    if (++steps > 400000 || t > 7 * 86400) { stalled = true; break; }
    const step = rk45Step(deriv, t, y, h);
    let next = step.y;
    const err = step.err;
    const norm = Math.max(Math.abs(err[0]) / (1 + Math.abs(next[0]) * 1e-3), Math.abs(err[1])) / tol;
    if (norm > 1 && h > 0.005) { h = Math.max(0.005, h * Math.max(0.2, 0.9 * norm ** -0.2)); continue; }
    let dt = h;
    if (next[0] >= L && next[0] > y[0]) {
      dt = h * (L - y[0]) / (next[0] - y[0]);
      for (let k = 0; k < 4; k++) {
        next = rk45Step(deriv, t, y, dt).y;
        dt = Math.max(1e-6, dt - (next[0] - L) / Math.max(next[1], 0.1));
      }
      next = rk45Step(deriv, t, y, dt).y;
      next[0] = L;
    }
    if (next[1] > vMax) {
      next[7] += 0.5 * params.massEff * (next[1] ** 2 - vMax ** 2);
      next[1] = vMax;
    }
    if (next[1] < 0) next[1] = 0;
    t += dt; y = next;
    maxV = Math.max(maxV, y[1]);
    const m = model(t, y);
    record(t, y[0], y[1], m.a, m.power, m.ctx, m.F, y[2], m.brakeW);
    if (y[1] < 0.02 && m.a <= 1e-6) { stalled = true; break; }
    h = Math.min(maxDt, h * Math.min(4, 0.9 * Math.max(norm, 1e-6) ** -0.2));
  }

  const [s, v, ePedal, eAero, eRoll, eBearing, eGrav, eBrake] = y;
  const dKE = 0.5 * params.massEff * (v * v - v0 * v0);
  const eDrive = ePedal * (1 - params.eta);
  const residual = ePedal - eDrive - (eAero + eRoll + eBearing + eGrav + eBrake + dKE);
  return {
    samples,
    summary: {
      mode: 'power', time: t, distance: s, avgSpeed: t > 0 ? s / t : 0, maxSpeed: maxV,
      avgPower: t > 0 ? ePedal / t : 0, stalled, steps,
      energy: { pedal: ePedal, aero: eAero, roll: eRoll, bearing: eBearing, gravity: eGrav, brake: eBrake, kinetic: dKE, drivetrain: eDrive },
      balanceError: Math.abs(residual) / Math.max(ePedal, Math.abs(eGrav), 1),
    },
  };
}

function simulateFixedSpeed(route, ride, context, record, samples) {
  const v = Math.max(ride.speed, 0.5);
  const L = route.distance;
  const ds = Math.min(route.ds, L);
  const e = { pedal: 0, aero: 0, roll: 0, bearing: 0, gravity: 0, brake: 0, kinetic: 0, drivetrain: 0 };
  let maxPower = 0;
  for (let s = 0; s < L - 1e-6; s += ds) {
    const d = Math.min(ds, L - s);
    const mid = s + d / 2;
    const ctx = context(mid, mid / v);
    const F = forces(v, ctx.p, ctx.c);
    const power = Math.max(0, F.total * v / ctx.p.eta);
    const brakeW = Math.max(0, -F.total * v);
    const dt = d / v;
    e.pedal += power * dt; e.aero += F.aero * d; e.roll += F.roll * d; e.bearing += F.bearing * d;
    e.gravity += F.grav * d; e.brake += brakeW * dt; e.drivetrain += power * dt * (1 - ctx.p.eta);
    maxPower = Math.max(maxPower, power);
    record((s + d) / v, s + d, v, 0, power, ctx, F, e.pedal, brakeW);
  }
  const time = L / v;
  const residual = e.pedal - e.drivetrain - (e.aero + e.roll + e.bearing + e.gravity + e.brake);
  return {
    samples,
    summary: {
      mode: 'speed', time, distance: L, avgSpeed: v, maxSpeed: v, avgPower: e.pedal / time, maxPower,
      stalled: false, steps: samples.t.length, energy: e, balanceError: Math.abs(residual) / Math.max(e.pedal, 1),
    },
  };
}

export const crankTorque = (power, cadence) => (cadence > 0 ? power / (cadence * 2 * Math.PI / 60) : 0);
export { G };
