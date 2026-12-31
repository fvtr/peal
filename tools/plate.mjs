// Used by compare-3d.py: reads masks as JSON on stdin, writes what the page's solver makes of them.
import { pieces, mesh, at } from '../js/shape.js';
import { solve } from '../js/modes.js';
let text = '';
for await (const c of process.stdin) text += c;
const { alpha, w, h, scale, ox, oy, nu } = JSON.parse(text);
const [p] = pieces({ alpha: Uint8Array.from(Buffer.from(alpha, 'base64')), w, h, scale, ox, oy }),
  out = { round: p.round, px: p.px, w: p.w, h: p.h, x0: p.x0, y0: p.y0, sdf: [...p.sdf], dome: [...p.dome] };
for (const [name, options] of [
  ['flat', { flat: true }],
  ['cast', {}],
  ['flat fine', { flat: true, finest: 0.03, budget: 2000 }],
])
  for (const kind of ['face', 'edge'])
    out[`${name} ${kind}`] = solve({ ...mesh(p, options), nu, kind, count: 14 }).modes.map(
      m => Math.sqrt(m.lambda) / (2 * Math.PI),
    );
process.stdout.write(JSON.stringify(out));
