const SIDES = {
  left: { ear: 7, shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, toe: 31 },
  right: { ear: 8, shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, toe: 32 },
};
export const MIN_VISIBILITY = 0.6;

export function mapPose(lm, width, height) {
  if (!lm || lm.length < 33) throw new Error('No person was found in this picture.');
  const score = (side) => Object.values(SIDES[side]).reduce((s, i) => s + (lm[i].visibility ?? 0), 0);
  const side = score('left') >= score('right') ? 'left' : 'right';
  const points = {}, low = [];
  for (const [name, i] of Object.entries(SIDES[side])) {
    const key = name === 'ear' ? 'head' : name;
    const p = lm[i];
    const outside = p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1;
    points[key] = { x: Math.min(1, Math.max(0, p.x)) * width, y: Math.min(1, Math.max(0, p.y)) * height };
    if (outside || (p.visibility ?? 0) < MIN_VISIBILITY) low.push(key);
  }
  const warnings = [];
  const mid = (a, b) => ({ x: ((lm[a].x + lm[b].x) / 2) * width, y: ((lm[a].y + lm[b].y) / 2) * height });
  const shoulders = mid(11, 12), hips = mid(23, 24);
  const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  const spread = Math.hypot((lm[11].x - lm[12].x) * width, (lm[11].y - lm[12].y) * height);
  if (torso > 0 && spread / torso > 0.45) warnings.push('The shoulders appear far apart, so this may not be a true side view. Angles will be distorted.');
  if (low.length > 3) warnings.push('Many points are uncertain. Check every marker, or use a clearer, uncluttered side photo.');
  return { side, points, low, warnings };
}
