import test from 'node:test';
import assert from 'node:assert/strict';
import { blockFlow, removeShake, toGrey } from '../src/engine/flow.js';

const texture = (x, y) => 128 + 50 * Math.sin(x / 3.1 + Math.sin(y / 5)) + 40 * Math.sin(y / 2.7 + x / 11) + 20 * Math.sin((x + y) / 7);
const image = (shift = () => [0, 0], w = 160, h = 128, f = texture) => {
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [dx, dy] = shift(x, y); data[y * w + x] = f(x - dx, y - dy); }
  return { data, w, h };
};
const interior = (v) => v.valid && v.x > 16 && v.x < 144 && v.y > 16 && v.y < 112;
const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];

test('measures sub-pixel and several-pixel shifts', () => {
  for (const [sx, sy] of [[0.25, -0.15], [3, 2]]) {
    const v = blockFlow(image(), image(() => [sx, sy])).filter(interior);
    assert.ok(v.length > 20);
    assert.ok(Math.abs(median(v.map((p) => p.dx)) - sx) < 0.08, `dx ${median(v.map((p) => p.dx))} vs ${sx}`);
    assert.ok(Math.abs(median(v.map((p) => p.dy)) - sy) < 0.08);
  }
});

test('finds a locally moving patch and reports stillness elsewhere', () => {
  const v = blockFlow(image(), image((x) => (x < 64 ? [1.5, 0] : [0, 0]))).filter(interior);
  assert.ok(median(v.filter((p) => p.x < 48).map((p) => p.dx)) > 1.2);
  assert.ok(Math.abs(median(v.filter((p) => p.x > 96).map((p) => p.dx))) < 0.05);
});

test('blank areas are invalid, shake is removed, greyscale uses luminance', () => {
  const flat = image(undefined, 64, 64, () => 100);
  assert.ok(blockFlow(flat, flat).every((p) => !p.valid));
  const shaken = removeShake(blockFlow(image(), image(() => [2, 1]))).filter(interior);
  assert.ok(median(shaken.map((p) => Math.hypot(p.dx, p.dy))) < 0.1);
  assert.ok(Math.abs(toGrey(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1).data[0] - 255) < 0.01);
});
