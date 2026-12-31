// Makes the pictures in docs/ from the running page.   node tools/pictures.mjs        needs playwright
// The diagram is drawn from the solver's own numbers for the letter a.
import { fileURLToPath } from 'node:url';
import { launch, open, serve } from '../tests/page/open.js';
const server = await serve(),
  browser = await launch(),
  docs = fileURLToPath(new URL('../docs/', import.meta.url)),
  only = process.argv[2];

async function photo(out, [width, height, scale], hash, dark = false) {
  const c = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      colorScheme: dark ? 'dark' : 'light',
    }),
    page = await c.newPage();
  await page.goto(`${server.url}?test&still#${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.cast);
  if (out === 'card.jpg')
    await page.evaluate(() => {
      document.getElementById('desk').style.visibility = 'hidden';
    });
  await page.evaluate(card => {
    if (card) {
      document.getElementById('desk').style.display = 'none';
      dispatchEvent(new Event('resize'));
    }
    for (let i = 0; i < 400; i++) peep.step(1 / 60);
    peep.paint();
  }, out === 'card.jpg');
  if (out === 'card.jpg')
    await page.evaluate(() => {
      const p = document.body.appendChild(document.createElement('p'));
      p.textContent = 'type your name. ring it.';
      p.style.cssText = 'position:fixed;right:52px;bottom:22px;margin:0;font:46px/1.2 PealWords;color:#17211d';
    });
  await page.screenshot({ path: docs + out, type: 'jpeg', quality: 88 });
  await c.close();
  console.log(out);
}

async function how() {
  const { page, close } = await open(browser, server.url, { hash: 'a', query: 'test&still' });
  const url = await page.evaluate(async () => {
    const [{ mesh, at }, { solvePiece }, V, L, { metals, sizes }] = await Promise.all(
      ['shape', 'caster', 'voice', 'loud', 'metals'].map(f => import(`/js/${f}.js`)),
    );
    const body = peep.bodies[0],
      { p, modes } = body,
      em = sizes.chair.em,
      m = mesh(p),
      W = 1720,
      H = 520,
      S = 2,
      c = Object.assign(document.createElement('canvas'), { width: W * S, height: H * S }),
      g = c.getContext('2d');
    g.scale(S, S);
    const ink = '#17211d',
      soft = '#4a5a53',
      paper = '#dfe4dd';
    await document.fonts.load('24px PealWords');
    g.fillStyle = paper;
    g.fillRect(0, 0, W, H);
    const say = (text, x, y, size = 23, colour = ink, align = 'left') => {
      g.font = `${size}px PealWords`;
      g.fillStyle = colour;
      g.textAlign = align;
      g.fillText(text, x, y);
    };
    // paint a function of the place on the letter
    const fill = (x0, y0, size, colour) => {
      const n = Math.round(size * S),
        img = g.createImageData(n, n),
        px = Math.max(p.bottom - p.top, p.right - p.left) * 1.04,
        cx = (p.left + p.right) / 2,
        cy = (p.top + p.bottom) / 2;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const x = cx + (i / n - 0.5) * px,
            y = cy + (j / n - 0.5) * px,
            d = at(p, p.sdf, x, y),
            a = Math.max(0, Math.min(1, 0.5 - (d * n) / px)),
            q = 4 * (j * n + i),
            [r, gg, b] = a > 0 ? colour(x, y) : [0, 0, 0],
            back = [223, 228, 221];
          [r, gg, b].forEach((v, k) => {
            img.data[q + k] = back[k] + (v - back[k]) * a;
          });
          img.data[q + 3] = 255;
        }
      g.putImageData(img, x0 * S, y0 * S);
      return { px, cx, cy };
    };
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
      top = 70,
      big = 330,
      bronze = [176, 112, 40],
      teal = [38, 88, 96],
      pale = [236, 236, 224];
    // 1 the thickness  2 the grid
    let thickest = 0;
    for (let q = 0; q < p.dome.length; q++) thickest = Math.max(thickest, p.dome[q]);
    const thin = (x, y) => Math.min(1, at(p, p.dome, x, y) / thickest);
    fill(50, top, big, (x, y) => mix([112, 66, 20], [240, 190, 104], thin(x, y)));
    const f = fill(450, top, big, () => [196, 204, 196]),
      X = x => 450 + ((x - f.cx) / f.px + 0.5) * big,
      Y = y => top + ((y - f.cy) / f.px + 0.5) * big;
    g.strokeStyle = ink;
    g.lineWidth = 0.8;
    let squares = 0;
    for (let j = 0; j < m.gy; j++)
      for (let i = 0; i < m.gx; i++) {
        let any = 0;
        for (let b = 0; b < m.s; b++)
          for (let a = 0; a < m.s; a++) any += m.cover[(j * m.s + b) * m.gx * m.s + i * m.s + a];
        if (any < 0.02 * m.s * m.s) continue;
        squares++;
        g.strokeRect(X(m.ox + i * m.H), Y(m.oy + j * m.H), (m.H / f.px) * big, (m.H / f.px) * big);
      }
    // 3 four movements
    const metal = metals.bronze,
      voice = V.voice(modes, metal, em),
      small = 152;
    [0, 2, 4, 8].forEach((k, i) => {
      const x0 = 860 + (i & 1) * 186,
        y0 = top - 8 + (i >> 1) * 194;
      let most = 0;
      for (let q = 0; q < modes.pts.length; q += 3)
        most = Math.max(most, Math.abs(V.shapeAt(modes, modes.w, 1, k, modes.pts[q], modes.pts[q + 1])));
      fill(x0, y0, small, (x, y) => {
        const v = V.shapeAt(modes, modes.w, 1, k, x, y) / most,
          t = Math.min(1, Math.abs(v) * 1.5) ** 0.75;
        return mix(pale, v > 0 ? bronze : teal, t);
      });
      say(Math.round(voice.freq[k]) + ' Hz', x0 + small / 2, y0 + small + 23, 19, ink, 'center');
    });
    // 4 each tone dying away, and what comes out
    const tau = L.contact(metal, em, 0.45),
      spot = L.sweet(body, tau),
      ring = new peep.Ring(48000);
    ring.handle({ type: 'room', size: 0.4, wet: 0 });
    ring.handle({ type: 'voice', id: 1, ...voice });
    const push = L.blow(body, spot.x, spot.y, [0, 0, 1], 0.5);
    const x0 = 1300,
      w = 370,
      y = top - 4;
    let line = 0;
    for (const k of [0, 2, 4, 8]) {
      const mid = y + 24 + line * 47,
        a = push[k] * L.pulse(voice.freq[k], tau) * Math.hypot(voice.gain[4 * k], voice.gain[4 * k + 1]);
      push[k] && line++;
      g.beginPath();
      for (let i = 0; i <= w * 4; i++) {
        const t = (i / (w * 4)) * 0.024,
          v = Math.sign(a) * 18 * Math.sin(2 * Math.PI * voice.freq[k] * t) * Math.exp(-voice.decay[k] * t);
        g.lineTo(x0 + i / 4, mid - v);
      }
      g.strokeStyle = '#8a5a1e';
      g.lineWidth = 1.4;
      g.stroke();
    }
    ring.handle({ type: 'strike', id: 1, push, tau, at: 0, thud: -L.thud(body, 0.5, tau, em) });
    const n = 48000 * 3,
      l = new Float32Array(n),
      r = new Float32Array(n);
    ring.process(l, r);
    const mid = y + 275;
    let peak = 0;
    for (const v of l) peak = Math.max(peak, Math.abs(v));
    g.fillStyle = ink;
    for (let i = 0; i < w * 2; i++) {
      let lo = 0,
        hi = 0;
      for (let q = Math.floor((i / (w * 2)) * n); q < ((i + 1) / (w * 2)) * n; q++) {
        lo = Math.min(lo, l[q]);
        hi = Math.max(hi, l[q]);
      }
      g.fillRect(x0 + i / 2, mid - (hi / peak) * 62, 0.5, Math.max(0.8, ((hi - lo) / peak) * 62));
    }
    say('the first 0.024 seconds of each', x0, y + 205, 17, soft);
    say('all of them together, 3 seconds', x0, y + 356, 17, soft);
    for (const [x, a, b] of [
      [50, 'a solid from the outline', 'lighter is thicker'],
      [450, `a grid of ${squares} squares`, 'each knows its stiffness and weight'],
      [860, 'the ways it likes to move', 'orange up, green down, pale stands still'],
      [1300, 'the sound', `${voice.freq.filter(f => f < 20000).length} tones, each dying at its own pace`],
    ]) {
      say(a, x, 464, 25);
      say(b, x, 491, 18, soft);
    }
    return c.toDataURL('image/jpeg', 0.9);
  });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(docs + 'how.jpg', Buffer.from(url.split(',')[1], 'base64'));
  await close();
  console.log('how.jpg');
}
if (!only || only === 'photos') await photo('card.jpg', [1280, 640, 1], 'peal');
if (!only || only === 'how') await how();
await browser.close();
server.close();
