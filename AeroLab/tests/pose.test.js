import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPose } from '../src/engine/pose.js';

const person = (nearRight = false) => {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.2 }));
  const set = (i, x, y, v) => { lm[i] = { x, y, visibility: v }; };
  const [near, far] = nearRight ? [1, 0] : [0, 1];
  [[7, 0.7, 0.2], [11, 0.6, 0.3], [13, 0.65, 0.45], [15, 0.75, 0.5], [23, 0.4, 0.45], [25, 0.52, 0.6], [27, 0.45, 0.78], [31, 0.52, 0.8]].forEach(([i, x, y]) => {
    set(i + near, x, y, 0.95); set(i + far, x + 0.01, y, 0.3);
  });
  return lm;
};

test('picks the camera-facing side and scales to pixels', () => {
  const a = mapPose(person(), 1000, 800);
  assert.equal(a.side, 'left');
  assert.deepEqual(a.points.shoulder, { x: 600, y: 240 });
  assert.deepEqual(a.points.head, { x: 700, y: 160 });
  assert.deepEqual(a.low, []); assert.deepEqual(a.warnings, []);
  assert.equal(mapPose(person(true), 1000, 800).side, 'right');
});

test('flags uncertain points, off-image points and non-side views', () => {
  const lm = person();
  lm[15] = { x: 1.2, y: 0.5, visibility: 0.9 };
  lm[27].visibility = 0.1;
  const r = mapPose(lm, 1000, 800);
  assert.deepEqual(r.low.sort(), ['ankle', 'wrist']);
  assert.equal(r.points.wrist.x, 1000);
  lm[12] = { x: 0.9, y: 0.3, visibility: 0.3 };
  assert.match(mapPose(lm, 1000, 800).warnings[0], /side view/);
  assert.throws(() => mapPose(undefined, 10, 10), /No person/);
});
