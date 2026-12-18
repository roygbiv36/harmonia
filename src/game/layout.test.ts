import { VOICINGS, requireVoicing } from '../catalog';
import { DEFAULT_FILTERS, rankNeighbors } from '../domain';
import { ISLANDS, toWorld } from './islands';
import {
  HUB_BOUNDS,
  HUB_KEEPOUT,
  MIN_STONE_GAP,
  discoverAround,
  exitOpen,
  placeAround,
  placePos,
  reachable,
  stableHash,
  stonesOn,
  type LayoutSettings,
} from './layout';
import { createWorld, placeLumen } from './world';
import type { WorldState } from './types';

const SETTINGS: LayoutSettings = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };

function inside(p: { x: number; y: number }, e: { cx: number; cy: number; rx: number; ry: number }): boolean {
  return ((p.x - e.cx) / e.rx) ** 2 + ((p.y - e.cy) / e.ry) ** 2 <= 1;
}

describe('world layout', () => {
  it('stableHash is deterministic', () => {
    expect(stableHash('em-open')).toBe(stableHash('em-open'));
    expect(stableHash('em-open')).not.toBe(stableHash('em7-open'));
  });

  it('places neighbors around the centre deterministically, apart from each other and off the tree', () => {
    const placed = { 'em-open': { x: -30, y: 215 } };
    const ids = ['em7-open', 'e-open', 'e7-open', 'gb-open', 'cmaj7-open'];
    const a = placeAround(placed, placed['em-open'], ids, {});
    const b = placeAround(placed, placed['em-open'], ids, {});
    expect(a).toEqual(b);
    const all = [placed['em-open'], ...ids.map((id) => a[id]!)];
    for (let i = 0; i < all.length; i += 1) {
      expect(inside(all[i]!, HUB_BOUNDS)).toBe(true);
      if (i > 0) expect(inside(all[i]!, HUB_KEEPOUT)).toBe(false);
      for (let j = i + 1; j < all.length; j += 1) {
        expect(Math.hypot(all[i]!.x - all[j]!.x, all[i]!.y - all[j]!.y)).toBeGreaterThanOrEqual(MIN_STONE_GAP);
      }
    }
  });

  it('never moves a stone that is already placed', () => {
    const placed = { 'em-open': { x: 0, y: 200 }, 'em7-open': { x: 400, y: 300 } };
    const out = placeAround(placed, placed['em-open'], ['em7-open', 'e-open'], {});
    expect(out['em7-open']).toBeUndefined();
    expect(out['e-open']).toBeDefined();
  });

  it('the hub reaches exactly rankNeighbors() of the current chord with the filters (the old Explore list)', () => {
    let w = createWorld({ introDone: true });
    w = placeLumen(w, { island: 'moss', stone: 'em-open' }, SETTINGS);
    const expected = rankNeighbors(requireVoicing('em-open'), VOICINGS, { filters: SETTINGS.filters }).map((s) => s.voicing.id);
    expect(reachable(w, SETTINGS).map((r) => r.stone)).toEqual(expected);
    expect(expected).toEqual(['em7-open', 'e-open', 'e7-open', 'gb-open', 'cmaj7-open']);
  });

  it('every catalog chord can be discovered on the hub by walking the neighbor graph', () => {
    const wide: LayoutSettings = { filters: { ...DEFAULT_FILTERS, allowBarre: true, allowStretch: true, maxFingers: 4 } };
    let w: WorldState = createWorld({ introDone: true });
    const queue = ['em-open'];
    const seen = new Set(queue);
    while (queue.length) {
      const id = queue.shift()!;
      w = discoverAround({ ...w, lumen: { island: 'moss', stone: id } }, id, wide);
      for (const r of reachable({ ...w, lumen: { island: 'moss', stone: id } }, wide)) {
        if (!seen.has(r.stone)) {
          seen.add(r.stone);
          queue.push(r.stone);
        }
      }
    }
    expect(Object.keys(w.discovered).sort()).toEqual(VOICINGS.map((v) => v.id).sort());
    // stones stay inside the hub, and none of them stands on another
    const pts = Object.values(w.discovered);
    for (let i = 0; i < pts.length; i += 1) {
      for (let j = i + 1; j < pts.length; j += 1) {
        expect(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y)).toBeGreaterThanOrEqual(MIN_STONE_GAP - 1);
      }
    }
  });

  it('authored islands: stones and links come from the data and the domain', () => {
    const w = createWorld();
    expect(stonesOn(w, 'arch').map((s) => s.id)).toEqual(['em-open', 'em7-open']);
    // From the threshold, only Em is reachable (the first bridge).
    expect(reachable(w, SETTINGS).map((r) => r.stone)).toEqual(['em-open']);
    const onEm = { ...w, lumen: { island: 'arch' as const, stone: 'em-open' } };
    expect(reachable(onEm, SETTINGS).map((r) => r.stone)).toEqual(['em7-open']);
    const onD = { ...w, lumen: { island: 'lantern' as const, stone: 'd-open' } };
    expect(reachable(onD, SETTINGS).map((r) => r.stone).sort()).toEqual(['dsus2-open', 'dsus4-open']);
    const onSus2 = { ...w, lumen: { island: 'lantern' as const, stone: 'dsus2-open' } };
    expect(reachable(onSus2, SETTINGS).map((r) => r.stone).sort()).toEqual(['d-open', 'dsus4-open']);
  });

  it('a sky-bridge is reachable only from its stone, once raised', () => {
    const w = createWorld();
    const onEm7 = { ...w, lumen: { island: 'arch' as const, stone: 'em7-open' } };
    expect(reachable(onEm7, SETTINGS).some((r) => r.kind === 'sky')).toBe(false);
    const raised = { ...onEm7, flags: { 'arch-hummer.solved': true } };
    const sky = reachable(raised, SETTINGS).find((r) => r.kind === 'sky');
    expect(sky).toMatchObject({ stone: 'd-open', island: 'lantern', exitId: 'arch-sky' });
    expect(exitOpen(raised, ISLANDS.arch.exits[0]!)).toBe(true);
    expect(exitOpen(w, ISLANDS.arch.exits[1]!)).toBe(true); // mist: always
  });

  it('placePos: stones, landings and hub positions', () => {
    const w = createWorld();
    expect(placePos(w, { island: 'arch', stone: null })).toEqual(toWorld('arch', ISLANDS.arch.landing));
    expect(placePos(w, { island: 'arch', stone: 'em-open' })).toEqual(toWorld('arch', ISLANDS.arch.stones[0]!));
    expect(placePos(w, { island: 'moss', stone: 'em-open' })).toEqual(w.discovered['em-open']);
  });
});
