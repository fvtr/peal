import { metals, sizes } from './metals.js';
import { faces, tidy, MOST, clusters, mask, loadFonts, forget } from './text.js';
import { arrange, hooks, tie, swing, knock, place, hit, apply } from './hang.js';
import { contact, pulse, blow, thud, balance, sweet, ear } from './loud.js';
import { Scene } from './scene.js';
import { TAN } from './camera.js';
import { Flat } from './flat.js';
import { Sound } from './sound.js';
import { Ring } from './ring.js';
import { Sand } from './sand.js';
import { bounce, wav, save, record } from './keep.js';

const $ = id => document.getElementById(id),
  stage = $('stage'),
  input = $('name');
const calm = matchMedia('(prefers-reduced-motion: reduce)'),
  night = matchMedia('(prefers-color-scheme: dark)');
const state = { name: 'peal', face: 'block', metal: 'bronze', size: 'chair' };
const sound = new Sound();
const settings = new URLSearchParams(location.search); // ?still draws one frame on request, for tests and recordings

// A canvas that was asked for WebGL never does anything else, so the flat drawing may need its own on top.
let scene,
  solid = true,
  paper = stage,
  gentle = false;
function flat(why) {
  console.info('peal: drawing flat,', why);
  solid = false;
  try {
    scene = new Flat(stage);
  } catch {
    paper = document.createElement('canvas');
    paper.className = 'paper';
    paper.setAttribute('aria-hidden', 'true');
    stage.after(paper);
    scene = new Flat(paper);
  }
}
try {
  if (settings.has('flat')) throw new Error('asked to');
  scene = new Scene(stage);
} catch (e) {
  gentle = !!e.gentle;
  flat(e.message);
}

// ---- casting ---------------------------------------------------------------------------------------------

const castings = new Map(); // key -> { c, pieces, worker, voices: Map('metal|size' -> [voice]) , modes: Map(nu -> [modes]) }
const pool = [],
  waiting = [];
let bodies = [],
  uid = 0,
  layout = { px: 200, w: 1, h: 1 },
  hot = 0;

function crew() {
  if (pool.length) return;
  const n = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
  for (let i = 0; i < n; i++) {
    const w = new Worker(new URL('./caster.js', import.meta.url), { type: 'module' }),
      slot = { w, busy: 0, knows: new Set() };
    w.onmessage = e => finished(slot, e.data);
    w.onerror = e => {
      console.error('peal: worker', e.message);
      slot.busy = 0;
      for (const k of castings.values()) if (k.worker === slot && !k.voices.size) k.failed = true;
      dispatch();
      tune();
    };
    pool.push(slot);
  }
}
// workers that had nothing to do so far get their exercise once the first name hangs
function practise() {
  if (!waiting.length && !pool.some(s => s.busy))
    for (const s of pool)
      if (!s.busy && !s.warm) {
        s.busy = 1;
        s.w.postMessage({ warm: true });
      }
}
const seedOf = key => {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
};
const tone = () => state.metal + '|' + state.size;

// Ask for everything the current name still needs. Letters that nobody wants any more are never started.
function dispatch() {
  const wanted = new Set(bodies.map(b => b.key).concat(waitingClusters.map(c => c.key)));
  for (let i = waiting.length - 1; i >= 0; i--)
    if (!wanted.has(waiting[i].key)) {
      const c = castings.get(waiting[i].key);
      c?.asked.delete(waiting[i].tone);
      waiting.splice(i, 1);
    }
  for (let i = 0; i < waiting.length; i++) {
    const job = waiting[i],
      c = castings.get(job.key),
      slot = c.worker && !c.worker.busy ? c.worker : c.worker ? null : pool.find(s => !s.busy);
    if (!slot) continue;
    waiting.splice(i--, 1);
    slot.busy++;
    slot.warm = true;
    c.worker = slot;
    const [metal, size] = job.tone.split('|');
    slot.w.postMessage({
      job: job.tone,
      key: job.key,
      mask: c.sent ? undefined : mask(c.c),
      metal: { ...metals[metal] },
      em: sizes[size].em,
      seed: seedOf(job.key),
    });
    c.sent = true;
  }
}
let waitingClusters = [];
function ask(c) {
  let k = castings.get(c.key);
  if (!k) {
    castings.set(
      c.key,
      (k = { c, pieces: null, worker: null, modes: new Map(), voices: new Map(), asked: new Set() }),
    );
  }
  const t = tone();
  if (!k.voices.has(t) && !k.asked.has(t)) {
    k.asked.add(t);
    waiting.push({ key: c.key, tone: t });
  }
  return k;
}

function finished(slot, m) {
  if (m.kind === 'warm') {
    slot.busy = 0;
    slot.warm = true;
    dispatch();
    return;
  }
  const k = castings.get(m.key);
  if (!k) return;
  if (m.kind === 'shape') {
    k.pieces = m.pieces.map(p => Object.assign(p, { uid: ++uid }));
    hang();
    return;
  }
  if (m.kind === 'failed') {
    console.error('peal:', m.key, m.error);
    slot.busy = 0;
    k.failed = true;
    dispatch();
    tune();
    return;
  }
  const v = k.voices.get(m.job) || [];
  v[m.index] = { modes: m.modes, voice: m.voice };
  k.voices.set(m.job, v);
  if (m.last) {
    slot.busy = 0;
    setTimeout(practise, 500);
    k.done = m.job;
    stats.cast = performance.now();
    dispatch();
  }
  tune();
}

