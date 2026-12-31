// Strikes letters without a speaker and checks that what comes out is what the solver said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pieces } from '../js/shape.js';
import { solvePiece } from '../js/caster.js';
import { voice } from '../js/voice.js';
import { metals, sizes } from '../js/metals.js';
import { contact, blow, sweet, thud, balance } from '../js/loud.js';
import { Ring } from '../js/ring.js';

const RATE = 48000,
  TAU = 2 * Math.PI;
// Node has no fonts, so these letters are drawn by hand: 320 samples per em, white is metal
function draw(inside, w, h) {
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[y * w + x] = inside(x, y) ? 255 : 0;
  return pieces({ alpha, w, h, scale: 320, ox: 0, oy: 0 })[0];
}
const letters = {
  O: draw(
    (x, y) => {
      const r = Math.hypot(x - 130, (y - 130) * 0.95);
      return r < 112 && r > 44;
    },
    260,
    260,
  ),
  C: draw(
    (x, y) => {
      const r = Math.hypot(x - 130, (y - 130) * 0.95);
      return r < 112 && r > 44 && (x < 130 || Math.abs(y - 135) > 40);
    },
    260,
    260,
  ),
  E: draw(
    (x, y) => x > 10 && x < 170 && y > 10 && y < 234 && (x < 70 || y < 62 || y > 182 || (y > 98 && y < 146)),
    190,
    250,
  ),
};
const solved = new Map(),
  of = (letter, nu) => {
    const key = letter + nu;
    if (!solved.has(key)) solved.set(key, solvePiece(letters[letter], nu, 7));
    return solved.get(key);
  };

function hang(letter, metal, size) {
  const m = metals[metal],
    { em, room } = sizes[size],
    modes = of(letter, m.nu),
    body = { p: letters[letter], modes, voice: voice(modes, m, em) },
    tau = contact(m, em, 0.45);
  balance([body], tau);
  const spot = sweet(body, tau);
  return {
    body,
    tau,
    room,
    strike: (strength, at = 0, noise = true) => ({
      type: 'strike',
      id: 0,
      push: blow(body, spot.x, spot.y, [0, 0, 1], strength),
      tau,
      at,
      thud: noise ? -thud(body, strength, tau, em) : 0,
    }),
  };
}
function play(seconds, messages, ring = new Ring(RATE)) {
  messages.forEach(m => ring.handle(m));
  const n = Math.round(seconds * RATE),
    L = new Float32Array(n),
    R = new Float32Array(n);
  ring.process(L, R);
  return { L, R, ring };
}

// one frequency in a stretch of sound: how strong, and at what angle. The window keeps the neighbours out
function tone(x, f, from, n) {
  let re = 0,
    im = 0,
    sum = 0;
  const c = Math.cos((TAU * f) / RATE),
    s = Math.sin((TAU * f) / RATE);
  let u = 1,
    v = 0;
  for (let i = 0; i < n; i++) {
    const p = (TAU * i) / n,
      a = Math.cos(p),
      w = 0.35875 - 0.48829 * a + 0.14128 * (2 * a * a - 1) - 0.01168 * (4 * a * a * a - 3 * a);
    re += w * x[from + i] * u;
    im -= w * x[from + i] * v;
    sum += w;
    const t = u * c - v * s;
    v = u * s + v * c;
    u = t;
  }
  return { loud: (2 * Math.hypot(re, im)) / sum, angle: Math.atan2(im, re) };
}

for (const [letter, metal] of [
  ['C', 'bronze'],
  ['E', 'bronze'],
  ['E', 'steel'],
  ['C', 'glass'],
])
  test(`${letter} in ${metal}: pitch and decay as computed`, () => {
    const { body, strike } = hang(letter, metal, 'chair'),
      { freq, decay } = body.voice;
    const { L } = play(1.6, [
      { type: 'room', size: 0.5, wet: 0 },
      { type: 'voice', id: 0, ...body.voice },
      strike(0.4, 0, false),
    ]);
    const n = 24000,
      at = 4800,
      rows = [];
    for (let k = 0; k < freq.length; k++) {
      if (freq[k] > 12000 || decay[k] > 9 || freq.some((f, j) => j !== k && Math.abs(f - freq[k]) < 12))
        continue; // twins beat; they can't be measured one by one
      const early = tone(L, freq[k], at, n),
        next = tone(L, freq[k], at + 2400, n),
        late = tone(L, freq[k], at + 36000, n);
      if (early.loud < 2e-4) continue;
      // where the angle has got to 50 ms later says how far the pitch is from the computed one
      const turn = next.angle - early.angle - (TAU * freq[k] * 2400) / RATE,
        f = freq[k] + (turn - TAU * Math.round(turn / TAU)) / TAU / 0.05,
        fall = Math.log(early.loud / late.loud) / 0.75;
      rows.push({
        tone: k + 1,
        solver: +freq[k].toFixed(1),
        heard: +f.toFixed(1),
        'dies in (s)': +(6.91 / decay[k]).toFixed(2),
        'heard dying in (s)': +(6.91 / fall).toFixed(2),
      });
      assert.ok(Math.abs(f - freq[k]) < 0.2, `tone ${k + 1}: ${f} Hz heard, ${freq[k]} Hz computed`);
      assert.ok(
        Math.abs(fall / decay[k] - 1) < 0.03,
        `tone ${k + 1}: decay ${fall} heard, ${decay[k]} computed`,
      );
    }
    console.table(rows);
    assert.ok(rows.length >= 4, `only ${rows.length} tones could be measured`);
  });

