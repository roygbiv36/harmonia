/**
 * Builds the shipped steel-string guitar samples from the CC0 Martin HD-28 multisamples
 * (docs/adr/0018-realistic-guitar-voice.md).
 *
 *   npx vite-node scripts/audio/build-guitar-samples.ts -- <source-wav-dir> <work-dir>
 *
 * <source-wav-dir> holds MartinGM2_<midi>_<name>_1.wav from the Discord SFZ GM bank,
 * "026-Acoustic Guitar (steel)". macOS only: it uses `afconvert` to encode and decode AAC.
 *
 * For each recorded root it:
 *  1. reads the WAV and its smpl loop (the recordings stop after 0.7–4.7 s and loop their tail);
 *  2. measures the natural decay rate (dB/s) at the end of the recording and extends the note by
 *     repeating the author's loop with that decay, flattened inside the loop so there is no flutter;
 *  3. normalises every root to the same RMS over its first 0.4 s (peaks stay below −1 dBFS);
 *  4. encodes AAC-LC in .m4a with afconvert, decodes it again with afconvert, trims to the onset as
 *     the browser loader does, and measures the decoded steady-state pitch with YIN → tuneCents;
 *  5. verifies every MIDI note in the playable range by resampling the decoded root at the runtime
 *     playbackRate and measuring it again with YIN.
 * Writes public/audio/guitar/*.m4a, src/audio/voice/guitarSamples.generated.ts and
 * src/audio/voice/pitchReport.generated.ts.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { detectPitch } from '../../src/audio/mic/yin';
import { renderPluck } from '../../src/audio/synth';
import { midiToFrequency } from '../../src/domain/pitch';
import { pickRoot, playbackRateFor, type SampleRoot, type SampleSet } from '../../src/audio/voice/sampleMap';
import { trimToOnset } from '../../src/audio/voice/trim';
import { readWav, writeWav16 } from './wav';

declare const process: { argv: string[]; exit(code: number): never };

const args = process.argv.slice(2).filter((a) => a !== '--');
const [srcDir, workDir] = args;
if (!srcDir || !workDir) {
  console.error('usage: vite-node scripts/audio/build-guitar-samples.ts -- <source-wav-dir> <work-dir>');
  process.exit(2);
}
mkdirSync(workDir, { recursive: true });
const OUT_DIR = 'public/audio/guitar';
mkdirSync(OUT_DIR, { recursive: true });

/** Playable range: open low E (40) to the high E string at fret 12 (76). */
const RANGE: [number, number] = [40, 76];
/** Roots above this are not needed for RANGE (76 maps to the F5 root at 77). */
const MAX_ROOT = 77;
/** AAC bit rate for mono 44.1 kHz. */
const AAC_BITRATE = 128000;
/** Loudness window and peak ceiling. */
const RMS_WINDOW_SEC = 0.4;
const PEAK_CEILING = 0.89; // −1 dBFS
/** Baked length per register: low strings ring longest. */
const lengthFor = (midi: number) => (midi < 48 ? 5 : midi < 62 ? 4.2 : 3.6);
const FADE_OUT_SEC = 0.06;

const dbToGain = (db: number) => Math.pow(10, db / 20);

function rms(x: Float32Array, from: number, to: number): number {
  let s = 0;
  const a = Math.max(0, from);
  const b = Math.min(x.length, to);
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return b > a ? Math.sqrt(s / (b - a)) : 0;
}

function peakOf(x: Float32Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i]!));
  return p;
}

/** Least-squares decay slope (dB per second) of the RMS envelope between t0 and t1. */
function decaySlope(x: Float32Array, sr: number, t0: number, t1: number, win: number): number {
  const pts: [number, number][] = [];
  for (let i = Math.round(t0 * sr); i + win <= Math.round(t1 * sr); i += Math.round(win / 2)) {
    const r = rms(x, i, i + win);
    if (r > 0) pts.push([(i + win / 2) / sr, 20 * Math.log10(r)]);
  }
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [t, d] of pts) {
    num += (t - mx) * (d - my);
    den += (t - mx) * (t - mx);
  }
  return num / den;
}

/** Median YIN pitch over [t0, t1] seconds, searching ±25% around `nominal`. */
function medianPitch(x: Float32Array, sr: number, nominal: number, t0: number, t1: number): number {
  const frame = 4096;
  const hop = 512;
  const found: number[] = [];
  for (let i = Math.round(t0 * sr); i + frame <= Math.min(x.length, Math.round(t1 * sr)); i += hop) {
    const est = detectPitch(x.subarray(i, i + frame), sr, {
      minFrequency: nominal * 0.8,
      maxFrequency: nominal * 1.25,
      silenceRms: 0.0005,
      threshold: 0.2,
    });
    if (est.kind === 'pitched' && est.frequency !== null && est.confidence > 0.8) found.push(est.frequency);
  }
  if (found.length < 5) throw new Error(`too few pitched frames (${found.length}) near ${nominal.toFixed(2)} Hz`);
  found.sort((a, b) => a - b);
  return found[Math.floor(found.length / 2)]!;
}