// ---- the name --------------------------------------------------------------------------------------------

let words = [],
  made = '', // the name and the face that the words are made of
  typed = 0,
  chosen = -1; // the letter the arrow keys rang last, -1 before the first
const stats = { opened: performance.now() };

async function recast() {
  const text = state.name,
    face = state.face;
  wish = 0;
  crew();
  await loadFonts(text, face);
  if (text !== state.name || face !== state.face) return; // somebody was faster than the font
  words = clusters(text, face);
  if (made !== text + '|' + face) chosen = -1;
  made = text + '|' + face;
  waitingClusters = words.flatMap(w => w.clusters);
  stats.asked = performance.now();
  measure();
  hang();
  waitingClusters.forEach(ask);
  dispatch();
  stage.setAttribute(
    'aria-label',
    text
      ? `${text}, hanging, ${metals[state.metal].name}, ${sizes[state.size].name}. Arrow keys ring one letter after another, space rings them all.`
      : 'An empty rail.',
  );
  remark();
  measure();
}
let cut = false;
function remark() {
  if (!state.name) say('Type a name to cast it.');
  else if (!words.length) say('Nothing there to cast. Try a letter.');
  else if (cut) say(`The rail holds ${MOST} letters. The rest is left off.`);
  else if (state.size === 'house')
    say('Most of this is deeper than a phone or a laptop can play. Try headphones.');
  else say('');
}

// The part of the window that an on-screen keyboard leaves free. Pinching to zoom doesn't count.
function visible() {
  const v = window.visualViewport,
    full = innerHeight;
  if (!v || Math.abs(v.scale - 1) > 0.01 || v.height > full - 100) return { top: 0, h: full, keys: 0 };
  return { top: v.offsetTop, h: v.height, keys: Math.max(0, full - v.height - v.offsetTop) };
}
function measure() {
  const { top, h, keys } = visible(),
    w = innerWidth,
    full = innerHeight;
  document.documentElement.style.setProperty('--keys', keys + 'px');
  const desk =
    $('desk').getBoundingClientRect().height +
    30 +
    ($('partials').hidden && $('hint').hidden && h > 460 ? 68 : 0); // room for the row of tones from the start
  const topGap = Math.max(26, h * 0.075),
    free = h - topGap - Math.min(desk + 26, h * 0.6),
    wire = Math.min(free * 0.26, 130);
  layout = arrange(words, w * (w < 700 ? 0.86 : 0.8), (free - wire) * (laying ? 1.12 : 1));
  layout.px = Math.min(layout.px, Math.min(w, h) * 0.52);
  const middle = top + topGap + wire + (free - wire) / 2;
  // where the camera wants to be
  camera.tall = full / layout.px;
  camera.y = (full / 2 - middle) / layout.px;
  camera.rail = (top + topGap - middle) / layout.px;
}

// Match what hangs there with what should: keep the letters that stay, pour the new ones.
function hang() {
  const old = bodies.slice(),
    next = [],
    hadAny = bodies.length;
  waitingClusters.forEach((c, i) => {
    const k = castings.get(c.key),
      at = layout.places[i];
    if (!k?.pieces || !at) return;
    k.pieces.forEach((p, index) => {
      const same = old
        .filter(b => b.p === p && !b.taken)
        .sort(
          (a, b) =>
            Math.abs(a.home.x - at.x) +
            Math.abs(a.slot - i) * 0.3 -
            Math.abs(b.home.x - at.x) -
            Math.abs(b.slot - i) * 0.3,
        )[0];
      const b = same || {
        id: ++uid,
        key: c.key,
        p,
        index,
        seed: (seedOf(c.key) % 97) + index * 3,
        q: [0, 0, 0, 0],
        v: [0, 0, 0, 0],
        x: at.x,
        y: at.y,
        heat: calm.matches ? 0 : 1,
        show: 0,
        drop: 0,
        hooks: hooks(p),
        level: 1,
        ring: null,
        pending: null,
        since: clock,
      };
      b.taken = true;
      b.home = { x: at.x, y: at.y };
      b.slot = i;
      if (!same && !calm.matches) {
        b.v[0] = -0.1 - 0.05 * ((b.seed % 5) / 5);
        b.v[2] = ((b.seed % 7) - 3) * 0.05;
      }
      next.push(b);
    });
  });
  for (const b of next) b.taken = false;
  bodies = next;
  sand.keep(bodies);
  tie(bodies);
  if (!hadAny) snap();
  tune();
  wake();
}

