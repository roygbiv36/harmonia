import { describe, expect, it } from 'vitest';
import { requireVoicing } from '../../../catalog';
import { alsoHeardAs } from './harmony';

describe('alsoHeardAs', () => {
  it('lists the other names of an ambiguous voicing (not its own name)', () => {
    expect(alsoHeardAs(requireVoicing('dsus2-open'))).toContain('Asus4/D');
    expect(alsoHeardAs(requireVoicing('dsus2-open'))).not.toContain('Dsus2');
  });

  it('is empty for an unambiguous voicing', () => {
    expect(alsoHeardAs(requireVoicing('em-open'))).toEqual([]);
  });
});

describe('kept notes wording (spelled from the domain)', () => {
  it('Em → Em7 keeps E, G, B and 5 strings stay the same', async () => {
    const { keptNoteNames, keepsPhrase, sameStringCount, sameStringsPhrase } = await import('./harmony');
    const { requireVoicing } = await import('../../../catalog');
    const em = requireVoicing('em-open');
    const em7 = requireVoicing('em7-open');
    expect(keptNoteNames(em, em7)).toEqual(['E', 'G', 'B']);
    expect(keepsPhrase(em, em7)).toBe('keeps E, G, B');
    expect(sameStringCount(em, em7)).toBe(5);
    expect(sameStringsPhrase(em, em7)).toBe('5 strings stay the same');
  });
  it('spells sharps with the glyph and reports no shared notes', async () => {
    const { keepsPhrase } = await import('./harmony');
    const { requireVoicing } = await import('../../../catalog');
    expect(keepsPhrase(requireVoicing('d-open'), requireVoicing('bm7-open'))).toBe('keeps D, F♯, A');
    expect(keepsPhrase(requireVoicing('d-open'), requireVoicing('e-open'))).toBe('no shared notes');
    expect(keepsPhrase(requireVoicing('d-open'), requireVoicing('a-open'))).toBe('keeps A');
  });
});
