import { state } from './store.js';
import { estimateCrr, drivetrainEfficiency, effectiveMass } from '../engine/resistance.js';
import { estimateAero, skeletonFromAngles, CDA_UNCERTAINTY } from '../engine/aero.js';
import { processRoute } from '../engine/route.js';
import { constantEnvironment, apiEnvironment } from '../engine/weather.js';
import { simulate } from '../engine/simulate.js';

export const equipmentOf = (st) => ({ helmet: st.position.helmet, clothing: st.position.clothing, wheels: st.position.wheels, frame: st.bike.frame, bottles: +st.position.bottles, extra: +st.position.extra });

export function aeroOf(st = state) {
  const p = st.position;
  if (p.source === 'manual') return { cda: +p.manualCda, kind: 'Measured', sigma: +p.manualCda * 0.03, label: 'User-entered CdA' };
  if (p.source === 'fitted' && p.fit) return { cda: p.fit.cda, kind: 'Estimated', sigma: p.fit.sigma, label: `Fitted from ride: ${p.fit.name}` };
  if (p.source === 'profile') {
    const prof = st.positions.find((x) => x.id === p.profileId);
    if (prof) {
      const a = estimateAero(prof.landmarks, st.rider, equipmentOf(st), prof.armSpacing);
      return { ...a, kind: 'Estimated', label: `Photo profile: ${prof.name}` };
    }
  }
  const a = estimateAero(skeletonFromAngles(st.rider.height, p.pose), st.rider, equipmentOf(st), p.pose.armSpacing);
  return { ...a, kind: 'Estimated', label: 'Geometric model from posture' };
}

export const totalMass = (st) => +st.rider.mass + +st.bike.bikeMass + +st.bike.gearMass;

export function paramsOf(st = state) {
  const mass = totalMass(st);
  const override = Number(st.tyres.crrOverride);
  const aero = aeroOf(st);
  return {
    mass,
    massEff: effectiveMass(mass, +st.bike.frontWheel, +st.bike.rearWheel),
    cda: aero.cda,
    cdaSigma: aero.sigma ?? aero.cda * CDA_UNCERTAINTY,
    crr: override > 0 ? override : estimateCrr(st.tyres),
    crrAt: override > 0 ? undefined : (tC) => estimateCrr(st.tyres, tC),
    eta: drivetrainEfficiency(st.drive),
    yawK: +st.position.yawK,
    maxForce: +st.ride.maxForce,
  };
}

export function rideOf(st = state) {
  const r = st.ride;
  if (r.mode === 'speed') return { mode: 'speed', speed: r.speedKmh / 3.6 };
  const plan = {
    constant: { type: 'constant', power: +r.power },
    gradient: { type: 'gradient', climb: +r.climb, flat: +r.flat, descent: +r.descent, climbAbove: r.climbAbove / 100, descentBelow: r.descentBelow / 100 },
    intervals: { type: 'intervals', work: Math.max(1, +r.work), rest: Math.max(0, +r.rest), workPower: +r.workPower, restPower: +r.restPower },
    distance: {
      type: 'distance',
      table: r.table.split('\n').map((l) => l.split(',').map(Number)).filter((x) => x.length === 2 && x.every(Number.isFinite)).sort((a, b) => a[0] - b[0]),
    },
  }[r.planType];
  return { mode: 'power', plan, maxSpeed: r.maxKmh / 3.6, startSpeed: 0 };
}

let routeCache = { key: null, value: null };
export function currentRoute() {
  const raw = state.routeRaw;
  if (!raw) return null;
  const key = `${raw.id}|${state.routeCfg.method}|${state.routeCfg.sigma}`;
  if (routeCache.key !== key) {
    routeCache = { key, value: processRoute(raw.points, { name: raw.name, method: state.routeCfg.method, sigma: +state.routeCfg.sigma }) };
  }
  return routeCache.value;
}

export const weatherIsLive = (st = state) => st.weather.mode === 'api' && state.apiWeather && state.apiWeather.routeId === state.routeRaw?.id;

export function envOf(st, route) {
  if (weatherIsLive(st)) return apiEnvironment(state.apiWeather.series, state.apiWeather.startUnix, +st.weather.windFactor);
  const w = st.weather.mode === 'api' ? { ...st.weather, mode: 'manual' } : st.weather;
  return constantEnvironment(w, route.ele[0]);
}

const cache = new Map();
export function runSim(st = state) {
  const route = currentRoute();
  if (!route) return null;
  const key = JSON.stringify([state.routeRaw.id, state.routeCfg, st.rider, st.bike, st.tyres, st.drive, st.position, st.ride, st.weather,
    weatherIsLive(st) ? state.apiWeather.fetched : null, st.positions?.length]);
  if (!cache.has(key)) {
    if (cache.size > 30) cache.clear();
    const params = paramsOf(st), env = envOf(st, route), ride = rideOf(st);
    cache.set(key, { route, params, env, ride, ...simulate(route, params, env, ride) });
  }
  return cache.get(key);
}

export const snapshot = () => structuredClone({
  rider: state.rider, bike: state.bike, tyres: state.tyres, drive: state.drive, position: state.position, ride: state.ride, weather: state.weather,
});
export const scenarioState = (sc) => ({ ...sc.config, positions: state.positions });
