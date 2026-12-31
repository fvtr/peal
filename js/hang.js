// Where the letters hang and how they swing.
import { at, soft, THICK } from './shape.js';

const LEAD = 1.02; // line height in em

// Break the words into rows so that the letters come out as large as the stage allows.
// Returns em size in pixels and a place { x, y } for every cluster, with the middle of the name at 0, 0.
export function arrange(words, width, height) {
  const all = words.flatMap(w => w.clusters);
  if (!all.length) return { px: Math.min(width, height) * 0.4, places: [], w: 1, h: 1 };
  let best = null;
  for (let rows = 1; rows <= 7; rows++) {
    for (const breakWords of [false, true]) {
      const total = words.reduce((s, w) => s + w.width + 0.3, -0.3),
        room = Math.max((total / rows) * 1.04, breakWords ? 0 : Math.max(...words.map(w => w.width)));
      const lines = [];
      let line = [],
        x = 0;
      const flush = () => {
        if (line.length) lines.push(line);
        line = [];
        x = 0;
      };
      for (const w of words) {
        if (x > 0 && x + w.width > room * 1.03 + 0.01) flush();
        if (breakWords && w.width > room * 1.03 && w.clusters.length > 1) {
          let from = 0;
          for (const c of w.clusters) {
            if (x > 0 && x + c.x - from + c.right > room * 1.03) {
              flush();
              from = c.x + c.left;
            }
            line.push({ c, x: x + c.x - from });
          }
          x = Math.max(...line.map(l => l.x + l.c.right)) + 0.3;
        } else {
          for (const c of w.clusters) line.push({ c, x: x + c.x });
          x += w.width + 0.3;
        }
      }
      flush();
      if (lines.length > rows + 1) continue;
      const boxes = lines.map(l => ({
        l: Math.min(...l.map(i => i.x + i.c.left)),
        r: Math.max(...l.map(i => i.x + i.c.right)),
        t: Math.min(...l.map(i => i.c.top)),
        b: Math.max(...l.map(i => i.c.bottom)),
      }));
      let y = 0;
      const base = boxes.map((b, i) => (y = i ? y + Math.max(LEAD * 0.8, boxes[i - 1].b - b.t + 0.13) : 0));
      const w = Math.max(...boxes.map(b => b.r - b.l)),
        top = boxes[0].t,
        bottom = base.at(-1) + boxes.at(-1).b,
        h = bottom - top;
      const px = Math.min(width / w, height / h, height * 0.92),
        score = px * (breakWords ? 0.62 : 1) * 0.93 ** lines.length;
      if (!best || score > best.score) {
        const places = new Map();
        lines.forEach((l, i) =>
          l.forEach(q =>
            places.set(q.c, {
              x: q.x - (boxes[i].l + boxes[i].r) / 2,
              y: base[i] - (top + bottom) / 2,
              row: i,
            }),
          ),
        );
        best = { score, px, w, h, places: all.map(c => places.get(c)) };
      }
    }
  }
  return best;
}

// The points on top of a piece where its wires go in: two, either side of the centre of mass, or one if it is narrow.
export function hooks(p) {
  const w = p.right - p.left,
    xs =
      w < 0.24
        ? [p.cx]
        : [Math.max(p.left + 0.075, p.cx - 0.29 * w), Math.min(p.right - 0.075, p.cx + 0.29 * w)];
  return xs.map(x0 => {
    // look around for a spot that is really metal and as high as can be
    let best = null;
    for (let k = -6; k <= 6; k++) {
      const x = x0 + k * 0.012;
      for (let y = p.top - 0.01; y < p.bottom; y += 0.006)
        if (at(p, p.sdf, x, y) < -0.012) {
          const cost = y + Math.abs(k) * 0.006;
          if (!best || cost < best.cost) best = { x, y, cost };
          break;
        }
    }
    return best ? { x: best.x, y: best.y } : { x: p.cx, y: p.top };
  });
}

// Follow each wire up: it ends at the rail, or at the lower edge of whatever hangs in its way.
export function tie(bodies) {
  for (const b of bodies)
    for (const h of b.hooks) {
      h.to = null;
      let low = -1e9;
      const x = b.home.x + h.x,
        y = b.home.y + h.y;
      for (const o of bodies) {
        if (o === b || x < o.home.x + o.p.left || x > o.home.x + o.p.right || o.home.y + o.p.top > y)
          continue;
        for (let v = Math.min(o.p.bottom, y - o.home.y - 0.01); v > o.p.top; v -= 0.006)
          if (at(o.p, o.p.sdf, x - o.home.x, v) < -0.01) {
            if (o.home.y + v > low) {
              low = o.home.y + v;
              h.to = o;
              h.end = { x: x - o.home.x, y: v };
            }
            break;
          }
      }
    }
  bodies.sort((a, b) => a.home.y + a.p.top - (b.home.y + b.p.top));
}

