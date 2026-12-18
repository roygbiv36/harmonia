import { requireVoicing } from '../catalog';
import { OPEN_STRINGS, bridgeKey, encodeBridge, fingerCountWords, plankWords, rimPoint, ropePoint, skyBridgeKey, walkDurationMs } from './bridges';

const v = requireVoicing;

describe('bridge encoding (planks = moved fingers, beads = common tones, sag = cost)', () => {
  it('Em → Em7: one plank, the ring finger lifting from the D string; keeps E, G, B', () => {
    const b = encodeBridge(v('em-open'), v('em7-open'));
    expect(b.planks).toEqual([{ finger: 3, kind: 'lift', string: 2, fret: 2 }]);
    expect(b.anchored).toBe(1);
    expect(b.commonTones).toEqual(['E', 'G', 'B']);
    expect(b.description).toBe('1 finger moves (ring finger lifts from the D string), keeps E, G, B');
  });

  it('tells the truth on Lantern Bridge: Dsus2 → D is one finger, D → Dsus4 is two, Dsus2 → Dsus4 is one', () => {
    expect(encodeBridge(v('dsus2-open'), v('d-open')).planks).toHaveLength(1);
    const dToSus4 = encodeBridge(v('d-open'), v('dsus4-open'));
    expect(dToSus4.planks.map((p) => [p.finger, p.kind])).toEqual([
      [2, 'lift'],
      [4, 'land'],
    ]);
    expect(encodeBridge(v('dsus2-open'), v('dsus4-open')).planks).toHaveLength(1);
  });

  it('a costlier change sags lower', () => {
    const easy = encodeBridge(v('em-open'), v('em7-open'));
    const hard = encodeBridge(v('em-open'), v('cmaj7-open'));
    expect(hard.cost).toBeGreaterThan(easy.cost);
    expect(hard.sag).toBeGreaterThan(easy.sag);
    expect(hard.sag).toBeLessThanOrEqual(46);
  });

  it('the first bridge of the arch starts from the open strings: two fingers land', () => {
    const b = encodeBridge(null, v('em-open'));
    expect(b.fromId).toBe(OPEN_STRINGS.id);
    expect(b.planks.map((p) => p.kind)).toEqual(['land', 'land']);
    expect(b.commonTones).toEqual(['E', 'G', 'B']);
  });

  it('words for counts and planks', () => {
    expect(fingerCountWords(0)).toBe('no finger moves');
    expect(fingerCountWords(1)).toBe('1 finger moves');
    expect(fingerCountWords(3)).toBe('3 fingers move');
    expect(plankWords({ finger: 4, kind: 'land', string: 5, fret: 3 })).toBe('little finger lands on the high E string, fret 3');
    expect(plankWords({ finger: 1, kind: 'move', string: 4, fret: 1 })).toBe('index finger moves to the B string, fret 1');
  });

  it('keys are order-free; the landing has its own token', () => {
    expect(bridgeKey('moss', 'em-open', 'em7-open')).toBe(bridgeKey('moss', 'em7-open', 'em-open'));
    expect(bridgeKey('arch', null, 'em-open')).toBe('arch:@landing~em-open');
    expect(skyBridgeKey('arch-sky')).toBe('sky:arch-sky');
  });

  it('rope geometry: ends on the endpoints, sags by `sag` at the middle', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 100, y: 0 };
    expect(ropePoint(a, b, 20, 0)).toEqual(a);
    expect(ropePoint(a, b, 20, 1)).toEqual(b);
    expect(ropePoint(a, b, 20, 0.5)).toEqual({ x: 50, y: 20 });
    const r = rimPoint({ x: 0, y: 0 }, { x: 100, y: 0 }, { rx: 50, ry: 12 });
    expect(r.x).toBeCloseTo(50);
    expect(r.y).toBeCloseTo(0);
  });

  it('walking takes 500–900 ms', () => {
    expect(walkDurationMs(0)).toBe(500);
    expect(walkDurationMs(2)).toBeGreaterThanOrEqual(500);
    expect(walkDurationMs(40)).toBe(900);
    expect(walkDurationMs(2, 'sky')).toBe(900);
  });
});
