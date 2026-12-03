import { fitCrc } from '../src/engine/fit.js';

const FIELDS = [
  [253, 4, 0x86, (p) => p.t - 631065600],
  [0, 4, 0x85, (p) => (p.lat == null ? 0x7fffffff : Math.round((p.lat * 2 ** 31) / 180))],
  [1, 4, 0x85, (p) => (p.lon == null ? 0x7fffffff : Math.round((p.lon * 2 ** 31) / 180))],
  [2, 2, 0x84, (p) => (p.ele == null ? 0xffff : Math.round((p.ele + 500) * 5))],
  [5, 4, 0x86, (p) => (p.dist == null ? 0xffffffff : Math.round(p.dist * 100))],
  [6, 2, 0x84, (p) => (p.speed == null ? 0xffff : Math.round(p.speed * 1000))],
  [7, 2, 0x84, (p) => (p.power == null ? 0xffff : Math.round(p.power))],
];

export function makeFit(points, { bigEndian = false, developer = false } = {}) {
  const le = !bigEndian, body = [];
  const push = (value, size) => {
    const b = new DataView(new ArrayBuffer(size));
    if (size === 1) b.setUint8(0, value);
    else if (size === 2) b.setUint16(0, value, le);
    else b.setUint32(0, value >>> 0, le);
    body.push(...new Uint8Array(b.buffer));
  };
  body.push(developer ? 0x60 : 0x40, 0, bigEndian ? 1 : 0);
  push(20, 2);
  body.push(FIELDS.length);
  for (const [n, size, type] of FIELDS) body.push(n, size, type);
  if (developer) body.push(1, 0, 3, 0);
  for (const p of points) {
    body.push(0);
    for (const [, size, , encode] of FIELDS) push(encode(p), size);
    if (developer) body.push(1, 2, 3);
  }
  const header = [14, 0x20, 0x54, 0x08, body.length & 255, (body.length >> 8) & 255, (body.length >> 16) & 255, (body.length >>> 24) & 255, 46, 70, 73, 84, 0, 0];
  const all = [...header, ...body];
  const crc = fitCrc(all);
  return new Uint8Array([...all, crc & 255, crc >> 8]);
}
