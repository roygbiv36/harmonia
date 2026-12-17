import { useRef } from 'react';
import type { CSSProperties, KeyboardEvent, ReactElement } from 'react';
import type { DraftEntryView } from '../../../app';
import { cx } from '../../components';
import { ART_BASE } from '../classes';
import { useElementSize } from '../hooks';
import { ChordMedallion, MedallionDefs } from './ChordGlyph';
import {
  ORRERY,
  beatLights,
  medallionRadius,
  medallionSpan,
  movesBetween,
  movesText,
  orbitArc,
  orbitSlots,
  pointerAngle,
} from './model';

export interface OrreryProps {
  entries: DraftEntryView[];
  selectedKey: string | null;
  /** Entry sounding now and its 0-based beat (from the engine's beat events), or null. */
  playingIndex: number | null;
  beat: number | null;
  /** A progression is active (playing or paused). */
  active: boolean;
  paused: boolean;
  tempo: number;
  reducedMotion: boolean;
  mirror: boolean;
  /** Increases on every save: the hub answers with a small bloom. */
  bloom: number;
  onSelect: (key: string) => void;
  /**
   * Play-along by listening (ADR 0016): the chord the learner should strum now. The arm points at it and moves on only
   * when the listener hears it (learner's pace, no tempo, no beat lights). null/undefined = normal playback.
   */
  follow?: number | null;
}

/** Accessible name of a chord on the orbit: symbol, beats, position, and the move from the previous chord. */
export function entryLabel(entry: DraftEntryView, index: number, count: number, movesFromPrevious: number | null): string {
  const beats = `${entry.beats} beat${entry.beats === 1 ? '' : 's'}`;
  const from = movesFromPrevious === null ? '' : `, ${movesText(movesFromPrevious)} from the chord before`;
  return `${entry.voicing.displayName}, ${beats}, position ${index + 1} of ${count}${from}`;
}

/**
 * The brass phrase instrument: the kept chords as engraved medallions on the orbit, joined in order by an arc, with
 * small beat lights on the inner ring and a pointer arm that turns in musical time. Everything moves only on the
 * engine's beat events (state.playing.entryIndex / beat); under reduced motion the arm jumps and the lights are a
 * static highlight. Each chord is a real button in an ordered list (Tab, arrow keys, Enter).
 */
