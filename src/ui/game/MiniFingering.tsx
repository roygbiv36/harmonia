import type { ReactElement } from 'react';
import type { Voicing } from '../../domain';
import type { Handedness } from '../../persistence/types';
import { cx } from '../components';

/**
 * A chord's fingering engraved on its stone (GAME-DESIGN §9): six strings, the frets it uses, a dot per pressed string,
 * a ring over open strings and a cross over muted ones. Readable at a glance from the screen, so a learner can play the
 * stone's chord on the guitar without tapping anything. Decorative: the stone's name and words carry the meaning.
 */
export function MiniFingering({ voicing, handedness = 'right', className }: { voicing: Voicing; handedness?: Handedness; className?: string }): ReactElement {
  const frets = voicing.frets;
  const pressed = frets.filter((f): f is number => f !== null && f > 0);
  const low = pressed.length ? Math.min(...pressed) : 1;
  const high = pressed.length ? Math.max(...pressed) : 1;
  const first = high <= 4 ? 1 : low;
  const rows = Math.max(3, Math.min(5, high - first + 1));
  const w = 30;
  const top = 8;
  const gap = 5;
  const rowH = 6;
  const x = (s: number) => {
    const i = handedness === 'left' ? 5 - s : s;
    return 2.5 + i * gap;
  };
  const h = top + rows * rowH + 2;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cx('block', className)} aria-hidden="true" data-fingering={voicing.id}>
      <rect x={0.5} y={0.5} width={w - 1} height={h - 1} rx={4} className="fill-night/80 stroke-brass/50" strokeWidth={0.8} />
      {first === 1 ? <line x1={x(0) - 0.5} x2={x(5) + 0.5} y1={top} y2={top} className="stroke-ivory" strokeWidth={1.4} /> : null}
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line key={`f${r}`} x1={x(0)} x2={x(5)} y1={top + r * rowH} y2={top + r * rowH} className="stroke-ivory/45" strokeWidth={0.5} />
      ))}
      {[0, 1, 2, 3, 4, 5].map((s) => (
        <line key={`s${s}`} x1={x(s)} x2={x(s)} y1={top} y2={top + rows * rowH} className="stroke-ivory/70" strokeWidth={0.6} />
      ))}
      {frets.map((f, s) => {
        if (f === null) {
          return <path key={`m${s}`} d={`M${x(s) - 1.4} 2.6l2.8 2.8M${x(s) + 1.4} 2.6l-2.8 2.8`} className="stroke-ivory-dim" strokeWidth={0.7} />;
        }
        if (f === 0) return <circle key={`o${s}`} cx={x(s)} cy={4} r={1.4} className="fill-none stroke-ivory" strokeWidth={0.7} />;
        const row = f - first;
        return <circle key={`d${s}`} cx={x(s)} cy={top + (row + 0.5) * rowH} r={2} className="fill-amber-bright" />;
      })}
      {first > 1 ? (
        <text x={w - 1.5} y={top + rowH * 0.8} textAnchor="end" className="fill-ivory-dim text-[5px]">
          {first}
        </text>
      ) : null}
    </svg>
  );
}
