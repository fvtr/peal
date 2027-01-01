import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, open, pages, ready, serve, type } from './open.js';

describe('names', pages(4), () => {
  let server, browser;
  before(async () => {
    server = await serve();
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    server?.close();
  });
  const novel =
    'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife. '.repeat(
      400,
    );

  for (const [what, text] of Object.entries({
    'one letter': 'a',
    'forty letters': 'abcdefghijklmnopqrstuvwxyzabcdefghijklmn',
    emoji: '🔔🎉',
    family: '👨‍👩‍👧',
    arabic: 'مرحبا',
    chinese: '你好',
    japanese: 'はな',
    cyrillic: 'Анна',
    greek: 'Ελένη',
    hebrew: 'שלום',
    hindi: 'नमस्ते',
    dots: '....',
    'the letter i': 'i',
    percent: '%',
    accents: 'Zoë Ñandú',
    digits: '1984',
    'a pasted novel': novel,
    markup: '<b>&"\'/#',
  }))
    test(what, async () => {
      const { page, errors, close } = await open(browser, server.url, { hash: 'o' });
      await type(page, text);
      await ready(page);
      await page.waitForFunction(() => peep.settled);
      const r = await page.evaluate(() => ({
        bodies: peep.bodies.length,
        name: peep.state.name,
        voices: peep.bodies.every(
          b =>
            b.voice.freq.length > 0 &&
            [...b.voice.freq, ...b.voice.decay, ...b.voice.gain].every(Number.isFinite) &&
            b.voice.freq[0] > 1,
        ),
        inside: peep.bodies.every(b => {
          const c = [
            [b.p.left, b.p.top],
            [b.p.right, b.p.bottom],
          ].map(([x, y]) => peep.scene.project([b.home.x + x, b.home.y + y, 0]));
          return c.flat().every(v => Math.abs(v) < 1.02);
        }),
        wide: document.documentElement.scrollWidth <= innerWidth,
      }));
      assert.ok(r.bodies > 0);
      assert.ok(r.voices, 'every voice is a number');
      assert.ok(r.inside, 'all letters on the screen');
      assert.ok(r.wide, 'nothing sticks out sideways');
      assert.ok([...r.name].length <= 60);
      // the link brings the same name back
      const url = page.url(),
        again = await open(browser, server.url, { hash: new URL(url).hash.slice(1) });
      assert.equal(await again.page.evaluate(() => peep.state.name), r.name);
      await again.close();
      assert.deepEqual(errors, []);
      await close();
    });

  for (const [what, text] of Object.entries({ nothing: '', 'only spaces': '     ' }))
    test(what, async () => {
      const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
      await type(page, text);
      await page.waitForFunction(() => peep.bodies.length === 0);
      assert.match(await page.textContent('#note'), /name/i);
      await page.click('#ring');
      await type(page, 'ada');
      await ready(page);
      assert.deepEqual(errors, []);
      await close();
    });

  test('typing fast', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'o' });
    await page.fill('#name', '');
    await page.focus('#name');
    await page.keyboard.type('bartholomew', { delay: 12 });
    for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace');
    await page.keyboard.type('i', { delay: 12 });
    await page.waitForFunction(() => peep.state.name === 'barthi');
    await ready(page);
    assert.equal(await page.evaluate(() => new Set(peep.bodies.map(b => b.slot)).size), 6);
    assert.deepEqual(errors, []);
    await close();
  });

  test('another typeface before the first one has loaded: cast from the right one', async () => {
    const shapes = page => page.evaluate(() => peep.bodies.map(b => [b.key, +b.p.area.toFixed(3)]));
    const calm = await open(browser, server.url, { hash: 'ada/script' }),
      right = await shapes(calm.page);
    await calm.close();
    const { page, errors, close } = await open(browser, server.url, {
      hash: 'ada',
      wait: false,
      // no font arrives before something else was picked, and that one's font takes longer
      before: `{
        const real = document.fonts.load.bind(document.fonts), wait = ms => new Promise(ok => setTimeout(ok, ms));
        document.fonts.load = async (font, text) => {
          while (!globalThis.picked) await wait(20);
          if (font.includes('Script')) await wait(800);
          return real(font, text);
        };
      }`,
    });
    await page.waitForFunction(() => globalThis.peep);
    await page.selectOption('#face', 'script');
    await page.evaluate(() => (globalThis.picked = true));
    await ready(page);
    assert.deepEqual(await shapes(page), right);
    assert.deepEqual(errors, []);
    await close();
  });
});