// Hand the current voices to the sound engine and set the loudness of the name.
function tune() {
  const t = tone(),
    metal = metals[state.metal],
    size = sizes[state.size],
    tau = contact(metal, size.em, 0.45);
  let ready = 0;
  for (const b of bodies) {
    const v = castings.get(b.key)?.voices.get(t)?.[b.index];
    if (!v) continue;
    ready++;
    if (b.voice !== v.voice) {
      b.voice = v.voice;
      b.modes = v.modes;
      b.tone = t;
      b.ring = null;
      sound.send({ type: 'voice', id: b.id, freq: v.voice.freq, decay: v.voice.decay, gain: v.voice.gain });
    }
  }
  const whole = bodies.filter(b => b.voice),
    complete = ready === bodies.length && waitingClusters.every(c => castings.get(c.key)?.pieces);
  if (complete) pour();
  if (whole.length) balance(whole, tau);
  exaggerate(whole, tau);
  sound.send(
    { type: 'drop', keep: bodies.map(b => b.id) },
    { type: 'room', size: size.room, wet: 0.1 + 0.22 * size.room },
  );
  if (complete && ready && !stats.ready) {
    stats.ready = performance.now();
    if (!settings.has('test') || settings.has('beckon')) later(2, beckon);
  }
  if (complete && ready) document.documentElement.dataset.cast = state.name + '|' + t;
  for (const b of bodies)
    if (b.voice && b.pending) {
      const p = b.pending;
      b.pending = null;
      strike(b, ...p);
    }
  if (wish && hung()) peal();
}

// ---- hitting ---------------------------------------------------------------------------------------------

let last = null,
  clock = 0;
const begin = () =>
  sound.start().then(ok => {
    if (!ok)
      say("This browser won't play sound here, so the letters only swing. Another browser will ring them.");
    return ok;
  });
function strike(b, x, y, n, strength, at = 0) {
  begin();
  touched();
  if (!b.voice) {
    b.pending = [x, y, n, strength];
    return;
  }
  const m = message(b, x, y, n, strength, at),
    { push, tau } = m;
  sound.send(m);
  const seen = () => {
    if (!bodies.includes(b)) return;
    if (!calm.matches) knock(b, x, y, n, strength);
    excite(b, push, tau);
    if (sandy) {
      figure = -1;
      stir(b, push, tau);
    }
    last !== b && ((last = b), listPartials());
    if (!stats.struck) stats.struck = performance.now();
    wake();
  };
  if (at > 0) later(at, seen);
  else seen();
}
function message(b, x, y, n, strength, at) {
  const em = sizes[state.size].em,
    tau = contact(metals[state.metal], em, strength);
  return {
    type: 'strike',
    id: b.id,
    push: blow(b, x, y, n, strength),
    tau,
    at,
    thud: -n[2] * thud(b, strength, tau, em),
  };
}
// Until somebody does something, the hammer shows what it is for. Silently: browsers want a click before they let a page make noise.
let alone = true,
  shows = 0;
function touched() {
  if (alone) {
    alone = false;
    $('hint').hidden = true;
    if (document.activeElement !== input) {
      measure();
      hang();
    }
  }
}
function beckon() {
  if (!alone || calm.matches || shows > 2 || document.hidden || document.querySelector('dialog[open]'))
    return;
  const b = bodies[(bodies.length >> 1) + shows++ - 1] || bodies[0];
  if (!b?.voice) return;
  const s = sweetSpot(b),
    { push, tau } = message(b, s.x, s.y, [0, 0, 1], 0.5, 0),
    [u, v] = scene.project(apply(b.world, s.x, s.y, 0.08)),
    busy = hammer.classList.contains('on');
  if (!busy) {
    hammer.style.transform = `translate(${((u + 1) / 2) * innerWidth}px, ${((1 - v) / 2) * innerHeight}px)`;
    hammer.classList.add('on');
    later(1.1, () => {
      if (alone || !mallet) hammer.classList.remove('on');
    });
  }
  later(0.3, () => {
    if (!alone) return;
    swingHammer();
    knock(b, s.x, s.y, [0, 0, 1], 0.5);
    excite(b, push, tau);
  });
  later(4.5, beckon);
}
const timers = [];
function later(s, f) {
  timers.push({ at: clock + s, f });
  wake();
}

const sweetSpot = b => sweet(b, contact(metals[state.metal], sizes[state.size].em, 0.45));

// The tune of the name: its pieces one after another, in reading order.
export function score() {
  const notes = [];
  let t = 0.02,
    i = 0;
  const beat = 0.3;
  for (const w of words) {
    for (const c of w.rtl ? [...w.clusters].reverse() : w.clusters) {
      const own = bodies
        .filter(b => b.slot === waitingClusters.indexOf(c) && b.voice)
        .sort((a, b) => b.p.area - a.p.area);
      own.forEach((b, k) => {
        notes.push({ b, t: t + k * beat * 0.5, strength: 0.5 + 0.08 * ((i * 7) % 3) - (k ? 0.14 : 0) });
      });
      if (own.length) {
        t += beat * (1 + 0.25 * Math.min(2, own.length - 1));
        i++;
      }
    }
    t += beat * 0.75;
  }
  return notes;
}
// Has everything been cast that the name needs? What the casters gave up on doesn't count.
function hung() {
  const t = tone();
  return (
    made === state.name + '|' + state.face &&
    waitingClusters.every(c => {
      const k = castings.get(c.key);
      return k?.failed || k?.pieces?.every((_, i) => k.voices.get(t)?.[i]);
    })
  );
}
// Ringing before that is a wish, and it comes true when the last letter is done. Somebody who loses patience and
// rings again hears what hangs there already.
const patience = "Still casting. It rings as soon as it's done.";
let wish = 0;
function peal() {
  begin();
  const notes = score(),
    now = performance.now();
  if (!hung() && !(wish && now - wish > 1000 && notes.length)) {
    if (!wish) {
      wish = now;
      setTimeout(() => wish === now && say(patience), 700);
    }
    return [];
  }
  wish = 0;
  if ($('note').textContent === patience) remark();
  for (const { b, t, strength } of notes) {
    const s = sweetSpot(b);
    strike(b, s.x, s.y, [0, 0, 1], strength, t);
  }
  return notes;
}