export function Orrery(props: OrreryProps): ReactElement {
  const { entries, selectedKey, playingIndex, beat, active, paused, tempo, reducedMotion, mirror } = props;
  const [ref, size] = useElementSize<HTMLDivElement>({ width: 360, height: 432 });
  const listRef = useRef<HTMLOListElement>(null);
  const s = Math.max(0.2, Math.min(size.width / ORRERY.width, size.height / ORRERY.height));
  const boxW = ORRERY.width * s;
  const boxH = ORRERY.height * s;
  const count = entries.length;
  const slots = orbitSlots(count);
  const r = medallionRadius(count);
  const span = medallionSpan(r) + 2;
  const moves = movesBetween(entries.map((e) => e.voicing));
  const following = props.follow !== undefined && props.follow !== null && props.follow < count ? props.follow : null;
  const playing = following ?? (active && playingIndex !== null && playingIndex < count ? playingIndex : null);
  const playingEntry = playing !== null ? entries[playing]! : null;
  const selectedIndex = entries.findIndex((e) => e.key === selectedKey);
  const restIndex = selectedIndex >= 0 ? selectedIndex : 0;

  const angle =
    playing !== null
      ? pointerAngle(count, playing, following !== null ? 0 : (beat ?? 0), playingEntry!.beats)
      : count > 0
        ? slots[restIndex]!.angle
        : -90;
  // Restarts (and moves backwards) snap instead of sweeping round the dial.
  const lastAngle = useRef(angle);
  const snap = angle < lastAngle.current - 0.5;
  lastAngle.current = angle;
  const beatSec = 60 / Math.max(1, tempo);
  const armStyle: CSSProperties = {
    transform: `rotate(${angle + 90}deg)`,
    transformOrigin: `${ORRERY.cx}px ${ORRERY.cy}px`,
    transition:
      reducedMotion || snap || playing === null || (paused && following === null)
        ? 'none'
        : following !== null
          ? 'transform 320ms ease-out'
          : `transform ${Math.round(beatSec * 900)}ms linear`,
  };

  const onListKeyDown = (e: KeyboardEvent<HTMLOListElement>): void => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-entry]') ?? [])];
    const index = buttons.findIndex((b) => b === document.activeElement);
    if (index < 0 || buttons.length === 0) return;
    e.preventDefault();
    let next = index;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else next = (index - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  // The traversed part of the path glows amber while the phrase plays.
  const traversed = playing !== null && angle - -90 > 0.5 ? orbitArc(-90, angle, 0) : '';
  const hubName = playingEntry?.voicing.displayName ?? (selectedIndex >= 0 ? entries[selectedIndex]!.voicing.displayName : null);

  return (
    <div ref={ref} className="relative min-h-0 w-full flex-1" data-testid="orrery" data-count={count}>
      <div className="absolute" style={{ width: boxW, height: boxH, left: (size.width - boxW) / 2, top: (size.height - boxH) / 2 }}>
        <img src={`${ART_BASE}phrase-orrery.svg`} alt="" aria-hidden="true" draggable={false} className="pointer-events-none absolute inset-0 size-full select-none" />
        <svg aria-hidden="true" viewBox={`0 0 ${ORRERY.width} ${ORRERY.height}`} className="pointer-events-none absolute inset-0 size-full overflow-visible">
          <MedallionDefs />
          {/* the path: arcs joining the chords in order (dotted brass), with the moves between them as small dots */}
          {slots.slice(1).map((slot, i) => {
            const from = slots[i]!;
            const d = orbitArc(from.angle, slot.angle, span);
            const mid = (from.angle + (slot.angle > from.angle ? slot.angle : slot.angle + 360)) / 2;
            const m = moves[i] ?? 0;
            const rad = (mid * Math.PI) / 180;
            const mx = ORRERY.cx + Math.cos(rad) * ORRERY.orbit;
            const my = ORRERY.cy + Math.sin(rad) * ORRERY.orbit;
            const tx = -Math.sin(rad);
            const ty = Math.cos(rad);
            return (
              <g key={`arc-${entries[i + 1]!.key}`} data-arc={i} data-moves={m}>
                <path d={d} fill="none" className="stroke-night-deep/80" strokeWidth={7} strokeLinecap="round" />
                <path d={d} fill="none" className="stroke-brass" strokeWidth={3} strokeLinecap="round" strokeDasharray="0.5 7" />
                {Array.from({ length: Math.min(m, 4) }, (_, k) => {
                  const off = (k - (Math.min(m, 4) - 1) / 2) * 9;
                  return <circle key={k} cx={mx + tx * off} cy={my + ty * off} r={3.2} className="fill-amber-bright stroke-night-deep" strokeWidth={1} />;
                })}
                {m === 0 ? <circle cx={mx} cy={my} r={3.4} fill="none" className="stroke-amber-bright" strokeWidth={1.2} /> : null}
              </g>
            );
          })}
          {traversed ? <path d={traversed} fill="none" className="stroke-amber" strokeWidth={4} strokeLinecap="round" opacity={0.85} data-testid="orbit-traversed" /> : null}

          {/* beat lights on the inner brass ring */}
          {slots.map((slot, i) => {
            const entry = entries[i]!;
            return (
              <g key={`beats-${entry.key}`} data-beats={i}>
                {beatLights(slot, r, entry.beats).map((p, j) => {
                  const lit = following === null && playing === i && beat !== null && j <= beat;
                  const now = following === null && playing === i && beat === j;
                  return (
                    <circle
                      key={j}
                      cx={p.x}
                      cy={p.y}
                      r={now ? 4.6 : 3.2}
                      data-lit={lit ? 'true' : 'false'}
                      className={lit ? 'fill-amber-bright stroke-night-deep' : 'fill-night stroke-brass/80'}
                      strokeWidth={1}
                    />
                  );
                })}
              </g>
            );
          })}

          {/* pointer arm (astrolabe rule), turned by the beat */}
          {count > 0 ? (
            <g style={armStyle} className={cx(playing === null && 'opacity-60')} data-testid="pointer-arm" data-angle={Math.round(angle)}>
              <path
                d={`M${ORRERY.cx - 4} ${ORRERY.cy - 58}L${ORRERY.cx} ${ORRERY.cy - (ORRERY.orbit - r - 10)}L${ORRERY.cx + 4} ${ORRERY.cy - 58}Z`}
                className="fill-amber stroke-[#4a3520]"
                strokeWidth={0.8}
              />
              <path d={`M${ORRERY.cx - 3} ${ORRERY.cy + 58}L${ORRERY.cx} ${ORRERY.cy + 84}L${ORRERY.cx + 3} ${ORRERY.cy + 58}Z`} className="fill-brass/80" />
              <circle cx={ORRERY.cx} cy={ORRERY.cy - (ORRERY.orbit - r - 16)} r={3.5} className="fill-amber-bright" />
            </g>
          ) : null}

          {/* medallions */}
          {slots.map((slot, i) => {
            const entry = entries[i]!;
            const state = playing === i ? 'playing' : entry.key === selectedKey ? 'selected' : 'idle';
            return (
              <g key={entry.key}>
                {playing === i && !reducedMotion && !paused && following === null ? (
                  <circle
                    key={`${i}-${beat ?? 0}`}
                    cx={slot.x}
                    cy={slot.y}
                    r={r + 6}
                    className="origin-center fill-amber/40 [transform-box:fill-box] animate-voice-pulse"
                    data-testid="beat-pulse"
                  />
                ) : null}
                <ChordMedallion voicing={entry.voicing} x={slot.x} y={slot.y} r={r} state={state} mirror={mirror} showName={r >= 20} />
              </g>
            );
          })}

          {/* hub: the chord sounding (or selected) and the beat, or the tempo */}
          <g data-testid="orrery-hub">
            {props.bloom > 0 ? (
              <g key={props.bloom} className="origin-center [transform-box:fill-box] lively:animate-bloom" data-testid="orrery-bloom">
                {[0, 60, 120, 180, 240, 300].map((a) => (
                  <ellipse
                    key={a}
                    cx={ORRERY.cx}
                    cy={ORRERY.cy - 30}
                    rx={7}
                    ry={15}
                    transform={`rotate(${a} ${ORRERY.cx} ${ORRERY.cy})`}
                    className="fill-rose/25 stroke-rose-light/60"
                    strokeWidth={0.8}
                  />
                ))}
              </g>
            ) : null}
            {hubName ? (
              <>
                <text
                  x={ORRERY.cx}
                  y={ORRERY.cy - 6}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className={cx('font-display font-semibold', playing !== null ? 'fill-amber-bright' : 'fill-ivory')}
                  style={{ fontSize: hubName.length > 4 ? 22 : 28 }}
                >
                  {hubName}
                </text>
                <text x={ORRERY.cx} y={ORRERY.cy + 20} textAnchor="middle" dominantBaseline="central" className="fill-ivory-dim font-sans" style={{ fontSize: 11 }}>
                  {following !== null ? 'strum it' : playing !== null && playingEntry ? `beat ${(beat ?? 0) + 1} of ${playingEntry.beats}` : `${tempo} BPM`}
                </text>
              </>
            ) : (
              <>
                <text x={ORRERY.cx} y={ORRERY.cy - 5} textAnchor="middle" dominantBaseline="central" className="fill-amber-bright font-display font-semibold" style={{ fontSize: 26 }}>
                  {tempo}
                </text>
                <text x={ORRERY.cx} y={ORRERY.cy + 18} textAnchor="middle" dominantBaseline="central" className="fill-ivory-dim font-sans" style={{ fontSize: 11 }}>
                  BPM
                </text>
              </>
            )}
          </g>
        </svg>

        <ol ref={listRef} aria-label="Phrase chords" onKeyDown={onListKeyDown} className="pointer-events-none absolute inset-0">
          {slots.map((slot, i) => {
            const entry = entries[i]!;
            const hit = Math.max(44, (r * 2 + 8) * s);
            const selected = entry.key === selectedKey;
            return (
              <li key={entry.key}>
                <button
                  type="button"
                  data-entry={entry.key}
                  data-playing={playing === i ? 'true' : undefined}
                  aria-pressed={selected}
                  aria-current={playing === i ? 'step' : undefined}
                  aria-label={entryLabel(entry, i, count, i > 0 ? (moves[i - 1] ?? null) : null)}
                  onClick={() => props.onSelect(entry.key)}
                  className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: slot.x * s, top: slot.y * s, width: hit, height: hit }}
                />
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
