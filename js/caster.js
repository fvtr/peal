// The worker that casts: mask in, solid pieces out at once, their modes a moment later.
import { pieces, mesh } from './shape.js';
import { solve } from './modes.js';
import { gather, voice } from './voice.js';

const cast = new Map(); // key -> pieces with their solved modes, per Poisson's ratio

// A casting is never perfect. This varies the thickness by a couple of percent, smoothly and always the same way
// for the same letter. It pulls the twin modes of an O slightly apart, and the two then beat against each other,
// which is the slow throb you hear in a real bell.
function imperfect(m, seed) {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  const waves = Array.from({ length: 5 }, () => [(rnd() - 0.5) * 14, (rnd() - 0.5) * 14, rnd() * 6.283]);
  const W = m.gx * m.s,
    step = m.H / m.s;
  for (let q = 0; q < m.thick.length; q++) {
    const x = (q % W) * step,
      y = ((q / W) | 0) * step;
    let v = 0;
    for (const [a, b, c] of waves) v += Math.sin(a * x + b * y + c);
    m.thick[q] *= 1 + 0.007 * v;
  }
}

export function solvePiece(p, nu, seed, options) {
  const m = mesh(p, options);
  if (seed) imperfect(m, seed);
  const count = Math.round(Math.min(84, Math.max(22, 40 * Math.sqrt(p.area / 0.22))));
  return gather(
    p,
    m,
    solve({ ...m, nu, kind: 'face', count }),
    solve({ ...m, nu, kind: 'edge', count: Math.round(count * 0.4) }),
  );
}

// The first solve in a fresh worker takes several times longer than the next ones, because the browser has yet to
// compile it properly. So every worker practises on a ring while you're still typing.
function warm() {
  const W = 240,
    alpha = new Uint8Array(W * W);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x - 120, y - 120);
      alpha[y * W + x] = 255 * Math.max(0, Math.min(1, Math.min(90 - r, r - 40) + 0.5));
    }
  for (let i = 0; i < 2; i++)
    for (const p of pieces({ alpha, w: W, h: W, scale: 320, ox: 120, oy: 120 }))
      voice(solvePiece(p, 0.3, 1), { E: 1e11, rho: 8600, nu: 0.3, eta: 1e-4 }, 1);
  postMessage({ kind: 'warm' });
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  self.onmessage = ({ data }) => {
    if (data.warm) return warm();
    const { job, key, mask, metal, em, seed } = data;
    try {
      const t0 = performance.now();
      let c = cast.get(key);
      if (!c) {
        cast.set(key, (c = { pieces: pieces(mask), solved: new Map() }));
        if (cast.size > 60) cast.delete(cast.keys().next().value);
      }
      if (mask) postMessage({ job, key, kind: 'shape', pieces: c.pieces });
      let all = c.solved.get(metal.nu);
      c.pieces.forEach((p, i) => {
        const fresh = !all?.[i];
        if (fresh) {
          if (!all) c.solved.set(metal.nu, (all = []));
          all[i] = solvePiece(p, metal.nu, seed + i);
        }
        postMessage({
          job,
          key,
          kind: 'voice',
          index: i,
          modes: all[i],
          voice: voice(all[i], metal, em),
          took: performance.now() - t0,
          last: i === c.pieces.length - 1,
        });
      });
    } catch (error) {
      postMessage({ job, key, kind: 'failed', error: String(error) });
    }
  };
