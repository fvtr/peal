import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch, listen, name, open, pages, phone, ready, serve, spot } from './open.js';

describe('ringing', pages(3), () => {
  let server, browser;
  before(async () => {
    server = await serve();
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    server?.close();
  });
  const hit = async (page, at) =>
    phone && name !== 'firefox' ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y);

  test('a hit makes a sound, and the letter swings', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    await page.waitForTimeout(1200);
    await hit(page, await spot(page, 1));
    await page.evaluate(() => peep.sound.starting); // the first touch starts the sound; listen to the second
    const heard = listen(page, 900);
    await hit(page, await spot(page, 1));
    const { peak, state } = await heard;
    assert.equal(state, 'running');
    assert.ok(peak > 0.01 && peak <= 0.91, `peak ${peak}`);
    assert.ok(await page.isVisible('#partials'));
    assert.ok(await page.evaluate(() => peep.bodies.some(b => Math.abs(b.q[0]) + Math.abs(b.v[0]) > 0.001)));
    assert.deepEqual(errors, []);
    await close();
  });

  // A busy computer: what the casters send arrives late.
  const slowly = ms => `{
    const real = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage');
    Object.defineProperty(Worker.prototype, 'onmessage', {
      set(f) { real.set.call(this, e => setTimeout(() => f(e), e.data.kind === 'warm' ? 0 : ${ms})); },
    });
  }`;
  test('ringing before the name is cast: it rings once it hangs there', async () => {
    const { page, errors, close } = await open(browser, server.url, {
      hash: 'ada',
      before: slowly(1800),
      wait: false,
    });
    await page.waitForFunction(() => globalThis.peep?.words.length);
    await page.click('#ring');
    await page.click('#ring'); // a double click doesn't count as impatience
    assert.equal(await page.evaluate(() => peep.bodies.filter(b => b.ring).length), 0);
    await page.waitForFunction(() => /casting/i.test(document.getElementById('note').textContent));
    await ready(page);
    await page.waitForFunction(() => peep.bodies.every(b => b.ring), null, { timeout: 5000 });
    assert.ok((await listen(page, 300)).peak > 0.02);
    assert.equal(await page.textContent('#note'), '');
    // a new name, and the button right after it: the new one rings, not the one that hung there
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      for (const b of peep.bodies) b.ring = null;
    });
    await page.fill('#name', 'moth');
    await page.click('#ring');
    assert.equal(await page.evaluate(() => peep.bodies.filter(b => b.ring).length), 0);
    await ready(page);
    await page.waitForFunction(() => peep.bodies.every(b => b.ring), null, { timeout: 5000 });
    assert.deepEqual(errors, []);
    await close();
  });
  test('ringing, and then typing another name: nothing rings by itself', async () => {
    const { page, close } = await open(browser, server.url, { hash: 'ada', before: slowly(900) });
    await page.fill('#name', 'mo');
    await page.click('#ring');
    await page.fill('#name', 'mona');
    await ready(page);
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => peep.bodies.filter(b => b.ring).length), 0);
    await close();
  });

  test('the arrow keys start at the end they come from, and say the letter', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'abca' });
    const press = async key => {
      await page.evaluate(() => {
        for (const b of peep.bodies) b.ring = null;
      });
      await page.focus('#stage');
      await page.keyboard.press(key);
      await page.waitForFunction(() => peep.bodies.some(b => b.ring));
      return page.evaluate(() => peep.bodies.filter(b => b.ring).map(b => b.slot));
    };
    const says = letter =>
      page.waitForFunction(l => document.getElementById('struck')?.textContent === l, letter, { timeout: 2000 });
    assert.deepEqual(await press('ArrowLeft'), [3]);
    await says('a');
    assert.deepEqual(await press('ArrowLeft'), [2]);
    await says('c');
    assert.deepEqual(await press('ArrowRight'), [3]);
    assert.deepEqual(await press('ArrowRight'), [0]); // and around
    await says('a');
    // a new name starts from its own ends
    for (const [key, slot, letter] of [
      ['ArrowLeft', 2, 'h'],
      ['ArrowRight', 0, 'm'],
    ]) {
      await page.fill('#name', letter === 'h' ? 'moh' : 'mot');
      await ready(page);
      assert.deepEqual(await press(key), [slot]);
      await says(letter);
    }
    assert.deepEqual(errors, []);
    await close();
  });

  test('fifty hits in a second', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'mina' });
    const at = await Promise.all([0, 1, 2, 3].map(i => spot(page, i)));
    await page.mouse.move(at[0].x, at[0].y);
    await page.evaluate(() => {
      let n = 0;
      const go = () => {
        const b = peep.bodies[n % peep.bodies.length],
          s = peep.sweetSpot(b);
        peep.strike(b, s.x, s.y, [0, 0, 1], 1);
        if (++n < 50) setTimeout(go, 20);
        else globalThis.done = n;
      };
      go();
    });
    const { peak } = await listen(page, 1800);
    assert.ok(peak > 0.05 && peak <= 0.91, `peak ${peak}`);
    await page.waitForFunction(() => globalThis.done === 50);
    assert.deepEqual(errors, []);
    await close();
  });

  test('keys: space, arrows, a new name', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    await page.focus('#stage');
    await page.keyboard.press('ArrowRight');
    assert.ok((await listen(page, 500)).peak > 0.005);
    await page.keyboard.press(' ');
    assert.ok((await listen(page, 900)).peak > 0.01);
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('o');
    await page.waitForFunction(() => peep.state.name === 'o');
    await ready(page);
    assert.deepEqual(errors, []);
    await close();
  });

  test('every metal and size, slow motion, sand, one tone alone', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'i' });
    for (const metal of await page.$$eval('#metal option', o => o.map(v => v.value))) {
      await page.selectOption('#metal', metal);
      await ready(page);
    }
    for (const size of await page.$$eval('#size option', o => o.map(v => v.value))) {
      await page.selectOption('#size', size);
      await ready(page);
    }
    await page.selectOption('#face', 'script');
    await ready(page);
    await page.click('#slow');
    await page.click('#sand');
    await page.waitForTimeout(1500);
    await page.click('#ring');
    await page.waitForSelector('#partials button');
    // chocolate is quiet again after half a second, bronze rings on
    await page.selectOption('#metal', 'bronze');
    await page.selectOption('#size', 'chair');
    await ready(page);
    await page.click('#ring');
    await page.waitForSelector('#partials button');
    const heard = listen(page, 1500);
    await page.click('#partials button >> nth=1');
    assert.ok((await heard).peak > 0.002);
    await page.click('#sand');
    await page.click('#slow');
    await page.waitForTimeout(600);
    assert.deepEqual(errors, []);
    await close();
  });

  test('hidden and shown, resized while ringing', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'otto' });
    await page.click('#ring');
    await page.setViewportSize({ width: 700, height: 420 });
    await page.waitForTimeout(300);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForFunction(() => innerWidth === 360 && peep.settled);
    await page.waitForFunction(
      () => {
        const c = document.getElementById('stage');
        return (
          Math.abs(c.width / c.height - innerWidth / innerHeight) < 0.02 &&
          peep.bodies.every(b => Math.abs(peep.scene.project([b.home.x, b.home.y, 0])[0]) < 1)
        );
      },
      null,
      { timeout: 15000 },
    );
    const show = hidden =>
      page.evaluate(hidden => {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    await show(true);
    await page.waitForTimeout(300);
    await show(false);
    await page.click('#ring');
    assert.ok((await listen(page, 900)).peak > 0.01);
    assert.deepEqual(errors, []);
    await close();
  });

  test('back and forward', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada/steel' });
    await page.evaluate(() => {
      location.hash = 'otto/glass/door';
    });
    await page.waitForFunction(() => peep.state.name === 'otto' && peep.state.metal === 'glass');
    await ready(page);
    await page.goBack();
    await page.waitForFunction(() => peep.state.name === 'ada' && peep.state.metal === 'steel');
    await ready(page);
    await page.goForward();
    await page.waitForFunction(() => peep.state.size === 'door');
    await ready(page);
    assert.equal(await page.inputValue('#name'), 'otto');
    assert.deepEqual(errors, []);
    await close();
  });

  test('saving the sound', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    await page.click('#keep');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#wav')]),
      data = await readFile(await file.path());
    assert.equal(file.suggestedFilename(), 'ada-bronze.wav');
    assert.equal(data.toString('latin1', 0, 4), 'RIFF');
    let peak = 0;
    for (let i = 44; i + 1 < data.length; i += 2) peak = Math.max(peak, Math.abs(data.readInt16LE(i)));
    assert.ok(peak > 2000 && peak < 29600, `peak ${peak}`);
    assert.ok(data.length > 48000 * 4 * 2);
    assert.deepEqual(errors, []);
    await close();
  });

  test('saving a video, or saying that it cannot', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'i/wood' });
    await page.click('#keep');
    const got = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
    // a slow computer: the picture may get slower while it records, but it must not change its size.
    // Measured from inside the page, or the recording is over before a busy computer gets to ask.
    await page.evaluate(() => {
      const note = document.getElementById('note');
      new MutationObserver((_, watch) => {
        if (!/Recording/.test(note.textContent)) return;
        watch.disconnect();
        globalThis.sizes = new Set([peep.quality]);
        for (let i = 0; i < 100; i++) {
          peep.pace(45);
          globalThis.sizes.add(peep.quality);
        }
      }).observe(note, { childList: true, characterData: true, subtree: true });
    });
    await page.click('#clip');
    const steps = await page.waitForFunction(() => globalThis.sizes && [...globalThis.sizes]);
    assert.equal((await steps.jsonValue()).length, 1, `drawn at ${await steps.jsonValue()}`);
    const file = await Promise.race([
      got,
      page
        .waitForFunction(() => /can't record/.test(document.getElementById('note').textContent), null, {
          timeout: 30000,
        })
        .then(() => null),
    ]);
    if (file) {
      const data = await readFile(await file.path());
      assert.match(file.suggestedFilename(), /^i-wood\.(mp4|webm)$/);
      assert.ok(data.length > 10000, `${data.length} bytes`);
      assert.ok(data.toString('latin1', 4, 8) === 'ftyp' || data.readUInt32BE(0) === 0x1a45dfa3);
    } else assert.match(await page.textContent('#note'), /can't record/);
    assert.deepEqual(errors, []);
    await close();
  });

  test('a recorder that starts late, and one that never does', async () => {
    // a busy computer: nothing comes out of the recorder for the first few seconds
    const slow = late =>
      `window.MediaRecorder = class {
        static isTypeSupported() { return true; }
        state = 'inactive';
        start() {
          this.state = 'recording';
          this.t = performance.now();
          this.i = setInterval(() => this.give(), 500);
        }
        give() {
          const late = performance.now() - this.t > ${late};
          this.ondataavailable({ data: new Blob([late ? 'film' : '']) });
        }
        stop() {
          this.state = 'inactive';
          clearInterval(this.i);
          this.give();
          this.onstop();
        }
      }`;
    const clip = async late => {
      const { page, close } = await open(browser, server.url, { hash: 'i/wood', before: slow(late) });
      let size = null;
      page.on('download', async d => {
        size = (await readFile(await d.path())).length;
      });
      await page.click('#keep');
      await page.click('#clip');
      await page.waitForFunction(
        () => !/^$|Recording/.test(document.getElementById('note').textContent),
        null,
        { timeout: 30000 },
      );
      const said = await page.textContent('#note');
      await page.waitForTimeout(500);
      await close();
      return { size, said };
    };
    const [late, never] = await Promise.all([clip(3500), clip(1e9)]);
    assert.ok(late.size > 0, `${late.size} bytes`);
    assert.match(late.said, /Saved/);
    assert.equal(never.size, null);
    assert.match(never.said, /empty/);
  });

  test('a keyboard slides up over the page', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    const lowest = () =>
      page.evaluate(() =>
        Math.max(
          ...peep.bodies.map(
            b => ((1 - peep.scene.project([b.home.x, b.home.y + b.p.bottom, 0])[1]) / 2) * innerHeight,
          ),
          document.getElementById('desk').getBoundingClientRect().bottom,
        ),
      );
    await page.evaluate(() => {
      const v = window.visualViewport;
      Object.defineProperty(v, 'height', { value: innerHeight - 330, configurable: true });
      v.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(() => peep.settled);
    assert.ok(
      (await lowest()) < (await page.evaluate(() => innerHeight - 330)),
      'letters and buttons stay above the keyboard',
    );
    await page.evaluate(() => {
      delete window.visualViewport.height;
      window.visualViewport.dispatchEvent(new Event('resize'));
    });
    await page.waitForFunction(() => peep.settled);
    assert.ok((await lowest()) > (await page.evaluate(() => innerHeight - 80)));
    assert.deepEqual(errors, []);
    await close();
  });

  test('is it real? opens and closes', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    await page.click('#why');
    await page.waitForFunction(() => document.getElementById('about-text').textContent.length > 600);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#about', { state: 'hidden' });
    assert.deepEqual(errors, []);
    await close();
  });
});
