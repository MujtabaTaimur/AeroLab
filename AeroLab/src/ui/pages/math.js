import { h, card, tile, table, fmt, hms } from '../dom.js';
import { walkthrough } from './walkthrough.js';
import { slider, grid } from '../forms.js';
import { paramsOf } from '../model.js';
import { state } from '../store.js';
import { forces } from '../../engine/resistance.js';
import { speedForPower, powerForSpeed, simulate } from '../../engine/simulate.js';
import { straightRoute } from '../../engine/route.js';
import { lineChart } from '../charts.js';

let box = null;

function sandbox() {
  const p = paramsOf();
  box ??= { cda: p.cda, wind: 0, windFrom: 0, rho: 1.225, riderMass: +state.rider.mass, bikeMass: +state.bike.bikeMass, grade: 0, power: +state.ride.power, crr: p.crr, speed: 35, km: 40 };
  const out = h('div');
  function update() {
    const extra = +state.bike.gearMass;
    const mass = box.riderMass + box.bikeMass + extra;
    const q = { ...p, cda: box.cda, crr: box.crr, crrAt: undefined, mass, massEff: mass + (p.massEff - p.mass) };
    const c = { grade: box.grade / 100, rho: box.rho, windSpeed: box.wind, windFrom: box.windFrom, heading: 0 };
    const v = box.speed / 3.6, F = forces(v, q, c), solved = speedForPower(box.power, q, c);
    const kmh = Array.from({ length: 56 }, (_, i) => i + 5);
    const parts = kmh.map((k) => forces(k / 3.6, q, c));
    const wheel = (get) => kmh.map((k, i) => (get(parts[i]) * k) / 3.6);
    const run = simulate(straightRoute(1500, box.grade / 100, 0), q, () => ({ rho: box.rho, windSpeed: box.wind, windFrom: box.windFrom, tempC: 20 }), { mode: 'power', plan: { type: 'constant', power: box.power }, maxSpeed: 40, startSpeed: 0 });
    const end = run.samples.t.findIndex((t) => t > 120);
    const n = end < 0 ? run.samples.t.length : end;
    out.replaceChildren(
      h('div', { class: 'tiles' },
        tile(`Drag at ${box.speed} km/h`, fmt(F.aero), 'N'), tile('Total resistance', fmt(F.total), 'N'), tile('Rider power needed', fmt(powerForSpeed(v, q, c), 0), 'W'),
        tile(`Steady speed at ${box.power} W`, fmt(solved * 3.6), 'km/h'), tile(`Time for ${box.km} km (steady)`, solved > 0.1 ? hms((box.km * 1000) / solved) : '–'),
        tile('Relative air speed / yaw', `${fmt(F.air.speed)} m/s / ${fmt(F.air.yaw)}°`)),
      lineChart({ title: 'Wheel power against speed', unit: 'W', exportable: false, xLabel: 'speed, km/h', digits: 0, series: [
        { name: 'Total', color: 'var(--series-1)', xs: kmh, ys: wheel((f) => f.total) }, { name: 'Aerodynamic', color: 'var(--series-2)', xs: kmh, ys: wheel((f) => f.aero) },
        { name: 'Rolling', color: 'var(--series-3)', xs: kmh, ys: wheel((f) => f.roll) }, { name: 'Gravity', color: 'var(--series-4)', xs: kmh, ys: wheel((f) => f.grav) }] }),
      lineChart({ title: 'Solution of the differential equation from rest', unit: 'km/h', exportable: false, xLabel: 'time, s', series: [
        { name: 'v(t), RK45', color: 'var(--series-1)', xs: run.samples.t.slice(0, n), ys: run.samples.v.slice(0, n).map((x) => x * 3.6) },
        { name: 'Steady state', color: 'var(--series-2)', dash: '5 3', xs: [0, run.samples.t[n - 1]], ys: [solved * 3.6, solved * 3.6] }] }),
      h('p', { class: 'muted' }, 'The second chart covers at most the first 120 s or 1.5 km. The curve approaches the steady-state root, with a time constant set by effective mass and the slope of the resistance curve.'));
  }
  const sl = (label, key, min, max, step, unit, digits) => slider(label, box[key], { min, max, step, unit, digits, oninput: (v) => { box[key] = v; update(); } });
  const el = card('Interactive model',
    grid(sl('CdA', 'cda', 0.18, 0.6, 0.005, 'm²', 3), sl('Wind at rider', 'wind', 0, 15, 0.5, 'm/s', 1), sl('Wind from (0 = headwind)', 'windFrom', 0, 360, 5, '°'),
      sl('Air density', 'rho', 0.9, 1.35, 0.005, 'kg/m³', 3), sl('Rider mass', 'riderMass', 40, 130, 1, 'kg'), sl('Bicycle mass', 'bikeMass', 5, 25, 0.5, 'kg', 1),
      sl('Gradient', 'grade', -10, 15, 0.5, '%', 1), sl('Rider power', 'power', 0, 600, 5, 'W'), sl('Crr', 'crr', 0.002, 0.015, 0.0002, '', 4),
      sl('Evaluation speed', 'speed', 5, 60, 1, 'km/h'), sl('Distance', 'km', 1, 180, 1, 'km')), out);
  update();
  return el;
}

