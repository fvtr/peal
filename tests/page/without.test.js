// What is left when the browser lacks something.
import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, listen, open, pages, serve } from './open.js';

describe('without', pages(3), () => {
  let server, browser;
  before(async () => {
    server = await serve();
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    server?.close();
  });

  test('no WebGL2: drawn flat, still rings', async () => {
    const { page, errors, close } = await open(browser, server.url, {
      hash: 'mina/gold',
      before: () => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
          return kind === 'webgl2' ? null : get.call(this, kind, ...rest);
        };
      },
    });
    assert.equal(await page.evaluate(() => peep.solid), false);
    await page.click('#ring');
    assert.ok((await listen(page, 800)).peak > 0.01);
    await page.click('#sand');
    await page.waitForTimeout(700);
    const colours = await page.evaluate(() => {
      const c = document.getElementById('stage'),
        d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data,
        s = new Set();
      for (let i = 0; i < d.length; i += 4004)
        s.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      return s.size;
    });
    assert.ok(colours > 20, `${colours} colours`);
    assert.deepEqual(errors, []);
    await close();
  });
  test('no sound at all: says so', async () => {
    const { page, errors, close } = await open(browser, server.url, {
      hash: 'ada',
      before: () => {
        delete globalThis.AudioContext;
        delete globalThis.webkitAudioContext;
      },
    });
    await page.click('#ring');
    await page.waitForFunction(() => /sound/.test(document.getElementById('note').textContent));
    assert.deepEqual(errors, []);
    await close();
  });
  test('no AudioWorklet: the older way', async () => {
    const { page, errors, close } = await open(browser, server.url, {
      hash: 'ada',
      before: () => {
        for (const c of [globalThis.BaseAudioContext, globalThis.AudioContext])
          if (c) Object.defineProperty(c.prototype, 'audioWorklet', { value: undefined, configurable: true });
      },
    });
    await page.click('#ring');
    assert.ok((await listen(page, 900)).peak > 0.01);
    assert.deepEqual(errors, []);
    await close();
  });
  test('graphics card taken away and given back', async t => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    const can = await page.evaluate(async () => {
      const x = peep.solid && peep.scene.gl.getExtension('WEBGL_lose_context');
      if (!x) return false;
      x.loseContext();
      await new Promise(r => setTimeout(r, 300));
      x.restoreContext();
      return true;
    });
    if (!can) {
      t.skip('no WebGL2 here');
      await close();
      return;
    }
    await page.waitForFunction(() => !peep.scene.gl.isContextLost(), null, { timeout: 15000 });
    await page.waitForTimeout(900);
    await page.click('#ring');
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(() => [peep.scene.gl.isContextLost(), peep.scene.gl.getError()]), [
      false,
      0,
    ]);
    assert.deepEqual(errors, []);
    await close();
  });
  test('less motion', async () => {
    const { page, errors, close } = await open(browser, server.url, {
      hash: 'ada',
      before: () => {
        const m = matchMedia;
        globalThis.matchMedia = q => {
          const r = m.call(globalThis, q);
          if (/reduced-motion/.test(q)) Object.defineProperty(r, 'matches', { value: true });
          return r;
        };
      },
    });
    await page.click('#ring');
    await page.waitForTimeout(700);
    assert.ok(await page.evaluate(() => peep.bodies.every(b => Math.abs(b.q[0]) < 0.001 && b.heat === 0)));
    assert.ok((await listen(page, 500)).peak > 0.005);
    assert.deepEqual(errors, []);
    await close();
  });
});
