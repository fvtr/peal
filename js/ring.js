// The sound itself. Every mode of every piece is a decaying rotation, and a blow is a short push that is
// fed in sample by sample, so hitting a letter that already rings adds to (or fights) what is there.
//
// This file runs in three places: as an AudioWorklet, inside the page when it writes a WAV, and in Node for
// the tests. All three produce the same samples. It must not import anything.

const TINY = 1e-7;

export class Ring {
  constructor(rate) {
    this.rate = rate;
    this.voices = new Map();
    this.blows = [];
    this.now = 0;
    this.gone = 0;
    this.room = new Room(rate);
    this.limit = new Limiter(rate);
    this.level = 1;
    this.L = new Float64Array(128);
    this.R = new Float64Array(128);
    this.partL = new Float64Array(128);
    this.partR = new Float64Array(128);
    this.dcL = this.dcR = 0;
    this.pL = this.pR = 0;
  }

  handle(m) {
    if (m.type === 'voice') this.voice(m);
    else if (m.type === 'strike') this.strike(m);
    else if (m.type === 'damp') {
      const v = this.voices.get(m.id);
      if (v) v.damp = m.on ? 1 : 0;
    } else if (m.type === 'drop') {
      for (const [id, v] of this.voices) if (!m.keep.includes(id)) v.leaving = true;
    } else if (m.type === 'room') this.room.set(m.size, m.wet);
    else if (m.type === 'hush') {
      this.blows.length = 0;
      for (const v of this.voices.values()) v.hush = this.rate * 0.25;
    }
  }

  // freq (Hz), decay (1/s), gain (left re, left im, right re, right im per mode)
  voice({ id, freq, decay, gain }) {
    const n = freq.length,
      dt = 1 / this.rate,
      old = this.voices.get(id);
    const v = {
      n,
      id,
      cos: new Float64Array(n),
      sin: new Float64Array(n),
      re: new Float64Array(n),
      im: new Float64Array(n),
      gain,
      freq,
      decay,
      damp: 0,
      held: 0,
      hush: 0,
      awake: false,
      leaving: false,
      thud: 0,
      level: 1,
      aim: 1,
    };
    for (let k = 0; k < n; k++) {
      if (freq[k] > 0.45 * this.rate) continue; // above hearing; left out rather than folded back
      const r = Math.exp(-decay[k] * dt),
        a = 2 * Math.PI * freq[k] * dt;
      v.cos[k] = r * Math.cos(a);
      v.sin[k] = r * Math.sin(a);
    }
    if (old?.awake) {
      // a new metal keeps ringing. every tone is louder or softer in it, and a jump would click, so the two
      // change places within 20 ms
      if (old.n === n) {
        v.re.set(old.re);
        v.im.set(old.im);
        v.awake = true;
        v.level = old.aim = 0;
      }
      // other tones: the old ones die away by themselves
      old.leaving = true;
      this.voices.set((old.id = 'was ' + ++this.gone), old);
    }
    this.voices.set(id, v);
  }

  // push: how hard the blow drives each mode; tau: how long the hammer stays in contact; at: seconds from now
  strike({ id, push, tau, at = 0, thud = 0 }) {
    const len = Math.max(3, tau * this.rate),
      shape = new Float64Array(Math.ceil(len));
    let sum = 0;
    for (let i = 0; i < shape.length; i++) sum += shape[i] = Math.sin(Math.PI * Math.min(1, (i + 0.5) / len));
    for (let i = 0; i < shape.length; i++) shape[i] /= sum;
    this.blows.push({
      id,
      push,
      shape,
      start: this.now + Math.round(at * this.rate),
      thud: thud * this.rate,
    });
    if (this.blows.length > 400) this.blows.shift();
  }

