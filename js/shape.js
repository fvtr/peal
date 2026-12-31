// From a picture of a letter to a solid: find the separate pieces, measure how far every point is from the
// outline, and decide how thick the casting is there. The same thickness is drawn and solved.
//
// Lengths are in "em": the font size is 1. y points down, as on a canvas.

export const PX = 160; // samples per em of the finished maps
export const THICK = 0.15; // thickness of the casting
const ROUND = 0.046; // radius of the softened edges
export const EASE = 0.034; // how gradually the edge runs into the face
const DOME = 0.13; // how much the middle of a wide stroke swells, as a part of the thickness
const PAD = 0.16; // empty margin around a piece; soft shadows are read from it
const THIN = 0.085; // no stroke is cast thinner than this; thin type is grown to it

// Squared distance transform of Felzenszwalb and Huttenlocher, one line at a time.
function edt(f, w, h) {
  const n = Math.max(w, h),
    g = new Float64Array(n),
    v = new Int32Array(n),
    z = new Float64Array(n + 1);
  const line = (at, step, len) => {
    for (let q = 0; q < len; q++) g[q] = f[at + q * step];
    let k = 0;
    v[0] = 0;
    z[0] = -1e20;
    z[1] = 1e20;
    for (let q = 1; q < len; q++) {
      let s;
      do {
        const r = v[k];
        s = (g[q] - g[r] + q * q - r * r) / (2 * (q - r));
      } while (s <= z[k] && --k > -1);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = 1e20;
    }
    for (let q = 0, k = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const r = v[k];
      f[at + q * step] = g[r] + (q - r) * (q - r);
    }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
}

// Signed distance to the outline in samples, negative in the metal, from an antialiased mask 0..1.
export function distance(mask, w, h) {
  const out = new Float64Array(w * h),
    inn = new Float64Array(w * h),
    d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = mask[i];
    if (a >= 0.996) {
      out[i] = 0;
      inn[i] = 1e20;
    } else if (a <= 0.004) {
      out[i] = 1e20;
      inn[i] = 0;
    } else {
      const e = 0.5 - a;
      out[i] = e > 0 ? e * e : 0;
      inn[i] = e < 0 ? e * e : 0;
    }
  }
  edt(out, w, h);
  edt(inn, w, h);
  for (let i = 0; i < w * h; i++) d[i] = Math.sqrt(out[i]) - Math.sqrt(inn[i]);
  return d;
}

function blur(a, w, h, passes) {
  const b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        b[i] = (a[x ? i - 1 : i] + 2 * a[i] + a[x < w - 1 ? i + 1 : i]) / 4;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        a[i] = (b[y ? i - w : i] + 2 * b[i] + b[y < h - 1 ? i + w : i]) / 4;
      }
  }
}

const halve = (a, w, h) => {
  const W = w >> 1,
    H = h >> 1,
    b = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = 2 * y * w + 2 * x;
      b[y * W + x] = (a[i] + a[i + 1] + a[i + w] + a[i + w + 1]) / 4;
    }
  return b;
};

// A membrane pinned along the outline and pushed up from below: smooth everywhere, highest where the metal is
// widest. Solved roughly by over-relaxation; it only shapes the gentle swell of the faces.
function membrane(d, w, h) {
  const u = new Float32Array(w * h),
    inside = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) if (d[y * w + x] < 0) inside.push(y * w + x);
  for (let k = 0; k < 90; k++)
    for (const i of inside) u[i] += 1.85 * ((u[i - 1] + u[i + 1] + u[i - w] + u[i + w] + 1) / 4 - u[i]);
  for (let i = 0; i < u.length; i++) if (u[i] < 0) u[i] = 0;
  return u;
}

