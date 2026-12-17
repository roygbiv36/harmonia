/**
 * Renders a synthetic strum loop (WAV) for the browser main-thread measurement (scripts/listen/measure-l2.mjs):
 * Em, Em7, Em, G strums every 1.5 s with room noise, 48 kHz mono 16-bit. Synthetic audio only.
 *
 *   npx vite-node scripts/listen/render-perf-wav.ts -- <out.wav> [seconds]
 */
import { writeFileSync } from 'node:fs';
import { renderGuitar, strumNotes } from '../../src/audio/listen/synthetic';

declare const process: { argv: string[] };

const args = process.argv.slice(2).filter((a) => a !== '--');
const out = args[0] ?? 'perf-strums.wav';
const seconds = Number(args[1] ?? 24);
const sr = 48000;
const shapes: (number | null)[][] = [
  [0, 2, 2, 0, 0, 0], // Em
  [0, 2, 0, 0, 0, 0], // Em7
  [0, 2, 2, 0, 0, 0], // Em
  [3, 2, 0, 0, 0, 3], // G
];
const notes = [];
for (let t = 0.5, i = 0; t < seconds - 1; t += 1.5, i++) {
  notes.push(...strumNotes({ frets: shapes[i % shapes.length]!, start: t, direction: 'down', spread: 0.03, velocity: 0.9 }));
}
const x = renderGuitar(notes, { sampleRate: sr, durationSec: seconds, seed: 7, model: 'ks', body: true, noise: { kind: 'room', snrDb: 30 } });
const buf = new ArrayBuffer(44 + x.length * 2);
const dv = new DataView(buf);
const w = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
w(0, 'RIFF');
dv.setUint32(4, 36 + x.length * 2, true);
w(8, 'WAVE');
w(12, 'fmt ');
dv.setUint32(16, 16, true);
dv.setUint16(20, 1, true);
dv.setUint16(22, 1, true);
dv.setUint32(24, sr, true);
dv.setUint32(28, sr * 2, true);
dv.setUint16(32, 2, true);
dv.setUint16(34, 16, true);
w(36, 'data');
dv.setUint32(40, x.length * 2, true);
for (let i = 0; i < x.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i]!)) * 0x7fff, true);
writeFileSync(out, new Uint8Array(buf));
console.log(`${out}: ${seconds}s, ${notes.length} notes`);