  // Add up to 128 samples to L and R.
  bells(L, R, n) {
    const from = this.now,
      to = from + n;
    for (let b = this.blows.length - 1; b >= 0; b--) {
      const blow = this.blows[b],
        v = this.voices.get(blow.id),
        end = blow.start + blow.shape.length;
      if (end <= from || !v) {
        if (end <= from) this.blows.splice(b, 1);
        continue;
      }
      if (blow.start < to) {
        // the letter changed while the hammer was on its way: tones the blow doesn't know get nothing
        if (blow.push.length < v.n) {
          const push = new Float32Array(v.n);
          push.set(blow.push);
          blow.push = push;
        }
        v.awake = true;
        (v.hits ||= []).push(blow);
        v.hush = 0;
      }
    }
    for (const [id, v] of this.voices) {
      if (v.leaving && !v.awake) {
        this.voices.delete(id);
        continue;
      }
      if (!v.awake) continue;
      // a finger, a new name or the hush button: drain every mode quickly instead of cutting it off
      v.held += ((v.damp || v.leaving ? 1 : 0) - v.held) * 0.06;
      const soft = v.held > 1e-3 || v.hush > 0 ? Math.exp(-(v.hush > 0 ? 18 : 11 * v.held) / this.rate) : 1;
      if (v.hush > 0) v.hush -= n;
      const { re, im, cos, sin, gain } = v,
        hits = v.hits,
        moving = v.level < 1 || v.aim < 1,
        outL = moving ? this.partL.fill(0) : L,
        outR = moving ? this.partR.fill(0) : R;
      let loud = 0;
      for (let k = 0; k < v.n; k++) {
        let x = re[k],
          y = im[k];
        const c = cos[k] * soft,
          s = sin[k] * soft;
        if (c === 0 && s === 0) continue;
        const a = gain[4 * k],
          b = gain[4 * k + 1],
          d = gain[4 * k + 2],
          e = gain[4 * k + 3];
        if (hits) {
          for (let i = 0; i < n; i++) {
            let f = 0;
            for (const h of hits) {
              const j = from + i - h.start;
              if (j >= 0 && j < h.shape.length) f += h.shape[j] * h.push[k];
            }
            const u = x * c - y * s;
            y = x * s + y * c + f;
            x = u;
            outL[i] += a * x - b * y;
            outR[i] += d * x - e * y;
          }
        } else {
          if (x * x + y * y < TINY * TINY) {
            re[k] = im[k] = 0;
            continue;
          }
          for (let i = 0; i < n; i++) {
            const u = x * c - y * s;
            y = x * s + y * c;
            x = u;
            outL[i] += a * x - b * y;
            outR[i] += d * x - e * y;
          }
        }
        re[k] = x;
        im[k] = y;
        loud += x * x + y * y;
      }
      // the letter as a whole is knocked back during contact, which pushes one short puff of air: the thud
      if (hits)
        for (const h of hits)
          if (h.thud)
            for (let i = 0; i < n; i++) {
              const j = from + i - h.start;
              if (j >= 0 && j < h.shape.length) {
                outL[i] += h.shape[j] * h.thud;
                outR[i] += h.shape[j] * h.thud;
              }
            }
      if (moving) {
        const step = 1 / (0.02 * this.rate);
        for (let i = 0; i < n; i++) {
          v.level = v.aim ? Math.min(1, v.level + step) : Math.max(0, v.level - step);
          L[i] += outL[i] * v.level;
          R[i] += outR[i] * v.level;
        }
      }
      v.hits = null;
      v.awake = v.level > 0 && (loud > TINY * TINY * v.n || this.blows.some(b => b.id === id));
    }
    this.now = to;
  }

  process(outL, outR, n = outL.length) {
    const { L, R } = this;
    for (let at = 0; at < n; at += 128) {
      const m = Math.min(128, n - at);
      L.fill(0);
      R.fill(0);
      this.bells(L, R, m);
      this.room.add(L, R, m);
      // nothing below hearing leaves the page (one-pole high-pass, 18 Hz)
      const h = 1 - (2 * Math.PI * 18) / this.rate;
      for (let i = 0; i < m; i++) {
        const l = L[i],
          r = R[i];
        this.dcL = l - this.pL + h * this.dcL;
        this.pL = l;
        this.dcR = r - this.pR + h * this.dcR;
        this.pR = r;
        L[i] = this.dcL;
        R[i] = this.dcR;
      }
      this.limit.run(L, R, m);
      for (let i = 0; i < m; i++) {
        outL[at + i] = L[i];
        if (outR) outR[at + i] = R[i];
      }
    }
  }
}