// Split a mask (Uint8 coverage, `scale` samples per em, a margin all round) into its connected pieces.
// Returns pieces { x0, y0, w, h, px, sdf, half, area, ... }; x0, y0 is the em position of the first sample.
export function pieces({ alpha, w, h, scale, ox, oy }) {
  let mask = new Float32Array(w * h),
    any = false;
  for (let i = 0; i < w * h; i++) {
    mask[i] = alpha[i] / 255;
    if (alpha[i] > 127) any = true;
  }
  if (!any) return [];
  // Thin type wouldn't survive the mould. Grow it until the average stroke is thick enough.
  let area = 0,
    rim = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      area += mask[i];
      rim += Math.hypot(mask[i + 1] - mask[i - 1], mask[i + w] - mask[i - w]) / 2;
    }
  const stroke = (2 * area) / Math.max(rim, 1) / scale,
    grow = Math.max(0, Math.min(0.03, (THIN - stroke) / 2));
  if (grow > 0.001) {
    const d = distance(mask, w, h);
    for (let i = 0; i < w * h; i++) mask[i] = Math.min(1, Math.max(0, 0.5 - d[i] + grow * scale));
  }

  // Label the pieces (4-connected, half covered or more), largest first.
  const label = new Int32Array(w * h),
    found = [],
    stack = [];
  for (let s = 0; s < w * h; s++) {
    if (label[s] || mask[s] < 0.5) continue;
    const p = { id: found.length + 1, n: 0, x0: w, x1: 0, y0: h, y1: 0 };
    found.push(p);
    stack.push(s);
    label[s] = p.id;
    while (stack.length) {
      const i = stack.pop(),
        x = i % w,
        y = (i / w) | 0;
      p.n++;
      if (x < p.x0) p.x0 = x;
      if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y;
      if (y > p.y1) p.y1 = y;
      if (x > 0 && !label[i - 1] && mask[i - 1] >= 0.5) {
        label[i - 1] = p.id;
        stack.push(i - 1);
      }
      if (x < w - 1 && !label[i + 1] && mask[i + 1] >= 0.5) {
        label[i + 1] = p.id;
        stack.push(i + 1);
      }
      if (y > 0 && !label[i - w] && mask[i - w] >= 0.5) {
        label[i - w] = p.id;
        stack.push(i - w);
      }
      if (y < h - 1 && !label[i + w] && mask[i + w] >= 0.5) {
        label[i + w] = p.id;
        stack.push(i + w);
      }
    }
  }
  const keep = found
    .filter(p => p.n > 0.0009 * scale * scale)
    .sort((a, b) => b.n - a.n)
    .slice(0, 14);
  const step = Math.round(scale / PX),
    pad = Math.ceil((PAD * scale) / step) * step;
  return keep.map(p => {
    const X0 = p.x0 - pad,
      Y0 = p.y0 - pad,
      W = Math.ceil((p.x1 - p.x0 + 1 + 2 * pad) / step / 2) * 2 * step,
      H = Math.ceil((p.y1 - p.y0 + 1 + 2 * pad) / step / 2) * 2 * step;
    let m = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const X = X0 + x,
          Y = Y0 + y;
        if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue;
        const i = Y * w + X,
          l = label[i];
        // antialiased rim samples have no label of their own: they belong to the piece they touch
        if (
          l === p.id ||
          (!l &&
            mask[i] > 0 &&
            (label[i - 1] === p.id ||
              label[i + 1] === p.id ||
              label[i - w] === p.id ||
              label[i + w] === p.id))
        )
          m[y * W + x] = mask[i];
      }
    let d = distance(m, W, H),
      cw = W,
      ch = H;
    for (let s = step; s > 1; s >>= 1) {
      d = halve(d, cw, ch);
      cw >>= 1;
      ch >>= 1;
    }
    for (let i = 0; i < d.length; i++) d[i] /= scale;
    blur(d, cw, ch, 2);
    return solid({ d, w: cw, h: ch, px: scale / step, x0: X0 / scale - ox, y0: Y0 / scale - oy });
  });
}

