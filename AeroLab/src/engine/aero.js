const RAD = Math.PI / 180;
export const CDA_UNCERTAINTY = 0.12;

export const PRESETS = {
  upright: { label: 'Upright', torso: 58, upperArm: 55, elbow: 165, armSpacing: 1.1, head: 30 },
  hoods: { label: 'Normal road (hoods)', torso: 40, upperArm: 72, elbow: 150, armSpacing: 1.0, head: 22 },
  drops: { label: 'Drops', torso: 27, upperArm: 80, elbow: 140, armSpacing: 0.95, head: 15 },
  aero: { label: 'Aero hoods', torso: 20, upperArm: 82, elbow: 90, armSpacing: 0.85, head: 8 },
  tt: { label: 'Time trial', torso: 12, upperArm: 90, elbow: 90, armSpacing: 0.4, head: 2 },
};
export const HELMETS = {
  road: { label: 'Road helmet', dCdA: 0, area: 1 },
  aeroRoad: { label: 'Aero road helmet', dCdA: -0.006, area: 1 },
  tt: { label: 'TT helmet', dCdA: -0.012, area: 1.08 },
  none: { label: 'No helmet', dCdA: 0.002, area: 0.85 },
};
export const CLOTHING = {
  loose: { label: 'Loose clothing', dCdA: 0.022 },
  jersey: { label: 'Fitted jersey', dCdA: 0 },
  skinsuit: { label: 'Skinsuit', dCdA: -0.01 },
};
export const WHEELSETS = {
  shallow: { label: 'Shallow rims', dCdA: 0 },
  deep: { label: 'Deep section (50-60 mm)', dCdA: -0.006 },
  disc: { label: 'Rear disc + deep front', dCdA: -0.011 },
};
export const FRAMES = {
  round: { label: 'Round-tube road', dCdA: 0.004 },
  aeroRoad: { label: 'Aero road', dCdA: -0.004 },
  tt: { label: 'TT frame', dCdA: -0.01 },
  gravel: { label: 'Gravel / endurance', dCdA: 0.008 },
};

const polar = (from, angleDeg, len) => ({ x: from.x + len * Math.cos(angleDeg * RAD), y: from.y + len * Math.sin(angleDeg * RAD) });

export function skeletonFromAngles(height, pose) {
  const H = height;
  const hip = { x: -0.115 * H, y: 0.38 * H };
  const shoulder = polar(hip, pose.torso, 0.288 * H);
  const head = polar(shoulder, pose.head + 20, 0.13 * H);
  const upperDir = pose.torso - 180 + pose.upperArm;
  const elbow = polar(shoulder, upperDir, 0.186 * H);
  const wrist = polar(elbow, upperDir + (180 - pose.elbow), 0.146 * H);
  const ankle = { x: 0.02 * H, y: -0.04 * H };
  const t = 0.245 * H, s = 0.246 * H;
  const dx = ankle.x - hip.x, dy = ankle.y - hip.y;
  const d = Math.min(Math.hypot(dx, dy), t + s - 1e-6);
  const a = (t * t - s * s + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(t * t - a * a, 0));
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  const knee = { x: hip.x + a * ux - h * uy, y: hip.y + a * uy + h * ux };
  const toe = { x: ankle.x + 0.07 * H, y: ankle.y - 0.015 * H };
  return { head, shoulder, elbow, wrist, hip, knee, ankle, toe };
}

const angleAt = (a, b, c) => {
  const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
  const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
  return Math.acos(Math.max(-1, Math.min(1, cos))) / RAD;
};

export function jointAngles(k) {
  const neck = { x: k.shoulder.x + (k.head.x - k.shoulder.x) * 0.4, y: k.shoulder.y + (k.head.y - k.shoulder.y) * 0.4 };
  return {
    torso: Math.atan2(k.shoulder.y - k.hip.y, Math.abs(k.shoulder.x - k.hip.x)) / RAD,
    hip: angleAt(k.shoulder, k.hip, k.knee),
    shoulder: angleAt(k.hip, k.shoulder, k.elbow),
    elbow: angleAt(k.shoulder, k.elbow, k.wrist),
    knee: angleAt(k.hip, k.knee, k.ankle),
    ankle: angleAt(k.knee, k.ankle, k.toe),
    forearm: Math.atan2(k.wrist.y - k.elbow.y, Math.abs(k.wrist.x - k.elbow.x)) / RAD,
    neck: Math.atan2(neck.y - k.shoulder.y, Math.abs(neck.x - k.shoulder.x)) / RAD,
  };
}

export function frontalArea(k, { height, mass, shoulderWidth, helmet = 'road' }) {
  const build = Math.sqrt((mass / height) / (75 / 1.8));
  const vert = (a, b, min) => Math.max(Math.abs(a.y - b.y), min);
  const torsoLen = Math.hypot(k.shoulder.x - k.hip.x, k.shoulder.y - k.hip.y);
  const theta = Math.atan2(Math.abs(k.shoulder.y - k.hip.y), Math.abs(k.shoulder.x - k.hip.x));
  const torsoH = torsoLen * Math.sin(theta) + 0.22 * build * Math.cos(theta);
  const parts = {
    torso: torsoH * (shoulderWidth * 0.92 * build) * 0.9,
    head: 0.04 * HELMETS[helmet].area * Math.min(1, Math.max(0.45, 0.45 + (k.head.y - k.shoulder.y) / 0.3)),
    arms: 2 * (vert(k.shoulder, k.elbow, 0.08) * 0.08 + vert(k.elbow, k.wrist, 0.07) * 0.065) * build,
    legs: 2 * (vert(k.hip, k.knee, 0.1) * 0.12 * 0.6 + vert(k.knee, k.ankle, 0.1) * 0.095) * build,
    bicycle: 0.09,
  };
  parts.total = Object.values(parts).reduce((a, b) => a + b, 0);
  return parts;
}

export function estimateAero(landmarks, rider, equipment = {}, armSpacing = 1) {
  const eq = { helmet: 'road', clothing: 'jersey', wheels: 'shallow', frame: 'aeroRoad', bottles: 1, extra: 0, ...equipment };
  const area = frontalArea(landmarks, { ...rider, helmet: eq.helmet });
  const angles = jointAngles(landmarks);
  const torso = Math.max(0, Math.min(90, angles.torso));
  const cd = 0.585 + 0.0033 * torso + 0.05 * (armSpacing - 0.5);
  const offsets = HELMETS[eq.helmet].dCdA + CLOTHING[eq.clothing].dCdA + WHEELSETS[eq.wheels].dCdA +
    FRAMES[eq.frame].dCdA + 0.002 * eq.bottles + Number(eq.extra || 0);
  const cda = cd * area.total + offsets;
  return { cda, cd, area: area.total, parts: area, offsets, angles, sigma: cda * CDA_UNCERTAINTY };
}