const MARTIN = 'Martin et al. (1998), J. Applied Biomechanics 14:276–291';
const WILSON = 'Wilson, Bicycling Science (MIT Press)';
const T = (title, eq, vars, physics, assume, limits, code, links, ref) => ({ title, eq, vars, physics, assume, limits, code, links, ref });

const TOPICS = [
  T('Aerodynamic drag', 'F_a = ½ · ρ · CdA(β) · |v_rel| · v_x', [['F_a', 'drag resolved along travel', 'N'], ['ρ', 'air density', 'kg/m³'], ['CdA', 'drag area', 'm²'], ['v_rel', 'air velocity relative to rider', 'm/s'], ['v_x', 'component of v_rel along travel', 'm/s']],
    'Pressure drag from the wake dominates. Magnitude is ½ρCdA|v_rel|², directed along the relative wind; multiplying by cos β = v_x/|v_rel| gives the part along the road. With no crosswind this is the familiar ½ρCdA·v².', 'Drag vector is parallel to the relative wind. CdA does not depend on speed.', 'Real bikes produce side force and CdA varies with yaw and Reynolds number. Drafting and passing traffic are ignored.', 'engine/wind.js: dragAlong', 'Uses ρ from air density and v_rel from relative wind; enters the equation of motion.', MARTIN),
  T('CdA and frontal area', 'CdA = C_d · A + Σ ΔCdA_equipment ;  A = A_torso + A_head + A_arms + A_legs + A_bike', [['C_d', 'drag coefficient', '–'], ['A', 'projected frontal area', 'm²']],
    'Each segment’s vertical extent in side view times a width gives its projected area. C_d is estimated as 0.585 + 0.0033·torso° + 0.05·(arm spacing − 0.5).', 'Segment widths scale with build. The C_d expression is a heuristic chosen to give typical published CdA ranges; it is not fitted to measurements.', 'Roughly ±12 % (assumed). Cannot see back shape, shrugging or flow interaction. Power-meter field tests or a wind tunnel are far better.', 'engine/aero.js: frontalArea, estimateAero', 'CdA scales aerodynamic force linearly.', 'Segment lengths: Winter, Biomechanics and Motor Control of Human Movement. Methods review: Debraux et al. (2011), Sports Biomechanics 10:197–218.'),
  T('Air density (moist air)', 'ρ = (p − e)/(R_d·T) + e/(R_v·T) ;  e = RH · 611.21·exp[(18.678 − t/234.5)·t/(257.14 + t)]', [['p', 'station pressure', 'Pa'], ['e', 'water-vapour pressure', 'Pa'], ['T', 'temperature', 'K'], ['t', 'temperature', '°C'], ['RH', 'relative humidity', '0–1'], ['R_d, R_v', '287.058, 461.495', 'J/(kg·K)']],
    'Ideal-gas mixture. Water vapour is lighter than dry air, so humid air is slightly less dense. Pressure at altitude follows p = p₀·exp(−g·Δh/(R_d·T)).', 'Ideal gas; one temperature over the height difference.', 'Small errors compared with CdA uncertainty.', 'engine/atmosphere.js', 'Scales drag directly: 1 % in ρ is 1 % in drag.', 'Buck (1981), J. Applied Meteorology 20:1527–1532.'),
  T('Relative wind, crosswind and yaw', 'v_x = v + w·cos(φ − ψ) ;  v_y = w·sin(φ − ψ) ;  β = atan2(v_y, v_x) ;  CdA(β) = CdA₀·(1 + k·sin²β)', [['w', 'wind speed at rider height', 'm/s'], ['φ', 'direction the wind comes from', 'degrees'], ['ψ', 'heading of travel', 'degrees'], ['β', 'yaw angle', 'degrees'], ['k', 'yaw sensitivity', '–']],
    'A crosswind raises |v_rel| and so raises the along-road drag even though it is sideways. A fast tailwind makes v_x negative and pushes the rider.', 'Wind at rider height = factor × 10 m wind. Heading comes from the GPS track.', 'k defaults to 0 because no yaw data is available for your setup; some wheels and frames reduce CdA at yaw. Gusts are not simulated.', 'engine/wind.js: relativeAir, cdaAtYaw', 'Feeds drag. Wind errors often matter as much as CdA errors.', MARTIN),
  T('Rolling resistance', 'F_rr = C_rr · m · g · cos θ', [['C_rr', 'rolling coefficient', '–'], ['m', 'total mass', 'kg'], ['g', '9.80665', 'm/s²'], ['θ', 'road angle, atan(gradient)', 'rad']],
    'Energy lost to tyre and tube deformation and surface vibration. C_rr = tyre base × surface × (6/pressure)^0.3 × (28/width)^0.2 × temperature factor × wet factor.', 'Independent of speed. All multipliers are adjustable estimates.', 'Real rough surfaces have an optimum pressure above which resistance rises; this power law does not capture it. Enter your own measured C_rr when you have one.', 'engine/resistance.js: estimateCrr', 'Adds to total resistance; dominates over drag at low speed.', WILSON),
  T('Gravity and gradient', 'F_g = m · g · sin θ ;  gradient = Δelevation / Δdistance', [['F_g', 'gravity along the road', 'N']],
    'Positive uphill, negative downhill. Gradient is a central difference of the processed elevation on a ~10 m grid.', 'Distance is horizontal GPS distance, which differs negligibly from road length at normal gradients.', 'Elevation error is amplified by differencing; bridges and tunnels are often wrong. Gradients are limited to ±25 %.', 'engine/route.js: processRoute', 'Dominant term on climbs, where mass matters more than CdA.', MARTIN),
  T('GPS processing and elevation smoothing', 'd = 2R·asin√(sin²(Δφ/2) + cos φ₁ cos φ₂ sin²(Δλ/2)) ;  h̃(s) = Σ h(s_j)·G(s − s_j) / Σ G,  G(x) = exp(−x²/2σ²)', [['R', 'Earth radius 6 371 008.8', 'm'], ['σ', 'smoothing length', 'm']],
    'Duplicates (<0.5 m) and out-and-back jumps are removed, isolated elevation spikes replaced, the track resampled by distance and smoothed with a Gaussian whose window stays symmetric at the ends.', 'Straight lines between points; real features shorter than σ are not important.', 'Smoothing lowers short steep peaks and total ascent. Compare against the raw option. External terrain data is not used.', 'engine/route.js', 'Sets gradient and heading, hence gravity and relative wind.', 'Haversine formula (standard).'),
  T('Drivetrain efficiency', 'P_wheel = η · P_rider', [['η', 'efficiency', '–'], ['P_rider', 'power at the pedals', 'W']],
    'Chain friction, pulleys and bearings take a few percent.', 'η is constant over the ride; set by chain condition, cross-chaining and chainring count.', 'In reality η varies with load and gear. Check where your power meter measures: a hub meter already excludes these losses.', 'engine/resistance.js: drivetrainEfficiency', 'Divides every required rider power.', MARTIN),
  T('Bearing losses', 'F_b = 0.091 + 0.0087·v', [['v', 'ground speed', 'm/s']], 'Wheel bearing friction, a very small term.', 'Typical road wheel bearings.', 'Not specific to your hubs.', 'engine/resistance.js: bearingForce', 'Adds to total resistance.', MARTIN),
  T('Power and energy', 'P_rider = (F_total + m_eff·a)·v / η ;  E = ∫ P_rider dt', [['E', 'mechanical work by rider', 'J']],
    'Mechanical work is not food energy: human gross efficiency is roughly 20–25 %, so metabolic cost is several times larger.', 'No physiological or fatigue model: the rider delivers whatever the plan says.', 'Long efforts at unrealistic power are not prevented. Heart rate is not used.', 'engine/simulate.js', 'Energy states give the accuracy check below.', MARTIN),
  T('Acceleration and rotational inertia', 'm_eff = m + (I_f + I_r)/r² ,  I ≈ 0.85·m_wheel·r²', [['m_eff', 'effective mass', 'kg'], ['I', 'wheel moment of inertia', 'kg·m²'], ['r', 'wheel radius', 'm']],
    'Wheels store translational and rotational kinetic energy, so they count nearly twice when accelerating. m_eff affects acceleration only, never gravity or rolling.', 'Rim-weighted wheels; cranks and chain neglected.', 'The 0.85 shape factor is approximate; the effect is small.', 'engine/resistance.js: effectiveMass', 'Denominator of the equation of motion.', WILSON),
  T('Longitudinal dynamics: the differential equation', 'ds/dt = v ;   m_eff·dv/dt = min(η·P/v, F_max) − F_total(s, v, t)', [['s', 'distance', 'm'], ['F_max', 'largest drive force at the wheel', 'N'], ['F_total', 'F_a + F_rr + F_g + F_b', 'N']],
    'Constant power implies force P/v, unbounded as v → 0. A rider cannot push infinitely hard, so the force is capped: at rest a = (F_max − F)/m_eff, finite. Speed cannot become negative; above the braking limit the surplus power goes into the brakes. Linearised about steady speed v*, small disturbances decay as exp(−t/τ) with τ = m_eff / (η·P/v*² + dF/dv).', 'Bicycle as a point mass on a one-dimensional path.', 'No cornering, balance, gear changes or pedal-stroke variation.', 'engine/simulate.js: simulate', 'Combines every force model above.', MARTIN),
  T('Numerical integration', 'y_{n+1} = y_n + h·Σ b_i k_i ;  error = |y⁽⁵⁾ − y⁽⁴⁾| ;  h_new = 0.9·h·(tol/error)^{1/5}', [['h', 'time step', 's'], ['k_i', 'stage derivatives', '–']],
    'Dormand–Prince 5(4) with adaptive step. Energies are integrated alongside, so η·E_rider = E_aero + E_roll + E_bearing + E_grav + E_brake + ΔKE can be checked after every run.', 'Smooth forces between route grid points.', 'Switching at the force cap and braking limit lowers local order; the step controller compensates. Fixed-speed mode is quasi-steady, evaluated per route step.', 'engine/simulate.js: rk45Step', 'Solves the equation of motion.', 'Dormand & Prince (1980), J. Computational and Applied Mathematics 6:19–26.'),
  T('Weather interpolation', 'x(s,t) = bilinear in distance and time ;  wind interpolated as (w·sin φ, w·cos φ)', [['x', 'any weather variable', '–']],
    'Interpolating vector components avoids averaging 350° and 10° to 180°. Weather is looked up at the time the simulated rider reaches each point.', 'Six route samples and hourly values represent the ride.', 'Local terrain effects are missing.', 'engine/weather.js: weatherAt', 'Sets ρ and wind for each step.', 'Open-Meteo API documentation, open-meteo.com.'),
  T('CdA estimation from ride data', 'η·∫P dt − ΔKE − m·g·Δh − E_bearing = CdA·∫q_x ds + C_rr·∫m·g ds ;   q_x = ½ρ·|v_rel|·v_x·(1 + k·sin²β)', [['ΔKE', '½·m_eff·(v_end² − v_start²)', 'J'], ['Δh', 'height change over a window', 'm'], ['q_x', 'drag per unit CdA', 'N/m²']],
    'Energy balance over 20–60 s windows, so acceleration is never differentiated. Linear in CdA and C_rr: solved by weighted least squares with Huber down-weighting, optionally with a Gaussian prior on C_rr (the Bayesian posterior mean). Virtual elevation inverts the same balance for height (Chung method).', 'Known mass, wind and power calibration; one position; no braking or drafting.', 'CdA and C_rr are strongly correlated unless speed varies widely. The reported range adds re-fits with perturbed inputs to the statistical error; unlisted errors are not covered.', 'engine/calibrate.js: fitRide, validateFit', 'Reverses the equation of motion; the result can replace the posture estimate.', 'R. Chung, “Estimating CdA with a power meter” (virtual elevation method); Martin et al. (2006), Medicine & Science in Sports & Exercise 38:592–597.'),
  T('Uncertainty propagation', 'T⁽ⁿ⁾ = simulate(x + σ∘z⁽ⁿ⁾), z ~ N(0,1) ;  report 5th, 50th, 95th percentiles', [['σ', 'assumed input standard deviations', '–']],
    'Monte Carlo pushes input spread through the whole nonlinear model.', 'Independent Gaussian errors, each constant for a whole ride.', 'Correlated errors, time-varying wind and model error are not included.', 'engine/uncertainty.js: monteCarlo', 'Wraps the simulator.', 'Standard Monte Carlo method.'),
  T('Sensitivity analysis', 'S_i = |T(x_i + σ_i) − T(x_i − σ_i)|', [['S_i', 'finish-time swing from input i', 's']],
    'One input at a time, ranked. A quick analytical guide on flat still road: P ∝ CdA·v³, so at fixed power Δv/v ≈ −⅓·ΔCdA/CdA when drag dominates.', 'Local behaviour around current inputs.', 'Misses interactions between inputs.', 'engine/uncertainty.js: sensitivity', 'Shows which measurement to improve first.', 'Standard one-at-a-time method.'),
];

export function mathPage() {
  return [
    ...walkthrough(),
    sandbox(),
    card('Reference: each part of the model',
      h('p', { class: 'muted' }, 'Assumptions and limits for every term. Check the cited sources before quoting them.'),
      ...TOPICS.map((t) => h('details', { class: 'card' }, h('summary', {}, t.title),
        h('div', { class: 'equation' }, t.eq),
        table(['Symbol', 'Meaning', 'SI unit'], t.vars),
        [['Physics', t.physics], ['Assumptions', t.assume], ['Limitations', t.limits], ['In the code', `src/${t.code}`], ['Interacts with', t.links], ['Reference', t.ref]]
          .map(([k, v]) => h('p', {}, h('b', {}, `${k}. `), v))))),
    card('Not modelled', h('p', {}, 'Drafting, cornering and braking for bends, road camber, fatigue and physiology, gusts and side-force effects.')),
  ];
}
