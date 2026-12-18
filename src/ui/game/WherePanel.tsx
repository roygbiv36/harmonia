import { useEffect, useId, useRef } from 'react';
import type { ReactElement } from 'react';
import type { ThingView, WhereModel } from '../../game';
import { cx } from '../components';
import { GLASS_PANEL, GLYPH_BUTTON, QUIET_BUTTON } from '../world/classes';
import { Glyph } from '../world/Glyph';

export interface WherePanelProps {
  model: WhereModel;
  aimed: string | null;
  onClose: () => void;
  onAim: (stone: string) => void;
  onGo: (stone: string) => void;
  onThing: (thing: ThingView) => void;
  onHint: (creature: string) => void;
}

function thingAction(t: ThingView): string | null {
  if (t.id.endsWith('-choice')) return null;
  switch (t.kind) {
    case 'creature':
      return 'Ask it to sing';
    case 'lantern':
      return 'Hear its chord';
    case 'rune':
      return 'Pluck its string';
    case 'mist':
      return 'Walk the mist path';
    case 'sky-bridge':
      return t.state === 'raised' ? 'Cross' : null;
    default:
      return null;
  }
}

/**
 * "Where am I" (docs/game/GAME-DESIGN.md §7): the whole world in words, keyboard-reachable — the place, the chord, every
 * stone in reach with what the crossing asks of the hand, what is nearby and in what state, and what can be done. Every
 * action in the illustrated world is also a button here. Non-modal: the world stays playable beside it.
 */
export function WherePanel({ model, aimed, onClose, onAim, onGo, onThing, onHint }: WherePanelProps): ReactElement {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  return (
    <section
      aria-labelledby={titleId}
      className={cx(GLASS_PANEL, 'pointer-events-auto flex max-h-full w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden')}
      data-testid="where-panel"
    >
      <div className="flex items-center gap-1 border-b border-brass/25 py-1 pr-1 pl-4">
        <h2 id={titleId} ref={headingRef} tabIndex={-1} className="flex-1 font-display text-lg font-semibold text-ivory outline-none">
          Where am I
        </h2>
        <button type="button" className={GLYPH_BUTTON} aria-label="Close Where am I" onClick={onClose}>
          <Glyph name="close" className="size-5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-[15px] leading-snug">
        <p>
          <span className="text-ivory-dim">Lumen is at </span>
          <span className="font-semibold text-ivory">{model.place}</span>.
        </p>
        {model.chord ? (
          <p>
            <span className="text-ivory-dim">Chord: </span>
            {model.chord}
          </p>
        ) : null}
        <div>
          <h3 className="font-display text-base font-semibold text-amber">Nearby chords</h3>
          {model.stones.length === 0 ? (
            <p className="text-ivory-dim">No bridge leads on from here yet.</p>
          ) : (
            <ul className="mt-1 space-y-1.5" aria-label="Nearby chords">
              {model.stones.map((s) => (
                <li key={s.id} className="rounded-xl bg-night-deep/50 px-3 py-2">
                  <p>
                    <span className="font-semibold text-ivory">{s.name}</span>
                    {aimed === s.id ? <span className="text-amber"> (aimed)</span> : null}
                    <span className="text-ivory-dim">: {s.description}{s.built ? '. Bridge built.' : '.'}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40 text-sm')} onClick={() => onAim(s.id)} aria-label={`Aim at ${s.name}`}>
                      Aim
                    </button>
                    <button type="button" className={cx(QUIET_BUTTON, 'border border-amber/60 text-sm text-amber-bright')} onClick={() => onGo(s.id)} aria-label={`Go to ${s.name}`}>
                      Go
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {model.things.length ? (
          <div>
            <h3 className="font-display text-base font-semibold text-amber">Around you</h3>
            <ul className="mt-1 space-y-1.5">
              {model.things.map((t) => {
                const action = thingAction(t);
                return (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="min-w-0 flex-1">
                      <span className="text-ivory">{t.name}</span>
                      <span className="text-ivory-dim">: {t.state}</span>
                    </p>
                    {action ? (
                      <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40 text-sm')} onClick={() => onThing(t)} aria-label={`${action}: ${t.name}`}>
                        {action}
                      </button>
                    ) : null}
                    {t.kind === 'creature' && !t.state.startsWith('befriended') ? (
                      <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40 text-sm')} onClick={() => onHint(t.id)} aria-label={`Hint: ${t.name}`}>
                        Hint
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        <div>
          <h3 className="font-display text-base font-semibold text-amber">Keys</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ivory-dim">
            {model.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
