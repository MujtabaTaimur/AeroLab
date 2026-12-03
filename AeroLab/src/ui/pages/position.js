import { h, s, card, tile, table, badge, fmt } from '../dom.js';
import { state, save } from '../store.js';
import { numberField, selectField, slider, grid, set } from '../forms.js';
import { aeroOf, equipmentOf } from '../model.js';
import { PRESETS, HELMETS, CLOTHING, WHEELSETS, skeletonFromAngles, estimateAero, CDA_UNCERTAINTY } from '../../engine/aero.js';
import { rerender } from '../app.js';
import { detectPose } from '../pose.js';

const BODY = ['head', 'shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'toe'];
const BIKE = ['rearHub', 'frontHub', 'bb', 'saddle', 'handlebar'];
const NAMES = { head: 'Head', shoulder: 'Shoulder', elbow: 'Elbow', wrist: 'Wrist', hip: 'Hip', knee: 'Knee', ankle: 'Ankle', toe: 'Foot', rearHub: 'Rear hub', frontHub: 'Front hub', bb: 'Bottom bracket', saddle: 'Saddle', handlebar: 'Handlebar' };
const BONES = [['head', 'shoulder'], ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'toe']];

let photo = null;
let stream = null;

function figure(k) {
  const X = (p) => 200 + p.x * 170, Y = (p) => 250 - p.y * 170;
  const R = 0.334;
  return s('svg', { viewBox: '0 0 420 320', class: 'figure', role: 'img', 'aria-label': 'Side view of the modelled posture' },
    [-0.41, 0.58].map((x) => s('circle', { cx: X({ x }), cy: Y({ y: 0.07 }), r: R * 170, class: 'wheel' })),
    BONES.map(([a, b]) => s('line', { x1: X(k[a]), y1: Y(k[a]), x2: X(k[b]), y2: Y(k[b]), class: 'bone' })),
    s('circle', { cx: X(k.head), cy: Y(k.head), r: 17, class: 'headshape' }),
    Object.values(k).map((p) => s('circle', { cx: X(p), cy: Y(p), r: 4, class: 'joint' })));
}

export function toMetres(points, wheelbase) {
  const r = points.rearHub, f = points.frontHub;
  const px = Math.hypot(f.x - r.x, f.y - r.y);
  if (px < 10) throw new Error('Place the two wheel hubs apart to set the scale.');
  const dir = f.x >= r.x ? 1 : -1;
  const ux = (f.x - r.x) / px, uy = (f.y - r.y) / px;
  const scale = wheelbase / px;
  return Object.fromEntries(Object.entries(points).map(([k, p]) => {
    const dx = p.x - points.bb.x, dy = p.y - points.bb.y;
    return [k, { x: (dx * ux + dy * uy) * scale, y: dir * (dx * uy - dy * ux) * scale }];
  }));
}

function startPhoto(source, w, h_) {
  const k = Math.min(1, 1000 / Math.max(w, h_));
  const c = h('canvas', { width: Math.round(w * k), height: Math.round(h_ * k) });
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  const at = (x, y) => ({ x: x * c.width, y: y * c.height });
  photo = {
    url: c.toDataURL('image/jpeg', 0.8), w: c.width, h: c.height, wheelbase: 0.99, armSpacing: 1,
    points: { head: at(.66, .2), shoulder: at(.57, .29), elbow: at(.65, .42), wrist: at(.72, .48), hip: at(.38, .4), knee: at(.52, .56), ankle: at(.45, .74), toe: at(.52, .77),
      rearHub: at(.24, .72), frontHub: at(.78, .72), bb: at(.45, .72), saddle: at(.39, .43), handlebar: at(.72, .47) },
  };
  rerender();
}

function stopCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }
window.addEventListener('hashchange', stopCamera);

