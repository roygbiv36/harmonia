import { VOICINGS } from '../catalog/voicings';
import type { Voicing } from './types';

/** Test-only helpers (not exported from the domain barrel). */
export function catalogVoicing(id: string): Voicing {
  const v = VOICINGS.find((x) => x.id === id);
  if (!v) throw new Error(`fixture: unknown voicing ${id}`);
  return v;
}

/** A valid C major (x32010) to derive broken fixtures from. */
export function makeVoicing(overrides: Partial<Voicing> = {}): Voicing {
  return {
    id: 'fixture',
    tuningId: 'standard',
    frets: [null, 3, 2, 0, 1, 0],
    fingers: [null, 3, 2, null, 1, null],
    rootPc: 0,
    rootName: 'C',
    quality: 'major',
    spelling: ['C', 'E', 'G'],
    displayName: 'C',
    difficulty: 2,
    tags: [],
    physicallyVerified: false,
    ...overrides,
  };
}

/** Deterministic Fisher–Yates shuffle with a seeded LCG (tests must not use Math.random). */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