// Give a distance map its thickness: rounded edges and a slight swell.
export function solid({ d, w, h, px, x0, y0 }) {
  const u = membrane(d, w, h);
  let deepest = 0;
  for (let i = 0; i < d.length; i++) if (-d[i] > deepest) deepest = -d[i];
  const round = Math.min(ROUND, 0.75 * deepest),
    half = new Float32Array(w * h),
    dome = new Float32Array(w * h);
  let area = 0,
    sx = 0,
    sy = 0,
    top = 1e9,
    left = 1e9,
    right = -1e9,
    bottom = -1e9;
  for (let i = 0; i < d.length; i++) {
    dome[i] = ((DOME * THICK) / 2) * (1 - Math.exp(-u[i] / (px * px) / 0.005));
    const a = Math.min(1, Math.max(0, 0.5 - d[i] * px));
    if (a <= 0) continue;
    half[i] = profile(d[i], round) + dome[i];
    const x = x0 + ((i % w) + 0.5) / px,
      y = y0 + (((i / w) | 0) + 0.5) / px;
    area += a;
    sx += a * x;
    sy += a * y;
    if (a > 0.5) {
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return {
    x0,
    y0,
    w,
    h,
    px,
    sdf: d,
    half,
    dome,
    round,
    deepest,
    area: area / (px * px),
    cx: sx / area,
    cy: sy / area,
    left,
    right,
    top,
    bottom,
  };
}

// max(x, 0) without the corner
export const soft = x => (x <= -EASE ? 0 : x >= EASE ? x : (x + EASE) ** 2 / (4 * EASE));
// Half the thickness at signed distance d from the outline: a quarter circle at the rim that eases into the face.
export function profile(d, round) {
  const b = THICK / 2,
    q = Math.min(round, soft(round + Math.min(d, 0)));
  return b - round + Math.sqrt(Math.max(0, round * round - q * q));
}

// The grid for the solver: elements small enough to follow the strokes, few enough to stay quick.
export function mesh(p, { flat = false, budget = 330, finest = 0.056 } = {}) {
  const W = p.right - p.left,
    Hh = p.bottom - p.top,
    s = 4;
  let H = Math.max(finest, Math.sqrt(p.area / budget));
  H = Math.min(H, Math.max(p.deepest * 1.1, 0.02), Math.max(W, Hh) / 5);
  const gx = Math.ceil((W + 0.01) / H),
    gy = Math.ceil((Hh + 0.01) / H),
    ox = (p.left + p.right) / 2 - (gx * H) / 2,
    oy = (p.top + p.bottom) / 2 - (gy * H) / 2;
  const cover = new Float32Array(gx * s * gy * s),
    thick = new Float32Array(gx * s * gy * s),
    k = 4,
    step = H / s / k,
    metal = new Uint8Array(gx * s * k * gy * s * k);
  for (let j = 0; j < gy * s; j++)
    for (let i = 0; i < gx * s; i++) {
      let c = 0,
        t = 0;
      for (let b = 0; b < k; b++)
        for (let a = 0; a < k; a++) {
          const x = ox + (i * k + a + 0.5) * step,
            y = oy + (j * k + b + 0.5) * step,
            d = at(p, p.sdf, x, y),
            m = Math.min(1, Math.max(0, 0.5 - d / step));
          if (m >= 0.5) metal[((j * k + b) * gx * s + i) * k + a] = 1;
          if (m > 0) {
            c += m;
            t += m * 2 * (flat ? THICK / 2 : profile(Math.min(d, -step / 4), p.round) + at(p, p.dome, x, y));
          }
        }
      cover[j * gx * s + i] = c / (k * k);
      thick[j * gx * s + i] = c > 0 ? t / c : 0;
    }
  return { gx, gy, H, s, cover, thick, metal, ox, oy };
}

// Read a map between its samples.
export function at(p, map, x, y) {
  const u = Math.min(p.w - 1.001, Math.max(0, (x - p.x0) * p.px - 0.5)),
    v = Math.min(p.h - 1.001, Math.max(0, (y - p.y0) * p.px - 0.5)),
    i = u | 0,
    j = v | 0,
    a = u - i,
    b = v - j,
    q = j * p.w + i;
  return (map[q] * (1 - a) + map[q + 1] * a) * (1 - b) + (map[q + p.w] * (1 - a) + map[q + p.w + 1] * a) * b;
}
