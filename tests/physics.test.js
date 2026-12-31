// The solver against shapes that have been worked out by hand for a century.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, grid } from '../js/modes.js';

const f = lambda => Math.sqrt(lambda) / (2 * Math.PI);
const report = [];
function check(shape, name, theory, got, tolerance) {
  const error = got / theory - 1;
  report.push([shape, name, theory.toFixed(4), got.toFixed(4), (100 * error).toFixed(2) + '%']);
  assert.ok(Math.abs(error) < tolerance, `${shape}, ${name}: ${got} instead of ${theory}`);
}
test.after(() =>
  console.table(report.map(([shape, mode, theory, got, error]) => ({ shape, mode, theory, got, error }))),
);

// Thin free disc, nu 0.33. Leissa, "Vibration of plates", NASA SP-160 (1969), table 2.5.
test('free disc', () => {
  const R = 0.1,
    t = 0.002,
    nu = 0.33,
    c = 0.105;
  const r = solve({
    ...grid((x, y) => (x - c) ** 2 + (y - c) ** 2 < R * R, { width: 0.21, cells: 21, s: 8, oversample: 8 }),
    thick: t,
    nu,
    count: 14,
  });
  const k = Math.sqrt((t * t) / (12 * (1 - nu * nu))) / (2 * Math.PI * R * R);
  [
    ['(2,0)', 5.253],
    ['(2,0) twin', 5.253],
    ['(0,1)', 9.084],
    ['(3,0)', 12.23],
    ['(3,0) twin', 12.23],
    ['(1,1)', 20.52],
    ['(1,1) twin', 20.52],
    ['(4,0)', 21.6],
    ['(4,0) twin', 21.6],
  ].forEach(([name, v], i) => check('disc, face', name, v * k, f(r.modes[i].lambda), 0.01));
  for (let i = 0; i < 14; i++) assert.ok(r.residual(i) < 1e-3, `mode ${i} residual ${r.residual(i)}`);
});

// Thin free square plate, nu 0.3. Leissa (1973), "The free vibration of rectangular plates".
test('free square', () => {
  const a = 0.2,
    t = 0.002,
    nu = 0.3,
    r = solve({ ...grid(() => true, { width: a, cells: 16 }), thick: t, nu, count: 12 });
  const k = Math.sqrt((t * t) / (12 * (1 - nu * nu))) / (2 * Math.PI * a * a);
  [13.489, 19.789, 24.432, 35.024, 35.024, 61.526].forEach((v, i) =>
    check('square, face', `mode ${i + 1}`, v * k, f(r.modes[i].lambda), 0.012),
  );
});

// Slender free bar. Bending from Euler and Bernoulli with Timoshenko's correction left out (so a little high),
// stretching is exact: half a wavelength in the length.
test('free bar', () => {
  const L = 0.2,
    b = 0.01,
    t = 0.004,
    nu = 0.3,
    g = grid(() => true, { width: L, height: b, cells: 40 });
  const face = solve({ ...g, thick: t, nu, count: 8 }),
    k = Math.sqrt((t * t) / 12) / (2 * Math.PI * L * L);
  check('bar, face', 'bend 1', 22.373 * k, f(face.modes[0].lambda), 0.01);
  check('bar, face', 'bend 2', 61.673 * k, f(face.modes[1].lambda), 0.01);
  const edge = solve({ ...g, thick: t, nu, kind: 'edge', count: 8 }),
    e = Math.sqrt((b * b) / 12) / (2 * Math.PI * L * L);
  check('bar, edge', 'bend 1', 22.373 * e, f(edge.modes[0].lambda), 0.01);
  check('bar, edge', 'bend 2', 61.673 * e, f(edge.modes[1].lambda), 0.03);
  const stretch = edge.modes.map(m => f(m.lambda)).sort((p, q) => Math.abs(p - 2.5) - Math.abs(q - 2.5))[0];
  check('bar, edge', 'stretch 1', 1 / (2 * L), stretch, 0.005);
});

test('finer grids agree with coarse ones', () => {
  const ring = (x, y) => {
    const r = Math.hypot(x - 0.5, y - 0.5);
    return r < 0.45 && r > 0.22;
  };
  const at = cells =>
    solve({ ...grid(ring, { width: 1, cells }), thick: 0.15, nu: 0.34, count: 20 }).modes.map(m =>
      f(m.lambda),
    );
  const coarse = at(16),
    fine = at(36);
  coarse.forEach((v, i) =>
    assert.ok(Math.abs(v / fine[i] - 1) < 0.02, `mode ${i + 1}: ${v} against ${fine[i]}`),
  );
});

// Two strokes with a hair of air between them must not be glued together by the grid. A ring that is cut through
// bends far more easily than a closed one, however thin the cut.
test('a hairline gap is a gap', () => {
  const cells = 16,
    s = 4,
    k = 4,
    n = cells * s * k,
    H = 1 / cells;
  const ring = cut => {
    const metal = new Uint8Array(n * n),
      cover = new Float32Array((cells * s) ** 2);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) / n - 0.5,
          y = (j + 0.5) / n - 0.5,
          r = Math.hypot(x, y);
        if (r < 0.45 && r > 0.22 && !(x > 0 && Math.abs(y + 0.012) < cut / 2)) {
          metal[j * n + i] = 1;
          cover[((j / k) | 0) * cells * s + ((i / k) | 0)] += 1 / k / k;
        }
      }
    return f(
      solve({ gx: cells, gy: cells, H, s, cover, metal, thick: 0.15, nu: 0.34, count: 6 }).modes[0].lambda,
    );
  };
  const whole = ring(0),
    hair = ring(0.008),
    wide = ring(0.03);
  assert.ok(hair < 0.7 * whole, `cut ${hair}, whole ${whole}`);
  assert.ok(Math.abs(hair / wide - 1) < 0.05, `hair ${hair}, wide ${wide}`);
});
