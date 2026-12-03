import { h, s, card, fmt } from '../dom.js';
import { paramsOf } from '../model.js';
import { forces, G } from '../../engine/resistance.js';
import { speedForPower } from '../../engine/simulate.js';
import { state } from '../store.js';

const math = (body) => {
  const el = h('div', { class: 'math' });
  el.innerHTML = `<math display="block">${body}</math>`;
  return el;
};
const sub = (a, b) => `<msub><mi>${a}</mi><mi mathvariant="normal">${b}</mi></msub>`;
const frac = (a, b) => `<mfrac><mrow>${a}</mrow><mrow>${b}</mrow></mfrac>`;
const op = (x) => `<mo>${x}</mo>`;
const mi = (x) => `<mi>${x}</mi>`;
const sq = (x) => `<msup>${x}<mn>2</mn></msup>`;
const half = '<mfrac><mn>1</mn><mn>2</mn></mfrac>';
const CdA = '<mi>C</mi><mi>d</mi><mi>A</mi>';

function diagram() {
  const arrow = (x1, y1, x2, y2, label, tx, ty) => {
    const a = Math.atan2(y2 - y1, x2 - x1);
    const wing = (d) => `${x2 - 10 * Math.cos(a + d)},${y2 - 10 * Math.sin(a + d)}`;
    return [s('line', { class: 'force', x1, y1, x2, y2 }), s('polygon', { class: 'head', points: `${x2},${y2} ${wing(0.4)} ${wing(-0.4)}` }), s('text', { x: tx, y: ty }, label)];
  };
  return s('svg', { class: 'diagram', viewBox: '0 0 520 230', role: 'img', 'aria-label': 'Forces on a rider: drive forwards; drag and rolling resistance backwards; weight downwards' },
    s('line', { x1: 40, y1: 190, x2: 480, y2: 190 }),
    s('circle', { cx: 200, cy: 150, r: 40 }), s('circle', { cx: 320, cy: 150, r: 40 }),
    s('path', { d: 'M200 150 L245 100 L300 105 L320 150 M245 100 L262 150 L200 150 M262 150 L300 105' }),
    s('path', { d: 'M245 100 Q265 60 305 68 L300 105' }), s('circle', { cx: 322, cy: 55, r: 14 }),
    arrow(370, 120, 460, 120, 'drive, ηP/v', 385, 110),
    arrow(170, 90, 70, 90, 'drag, Fa', 80, 80),
    arrow(190, 205, 100, 205, 'rolling, Frr', 100, 222),
    arrow(262, 110, 262, 215, 'weight, mg', 272, 222));
}

