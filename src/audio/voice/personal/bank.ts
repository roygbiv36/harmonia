/**
 * The learner's own-guitar voice at playback (docs/adr/0019-personal-model-and-voice.md). Holds the built roots
 * (16-bit PCM from IndexedDB, never fetched from anywhere) and hands the engine a SampleVoice for a note when a
 * personal root lies within ±3 semitones; otherwise null, and the engine plays the Martin sample (ADR 0018) or the
 * synth while that loads. AudioBuffers are made lazily per AudioContext.
 */
import type { SampleRoot } from '../sampleMap';
import type { SampleVoice } from '../sampleBank';
import { personalRate } from './build';
import { pickPersonalRoot } from './map';

/** One stored root of the personal voice (the IndexedDB record shape). */
export interface PersonalVoiceRoot {
  /** Asked (nominal) MIDI pitch. */
  midi: number;
  sampleRate: number;
  /** Mono PCM, 16-bit (full scale = 32767). */
  pcm: Int16Array;
  /** Measured tuning of the baked root, cents. */
  tuneCents: number;
  /** Linear playback gain. */
  gain: number;
  durationSec: number;
  /** Worst pitch-check error at build time, cents. */
  worstCents: number;
  /** ISO time it was recorded. */
  recordedAt: string;
  version: number;
}

export const PERSONAL_VOICE_VERSION = 1;

export function floatToPcm16(x: Float32Array): Int16Array {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = Math.max(-32767, Math.min(32767, Math.round(x[i]! * 32767)));
  return out;
}

export function pcm16ToFloat(x: Int16Array): Float32Array {
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i]! / 32767;
  return out;
}

/** What the engine asks of a personal voice. */
export interface PersonalVoiceSource {
  voiceFor(midi: number, ctx: BaseAudioContext): SampleVoice | null;
}

type BufferContext = Pick<BaseAudioContext, 'createBuffer'>;

export class PersonalVoiceBank implements PersonalVoiceSource {
  readonly roots: readonly PersonalVoiceRoot[];
  private readonly buffers = new WeakMap<object, Map<number, AudioBuffer>>();

  constructor(roots: readonly PersonalVoiceRoot[]) {
    this.roots = [...roots].filter((r) => r.version === PERSONAL_VOICE_VERSION && r.pcm.length > 0).sort((a, b) => a.midi - b.midi);
  }

  get size(): number {
    return this.roots.length;
  }

  /** Bytes of PCM held. */
  get bytes(): number {
    return this.roots.reduce((s, r) => s + r.pcm.byteLength, 0);
  }

  rootFor(midi: number): PersonalVoiceRoot | null {
    return pickPersonalRoot(this.roots, midi);
  }

  voiceFor(midi: number, ctx: BufferContext): SampleVoice | null {
    const root = this.rootFor(midi);
    if (!root) return null;
    let map = this.buffers.get(ctx);
    if (!map) {
      map = new Map();
      this.buffers.set(ctx, map);
    }
    let buffer = map.get(root.midi);
    if (!buffer) {
      try {
        buffer = ctx.createBuffer(1, root.pcm.length, root.sampleRate);
        buffer.getChannelData(0).set(pcm16ToFloat(root.pcm));
      } catch {
        return null; // unsupported rate or out of memory: fall back to the Martin voice
      }
      map.set(root.midi, buffer);
    }
    const ref: SampleRoot = { midi: root.midi, file: `personal:${root.midi}`, tuneCents: root.tuneCents, durationSec: root.durationSec, bytes: root.pcm.byteLength };
    return { buffer, rate: personalRate(root, midi), gain: root.gain, root: ref };
  }
}
