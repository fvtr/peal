// Sand on a ringing plate walks away from where the metal moves and collects where it stands still: Chladni's
// figures, 1787. Every grain here takes random steps as long as the computed movement under it, and nothing else;
// the lines draw themselves.
import { at, THICK } from './shape.js';

export class Sand {
  constructor(many) {
    this.many = many;
    this.beds = new Map();
    this.alpha = 0;
  }

  keep(bodies) {
    for (const [id, bed] of this.beds) if (!bodies.includes(bed.body)) this.beds.delete(id);
  }

  // Spread fresh sand over every letter that doesn't have any.
  sprinkle(bodies) {
    let area = 0;
    for (const b of bodies) area += b.p.area;
    this.keep(bodies);
    for (const b of bodies) {
      if (this.beds.has(b.id)) continue;
      const count = Math.round(Math.min(16000, (this.many * b.p.area) / area)),
        bed = { body: b, count, grains: new Float32Array(count * 4), force: null, drive: 0, size: 0.004 };
      for (let i = 0; i < count; i++) {
        this.drop(bed, i);
        bed.grains[4 * i + 3] = Math.random() * 0.999;
      }
      this.beds.set(b.id, bed);
    }
  }
  drop(bed, i) {
    const { p } = bed.body;
    let x,
      y,
      k = 0;
    do {
      x = p.left + Math.random() * (p.right - p.left);
      y = p.top + Math.random() * (p.bottom - p.top);
    } while (at(p, p.sdf, x, y) > -0.016 && ++k < 60);
    bed.grains[4 * i] = x;
    bed.grains[4 * i + 1] = y;
    bed.grains[4 * i + 2] = THICK / 2 + at(p, p.dome, x, y) + 0.001;
  }

  // Let one mode, or a mix { k: amount }, shake the letter. The strongest movement counts as 1.
  shake(body, mix, drive = 1) {
    const bed = this.beds.get(body.id);
    if (!bed || !body.modes) return;
    const { w, NX, NY } = body.modes,
      cells = NX * NY,
      f = new Float32Array(cells);
    let max = 0;
    for (const [k, amount] of mix) for (let q = 0; q < cells; q++) f[q] += (w[k * cells + q] * amount) ** 2;
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const q = j * NX + i,
          x = body.modes.ox + i * body.modes.h,
          y = body.modes.oy + j * body.modes.h;
        f[q] = Math.sqrt(f[q]);
        if (at(body.p, body.p.sdf, x, y) < -0.01 && f[q] > max) max = f[q];
      }
    for (let q = 0; q < cells; q++) f[q] /= max || 1;
    bed.force = f;
    bed.drive = drive;
  }

  step(dt) {
    let busy = false;
    for (const bed of this.beds.values()) {
      if (!bed.force || bed.drive < 0.004) continue;
      busy = true;
      bed.drive *= Math.exp(-dt * 0.16);
      const { p, modes: m } = bed.body,
        g = bed.grains,
        f = bed.force,
        NX = m.NX,
        big = 0.06 * Math.sqrt(dt * 60) * Math.min(1, bed.drive * 1.6);
      for (let i = 0, o = 0; i < bed.count; i++, o += 4) {
        const x = g[o],
          y = g[o + 1],
          a = Math.min(NX - 1.001, Math.max(0, (x - m.ox) / m.h)),
          b = Math.min(m.NY - 1.001, Math.max(0, (y - m.oy) / m.h)),
          I = a | 0,
          J = b | 0,
          s = a - I,
          t = b - J,
          q = J * NX + I;
        const v = (f[q] * (1 - s) + f[q + 1] * s) * (1 - t) + (f[q + NX] * (1 - s) + f[q + NX + 1] * s) * t;
        if (v < 0.022) continue; // too weak to lift a grain
        const angle = Math.random() * 6.2832,
          far = v * big * Math.random();
        const nx = x + Math.cos(angle) * far,
          ny = y + Math.sin(angle) * far;
        if (at(p, p.sdf, nx, ny) > -0.012) {
          if (Math.random() < 0.02) this.drop(bed, i);
          continue;
        } // a few fall off the rim and are sprinkled again
        g[o] = nx;
        g[o + 1] = ny;
        g[o + 2] = THICK / 2 + at(p, p.dome, nx, ny) + 0.001 + v * bed.drive * 0.022 * Math.random();
      }
    }
    return busy;
  }
  get groups() {
    return [...this.beds.values()];
  }
}
