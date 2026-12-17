/**
 * Dev harness: run the listening engine over the owner's own local WAV recordings.
 *
 *   npx vite-node scripts/listen/evaluate-wav.ts [-- scripts/listen/recordings]
 *
 * File naming: <expected-voicing-id>__<what was actually played>__<anything>.wav
 *   em-open__clean__take1.wav          → should match
 *   em-open__muted-s3__take2.wav       → should NOT match (string 3 muted)
 *   none__noise__kitchen.wav           → no chord; must never match
 * 'clean' in the second field marks a correct take; anything else is a deliberate mistake.
 *
 * Recordings stay on the owner's machine: scripts/listen/.gitignore excludes recordings/ and *.wav.
 * PCM 16/24/32-bit integer or 32-bit float, mono or stereo (channels averaged), any sample rate.
 * Results feed the table in docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { getVoicing } from '../../src/catalog';
import { ListenerCore } from '../../src/audio/listen/core';
import type { ChordEvent, ListenEvent } from '../../src/audio/listen/types';

declare const process: { argv: string[]; exit(code: number): never };

export function decodeWav(bytes: Uint8Array): { sampleRate: number; samples: Float32Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a RIFF/WAVE file');
  let off = 12;
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  while (off + 8 <= bytes.length) {
    const id = tag(off);
    const size = dv.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') {
      let format = dv.getUint16(body, true);
      if (format === 0xfffe) format = dv.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
      fmt = { format, channels: dv.getUint16(body + 2, true), sampleRate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === 'data' && fmt) {
      const bps = fmt.bits / 8;
      const frames = Math.floor(Math.min(size, bytes.length - body) / (bps * fmt.channels));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < fmt.channels; c++) {
          const p = body + (i * fmt.channels + c) * bps;
          if (fmt.format === 3 && fmt.bits === 32) sum += dv.getFloat32(p, true);
          else if (fmt.bits === 16) sum += dv.getInt16(p, true) / 32768;
          else if (fmt.bits === 24) sum += (((bytes[p + 2]! << 24) | (bytes[p + 1]! << 16) | (bytes[p]! << 8)) >> 8) / 8388608;
          else if (fmt.bits === 32) sum += dv.getInt32(p, true) / 2147483648;
          else throw new Error(`unsupported WAV format ${fmt.format}/${fmt.bits}`);
        }
        out[i] = sum / fmt.channels;
      }
      return { sampleRate: fmt.sampleRate, samples: out };
    }
    off = body + size + (size & 1);
  }
  throw new Error('no fmt/data chunk');
}

function main(): void {
  const dir = process.argv.slice(2).filter((a) => a !== '--')[0] ?? 'scripts/listen/recordings';
  if (!existsSync(dir)) {
    console.log(`No recordings folder at ${dir}. See docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md.`);
    return;
  }
  const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.wav')).sort();
  const tally = { correct: 0, correctMatch: 0, mistakes: 0, mistakeMatch: 0, none: 0, noneMatch: 0 };
  for (const f of files) {
    const [expectedId = 'none', played = ''] = f.replace(/\.wav$/i, '').split('__');
    const voicing = getVoicing(expectedId) ?? null;
    const { sampleRate, samples } = decodeWav(readFileSync(`${dir}/${f}`));
    const events: ListenEvent[] = [];
    const core = new ListenerCore({ sampleRate, onEvent: (e) => events.push(e) });
    core.setExpectation(voicing);
    for (let i = 0; i < samples.length; i += 1024) core.push(samples.subarray(i, i + 1024), i / sampleRate);
    const chords = events.filter((e): e is ChordEvent => e.type === 'chord' && e.kind === 'strum');
    const verdicts = chords.map((c) => c.verdict ?? c.identified?.best ?? '?');
    const anyMatch = chords.some((c) => c.verdict === 'match');
    if (!voicing) {
      tally.none++;
      if (anyMatch) tally.noneMatch++;
    } else if (played === 'clean') {
      tally.correct++;
      if (anyMatch) tally.correctMatch++;
    } else {
      tally.mistakes++;
      if (anyMatch) tally.mistakeMatch++;
    }
    const detail = chords
      .map((c) => `${c.time.toFixed(2)}s ${c.verdict ?? '-'} [${c.perString.map((p) => p.status[0] + (p.heardMidi ? `>${p.heardMidi}` : '')).join(' ')}] id=${c.identified?.best ?? '-'}`)
      .join(' | ');
    console.log(`${f}: ${verdicts.join(', ') || 'no strum heard'}${detail ? `\n    ${detail}` : ''}`);
  }
  console.log(
    `\ncorrect takes matched: ${tally.correctMatch}/${tally.correct} · mistakes falsely matched: ${tally.mistakeMatch}/${tally.mistakes} · no-chord files matched: ${tally.noneMatch}/${tally.none}`,
  );
}

main();