function captureControls() {
  const video = h('video', { playsinline: true, muted: true, controls: true, hidden: true });
  const grab = h('button', { hidden: true, onclick: () => { if (video.videoWidth) { startPhotoFrom(); } } }, 'Use this frame');
  const startPhotoFrom = () => { const w = video.videoWidth, hh = video.videoHeight; startPhoto(video, w, hh); stopCamera(); };
  const msg = h('p', { class: 'muted' }, 'Side view, camera level at hip height, as far away as practical. Use the same crank position in every photo you compare. Pause a video there, then use that frame.');
  const file = (accept, onfile, label) => h('label', { class: 'button' }, label, h('input', { type: 'file', accept, hidden: true, onchange: (e) => e.target.files[0] && onfile(e.target.files[0]) }));
  return h('div', {},
    h('div', { class: 'row' },
      file('image/*', (f) => { const img = new Image(); img.onload = () => { startPhoto(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(img.src); }; img.onerror = () => { msg.textContent = 'That image could not be read.'; }; img.src = URL.createObjectURL(f); }, 'Upload photo'),
      file('video/*', (f) => { stopCamera(); video.srcObject = null; video.src = URL.createObjectURL(f); video.hidden = grab.hidden = false; }, 'Upload video'),
      h('button', { onclick: async () => {
        try { stopCamera(); stream = await navigator.mediaDevices.getUserMedia({ video: true }); video.removeAttribute('src'); video.srcObject = stream; video.hidden = grab.hidden = false; await video.play(); }
        catch { msg.textContent = 'Camera unavailable or permission refused. Upload a photo instead.'; }
      } }, 'Use webcam'), grab),
    video, msg);
}

function editor() {
  const svg = s('svg', { viewBox: `0 0 ${photo.w} ${photo.h}`, class: 'photo' });
  const results = h('div');
  const r = Math.max(photo.w, photo.h) / 110;
  const nodes = {};
  const bones = BONES.map(() => s('line', { class: 'bone overlay' }));
  svg.append(s('image', { href: photo.url, width: photo.w, height: photo.h }), ...bones);
  const place = () => {
    for (const [k, g] of Object.entries(nodes)) g.setAttribute('transform', `translate(${photo.points[k].x},${photo.points[k].y})`);
    BONES.forEach(([a, b], i) => { const p = photo.points[a], q = photo.points[b]; for (const [n, v] of [['x1', p.x], ['y1', p.y], ['x2', q.x], ['y2', q.y]]) bones[i].setAttribute(n, v); });
  };
  let drag = null;
  for (const k of [...BODY, ...BIKE]) {
    nodes[k] = s('g', { class: `handle ${BIKE.includes(k) ? 'bike' : ''}` }, s('circle', { r }), s('text', { x: r * 1.3, y: r * 0.4, 'font-size': r * 1.7 }, NAMES[k]));
    nodes[k].addEventListener('pointerdown', (e) => { drag = k; svg.setPointerCapture(e.pointerId); e.preventDefault(); });
    svg.append(nodes[k]);
  }
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const box = svg.getBoundingClientRect();
    photo.points[drag] = { x: Math.max(0, Math.min(photo.w, ((e.clientX - box.left) / box.width) * photo.w)), y: Math.max(0, Math.min(photo.h, ((e.clientY - box.top) / box.height) * photo.h)) };
    place(); analyse();
  });
  svg.addEventListener('pointerup', () => { drag = null; });

  let latest = null;
  function analyse() {
    try {
      const m = toMetres(photo.points, photo.wheelbase);
      const body = Object.fromEntries(BODY.map((k) => [k, m[k]]));
      latest = { body, all: m, a: estimateAero(body, state.rider, equipmentOf(state), photo.armSpacing) };
      const { a } = latest, ang = a.angles;
      results.replaceChildren(
        h('div', { class: 'tiles' }, tile('Frontal area', fmt(a.area, 3), 'm²', 'Estimated'), tile('Cd', fmt(a.cd, 2), '', 'Assumed'), tile('CdA', fmt(a.cda, 3), `m² ± ${fmt(a.sigma, 3)}`, 'Estimated')),
        table(['Angle', 'Degrees'], [['Torso to horizontal', fmt(ang.torso)], ['Hip', fmt(ang.hip)], ['Shoulder', fmt(ang.shoulder)], ['Elbow', fmt(ang.elbow)], ['Forearm to horizontal', fmt(ang.forearm)], ['Knee', fmt(ang.knee)], ['Ankle', fmt(ang.ankle)], ['Neck to horizontal', fmt(ang.neck)]]),
        table(['Landmark', 'Forward of bottom bracket (cm)', 'Above bottom bracket (cm)'], [...BODY, 'saddle', 'handlebar'].map((k) => [NAMES[k], fmt(m[k].x * 100, 0), fmt(m[k].y * 100, 0)])),
        h('p', { class: 'muted' }, `Torso length ${fmt(Math.hypot(m.shoulder.x - m.hip.x, m.shoulder.y - m.hip.y) * 100, 0)} cm. Angles assume the photo is a true side view; perspective and lens distortion are not corrected.`));
    } catch (err) { latest = null; results.replaceChildren(h('p', { class: 'error' }, err.message)); }
  }
  place(); analyse();

  const status = h('div', { role: 'status' });
  const current = photo;
  const detect = h('button', { onclick: async () => {
    detect.disabled = true;
    status.replaceChildren(h('p', { class: 'muted' }, 'Detecting… the first run loads the model.'));
    try {
      const found = await detectPose(current.url, current.w, current.h);
      if (photo !== current) return;
      Object.assign(current.points, found.points);
      for (const k of BODY) nodes[k].classList.toggle('low', found.low.includes(k));
      place(); analyse();
      status.replaceChildren(
        h('p', { class: 'muted' }, `Body points placed from the ${found.side} side. Check each one: they are estimates, and the bicycle points (wheel hubs, bottom bracket, saddle, handlebar) are still yours to place.`),
        found.low.length ? h('p', { class: 'error' }, `Uncertain, outlined on the photo: ${found.low.map((k) => NAMES[k]).join(', ')}.`) : '',
        ...found.warnings.map((w) => h('p', { class: 'error' }, w)));
    } catch (err) { status.replaceChildren(h('p', { class: 'error' }, `${err.message} You can still place the markers by hand.`)); }
    detect.disabled = false;
  } }, 'Detect body points');

  const name = h('input', { type: 'text', placeholder: 'e.g. Drops, 12 March', 'aria-label': 'Profile name' });
  return h('div', {},
    h('p', { class: 'muted' }, 'Detect the body points automatically or drag each marker onto the matching point. Detection runs on this device. The Head marker belongs on the ear.'),
    h('div', { class: 'row' }, detect), status,
    svg,
    grid(
      slider('Wheelbase (sets the scale)', photo.wheelbase * 1000, { min: 900, max: 1200, step: 5, unit: 'mm', oninput: (v) => { photo.wheelbase = v / 1000; analyse(); } }),
      slider('Arm spacing / shoulder width', photo.armSpacing, { min: 0.3, max: 1.3, step: 0.05, digits: 2, oninput: (v) => { photo.armSpacing = v; analyse(); } })),
    results,
    h('div', { class: 'row' }, name, h('button', { onclick: () => {
      if (!latest) return;
      const id = `p${Date.now()}`;
      state.positions.push({ id, name: name.value.trim() || `Position ${state.positions.length + 1}`, landmarks: latest.body, armSpacing: photo.armSpacing, photo: photo.url });
      state.position.source = 'profile'; state.position.profileId = id; save(); rerender();
    } }, 'Save as profile and use it'), h('button', { class: 'link', onclick: () => { photo = null; rerender(); } }, 'Discard photo')));
}

