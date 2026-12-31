// The first minute of somebody who has never seen this, on machines that are not mine.
import { before, after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, listen, open, pages, phone, ready, serve, type } from './open.js';

const note = page => page.evaluate(() => document.getElementById('note').textContent);
// Tell the page how long its frames took, instead of waiting for a slow machine. `cost` gets the share of the full width drawn.
const frames = async (page, cost, many) => {
  await page.waitForFunction(() => peep.idle, null, { timeout: 60000 });
  return page.evaluate(
    ([cost, many]) => {
      const f = (0, eval)(cost),
        seen = [];
      for (let i = 0; i < many; i++) {
        peep.pace(f(peep.quality));
        seen.push(peep.quality);
      }
      return seen;
    },
    [String(cost), many],
  );
};

describe('first minute', pages(3), () => {
  let server, browser;
  before(async () => {
    server = await serve();
    browser = await launch();
  });
  after(async () => {
    await browser?.close();
    server?.close();
  });

  test('the first press of space rings the name and leaves it alone', async () => {
    const { page, errors, close } = await open(browser, server.url);
    await page.evaluate(() => {
      const i = document.getElementById('name');
      i.focus();
      i.select();
    });
    await page.keyboard.press('Space');
    assert.ok((await listen(page, 900)).peak > 0.01);
    assert.equal(await page.inputValue('#name'), 'peal');
    // in the middle of a name a space is a space
    await page.fill('#name', 'Anna');
    await page.focus('#name');
    await page.keyboard.press('End');
    await page.keyboard.type(' Lee');
    assert.equal(await page.inputValue('#name'), 'Anna Lee');
    assert.deepEqual(errors, []);
    await close();
  });
  test('says what can be done, until it has been done', async () => {
    const { page, errors, close } = await open(browser, server.url);
    assert.ok(await page.isVisible('#hint'));
    const high = () => page.evaluate(() => document.getElementById('order').getBoundingClientRect().top),
      was = await high();
    await page.evaluate(() => peep.peal());
    await page.waitForFunction(() => !document.getElementById('partials').hidden);
    assert.ok(!(await page.isVisible('#hint')));
    assert.ok(Math.abs((await high()) - was) < 1);
    assert.deepEqual(errors, []);
    await close();
    const other = await open(browser, server.url);
    await type(other.page, 'Ida');
    assert.ok(!(await other.page.isVisible('#hint')));
    await other.close();
  });
  test('nobody does anything: the hammer shows it, without a sound', async () => {
    const { page, errors, close } = await open(browser, server.url, { query: 'test&beckon' });
    await page.waitForFunction(
      () => peep.bodies.some(b => b.ring) && document.getElementById('hammer').classList.contains('on'),
      null,
      { timeout: 15000 },
    );
    assert.equal(await page.evaluate(() => peep.sound.context), undefined);
    assert.ok(await page.isVisible('#hint'));
    await page.waitForFunction(() => !document.getElementById('hammer').classList.contains('on'));
    assert.deepEqual(errors, []);
    await close();
  });
  test('a computer that crawls gets the flat drawing', async () => {
    const { page, errors, close } = await open(browser, server.url, { query: 'test&still' });
    await frames(page, () => 500, 2);
    assert.equal(await page.evaluate(() => peep.solid), true); // two hiccups are nothing
    await frames(page, () => 16, 1);
    await frames(page, () => 500, 3);
    assert.equal(await page.evaluate(() => peep.solid), false);
    await page.waitForFunction(
      () => {
        peep.step(1 / 60);
        peep.paint();
        return peep.settled;
      },
      null,
      { timeout: 30000 },
    );
    const colours = await page.evaluate(() => {
      const c = document.querySelector('canvas.paper'),
        d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data,
        s = new Set();
      for (let i = 0; i < d.length; i += 4004)
        s.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      return s.size;
    });
    assert.ok(colours > 20, `${colours} colours`);
    // still a thing you can hit
    await page.mouse.click(
      ...(await page.evaluate(() => {
        for (let x = 0; x < innerWidth; x += 6)
          for (let y = 0; y < innerHeight * 0.7; y += 6) if (peep.pick(x, y)) return [x, y];
      })),
    );
    assert.ok((await listen(page, 600)).peak > 0.01);
    assert.deepEqual(errors, []);
    await close();
  });
  test('drawing too much: fewer pixels', async () => {
    const { page, close } = await open(browser, server.url, { query: 'test&still' });
    const q = (await frames(page, share => 62 * share * share, 600)).at(-1);
    assert.ok(q < 0.8 && q > 0.4, `quality ${q}`);
    await close();
  });
  test('a phone saving its battery draws 30 frames a second and stays sharp', async () => {
    const { page, close } = await open(browser, server.url, { query: 'test&still' });
    const q = await frames(page, () => 33.4, 600);
    assert.ok(Math.min(...q) < 1);
    assert.equal(q.at(-1), 1);
    await close();
  });
  test('a very long name says that it was cut', async () => {
    const { page, errors, close } = await open(browser, server.url);
    await type(page, 'the quick brown fox jumps over the lazy dog and sleeps');
    await ready(page);
    assert.match(await note(page), /40/);
    await type(page, 'Ida');
    await ready(page);
    assert.equal(await note(page), '');
    assert.deepEqual(errors, []);
    await close();
  });
  test('a house says that small speakers miss most of it', async () => {
    const { page, close } = await open(browser, server.url, { hash: 'ada/house' });
    assert.match(await note(page), /headphones/i);
    await page.selectOption('#size', 'chair');
    await ready(page);
    assert.equal(await note(page), '');
    await page.selectOption('#size', 'house');
    await ready(page);
    assert.match(await note(page), /headphones/i);
    await close();
  });
  test('no hole in the sentence', async () => {
    const { page, close } = await open(browser, server.url, { hash: 'ada/lead' });
    await page.evaluate(() => document.fonts.ready);
    const { box, text } = await page.evaluate(() => {
      const s = document.getElementById('metal'),
        i = document.createElement('span');
      i.textContent = s.selectedOptions[0].text;
      i.style.cssText = 'position:absolute;white-space:pre';
      s.parentNode.append(i);
      const r = { box: s.getBoundingClientRect().width, text: i.getBoundingClientRect().width };
      i.remove();
      return r;
    });
    assert.ok(box - text < 6 && box - text > -1, `${box} px for ${text} px of text`);
    await close();
  });
  test('invisible characters stay out of the link', async () => {
    const { page, close } = await open(browser, server.url);
    await type(page, '\u200b\u200d\u200b');
    await page.waitForTimeout(200);
    assert.ok(page.url().endsWith('#'), page.url());
    await type(page, '\u200dIda\u200d');
    await ready(page);
    assert.equal(new URL(page.url()).hash, '#Ida');
    await close();
  });
  test('letters are as large after the sand as before', async () => {
    const { page, close } = await open(browser, server.url, { hash: 'ada', query: 'test&still' });
    await page.evaluate(() => {
      const i = document.getElementById('name');
      i.dispatchEvent(new Event('input'));
    });
    const size = () =>
      page.evaluate(() => {
        for (let i = 0; i < 600; i++) peep.step(1 / 60);
        peep.paint();
        const y = v => peep.scene.project([0, v, 0])[1];
        return Math.abs(y(1) - y(0));
      });
    const was = await size();
    await page.click('#sand');
    const sandy = await size();
    await page.click('#sand');
    const is = await size();
    assert.ok(Math.abs(is - was) < 0.01, `${was} before, ${is} after`);
    assert.ok(phone || sandy > was);
    await close();
  });
  test('sand goes when its letter goes', async () => {
    const { page, errors, close } = await open(browser, server.url, { hash: 'ada' });
    await page.click('#sand');
    await page.waitForFunction(() => peep.sand.groups.length === 3);
    await page.click('#sand');
    await type(page, '');
    await page.waitForFunction(() => !peep.bodies.length);
    assert.equal(await page.evaluate(() => peep.sand.groups.length), 0);
    assert.deepEqual(errors, []);
    await close();
  });
});