// ---- what the eye sees of the ringing --------------------------------------------------------------------
// The movement is really there, only thousands of times too small and hundreds of times too fast. The picture
// uses the computed shapes and decay times, enlarged by one factor and slowed by another for the whole name.

let slow = false,
  grow = 1,
  slower = 200;
const SEEN = 14;
function exaggerate(all, tau) {
  if (!all.length) return;
  const lows = [];
  for (const b of all) {
    const f = b.voice.freq[0];
    lows.push(f);
    b.reach = 0;
    const a = 1 / Math.sqrt(b.modes.volume);
    for (let k = 0; k < Math.min(6, b.modes.NF); k++)
      b.reach += ((a * a * pulse(b.voice.freq[k], tau) * b.level) / (2 * Math.PI * b.voice.freq[k])) ** 2;
    b.reach = Math.sqrt(b.reach);
  }
  lows.sort((a, b) => a - b);
  slower = lows[lows.length >> 1] / 2.6;
  grow = 0.03 / Math.max(...all.map(b => b.reach));
}
function excite(b, push, tau) {
  const n = b.voice.freq.length,
    r = (b.ring ||= {
      re: new Float64Array(n),
      im: new Float64Array(n),
      out: new Float32Array(b.modes.NX * b.modes.NY * 4),
    });
  for (let k = 0; k < n; k++) {
    const w = 2 * Math.PI * b.voice.freq[k];
    r.im[k] += (push[k] * pulse(b.voice.freq[k], tau)) / (w * w);
  }
}
let slowness = 0;
function vibrate(b, dt) {
  const r = b.ring;
  if (!r) return false;
  const { NF, NE, NX, NY, u } = b.modes,
    w = b.modes.show || b.modes.w,
    { freq, decay } = b.voice,
    cells = NX * NY,
    out = r.out;
  out.fill(0);
  let size = 0;
  const speed = 1 - 0.8 * slowness,
    big = grow * (1 + 2.7 * slowness) * (calm.matches ? 0.4 : 1),
    touchDown = b.held ? 11 : 0;
  for (let k = 0; k < NF + NE; k++) {
    if (k >= SEEN && k < NF) continue;
    if (k >= NF + 4) break;
    const a = ((2 * Math.PI * freq[k]) / slower) * dt * speed,
      d = Math.exp(-(decay[k] * (1 - 0.6 * slowness) + touchDown) * dt),
      c = Math.cos(a) * d,
      s = Math.sin(a) * d,
      x = r.re[k] * c - r.im[k] * s;
    r.im[k] = r.re[k] * s + r.im[k] * c;
    r.re[k] = x;
    const v = x * big,
      m = Math.hypot(x, r.im[k]) * big;
    size += m;
    if (m < 2e-5) continue;
    if (k < NF) for (let q = 0, o = k * cells; q < cells; q++) out[4 * q] += v * w[o + q];
    else
      for (let q = 0, o = (k - NF) * cells * 2; q < cells; q++) {
        out[4 * q + 1] += v * u[o + 2 * q];
        out[4 * q + 2] += v * u[o + 2 * q + 1];
      }
  }
  if (size < 1e-4) {
    b.ring = null;
    return false;
  }
  const most = 0.07 + 0.09 * slowness;
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-most, Math.min(most, out[i]));
  return true;
}

// ---- sand ------------------------------------------------------------------------------------------------

const FEW = 9000;
const sand = new Sand(!solid ? FEW : innerWidth < 700 ? 24000 : 46000);
let sandy = false,
  figure = 6;
// after a blow: the mix of modes that is ringing decides where the sand goes
function stir(b, push, tau) {
  const { freq } = b.voice,
    mix = [];
  for (let k = 0; k < Math.min(16, b.modes.NF); k++)
    mix.push([k, (push[k] * pulse(freq[k], tau)) / (freq[k] * freq[k])]);
  sand.shake(b, mix, 1);
}
// one partial: every letter shows its own figure of the same rank
function draw(k) {
  figure = k;
  for (const b of bodies) if (b.modes) sand.shake(b, [[Math.min(k, b.modes.NF - 1), 1]], 1);
  wake();
}
function pour() {
  if (!sandy) return;
  sand.sprinkle(bodies);
  if (figure >= 0) draw(figure);
}

// ---- the picture -----------------------------------------------------------------------------------------

const camera = { tall: 4, y: 0, rail: -1, yaw: 0, pitch: 0 },
  now = { tall: 4, y: 0, rail: -1, yaw: -0.07, pitch: 0.085 },
  aim = { x: 0, y: 0 };
let lay = 0,
  laying = 0,
  awake = true,
  ticking = false,
  then = 0;
function snap() {
  Object.assign(now, { tall: camera.tall, y: camera.y, rail: camera.rail });
  for (const b of bodies) {
    b.x = b.home.x;
    b.y = b.home.y;
  }
}
function wake() {
  awake = true;
  if (!ticking && !settings.has('still')) {
    ticking = true;
    then = 0;
    requestAnimationFrame(tick);
  }
}