// A room: eight delay lines feeding each other (a feedback delay network), a little duller each time round.
class Hall {
  constructor(rate, size) {
    const ms = [23.3, 28.7, 31.9, 37.1, 41.3, 43.9, 51.1, 57.7].map(v => v * (0.45 + 1.5 * size)),
      last = 0.35 + 3.0 * size * size;
    this.size = size;
    this.lines = ms.map(v => ({
      buf: new Float64Array(Math.round((v * rate) / 1000)),
      at: 0,
      low: 0,
      back: Math.pow(10, (-3 * v) / 1000 / last),
    }));
    this.dull = Math.exp((-2 * Math.PI * (6500 - 3000 * size)) / rate);
    this.open = 0;
  }
}
// The bells ring in one hall at a time. When the size changes, the door to the old hall closes over 30 ms and its echo
// dies in there, while the door to the new one opens.
class Room {
  constructor(rate) {
    this.rate = rate;
    this.halls = [];
    this.quiet = 1e9;
    this.set(0.5, 0.2);
  }
  set(size, wet) {
    let h = this.halls.find(h => h.size === size);
    if (!h) h = new Hall(this.rate, size);
    h.aim = wet;
    if (this.quiet > this.rate * 6) {
      this.halls = [h];
      h.open = 1;
      h.wet = wet;
    } else if (!this.halls.includes(h)) {
      this.halls.push(h);
      h.wet = wet;
    }
    this.now = h;
  }
  add(L, R, n) {
    const o = (this.out ||= new Float64Array(8)),
      door = 1 / (0.03 * this.rate);
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    if (peak > 1e-7) this.quiet = 0;
    else if ((this.quiet += n) > this.rate * 6) return;
    const l = (this.l ||= new Float64Array(128)),
      r = (this.r ||= new Float64Array(128));
    for (let i = 0; i < n; i++) {
      l[i] = L[i];
      r[i] = R[i];
    }
    for (const h of this.halls) {
      const g = h.lines,
        d = h.dull;
      let left = 0;
      for (let i = 0; i < n; i++) {
        h.open = h === this.now ? Math.min(1, h.open + door) : Math.max(0, h.open - door);
        h.wet += (h.aim - h.wet) * 1e-3;
        let sum = 0;
        for (let k = 0; k < 8; k++) {
          const q = g[k];
          q.low = q.buf[q.at] * (1 - d) + q.low * d;
          o[k] = q.low * q.back;
          sum += o[k];
          left = Math.max(left, Math.abs(o[k]));
        }
        sum *= 0.25;
        for (let k = 0; k < 8; k++) {
          const q = g[k];
          q.buf[q.at] = (k & 1 ? r[i] : l[i]) * h.open * 0.5 + o[k] - sum;
          if (++q.at === q.buf.length) q.at = 0;
        }
        L[i] += h.wet * (o[0] - o[2] + o[4] - o[6] + 0.4 * (o[1] - o[5]));
        R[i] += h.wet * (o[1] - o[3] + o[5] - o[7] + 0.4 * (o[2] - o[6]));
      }
      h.still = left < 1e-6 ? (h.still || 0) + n : 0;
    }
    if (this.halls.length > 1)
      this.halls = this.halls.filter(h => h === this.now || h.open > 0 || h.still < this.rate / 4);
  }
}

// Looks 4 ms ahead and turns down smoothly before a peak arrives, so that nothing ever passes 0.89 (-1 dB).
class Limiter {
  constructor(rate) {
    this.size = Math.round(rate * 0.004);
    this.bufL = new Float64Array(this.size);
    this.bufR = new Float64Array(this.size);
    this.need = new Float64Array(this.size).fill(1);
    this.at = 0;
    this.sum = this.size;
    this.box = new Float64Array(this.size).fill(1);
    this.hold = 1;
    this.back = 1 - Math.exp(-1 / (rate * 0.18));
  }
  run(L, R, n) {
    const N = this.size;
    for (let i = 0; i < n; i++) {
      const peak = Math.max(Math.abs(L[i]), Math.abs(R[i])),
        want = peak > 0.89 ? 0.89 / peak : 1;
      // the lowest gain needed inside the window, let go slowly, then averaged over the window
      if (want < this.hold) {
        this.hold = want;
        this.left = N;
      } else if (this.left > 0) this.left--;
      else this.hold += (1 - this.hold) * this.back;
      this.sum += this.hold - this.box[this.at];
      this.box[this.at] = this.hold;
      const g = Math.min(1, this.sum / N),
        l = this.bufL[this.at],
        r = this.bufR[this.at];
      this.bufL[this.at] = L[i];
      this.bufR[this.at] = R[i];
      if (++this.at === N) this.at = 0;
      L[i] = Math.max(-0.9, Math.min(0.9, l * g));
      R[i] = Math.max(-0.9, Math.min(0.9, r * g));
    }
  }
}

if (typeof registerProcessor === 'function')
  registerProcessor(
    'ring',
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.ring = new Ring(sampleRate);
        this.port.onmessage = e => {
          for (const m of e.data) this.ring.handle(m);
        };
      }
      process(_, [out]) {
        this.ring.process(out[0], out[1]);
        return true;
      }
    },
  );
