import { describe, expect, it } from 'vitest';
import { pulseBaseMs } from './hooks';

describe('pulseBaseMs (strum lights synchronised to scheduled audio time)', () => {
  it('waits for the scheduled start plus latency, minus the time already spent reaching the screen', () => {
    expect(pulseBaseMs({ at: 1000, lead: 0.08 }, 1000)).toBe(80);
    expect(pulseBaseMs({ at: 1000, lead: 0.08 }, 1016)).toBe(64);
  });
  it('never goes negative and is 0 without a pulse', () => {
    expect(pulseBaseMs({ at: 1000, lead: 0.05 }, 1200)).toBe(0);
    expect(pulseBaseMs({ at: 1000, lead: -1 }, 1000)).toBe(0);
    expect(pulseBaseMs(null, 0)).toBe(0);
  });
});