export function positionPage() {
  const eq = equipmentOf(state);
  const holder = h('div'), numbers = h('div', { class: 'tiles' });
  const update = () => {
    const k = skeletonFromAngles(state.rider.height, state.position.pose);
    const a = estimateAero(k, state.rider, eq, state.position.pose.armSpacing);
    holder.replaceChildren(figure(k));
    numbers.replaceChildren(tile('Frontal area', fmt(a.area, 3), 'm²', 'Estimated'), tile('Cd', fmt(a.cd, 2), '', 'Assumed'), tile('CdA', fmt(a.cda, 3), `m² ± ${fmt(a.sigma, 3)}`, 'Estimated'));
  };
  const pose = state.position.pose;
  const sl = (label, key, min, max, step = 1, unit = '°') => slider(label, pose[key], { min, max, step, unit, digits: step < 1 ? 2 : 0, oninput: (v) => { pose[key] = v; if (state.position.source !== 'manual') state.position.source = 'estimate'; save(); update(); activeLine(); } });
  const active = h('p');
  function activeLine() {
    const a = aeroOf();
    active.replaceChildren('Simulations use CdA ', h('b', {}, `${fmt(a.cda, 3)} m²`), ` · ${a.label} `, badge(a.kind));
  }
  update(); activeLine();

  const profiles = state.positions.map((p) => ({ p, a: estimateAero(p.landmarks, state.rider, eq, p.armSpacing) }));
  const presetRows = Object.entries(PRESETS).map(([key, pr]) => ({ key, pr, a: estimateAero(skeletonFromAngles(state.rider.height, pr), state.rider, eq, pr.armSpacing) }));

  return [
    card('Active aerodynamic input', active,
      grid(
        selectField('CdA source', 'position.source', { estimate: 'Estimate from posture sliders', profile: 'Saved photo profile', manual: 'My own measured CdA', ...(state.position.fit ? { fitted: 'Fitted from a ride' } : {}) },
          ['manual', 'fitted'].includes(state.position.source) ? 'Posture and equipment choices do not change this value' : null),
        state.position.source === 'manual' && numberField('Measured CdA', 'position.manualCda', { min: 0.12, max: 0.8, step: 0.001, unit: 'm²', hint: 'Wind tunnel or field test' }),
        state.position.source === 'profile' && selectField('Profile', 'position.profileId', Object.fromEntries([['', 'Choose…'], ...state.positions.map((p) => [p.id, p.name])])))),
    card('Posture model',
      h('div', { class: 'split' }, holder, h('div', {},
        selectField('Start from', 'position.preset', PRESETS, null, (v) => { state.position.pose = { ...PRESETS[v] }; state.position.source = 'estimate'; }),
        sl('Torso angle', 'torso', 5, 70), sl('Torso–upper-arm angle', 'upperArm', 40, 110), sl('Elbow angle', 'elbow', 70, 180),
        sl('Head angle', 'head', -10, 45), sl('Arm spacing / shoulder width', 'armSpacing', 0.3, 1.3, 0.05, ''))),
      numbers),
    card('Equipment (adjustable assumptions, not product data)', grid(
      selectField('Helmet', 'position.helmet', HELMETS), selectField('Clothing', 'position.clothing', CLOTHING), selectField('Wheels', 'position.wheels', WHEELSETS),
      numberField('Bottles', 'position.bottles', { min: 0, max: 6, step: 1 }),
      numberField('Other ΔCdA', 'position.extra', { min: -0.05, max: 0.1, step: 0.001, unit: 'm²', hint: 'Bags, lights, bars' }),
      numberField('Yaw sensitivity k', 'position.yawK', { min: -0.5, max: 2, step: 0.05, hint: 'CdA(β)=CdA(1+k·sin²β). 0 = none' }))),
    card('Camera, photo or video analysis', photo ? editor() : captureControls()),
    card('Compare positions',
      table(['Position', 'Torso °', 'Frontal area m²', 'CdA m² (estimate)', ''], [
        ...presetRows.map(({ key, pr, a }) => [`${pr.label} (preset)`, fmt(a.angles.torso, 0), fmt(a.area, 3), `${fmt(a.cda, 3)} ± ${fmt(a.sigma, 3)}`,
          h('button', { class: 'link', onclick: () => { state.position.preset = key; state.position.pose = { ...pr }; set('position.source', 'estimate'); } }, 'Use')]),
        ...profiles.map(({ p, a }) => [p.name, fmt(a.angles.torso, 0), fmt(a.area, 3), `${fmt(a.cda, 3)} ± ${fmt(a.sigma, 3)}`,
          h('span', {}, h('button', { class: 'link', onclick: () => { state.position.profileId = p.id; set('position.source', 'profile'); } }, 'Use'), ' ',
            h('button', { class: 'link', onclick: () => { if (!confirm(`Delete profile “${p.name}” and its photo?`)) return; state.positions = state.positions.filter((x) => x.id !== p.id); if (state.position.profileId === p.id) state.position.source = 'estimate'; save(); rerender(); } }, 'Delete'))]),
      ]),
      profiles.length > 0 && h('div', { class: 'thumbs' }, profiles.map(({ p, a }) => h('figure', {}, p.photo && h('img', { src: p.photo, alt: p.name }), h('figcaption', {}, `${p.name}: CdA ${fmt(a.cda, 3)} m²`)))),
      h('p', { class: 'muted' }, `Limits: one side view cannot see body width, depth, back curvature, leg separation or airflow. The ±${CDA_UNCERTAINTY * 100} % band is an assumed uncertainty, not a validated one. Small differences between positions are not resolved reliably.`)),
  ];
}
