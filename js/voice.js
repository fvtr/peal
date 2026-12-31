// From modes to a voice: how loud each mode is in each ear, and how fast it dies.
import { AIR } from './metals.js';
import { at } from './shape.js';

// Listening directions: the ears of someone standing in front, a little below, wide apart so that
// a letter has some breadth. (x right, y down, z towards you)
const EARS = [
  [-0.42, 0.12, 0.9],
  [0.42, 0.12, 0.9],
].map(unit);
// A spread of directions over a half-sphere to add up the energy that leaves as sound.
const AROUND = [];
for (let i = 0; i < 12; i++) {
  const z = (i + 0.5) / 12,
    r = Math.sqrt(1 - z * z),
    a = i * 2.39996;
  AROUND.push([r * Math.cos(a), r * Math.sin(a), z]);
}
function unit(v) {
  const l = Math.hypot(...v);
  return v.map(c => c / l);
}

// Everything the sound and the picture need from a solved piece, in compact arrays: mode shapes on the grid of nodes and
// the points where the radiation integral is sampled.
export function gather(piece, m, face, edge) {
  const { NX, NY } = face,
    NF = face.modes.length,
    NE = edge.modes.length,
    id = face.id;
  const w = new Float32Array(NF * NX * NY),
    u = new Float32Array(NE * NX * NY * 2);
  const known = new Uint8Array(NX * NY);
  for (let q = 0; q < NX * NY; q++) if (id[q] >= 0) known[q] = 1;
  face.modes.forEach((mode, k) => {
    for (let q = 0; q < NX * NY; q++) if (id[q] >= 0) w[k * NX * NY + q] = mode.x[3 * id[q]];
  });
  edge.modes.forEach((mode, k) => {
    for (let q = 0; q < NX * NY; q++)
      if (edge.id[q] >= 0) {
        u[(k * NX * NY + q) * 2] = mode.x[2 * edge.id[q]];
        u[(k * NX * NY + q) * 2 + 1] = mode.x[2 * edge.id[q] + 1];
      }
  });
  // Nodes just outside the outline copy their neighbours, so that reading near the rim never fades to zero.
  for (let pass = 0; pass < 2; pass++) {
    const now = known.slice();
    for (let y = 0; y < NY; y++)
      for (let x = 0; x < NX; x++) {
        const q = y * NX + x;
        if (now[q]) continue;
        const from = [];
        for (const [a, b] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const X = x + a,
            Y = y + b;
          if (X >= 0 && Y >= 0 && X < NX && Y < NY && now[Y * NX + X]) from.push(Y * NX + X);
        }
        if (!from.length) continue;
        known[q] = 1;
        for (let k = 0; k < NF; k++) {
          let v = 0;
          for (const f of from) v += w[k * NX * NY + f];
          w[k * NX * NY + q] = v / from.length;
        }
        for (let k = 0; k < NE; k++)
          for (let c = 0; c < 2; c++) {
            let v = 0;
            for (const f of from) v += u[(k * NX * NY + f) * 2 + c];
            u[(k * NX * NY + q) * 2 + c] = v / from.length;
          }
      }
  }
  // One place on the grid can only hold one movement. Where two strokes pass a hair apart, each with its own, the
  // picture blends them over a few squares so that neither is torn. The sound keeps the plain values.
  let show = null;
  if (face.slit.length) {
    show = w.slice();
    const near = new Set();
    for (const q of face.slit)
      for (let b = -3; b <= 3; b++)
        for (let a = -3; a <= 3; a++) {
          const x = (q % NX) + a,
            y = ((q / NX) | 0) + b;
          if (x > 0 && y > 0 && x < NX - 1 && y < NY - 1 && known[y * NX + x]) near.add(y * NX + x);
        }
    const list = [...near],
      next = new Float32Array(list.length);
    for (let k = 0; k < NF; k++)
      for (let pass = 0; pass < 6; pass++) {
        const o = k * NX * NY;
        list.forEach((q, i) => {
          let v = 2 * show[o + q],
            n = 2;
          for (const f of [q - 1, q + 1, q - NX, q + NX])
            if (known[f]) {
              v += show[o + f];
              n++;
            }
          next[i] = v / n;
        });
        list.forEach((q, i) => {
          show[o + q] = next[i];
        });
      }
  }
  // one sample per element, in the middle of its metal
  const { s, H, gx, gy, cover, ox, oy } = m,
    pts = [];
  for (let j = 0; j < gy; j++)
    for (let i = 0; i < gx; i++) {
      let c = 0,
        x = 0,
        y = 0;
      for (let b = 0; b < s; b++)
        for (let a = 0; a < s; a++) {
          const v = cover[((j * s + b) * gx + i) * s + a];
          c += v;
          x += v * (a + 0.5);
          y += v * (b + 0.5);
        }
      if (c > 0) pts.push(ox + (i + x / c / s) * H, oy + (j + y / c / s) * H, c * (H / s) ** 2);
    }
  return {
    NX,
    NY,
    h: H / 2,
    ox,
    oy,
    NF,
    NE,
    w,
    show,
    u,
    pts: Float32Array.from(pts),
    area: face.area,
    volume: face.volume,
    cx: piece.cx,
    cy: piece.cy,
    reach: (2 * face.area) / rim(piece),
    lambda: Float64Array.from([...face.modes, ...edge.modes], x => x.lambda),
    thick: face.volume / face.area,
  };
}

