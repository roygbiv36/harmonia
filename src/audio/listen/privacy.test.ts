import { describe, expect, it } from 'vitest';

/**
 * Listening privacy — source audit. Audio is analysed in memory on the device and dropped:
 * no recording, no storage, no network. The ONLY object URL is the inline AudioWorklet module
 * (code) in capture.ts, and AudioWorklet is only used there.
 */
describe('listening privacy — source audit', () => {
  const raw = import.meta.glob<string>(['./*.ts', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true });
  const sources = Object.entries(raw).map(([path, text]) => ({ f: path.replace('./', ''), text }));

  it('finds the listen sources', () => {
    expect(sources.map((s) => s.f)).toEqual(
      expect.arrayContaining(['capture.ts', 'listener.ts', 'core.ts', 'chord.ts', 'analysis.ts', 'onset.ts', 'index.ts']),
    );
  });

  it.each([
    'MediaRecorder',
    'fetch(',
    'XMLHttpRequest',
    'WebSocket',
    'sendBeacon',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'ScriptProcessor',
    'import(',
  ])('no listen source references %s', (needle) => {
    for (const { f, text } of sources) expect(`${f}: ${text.includes(needle)}`).toBe(`${f}: false`);
  });

  it('only capture.ts creates object URLs or uses AudioWorklet', () => {
    for (const { f, text } of sources) {
      if (f === 'capture.ts') continue;
      expect(`${f}: ${text.includes('createObjectURL')}`).toBe(`${f}: false`);
      expect(`${f}: ${/AudioWorklet(Node)?\b/.test(text)}`).toBe(`${f}: false`);
    }
  });

  it('the only Blob in capture.ts is the worklet module source', () => {
    const capture = sources.find((s) => s.f === 'capture.ts')!.text;
    const blobs = capture.match(/new Blob\(\[([^\]]*)\]/g) ?? [];
    expect(blobs).toEqual(['new Blob([WORKLET_SOURCE]']);
  });

  it('getUserMedia is only called from capture.ts start()', () => {
    for (const { f, text } of sources) {
      if (f === 'capture.ts') continue;
      expect(`${f}: ${text.includes('getUserMedia(')}`).toBe(`${f}: false`);
    }
  });
});
