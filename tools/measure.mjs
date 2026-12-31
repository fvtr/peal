// How fast is it on this machine?  node tools/measure.mjs            needs playwright
import os from 'node:os';
import { launch, serve } from '../tests/page/open.js';
const server = await serve(),
  browser = await launch(),
  middle = a => a.sort((x, y) => x - y)[a.length >> 1],
  out = { load: os.loadavg()[0].toFixed(0) + ' on ' + os.cpus().length + ' cores' };
const open = async (size, hash, query = 'test') => {
  const c = await browser.newContext({
      viewport: { width: size[0], height: size[1] },
      deviceScaleFactor: size[2],
    }),
    p = await c.newPage();
  let bytes = 0,
    files = 0;
  const wire = await c.newCDPSession(p);
  await wire.send('Network.enable');
  wire.on('Network.loadingFinished', e => {
    bytes += e.encodedDataLength;
    files++;
  });
  const t = Date.now();
  await p.goto(`${server.url}?${query}#${hash}`);
  return { p, c, t, weight: () => [bytes, files] };
};
const cast = p =>
  p.waitForFunction(
    () =>
      document.documentElement.dataset.cast?.startsWith(peep.state.name + '|') &&
      peep.bodies.every(b => b.voice),
    null,
    { timeout: 60000 },
  );

// from opening the page to hearing it, clicking as soon as there is something to click
const first = [];
for (let i = 0; i < 3; i++) {
  const { p, c, weight } = await open([1440, 900, 1], 'peal');
  first.push(
    await p.evaluate(async () => {
      while (!globalThis.peep?.bodies.length) await new Promise(r => setTimeout(r, 5));
      document.getElementById('ring').click();
      await peep.sound.starting;
      const a = peep.sound.context.createAnalyser(),
        d = new Float32Array(2048);
      peep.sound.out.connect(a);
      for (;;) {
        a.getFloatTimeDomainData(d);
        if (d.some(v => Math.abs(v) > 0.002)) return performance.now();
        await new Promise(r => setTimeout(r, 4));
        if (!peep.bodies.some(b => b.pending || b.ring)) document.getElementById('ring').click();
      }
    }),
  );
  if (!i)
    out['page, uncompressed'] = weight()
      .map((v, k) => (k ? v + ' files' : (v / 1000).toFixed(0) + ' kB'))
      .join(', ');
  await c.close();
}
out['first sound after opening'] = first.map(v => (v / 1000).toFixed(2) + ' s').join(', ');

// eight different letters nobody has cast before: typed the moment the page is open, while the workers are still cold, and a few seconds later
for (const [when, wait] of [
  ['at once', 400],
  ['4 s after opening', 4000],
]) {
  const eight = [];
  for (const name of ['winthrop', 'bagelduc', 'majkwyvo']) {
    const { p, c } = await open([1440, 900, 1], 'z');
    await cast(p);
    await p.waitForTimeout(wait);
    eight.push(
      await p.evaluate(async name => {
        let late = 0,
          then = performance.now();
        const id = setInterval(() => {
          late = Math.max(late, performance.now() - then - 10);
          then = performance.now();
        }, 10);
        const i = document.getElementById('name');
        i.value = name;
        const t = performance.now();
        i.dispatchEvent(new Event('input'));
        while (!document.documentElement.dataset.cast.startsWith(name + '|'))
          await new Promise(r => setTimeout(r, 4));
        clearInterval(id);
        return [performance.now() - t, late];
      }, name),
    );
    await c.close();
  }
  out[`eight new letters, ${when}`] = eight.map(v => (v[0] / 1000).toFixed(2) + ' s').join(', ');
  out[`page held up, ${when}`] = eight.map(v => v[1].toFixed(0) + ' ms').join(', ');
}

// the picture: time for one whole frame with every letter vibrating, until the graphics card has finished
for (const [what, size] of [
  ['desktop 1440x900 @2', [1440, 900, 2]],
  ['desktop 1440x900 @1', [1440, 900, 1]],
  ['phone 390x844 @2.5', [390, 844, 2.5]],
]) {
  const { p, c } = await open(size, 'wilhelm', 'test&still');
  await cast(p);
  const ms = await p.evaluate(() => {
    const gl = peep.scene.gl,
      px = new Uint8Array(4),
      list = [];
    document.getElementById('slow').click();
    for (let i = 0; i < 90; i++) {
      if (i % 30 === 0)
        for (const b of peep.bodies) {
          const s = peep.sweetSpot(b);
          peep.strike(b, s.x, s.y, [0, 0, 1], 1);
        }
      const t = performance.now();
      peep.step(1 / 60);
      peep.paint();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i > 20) list.push(performance.now() - t);
    }
    return list;
  });
  out[what] =
    `${middle([...ms]).toFixed(1)} ms a frame, slowest tenth ${ms.sort((a, b) => a - b)[Math.floor(ms.length * 0.9)].toFixed(1)} ms`;
  await c.close();
}
// and as it runs by itself
for (const [what, size] of [
  ['desktop, running', [1440, 900, 2]],
  ['phone, running', [390, 844, 2.5]],
]) {
  const { p, c } = await open(size, 'wilhelm');
  await cast(p);
  out[what] = await p.evaluate(async () => {
    document.getElementById('ring').click();
    let n = 0;
    const t = performance.now();
    while (performance.now() - t < 2500) {
      await new Promise(requestAnimationFrame);
      n++;
    }
    return (n / 2.5).toFixed(0) + ' frames a second, sharpness ' + peep.quality.toFixed(2);
  });
  await c.close();
}
out['load after'] = os.loadavg()[0].toFixed(0);
console.log(
  Object.entries(out)
    .map(([k, v]) => k.padEnd(40) + v)
    .join('\n'),
);
await browser.close();
server.close();