const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);
/** Pitch-measurement window: after the attack glide, while the note is still strong. */
const PITCH_T0 = 0.15;
const pitchT1 = (durSec: number) => Math.min(0.9, durSec - 0.1);

/** Linear-interpolation resampler, as a stand-in for AudioBufferSourceNode.playbackRate. */
function resample(x: Float32Array, rate: number, seconds: number, sr: number): Float32Array {
  const n = Math.min(Math.round(seconds * sr), Math.floor((x.length - 2) / rate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * rate;
    const k = Math.floor(p);
    const f = p - k;
    out[i] = x[k]! * (1 - f) + x[k + 1]! * f;
  }
  return out;
}

function decodeM4a(path: string, wavPath: string): { samples: Float32Array; sampleRate: number } {
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEF32', path, wavPath], { stdio: 'pipe' });
  const w = readWav(readFileSync(wavPath));
  return { samples: w.samples, sampleRate: w.sampleRate };
}

// ---------------------------------------------------------------------------------------------

const files = readdirSync(srcDir)
  .filter((f) => /^MartinGM2_(\d{3})_.*\.wav$/.test(f))
  .map((f) => ({ f, midi: Number(/^MartinGM2_(\d{3})/.exec(f)![1]) }))
  .filter((r) => r.midi <= MAX_ROOT)
  .sort((a, b) => a.midi - b.midi);
if (files.length === 0) throw new Error(`no MartinGM2_*.wav in ${srcDir}`);

interface Baked {
  midi: number;
  name: string;
  samples: Float32Array;
  sr: number;
  sourceCents: number;
  slope: number;
  recordedSec: number;
  seam: number;
}

const baked: Baked[] = [];
for (const { f, midi } of files) {
  const w = readWav(readFileSync(`${srcDir}/${f}`));
  const sr = w.sampleRate;
  const x = w.samples;
  if (!w.loop) throw new Error(`${f}: no smpl loop`);
  const { start: ls, end: le } = w.loop;
  const L = le - ls + 1;
  const nominal = midiToFrequency(midi);
  const sourceCents = cents(medianPitch(x, sr, nominal, PITCH_T0, Math.min(pitchT1(x.length / sr), ls / sr)), nominal);
  // Decay rate over the last second before the loop (at least from 0.3 s), clamped to a plausible range.
  const win = Math.max(Math.round(0.03 * sr), Math.round((3 * sr) / nominal));
  const raw = decaySlope(x, sr, Math.max(0.3, ls / sr - 1.0), ls / sr, win);
  const slope = Math.min(-3, Math.max(-36, raw));
  // Loop seam: jump from the loop end back to its start, relative to the typical step there.
  let typical = 0;
  for (let i = ls; i < le; i++) typical += Math.abs(x[i + 1]! - x[i]!);
  typical /= Math.max(1, le - ls);
  const seam = Math.abs(x[ls]! - x[le]!) / Math.max(1e-9, typical);

  const total = Math.round(lengthFor(midi) * sr);
  const y = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (i < ls) {
      y[i] = x[i]!;
      continue;
    }
    const j = ls + ((i - ls) % L);
    const flat = x[j]! / dbToGain((slope * (j - ls)) / sr);
    y[i] = flat * dbToGain((slope * (i - ls)) / sr);
  }
  const fade = Math.round(FADE_OUT_SEC * sr);
  for (let k = 0; k < fade; k++) {
    const i = total - fade + k;
    y[i] = y[i]! * 0.5 * (1 + Math.cos((Math.PI * (k + 1)) / fade));
  }
  y[total - 1] = 0;
  const name = f.replace(/^MartinGM2_(\d{3})_+([A-Za-z0-9]+)_1\.wav$/, (_m, n: string, nm: string) => `${n}-${nm.toLowerCase()}`);
  baked.push({ midi, name, samples: y, sr, sourceCents, slope, recordedSec: x.length / sr, seam });
}

// Equal RMS over the opening window, with a common target low enough that no root exceeds the ceiling.
const windowRms = baked.map((b) => rms(b.samples, 0, Math.round(RMS_WINDOW_SEC * b.sr)));
const target = Math.min(...baked.map((b, i) => (PEAK_CEILING / peakOf(b.samples)) * windowRms[i]!));
baked.forEach((b, i) => {
  const g = target / windowRms[i]!;
  for (let k = 0; k < b.samples.length; k++) b.samples[k] = b.samples[k]! * g;
});

