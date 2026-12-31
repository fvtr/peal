// A small file server and a browser, for the page tests.
//   npm i playwright && npx playwright install
//   BROWSER=firefox SIZE=phone node --test tests/page/*.test.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const playwright = createRequire(import.meta.url)('playwright'); // require() also looks in NODE_PATH
const root = fileURLToPath(new URL('../..', import.meta.url)),
  kinds = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.json': 'application/json',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
  };
export const name = process.env.BROWSER || 'chromium',
  phone = process.env.SIZE === 'phone';
export const pages = n => ({ concurrency: Number(process.env.PAGES) || n }); // open at once. GitHub's machines get PAGES=1

export async function serve() {
  const server = http.createServer(async (q, r) => {
    let path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (path === '/') path = '/index.html';
    if (path.includes('..')) return r.writeHead(400).end();
    try {
      const data = await readFile(join(root, path));
      r.writeHead(200, { 'content-type': kinds[extname(path)] || 'text/plain' }).end(data);
    } catch {
      r.writeHead(404).end();
    }
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
export async function launch() {
  return playwright[name].launch(
    name === 'chromium'
      ? {
          args: [
            '--enable-gpu',
            '--ignore-gpu-blocklist',
            '--mute-audio',
            ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
          ],
        }
      : name === 'firefox'
        ? { firefoxUserPrefs: { 'media.volume_scale': '0.0' } }
        : {},
  );
}
export async function open(browser, url, { hash = '', query = 'test', before, wait = true } = {}) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: phone ? 2 : 1,
    hasTouch: phone,
    ...(phone && name !== 'firefox' ? { isMobile: true } : {}),
    acceptDownloads: true,
  });
  const page = await context.newPage(),
    errors = [];
  if (before) await page.addInitScript(before);
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', e => errors.push(String(e.stack || e)));
  await page.goto(`${url}?${query}${hash && '#' + hash}`);
  if (wait) await ready(page);
  return { page, errors, close: () => context.close() };
}
// every letter of the current name has a voice
export const ready = page =>
  page.waitForFunction(
    () =>
      globalThis.peep?.bodies.length &&
      peep.bodies.every(b => b.voice) &&
      document.documentElement.dataset.cast ===
        peep.state.name + '|' + peep.state.metal + '|' + peep.state.size,
    null,
    { timeout: 60000 },
  );
export async function type(page, text) {
  await page.fill('#name', text);
}
// where a letter is on the screen, at the spot a person would hit
export const spot = (page, i = 0) =>
  page.evaluate(i => {
    const row = [...peep.bodies].sort((a, b) => a.slot - b.slot || b.p.area - a.p.area),
      b = row[i],
      s = peep.sweetSpot(b),
      m = b.world,
      p = [m[0] * s.x + m[4] * s.y + m[12], m[1] * s.x + m[5] * s.y + m[13], m[2] * s.x + m[6] * s.y + m[14]],
      [u, v] = peep.scene.project(p);
    return { x: ((u + 1) / 2) * innerWidth, y: ((1 - v) / 2) * innerHeight };
  }, i);
// loudest sample over the next `ms`, measured after the sound engine. On a busy machine it waits up to ten seconds for the first one
export const listen = (page, ms = 500) =>
  page.evaluate(async ms => {
    await peep.sound.starting;
    const c = peep.sound.context,
      a = c.createAnalyser(),
      d = new Float32Array((a.fftSize = 32768));
    peep.sound.out.connect(a);
    let peak = 0,
      end = performance.now() + ms;
    const last = end + 10000;
    while (performance.now() < end || (peak < 0.02 && performance.now() < last)) {
      a.getFloatTimeDomainData(d);
      for (const v of d) peak = Math.max(peak, Math.abs(v));
      await new Promise(r => setTimeout(r, 15));
    }
    peep.sound.out.disconnect(a);
    return { peak, state: c.state };
  }, ms);
