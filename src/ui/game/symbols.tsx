import type { ReactElement } from 'react';
import type { Point } from '../../game';
import { ART_BASE } from '../world/classes';
import { SYMBOL_BOX } from './symbolBoxes.generated';

/**
 * The standalone file of a kit or island symbol (public/art/sym, scripts/art/standalone-symbols.mjs); a currentColor
 * symbol has one file per colour.
 */
export function symbolHref(id: string, color?: string): string {
  return `${ART_BASE}sym/${id}${color ? `.${color.replace('#', '').toLowerCase()}` : ''}.svg`;
}

/**
 * Static world art is drawn as an <image> of its standalone symbol file, not a <use> of the sprite sheet: a <use>
 * clones the symbol's whole subtree into the page, and hundreds of them made every repaint and zoom expensive
 * (docs/game/G1-PERFORMANCE.md, G4). The image is placed over the symbol's measured box (SYMBOL_BOX), so it lands
 * exactly where the <use> did. A symbol without a standalone file falls back to <use>.
 */
export function SymbolImage({
  id,
  at,
  s = 1,
  className,
  opacity,
  color,
  sheet,
  vb,
}: {
  id: string;
  at: Point;
  s?: number;
  className?: string;
  opacity?: number;
  color?: string;
  /** The sprite sheet (for the <use> fallback). */
  sheet: string;
  /** The symbol's viewBox (for the <use> fallback). */
  vb: readonly [number, number, number, number];
}): ReactElement {
  const box = SYMBOL_BOX[id];
  if (!box) {
    const [vx, vy, vw, vh] = vb;
    return <use href={`${sheet}#${id}`} x={at.x + vx * s} y={at.y + vy * s} width={vw * s} height={vh * s} className={className} opacity={opacity} color={color} style={color ? { color } : undefined} />;
  }
  const [bx, by, bw, bh] = box;
  return (
    <image
      href={symbolHref(id, color)}
      x={at.x + bx * s}
      y={at.y + by * s}
      width={bw * s}
      height={bh * s}
      preserveAspectRatio="none"
      className={className}
      opacity={opacity}
      data-symbol={id}
    />
  );
}
