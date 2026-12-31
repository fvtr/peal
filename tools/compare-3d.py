# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "scipy", "scikit-fem", "gmsh", "fonttools", "brotli", "pillow"]
# ///
"""Is the page's plate model right? Ask a full 3D solid.

    uv run tools/compare-3d.py a e O m > docs/compare-3d.json

Takes the letter from the font file, meshes it as a solid body with quadratic tetrahedra (gmsh), solves the
free vibration of linear elasticity (scikit-fem, scipy) and prints it next to what js/modes.js finds.
Nothing is shared between the two except the outline and, for the 'cast' rows, the thickness map.
E = rho = 1 and 1 em = 1, so frequencies are pure numbers.
"""
import base64, json, pathlib, subprocess, sys, time
import numpy as np, gmsh
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from PIL import Image, ImageDraw, ImageChops
from scipy.sparse.linalg import eigsh, splu, LinearOperator
from skfem import MeshTet, Basis, ElementTetP2, ElementVector, BilinearForm
from skfem.models.elasticity import linear_elasticity, lame_parameters

ROOT = pathlib.Path(__file__).resolve().parent.parent
THICK, NU, ROUND_EASE = 0.15, 0.34, 0.034

def outline(font, ch):
    pen = DecomposingRecordingPen(font.getGlyphSet()); font.getGlyphSet()[font.getBestCmap()[ord(ch)]].draw(pen)
    em, loops, cur = font['head'].unitsPerEm, [], []
    for op, a in pen.value:
        if op == 'moveTo': cur = [a[0]]
        elif op == 'lineTo': cur.append(a[0])
        elif op == 'curveTo':
            p = [np.array(q, float) for q in (cur[-1], *a)]
            cur += [tuple((1-t)**3*p[0] + 3*(1-t)**2*t*p[1] + 3*(1-t)*t*t*p[2] + t**3*p[3]) for t in np.linspace(0, 1, 13)[1:]]
        elif op == 'qCurveTo':
            pts = [np.array(q, float) for q in a]; p0 = np.array(cur[-1], float)
            for i in range(len(pts) - 1):
                c = pts[i]; e = pts[i+1] if i == len(pts) - 2 else (pts[i] + pts[i+1]) / 2
                cur += [tuple((1-t)**2*p0 + 2*(1-t)*t*c + t*t*e) for t in np.linspace(0, 1, 8)[1:]]; p0 = e
        elif op in ('closePath', 'endPath'): loops.append(np.array(cur) / em * [1, -1]); cur = []
    # even spacing: drop points closer than 0.013 em, which rounds the outline by less than 0.001 em
    out = []
    for l in loops:
        keep = [l[0]]
        for q in l[1:]:
            if np.hypot(*(q - keep[-1])) > 0.013: keep.append(q)
        if np.hypot(*(keep[-1] - keep[0])) < 0.013: keep.pop()
        out.append(np.array(keep))
    return out

def area(l): x, y = l.T; return 0.5 * np.sum(x * np.roll(y, -1) - y * np.roll(x, -1))

def mask(loops, scale=320, over=4):
    lo = np.min([l.min(0) for l in loops], 0) - 0.24; hi = np.max([l.max(0) for l in loops], 0) + 0.24
    w, h = np.ceil((hi - lo) * scale).astype(int); outer = np.sign(area(max(loops, key=lambda l: abs(area(l)))))
    img = Image.new('L', (w * over, h * over), 0); d = ImageDraw.Draw(img)
    for l in sorted(loops, key=lambda l: -abs(area(l))): d.polygon([tuple(q) for q in (l - lo) * scale * over - 0.5], fill=255 if np.sign(area(l)) == outer else 0)
    img = img.resize((w, h), Image.BOX)
    return dict(alpha=base64.b64encode(img.tobytes()).decode(), w=int(w), h=int(h), scale=scale, ox=float(-lo[0]), oy=float(-lo[1]), nu=NU)

def solid(loops, size, height=lambda x, y: np.full_like(x, THICK / 2)):
    gmsh.initialize(); gmsh.option.setNumber('General.Terminal', 0); g = gmsh.model.geo; rings = []
    for l in sorted(loops, key=lambda l: -abs(area(l))):
        p = [g.addPoint(x, y, -1, size) for x, y in l]; rings.append(g.addCurveLoop([g.addLine(p[i], p[(i+1) % len(p)]) for i in range(len(p))]))
    s = g.addPlaneSurface(rings); g.extrude([(2, s)], 0, 0, 2, numElements=[2]); g.synchronize(); gmsh.model.mesh.generate(3)
    tag, xyz, _ = gmsh.model.mesh.getNodes(); xyz = xyz.reshape(-1, 3).T; where = np.zeros(int(tag.max()) + 1, int); where[tag.astype(int)] = np.arange(len(tag))
    _, conn = gmsh.model.mesh.getElementsByType(4); gmsh.finalize(); tets = where[conn.astype(int)].reshape(-1, 4).T
    used, tets = np.unique(tets, return_inverse=True); xyz = xyz[:, used]; tets = tets.reshape(4, -1)
    xyz[2] *= height(xyz[0], xyz[1]); return MeshTet(xyz, tets)