function rim(p) {
  let r = 0;
  for (let y = 1; y < p.h - 1; y++)
    for (let x = 1; x < p.w - 1; x++) {
      const i = y * p.w + x;
      if (Math.abs(p.sdf[i]) < 1.5 / p.px)
        r += (Math.hypot(p.sdf[i + 1] - p.sdf[i - 1], p.sdf[i + p.w] - p.sdf[i - p.w]) * p.px) / 2;
    }
  return Math.max(r / 3 / p.px, 0.05);
}

// Bilinear reading of mode k at em position (x, y).
export function shapeAt(g, map, stride, k, x, y, c = 0) {
  const a = Math.min(g.NX - 1.001, Math.max(0, (x - g.ox) / g.h)),
    b = Math.min(g.NY - 1.001, Math.max(0, (y - g.oy) / g.h)),
    i = a | 0,
    j = b | 0,
    s = a - i,
    t = b - j;
  const q = (k * g.NX * g.NY + j * g.NX + i) * stride + c,
    r = g.NX * stride;
  return (
    (map[q] * (1 - s) + map[q + stride] * s) * (1 - t) + (map[q + r] * (1 - s) + map[q + r + stride] * s) * t
  );
}

// The voice of a piece made of `metal`, `em` metres per unit.
//
// Sound: Rayleigh's integral, p = rho0/(2 pi r) * integral of (acceleration * exp(-i k.x)) over the surface.
// That formula is exact for a plate set in an infinite wall. A hanging letter has no wall, so air slips round
// the edge and cancels; `slip` is the usual first-order correction, ka / sqrt(1 + (ka)^2) with the half width
// of the strokes as a, times cos(angle) because front and back oppose each other. An approximation.
//
// Decay: heat in the material (eta) plus the energy that leaves as sound.
export function voice(g, metal, em) {
  const n = g.lambda.length,
    P = g.pts.length / 3,
    speed = Math.sqrt(metal.E / metal.rho);
  const freq = new Float64Array(n),
    decay = new Float64Array(n),
    gain = new Float32Array(n * 4),
    f1 = new Float32Array(P),
    f2 = new Float32Array(P);
  for (let k = 0; k < n; k++) {
    const face = k < g.NF,
      omega = (Math.sqrt(g.lambda[k]) * speed) / em,
      ka = (omega / AIR.c) * em; // wave number per em
    freq[k] = omega / (2 * Math.PI);
    const slip = (ka * g.reach) / 2 / Math.sqrt(1 + ((ka * g.reach) / 2) ** 2);
    if (face)
      for (let p = 0; p < P; p++)
        f1[p] = shapeAt(g, g.w, 1, k, g.pts[3 * p], g.pts[3 * p + 1]) * g.pts[3 * p + 2];
    // The rim of a body moving in its own plane pushes air sideways. By the divergence theorem the push along
    // the outline equals the spreading of the motion inside it.
    else
      for (let p = 0; p < P; p++) {
        const x = g.pts[3 * p],
          y = g.pts[3 * p + 1],
          e = g.h / 2,
          a = g.pts[3 * p + 2] * g.thick,
          q = k - g.NF;
        f1[p] =
          a *
          ((shapeAt(g, g.u, 2, q, x + e, y, 0) -
            shapeAt(g, g.u, 2, q, x - e, y, 0) +
            shapeAt(g, g.u, 2, q, x, y + e, 1) -
            shapeAt(g, g.u, 2, q, x, y - e, 1)) /
            (2 * e));
        f2[p] = a;
      }
    const push = (d, out) => {
      let re = 0,
        im = 0;
      for (let p = 0; p < P; p++) {
        const x = g.pts[3 * p],
          y = g.pts[3 * p + 1],
          a = ka * (d[0] * (x - g.cx) + d[1] * (y - g.cy)),
          c = Math.cos(a),
          s = Math.sin(a);
        if (face) {
          re += f1[p] * c;
          im -= f1[p] * s;
        } else {
          const q = k - g.NF,
            along =
              f2[p] * ka * (d[0] * shapeAt(g, g.u, 2, q, x, y, 0) + d[1] * shapeAt(g, g.u, 2, q, x, y, 1));
          re += f1[p] * c - along * s;
          im -= f1[p] * s + along * c;
        }
      }
      const tilt = face ? Math.abs(d[2]) * slip : 1;
      out[0] = re * tilt;
      out[1] = im * tilt;
    };
    let sum = 0;
    const o = [0, 0];
    for (const d of AROUND) {
      push(d, o);
      sum += o[0] * o[0] + o[1] * o[1];
    }
    sum *= (4 * Math.PI) / AROUND.length;
    const leaving = (AIR.rho * omega * omega * em * sum) / (4 * Math.PI ** 2 * AIR.c * metal.rho); // energy lost per second, relative
    decay[k] = (metal.eta * omega + leaving) / 2;
    push(EARS[0], o);
    gain[4 * k] = o[0];
    gain[4 * k + 1] = o[1];
    push(EARS[1], o);
    gain[4 * k + 2] = o[0];
    gain[4 * k + 3] = o[1];
  }
  return { freq, decay, gain };
}

// A blow at (x, y) along (nx, ny, nz): how strongly it drives each mode. A hit on the rounded rim has a slanted
// normal, so it sets off some of both kinds.
export function touch(g, x, y, [nx, ny, nz]) {
  const push = new Float32Array(g.NF + g.NE);
  for (let k = 0; k < g.NF; k++) push[k] = nz * shapeAt(g, g.w, 1, k, x, y);
  for (let k = 0; k < g.NE; k++)
    push[g.NF + k] = nx * shapeAt(g, g.u, 2, k, x, y, 0) + ny * shapeAt(g, g.u, 2, k, x, y, 1);
  return push;
}
export { at };
