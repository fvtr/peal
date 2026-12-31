// From a name to pictures of its letters. Whatever this computer can draw can be cast.

const SCALE = 320; // mask samples per em
export const faces = {
  block: { name: 'in separate letters', font: 'PealBlock' },
  script: { name: 'in one piece', font: 'PealScript' },
};
// Scripts whose letters join up or hang from a common line: the word is the unit, not the letter.
const joinedScripts = [
  'Arabic',
  'Syriac',
  'Mongolian',
  'Nko',
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
  'Khmer',
  'Myanmar',
  'Tibetan',
  'Thai',
  'Lao',
];
const joined = new RegExp('[' + joinedScripts.map(s => `\\p{Script=${s}}`).join('') + ']', 'u');
const rightToLeft = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const flowing = /[\p{Script=Latin}\p{Script=Cyrillic}]/u;

const pad = document.createElement('canvas'),
  pen = pad.getContext('2d', { willReadFrequently: true });
const css = face =>
  `400 ${SCALE}px ${faces[face].font}, "Arial Black", "Heiti SC", "PingFang SC", "Hiragino Sans", "Noto Sans CJK SC", system-ui, sans-serif`;
const split = globalThis.Intl?.Segmenter
  ? s => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment)
  : s => [...s];

export async function loadFonts(text, face) {
  // fetches only the files whose letters are really used
  try {
    await document.fonts.load(`40px ${faces[face].font}`, text || 'a');
  } catch {
    /* the computer's own fonts will do */
  }
}

// Joiners only mean something between two letters; at the ends they are leftovers of a paste.
export const MOST = 40;
export const tidy = text =>
  split(
    text
      .replace(/[\s\u200b\u2028\u2029]+/g, ' ')
      .replace(/[\p{Cc}]/gu, '')
      .replace(
        /^[ \u200c\u200d\u2060\ufeff]*[\u200c\u200d\u2060\ufeff]|[\u200c\u200d\u2060\ufeff][ \u200c\u200d\u2060\ufeff]*$/g,
        '',
      ),
  )
    .slice(0, MOST)
    .join('');

// Words of clusters. A cluster is what gets cast together: a letter, or a whole word where letters connect.
export function clusters(text, face) {
  const words = [];
  pen.font = css(face);
  for (const word of text.split(' ')) {
    if (!word) continue;
    const whole = joined.test(word) || (face === 'script' && flowing.test(word)),
      rtl = rightToLeft.test(word);
    let parts = whole ? [word] : split(word);
    if (rtl && !whole) parts = parts.reverse();
    let x = 0;
    const out = [];
    parts.forEach((s, i) => {
      const m = measure(s, face);
      if (i) {
        pen.font = css(face);
        x +=
          ((pen.measureText(parts[i - 1] + s).width -
            pen.measureText(s).width -
            pen.measureText(parts[i - 1]).width) /
            SCALE) *
          (rtl ? 0 : 1);
      }
      // keep a gap of metal-free air between neighbours, however tightly the type is kerned
      const last = out.at(-1);
      if (last && m.ink) x = Math.max(x, last.x + last.right + 0.035 - m.left);
      out.push({ ...m, x });
      x += m.advance;
    });
    const ink = out.filter(c => c.ink);
    if (!ink.length) continue;
    const left = Math.min(...ink.map(c => c.x + c.left)),
      right = Math.max(...ink.map(c => c.x + c.right));
    ink.forEach(c => {
      c.x -= left;
    });
    words.push({ clusters: ink, width: right - left, rtl });
  }
  return words;
}

const known = new Map();
function measure(s, face) {
  const key = face + '|' + s;
  if (known.has(key)) return known.get(key);
  pen.font = css(face);
  const m = pen.measureText(s);
  const c = {
    key,
    text: s,
    face,
    advance: m.width / SCALE,
    left: -m.actualBoundingBoxLeft / SCALE,
    right: m.actualBoundingBoxRight / SCALE,
    top: -m.actualBoundingBoxAscent / SCALE,
    bottom: m.actualBoundingBoxDescent / SCALE,
  };
  c.ink = c.right - c.left > 0.01 && c.bottom - c.top > 0.01;
  known.set(key, c);
  if (known.size > 400) known.delete(known.keys().next().value);
  return c;
}
export function forget() {
  known.clear();
}

// Draw one cluster and read back how much metal is in every sample.
export function mask(c) {
  const m = Math.ceil(0.24 * SCALE),
    w = Math.min(4096, Math.ceil((c.right - c.left) * SCALE) + 2 * m),
    h = Math.min(1200, Math.ceil((c.bottom - c.top) * SCALE) + 2 * m),
    ox = m - Math.floor(c.left * SCALE),
    oy = m - Math.floor(c.top * SCALE);
  pad.width = w;
  pad.height = h;
  pen.font = css(c.face);
  pen.fillStyle = '#000';
  pen.fillText(c.text, ox, oy);
  const rgba = pen.getImageData(0, 0, w, h).data,
    alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[4 * i + 3];
  return { alpha, w, h, scale: SCALE, ox: ox / SCALE, oy: oy / SCALE };
}