def modes(m, count):
    e = ElementVector(ElementTetP2()); b = Basis(m, e, intorder=4); lam, mu = lame_parameters(1.0, NU)
    K = linear_elasticity(lam, mu).assemble(b).tocsc(); M = BilinearForm(lambda u, v, w: sum(u[i] * v[i] for i in range(3))).assemble(b).tocsc()
    shift = -0.002; lu = splu((K - shift * M).tocsc(), permc_spec='MMD_AT_PLUS_A', options=dict(SymmetricMode=True), diag_pivot_thresh=0.0)
    val, vec = eigsh(K, count, M, sigma=shift, OPinv=LinearOperator(K.shape, lu.solve), tol=1e-8)
    z = b.doflocs[2]; mid = np.abs(z) < 1e-9; comp = np.arange(K.shape[0])
    axis = np.empty(K.shape[0], int)
    for i in range(3): axis[np.r_[b.nodal_dofs[i], b.edge_dofs[i]]] = i
    face, edge = [], []
    for v, x in sorted(zip(val, vec.T), key=lambda q: q[0]):
        if v < 1e-6: continue
        out = np.sum(x[mid & (axis == 2)]**2); inn = np.sum(x[mid & (axis != 2)]**2)      # on the middle plane one of the two vanishes
        (face if out > inn else edge).append(float(np.sqrt(v) / 2 / np.pi))
    return face, edge, K.shape[0]

def main(letters):
    font = TTFont(ROOT / 'fonts/block.woff2'); result = {}
    for ch in letters:
        t0 = time.time(); loops = outline(font, ch)
        big = max(loops, key=lambda l: abs(area(l))); outer = np.sign(area(big)); loops = [big] + [l for l in loops if np.sign(area(l)) != outer]     # the main piece and its holes
        page = json.loads(subprocess.run(['node', ROOT / 'tools/plate.mjs'], input=json.dumps(mask(loops)), capture_output=True, text=True, check=True).stdout)
        sdf = np.array(page['sdf']).reshape(page['h'], page['w']); dome = np.array(page['dome']).reshape(sdf.shape)
        def read(f, x, y):
            u = np.clip((x - page['x0']) * page['px'] - .5, 0, page['w'] - 1.001); v = np.clip((y - page['y0']) * page['px'] - .5, 0, page['h'] - 1.001); i, j = u.astype(int), v.astype(int); a, b = u - i, v - j
            return (f[j, i] * (1-a) + f[j, i+1] * a) * (1-b) + (f[j+1, i] * (1-a) + f[j+1, i+1] * a) * b
        def cast(x, y):
            d = np.minimum(read(sdf, x, y), 0); r = page['round']; q = r + d; q = np.where(q <= -ROUND_EASE, 0, np.where(q >= ROUND_EASE, q, (q + ROUND_EASE)**2 / 4 / ROUND_EASE)); q = np.minimum(q, r)
            return THICK / 2 - r + np.sqrt(np.maximum(0, r*r - q*q)) + read(dome, x, y)
        row = {}
        for name, size, height in (('flat', 0.055, None), ('cast', 0.032, cast)):
            f, e, n = modes(solid(loops, size, *([height] if height else [])), 26)
            row[name] = dict(unknowns3d=n, face3d=f[:12], edge3d=e[:6], face=page[f'{name} face'][:12], edge=page[f'{name} edge'][:6])
            if name == 'flat': row[name].update(faceFine=page['flat fine face'][:12], edgeFine=page['flat fine edge'][:6])
        result[ch] = row
        for name, r in row.items():
            err = lambda a, b: ' '.join(f'{100*(p/q-1):+.1f}' for p, q in zip(a, b))
            print(f"{ch} {name:5} {r['unknowns3d']:7} unknowns  face % {err(r['face'], r['face3d'])}  edge % {err(r['edge'], r['edge3d'])}", file=sys.stderr)
        print(f'{ch} took {time.time()-t0:.0f} s', file=sys.stderr)
    json.dump(result, sys.stdout, indent=1)
main(sys.argv[1:])
