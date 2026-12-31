// Everything about a blow that the sound engine and the picture both need: contact time, the push into each mode,
// and a level that makes every name comfortable to listen to.
import { touch, shapeAt } from './voice.js';
import { at } from './shape.js';

const HAMMER = 3e9; // stiffness of the hammer head (Pa), hard wood or nylon

// How long a hammer stays in contact, after Hertz. The hammer grows with the letter, so the time does too; a
// harder blow is a little shorter and therefore brighter.
export function contact(metal, em, strength) {
  const soft = (1 / HAMMER + 1 / metal.E) * HAMMER;
  return 0.62e-3 * em * soft ** 0.4 * (0.45 / Math.max(0.05, strength)) ** 0.2;
}
// What a push of length tau (half a sine wave, unit area) gives to a mode at frequency f.
export function pulse(f, tau) {
  const x = 2 * f * tau,
    d = 1 - x * x;
  return Math.abs(d) < 1e-3 ? Math.PI / 4 : Math.cos(Math.PI * f * tau) / d;
}
// IEC 61672 A-weighting as a factor: the ear's sensitivity.
export function ear(f) {
  const q = f * f;
  return (
    (1.2589 * 12194 ** 2 * q * q) /
    ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2))
  );
}
// The push into each mode, in units of acceleration (hence omega), for a blow of `strength` 0..1 with normal n.
export function blow(piece, x, y, n, strength) {
  const push = touch(piece.modes, x, y, n),
    { freq } = piece.voice;
  for (let k = 0; k < push.length; k++) push[k] *= 2 * Math.PI * freq[k] * strength * piece.level;
  return push;
}
// How much a frequency counts when setting the level: the ear's curve, but very high tones never count as quiet
// (they pierce before they are loud) and the ear's touchiest octave counts extra.
const weigh = f =>
  (f > 1000 ? Math.max(1.25, ear(f)) : ear(f)) * (1 + 0.6 * Math.exp(-((Math.log2(f / 3800) / 0.8) ** 2)));

// The good place to hit: where the lowest, loudest modes move most, away from the edge.
export function sweet(piece, tau) {
  const { p, modes, voice } = piece;
  if (piece.sweet?.voice === voice) return piece.sweet;
  const { pts, NF } = modes,
    { freq, gain } = voice,
    few = Math.min(NF, 12),
    use = new Float64Array(few);
  let best = null;
  for (let k = 0; k < few; k++)
    use[k] =
      ear(freq[k]) * freq[k] * Math.hypot(gain[4 * k], gain[4 * k + 2]) * Math.abs(pulse(freq[k], tau));
  for (let q = 0; q < pts.length; q += 3) {
    const x = pts[q],
      y = pts[q + 1];
    if (-at(p, p.sdf, x, y) < 0.045 && p.deepest > 0.06) continue;
    let s = 0;
    for (let k = 0; k < few; k++) s += Math.min(Math.abs(shapeAt(modes, modes.w, 1, k, x, y)), 3) * use[k];
    if (!best || s > best.s) best = { s, x, y };
  }
  return (piece.sweet = { x: p.cx, y: p.cy, ...best, voice });
}

// That blow before levelling: loudness over the first tenth of a second, and roughly the highest peak.
function measure(piece, tau) {
  const {
      modes,
      voice: { freq, decay, gain },
    } = piece,
    spot = sweet(piece, tau),
    push = touch(modes, spot.x, spot.y, [0, 0, 1]);
  let sum = 0,
    peak = 0;
  for (let k = 0; k < freq.length; k++) {
    if (freq[k] > 19000) continue;
    const a = 2 * Math.PI * freq[k] * push[k] * pulse(freq[k], tau),
      d = 2 * decay[k] * 0.1,
      g = (gain[4 * k] ** 2 + gain[4 * k + 1] ** 2 + gain[4 * k + 2] ** 2 + gain[4 * k + 3] ** 2) / 2,
      power = a * a * g;
    peak += power;
    sum += (power * weigh(freq[k]) ** 2 * (1 - Math.exp(-d))) / d;
  }
  return { loud: Math.sqrt(sum), peak: 2.2 * Math.sqrt(peak) };
}

// The recoil. During contact the letter as a whole is pushed back, and that short push of air is the thud under
// the tone. In the units of the modes it is one more mode, with frequency zero: mass and radiating area only.
// On small and on dull pieces it would be a crack far louder than the ring, so it is held to half the ring's peak.
export function thud(piece, strength, tau, em) {
  const { modes, level, peak } = piece,
    ka = (((Math.PI * em) / tau / 343) * modes.reach) / 2,
    free = ((modes.area / modes.volume) * ka) / Math.sqrt(1 + ka * ka);
  return strength * level * Math.min(free, (0.5 * peak * tau * 2) / Math.PI);
}

// Real letters of one name differ in loudness by far more than is pleasant (the dot of an i against a W). Keep a
// third of the difference, bring the name to the same level whatever it is made of, and never let the ring of a
// single blow come near full scale.
export function balance(pieces, tau) {
  const m = pieces.map(p => measure(p, tau)),
    floor = Math.max(...m.map(q => q.loud)) * 0.02 + 1e-9;
  let sum = 0,
    weight = 0;
  pieces.forEach((p, i) => {
    if (m[i].loud > floor) {
      sum += Math.log(m[i].loud) * p.modes.volume;
      weight += p.modes.volume;
    }
  });
  const middle = Math.exp(sum / Math.max(weight, 1e-9));
  pieces.forEach((p, i) => {
    p.peak = m[i].peak;
    p.level = Math.min(
      (0.17 / middle) * (middle / Math.max(m[i].loud, floor)) ** 0.67,
      0.62 / Math.max(m[i].peak, 1e-9),
    );
  });
}
