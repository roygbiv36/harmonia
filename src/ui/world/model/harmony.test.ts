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