function fitCanvas() {
  const r = density() * quality,
    w = Math.max(2, Math.round(innerWidth * r)),
    h = Math.max(2, Math.round(innerHeight * r));
  if (paper.width !== w || paper.height !== h) {
    paper.width = w;
    paper.height = h;
  }
}

export function step(dt) {
  clock += dt;
  let busy = false;
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= clock) timers.splice(i, 1)[0].f();
  if (timers.length) busy = true;
  const ease = (from, to, rate) => {
    const d = to - from;
    if (Math.abs(d) < 1e-4) return to;
    busy = true;
    return from + d * (1 - Math.exp(-rate * dt));
  };
  slowness = ease(slowness, slow ? 1 : 0, 5);
  lay = ease(lay, laying, 4);
  now.tall = ease(now.tall, camera.tall * (1 - 0.1 * lay), 7);
  now.y = ease(now.y, camera.y, 7);
  now.rail = ease(now.rail, camera.rail, 7);
  // letters bend towards you and away, which can't be seen from the front: in slow motion the camera walks round to the side
  now.yaw = ease(
    now.yaw,
    (calm.matches ? 0 : aim.x * 0.085 + 0.5 * slowness * (1 - lay)) - 0.07 * (1 - lay),
    3.2,
  );
  now.pitch = ease(now.pitch, (calm.matches ? 0 : aim.y * 0.05) + 0.085 + lay * 0.56, 3.2);
  const g = Math.max(2.5, Math.min(30, 9.8 / sizes[state.size].em));
  for (const b of bodies) {
    b.x = ease(b.x, b.home.x, 11);
    b.y = ease(b.y, b.home.y, 11);
    b.show = Math.min(1, b.show + dt * (calm.matches ? 4 : 9));
    if (b.show < 1) busy = true;
    if (b.heat > 0) {
      b.heat = Math.max(0, b.heat - dt * (b.voice ? 0.62 : 0.16));
      busy = true;
    }
    for (let k = 0; k < 4; k++) if (swing(b, dt / 4, g, now.rail) > 0.0006) busy = true;
    if (lay > 0)
      for (let i = 0; i < 4; i++) {
        b.q[i] *= 1 - lay * Math.min(1, dt * 8);
        b.v[i] *= 1 - lay * Math.min(1, dt * 8);
      }
    place(b, now.rail);
    b.moving = vibrate(b, dt) && !(lay > 0.5);
    if (b.ring) busy = true;
  }
  if (lay > 0 && sand.step(dt)) busy = true;
  return busy;
}
export function paint() {
  fitCanvas();
  scene.dark = night.matches ? 1 : 0;
  // from the side the near end of a name looks longer than the far one; step over until both are as far from the middle
  const half = Math.max(0.5, ...bodies.map(b => Math.max(-b.home.x - b.p.left, b.home.x + b.p.right))),
    D = now.tall / 2 / TAN,
    s = half * Math.sin(now.yaw);
  scene.look({
    tall: now.tall,
    x: (half * s * D) / (D * D - s * s),
    y: now.y,
    yaw: now.yaw,
    pitch: now.pitch,
  });
  if (solid) for (const b of bodies) if (b.moving) scene.motion(scene.piece(b.p), b.modes, b.ring.out);
  scene.draw({
    bodies,
    railY: now.rail,
    metal: metals[state.metal],
    wall: 0.36 - 0.24 * lay,
    lay,
    center: [0, now.y],
    sand: lay > 0.02 ? { groups: sand.groups, alpha: Math.min(1, lay * 1.4) } : null,
  });
}
function tick(t) {
  const dt = then ? Math.min(0.05, (t - then) / 1000) : 1 / 60;
  if (then) pace(t - then);
  then = t;
  awake = false;
  const busy = step(dt);
  paint();
  if (busy || awake) requestAnimationFrame(tick);
  else ticking = false;
}
// Too slow for this machine? Draw fewer pixels rather than fewer frames.
const density = () => Math.min(devicePixelRatio || 1, innerWidth < 700 ? 2.5 : 2),
  full = gentle ? 0.6 / density() : 1;
let quality = full,
  late = 0,
  crawl = 0,
  drops = 0,
  first = 0,
  time = 0,
  frames = 0,
  enough = false,
  filming = false;
function pace(ms) {
  if (filming || ms > 1500) return; // a video can't change its size halfway; asleep is not slow
  // Several frames a second at best, with nothing else going on: no number of pixels saves that. Draw flat.
  if (solid && !pool.some(s => s.busy)) {
    crawl = ms > 120 ? crawl + Math.min(ms, 400) : 0;
    if (crawl > 900) {
      scene.gl.getExtension('WEBGL_lose_context')?.loseContext();
      scene.onrestore = null;
      flat('WebGL is too slow here');
      sand.many = FEW;
      sand.beds.clear();
      pour();
      quality = 0.6 / density();
      drops = 0;
    }
  }
  if (enough) return;
  const w = ms > 50 ? 0.12 : 0.05;
  late += w * ((ms > 22) - late);
  time += Math.min(ms, 400);
  frames++;
  if (late < 0.6 || quality < (solid ? 0.45 : 0.4 / density())) return;
  const mean = time / frames;
  first ||= mean;
  // Three steps down and not a bit faster? Then pixels aren't the trouble (a phone saving its battery draws 30 frames a second), so give them back.
  if (drops === 3 && mean > 0.9 * first) {
    quality = full;
    enough = true;
    return;
  }
  quality *= 0.85;
  drops++;
  late = time = frames = 0;
}

