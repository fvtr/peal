// Records a scene from the page, frame by frame, with its sound. Nothing runs in real time: the page is told to move
// on by exactly one frame, so the film is smooth on any machine and comes out the same every time.
//   node tools/demo.mjs out.mp4 [1280x720] [scene]        needs playwright and ffmpeg
//   node tools/demo.mjs docs/demo.webp 1280x800 loop      960 wide, a silent picture that starts again where it ends; needs cwebp and webpmux
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, serve } from '../tests/page/open.js';

const [out = 'demo.mp4', size = '1280x720', scene = 'name'] = process.argv.slice(2),
  [width, height] = size.split('x').map(Number),
  still = out.endsWith('.webp'),
  FPS = still ? 20 : 60;
// [second, what to do]. strike: letter, where across it (-1..1), how hard
const scenes = {
  name: {
    hash: 'o',
    seconds: 17,
    dark: false,
    plot: [
      [0.0, 'set', ''],
      [0.5, 'set', 'o'],
      [0.68, 'set', 'ot'],
      [0.84, 'set', 'ott'],
      [1.02, 'set', 'otto'],
      [3.0, 'strike', 0, 0.45],
      [3.6, 'strike', 1, 0.5],
      [4.15, 'strike', 2, 0.5],
      [4.7, 'strike', 3, 0.6],
      [6.6, 'slow', true],
      [6.9, 'strike', 0, 0.9],
      [7.4, 'strike', 3, 0.8],
      [10.4, 'slow', false],
      [10.6, 'sand', true],
      [12.0, 'tone', 7],
      [14.4, 'tone', 4],
    ],
  },
  // starts with the name hanging there, because the first frame is also the still picture
  loop: {
    hash: 'leo',
    seconds: 9,
    dark: false,
    plot: [
      [0.0, 'settle'],
      [0.5, 'slow', true],
      [0.55, 'strike', 0, 0.9],
      [1.15, 'strike', 2, 0.8],
      [2.7, 'slow', false],
      [2.7, 'sand', true],
      [3.4, 'tone', 5],
      [5.5, 'sand', false],
      [5.6, 'set', ''],
      [6.4, 'set', 'l'],
      [6.6, 'set', 'le'],
      [6.8, 'set', 'leo'],
    ],
  },
  peal: {
    hash: 'mina',
    seconds: 9,
    dark: true,
    plot: [
      [0.8, 'peal'],
      [4.4, 'peal'],
    ],
  },
};
const { hash, seconds, dark, plot } = scenes[scene],
  server = await serve(),
  browser = await launch();
const page = await (
  await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    colorScheme: dark ? 'dark' : 'light',
  })
).newPage();
page.on('pageerror', e => console.error(String(e)));
await page.goto(`${server.url}?test&still#${hash}`);
const cast = () =>
  page.waitForFunction(
    () =>
      document.documentElement.dataset.cast?.startsWith(peep.state.name + '|') &&
      peep.bodies.every(b => b.voice),
    null,
    { timeout: 60000 },
  );
