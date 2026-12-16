import { analyzeTransition, COST_WEIGHTS, fingerIdentityPlacements } from './transitions';
import { catalogVoicing, makeVoicing } from './testFixtures';
import { parseShape } from './voicing';

const t = (a: string, b: string) => analyzeTransition(catalogVoicing(a), catalogVoicing(b));

describe('COST_WEIGHTS', () => {
  it('matches docs/HARMONY.md initial weights', () => {
    expect(COST_WEIGHTS).toEqual({ fingerChange: 2, fretTravel: 0.5, muteChange: 0.25, spanBeyondTwo: 2 });
  });
});

describe('analyzeTransition (curated transitions)', () => {
  it('em-open → e-open: one added finger, cost 2', () => {
    const r = t('em-open', 'e-open');
    expect(r.added).toEqual([{ finger: 1, string: 3, fret: 1 }]);
    expect(r.retained.map((p) => p.finger)).toEqual([2, 3]);
    expect(r.moved).toEqual([]);
    expect(r.lifted).toEqual([]);
    expect(r.movementCount).toBe(1);
    expect(r.cost).toEqual({ fingerChanges: 1, fretTravel: 0, muteChanges: 0, spanExcess: 0, total: 2 });
    expect(r.changedStrings).toEqual([3]);
    expect(r.fromId).toBe('em-open');
    expect(r.toId).toBe('e-open');
    expect(r.targetFingerCount).toBe(3);
    expect(r.targetRequiresBarre).toBe(false);
  });

  it('dsus2-open → d-open: movementCount 1', () => {
    expect(t('dsus2-open', 'd-open').movementCount).toBe(1);
    expect(t('d-open', 'dsus2-open').movementCount).toBe(1);
  });

  it('cmaj7-open → c-open: movementCount 1', () => {
    const r = t('cmaj7-open', 'c-open');
    expect(r.movementCount).toBe(1);
    expect(r.added).toEqual([{ finger: 1, string: 4, fret: 1 }]);
  });

  it('am-open → am7-open: movementCount 1 (finger 3 lifts)', () => {
    const r = t('am-open', 'am7-open');
    expect(r.movementCount).toBe(1);
    expect(r.lifted).toEqual([{ finger: 3, string: 3, fret: 2 }]);
  });

  it('am-open → asus2-open is NOT a one-finger change (curriculum)', () => {
    const r = t('am-open', 'asus2-open');
    expect(r.movementCount).toBeGreaterThan(1);
    expect(r.movementCount).toBe(3);
  });

  it('g-open → gb-open retains fingers 2 and 4', () => {
    const r = t('g-open', 'gb-open');
    expect(r.retained.map((p) => p.finger)).toEqual([2, 4]);
    expect(r.lifted).toEqual([{ finger: 3, string: 0, fret: 3 }]);
    expect(r.movementCount).toBe(1);
    expect(r.cost.muteChanges).toBe(1);
    expect(r.cost.total).toBe(2.25);
  });

  it('counts fret travel of moved fingers and mute changes', () => {
    // am-open → c-open: finger 3 moves from D string fret 2 to A string fret 3.
    const r = t('am-open', 'c-open');
    expect(r.moved).toEqual([{ finger: 3, from: { finger: 3, string: 3, fret: 2 }, to: { finger: 3, string: 1, fret: 3 } }]);
    expect(r.cost.fretTravel).toBe(1);
    expect(r.cost.total).toBe(2 + 0.5);
    // em-open → d-open: both strings 0 and 1 become muted.
    expect(t('em-open', 'd-open').cost.muteChanges).toBe(2);
  });

  it('charges span beyond two frets in the target', () => {
    const wide = makeVoicing({ id: 'wide', frets: parseShape('x3x0x6'), fingers: [null, 1, null, null, null, 4] });
    const r = analyzeTransition(catalogVoicing('c-open'), wide);
    expect(r.cost.spanExcess).toBe(1);
  });

  it('is identity-free for the same voicing', () => {
    const r = t('c-open', 'c-open');
    expect(r.movementCount).toBe(0);
    expect(r.cost.total).toBe(0);
    expect(r.retained).toHaveLength(3);
  });
});

describe('barre identity', () => {
  const fBarre = makeVoicing({
    id: 'f-barre',
    frets: parseShape('133211'),
    fingers: [1, 3, 4, 2, 1, 1],
    barre: { finger: 1, fret: 1, fromString: 0, toString: 5 },
  });
  it('treats a barre as one placement at the barre fret on its lowest string', () => {
    expect(fingerIdentityPlacements(fBarre).get(1)).toEqual({ finger: 1, string: 0, fret: 1 });
    expect(fingerIdentityPlacements(fBarre).size).toBe(4);
  });
  it('a held barre is retained; a sliding barre is one moved finger', () => {
    const fm = makeVoicing({ ...fBarre, id: 'fm-barre', frets: parseShape('133111'), fingers: [1, 3, 4, 1, 1, 1] });
    const r = analyzeTransition(fBarre, fm);
    expect(r.retained.map((p) => p.finger)).toEqual([1, 3, 4]);
    expect(r.lifted.map((p) => p.finger)).toEqual([2]);
    const gBarre = makeVoicing({ ...fBarre, id: 'g-barre', frets: parseShape('355433'), barre: { finger: 1, fret: 3, fromString: 0, toString: 5 } });
    const slide = analyzeTransition(fBarre, gBarre);
    expect(slide.moved).toHaveLength(4);
    expect(slide.cost.fretTravel).toBe(8);
    expect(slide.targetRequiresBarre).toBe(true);
  });
});