// ---- pointer: a small hammer -----------------------------------------------------------------------------

const hammer = $('hammer'),
  mallet = matchMedia('(hover: hover) and (pointer: fine)').matches;
if (mallet) document.documentElement.classList.add('mallet');
const pointers = new Map();
let speed = 0,
  before = null;
function pick(cx, cy) {
  const box = stage.getBoundingClientRect(),
    u = ((cx - box.left) / box.width) * 2 - 1,
    v = 1 - ((cy - box.top) / box.height) * 2;
  const { eye, dir } = scene.ray(u, v);
  let best = null;
  for (const b of bodies) {
    if (!b.local) continue;
    const h = hit(b, eye, dir);
    if (h && (!best || h.t < best.t)) best = { ...h, b };
  }
  return best;
}
function tap(h, strength) {
  strike(h.b, h.x, h.y, h.n, strength);
  if (mallet) swingHammer();
}
function swingHammer() {
  hammer.firstElementChild.animate(
    calm.matches ? [] : [{ transform: 'rotate(-20deg)' }, { transform: 'rotate(14deg)' }],
    { duration: 190, easing: 'cubic-bezier(.2,.9,.3,1)' },
  );
}
stage.addEventListener('pointerdown', e => {
  if (e.button) return;
  sound.start();
  if (document.activeElement === input) input.blur();
  stage.setPointerCapture?.(e.pointerId);
  const h = pick(e.clientX, e.clientY),
    p = { x: e.clientX, y: e.clientY, t: e.timeStamp, h, run: 0 };
  pointers.set(e.pointerId, p);
  if (h) {
    tap(h, Math.min(1, 0.42 + speed * 0.22 + (e.pointerType === 'pen' ? e.pressure * 0.3 : 0)));
    p.hold = setTimeout(() => {
      p.damp = h.b;
      hold(h.b, true);
    }, 380);
  }
});
const hold = (b, on) => {
  b.held = on;
  sound.send({ type: 'damp', id: b.id, on });
};
const letGo = e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  clearTimeout(p.hold);
  if (p.damp) hold(p.damp, false);
  pointers.delete(e.pointerId);
};
for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(k, letGo);
addEventListener('pointermove', e => {
  aim.x = (e.clientX / innerWidth) * 2 - 1;
  aim.y = (e.clientY / innerHeight) * 2 - 1;
  if (e.pointerType === 'mouse' || pointers.size) wake();
  if (before) {
    const dt = Math.max(4, e.timeStamp - before.t),
      s = Math.hypot(e.clientX - before.x, e.clientY - before.y) / dt;
    speed += (s - speed) * Math.min(1, dt / 60);
  }
  before = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  if (mallet) {
    hammer.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    hammer.classList.toggle('on', e.target === stage && e.pointerType === 'mouse');
  }
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const far = Math.hypot(e.clientX - p.x, e.clientY - p.y);
  if (far < 5) return;
  // walk along the way in small steps so that a fast stroke misses nothing
  const steps = Math.min(24, Math.ceil(far / (layout.px * 0.06))),
    hits = [];
  for (let i = 1; i <= steps; i++) {
    const h = pick(p.x + ((e.clientX - p.x) * i) / steps, p.y + ((e.clientY - p.y) * i) / steps);
    p.run += far / steps / layout.px;
    if (h && (h.b !== p.h?.b || p.run > 0.34)) {
      hits.push(h);
      p.run = 0;
    }
    if (h || !p.keep) p.h = h;
  }
  if (far > 5) {
    clearTimeout(p.hold);
    if (p.damp) {
      hold(p.damp, false);
      p.damp = null;
    }
  }
  p.x = e.clientX;
  p.y = e.clientY;
  hits.forEach(h => tap(h, Math.min(0.9, 0.26 + speed * 0.2)));
});
document.documentElement.addEventListener('pointerleave', () => {
  hammer.classList.remove('on');
  aim.x = aim.y = 0;
  wake();
});

// ---- words and buttons -----------------------------------------------------------------------------------

