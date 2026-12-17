/**
 * The seven discovery locations (R3a). Each renders its island up close with React-drawn musical objects: the
 * listening arch's lyre and Em orb, three lanterns on a bridge (Dsus2, D, Dsus4), a garden of three flowers (Am, Am7,
 * A), two hearths (Em, G), an observatory's two stars (Cmaj7, C), stepping stones for the bass (G, G/B, D/F#, Em)
 * and the phrase loom. Every object is a real button; every fact on it (fret, finger moves, kept notes, bass note)
 * comes from the domain. Anchor points mirror ISLAND_ANCHORS in scripts/art/journey-art.mjs.
 */
import type { CSSProperties, ReactElement } from 'react';
import { midiNoteName } from '../../../app';
import type { Exercise, LessonStep } from '../../../catalog';
import { analyzeTransition } from '../../../domain';
import { cx } from '../../components';
import { FINGER_NAMES, displayNoteName, stringName } from '../../components/fretboardText';
import type { IslandSpec } from '../atlas/atlasModel';
import { MarkerHalo, MarkerObject } from '../atlas/MarkerObject';
import { fingerMoveText, fretWord, lowestString, sharedNotesText } from './journeyModel';
import { Hotspot, IslandStage, OBJECT_BUTTON, SCENE_CHIP, SMALL_ACTION, SoundGlow, voicing } from './stage';
import type { DiscoverySound } from './stage';

export interface StageProps {
  exercise: Exercise;
  step: LessonStep;
  stepIndex: number;
  spec: IslandSpec;
  sound: DiscoverySound;
  choice: string | null;
  completed: boolean;
  reducedMotion: boolean;
  /** Size constraint for the island stage (keeps it inside short desktop viewports). */
  stageStyle?: CSSProperties;
  /** Easier D/F# chosen in "Bass motion" (dfs-partial instead of dfs-full). */
  easierBass?: boolean;
  onEasierBass?: (on: boolean) => void;
}

const OPEN_STRINGS = [0, 1, 2, 3, 4, 5] as const;

/** Spoken label for an open string: "String 6, thickest (low E)", "String 5 (A)", "String 1, thinnest (high E)". */
export function openStringLabel(index: number): string {
  const n = 6 - index;
  const name = stringName(index);
  if (index === 0) return `String ${n}, thickest (${name})`;
  if (index === 5) return `String ${n}, thinnest (${name})`;
  return `String ${n} (${name})`;
}

/** A chord medallion (engraved brass ring with the name), as in the Explore constellation. */
function Medallion({
  x,
  y,
  r,
  name,
  sounding,
  chosen,
}: {
  x: number;
  y: number;
  r: number;
  name: string;
  sounding: boolean;
  chosen: boolean;
}) {
  return (
    <g>
      <circle cx={x + 2} cy={y + 4} r={r} className="fill-night-deep/60" />
      <circle cx={x} cy={y} r={r} className={sounding ? 'fill-[#3a3020]' : 'fill-night'} />
      <circle cx={x} cy={y} r={r} fill="none" className={sounding ? 'stroke-amber' : 'stroke-brass'} strokeWidth={3} />
      <circle cx={x} cy={y} r={r - 6} fill="none" className="stroke-brass/50" strokeWidth={1} strokeDasharray="2 3" />
      {chosen ? <circle cx={x} cy={y} r={r + 7} fill="none" className="stroke-ivory" strokeWidth={2.4} /> : null}
      <text
        x={x}
        y={y + 1}
        textAnchor="middle"
        dominantBaseline="central"
        className={cx('font-display font-semibold', sounding ? 'fill-amber-bright' : 'fill-ivory')}
        style={{ fontSize: r * 0.7 }}
      >
        {name}
      </text>
    </g>
  );
}

// ---------------------------------------------------------------------------------------------- 1 First sound

function FirstSoundStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion } = p;
  const em = voicing('em-open');
  const openStep = p.step.voicingIds.length === 0;
  const lyreOn = (s: number) => sound.soundingIds.has(`open-${s}`);
  const emOn = sound.soundingIds.has(em.id);
  const xs = OPEN_STRINGS.map((s) => 262 + s * 15.2);
  return (
    <div className="flex flex-col gap-3">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={
          <g>
            {/* the lyre hung inside the arch: six strings, thickest on the left */}
            <g opacity={openStep ? 1 : 0.45}>
              <path d="M252 212h96" className="stroke-brass" strokeWidth={4} strokeLinecap="round" />
              <path d="M256 342h88" className="stroke-brass" strokeWidth={3} strokeLinecap="round" />
              <path d="M300 196v16" className="stroke-[#2a1e16]" strokeWidth={1.5} />
              {xs.map((x, s) => (
                <g key={s}>
                  {lyreOn(s) ? (
                    <line
                      x1={x}
                      y1={214}
                      x2={x}
                      y2={340}
                      className="stroke-amber/40"
                      strokeWidth={7}
                      strokeLinecap="round"
                    />
                  ) : null}
                  <line
                    x1={x}
                    y1={214}
                    x2={x}
                    y2={340}
                    className={cx(
                      lyreOn(s) ? 'stroke-amber' : 'stroke-string',
                      lyreOn(s) && !reducedMotion && 'lively:animate-string-vibrate',
                    )}
                    strokeWidth={2.6 - s * 0.3}
                    style={{ '--vibrate-x': 1, '--vibrate-y': 0 } as CSSProperties}
                  />
                </g>
              ))}
            </g>
            {/* the Em orb: the first chord, glowing in the arch */}
            {openStep ? null : (
              <g>
                <SoundGlow x={300} y={278} r={60} on={emOn} reducedMotion={reducedMotion} />
                <circle cx={300} cy={278} r={36} className={emOn ? 'fill-amber' : 'fill-[#e9cf98]'} />
                <circle cx={300} cy={278} r={36} fill="none" className="stroke-[#8a6a3a]" strokeWidth={1.4} />
                <circle cx={290} cy={266} r={12} className="fill-white/25" />
                <text
                  x={300}
                  y={280}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-night font-display font-semibold"
                  style={{ fontSize: 28 }}
                >
                  Em
                </text>
              </g>
            )}
          </g>
        }
      >
        {openStep ? null : (
          <Hotspot at={[300, 278]}>
            <button
              type="button"
              className={cx(OBJECT_BUTTON, 'size-16')}
              aria-label="Hear Em"
              onClick={() => sound.hear(em.id)}
            />
          </Hotspot>
        )}
      </IslandStage>
      {openStep || p.stepIndex === 3 ? (
        <div
          role="group"
          aria-label="Hear the open strings"
          className="relative mx-auto flex w-full max-w-md flex-col gap-1.5 px-1"
        >
          <ol className="grid grid-cols-6 gap-1">
            {OPEN_STRINGS.map((s) => (
              <li key={s} className="min-w-0">
                <button
                  type="button"
                  aria-label={`Hear ${openStringLabel(s)}`}
                  onClick={() => sound.hearOpenString(s)}
                  className={cx(
                    'flex min-h-14 w-full flex-col items-center justify-center rounded-xl border bg-night/75 leading-tight',
                    lyreOn(s) ? 'border-amber text-amber-bright' : 'border-brass/45 text-ivory hover:bg-ivory/10',
                  )}
                >
                  <span aria-hidden="true" className="text-base font-bold">
                    {6 - s}
                  </span>
                  <span aria-hidden="true" className="text-[11px] font-semibold whitespace-nowrap">
                    {stringName(s)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p aria-hidden="true" className="flex justify-between text-[11px] text-ivory-dim">
            <span>← thickest</span>
            <span>thinnest →</span>
          </p>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- 2 One finger

const LANTERNS = [
  { id: 'dsus2-open', at: [180, 307] as const },
  { id: 'd-open', at: [300, 263] as const },
  { id: 'dsus4-open', at: [420, 307] as const },
];

function BridgeLantern({
  x,
  y,
  on,
  chosen,
  reducedMotion,
}: {
  x: number;
  y: number;
  on: boolean;
  chosen: boolean;
  reducedMotion: boolean;
}) {
  return (
    <g>
      <SoundGlow x={x} y={y + 2} r={46} on={on} reducedMotion={reducedMotion} />
      {chosen ? <circle cx={x} cy={y + 2} r={30} className="fill-ivory/15" /> : null}
      <path d={`M${x} ${y - 30}v8`} className="stroke-[#2a1e16]" strokeWidth={1.4} />
      <path d={`M${x - 13} ${y - 22}h26l-4 -6h-18Z`} className="fill-[#2a1e16]" />
      <path
        d={`M${x - 13} ${y - 20}q-5 22 0 42h26q5 -20 0 -42Z`}
        className={on ? 'fill-amber' : chosen ? 'fill-[#f6e7c8]' : 'fill-[#8c6a3a]'}
      />
      <path
        d={`M${x - 5} ${y - 19}v40M${x + 5} ${y - 19}v40`}
        className={on || chosen ? 'stroke-[#b98a45]' : 'stroke-[#5a4026]'}
        strokeWidth={1.4}
      />
      <path d={`M${x - 12} ${y + 22}h24l-3 6h-18Z`} className="fill-[#2a1e16]" />
      {chosen ? (
        <path
          d={`M${x - 16} ${y + 32}q16 10 32 0`}
          className="stroke-rose-light"
          strokeWidth={3}
          fill="none"
          strokeLinecap="round"
        />
      ) : null}
    </g>
  );
}

function OneFingerStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const vs = LANTERNS.map((l) => voicing(l.id));
  const choosing = p.step.kind === 'choose';
  return (
    <div className="flex flex-col gap-2">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={LANTERNS.map((l) => (
          <BridgeLantern
            key={l.id}
            x={l.at[0]}
            y={l.at[1]}
            on={sound.soundingIds.has(l.id)}
            chosen={choice === l.id}
            reducedMotion={reducedMotion}
          />
        ))}
      >
        {LANTERNS.map((l, i) => (
          <Hotspot key={l.id} at={l.at}>
            <button
              type="button"
              className={OBJECT_BUTTON}
              aria-label={`Hear ${vs[i]!.displayName}`}
              aria-pressed={sound.shown.id === l.id && sound.shown.to === null ? true : undefined}
              onClick={() => sound.hear(l.id)}
            />
          </Hotspot>
        ))}
        {/* what changes between neighbouring lanterns, from the domain */}
        <Hotspot at={[204, 352]}>
          <span className={SCENE_CHIP}>{fingerMoveText(vs[0]!, vs[1]!)}</span>
        </Hotspot>
        <Hotspot at={[396, 352]}>
          <span className={SCENE_CHIP}>{fingerMoveText(vs[1]!, vs[2]!)}</span>
        </Hotspot>
      </IslandStage>
      <ul
        aria-label="The three lanterns"
        className="relative mx-auto grid w-full max-w-lg grid-cols-3 gap-1 px-1 text-center"
      >
        {vs.map((v) => (
          <li key={v.id} className="flex flex-col items-center gap-1">
            <span className="font-display text-xl leading-none font-semibold text-ivory">{v.displayName}</span>
            <span className="text-[12px] text-ivory-dim">High E: {fretWord(v, 5)}</span>
            {choosing ? null : (
              <button
                type="button"
                className={SMALL_ACTION}
                aria-label={`Hear only the high E string of ${v.displayName}`}
                onClick={() => sound.hearString(v.id, 5)}
              >
                High E
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- 3 A new color

const FLOWERS = [
  { id: 'am7-open', at: [170, 360] as const, kind: 'bell' },
  { id: 'am-open', at: [300, 352] as const, kind: 'tulip' },
  { id: 'a-open', at: [430, 360] as const, kind: 'open' },
] as const;

function Flower({
  x,
  y,
  kind,
  on,
  chosen,
  reducedMotion,
}: {
  x: number;
  y: number;
  kind: 'bell' | 'tulip' | 'open';
  on: boolean;
  chosen: boolean;
  reducedMotion: boolean;
}) {
  const top = y - 58;
  return (
    <g>
      <SoundGlow x={x} y={top} r={44} on={on} reducedMotion={reducedMotion} />
      {chosen ? <circle cx={x} cy={top} r={30} className="fill-ivory/15" /> : null}
      <path
        d={`M${x} ${y - 4}C${x - 3} ${y - 22} ${x + 3} ${y - 40} ${x} ${top + 10}`}
        className="stroke-[#2f6a62]"
        strokeWidth={3}
        fill="none"
      />
      <path
        d={`M${x} ${y - 20}C${x - 12} ${y - 26} ${x - 20} ${y - 20} ${x - 22} ${y - 12}C${x - 12} ${y - 10} ${x - 4} ${y - 14} ${x} ${y - 20}Z`}
        className="fill-[#4f8c84]"
      />
      <path
        d={`M${x} ${y - 30}C${x + 12} ${y - 36} ${x + 20} ${y - 30} ${x + 22} ${y - 22}C${x + 12} ${y - 20} ${x + 4} ${y - 24} ${x} ${y - 30}Z`}
        className="fill-[#3a7a70]"
      />
      {kind === 'tulip' ? (
        <path
          d={`M${x - 14} ${top - 8}l7 8 7 -12 7 12 7 -8c2 16 -4 26 -14 26s-16 -10 -14 -26Z`}
          className={on ? 'fill-amber' : 'fill-[#e8d6c0]'}
        />
      ) : kind === 'bell' ? (
        <g className={on ? 'fill-amber' : 'fill-[#8cc9d0]'}>
          <path d={`M${x - 16} ${top - 6}q6 -12 12 0q-1 9 -6 10q-5 -1 -6 -10Z`} />
          <path d={`M${x + 4} ${top - 2}q6 -12 12 0q-1 9 -6 10q-5 -1 -6 -10Z`} />
          <path d={`M${x - 6} ${top + 8}q6 -12 12 0q-1 9 -6 10q-5 -1 -6 -10Z`} />
        </g>
      ) : (
        <g transform={`translate(${x} ${top})`}>
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <ellipse
              key={a}
              cx={0}
              cy={-9}
              rx={6}
              ry={11}
              className={on ? 'fill-amber' : a % 120 === 0 ? 'fill-rose-light' : 'fill-rose'}
              transform={`rotate(${a})`}
            />
          ))}
          <circle r={5} className="fill-ivory" />
        </g>
      )}
    </g>
  );
}

function stringsChanged(fromId: string, toId: string): string {
  const t = analyzeTransition(voicing(fromId), voicing(toId));
  return t.changedStrings.map((s) => `${stringName(s)} string`).join(', ');
}

function NewColorStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const am = voicing('am-open');
  const am7 = voicing('am7-open');
  const a = voicing('a-open');
  return (
    <div className="flex flex-col gap-2">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={FLOWERS.map((f) => (
          <Flower
            key={f.id}
            x={f.at[0]}
            y={f.at[1]}
            kind={f.kind}
            on={sound.soundingIds.has(f.id)}
            chosen={choice === f.id}
            reducedMotion={reducedMotion}
          />
        ))}
      >
        {FLOWERS.map((f) => (
          <Hotspot key={f.id} at={[f.at[0], f.at[1] - 52]}>
            <button
              type="button"
              className={OBJECT_BUTTON}
              aria-label={`Hear ${voicing(f.id).displayName}`}
              aria-pressed={sound.shown.id === f.id && sound.shown.to === null ? true : undefined}
              onClick={() => sound.hear(f.id)}
            />
          </Hotspot>
        ))}
      </IslandStage>
      <ul
        aria-label="The garden paths from Am"
        className="relative mx-auto grid w-full max-w-lg grid-cols-2 gap-2 px-1 text-[13px] text-ivory"
      >
        <li className="flex flex-col gap-0.5 rounded-xl border border-brass/25 bg-night/60 p-2">
          <span className="font-display text-lg leading-none font-semibold">Am → Am7</span>
          <span className="text-ivory-dim">
            {fingerMoveText(am, am7)} · {stringsChanged(am.id, am7.id)} · {sharedNotesText(am, am7)}
          </span>
        </li>
        <li className="flex flex-col gap-0.5 rounded-xl border border-brass/25 bg-night/60 p-2">
          <span className="font-display text-lg leading-none font-semibold">Am → A</span>
          <span className="text-ivory-dim">
            {stringsChanged(am.id, a.id)}: {fretWord(am, 4)} → {fretWord(a, 4)} · {fingerMoveText(am, a)}
          </span>
        </li>
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- 4 Home and departure

const HEARTHS = [
  { id: 'em-open', medallion: [160, 228] as const, home: [160, 352] as const },
  { id: 'g-open', medallion: [455, 198] as const, home: [455, 322] as const },
];

function HomeStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const em = voicing('em-open');
  const g = voicing('g-open');
  const t = analyzeTransition(em, g);
  const anchor = t.retained[0];
  return (
    <div className="flex flex-col gap-2">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={
          <g>
            <defs>
              <MarkerHalo id="hearth-halo" />
            </defs>
            {HEARTHS.map((h) => (
              <g key={h.id}>
                <SoundGlow
                  x={h.medallion[0]}
                  y={h.medallion[1]}
                  r={66}
                  on={sound.soundingIds.has(h.id)}
                  reducedMotion={reducedMotion}
                />
                <Medallion
                  x={h.medallion[0]}
                  y={h.medallion[1]}
                  r={38}
                  name={voicing(h.id).displayName}
                  sounding={sound.soundingIds.has(h.id)}
                  chosen={choice === h.id}
                />
                <MarkerObject
                  kind="hearth"
                  status={choice === h.id ? 'completed' : 'not-started'}
                  x={h.home[0] + 30}
                  y={h.home[1]}
                  scale={1.1}
                  haloId="hearth-halo"
                />
              </g>
            ))}
          </g>
        }
      >
        {HEARTHS.map((h) => (
          <Hotspot key={h.id} at={h.medallion}>
            <button
              type="button"
              className={cx(OBJECT_BUTTON, 'size-16')}
              aria-label={`Hear ${voicing(h.id).displayName}`}
              aria-pressed={sound.shown.id === h.id && sound.shown.to === null ? true : undefined}
              onClick={() => sound.hear(h.id)}
            />
          </Hotspot>
        ))}
        <Hotspot at={[312, 382]}>
          <span className={SCENE_CHIP}>{sharedNotesText(em, g)}</span>
        </Hotspot>
      </IslandStage>
      {anchor ? (
        <p className="relative mx-auto max-w-md rounded-xl bg-night/70 px-3 py-1.5 text-center text-[13px] text-ivory">
          On the way between them your {FINGER_NAMES[anchor.finger]} finger ({anchor.finger}) stays on the{' '}
          {stringName(anchor.string)} string; {fingerMoveText(em, g)}.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- 5 Open question

const STARS = [
  { id: 'cmaj7-open', at: [178, 92] as const },
  { id: 'c-open', at: [424, 70] as const },
];
const PIVOT = [300, 268] as const;

function Star({
  x,
  y,
  on,
  aimed,
  chosen,
  reducedMotion,
}: {
  x: number;
  y: number;
  on: boolean;
  aimed: boolean;
  chosen: boolean;
  reducedMotion: boolean;
}) {
  return (
    <g>
      <SoundGlow x={x} y={y} r={44} on={on} reducedMotion={reducedMotion} />
      {aimed ? (
        <circle cx={x} cy={y} r={30} fill="none" className="stroke-ivory/70" strokeWidth={1.4} strokeDasharray="3 4" />
      ) : null}
      {chosen ? <circle cx={x} cy={y} r={36} fill="none" className="stroke-ivory" strokeWidth={2.4} /> : null}
      <path
        d={`M${x} ${y - 22}L${x + 5} ${y - 5}L${x + 22} ${y}L${x + 5} ${y + 5}L${x} ${y + 22}L${x - 5} ${y + 5}L${x - 22} ${y}L${x - 5} ${y - 5}Z`}
        className={on ? 'fill-amber' : 'fill-ivory'}
      />
    </g>
  );
}

function OpenQuestionStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const aimedId = STARS.some((s) => s.id === sound.shown.id) ? sound.shown.id : (choice ?? 'cmaj7-open');
  const aimed = STARS.find((s) => s.id === aimedId) ?? STARS[0]!;
  const angle = (Math.atan2(aimed.at[1] - PIVOT[1], aimed.at[0] - PIVOT[0]) * 180) / Math.PI;
  const v = voicing(aimed.id);
  return (
    <div className="flex flex-col gap-2">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={
          <g>
            {STARS.map((s) => (
              <Star
                key={s.id}
                x={s.at[0]}
                y={s.at[1]}
                on={sound.soundingIds.has(s.id)}
                aimed={s.id === aimed.id}
                chosen={choice === s.id}
                reducedMotion={reducedMotion}
              />
            ))}
            {/* faint sight line from the telescope to the star it is pointed at */}
            <path
              d={`M${PIVOT[0]} ${PIVOT[1]}L${aimed.at[0]} ${aimed.at[1]}`}
              className="stroke-ivory/25"
              strokeWidth={1.2}
              strokeDasharray="2 6"
            />
            <g
              transform={`translate(${PIVOT[0]} ${PIVOT[1]}) rotate(${angle})`}
              className={cx(!reducedMotion && 'lively:transition-transform lively:duration-300')}
              data-telescope={aimed.id}
            >
              <rect x={-12} y={-9} width={84} height={18} rx={4} className="fill-[#b9955a]" />
              <rect x={60} y={-11} width={16} height={22} rx={3} className="fill-brass" />
              <rect x={-12} y={-9} width={84} height={5} rx={2} className="fill-white/25" />
              <circle r={9} className="fill-[#5a4026]" />
            </g>
          </g>
        }
      >
        {STARS.map((s) => (
          <Hotspot key={s.id} at={s.at}>
            <button
              type="button"
              className={OBJECT_BUTTON}
              aria-label={`Hear ${voicing(s.id).displayName}`}
              aria-pressed={sound.shown.id === s.id && sound.shown.to === null ? true : undefined}
              onClick={() => sound.hear(s.id)}
            />
          </Hotspot>
        ))}
        {STARS.map((s) => (
          <Hotspot key={`${s.id}-name`} at={[s.at[0], s.at[1] + 44]}>
            <span className={SCENE_CHIP}>{voicing(s.id).displayName}</span>
          </Hotspot>
        ))}
      </IslandStage>
      <div className="relative mx-auto flex w-full max-w-md items-center justify-between gap-2 rounded-xl border border-brass/25 bg-night/60 p-2 text-[13px] text-ivory">
        <p>
          <span className="text-ivory-dim">Telescope on </span>
          <span className="font-display text-lg font-semibold">{v.displayName}</span>
          <span className="text-ivory-dim"> · B string {fretWord(v, 4)}</span>
        </p>
        <button
          type="button"
          className={SMALL_ACTION}
          aria-label={`Hear only the B string of ${v.displayName}`}
          onClick={() => sound.hearString(v.id, 4)}
        >
          B string
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- 6 Bass motion

/** Bass note name of a shape ("G", "B", "F♯", "E"). */
export function bassName(id: string): string {
  const low = lowestString(voicing(id));
  return low ? displayNoteName(midiNoteName(low.midi).replace(/-?\d+$/, '')) : '';
}

function Stone({
  x,
  y,
  on,
  chosen,
  letter,
  faint,
  reducedMotion,
}: {
  x: number;
  y: number;
  on: boolean;
  chosen: boolean;
  letter: string;
  faint: boolean;
  reducedMotion: boolean;
}) {
  return (
    <g opacity={faint ? 0.75 : 1}>
      <SoundGlow x={x} y={y - 6} r={44} on={on} reducedMotion={reducedMotion} />
      {chosen ? (
        <ellipse cx={x} cy={y - 4} rx={36} ry={24} fill="none" className="stroke-ivory" strokeWidth={2.4} />
      ) : null}
      <path
        d={`M${x - 28} ${y}C${x - 30} ${y - 14} ${x - 18} ${y - 24} ${x - 2} ${y - 25}C${x + 16} ${y - 26} ${x + 28} ${y - 15} ${x + 28} ${y - 4}C${x + 28} ${y + 3} ${x + 16} ${y + 6} ${x} ${y + 6}C${x - 16} ${y + 6} ${x - 27} ${y + 4} ${x - 28} ${y}Z`}
        className={on ? 'fill-[#5e4a2a]' : 'fill-[#3a3654]'}
      />
      <path
        d={`M${x - 20} ${y - 14}C${x - 10} ${y - 22} ${x + 6} ${y - 22} ${x + 16} ${y - 18}`}
        className="stroke-ivory/30"
        fill="none"
      />
      <text
        x={x}
        y={y - 8}
        textAnchor="middle"
        dominantBaseline="central"
        className={cx('font-display font-semibold', on ? 'fill-amber-bright' : 'fill-ivory')}
        style={{ fontSize: 22 }}
      >
        {letter}
      </text>
    </g>
  );
}

function BassStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const dfsId = p.easierBass ? 'dfs-partial' : 'dfs-full';
  const stones = [
    { id: 'g-open', at: [140, 238] as const, faint: false },
    { id: 'gb-open', at: [292, 300] as const, faint: false },
    { id: dfsId, at: [304, 372] as const, faint: true },
    { id: 'em-open', at: [462, 356] as const, faint: false },
  ];
  const at = (i: number) => stones[i]!.at;
  const chosenStone = (id: string) => choice === id || (choice === 'dfs-full' && id === dfsId);
  return (
    <div className="flex flex-col gap-2">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={
          <g>
            {/* upper path G → G/B → Em (solid), lower path G → D/F# → Em (optional, dashed) */}
            <path
              d={`M${at(0)[0]} ${at(0)[1]}Q${220} ${262} ${at(1)[0]} ${at(1)[1]}Q${390} ${300} ${at(3)[0]} ${at(3)[1]}`}
              fill="none"
              className="stroke-ivory/60"
              strokeWidth={2.4}
              strokeDasharray="1 7"
              strokeLinecap="round"
            />
            <path
              d={`M${at(0)[0]} ${at(0)[1]}Q${200} ${350} ${at(2)[0]} ${at(2)[1]}Q${400} ${384} ${at(3)[0]} ${at(3)[1]}`}
              fill="none"
              className="stroke-ivory/40"
              strokeWidth={2}
              strokeDasharray="8 6"
              strokeLinecap="round"
            />
            {stones.map((s) => (
              <Stone
                key={s.at.join()}
                x={s.at[0]}
                y={s.at[1]}
                on={sound.soundingIds.has(s.id)}
                chosen={chosenStone(s.id)}
                letter={bassName(s.id)}
                faint={s.faint}
                reducedMotion={reducedMotion}
              />
            ))}
          </g>
        }
      >
        {stones.map((s) => (
          <Hotspot key={s.at.join()} at={[s.at[0], s.at[1] - 8]}>
            <button
              type="button"
              className={OBJECT_BUTTON}
              aria-label={`Hear ${voicing(s.id).displayName}, lowest note ${bassName(s.id)}${s.id === dfsId ? ' (optional path)' : ''}`}
              aria-pressed={sound.shown.id === s.id && sound.shown.to === null ? true : undefined}
              onClick={() => sound.hear(s.id)}
            />
          </Hotspot>
        ))}
        {stones.map((s) => (
          <Hotspot key={`${s.at.join()}-n`} at={s.id === 'gb-open' ? [s.at[0] + 66, s.at[1] - 10] : [s.at[0], s.at[1] + 26]}>
            <span className={SCENE_CHIP}>{voicing(s.id).displayName}</span>
          </Hotspot>
        ))}
      </IslandStage>
      <div className="relative mx-auto flex w-full max-w-lg flex-col gap-2 px-1">
        <ul aria-label="Hear only the lowest note" className="flex flex-wrap justify-center gap-1.5">
          {stones.map((s) => {
            const low = lowestString(voicing(s.id));
            return low ? (
              <li key={`${s.at.join()}-b`}>
                <button
                  type="button"
                  className={SMALL_ACTION}
                  aria-label={`Hear only the lowest note of ${voicing(s.id).displayName}: ${bassName(s.id)}`}
                  onClick={() => sound.hearString(s.id, low.string)}
                >
                  {bassName(s.id)}
                  <span className="sr-only"> bass</span>
                </button>
              </li>
            ) : null;
          })}
        </ul>
        {p.step.voicingIds.includes('dfs-full') ? (
          <label className="flex min-h-11 items-start gap-2 rounded-xl border border-brass/25 bg-night/60 p-2 text-[13px] text-ivory">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-[#e6b86b]"
              checked={p.easierBass ?? false}
              onChange={(e) => p.onEasierBass?.(e.currentTarget.checked)}
            />
            <span>
              Use the easier three-finger D/F# shape for the optional path.{' '}
              <span className="text-ivory-dim">
                Neither D/F# shape has been checked on a real guitar yet; if one feels awkward, skip it.
              </span>
            </span>
          </label>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- registry

export const LOCATION_STAGES: Readonly<Record<string, (p: StageProps) => ReactElement>> = {
  'd1-first-sound': FirstSoundStage,
  'd2-one-finger': OneFingerStage,
  'd3-new-color': NewColorStage,
  'd4-home-departure': HomeStage,
  'd5-open-question': OpenQuestionStage,
  'd6-bass-motion': BassStage,
};

/** Legend and option labels for a discovery's choose step (the learner's choice; never a quiz). */
export function choiceCopy(exerciseId: string): {
  legend: string;
  label: (id: string) => string;
} {
  switch (exerciseId) {
    case 'd2-one-finger':
      return {
        legend: 'Which lantern would you like to land on?',
        label: (id) => `${voicing(id).displayName} (high E ${fretWord(voicing(id), 5)})`,
      };
    case 'd3-new-color':
      return {
        legend: 'Which new color would you like to keep after Am?',
        label: (id) => voicing(id).displayName,
      };
    case 'd4-home-departure':
      return {
        legend: 'Which feels like home to you?',
        label: (id) => voicing(id).displayName,
      };
    case 'd5-open-question':
      return {
        legend: 'Which would you rather stop on?',
        label: (id) => voicing(id).displayName,
      };
    case 'd6-bass-motion':
      return {
        legend: 'Which bass path do you prefer?',
        label: (id) =>
          `${bassName('g-open')}, ${bassName(id)}, ${bassName('em-open')} (through ${voicing(id).displayName})`,
      };
    default:
      return { legend: 'Your choice', label: (id) => voicing(id).displayName };
  }
}
