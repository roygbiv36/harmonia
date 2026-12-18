/**
 * Lazy loader for the recorded guitar samples (docs/adr/0018-realistic-guitar-voice.md).
 *
 * - Nothing is fetched until load() is called; the engine calls it after the first user gesture
 *   (unlock), so first paint and the audio unlock are never delayed.
 * - Files are fetched with plain fetch(); offline, the PWA service worker serves them from the
 *   precache. Fetched bytes are kept so a later AudioContext (after dispose or a browser close)
 *   only has to decode again, not refetch.
 * - The set becomes usable only when EVERY root has decoded, so a chord never mixes the synth and
 *   the samples. Until then, and forever if anything fails, the engine plays the synth.
 * - Decoded buffers are trimmed to the pick attack (see trim.ts): decoders disagree about AAC
 *   priming, so the onset is found in the audio itself.
 */
import { pickRoot, playbackRateFor, type SampleRoot, type SampleSet } from './sampleMap';
import { trimToOnset } from './trim';
import { GUITAR_SAMPLES } from './guitarSamples.generated';

export type SampleBankState = 'idle' | 'loading' | 'ready' | 'failed';

/** What the output needs to play one note from the bank. */
export interface SampleVoice {
  buffer: AudioBuffer;
  /** playbackRate for an exact pitch. */
  rate: number;
  /** Linear gain multiplier (loudness match with the synth). */
  gain: number;
  root: SampleRoot;
}

export interface SampleBankOptions {
  set?: SampleSet;
  /** Base URL the set's directory is resolved against. Default: import.meta.env.BASE_URL. */
  baseUrl?: string;
  /** Fetch the raw bytes of one file. Default: global fetch. */
  fetchBytes?: (url: string) => Promise<ArrayBuffer>;
}

type DecodingContext = Pick<BaseAudioContext, 'decodeAudioData' | 'createBuffer' | 'sampleRate'>;

function defaultBaseUrl(): string {
  try {
    return import.meta.env?.BASE_URL ?? './';
  } catch {
    return './';
  }
}

async function defaultFetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.arrayBuffer();
}

/** decodeAudioData in both its promise form and the callback-only form of old Safari. */
function decode(ctx: DecodingContext, bytes: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(bytes, resolve, (e) => reject(e ?? new Error('decode failed')));
      if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject);
    } catch (e) {
      reject(e);
    }
  });
}

export class SampleBank {
  readonly set: SampleSet;
  private readonly baseUrl: string;
  private readonly fetchBytes: (url: string) => Promise<ArrayBuffer>;
  private readonly bytes = new Map<string, Promise<ArrayBuffer>>();
  private buffers = new Map<number, AudioBuffer>();
  private ctx: DecodingContext | null = null;
  private loading: Promise<boolean> | null = null;
  private _state: SampleBankState = 'idle';
  private readonly listeners = new Set<(s: SampleBankState) => void>();

  constructor(opts: SampleBankOptions = {}) {
    this.set = opts.set ?? GUITAR_SAMPLES;
    this.baseUrl = opts.baseUrl ?? defaultBaseUrl();
    this.fetchBytes = opts.fetchBytes ?? defaultFetchBytes;
  }

  get state(): SampleBankState {
    return this._state;
  }

  /** True when every root is decoded for this context. */
  isReadyFor(ctx: unknown): boolean {
    return this._state === 'ready' && this.ctx === ctx;
  }

  /** Called on every state change. */
  onChange(fn: (s: SampleBankState) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  urlFor(root: SampleRoot): string {
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`;
    return `${base}${this.set.dir}${root.file}`;
  }

  /**
   * Fetch (once) and decode every root for `ctx`. Resolves true when all are ready, false on any
   * failure (the bank is then 'failed' for this context and the engine keeps the synth). Calling it
   * again for the same context returns the same promise; a new context decodes again from the
   * cached bytes, and a failed bank retries.
   */
  load(ctx: DecodingContext): Promise<boolean> {
    if (this.ctx === ctx && this.loading && this._state !== 'failed') return this.loading;
    this.ctx = ctx;
    this.buffers = new Map();
    if (typeof ctx.decodeAudioData !== 'function' || this.set.roots.length === 0) {
      this.setState('failed');
      this.loading = Promise.resolve(false);
      return this.loading;
    }
    this.setState('loading');
    const run = async (): Promise<boolean> => {
      const decoded = new Map<number, AudioBuffer>();
      try {
        await Promise.all(
          this.set.roots.map(async (root) => {
            const raw = await this.rawBytes(root);
            // decodeAudioData detaches its input: always hand it a copy of the cached bytes.
            const buf = await decode(ctx, raw.slice(0));
            decoded.set(root.midi, this.trimmed(ctx, buf));
          }),
        );
      } catch {
        if (this.ctx === ctx) this.setState('failed');
        return false;
      }
      if (this.ctx !== ctx) return false; // superseded by a newer context
      this.buffers = decoded;
      this.setState('ready');
      return true;
    };
    this.loading = run();
    return this.loading;
  }

  /** Forget the decoded buffers (the fetched bytes stay cached). */
  release(): void {
    this.ctx = null;
    this.loading = null;
    this.buffers = new Map();
    if (this._state !== 'idle') this.setState('idle');
  }

  /** The buffer, rate and gain that play `midi`, or null when not ready or out of range. */
  voiceFor(midi: number): SampleVoice | null {
    if (this._state !== 'ready') return null;
    const root = pickRoot(this.set, midi);
    if (!root) return null;
    const buffer = this.buffers.get(root.midi);
    if (!buffer) return null;
    return { buffer, rate: playbackRateFor(root, midi), gain: this.set.makeupGain, root };
  }

  private rawBytes(root: SampleRoot): Promise<ArrayBuffer> {
    const url = this.urlFor(root);
    let p = this.bytes.get(url);
    if (!p) {
      p = this.fetchBytes(url);
      this.bytes.set(url, p);
      p.catch(() => this.bytes.delete(url)); // a failed fetch is retried next time
    }
    return p;
  }

  private trimmed(ctx: DecodingContext, buf: AudioBuffer): AudioBuffer {
    const data = trimToOnset(buf.getChannelData(0), buf.sampleRate);
    const out = ctx.createBuffer(1, data.length, buf.sampleRate);
    out.getChannelData(0).set(data);
    return out;
  }

  private setState(s: SampleBankState): void {
    if (this._state === s) return;
    this._state = s;
    for (const fn of [...this.listeners]) fn(s);
  }
}
