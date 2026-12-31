// How does a flat piece of metal vibrate?
//
// Given the outline, the thickness and Poisson's ratio of a flat solid, this finds the frequencies
// it can ring at and the shape it takes at each of them. Finite elements, no dependencies, runs in
// a browser worker or in Node.
//
// A flat body has two kinds of motion that don't mix:
//   'face'  it bends, moving in and out of the page     (Mindlin plate: bending + shear + rotary inertia)
//   'edge'  it stretches and sways within the page       (plane stress)
// Hit the front and you get the first kind, hit the side and you get the second.
//
// Units are free: everything is solved with stiffness E = 1 and density rho = 1, so one solution
// serves every metal and every size:  f = sqrt(lambda) / (2 pi) * sqrt(E / rho) / size.
// Only Poisson's ratio changes the shape of the answer.

// Three-point Gauss rule, two-point Gauss rule, and the quadratic shape functions on [-1, 1].
const G3 = [-Math.sqrt(0.6), 0, Math.sqrt(0.6)],
  W3 = [5 / 9, 8 / 9, 5 / 9];
const G2 = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
const N1 = x => [(x * (x - 1)) / 2, 1 - x * x, (x * (x + 1)) / 2];
const D1 = x => [x - 0.5, -2 * x, x + 0.5];

// What one integration point adds to the matrices of a nine-node element of side H, per unit thickness.
//   P  9x9    mass coupling N_a N_b
//   S         stiffness that grows with t    (shear for 'face', stretching for 'edge')
//   B         stiffness that grows with t^3  (bending, 'face' only)
function addPoint(kind, x, y, weight, H, nu, out) {
  const nx = N1(x),
    ny = N1(y),
    dx = D1(x),
    dy = D1(y),
    J = 2 / H,
    dA = (weight * H * H) / 4;
  const N = [],
    X = [],
    Y = [];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) {
      N.push(nx[i] * ny[j]);
      X.push(dx[i] * ny[j] * J);
      Y.push(nx[i] * dy[j] * J);
    }
  const { P, S, B } = out,
    g = (1 - nu) / 2;
  for (let a = 0; a < 9; a++)
    for (let b = 0; b < 9; b++) {
      P[9 * a + b] += N[a] * N[b] * dA;
      if (kind === 'face') {
        // unknowns per node: deflection w and the two rotations of the cross-section
        const s = (5 / 6 / (2 * (1 + nu))) * dA,
          d = dA / (12 * (1 - nu * nu));
        const r = 81 * a + 3 * b; // block (a, b) of a 27x27 matrix, row-major
        S[r] += s * (X[a] * X[b] + Y[a] * Y[b]);
        S[r + 1] += s * X[a] * N[b];
        S[r + 2] += s * Y[a] * N[b];
        S[r + 27] += s * N[a] * X[b];
        S[r + 54] += s * N[a] * Y[b];
        S[r + 28] += s * N[a] * N[b];
        S[r + 56] += s * N[a] * N[b];
        B[r + 28] += d * (X[a] * X[b] + g * Y[a] * Y[b]);
        B[r + 56] += d * (Y[a] * Y[b] + g * X[a] * X[b]);
        B[r + 29] += d * (nu * X[a] * Y[b] + g * Y[a] * X[b]);
        B[r + 55] += d * (nu * Y[a] * X[b] + g * X[a] * Y[b]);
      } else {
        // unknowns per node: the two in-plane displacements
        const d = dA / (1 - nu * nu),
          r = 36 * a + 2 * b;
        S[r] += d * (X[a] * X[b] + g * Y[a] * Y[b]);
        S[r + 19] += d * (Y[a] * Y[b] + g * X[a] * X[b]);
        S[r + 1] += d * (nu * X[a] * Y[b] + g * Y[a] * X[b]);
        S[r + 18] += d * (nu * Y[a] * X[b] + g * X[a] * Y[b]);
      }
    }
}

// The outline doesn't follow the grid, so every element is split into s x s small cells and each cell
// counts for as much as the metal covers it. These are the matrices of the whole element and of each cell.
const tables = new Map();
function elementTables(kind, H, s, nu) {
  const key = [kind, H, s, nu].join();
  if (tables.has(key)) return tables.get(key);
  const ne = kind === 'face' ? 27 : 18;
  const blank = () => ({
    P: new Float64Array(81),
    S: new Float64Array(ne * ne),
    B: new Float64Array(kind === 'face' ? ne * ne : 0),
  });
  const whole = blank(),
    cells = [];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) addPoint(kind, G3[i], G3[j], W3[i] * W3[j], H, nu, whole);
  for (let j = 0; j < s; j++)
    for (let i = 0; i < s; i++) {
      const c = blank();
      for (const a of G2)
        for (const b of G2)
          addPoint(kind, -1 + (2 * i + 1 + a) / s, -1 + (2 * j + 1 + b) / s, 1 / (s * s), H, nu, c);
      cells.push(c);
    }
  if (tables.size > 40) tables.clear();
  const made = { whole, cells };
  tables.set(key, made);
  return made;
}