export function walkthrough() {
  const p = paramsOf(), power = +state.ride.power;
  const rho = 1.225, v = 35 / 3.6, flat = { grade: 0, rho, windSpeed: 0, windFrom: 0, heading: 0 };
  const F = forces(v, p, flat);
  const need = (F.total * v) / p.eta;
  const vp = speedForPower(power, p, flat);
  const Fp = forces(vp, p, flat);
  const working = (...lines) => h('div', { class: 'working' }, ...lines.map((x) => h('div', {}, x)));
  const step = (title, ...kids) => h('section', { class: 'card prose' }, h('h2', {}, title), ...kids);

  return [
    h('p', { class: 'lead' }, 'The whole simulator comes from one idea: the force you drive the bike with, minus the forces holding it back, equals mass times acceleration. The worked numbers below use your current setup.'),
    card(null, diagram()),
    step('1. What holds you back',
      h('p', {}, 'Aerodynamic drag grows with the square of the speed of the air past you. CdA, the drag area, combines your size and how cleanly air flows around you.'),
      math(`${sub('F', 'a')}${op('=')}${half}${mi('ρ')}<mspace width="0.2em"/>${CdA}<mspace width="0.2em"/>${sq(mi('v'))}`),
      h('p', {}, 'Rolling resistance and gravity depend on weight, not speed. θ is the slope angle.'),
      math(`${sub('F', 'rr')}${op('=')}${sub('C', 'rr')}${mi('m')}${mi('g')}${mi('cos')}${mi('θ')}<mspace width="2em"/>${sub('F', 'g')}${op('=')}${mi('m')}${mi('g')}${mi('sin')}${mi('θ')}`),
      h('p', {}, 'At 35 km/h (9.72 m/s) on a flat road in still air:'),
      working(
        `Drag = ½ × ${rho} × ${fmt(p.cda, 3)} × ${fmt(v, 2)}² = ${fmt(F.aero)} N`,
        `Rolling = ${fmt(p.crr, 4)} × ${fmt(p.mass)} × ${G.toFixed(2)} = ${fmt(F.roll)} N`,
        `Wheel bearings = ${fmt(F.bearing, 2)} N`,
        `Total = ${fmt(F.total)} N, of which drag is ${fmt((100 * F.aero) / F.total, 0)} %`)),
    step('2. The power you need',
      h('p', {}, 'Power is force times speed. The chain loses a little, so you must produce more than reaches the wheel. η is the drivetrain efficiency.'),
      math(`${mi('P')}${op('=')}${frac(`${sub('F', 'total')}<mspace width="0.2em"/>${mi('v')}`, mi('η'))}`),
      working(`P = ${fmt(F.total)} × ${fmt(v, 2)} / ${fmt(p.eta, 3)} = ${fmt(need, 0)} W`),
      h('p', {}, 'Because drag goes with v², drag power goes with v³. Doubling your speed in still air takes about eight times the power to beat drag.')),
    step('3. The speed you get from a given power',
      h('p', {}, 'Running step 2 backwards means solving for v, which sits inside the forces as well. There is no tidy formula for it here, so the program narrows down the answer by repeatedly halving an interval (bisection).'),
      math(`${mi('η')}${mi('P')}${op('−')}${sub('F', 'total')}${op('(')}${mi('v')}${op(')')}<mspace width="0.2em"/>${mi('v')}${op('=')}<mn>0</mn>`),
      working(`At ${power} W: v = ${fmt(vp, 2)} m/s = ${fmt(vp * 3.6)} km/h`, `Check: ${fmt(Fp.total)} N × ${fmt(vp, 2)} m/s / ${fmt(p.eta, 3)} = ${fmt((Fp.total * vp) / p.eta, 0)} W`)),
    step('4. Riding a whole route',
      h('p', {}, 'On a real route the slope and wind keep changing and you are rarely at a steady speed. The program solves Newton’s second law forwards in time.'),
      math(`${sub('m', 'eff')}${frac(`${mi('d')}${mi('v')}`, `${mi('d')}${mi('t')}`)}${op('=')}${frac(`${mi('η')}${mi('P')}`, mi('v'))}${op('−')}${sub('F', 'total')}<mspace width="2em"/>${frac(`${mi('d')}${mi('s')}`, `${mi('d')}${mi('t')}`)}${op('=')}${mi('v')}`),
      h('p', {}, `The effective mass (${fmt(p.massEff)} kg for you, against ${fmt(p.mass)} kg of actual mass) allows for spinning up the wheels. The drive force is capped, because ηP/v would be infinite at a standstill. The steps are taken with a Runge–Kutta method (Dormand–Prince 5(4)) that shortens them when things change quickly.`)),
    step('5. Wind',
      h('p', {}, 'Drag depends on the air speed past you, not your speed over the road. A wind w from direction φ, while you head towards ψ, gives:'),
      math(`${sub('v', 'x')}${op('=')}${mi('v')}${op('+')}${mi('w')}${mi('cos')}${op('(')}${mi('φ')}${op('−')}${mi('ψ')}${op(')')}<mspace width="2em"/>${sub('v', 'y')}${op('=')}${mi('w')}${mi('sin')}${op('(')}${mi('φ')}${op('−')}${mi('ψ')}${op(')')}`),
      h('p', {}, 'A headwind adds to your speed and a tailwind subtracts. A crosswind also raises drag, by increasing the total air speed.')),
    step('6. Finding your CdA from a ride',
      h('p', {}, 'With a power meter the problem reverses: the energy you put in is known, so what drag took can be worked out. Over each short window:'),
      math(`${mi('η')}<mo>∫</mo>${mi('P')}${mi('d')}${mi('t')}${op('−')}${mi('Δ')}${sub('E', 'k')}${op('−')}${mi('m')}${mi('g')}${mi('Δ')}${mi('h')}${op('−')}${sub('E', 'bearing')}${op('=')}${CdA}<mo>∫</mo>${mi('q')}${mi('d')}${mi('s')}${op('+')}${sub('C', 'rr')}<mo>∫</mo>${mi('m')}${mi('g')}${mi('d')}${mi('s')}`),
      h('p', {}, 'Here q is the drag per square metre of CdA. Everything except CdA and Crr is measured or entered, and each window gives one straight-line equation in those two unknowns. A weighted least-squares fit finds the values that best satisfy all the windows, giving less weight to windows that disagree badly, such as those with braking.')),
    step('7. How sure can you be?',
      h('p', {}, 'No input is exact. For route predictions the program repeats the simulation many times with inputs varied at random, and reports the spread. For a fitted CdA it refits with each input nudged by its assumed error and combines the changes as the root of the sum of squares:'),
      math(`${mi('σ')}${op('=')}<msqrt><mrow><munder><mo>∑</mo><mi>i</mi></munder><msubsup><mi>σ</mi><mi>i</mi><mn>2</mn></msubsup></mrow></msqrt>`),
      h('p', {}, 'Neither method covers errors in the model itself. Only comparison with real measurements can show those.')),
  ];
}
