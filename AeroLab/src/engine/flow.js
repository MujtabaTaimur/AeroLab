function halve({ data, w, h }) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * W + x] = (data[i] + data[i + 1] + data[i + w] + data[i + w + 1]) / 4;
    }
  }
  return { data: out, w: W, h: H };
}

function sample({ data, w, h }, x, y) {
  const cx = Math.max(0, Math.min(w - 1.001, x)), cy = Math.max(0, Math.min(h - 1.001, y));
  const x0 = cx | 0, y0 = cy | 0, fx = cx - x0, fy = cy - y0, i = y0 * w + x0;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + w] * (1 - fx) + data[i + w + 1] * fx) * fy;
}

export function toGrey(rgba, w, h) {
  const data = new Float32Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = 0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2];
  return { data, w, h };
}

export function blockFlow(a, b, { block = 16, levels = 3, iterations = 4, minTexture = 4 } = {}) {
  const pa = [a], pb = [b];
  for (let l = 1; l < levels; l++) { pa.push(halve(pa[l - 1])); pb.push(halve(pb[l - 1])); }
  const out = [];
  for (let top = 0; top + block <= a.h; top += block) {
    for (let left = 0; left + block <= a.w; left += block) {
      const x = left + block / 2, y = top + block / 2;
      let dx = 0, dy = 0, valid = false;
      for (let l = levels - 1; l >= 0; l--) {
        const A = pa[l], B = pb[l], scale = 2 ** l;
        const half = Math.max(4, block / scale / 2) | 0;
        const cx = x / scale - 0.5, cy = y / scale - 0.5;
        const template = [];
        let gxx = 0, gxy = 0, gyy = 0;
        for (let v = -half; v < half; v++) {
          for (let u = -half; u < half; u++) {
            const px = cx + u + 0.5, py = cy + v + 0.5;
            const ix = (sample(A, px + 1, py) - sample(A, px - 1, py)) / 2;
            const iy = (sample(A, px, py + 1) - sample(A, px, py - 1)) / 2;
            template.push([px, py, ix, iy, sample(A, px, py)]);
            gxx += ix * ix; gxy += ix * iy; gyy += iy * iy;
          }
        }
        const smallest = (gxx + gyy - Math.hypot(gxx - gyy, 2 * gxy)) / 2 / template.length;
        const textured = smallest >= minTexture;
        if (textured) {
          const det = gxx * gyy - gxy * gxy;
          for (let k = 0; k < iterations; k++) {
            let ex = 0, ey = 0;
            for (const [px, py, ix, iy, value] of template) {
              const diff = value - sample(B, px + dx / scale, py + dy / scale);
              ex += diff * ix; ey += diff * iy;
            }
            dx += (scale * (gyy * ex - gxy * ey)) / det;
            dy += (scale * (gxx * ey - gxy * ex)) / det;
          }
        }
        if (l === 0) valid = textured && Math.hypot(dx, dy) < block * 2;
      }
      out.push({ x, y, dx: valid ? dx : 0, dy: valid ? dy : 0, valid });
    }
  }
  return out;
}

export function removeShake(vectors) {
  const used = vectors.filter((v) => v.valid);
  if (!used.length) return vectors;
  const median = (key) => used.map((v) => v[key]).sort((p, q) => p - q)[used.length >> 1];
  const mx = median('dx'), my = median('dy');
  return vectors.map((v) => (v.valid ? { ...v, dx: v.dx - mx, dy: v.dy - my } : v));
}