// solve({ gx, gy, H, s, cover, thick, metal, nu, kind, count })
//   gx, gy   elements across and down; H is the side of one element
//   cover    Float array of (gx s) x (gy s) cells: how much of each cell is metal, 0..1
//   thick    thickness: one number, or an array like `cover`
//   metal    optional, finer yes/no samples of the same area. They tell apart strokes that pass each other
//            inside one element with only a hair of air between them, as in many an 'a'
//   count    how many modes to return, lowest first (rigid motion is left out)
// Returns modes [{ lambda, x }], normalised to unit mass, plus what's needed to read them on the grid.
export function solve({ gx, gy, H, s, cover, thick, metal, nu, kind = 'face', count = 40 }) {
  const t0 = performance.now();
  const dof = kind === 'face' ? 3 : 2,
    ne = 9 * dof,
    NX = 2 * gx + 1,
    NY = 2 * gy + 1,
    W = gx * s;
  const { whole, cells } = elementTables(kind, H, s, nu);
  const thickAt = typeof thick === 'number' ? () => thick : q => thick[q];

  // 1. Elements: what the grid cuts out of the metal, one per connected part, with nine nodes each.
  const { parts, nodes, id } = split({
    gx,
    gy,
    s,
    cover,
    metal: metal || cover,
    fine: metal ? Math.round(Math.sqrt(metal.length / (gx * gy))) : s,
  });
  const times = new Uint8Array(id.length),
    slit = [];
  for (const q of nodes) if (++times[q] === 2) slit.push(q); // places where two strokes pass each other
  if (!parts.length) return { modes: [], n: 0, id, slit, NX, NY, dof, area: 0, volume: 0, ms: {} };
  let area = 0,
    volume = 0;

  // 2. Number the nodes by nested dissection: cut the shape in two along a short grid line, number both
  // halves first and the cut last, repeat. This keeps the factorisation small.
  const order = dissect(nodes, NX),
    nn = order.length,
    n = nn * dof,
    rank = new Int32Array(nn);
  for (let k = 0; k < nn; k++) rank[order[k]] = k;
  for (let q = 0; q < id.length; q++) if (id[q] >= 0) id[q] = rank[id[q]];

  // 3. Add the elements up. A node talks to the 24 around it; next to the end of a slit there can be a few more.
  const MOST = 40,
    d2 = dof * dof,
    K = new Float64Array(nn * MOST * d2),
    M1 = new Float64Array(nn * MOST),
    M3 = new Float64Array(dof === 3 ? nn * MOST : 0);
  const talks = new Int32Array(nn * MOST),
    degree = new Int32Array(nn);
  const Ke = new Float64Array(ne * ne),
    P1 = new Float64Array(81),
    P3 = new Float64Array(81);
  const put = ({ P, S, B }, m1, m3) => {
    for (let k = 0; k < 81; k++) {
      P1[k] += m1 * P[k];
      P3[k] += (m3 / 12) * P[k];
    }
    if (dof === 3) for (let k = 0; k < 729; k++) Ke[k] += m1 * S[k] + m3 * B[k];
    else for (let k = 0; k < 324; k++) Ke[k] += m1 * S[k];
  };
  for (const { i, j, share, sum, ids } of parts) {
    // an element that is all metal uses the exact table with its mean thickness, the others are added up cell by cell
    const full = sum > 0.9999 * s * s;
    let m1 = 0,
      m3 = 0,
      vol = 0;
    Ke.fill(0);
    P1.fill(0);
    P3.fill(0);
    for (let b = 0; b < s; b++)
      for (let a = 0; a < s; a++) {
        const c = share[b * s + a],
          t = thickAt((j * s + b) * W + i * s + a);
        vol += c * t;
        if (full) {
          m1 += t;
          m3 += t * t * t;
        } else if (c > 0) put(cells[b * s + a], c * t, c * t * t * t);
      }
    if (full) put(whole, m1 / (s * s), m3 / (s * s));
    area += (sum / (s * s)) * H * H;
    volume += (vol / (s * s)) * H * H;
    for (let a = 0; a < 9; a++)
      for (let b = 0; b < 9; b++) {
        const A = rank[ids[a]],
          B = rank[ids[b]],
          from = A * MOST;
        let slot = from;
        const end = from + degree[A];
        while (slot < end && talks[slot] !== B) slot++;
        if (slot === end) {
          talks[slot] = B;
          degree[A]++;
        }
        M1[slot] += P1[9 * a + b];
        if (dof === 3) M3[slot] += P3[9 * a + b];
        for (let r = 0; r < dof; r++)
          for (let c = 0; c < dof; c++) K[slot * d2 + r * dof + c] += Ke[(dof * a + r) * ne + dof * b + c];
      }
  }

  // 4. K + sigma M in sparse columns. The small shift makes the matrix positive definite although the body
  // is free to move (no supports, so three rigid motions cost no energy).
  const t1 = performance.now(),
    meanT = volume / area;
  const sigma =
    kind === 'face' ? (((0.5 * meanT * meanT) / (12 * (1 - nu * nu))) * 4) / (area * area) : 0.02 / area;
  let links = 0;
  for (let b = 0; b < nn; b++) links += degree[b];
  const Ap = new Int32Array(n + 1),
    Ai = new Int32Array(links * d2),
    Ax = new Float64Array(links * d2);
  const near = new Int32Array(MOST),
    slots = new Int32Array(MOST),
    Np = new Int32Array(nn + 1),
    Ni = new Int32Array(links),
    Na = new Float64Array(links),
    Nb = new Float64Array(dof === 3 ? links : 0);
  let nz = 0,
    nb = 0;
  for (let b = 0; b < nn; b++) {
    let c = 0;
    for (let slot = b * MOST; slot < b * MOST + degree[b]; slot++) {
      const a = talks[slot];
      Ni[nb] = a;
      Na[nb] = M1[slot];
      if (dof === 3) Nb[nb] = M3[slot];
      nb++;
      if (a > b) continue;
      let k = c++;
      while (k > 0 && near[k - 1] > a) {
        near[k] = near[k - 1];
        slots[k] = slots[k - 1];
        k--;
      }
      near[k] = a;
      slots[k] = slot;
    }
    Np[b + 1] = nb;
    for (let r = 0; r < dof; r++) {
      for (let k = 0; k < c; k++)
        for (let p = 0; p < dof; p++) {
          if (near[k] === b && p > r) continue;
          Ai[nz] = near[k] * dof + p;
          Ax[nz++] =
            K[slots[k] * d2 + r * dof + p] + (p === r ? sigma * (p && dof === 3 ? M3 : M1)[slots[k]] : 0);
        }
      Ap[b * dof + r + 1] = nz;
    }
  }
  const { L, solveK } = factor(n, Ap, Ai, Ax);
  const t2 = performance.now();

  // y = M x: the same scalar pattern for every unknown of a node
  const mulM =
    dof === 3
      ? (x, y) => {
          for (let a = 0; a < nn; a++) {
            let u = 0,
              v = 0,
              w = 0;
            for (let p = Np[a]; p < Np[a + 1]; p++) {
              const c = 3 * Ni[p],
                i = Nb[p];
              u += Na[p] * x[c];
              v += i * x[c + 1];
              w += i * x[c + 2];
            }
            y[3 * a] = u;
            y[3 * a + 1] = v;
            y[3 * a + 2] = w;
          }
        }
      : (x, y) => {
          for (let a = 0; a < nn; a++) {
            let u = 0,
              v = 0;
            for (let p = Np[a]; p < Np[a + 1]; p++) {
              const c = 2 * Ni[p],
                m = Na[p];
              u += m * x[c];
              v += m * x[c + 1];
            }
            y[2 * a] = u;
            y[2 * a + 1] = v;
          }
        };
  const { found, steps } = lanczos({ n, solveK, mulM, sigma, count });
  const t3 = performance.now();

  // How well does a mode satisfy K x = lambda M x? Used by the tests.
  const residual = k => {
    const { lambda, x } = found[k],
      a = new Float64Array(n),
      b = new Float64Array(n);
    mulM(x, b);
    for (let j = 0; j < n; j++)
      for (let p = Ap[j]; p < Ap[j + 1]; p++) {
        const i = Ai[p];
        a[i] += Ax[p] * x[j];
        if (i !== j) a[j] += Ax[p] * x[i];
      }
    let r = 0,
      z = 0;
    for (let i = 0; i < n; i++) {
      r += (a[i] - (lambda + sigma) * b[i]) ** 2;
      z += (lambda * b[i]) ** 2;
    }
    return Math.sqrt(r / z);
  };
  return {
    modes: found,
    n,
    id,
    slit,
    NX,
    NY,
    H,
    dof,
    kind,
    area,
    volume,
    steps,
    L,
    residual,
    ms: { assemble: t1 - t0, factor: t2 - t1, modes: t3 - t2 },
  };
}

