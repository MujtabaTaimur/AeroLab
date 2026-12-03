import { parseFIT } from './fit.js';
const R = 6371008.8;
const RAD = Math.PI / 180;

export function haversine(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function bearing(a, b) {
  const dLon = (b.lon - a.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

const tag = (body, name) => body.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>\\s*([^<]*?)\\s*</`))?.[1];
const num = (s) => (s === undefined || s === null || String(s).trim() === '' ? null : Number(s));

export function parseGPX(text) {
  const pts = [];
  for (const kind of ['trkpt', 'rtept']) {
    const re = new RegExp(`<${kind}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${kind}>)`, 'g');
    let m;
    while ((m = re.exec(text))) {
      const lat = num(m[1].match(/\blat\s*=\s*["']([^"']+)/)?.[1]);
      const lon = num(m[1].match(/\blon\s*=\s*["']([^"']+)/)?.[1]);
      const body = m[2] || '';
      pts.push({ lat, lon, ele: num(tag(body, 'ele')), time: tag(body, 'time') || null });
    }
    if (pts.length) break;
  }
  return pts;
}

export function parseTCX(text) {
  return [...text.matchAll(/<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g)].map(([, b]) => ({
    lat: num(tag(b, 'LatitudeDegrees')), lon: num(tag(b, 'LongitudeDegrees')),
    ele: num(tag(b, 'AltitudeMeters')), time: tag(b, 'Time') || null,
  })).filter((p) => p.lat !== null);
}

export function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase().replace(/"/g, ''));
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iLat = col('lat', 'latitude', 'position_lat'), iLon = col('lon', 'lng', 'long', 'longitude', 'position_long');
  const iEle = col('ele', 'elevation', 'altitude', 'alt'), iTime = col('time', 'timestamp');
  if (iLat < 0 || iLon < 0) throw new Error('CSV needs latitude and longitude columns.');
  return lines.slice(1).map((l) => {
    const c = l.split(sep);
    return { lat: num(c[iLat]), lon: num(c[iLon]), ele: iEle < 0 ? null : num(c[iEle]), time: iTime < 0 ? null : c[iTime] };
  });
}

export function parseRouteFile(name, text) {
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'gpx') return parseGPX(text);
  if (ext === 'tcx') return parseTCX(text);
  if (ext === 'csv') return parseCSV(text);
  if (ext === 'fit') return parseFIT(text).points;
  throw new Error('Unsupported file type. Use FIT, GPX, TCX or CSV.');
}

export function cleanPoints(raw) {
  const valid = raw.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
  const out = [];
  let duplicates = 0, jumps = 0;
  for (let i = 0; i < valid.length; i++) {
    const p = valid[i], prev = out[out.length - 1], next = valid[i + 1];
    if (prev) {
      const d = haversine(prev, p);
      if (d < 0.5) { duplicates++; continue; }
      if (next && d > 100 && haversine(prev, next) < 0.35 * (d + haversine(p, next))) { jumps++; continue; }
    }
    out.push(p);
  }
  return { points: out, report: { input: raw.length, invalid: raw.length - valid.length, duplicates, jumps } };
}

function despike(ele, dist) {
  const out = [...ele];
  for (let i = 1; i < ele.length - 1; i++) {
    const f = (dist[i] - dist[i - 1]) / (dist[i + 1] - dist[i - 1] || 1);
    const expected = out[i - 1] + (ele[i + 1] - out[i - 1]) * f;
    const limit = Math.max(4, 0.2 * Math.min(dist[i] - dist[i - 1], dist[i + 1] - dist[i]));
    const a = ele[i] - out[i - 1], b = ele[i] - ele[i + 1];
    if (a * b > 0 && Math.abs(ele[i] - expected) > limit) out[i] = expected;
  }
  return out;
}

function smoothElevation(ele, ds, sigma) {
  const half = Math.ceil((3 * sigma) / ds);
  return ele.map((_, i) => {
    let sum = 0, w = 0;
    const h = Math.min(half, i, ele.length - 1 - i);
    for (let j = -h; j <= h; j++) {
      const g = Math.exp(-0.5 * ((j * ds) / sigma) ** 2);
      sum += g * ele[i + j]; w += g;
    }
    return sum / w;
  });
}

export function processRoute(raw, { name = 'Route', step = 10, method = 'smoothed', sigma = 40, maxGrade = 0.25 } = {}) {
  const { points, report } = cleanPoints(raw);
  if (points.length < 2) throw new Error('The file has fewer than two usable GPS points.');
  const dist = [0];
  for (let i = 1; i < points.length; i++) dist.push(dist[i - 1] + haversine(points[i - 1], points[i]));
  const total = dist[dist.length - 1];
  if (total < 50) throw new Error('Route is shorter than 50 m.');
  if (total > 1.5e6) throw new Error('Route is longer than 1500 km.');

  const hasEle = points.some((p) => Number.isFinite(p.ele));
  let last = points.find((p) => Number.isFinite(p.ele))?.ele ?? 0;
  const filled = points.map((p) => (Number.isFinite(p.ele) ? (last = p.ele) : last));

  const clean = method === 'raw' ? filled : despike(filled, dist);

  const n = Math.max(2, Math.round(total / Math.max(step, total / 40000)) + 1);
  const ds = total / (n - 1);
  const lat = [], lon = [], eleRaw = [], eleClean = [];
  for (let i = 0, j = 0; i < n; i++) {
    const s = Math.min(i * ds, total);
    while (j < points.length - 2 && dist[j + 1] < s) j++;
    const f = (s - dist[j]) / (dist[j + 1] - dist[j] || 1);
    lat.push(points[j].lat + (points[j + 1].lat - points[j].lat) * f);
    lon.push(points[j].lon + (points[j + 1].lon - points[j].lon) * f);
    eleRaw.push(filled[j] + (filled[j + 1] - filled[j]) * f);
    eleClean.push(clean[j] + (clean[j + 1] - clean[j]) * f);
  }
  const ele = method === 'flat' ? eleRaw.map(() => eleRaw[0]) : method === 'raw' ? eleRaw : smoothElevation(eleClean, ds, sigma);

  let clamped = 0;
  const grade = ele.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const g = (ele[b] - ele[a]) / ((b - a) * ds);
    if (Math.abs(g) > maxGrade) { clamped++; return Math.sign(g) * maxGrade; }
    return g;
  });
  const heading = lat.map((_, i) => {
    const a = i === n - 1 ? i - 1 : i;
    return bearing({ lat: lat[a], lon: lon[a] }, { lat: lat[a + 1], lon: lon[a + 1] });
  });

  let ascent = 0, descent = 0, ref = ele[0];
  for (const e of ele) {
    if (e - ref > 1) { ascent += e - ref; ref = e; } else if (ref - e > 1) { descent += ref - e; ref = e; }
  }
  const t0 = Date.parse(points[0].time), t1 = Date.parse(points[points.length - 1].time);
  return {
    name, ds, distance: total, lat, lon, ele, eleRaw, grade, heading, ascent, descent, method, hasEle,
    recordedTime: Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0 ? (t1 - t0) / 1000 : null,
    report: { ...report, clamped },
  };
}

export function straightRoute(distance, grade = 0, heading = 0) {
  const n = Math.max(2, Math.round(distance / 50) + 1), ds = distance / (n - 1);
  const ele = Array.from({ length: n }, (_, i) => i * ds * grade);
  return {
    name: 'Straight road', ds, distance, ele, eleRaw: ele, lat: ele.map((_, i) => (i * ds) / 111195), lon: ele.map(() => 0),
    grade: ele.map(() => grade), heading: ele.map(() => heading), ascent: Math.max(0, grade * distance),
    descent: Math.max(0, -grade * distance), method: 'synthetic', hasEle: true, recordedTime: null, report: null,
  };
}

export function demoPoints() {
  const lat0 = 51.5, lon0 = -1.3, out = [];
  for (let i = 0; i <= 900; i++) {
    const u = (i / 900) * 2 * Math.PI;
    const r = 3600 + 550 * Math.sin(3 * u) + 250 * Math.sin(5 * u + 1);
    const x = r * Math.sin(u), y = r * Math.cos(u);
    const ele = 95 + 55 * Math.exp(-(((u - 2) / 0.45) ** 2)) + 30 * Math.exp(-(((u - 4.3) / 0.25) ** 2)) + 8 * Math.sin(7 * u);
    out.push({ lat: lat0 + y / 111195, lon: lon0 + x / (111195 * Math.cos(lat0 * RAD)), ele, time: null });
  }
  return out;
}

export function toGPX(route) {
  const esc = (s) => String(s).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  const pts = route.lat.map((la, i) => `<trkpt lat="${la.toFixed(7)}" lon="${route.lon[i].toFixed(7)}"><ele>${route.ele[i].toFixed(1)}</ele></trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="AeroLab" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(route.name)}</name><trkseg>\n${pts.join('\n')}\n</trkseg></trk></gpx>\n`;
}