await cast();
await page.evaluate(() => {
  // the sound engine runs here, in step with the picture
  const ring = new peep.Ring(48000),
    parts = [];
  peep.sound.start = async () => true;
  peep.sound.send = (...m) => m.forEach(v => ring.handle(v));
  peep.sound.queue.splice(0).forEach(v => ring.handle(v));
  // the page's own hammer swings by the clock on the wall, so here it is moved by hand: lifted, down, gone
  const hammer = document.getElementById('hammer'),
    arm = hammer.firstElementChild,
    swings = [];
  let now = 0;
  arm.style.animation = 'none';
  globalThis.lift = (letter, at) => swings.push([letter, at]);
  const swing = () => {
    const s = swings.find(([, at]) => now > at - 0.25 && now < at + 0.4);
    hammer.classList.toggle('on', !!s);
    if (!s) return;
    const row = [...peep.bodies].sort((p, q) => p.slot - q.slot || q.p.area - p.p.area),
      b = row[s[0]];
    if (!b?.voice) return;
    const p = peep.sweetSpot(b),
      m = b.world,
      [u, v] = peep.scene.project(
        [0, 1, 2].map(i => m[i] * p.x + m[4 + i] * p.y + m[8 + i] * 0.08 + m[12 + i]),
      ),
      up = Math.max(0, Math.min(1, now < s[1] ? (s[1] - now) / 0.08 : (now - s[1]) / 0.25));
    hammer.style.transform = `translate(${((u + 1) / 2) * innerWidth}px, ${((1 - v) / 2) * innerHeight}px)`;
    arm.style.transform = `rotate(${14 - 40 * up}deg)`;
  };
  globalThis.next = dt => {
    now += dt;
    const n = Math.round(dt * 48000),
      L = new Float32Array(n),
      R = new Float32Array(n);
    for (let i = 0, k = Math.round(dt * 60); i < k; i++) peep.step(dt / k);
    peep.paint();
    swing();
    ring.process(L, R);
    parts.push([L, R]);
  };
  globalThis.sound = async () => {
    const n = parts.reduce((s, p) => s + p[0].length, 0),
      L = new Float32Array(n),
      R = new Float32Array(n);
    let at = 0;
    for (const [l, r] of parts) {
      L.set(l, at);
      R.set(r, at);
      at += l.length;
    }
    const b = new Uint8Array(await peep.wav({ rate: 48000, L, R }).arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return btoa(s);
  };
  globalThis.act = (what, a, b) => {
    const row = [...peep.bodies].sort((p, q) => p.slot - q.slot || q.p.area - p.p.area);
    if (what === 'settle') {
      document.getElementById('name').dispatchEvent(new Event('input'));
      for (let i = 0; i < 600; i++) peep.step(1 / 60);
    }
    if (what === 'set') {
      const i = document.getElementById('name');
      i.value = a;
      i.dispatchEvent(new Event('input'));
    }
    if (what === 'strike') {
      const s = peep.sweetSpot(row[a]);
      peep.strike(row[a], s.x, s.y, [0, 0, 1], b);
    }
    if (what === 'slow') document.getElementById('slow').click();
    if (what === 'sand') document.getElementById('sand').click();
    if (what === 'tone') document.querySelectorAll('#partials button')[a].click();
    if (what === 'peal') peep.peal();
  };
});
for (const [at, what, letter] of plot)
  if (what === 'strike') await page.evaluate(a => lift(...a), [letter, at]);
const todo = [...plot],
  turn = async f => {
    while (todo.length && todo[0][0] <= f / FPS) {
      const [, ...what] = todo.shift();
      await page.evaluate(w => act(...w), what);
      if (what[0] === 'set' && what[1]) {
        await page.waitForTimeout(30);
        await cast();
      }
    }
    await page.evaluate(dt => next(dt), 1 / FPS);
  };
if (still) {
  const camera = await page.context().newCDPSession(page),
    dir = await mkdtemp(join(tmpdir(), 'peal-')),
    files = [];
  for (let f = 0; f < seconds * FPS; f++) {
    await turn(f);
    files.push(join(dir, String(f).padStart(4, '0') + '.png'));
    await writeFile(
      files.at(-1),
      Buffer.from(
        (await camera.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data,
        'base64',
      ),
    );
  }
  await browser.close();
  server.close();
  // every frame is a complete picture: tools that only store what changed leave stale squares on a smooth wall
  const run = (tool, args) =>
      new Promise((ok, no) =>
        spawn(tool, args, { stdio: ['ignore', 'ignore', 'inherit'] }).on('close', code =>
          code ? no(new Error(tool + ' failed')) : ok(),
        ),
      ),
    small = files.map(f => f.replace('.png', '.webp'));
  for (let i = 0; i < files.length; i += 6)
    await Promise.all(
      files
        .slice(i, i + 6)
        .map((f, k) =>
          run('cwebp', [
            '-quiet',
            '-q',
            process.env.QUALITY || '60',
            '-m',
            '6',
            '-sns',
            '70',
            '-sharp_yuv',
            '-resize',
            '960',
            '0',
            f,
            '-o',
            small[i + k],
          ]),
        ),
    );
  await run('webpmux', [
    ...small.flatMap(f => ['-frame', f, `+${1000 / FPS}+0+0+0-b`]),
    '-loop',
    '0',
    '-o',
    out,
  ]);
  if (process.env.KEEP) console.log(dir);
  else await rm(dir, { recursive: true });
  console.log(out);
  process.exit();
}
const film = spawn(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'image2pipe',
    '-framerate',
    FPS,
    '-c:v',
    'mjpeg',
    '-i',
    '-',
    '-c:v',
    'libx264',
    '-crf',
    '17',
    '-pix_fmt',
    'yuv420p',
    out + '.silent.mp4',
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
);
for (let f = 0; f < seconds * FPS; f++) {
  await turn(f);
  if (!film.stdin.write(await page.screenshot({ type: 'jpeg', quality: 95 })))
    await once(film.stdin, 'drain');
}
film.stdin.end();
await once(film, 'close');
await writeFile(out + '.wav', Buffer.from(await page.evaluate(() => sound()), 'base64'));
await browser.close();
server.close();
await once(
  spawn(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-i',
      out + '.silent.mp4',
      '-i',
      out + '.wav',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-shortest',
      '-movflags',
      '+faststart',
      out,
    ],
    { stdio: 'inherit' },
  ),
  'close',
);
await rm(out + '.silent.mp4');
await rm(out + '.wav');
console.log(out);
