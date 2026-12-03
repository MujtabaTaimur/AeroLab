import { PRESETS } from '../engine/aero.js';
const KEY = 'aerolab.v1';

export const defaults = () => ({
  theme: 'light',
  rider: { name: 'Rider', mass: 75, height: 1.78, shoulderWidth: 0.42, ftp: 250, cadence: 90 },
  bike: { bikeMass: 8, gearMass: 2, frontWheel: 1.0, rearWheel: 1.3, frame: 'aeroRoad' },
  tyres: { tyre: 'raceLatex', surface: 'normal', pressureBar: 6, widthMm: 28, wet: false, crrOverride: '', crrSource: 'Measured' },
  drive: { chain: 'clean', crossChain: false, oneBy: false },
  position: {
    source: 'estimate', preset: 'hoods', pose: { ...PRESETS.hoods }, helmet: 'road', clothing: 'jersey', wheels: 'shallow',
    bottles: 1, extra: 0, yawK: 0, manualCda: 0.32, profileId: '',
  },
  positions: [],
  ride: {
    mode: 'power', planType: 'constant', power: 220, climb: 270, flat: 220, descent: 120, climbAbove: 3, descentBelow: -2,
    work: 240, rest: 120, workPower: 280, restPower: 150, table: '0, 200\n10, 240\n20, 270', speedKmh: 30, maxKmh: 65, maxForce: 350,
  },
  weather: { mode: 'manual', tempC: 15, pressureHpa: 1013, humidity: 65, windSpeed: 3, windFrom: 270, windFactor: 0.65, start: '' },
  apiWeather: null,
  routeCfg: { method: 'smoothed', sigma: 40 },
  routeRaw: null,
  scenarios: [],
});

const merge = (base, saved) => {
  if (!saved || typeof saved !== 'object' || Array.isArray(base)) return saved ?? base;
  if (base === null) return saved;
  const out = { ...base };
  for (const k of Object.keys(saved)) out[k] = k in base && base[k] && typeof base[k] === 'object' ? merge(base[k], saved[k]) : saved[k];
  return out;
};

export let state = defaults();
export let storageError = '';
try { state = merge(defaults(), JSON.parse(localStorage.getItem(KEY))) || defaults(); } catch { storageError = 'Saved data could not be read; defaults are shown.'; }

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); storageError = ''; }
  catch { storageError = 'Browser storage is full or blocked. Changes are not being saved; delete photos or export your data.'; }
}
export function replaceState(next) { state = merge(defaults(), next); save(); }
export function wipe() { localStorage.removeItem(KEY); state = defaults(); }
export const storedBytes = () => (localStorage.getItem(KEY) || '').length * 2;
