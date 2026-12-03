const EPOCH = 631065600;
const CRC = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];

export function fitCrc(bytes) {
  let crc = 0;
  for (const b of bytes) {
    let tmp = CRC[crc & 0xf];
    crc = ((crc >> 4) & 0x0fff) ^ tmp ^ CRC[b & 0xf];
    tmp = CRC[crc & 0xf];
    crc = ((crc >> 4) & 0x0fff) ^ tmp ^ CRC[(b >> 4) & 0xf];
  }
  return crc;
}

function readInt(view, at, size, signed, little) {
  if (size === 1) { const v = signed ? view.getInt8(at) : view.getUint8(at); return v === (signed ? 0x7f : 0xff) ? null : v; }
  if (size === 2) { const v = signed ? view.getInt16(at, little) : view.getUint16(at, little); return v === (signed ? 0x7fff : 0xffff) ? null : v; }
  if (size === 4) { const v = signed ? view.getInt32(at, little) : view.getUint32(at, little); return v === (signed ? 0x7fffffff : 0xffffffff) ? null : v; }
  return null;
}

export function parseFIT(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const points = [], warnings = new Set();
  const isHeader = (at) => bytes.length - at >= 12 && (bytes[at] === 12 || bytes[at] === 14) && String.fromCharCode(...bytes.subarray(at + 8, at + 12)) === '.FIT';
  if (!isHeader(0)) throw new Error('This is not a FIT file.');

  for (let start = 0; isHeader(start);) {
    const headerSize = bytes[start];
    const declaredEnd = start + headerSize + view.getUint32(start + 4, true);
    const end = Math.min(declaredEnd, bytes.length);
    if (declaredEnd + 2 > bytes.length) warnings.add('The FIT file is cut short; only the readable part was used.');
    else if (fitCrc(bytes.subarray(start, declaredEnd)) !== view.getUint16(declaredEnd, true)) warnings.add('The FIT file checksum does not match; it may be damaged.');

    const definitions = [];
    let lastTime = null, at = start + headerSize;
    while (at < end) {
      const header = bytes[at++];
      const compressed = (header & 0x80) !== 0;
      if (!compressed && header & 0x40) {
        if (at + 5 > end) break;
        const little = bytes[at + 1] === 0;
        const global = view.getUint16(at + 2, little);
        const count = bytes[at + 4];
        at += 5;
        if (at + count * 3 > end) break;
        const fields = [];
        for (let i = 0; i < count; i++, at += 3) fields.push({ num: bytes[at], size: bytes[at + 1] });
        let developer = 0;
        if (header & 0x20) {
          const n = bytes[at++];
          for (let i = 0; i < n; i++, at += 3) developer += bytes[at + 1];
        }
        definitions[header & 0x0f] = { little, global, fields, size: fields.reduce((s, f) => s + f.size, 0) + developer };
        continue;
      }
      const def = definitions[compressed ? (header >> 5) & 0x3 : header & 0x0f];
      if (!def) throw new Error('The FIT file is corrupt: data appears before its definition.');
      if (at + def.size > end) break;

      const values = {};
      let offset = at;
      for (const f of def.fields) {
        const signed = def.global === 20 && (f.num === 0 || f.num === 1);
        if (f.num === 253 || def.global === 20) values[f.num] = readInt(view, offset, f.size, signed, def.little);
        offset += f.size;
      }
      at += def.size;

      let time = values[253] ?? null;
      if (compressed && lastTime !== null) {
        const low = header & 0x1f;
        time = lastTime - (lastTime % 32) + low + (low < lastTime % 32 ? 32 : 0);
      }
      if (time !== null) lastTime = time;
      if (def.global !== 20 || time === null) continue;

      const semicircle = (v) => (v == null ? null : (v * 180) / 2 ** 31);
      const scaled = (v, scale, shift = 0) => (v == null ? null : v / scale - shift);
      const t = time + EPOCH;
      points.push({
        t, time: new Date(t * 1000).toISOString(), lat: semicircle(values[0]), lon: semicircle(values[1]),
        ele: scaled(values[78] ?? values[2], 5, 500), speed: scaled(values[73] ?? values[6], 1000),
        dist: scaled(values[5], 100), power: values[7] ?? null,
      });
    }
    start = declaredEnd + 2;
  }
  if (!points.length) throw new Error('The FIT file contains no ride records.');
  return { points, warnings: [...warnings] };
}
