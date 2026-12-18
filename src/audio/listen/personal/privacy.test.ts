import { describe, expect, it } from 'vitest';

/**
 * Personal model and own-guitar voice — privacy source audit (ADR 0019). Everything is trained, run and stored on the
 * device: no network API anywhere in these folders, no MediaRecorder, and storage only through
 * src/persistence/personal.ts (IndexedDB). The chord model's sources never touch storage at all.
 */
describe('personal model and voice privacy — source audit', () => {
  const listen = import.meta.glob<string>(['./*.ts', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true });
  const voice = import.meta.glob<string>(['../../voice/personal/*.ts', '!../../voice/personal/*.test.ts'], { query: '?raw', import: 'default', eager: true });
  const ui = import.meta.glob<string>(['../../../ui/calibrate/*.{ts,tsx}', '!../../../ui/calibrate/*.test.tsx'], { query: '?raw', import: 'default', eager: true });
  const store = import.meta.glob<string>('../../../persistence/personal.ts', { query: '?raw', import: 'default', eager: true });
  const all = { ...listen, ...voice, ...ui, ...store };

  it('finds the sources', () => {
    expect(Object.keys(listen).length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(voice).length).toBeGreaterThanOrEqual(5);
    expect(Object.keys(ui).length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(store)).toHaveLength(1);
  });

  it.each(['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource', 'MediaRecorder', 'navigator.share', 'localStorage', 'sessionStorage'])(
    'no source references %s',
    (needle) => {
      for (const [f, text] of Object.entries(all)) expect(`${f}: ${text.includes(needle)}`).toBe(`${f}: false`);
    },
  );

  it('only the personal store touches IndexedDB, and the model sources never touch storage', () => {
    for (const [f, text] of Object.entries(all)) {
      if (f.endsWith('persistence/personal.ts') || f.endsWith('personalService.ts')) continue;
      expect(`${f}: ${/\bindexedDB\b|IDBObjectStore|IDBDatabase/.test(text)}`).toBe(`${f}: false`);
    }
  });
});