// Synth reference loudness (the fallback voice) over the same window, MIDI 40–76 at 44.1 kHz.
let synthRms = 0;
for (let m = RANGE[0]; m <= RANGE[1]; m++) {
  const s = renderPluck(midiToFrequency(m), 44100, 0.5, { seed: 1 });
  synthRms += rms(s, 0, Math.round(RMS_WINDOW_SEC * 44100)) / (RANGE[1] - RANGE[0] + 1);
}
const makeupGain = synthRms / target;

const roots: SampleRoot[] = [];
const decoded = new Map<number, { samples: Float32Array; sr: number }>();
const rows: string[] = [];
for (const b of baked) {
  const wavPath = `${workDir}/${b.name}.wav`;
  const file = `${b.name}.m4a`;
  writeFileSync(wavPath, writeWav16(b.samples, b.sr));
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(AAC_BITRATE), '-q', '127', '-s', '0', wavPath, `${OUT_DIR}/${file}`], {
    stdio: 'pipe',
  });
  const dec = decodeM4a(`${OUT_DIR}/${file}`, `${workDir}/${b.name}.decoded.wav`);
  const trimmed = trimToOnset(dec.samples, dec.sampleRate);
  decoded.set(b.midi, { samples: trimmed, sr: dec.sampleRate });
  const nominal = midiToFrequency(b.midi);
  const tuneCents = cents(medianPitch(trimmed, dec.sampleRate, nominal, PITCH_T0, pitchT1(trimmed.length / dec.sampleRate)), nominal);
  const bytes = statSync(`${OUT_DIR}/${file}`).size;
  roots.push({ midi: b.midi, file, tuneCents: Math.round(tuneCents * 100) / 100, durationSec: Math.round((trimmed.length / dec.sampleRate) * 1000) / 1000, bytes });
  rows.push(
    `${String(b.midi).padStart(3)} ${b.name.padEnd(8)} recorded ${b.recordedSec.toFixed(2)} s, decay ${b.slope.toFixed(1)} dB/s, seam ${b.seam.toFixed(2)}×, source ${b.sourceCents.toFixed(2)} c, decoded ${tuneCents.toFixed(2)} c, ${bytes} B`,
  );
}

const set: SampleSet = {
  id: 'martin-hd28-cc0',
  dir: 'audio/guitar/',
  range: RANGE,
  makeupGain: Math.round(makeupGain * 1e4) / 1e4,
  roots,
};

// Verify every playable note: resample the decoded root at the runtime rate and measure it.
const report: { midi: number; root: number; rate: number; measuredHz: number; cents: number }[] = [];
for (let m = RANGE[0]; m <= RANGE[1]; m++) {
  const root = pickRoot(set, m)!;
  const rate = playbackRateFor(root, m);
  const d = decoded.get(root.midi)!;
  const y = resample(d.samples, rate, 1.2, d.sr);
  const f = medianPitch(y, d.sr, midiToFrequency(m), PITCH_T0, pitchT1(y.length / d.sr));
  report.push({ midi: m, root: root.midi, rate, measuredHz: Math.round(f * 1000) / 1000, cents: Math.round(cents(f, midiToFrequency(m)) * 100) / 100 });
}

const total = roots.reduce((s, r) => s + r.bytes, 0);
const header = `// GENERATED by scripts/audio/build-guitar-samples.ts — do not edit by hand.\n`;
writeFileSync(
  'src/audio/voice/guitarSamples.generated.ts',
  `${header}// Source: Martin HD-28 steel-string multisamples by Jeff Learman, CC0 1.0 (docs/adr/0018-realistic-guitar-voice.md).\n` +
    `import type { SampleSet } from './sampleMap';\n\n` +
    `export const GUITAR_SAMPLES: SampleSet = ${JSON.stringify(set, null, 2)};\n`,
);
writeFileSync(
  'src/audio/voice/pitchReport.generated.ts',
  `${header}// Offline pitch verification of the shipped (AAC-decoded) samples at the runtime playbackRate, YIN-measured.\n` +
    `export const PITCH_REPORT = ${JSON.stringify(report, null, 2)};\n`,
);

console.log(rows.join('\n'));
console.log(`\ntarget RMS ${target.toFixed(4)}, synth RMS ${synthRms.toFixed(4)}, makeup ${makeupGain.toFixed(3)}`);
console.log(`total ${total} bytes (${(total / 1024).toFixed(0)} KiB) in ${roots.length} files`);
const worst = report.reduce((w, r) => (Math.abs(r.cents) > Math.abs(w.cents) ? r : w));
console.log(`pitch check: worst ${worst.cents} c at MIDI ${worst.midi} (root ${worst.root})`);
if (report.some((r) => Math.abs(r.cents) > 3)) {
  console.error('FAIL: a note is more than 3 cents out of tune');
  process.exit(1);
}