test('every metal at every size, hit hard ten times a second: no broken samples, never too loud', () => {
  for (const metal in metals)
    for (const size in sizes) {
      const { body, room, strike } = hang('E', metal, size),
        many = Array.from({ length: 10 }, (_, i) => strike(1, i * 0.1));
      const { L, R } = play(1.2, [
        { type: 'room', size: room, wet: 0.1 + 0.22 * room },
        { type: 'voice', id: 0, ...body.voice },
        ...many,
      ]);
      let peak = 0;
      for (const x of [L, R])
        for (const v of x) {
          if (!Number.isFinite(v)) assert.fail(`${metal}, ${size}: ${v}`);
          peak = Math.max(peak, Math.abs(v));
        }
      assert.ok(peak <= 0.9, `${metal}, ${size}: peak ${peak}`);
      assert.ok(peak > 0.02, `${metal}, ${size}: silent, ${peak}`);
    }
});

test('stopping a letter with a finger, or taking it away, does not click', () => {
  const { body, room, strike } = hang('O', 'bronze', 'house'),
    start = [{ type: 'room', size: room, wet: 0.2 }, { type: 'voice', id: 0, ...body.voice }, strike(0.8)];
  const jerk = (x, from, to) => {
    let m = 0;
    for (let i = from + 2; i < to; i++) m = Math.max(m, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]));
    return m;
  };
  for (const stop of [{ type: 'damp', id: 0, on: true }, { type: 'drop', keep: [] }, { type: 'hush' }]) {
    const { L, ring } = play(0.5, start),
      before = jerk(L, 12000, 24000),
      after = play(0.8, [stop], ring).L;
    assert.ok(jerk(after, 0, after.length) < before * 1.1, `${stop.type} clicks`);
    assert.ok(
      after.slice(-2400).every(v => Math.abs(v) < 0.05),
      `${stop.type} does not stop`,
    );
  }
});

test('the WAV and the speaker get the same samples', () => {
  const { body, room, strike } = hang('E', 'bronze', 'chair'),
    start = [
      { type: 'room', size: room, wet: 0.2 },
      { type: 'voice', id: 0, ...body.voice },
      strike(0.6, 0.01),
    ];
  const whole = play(0.4, start),
    ring = new Ring(RATE),
    l = new Float32Array(128),
    r = new Float32Array(128);
  start.forEach(m => ring.handle(m));
  for (let at = 0; at + 128 <= whole.L.length; at += 128) {
    ring.process(l, r);
    assert.deepEqual(l, whole.L.slice(at, at + 128));
  }
});

test('another size or another metal in the middle of a ring does not click', () => {
  // the sharpest bend in the wave, before and after the change; a click is a bend many times sharper than the sound itself
  const voice = (freq, decay, gain = 0.5) => ({
      type: 'voice',
      id: 0,
      freq,
      decay,
      gain: new Float32Array(freq.length * 4).fill(gain),
    }),
    first = voice([300, 520, 900], [1.2, 2, 3]);
  const changes = {
    'a bigger room': [{ type: 'room', size: 1, wet: 0.32 }],
    'the same room, wetter': [{ type: 'room', size: 0.42, wet: 0.32 }],
    'there and back': [
      { type: 'room', size: 1, wet: 0.32 },
      { type: 'room', size: 0.42, wet: 0.19 },
    ],
    'a voice with fewer tones': [voice([250, 450], [1.2, 2])],
    'as many tones, but softer ones': [voice([280, 500, 850], [2, 3, 4], 0.1)],
    'as many tones, the other way round': [voice([280, 500, 850], [2, 3, 4], -0.5)],
    'three metals in a row': [
      voice([280, 500, 850], [2, 3, 4], 0.1),
      voice([290, 510, 870], [2, 3, 4], -0.4),
      voice([270, 480, 800], [2, 3, 4], 0.3),
    ],
  };
  for (const [what, messages] of Object.entries(changes)) {
    const ring = new Ring(RATE),
      n = 128 * 300,
      cut = 128 * 112,
      L = new Float32Array(n),
      R = new Float32Array(n);
    for (const m of [
      { type: 'room', size: 0.42, wet: 0.19 },
      first,
      { type: 'strike', id: 0, push: new Float32Array([0.5, 0.4, 0.3]), tau: 0.0006 },
    ])
      ring.handle(m);
    ring.process(L.subarray(0, cut), R.subarray(0, cut));
    for (const m of messages) ring.handle(m);
    ring.process(L.subarray(cut), R.subarray(cut));
    const bend = (a, b) => {
        let max = 0;
        for (let i = a; i < b; i++) max = Math.max(max, Math.abs(L[i] - 2 * L[i - 1] + L[i - 2]));
        return max;
      },
      usual = bend(cut - 6000, cut),
      here = bend(cut, cut + 12000);
    assert.ok(here < 2 * usual, `${what}: ${(here / usual).toFixed(1)} times the usual bend`);
  }
});

test('a letter that changes while the hammer is on its way still sounds', () => {
  const voice = freq => ({
      type: 'voice',
      id: 0,
      freq,
      decay: freq.map(() => 2),
      gain: new Float32Array(freq.length * 4).fill(0.5),
    }),
    strike = at => ({ type: 'strike', id: 0, push: new Float32Array([0.5, 0.4]), tau: 0.0006, at });
  for (const next of [[250], [250, 450], [250, 450, 800, 1200]]) {
    const { ring } = play(0.2, [
        { type: 'room', size: 0.42, wet: 0.19 },
        voice([300, 520]),
        strike(0),
        strike(0.3),
      ]),
      { L, R } = play(0.5, [voice(next)], ring),
      loudest = Math.max(...L.subarray(RATE * 0.12).map(Math.abs));
    assert.ok(L.every(Number.isFinite) && R.every(Number.isFinite), `${next.length} tones: broken samples`);
    assert.ok(loudest > 0.05, `${next.length} tones: silent, ${loudest}`);
  }
});