function say(text) {
  $('note').textContent = text;
}
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export function noteName(f) {
  const m = 69 + 12 * Math.log2(f / 440),
    n = Math.round(m);
  return NOTES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
}
let shown = -1;
function listPartials() {
  const box = $('partials'),
    b = last;
  shown = -1;
  if (!b?.voice || !bodies.includes(b)) {
    box.hidden = true;
    return;
  }
  const list = [...b.voice.freq.slice(0, b.modes.NF)].map((f, k) => ({ f, k })).slice(0, 9);
  box.replaceChildren(
    ...list.map(({ f, k }) => {
      const e = document.createElement('button'),
        s = document.createElement('span');
      e.type = 'button';
      e.textContent = f < 20 ? 'too low' : f > 17000 ? 'too high' : noteName(f);
      s.textContent = f < 100 ? f.toFixed(1) + ' Hz' : Math.round(f) + ' Hz';
      e.append(s);
      e.setAttribute('aria-pressed', 'false');
      e.onclick = () => single(b, k, e);
      return e;
    }),
  );
  if (box.hidden) {
    box.hidden = false;
    measure();
    hang();
  }
}
// one partial on its own
function single(b, k, e) {
  sound.start();
  for (const o of $('partials').children) o.setAttribute('aria-pressed', o === e);
  shown = k;
  const f = b.voice.freq[k],
    tau = contact(metals[state.metal], sizes[state.size].em, 0.45),
    push = new Float32Array(b.voice.freq.length),
    g = b.voice.gain;
  push[k] = Math.min(
    0.22 /
      Math.max(
        1e-9,
        Math.hypot(g[4 * k], g[4 * k + 1], g[4 * k + 2], g[4 * k + 3]) *
          pulse(f, tau) *
          Math.max(ear(f), 0.2),
      ),
    (8 * Math.PI * f * b.level) / Math.sqrt(b.modes.volume),
  );
  if (sandy) draw(k);
  sound.send({ type: 'hush' }, { type: 'strike', id: b.id, push, tau, at: 0.02 });
  for (const o of bodies) o.ring = null;
  const seen = new Float32Array(push.length),
    w = 2 * Math.PI * f;
  seen[k] = ((0.05 / grow) * w * w) / pulse(f, tau) / 4;
  excite(b, seen, tau);
  wake();
}

for (const [id, list] of [
  ['face', faces],
  ['metal', metals],
  ['size', sizes],
]) {
  for (const key in list) $(id).add(new Option(list[key].name, key));
  $(id).onchange = e => {
    state[id] = e.target.value;
    changed(id === 'face');
    if (id !== 'face') later(0.35, () => peal());
    sound.start();
  };
}
// Older Safari and Firefox make a menu as wide as its longest entry
function fitWords() {
  if (globalThis.CSS?.supports('field-sizing', 'content')) return;
  const pen = document.createElement('canvas').getContext('2d');
  for (const s of document.querySelectorAll('select')) {
    const c = getComputedStyle(s);
    pen.font = `${c.fontSize} ${c.fontFamily}`;
    s.style.width = Math.ceil(pen.measureText(s.selectedOptions[0]?.text || '').width) + 1 + 'px';
  }
}
function changed(shape) {
  fitWords();
  write();
  if (shape) recast();
  else {
    remark();
    measure();
    hang();
    waitingClusters.forEach(ask);
    dispatch();
    tune();
    listPartials();
    wake();
  }
}
function write() {
  const extra = ['metal', 'size', 'face']
    .filter(k => state[k] !== { metal: 'bronze', size: 'chair', face: 'block' }[k])
    .map(k => state[k]);
  history.replaceState(
    null,
    '',
    location.pathname + location.search + '#' + [encodeURIComponent(state.name), ...extra].join('/'),
  );
  document.title = state.name ? state.name + ' · peal' : 'peal';
}
function read() {
  const [name, ...rest] = location.hash.slice(1).split('/');
  Object.assign(state, { face: 'block', metal: 'bronze', size: 'chair' });
  try {
    state.name = name ? tidy(decodeURIComponent(name)).trim() || 'peal' : 'peal';
  } catch {
    state.name = 'peal';
  }
  for (const k of rest) {
    if (Object.hasOwn(metals, k)) state.metal = k;
    else if (Object.hasOwn(sizes, k)) state.size = k;
    else if (Object.hasOwn(faces, k)) state.face = k;
  }
  for (const id of ['face', 'metal', 'size']) $(id).value = state[id];
  input.value = state.name;
  $('ghost').textContent = state.name;
  if (location.hash) document.title = state.name + ' · peal';
}
input.addEventListener('input', () => {
  const t = tidy(input.value);
  cut = false;
  if (t !== input.value && [...input.value].length > MOST) {
    cut = t.length < input.value.trim().length;
    input.value = t;
  }
  touched();
  $('ghost').textContent = input.value;
  const name = t.trim();
  typed = performance.now();
  if (name === state.name) {
    if (cut) remark();
    return;
  }
  state.name = name;
  write();
  if (last && !name) $('partials').hidden = true;
  recast();
});
$('order').onsubmit = e => {
  e.preventDefault();
  input.blur();
  peal();
};
$('ring').onclick = peal;
$('slow').onclick = e => {
  slow = !slow;
  e.currentTarget.setAttribute('aria-pressed', slow);
  wake();
  if (slow && !bodies.some(b => b.ring)) peal();
};
$('sand').onclick = e => {
  sandy = !sandy;
  laying = sandy ? 1 : 0;
  e.currentTarget.setAttribute('aria-pressed', sandy);
  figure = shown >= 0 ? shown : 6;
  if (sandy) pour();
  else
    later(1.2, () => {
      if (!sandy) sand.beds.clear();
    });
  measure();
  hang();
};

// ---- keeping it ------------------------------------------------------------------------------------------

const file = ending =>
  `${state.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'name'}-${state.metal}.${ending}`;
for (const [id, box] of [
  ['keep', 'keeping'],
  ['why', 'about'],
])
  $(id).onclick = async () => {
    if (id === 'why') await explain();
    $(box).showModal();
  };
for (const d of document.querySelectorAll('dialog'))
  d.addEventListener('click', e => {
    if (e.target === d) d.close();
  });
