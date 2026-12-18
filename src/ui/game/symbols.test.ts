import { describe, expect, it } from 'vitest';
import { SYMBOL_BOX, SYMBOL_COLORS } from './symbolBoxes.generated';
import { spriteBox } from './WorldArt';
import { symbolHref } from './symbols';
import { FLOWER_COLOR } from './islands/garden/GardenScenery';

/** public/art/sym/*.svg, by file name. */
const SYM: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('/public/art/sym/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(([k, v]) => [
    k.split('/').pop()!,
    v,
  ]),
);

describe('standalone world symbols (G4 performance: <image> instead of <use>)', () => {
  it('every symbol box has its file (one per colour for currentColor symbols), with the same viewBox', () => {
    for (const [id, box] of Object.entries(SYMBOL_BOX)) {
      const files = SYMBOL_COLORS[id] ? SYMBOL_COLORS[id]!.map((c) => `${id}.${c.slice(1)}.svg`) : [`${id}.svg`];
      for (const f of files) {
        expect(SYM[f], f).toBeDefined();
        expect(SYM[f]).toContain(`viewBox="${box.join(' ')}"`);
      }
    }
  });

  it('a box contains the symbol viewBox it replaces, so placement matches the old <use>', () => {
    for (const id of ['land-hub', 'land-arch', 'land-lantern', 'islet-a', 'stone-b', 'lantern-post', 'cloud-a', 'mist-wisp']) {
      const [bx, by, bw, bh] = SYMBOL_BOX[id]!;
      const vb = spriteBox(id, { x: 0, y: 0 });
      expect(bx).toBeLessThanOrEqual(vb.x);
      expect(by).toBeLessThanOrEqual(vb.y);
      expect(bx + bw).toBeGreaterThanOrEqual(vb.x + vb.width);
      expect(by + bh).toBeGreaterThanOrEqual(vb.y + vb.height);
    }
  });

  it('every colour the world draws a currentColor symbol in has its file', () => {
    for (const c of Object.values(FLOWER_COLOR)) {
      expect(SYMBOL_COLORS['garden-flower-open']).toContain(c.toLowerCase());
      expect(SYMBOL_COLORS['garden-flower-closed']).toContain(c.toLowerCase());
    }
  });

  it('colour variants are addressed by their hex', () => {
    expect(symbolHref('rune-0', '#F3D595')).toMatch(/sym\/rune-0\.f3d595\.svg$/);
    expect(symbolHref('land-hub')).toMatch(/sym\/land-hub\.svg$/);
  });
});
