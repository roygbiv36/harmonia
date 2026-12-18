import { describe, expect, it } from 'vitest';
import { createWorld, encodeBridge } from '../../game';
import { requireVoicing } from '../../catalog';
import { MIN_FRAME_FRACTION, WORLD_BOUNDS, clampCamera, easeCamera, easeInOut, layerTransform, mapZoom, playZoom, screenToWorld, skyFrame, worldToScreen, zoomAbout } from './camera';
import { bridgeGeometry, pointAlong, standPos, walkPolyline } from './geometry';
import { lean } from './WorldView';

describe('camera', () => {
  it('gameplay zoom is close (about 396 × 600 world units), within limits; the map fits the archipelago', () => {
    expect(playZoom(1440, 1120)).toBeCloseTo(1.45); // capped
    expect(playZoom(390, 844)).toBeCloseTo(390 / 396);
    // Lumen (its sprite is 67 world units tall) stands at least 64 px tall on a 390 px phone and about 96 px on a
    // desktop; framed out to the floor (only when the reachable stones cannot fit otherwise; the rest are pinned to the
    // screen edge) at least 60 px.
    expect(67 * playZoom(390, 844)).toBeGreaterThanOrEqual(64);
    expect(67 * playZoom(1440, 900)).toBeGreaterThanOrEqual(96);
    expect(67 * playZoom(390, 844) * MIN_FRAME_FRACTION).toBeGreaterThanOrEqual(60);
    expect(playZoom(200, 200)).toBe(0.5);
    const z = mapZoom(390, 420);
    expect((WORLD_BOUNDS.x1 - WORLD_BOUNDS.x0) * z).toBeLessThanOrEqual(390);
  });

  it('screen ↔ world round-trips; zoomAbout keeps the point under the finger', () => {
    const c = { x: 100, y: -50, zoom: 0.6 };
    const p = { x: 30, y: 400 };
    const w = screenToWorld(p, c, 390, 600);
    expect(worldToScreen(w, c, 390, 600)).toEqual({ x: expect.closeTo(30), y: expect.closeTo(400) });
    const z = zoomAbout(c, p, 1.2, 390, 600);
    const after = screenToWorld(p, z, 390, 600);
    expect(after.x).toBeCloseTo(w.x);
    expect(after.y).toBeCloseTo(w.y);
  });

  it('eases toward the target, settles exactly, and cuts under reduced motion', () => {
    const from = { x: 0, y: 0, zoom: 1 };
    const to = { x: 100, y: 0, zoom: 1 };
    const half = easeCamera(from, to, 140, false, 140);
    expect(half.x).toBeCloseTo(50);
    expect(easeCamera(from, to, 16, true)).toBe(to);
    expect(easeCamera({ x: 99.99, y: 0, zoom: 1 }, to, 16, false)).toBe(to);
  });

  it('clamps to the archipelago and writes a GPU transform', () => {
    expect(clampCamera({ x: 99999, y: -99999, zoom: 1 })).toEqual({ x: WORLD_BOUNDS.x1, y: WORLD_BOUNDS.y0, zoom: 1 });
    expect(layerTransform({ x: 10, y: 20, zoom: 0.5 }, 400, 600)).toBe('translate3d(195.00px, 290.00px, 0) scale(0.5000)');
  });

  it('easeInOut is 0 → 1, symmetric', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(0.25) + easeInOut(0.75)).toBeCloseTo(1);
  });

  it('leans toward the reachable stones, at most part of the viewport', () => {
    expect(lean({ x: 0, y: 0 }, [], 1, 400, 400)).toEqual({ x: 0, y: 0 });
    const p = lean({ x: 0, y: 0 }, [{ x: 200, y: 0 }], 1, 400, 400);
    expect(p.x).toBe(100);
    expect(lean({ x: 0, y: 0 }, [{ x: 800, y: 0 }], 1, 400, 400).x).toBe(120);
  });
});

describe('bridge drawing', () => {
  it('one plank per moving finger, one bead per common tone, ends on the rims', () => {
    const enc = encodeBridge(requireVoicing('d-open'), requireVoicing('dsus4-open'));
    const g = bridgeGeometry({ x: 0, y: 0 }, { rx: 50, ry: 12 }, { x: 300, y: 0 }, { rx: 50, ry: 12 }, enc);
    expect(g.planks).toHaveLength(2);
    expect(g.beads).toHaveLength(enc.commonTones.length);
    expect(g.a.x).toBeCloseTo(50);
    expect(g.b.x).toBeCloseTo(250);
    expect(g.path.startsWith('M50.0 0.0 Q')).toBe(true);
  });

  it('Lumen walks from beside one stone to beside the next', () => {
    let w = createWorld();
    w = { ...w, lumen: { island: 'arch', stone: 'em-open' } };
    const pts = walkPolyline(w, { island: 'arch', stone: 'em-open' }, { island: 'arch', stone: 'em7-open' }, 14, 'bridge');
    expect(pts[0]).toEqual(standPos(w, { island: 'arch', stone: 'em-open' }));
    expect(pts.at(-1)).toEqual(standPos(w, { island: 'arch', stone: 'em7-open' }));
    expect(pointAlong(pts, 0)).toEqual(pts[0]);
    expect(pointAlong(pts, 1)).toEqual(pts.at(-1));
    const mid = pointAlong([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 0.75);
    expect(mid).toEqual({ x: 10, y: 5 });
  });
});

describe('sky-bridge framing', () => {
  it('pulls back to show both bridgeheads, between the gameplay zoom and the map', () => {
    const a = { x: -1160, y: 550 };
    const b = { x: -1150, y: 20 };
    const base = playZoom(390, 500);
    const cam = skyFrame(a, b, base, 390, 500, { top: 80, bottom: 120 });
    expect(cam.zoom).toBeLessThan(base);
    expect(cam.zoom).toBeGreaterThanOrEqual(mapZoom(390, 500));
    expect(cam.x).toBeCloseTo(-1155, 0);
    // Close bridgeheads never zoom in past the gameplay zoom.
    expect(skyFrame(a, { x: a.x + 10, y: a.y }, base, 390, 500).zoom).toBe(base);
  });
});
