/**
 * Minimal WAV reader/writer for the audio build scripts (PCM 16/24/32-bit integer or 32-bit float,
 * mono or stereo averaged to mono; reads the `smpl` loop chunk when present).
 */
export interface WavData {
  sampleRate: number;
  samples: Float32Array;
  /** First sustain loop from the smpl chunk (inclusive sample indices), if any. */
  loop: { start: number; end: number } | null;
}

export function readWav(bytes: Uint8Array): WavData {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a RIFF/WAVE file');
  let off = 12;
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let data: { off: number; size: number } | null = null;
  let loop: WavData['loop'] = null;
  while (off + 8 <= bytes.length) {
    const id = tag(off);
    const size = dv.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') {
      fmt = {
        format: dv.getUint16(body, true),
        channels: dv.getUint16(body + 2, true),
        sampleRate: dv.getUint32(body + 4, true),
        bits: dv.getUint16(body + 14, true),
      };
      if (fmt.format === 0xfffe && size >= 26) fmt.format = dv.getUint16(body + 24, true);
    } else if (id === 'data') {
      data = { off: body, size: Math.min(size, bytes.length - body) };
    } else if (id === 'smpl' && size >= 36) {
      const n = dv.getUint32(body + 28, true);
      if (n > 0 && size >= 36 + 24) loop = { start: dv.getUint32(body + 36 + 8, true), end: dv.getUint32(body + 36 + 12, true) };
    }
    off = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('missing fmt or data chunk');
  const bps = fmt.bits / 8;
  const frames = Math.floor(data.size / (bps * fmt.channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < fmt.channels; c++) {
      const p = data.off + (i * fmt.channels + c) * bps;
      let v: number;
      if (fmt.format === 3 && fmt.bits === 32) v = dv.getFloat32(p, true);
      else if (fmt.bits === 16) v = dv.getInt16(p, true) / 32768;
      else if (fmt.bits === 24) v = (((dv.getUint8(p + 2) << 24) | (dv.getUint8(p + 1) << 16) | (dv.getUint8(p) << 8)) >> 8) / 8388608;
      else if (fmt.bits === 32) v = dv.getInt32(p, true) / 2147483648;
      else throw new Error(`unsupported WAV format ${fmt.format}/${fmt.bits}`);
      acc += v;
    }
    out[i] = acc / fmt.channels;
  }
  return { sampleRate: fmt.sampleRate, samples: out, loop };
}

/** 16-bit PCM mono WAV (TPDF-free plain rounding; inputs are clamped to ±1). */
export function writeWav16(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const dv = new DataView(bytes.buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i);
  };
  str(0, 'RIFF');
  dv.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  str(36, 'data');
  dv.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]!));
    dv.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  return bytes;
}
