// Taking a name with you: a link, a WAV, a video.
import { Ring } from './ring.js';

// Play the same messages through the same engine, faster than real time.
export async function bounce(
  { rate = 48000, seconds, messages },
  breathe = () => new Promise(r => setTimeout(r)),
) {
  const ring = new Ring(rate),
    n = Math.round(seconds * rate),
    L = new Float32Array(n),
    R = new Float32Array(n);
  for (const m of messages) ring.handle(m);
  for (let at = 0; at < n; at += rate / 4) {
    const end = Math.min(n, at + rate / 4);
    ring.process(L.subarray(at, end), R.subarray(at, end));
    await breathe();
  }
  const fade = Math.min(n, rate * 1.2);
  for (let i = 0; i < fade; i++) {
    const g = (i / fade) ** 1.5;
    L[n - 1 - i] *= g;
    R[n - 1 - i] *= g;
  }
  return { rate, L, R };
}
export function wav({ rate, L, R }) {
  const n = L.length,
    v = new DataView(new ArrayBuffer(44 + n * 4)),
    text = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + n * 4, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const d = (Math.random() - Math.random()) * 0.5;
    v.setInt16(44 + 4 * i, Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767 + d))), true);
    v.setInt16(46 + 4 * i, Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767 + d))), true);
  }
  return new Blob([v.buffer], { type: 'audio/wav' });
}
export function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export const film = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm',
];
export async function record(canvas, sound, seconds) {
  const type = film.find(t => globalThis.MediaRecorder?.isTypeSupported(t));
  if (!type || !canvas.captureStream) throw new Error('no recorder');
  const picture = canvas.captureStream(60),
    tap = sound.context?.createMediaStreamDestination();
  if (tap) {
    sound.out.connect(tap);
    picture.addTrack(tap.stream.getAudioTracks()[0]);
  }
  const recorder = new MediaRecorder(picture, {
      mimeType: type,
      videoBitsPerSecond: 14e6,
      audioBitsPerSecond: 256e3,
    }),
    parts = [];
  recorder.ondataavailable = e => e.data.size && parts.push(e.data);
  const done = new Promise((ok, no) => {
    recorder.onstop = ok;
    recorder.onerror = e => no(e.error);
  });
  // on a busy computer the first piece can take longer than a short name rings, and stopping before it leaves an empty file
  const end = performance.now() + seconds * 1000,
    stop = () => {
      if (recorder.state === 'inactive') return;
      if (parts.length || performance.now() > end + 5000) recorder.stop();
      else setTimeout(stop, 100);
    };
  recorder.start(500);
  setTimeout(stop, seconds * 1000);
  await done;
  if (tap) sound.out.disconnect(tap);
  picture.getTracks().forEach(t => t.stop());
  if (!parts.length) throw new Error('empty');
  return { blob: new Blob(parts, { type }), ending: type.startsWith('video/mp4') ? 'mp4' : 'webm' };
}
