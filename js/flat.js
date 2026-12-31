// For browsers without WebGL2: the same letters, swinging the same way, painted with the plain canvas. Each piece
// is lit once from its height map and then moved about as a picture. Slow motion doesn't show here; sand does.
import { Camera } from './camera.js';
import { apply } from './hang.js';
import { profile, THICK } from './shape.js';

const LIGHT = unit([-0.5, -0.62, 0.9]),
  LAMP = unit([0.8, -0.22, 0.85]);
function unit(v) {
  const l = Math.hypot(...v);
  return v.map(c => c / l);
}
const clamp = v => Math.max(0, Math.min(1, v)),
  css = (c, k = 1) => `rgb(${c.map(v => Math.round(255 * clamp(v * k) ** (1 / 2.2))).join()})`;

export class Flat extends Camera {
  constructor(canvas) {
    super();
    this.canvas = canvas;
    this.pen = canvas.getContext('2d', { alpha: false });
    this.pictures = new Map();
    this.dark = 0;
    if (!this.pen) throw new Error('no canvas');
  }

  // One piece in one material, lit from the window and the lamp. Drawn at the resolution of its height map.
  picture(p, metal) {
    const key = p.uid + metal.name + this.dark,
      old = this.pictures.get(key);
    if (old) return old;
    const { w, h, px } = p,
      height = new Float32Array(w * h),
      c = document.createElement('canvas'),
      dull = !!metal.body,
      base =
        metal.body === 'wood'
          ? [0.5, 0.3, 0.155]
          : metal.body === 'chocolate'
            ? [0.1, 0.038, 0.02]
            : metal.body
              ? [0.3, 0.5, 0.44]
              : metal.color;
    for (let i = 0; i < w * h; i++)
      height[i] = p.sdf[i] < 0.02 ? profile(Math.min(p.sdf[i], -0.002), p.round) + p.dome[i] : 0;
    c.width = w;
    c.height = h;
    const pen = c.getContext('2d'),
      out = pen.createImageData(w, h),
      d = out.data;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x,
          cover = clamp(0.5 - p.sdf[i] * px);
        if (!cover) continue;
        const n = unit([
            ((height[i - 1] - height[i + 1]) * px) / 2,
            ((height[i - w] - height[i + w]) * px) / 2,
            1,
          ]),
          dot = l => Math.max(0, n[0] * l[0] + n[1] * l[1] + n[2] * l[2]);
        const shine = l => Math.max(0, 2 * dot(l) * n[2] - l[2]),
          up = -n[1] * n[2];
        const light = dull
          ? 0.3 + 0.75 * dot(LIGHT) + 0.2 * dot(LAMP)
          : 0.34 +
            0.55 * up -
            0.2 * (n[2] > 0.96 ? 1 : 0) +
            0.45 * dot(LIGHT) +
            1.5 * shine(LIGHT) ** 9 +
            0.9 * shine(LAMP) ** 12;
        const gloss = dull ? 0.35 * shine(LIGHT) ** 40 : 0.5 * shine(LIGHT) ** 60;
        for (let k = 0; k < 3; k++)
          d[4 * i + k] =
            255 * clamp(base[k] * light * (this.dark ? [1, 0.86, 0.68][k] : 1) + gloss) ** (1 / 2.2);
        d[4 * i + 3] = 255 * cover;
      }
    pen.putImageData(out, 0, 0);
    // its shadow: the same outline, black and blurred
    const s = document.createElement('canvas'),
      m = (s.margin = 24);
    s.width = w + 2 * m;
    s.height = h + 2 * m;
    const q = s.getContext('2d');
    q.shadowColor = '#000';
    q.shadowBlur = 16;
    q.shadowOffsetX = 4000;
    q.drawImage(c, m - 4000, m);
    if (this.pictures.size > 90) this.pictures.clear();
    const made = { c, s };
    this.pictures.set(key, made);
    return made;
  }

  spot(p) {
    const [x, y] = this.project(p);
    return [((x + 1) / 2) * this.canvas.width, ((1 - y) / 2) * this.canvas.height];
  }

  // Draw a picture so that its corners land where three points of the piece are now.
  stick(image, p, margin, point, alpha) {
    const pen = this.pen,
      m = margin / p.px,
      at = (x, y) => this.spot(point(x, y)),
      a = at(p.x0 - m, p.y0 - m),
      wide = image.width / p.px,
      tall = image.height / p.px,
      b = at(p.x0 - m + wide, p.y0 - m),
      c = at(p.x0 - m, p.y0 - m + tall);
    pen.globalAlpha = alpha;
    pen.setTransform(
      (b[0] - a[0]) / image.width,
      (b[1] - a[1]) / image.width,
      (c[0] - a[0]) / image.height,
      (c[1] - a[1]) / image.height,
      a[0],
      a[1],
    );
    pen.drawImage(image, 0, 0);
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalAlpha = 1;
  }

  draw({ bodies, railY, metal, wall, lay, sand }) {
    const pen = this.pen,
      W = this.canvas.width,
      H = this.canvas.height,
      tone = this.dark ? [0.075, 0.085, 0.07] : [0.4, 0.47, 0.43],
      glow = pen.createRadialGradient(W * 0.36, H * 0.36, 0, W * 0.36, H * 0.36, Math.hypot(W, H) * 0.72);
    glow.addColorStop(0, css(tone, 1.25));
    glow.addColorStop(1, css(tone, 0.45));
    pen.fillStyle = glow;
    pen.fillRect(0, 0, W, H);
    pen.imageSmoothingQuality = 'high';
    const line = (a, b, width, color) => {
      const p = this.spot(a),
        q = this.spot(b);
      pen.strokeStyle = color;
      pen.lineWidth = Math.max(1, (width * H) / this.view.tall);
      pen.beginPath();
      pen.moveTo(...p);
      pen.lineTo(...q);
      pen.stroke();
    };
    const thrown = ([x, y, z], l) => [x - (l[0] / l[2]) * (z + wall), y - (l[1] / l[2]) * (z + wall), -wall];
    for (const b of bodies)
      this.stick(
        this.picture(b.p, metal).s,
        b.p,
        24,
        (x, y) => thrown(apply(b.world, x, y), LIGHT),
        0.5 * b.show,
      );
    if (lay < 0.98) {
      const rail = this.view.tall / 60;
      line(thrown([-60, railY, 0], LIGHT), thrown([60, railY, 0], LIGHT), rail, '#0003');
      for (const b of bodies)
        for (const w of b.wires) {
          line(thrown(w.a, LIGHT), thrown(w.b, LIGHT), 0.012, '#0002');
          line(w.a, w.b, 0.006, this.dark ? '#a89c84' : '#e4e0d4');
        }
      line([-60, railY, 0], [60, railY, 0], rail, '#1b1917');
    }
    for (const b of bodies)
      this.stick(
        this.picture(b.p, metal).c,
        b.p,
        0,
        (x, y) => apply(b.world, x, y, THICK / 2),
        b.show * (metal.body === 'glass' ? 0.6 : metal.body === 'ice' ? 0.75 : 1),
      );
    if (sand) {
      pen.fillStyle = this.dark ? '#e8d8b0' : '#f4ead0';
      const size = Math.max(1, (0.006 * H) / this.view.tall);
      for (const { body, grains, count } of sand.groups)
        for (let i = 0; i < count; i++) {
          const [x, y] = this.spot(apply(body.world, grains[4 * i], grains[4 * i + 1], grains[4 * i + 2]));
          pen.fillRect(x, y, size, size);
        }
    }
  }
}