// Cut the metal along the grid. An element whose metal falls into separate pieces becomes several elements in the
// same place, each with nodes of its own; elements next to each other share the nodes of their common side only if
// metal really crosses it. Without this, two strokes a hair apart would be glued together by the grid.
function split({ gx, gy, s, cover, metal, fine }) {
  const NX = 2 * gx + 1,
    id = new Int32Array(NX * (2 * gy + 1)).fill(-1),
    FW = gx * fine,
    per = fine / s,
    own = new Int32Array(FW * gy * fine).fill(-1),
    found = [],
    stack = [];
  for (let j = 0; j < gy; j++)
    for (let i = 0; i < gx; i++) {
      const x0 = i * fine,
        y0 = j * fine;
      for (let y = y0; y < y0 + fine; y++)
        for (let x = x0; x < x0 + fine; x++) {
          if (!(metal[y * FW + x] > 0) || own[y * FW + x] >= 0) continue;
          const me = found.length,
            count = new Float64Array(s * s);
          stack.push(y * FW + x);
          own[y * FW + x] = me;
          while (stack.length) {
            const q = stack.pop(),
              u = q % FW,
              v = (q / FW) | 0;
            count[(((v - y0) / per) | 0) * s + (((u - x0) / per) | 0)]++;
            if (u > x0 && metal[q - 1] > 0 && own[q - 1] < 0) {
              own[q - 1] = me;
              stack.push(q - 1);
            }
            if (u < x0 + fine - 1 && metal[q + 1] > 0 && own[q + 1] < 0) {
              own[q + 1] = me;
              stack.push(q + 1);
            }
            if (v > y0 && metal[q - FW] > 0 && own[q - FW] < 0) {
              own[q - FW] = me;
              stack.push(q - FW);
            }
            if (v < y0 + fine - 1 && metal[q + FW] > 0 && own[q + FW] < 0) {
              own[q + FW] = me;
              stack.push(q + FW);
            }
          }
          found.push({ i, j, count, share: new Float64Array(s * s), sum: 0, ids: null });
        }
    }
  // share the metal of every cell between the parts that reach into it
  const total = new Float64Array(gx * s * gy * s),
    cell = (p, k) => (p.j * s + ((k / s) | 0)) * gx * s + p.i * s + (k % s);
  for (const p of found) for (let k = 0; k < s * s; k++) total[cell(p, k)] += p.count[k];
  for (const p of found)
    for (let k = 0; k < s * s; k++)
      if (p.count[k]) p.sum += p.share[k] = (cover[cell(p, k)] * p.count[k]) / total[cell(p, k)];
  // nine nodes for every part, then join them where metal crosses from one element to the next
  const up = Int32Array.from({ length: found.length * 9 }, (_, k) => k),
    top = k => {
      while (up[k] !== k) k = up[k] = up[up[k]];
      return k;
    },
    join = (a, b) => {
      a = top(a);
      b = top(b);
      if (a !== b) up[Math.max(a, b)] = Math.min(a, b);
    };
  const solid = p => found[p].sum >= 0.02 * s * s,
    seen = new Set();
  const meet = (a, b, sideA, sideB) => {
    if (a < 0 || b < 0 || !solid(a) || !solid(b)) return;
    const key = a * found.length + b;
    if (seen.has(key)) return;
    seen.add(key);
    for (let k = 0; k < 3; k++) join(9 * a + sideA[k], 9 * b + sideB[k]);
  };
  for (let y = 0; y < gy * fine; y++)
    for (let x = fine; x < FW; x += fine) meet(own[y * FW + x - 1], own[y * FW + x], [2, 5, 8], [0, 3, 6]);
  for (let y = fine; y < gy * fine; y += fine)
    for (let x = 0; x < FW; x++) meet(own[(y - 1) * FW + x], own[y * FW + x], [6, 7, 8], [0, 1, 2]);
  const nodes = [],
    number = new Map(),
    best = new Float64Array(id.length),
    parts = [];
  found.forEach((p, me) => {
    if (!solid(me)) return;
    parts.push(p);
    p.ids = new Int32Array(9);
    for (let k = 0; k < 9; k++) {
      const t = top(9 * me + k),
        a = k % 3,
        b = (k / 3) | 0,
        q = (2 * p.j + b) * NX + 2 * p.i + a;
      let at = number.get(t);
      if (at === undefined) {
        number.set(t, (at = nodes.length));
        nodes.push(q);
      }
      p.ids[k] = at;
      // where several nodes share a place, the map for drawing and listening keeps the one with the most metal around
      let near = 1e-9;
      for (let c = 0; c < s * s; c++)
        near +=
          p.share[c] / (0.05 + (((c % s) + 0.5) / s - a / 2) ** 2 + ((((c / s) | 0) + 0.5) / s - b / 2) ** 2);
      if (near > best[q]) {
        best[q] = near;
        id[q] = at;
      }
    }
  });
  return { parts, nodes, id };
}