// One step of the pendulums. a: swing towards and away, b: nod about the wires' ends, c: twist, s: sideways.
export function swing(b, dt, g, railY) {
  const top = Math.min(...b.hooks.map(h => h.y)),
    wire = Math.max(
      0.12,
      b.hooks[0].to ? b.y + top - (b.hooks[0].to.y + b.hooks[0].end.y) : b.y + top - railY,
    );
  const tall = b.p.bottom - b.p.top,
    wide = b.p.right - b.p.left;
  const k = [
      g / (wire + tall * 0.4),
      (2.2 * g) / (tall * 0.5 + 0.12),
      b.hooks.length > 1 ? (1.4 * g) / wire : (0.35 * g) / wire,
      g / (wire + 0.1),
    ],
    drag = [0.5, 1.5, b.hooks.length > 1 ? 0.7 : 0.45, 0.6];
  const q = b.q,
    v = b.v;
  let moving = 0;
  for (let i = 0; i < 4; i++) {
    const s = Math.min(k[i], 400);
    v[i] += (-s * q[i] - drag[i] * v[i]) * dt;
    q[i] += v[i] * dt;
    moving = Math.max(moving, Math.abs(v[i]), Math.abs(q[i]) * 2);
  }
  const lim = [0.5, 0.4, wide < 0.24 ? 3 : 0.6, 0.3];
  for (let i = 0; i < 4; i++)
    if (Math.abs(q[i]) > lim[i]) {
      q[i] = Math.sign(q[i]) * lim[i];
      v[i] *= -0.3;
    }
  return moving;
}

// A blow knocks the whole letter too. x, y: where, in its own coordinates; n: outward normal; s: strength.
export function knock(b, x, y, n, s) {
  const area = Math.max(b.p.area, 0.02),
    m = s * Math.min(2.4, (0.2 / area) ** 0.4),
    wide = Math.max(0.2, b.p.right - b.p.left);
  b.v[0] -= 0.42 * m * n[2];
  b.v[1] -= 1.5 * m * n[2] * (y - b.p.cy);
  b.v[2] += (1.5 * m * n[2] * (x - b.p.cx)) / Math.max(wide, 0.5);
  b.v[3] -= 0.35 * m * n[0];
  b.v[2] += 0.5 * m * n[0] * 0.3;
}

// Column-major 4x4 matrices, only what is needed here.
export function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = v;
    }
  return o;
}
const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const aboutX = a => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
};
const aboutY = a => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
};
export function rigidInverse(m) {
  const o = new Float32Array(16);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  o[15] = 1;
  return o;
}
export const apply = (m, x, y, z = 0) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

// World matrix of a piece. Parents (what it hangs from) must be placed first.
export function place(b, railY) {
  const h = b.hooks,
    hx = (h[0].x + h.at(-1).x) / 2,
    hy = (h[0].y + h.at(-1).y) / 2;
  let dx = 0,
    dy = 0,
    dz = 0,
    py = railY;
  if (h[0].to) {
    const o = h[0].to,
      e = h[0].end,
      w = apply(o.world, e.x, e.y);
    dx = w[0] - (o.x + e.x);
    dy = w[1] - (o.y + e.y);
    dz = w[2];
    py = o.y + e.y;
  }
  const wire = b.y + hy - py,
    [a, n, c, s] = b.q;
  b.world = mul(
    mul(mul(move(b.x + hx + dx + s, py + dy + b.drop, dz), aboutX(a)), move(0, wire, 0)),
    mul(aboutX(n), mul(aboutY(c), move(-hx, -hy, 0))),
  );
  b.local = rigidInverse(b.world);
  b.wires = h.map(k => ({
    a: k.to ? apply(k.to.world, k.end.x, k.end.y) : [b.x + k.x, railY, 0],
    b: apply(b.world, k.x, k.y + 0.02),
    short: !!k.to,
  }));
}

// Where does a ray meet the letter? Marched through the same solid that the picture shows.
export function hit(b, eye, dir) {
  const o = apply(b.local, ...eye),
    m = b.local,
    d = [
      m[0] * dir[0] + m[4] * dir[1] + m[8] * dir[2],
      m[1] * dir[0] + m[5] * dir[1] + m[9] * dir[2],
      m[2] * dir[0] + m[6] * dir[1] + m[10] * dir[2],
    ],
    p = b.p;
  const solid = (x, y, z) => {
    const e = at(p, p.sdf, x, y) + p.round,
      f = Math.abs(z) - (THICK / 2 + at(p, p.dome, x, y) - p.round);
    return Math.min(Math.max(e, f), 0) + Math.hypot(soft(e), Math.max(f, 0)) - p.round;
  };
  let t = (0.12 - o[2]) / d[2];
  const end = (-0.12 - o[2]) / d[2];
  if (!(t > 0)) return null;
  for (let i = 0; i < 80 && t < end; i++) {
    const x = o[0] + d[0] * t,
      y = o[1] + d[1] * t,
      z = o[2] + d[2] * t;
    if (x < p.left - 0.12 || x > p.right + 0.12 || y < p.top - 0.12 || y > p.bottom + 0.12) {
      t += 0.02;
      continue;
    }
    const s = solid(x, y, z);
    if (s < 0.0015) {
      const e = 0.004,
        n = [
          solid(x + e, y, z) - solid(x - e, y, z),
          solid(x, y + e, z) - solid(x, y - e, z),
          solid(x, y, z + e) - solid(x, y, z - e),
        ],
        l = Math.hypot(...n) || 1;
      return { t, x, y, z, n: n.map(v => v / l) };
    }
    t += Math.max(s * 0.9, 0.002);
  }
  return null;
}
