/** Test helpers for the songbook (tests only). */
import { vi } from 'vitest';
import { CATALOG_VERSION } from '../../../catalog';
import type { Sequence } from '../../../domain';

export function seq(id: string, name: string, voicingIds: string[], updatedAt = '2026-03-04T12:00:00.000Z'): Sequence {
  return {
    id,
    name,
    entries: voicingIds.map((voicingId, i) => ({ key: `${id}-${i}`, voicingId, beats: 4 })),
    tempo: 90,
    createdAt: '2026-03-01T12:00:00.000Z',
    updatedAt,
    catalogVersion: CATALOG_VERSION,
  };
}

/** A phone (one page at a time) unless a test asks for a wide screen (a two-page spread). */
export function stubWide(wide: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query.includes('min-width: 1024px'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