function dissect(nodes, NX) {
  const order = [];
  (function cut(list) {
    let x0 = 1e9,
      x1 = -1,
      y0 = 1e9,
      y1 = -1;
    for (const k of list) {
      const q = nodes[k],
        x = q % NX,
        y = (q / NX) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const across = x1 - x0 >= y1 - y0,
      at = k => (across ? nodes[k] % NX : (nodes[k] / NX) | 0),
      lo = across ? x0 : y0,
      hi = across ? x1 : y1;
    let best = -1,
      score = Infinity;
    if (list.length > 24 && hi - lo >= 4) {
      const cnt = new Int32Array(hi - lo + 1);
      for (const k of list) cnt[at(k) - lo]++;
      const half = list.length / 2;
      let before = 0;
      for (let v = 0; v <= hi - lo; v++) {
        if ((v + lo) % 2 === 0 && v > 0 && v < hi - lo) {
          // element edges only
          const lopsided = Math.abs(before + cnt[v] / 2 - half) / half,
            cost = cnt[v] * (1 + 1.5 * lopsided);
          if (lopsided < 0.6 && cost < score) {
            score = cost;
            best = v + lo;
          }
        }
        before += cnt[v];
      }
    }
    if (best < 0) {
      order.push(...list);
      return;
    }
    const A = [],
      B = [],
      S = [];
    for (const k of list) {
      const v = at(k);
      (v < best ? A : v > best ? B : S).push(k);
    }
    cut(A);
    cut(B);
    order.push(...S);
  })(nodes.map((_, k) => k));
  return order;
}

// Sparse factorisation A = L D L', one finished column after the other. The matrix comes as its upper triangle.
function factor(n, Ap, Ai, Ax) {
  // Turned round: what stands below the diagonal in every column, rows ascending.
  const Bp = new Int32Array(n + 1),
    D = new Float64Array(n);
  for (let k = 0; k < n; k++) for (let p = Ap[k]; p < Ap[k + 1]; p++) if (Ai[p] < k) Bp[Ai[p] + 1]++;
  for (let j = 0; j < n; j++) Bp[j + 1] += Bp[j];
  const Bi = new Int32Array(Bp[n]),
    Bx = new Float64Array(Bp[n]),
    fill = Bp.slice(0, n);
  for (let k = 0; k < n; k++)
    for (let p = Ap[k]; p < Ap[k + 1]; p++) {
      const j = Ai[p];
      if (j === k) D[k] += Ax[p];
      else {
        Bi[fill[j]] = k;
        Bx[fill[j]++] = Ax[p];
      }
    }

  // Where L has numbers. A column reaches as far as its own part of the matrix and every column that ends in it:
  // the first row below the diagonal says which column takes over the rest.
  const Lp = new Int32Array(n + 1),
    parent = new Int32Array(n).fill(-1),
    child = new Int32Array(n).fill(-1),
    sibling = new Int32Array(n).fill(-1),
    seen = new Int32Array(n).fill(-1);
  let Li = new Int32Array(Math.max(1024, 12 * Bp[n]));
  for (let j = 0; j < n; j++) {
    const from = Lp[j];
    let to = from;
    if (Li.length < from + n) {
      const more = new Int32Array(2 * Li.length + n);
      more.set(Li);
      Li = more;
    }
    seen[j] = j;
    for (let c = child[j]; c >= 0; c = sibling[c])
      for (let p = Lp[c] + 1; p < Lp[c + 1]; p++) if (seen[Li[p]] !== j) seen[(Li[to++] = Li[p])] = j;
    const inherited = to;
    for (let p = Bp[j]; p < Bp[j + 1]; p++) if (seen[Bi[p]] !== j) seen[(Li[to++] = Bi[p])] = j;
    // One child and nothing new: the rows are in order already.
    if (to > inherited || (child[j] >= 0 && sibling[child[j]] >= 0)) Li.subarray(from, to).sort();
    Lp[j + 1] = to;
    if (to > from) {
      const up = (parent[j] = Li[from]);
      sibling[j] = child[up];
      child[up] = j;
    }
  }

  // The numbers. Column j is its part of the matrix minus what the finished columns with an entry in row j take away.
  // Each of those waits in the queue of the next row it has an entry in.
  const Lx = new Float64Array(Lp[n]),
    sum = new Float64Array(n),
    at = new Int32Array(n),
    queue = new Int32Array(n).fill(-1),
    after = new Int32Array(n);
  for (let j = 0; j < n; j++) {
    const from = Lp[j],
      to = Lp[j + 1];
    let d = D[j];
    for (let p = Bp[j]; p < Bp[j + 1]; p++) sum[Bi[p]] = Bx[p];
    for (let c = queue[j]; c >= 0;) {
      const next = after[c],
        here = at[c]++,
        end = Lp[c + 1],
        l = Lx[here] * D[c];
      d -= l * Lx[here];
      for (let p = here + 1; p < end; p++) sum[Li[p]] -= l * Lx[p];
      if (here + 1 < end) {
        const row = Li[here + 1];
        after[c] = queue[row];
        queue[row] = c;
      }
      c = next;
    }
    if (!(d > 0)) throw new Error('stiffness matrix is not positive definite');
    D[j] = d;
    for (let p = from; p < to; p++) {
      Lx[p] = sum[Li[p]] / d;
      sum[Li[p]] = 0;
    }
    if (to > from) {
      const row = Li[from];
      at[j] = from;
      after[j] = queue[row];
      queue[row] = j;
    }
  }
  // The unknowns of one node (and often of neighbouring nodes) share their pattern. Solve by such runs of
  // columns: up to four columns at a time cuts the memory traffic, and this loop is where the time goes.
  const height = j => Lp[j + 1] - Lp[j],
    runs = [];
  for (let j = 0; j < n;) {
    let w = 1;
    while (w < 4 && j + w < n && parent[j + w - 1] === j + w && height(j + w - 1) === height(j + w) + 1) w++;
    runs.push(j, w);
    j += w;
  }
  const R = Int32Array.from(runs);
  const solveK = b => {
    for (let r = 0; r < R.length; r += 2) {
      const j = R[r],
        w = R[r + 1],
        last = j + w - 1,
        from = Lp[last],
        len = Lp[last + 1] - from;
      for (let a = 0; a < w; a++) {
        const v = b[j + a],
          p0 = Lp[j + a];
        for (let c = a + 1; c < w; c++) b[j + c] -= Lx[p0 + c - a - 1] * v;
      }
      if (w === 4) {
        const p0 = Lp[j] + 3,
          p1 = Lp[j + 1] + 2,
          p2 = Lp[j + 2] + 1,
          v0 = b[j],
          v1 = b[j + 1],
          v2 = b[j + 2],
          v3 = b[j + 3];
        for (let k = 0; k < len; k++)
          b[Li[from + k]] -= Lx[p0 + k] * v0 + Lx[p1 + k] * v1 + Lx[p2 + k] * v2 + Lx[from + k] * v3;
      } else
        for (let a = 0; a < w; a++) {
          const v = b[j + a],
            p = Lp[j + a] + w - 1 - a;
          for (let k = 0; k < len; k++) b[Li[from + k]] -= Lx[p + k] * v;
        }
    }
    for (let j = 0; j < n; j++) b[j] /= D[j];
    for (let r = R.length - 2; r >= 0; r -= 2) {
      const j = R[r],
        w = R[r + 1],
        last = j + w - 1,
        from = Lp[last],
        len = Lp[last + 1] - from;
      if (w === 4) {
        const p0 = Lp[j] + 3,
          p1 = Lp[j + 1] + 2,
          p2 = Lp[j + 2] + 1;
        let v0 = 0,
          v1 = 0,
          v2 = 0,
          v3 = 0;
        for (let k = 0; k < len; k++) {
          const y = b[Li[from + k]];
          v0 += Lx[p0 + k] * y;
          v1 += Lx[p1 + k] * y;
          v2 += Lx[p2 + k] * y;
          v3 += Lx[from + k] * y;
        }
        b[j] -= v0;
        b[j + 1] -= v1;
        b[j + 2] -= v2;
        b[j + 3] -= v3;
      } else
        for (let a = 0; a < w; a++) {
          let v = 0;
          const p = Lp[j + a] + w - 1 - a;
          for (let k = 0; k < len; k++) v += Lx[p + k] * b[Li[from + k]];
          b[j + a] -= v;
        }
      for (let a = w - 2; a >= 0; a--) {
        let v = b[j + a];
        const p0 = Lp[j + a];
        for (let c = a + 1; c < w; c++) v -= Lx[p0 + c - a - 1] * b[j + c];
        b[j + a] = v;
      }
    }
  };
  return { L: Lp[n], solveK };
}

// Block Lanczos on (K + sigma M)^-1 M, which turns the lowest modes into the largest eigenvalues. Two
// starting vectors, because symmetric shapes such as an O have modes in pairs and one vector can only
// ever see one of a pair.
function lanczos({ n, solveK, mulM, sigma, count }) {
  const want = Math.min(count + 3, n - 2),
    steps = Math.min(n, 2 * want + 24);
  const V = new Float64Array(steps * n),
    MV = new Float64Array(steps * n),
    T = new Float64Array(steps * steps),
    h = new Float64Array(steps);
  const row = (A, k) => A.subarray(k * n, k * n + n);
  let seed = 12345,
    m = 0;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5;
  // take away from v whatever the vectors found so far already explain (four at a time, for speed)
  const project = (v, from) => {
    let j = from;
    for (; j + 4 <= m; j += 4) {
      const a = j * n,
        b = a + n,
        c = b + n,
        d = c + n;
      let p = 0,
        q = 0,
        r = 0,
        s = 0;
      for (let i = 0; i < n; i++) {
        const x = v[i];
        p += MV[a + i] * x;
        q += MV[b + i] * x;
        r += MV[c + i] * x;
        s += MV[d + i] * x;
      }
      for (let i = 0; i < n; i++) v[i] -= p * V[a + i] + q * V[b + i] + r * V[c + i] + s * V[d + i];
      h[j] += p;
      h[j + 1] += q;
      h[j + 2] += r;
      h[j + 3] += s;
    }
    for (; j < m; j++) {
      const a = j * n;
      let p = 0;
      for (let i = 0; i < n; i++) p += MV[a + i] * v[i];
      for (let i = 0; i < n; i++) v[i] -= p * V[a + i];
      h[j] += p;
    }
  };
  const add = (v, column) => {
    h.fill(0);
    project(v, Math.max(0, m - 4));
    project(v, 0);
    if (column < 0) project(v, 0);
    const mv = row(MV, m);
    mulM(v, mv);
    let norm = 0;
    for (let i = 0; i < n; i++) norm += v[i] * mv[i];
    norm = Math.sqrt(Math.max(norm, 0));
    if (norm < 1e-13) return false;
    const to = row(V, m);
    for (let i = 0; i < n; i++) {
      to[i] = v[i] / norm;
      mv[i] /= norm;
    }
    if (column >= 0) {
      for (let j = 0; j < m; j++) T[j * steps + column] = h[j];
      T[m * steps + column] = norm;
    }
    m++;
    return true;
  };
  const w = new Float64Array(n);
  for (let b = 0; b < 2; b++) {
    for (let i = 0; i < n; i++) w[i] = random();
    solveK(w);
    add(w, -1);
  }
  for (let c = 0; m < steps; c++) {
    w.set(row(MV, c));
    solveK(w);
    if (!add(w, c)) break;
  }
  for (let c = Math.max(0, m - 2); c < m; c++) {
    w.set(row(MV, c));
    solveK(w);
    h.fill(0);
    project(w, 0);
    for (let j = 0; j < m; j++) T[j * steps + c] = h[j];
  }
  const S = new Float64Array(m * m);
  for (let i = 0; i < m; i++)
    for (let j = i; j < m; j++) S[i * m + j] = S[j * m + i] = T[i * steps + j] || T[j * steps + i];
  const { values, vectors } = eigen(S, m),
    found = [];
  for (const k of [...values.keys()].sort((a, b) => values[b] - values[a])) {
    if (found.length >= count || values[k] <= 0) break;
    const lambda = 1 / values[k] - sigma;
    if (lambda < sigma * 1e-3) continue; // rigid motion
    const x = new Float64Array(n);
    for (let j = 0; j < m; j++) {
      const c = vectors[j * m + k],
        a = j * n;
      for (let i = 0; i < n; i++) x[i] += c * V[a + i];
    }
    found.push({ lambda, x });
  }
  return { found, steps: m };
}

// Eigenvalues and vectors of a small dense symmetric matrix: Householder tridiagonalisation, then implicit
// QL (EISPACK's tred2 and tql2, after JAMA by The MathWorks and NIST, public domain). z ends up holding the vectors in its columns.
function eigen(A, n) {
  const z = Float64Array.from(A),
    d = new Float64Array(n),
    e = new Float64Array(n);
  for (let j = 0; j < n; j++) d[j] = z[(n - 1) * n + j];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0,
      h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) {
      e[i] = d[i - 1];
      for (let j = 0; j < i; j++) {
        d[j] = z[(i - 1) * n + j];
        z[i * n + j] = 0;
        z[j * n + i] = 0;
      }
    } else {
      for (let k = 0; k < i; k++) {
        d[k] /= scale;
        h += d[k] * d[k];
      }
      let f = d[i - 1],
        g = Math.sqrt(h);
      if (f > 0) g = -g;
      e[i] = scale * g;
      h -= f * g;
      d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j];
        z[j * n + i] = f;
        g = e[j] + z[j * n + j] * f;
        for (let k = j + 1; k <= i - 1; k++) {
          g += z[k * n + j] * d[k];
          e[k] += z[k * n + j] * f;
        }
        e[j] = g;
      }
      f = 0;
      for (let j = 0; j < i; j++) {
        e[j] /= h;
        f += e[j] * d[j];
      }
      const hh = f / (h + h);
      for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) {
        f = d[j];
        g = e[j];
        for (let k = j; k <= i - 1; k++) z[k * n + j] -= f * e[k] + g * d[k];
        d[j] = z[(i - 1) * n + j];
        z[i * n + j] = 0;
      }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    z[(n - 1) * n + i] = z[i * n + i];
    z[i * n + i] = 1;
    const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = z[k * n + i + 1] / h;
      for (let j = 0; j <= i; j++) {
        let g = 0;
        for (let k = 0; k <= i; k++) g += z[k * n + i + 1] * z[k * n + j];
        for (let k = 0; k <= i; k++) z[k * n + j] -= g * d[k];
      }
    }
    for (let k = 0; k <= i; k++) z[k * n + i + 1] = 0;
  }
  for (let j = 0; j < n; j++) {
    d[j] = z[(n - 1) * n + j];
    z[(n - 1) * n + j] = 0;
  }
  z[(n - 1) * n + n - 1] = 1;
  e[0] = 0;
  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  e[n - 1] = 0;
  let f = 0,
    tst = 0;
  const eps = 2 ** -52;
  for (let l = 0; l < n; l++) {
    tst = Math.max(tst, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n && Math.abs(e[m]) > eps * tst) m++;
    if (m > l)
      do {
        let g = d[l],
          p = (d[l + 1] - g) / (2 * e[l]),
          r = Math.hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r);
        d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h;
        p = d[m];
        let c = 1,
          c2 = 1,
          c3 = 1,
          s = 0,
          s2 = 0;
        const el1 = e[l + 1];
        for (let i = m - 1; i >= l; i--) {
          c3 = c2;
          c2 = c;
          s2 = s;
          g = c * e[i];
          h = c * p;
          r = Math.sqrt(p * p + e[i] * e[i]);
          e[i + 1] = s * r;
          s = e[i] / r;
          c = p / r;
          p = c * d[i] - s * g;
          d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = 0, a = i; k < n; k++, a += n) {
            h = z[a + 1];
            z[a + 1] = s * z[a] + c * h;
            z[a] = c * z[a] - s * h;
          }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1;
        e[l] = s * p;
        d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst);
    d[l] += f;
    e[l] = 0;
  }
  return { values: d, vectors: z };
}

// Turn an "is this point metal?" function into the grid that solve() wants. `cells` elements span `width`.
export function grid(inside, { width, height = width, cells = 16, s = 4, oversample = 4 }) {
  const H = width / cells,
    gx = cells,
    gy = Math.max(1, Math.ceil(height / H - 1e-9)),
    W = gx * s,
    k = oversample;
  const cover = new Float32Array(W * gy * s);
  for (let j = 0; j < gy * s; j++)
    for (let i = 0; i < W; i++) {
      let hit = 0;
      for (let b = 0; b < k; b++)
        for (let a = 0; a < k; a++)
          if (inside(((i + (a + 0.5) / k) / s) * H, ((j + (b + 0.5) / k) / s) * H)) hit++;
      cover[j * W + i] = hit / (k * k);
    }
  return { gx, gy, H, s, cover };
}

// Frequency in hertz of a mode of a body made of `metal` { E, rho } and scaled by `size` metres per unit.
export const hertz = (lambda, { E, rho }, size = 1) => Math.sqrt((lambda * E) / rho) / (2 * Math.PI * size);