$('link').onclick = async () => {
  write();
  const url = location.href.replace(/\?[^#]*/, '');
  $('keeping').close();
  if (navigator.share && !mallet) {
    try {
      await navigator.share({ url, title: document.title });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    say('Link copied.');
  } catch {
    say(url);
  }
};
export function recording() {
  const notes = score(),
    size = sizes[state.size],
    end = notes.at(-1)?.t ?? 0,
    ring = Math.max(0.6, ...notes.map(({ b }) => 4.6 / b.voice.decay[0]));
  const messages = [
    { type: 'room', size: size.room, wet: 0.1 + 0.22 * size.room },
    ...notes.map(({ b }) => ({ type: 'voice', id: b.id, ...b.voice })),
    ...notes.map(({ b, t, strength }) => {
      const s = sweetSpot(b);
      return message(b, s.x, s.y, [0, 0, 1], strength, t);
    }),
  ];
  return { seconds: end + Math.min(7, ring) + 0.4, messages };
}
$('wav').onclick = async () => {
  $('keeping').close();
  if (!hung()) return say('Still casting. Try again in a moment.');
  if (!bodies.some(b => b.voice)) return say('Nothing is hanging there yet.');
  say('Ringing it into a file…');
  save(wav(await bounce(recording())), file('wav'));
  say('Saved the sound.');
};
$('clip').onclick = async () => {
  $('keeping').close();
  if (!hung()) return say('Still casting. Try again in a moment.');
  if (!bodies.some(b => b.voice)) return say('Nothing is hanging there yet.');
  await sound.start();
  const { seconds } = recording();
  say('Recording…');
  filming = true;
  try {
    const wait = record(paper, sound, Math.min(12, seconds));
    setTimeout(peal, 350);
    const { blob, ending } = await wait;
    save(blob, file(ending));
    say('Saved the video.');
  } catch (e) {
    say(
      e.message === 'empty'
        ? 'The video came out empty. Try again, or keep the sound.'
        : "This browser can't record video. The sound and the link still work.",
    );
  } finally {
    filming = false;
  }
};
async function explain() {
  if (!$('about-text').firstChild) $('about-text').innerHTML = (await import('./about.js')).text;
}
// for people who can't see which letter swings. only for the keys, so dragging stays quiet
function readOut(letter) {
  const line = $('struck');
  line.textContent = ''; // the same letter twice is read twice
  setTimeout(() => (line.textContent = letter), 50);
}
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  const field = e.target.closest?.('input, select, button');
  // the page opens with the whole name selected, and the first thing people press is space
  if (
    e.target === input &&
    e.key === ' ' &&
    input.value &&
    !input.selectionStart &&
    input.selectionEnd === input.value.length
  ) {
    e.preventDefault();
    input.blur();
    peal();
    return;
  }
  if (e.target === stage && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && bodies.length) {
    const row = [...bodies].sort((a, b) => a.slot - b.slot || b.p.area - a.p.area);
    if (e.key === 'ArrowRight') chosen = (chosen + 1) % row.length;
    else chosen = (chosen > 0 ? Math.min(chosen, row.length) : row.length) - 1;
    const b = row[chosen];
    if (b.voice) {
      const s = sweetSpot(b);
      strike(b, s.x, s.y, [0, 0, 1], 0.5);
      readOut(castings.get(b.key).c.text);
    }
    e.preventDefault();
    return;
  }
  if (field) return;
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    peal();
  } else if (e.key === 'Backspace') input.focus();
  else if (e.key.length === 1) {
    input.focus();
    input.select();
  } // a letter starts a new name
});
if (solid) scene.onrestore = wake;
addEventListener('hashchange', () => {
  cut = false;
  read();
  recast();
  fitWords();
});
const refit = () => {
  fitWords();
  measure();
  hang();
};
addEventListener('resize', refit);
window.visualViewport?.addEventListener('resize', refit);
window.visualViewport?.addEventListener('scroll', refit);
calm.addEventListener('change', wake);
night.addEventListener('change', wake);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    then = 0;
    wake();
    if (sound.context?.state === 'suspended' || sound.context?.state === 'interrupted')
      sound.context.resume().catch(() => {});
  }
});
document.fonts.addEventListener?.('loadingdone', () => forget());

export const peep = {
  state,
  get solid() {
    return solid;
  },
  step,
  paint,
  Ring,
  get clock() {
    return clock;
  },
  slow: v => {
    slow = v;
  },
  look: (x, y) => {
    aim.x = x;
    aim.y = y;
  },
  stats,
  sound,
  get bodies() {
    return bodies;
  },
  get scene() {
    return scene;
  },
  get quality() {
    return quality;
  },
  get settled() {
    return Math.abs(now.tall - camera.tall) < 0.01 && Math.abs(now.y - camera.y) < 0.01;
  },
  pace,
  get idle() {
    return pool.length > 0 && pool.every(s => s.warm && !s.busy);
  },
  peal,
  score,
  recording,
  bounce,
  wav,
  sand,
  strike,
  sweetSpot,
  pick,
  wake,
  castings,
  get words() {
    return words;
  },
};
if (settings.has('test')) globalThis.peep = peep;

read();
recast();
fitWords();
document.fonts.ready.then(fitWords);
if (mallet && !settings.has('test')) {
  input.focus({ preventScroll: true });
  input.select();
}
