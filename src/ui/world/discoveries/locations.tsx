/**
 * The seven discovery locations (R3a, polished in R4). Each renders its island up close with React-drawn musical
 * objects: the listening arch's lyre and Em orb, three lanterns on a bridge (Dsus2, D, Dsus4), a garden of three
 * flowers (Am, Am7, A), two hearths (Em, G), an observatory's two stars (Cmaj7, C), floating bass stones (G, G/B,
 * D/F#, Em) and the phrase loom. The objects themselves are the controls: every object is a real button whose
 * visible name is part of its accessible name, and every fact on it (fret, finger moves, kept notes, bass note,
 * stone height) comes from the domain. Anchor points mirror ISLAND_ANCHORS in scripts/art/journey-art.mjs.
 */
import type { CSSProperties, ReactElement } from 'react';
import { midiNoteName } from '../../../app';
import type { Exercise, LessonStep } from '../../../catalog';
import { analyzeTransition } from '../../../domain';
import { cx } from '../../components';
import { FINGER_NAMES, displayNoteName, stringName } from '../../components/fretboardText';
import type { IslandSpec } from '../atlas/atlasModel';
import { MarkerHalo, MarkerObject } from '../atlas/MarkerObject';
import { Glyph } from '../Glyph';
import { keepsPhrase } from '../model';
import { bassStoneY, fingerMoveText, fretWord, lowestString } from './journeyModel';
import { bassId } from './listenModel';
import {
  CHIP_ACTION,
  HeardRing,
  Hotspot,
  IslandStage,
  OBJECT_BUTTON,
  ObjectButton,
  ObjectColumn,
  SCENE_CHIP,
  SoundGlow,
  voicing,
} from './stage';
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

/** Spoken name of an open string that starts with its visible name: "low E, string 6, thickest", "A, string 5". */
export function openStringSpoken(index: number): string {
  const extra = index === 0 ? ', thickest' : index === 5 ? ', thinnest' : '';
  return `${stringName(index)}, string ${6 - index}${extra}`;
}

/** The shape is shown alone on the neck (used to mark the object that is "on the neck"). */
const onNeck = (sound: DiscoverySound, id: string) => sound.shown.id === id && sound.shown.to === null;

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
  const lyreHeard = (s: number) => sound.heardIds.has(`open-${s}`);
  const emOn = sound.soundingIds.has(em.id);
  const emHeard = sound.heardIds.has(em.id);
  const xs = OPEN_STRINGS.map((s) => 262 + s * 15.2);
  return (
    <div className="flex w-full flex-col items-center gap-2">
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
                      lyreOn(s) ? 'stroke-amber' : lyreHeard(s) ? 'stroke-ivory' : 'stroke-string',
                      lyreOn(s) && !reducedMotion && 'lively:animate-string-vibrate',
                    )}
                    data-heard={lyreHeard(s) ? 'true' : undefined}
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
                <HeardRing x={300} y={278} r={46} on={emHeard && !emOn} />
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
              aria-label={emHeard ? 'Hear Em, heard on your guitar' : 'Hear Em'}
              data-heard={emHeard ? 'true' : undefined}
              aria-pressed={onNeck(sound, em.id) ? true : undefined}
              onClick={() => sound.hear(em.id)}
            />
          </Hotspot>
        )}
      </IslandStage>
      {openStep || p.stepIndex === 3 ? (
        <div role="group" aria-label="Hear the open strings" className="relative mx-auto w-full max-w-md px-1">
          {/* the lyre's six strings, playable: each string is drawn at its own thickness and is its own button */}
          <ol className="grid grid-cols-6 gap-1 rounded-2xl border border-brass/35 bg-night/75 px-1 pt-1 pb-1.5">
            {OPEN_STRINGS.map((s) => (
              <li key={s} className="min-w-0">
                <button
                  type="button"
                  aria-label={`Hear ${openStringSpoken(s)}${lyreHeard(s) ? ', heard on your guitar' : ''}`}
                  data-heard={lyreHeard(s) ? 'true' : undefined}
                  onClick={() => sound.hearOpenString(s)}
                  className={cx(
                    'flex h-20 w-full flex-col items-center justify-between rounded-xl pt-1 pb-0.5',
                    lyreOn(s)
                      ? 'bg-amber/15 text-amber-bright'
                      : lyreHeard(s)
                        ? 'bg-ivory/12 text-ivory ring-1 ring-ivory/60'
                        : 'text-ivory hover:bg-ivory/10',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      'block h-12 rounded-full',
                      lyreOn(s) ? 'bg-amber' : lyreHeard(s) ? 'bg-ivory' : 'bg-string',
                      lyreOn(s) && !reducedMotion && 'lively:animate-string-vibrate',
                    )}
                    style={{ width: 4 - s * 0.5, '--vibrate-x': 1, '--vibrate-y': 0 } as CSSProperties}
                  />
                  <span className="text-[13px] leading-none font-semibold whitespace-nowrap">{stringName(s)}</span>
                </button>
              </li>
            ))}
          </ol>
          <p aria-hidden="true" className="mt-1 flex justify-between px-1 text-[11px] text-ivory-dim">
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
/** Lanterns are drawn larger than the hooks they hang from suggest, so they are easy to touch on a phone. */
const LANTERN_SCALE = 1.3;
/** Where a scaled lantern's body is centered (it hangs from its hook at y - 30). */
const lanternCenter = (at: readonly [number, number]): [number, number] => [at[0], at[1] - 30 + 32 * LANTERN_SCALE];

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
    <g transform={`translate(${x} ${y - 30}) scale(${LANTERN_SCALE}) translate(${-x} ${-(y - 30)})`}>
      <SoundGlow x={x} y={y + 2} r={46} on={on} reducedMotion={reducedMotion} />
      {chosen ? (
        <circle cx={x} cy={y + 2} r={30} fill="none" className="stroke-ivory" strokeWidth={2.4} />
      ) : null}
      <path d={`M${x} ${y - 30}v8`} className="stroke-[#2a1e16]" strokeWidth={1.4} />
      <path d={`M${x - 13} ${y - 22}h26l-4 -6h-18Z`} className="fill-[#2a1e16]" />
      <path
        d={`M${x - 13} ${y - 20}q-5 22 0 42h26q5 -20 0 -42Z`}
        className={on ? 'fill-amber' : chosen ? 'fill-[#f6e7c8]' : 'fill-[#c49a5c]'}
      />
      <path
        d={`M${x - 5} ${y - 19}v40M${x + 5} ${y - 19}v40`}
        className={on || chosen ? 'stroke-[#b98a45]' : 'stroke-[#6e5030]'}
        strokeWidth={1.4}
      />
      <path d={`M${x - 12} ${y + 22}h24l-3 6h-18Z`} className="fill-[#2a1e16]" />
    </g>
  );
}

function OneFingerStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const vs = LANTERNS.map((l) => voicing(l.id));
  const choosing = p.step.kind === 'choose';
  const c = LANTERNS.map((l) => lanternCenter(l.at));
  return (
    <IslandStage
      spec={spec}
      style={p.stageStyle}
      overlay={
        <g>
          {/* arcs between neighboring lanterns carry what changes between them */}
          {[0, 1].map((i) => (
            <path
              key={i}
              d={`M${LANTERNS[i]!.at[0]} ${LANTERNS[i]!.at[1] - 34}Q${(LANTERNS[i]!.at[0] + LANTERNS[i + 1]!.at[0]) / 2} ${180} ${LANTERNS[i + 1]!.at[0]} ${LANTERNS[i + 1]!.at[1] - 34}`}
              fill="none"
              className="stroke-ivory/45"
              strokeWidth={1.4}
              strokeDasharray="2 5"
              strokeLinecap="round"
            />
          ))}
          {LANTERNS.map((l) => (
            <g key={l.id}>
              <HeardRing
                x={lanternCenter(l.at)[0]}
                y={lanternCenter(l.at)[1]}
                r={40}
                on={sound.heardIds.has(l.id) && !sound.soundingIds.has(l.id)}
              />
              <BridgeLantern
                x={l.at[0]}
                y={l.at[1]}
                on={sound.soundingIds.has(l.id)}
                chosen={choice === l.id}
                reducedMotion={reducedMotion}
              />
            </g>
          ))}
        </g>
      }
    >
      {/* what changes between neighboring lanterns, from the domain */}
      {[0, 1].map((i) => (
        <Hotspot key={i} at={[i === 0 ? 222 : 378, 200]}>
          <span className={SCENE_CHIP}>
            <span className="sr-only">
              {vs[i]!.displayName} to {vs[i + 1]!.displayName}:{' '}
            </span>
            {fingerMoveText(vs[i]!, vs[i + 1]!)}
          </span>
        </Hotspot>
      ))}
      {LANTERNS.map((l, i) => {
        const v = vs[i]!;
        const fret = fretWord(v, 5);
        return (
          <ObjectColumn key={l.id} at={c[i]!}>
            <ObjectButton
              name={v.displayName}
              before="Hear "
              after={`, high E ${fret}`}
              pressed={onNeck(sound, l.id)}
              chosen={choice === l.id}
              sounding={sound.soundingIds.has(l.id)}
              heard={sound.heardIds.has(l.id)}
              onClick={() => sound.hear(l.id)}
            />
            {choosing ? null : (
              <button
                type="button"
                className={CHIP_ACTION}
                aria-label={`Hear only the high E string of ${v.displayName}: ${fret}`}
                onClick={() => sound.hearString(v.id, 5)}
              >
                <span>
                  <Glyph name="sound-on" className="size-3.5 text-amber" />
                  {fret}
                </span>
              </button>
            )}
          </ObjectColumn>
        );
      })}
    </IslandStage>
  );
}

// ---------------------------------------------------------------------------------------------- 3 A new color

const FLOWERS = [
  { id: 'am7-open', at: [170, 360] as const, kind: 'bell' },
  { id: 'am-open', at: [300, 352] as const, kind: 'tulip' },
  { id: 'a-open', at: [430, 360] as const, kind: 'open' },
] as const;
const FLOWER_SCALE = 1.3;
/** Center of a scaled flower's head (the flower grows from its base point). */
const flowerHead = (at: readonly [number, number]): [number, number] => [at[0], at[1] - 58 * FLOWER_SCALE];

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
    <g transform={`translate(${x} ${y}) scale(${FLOWER_SCALE}) translate(${-x} ${-y})`}>
      <SoundGlow x={x} y={top} r={44} on={on} reducedMotion={reducedMotion} />
      {chosen ? <circle cx={x} cy={top} r={30} fill="none" className="stroke-ivory" strokeWidth={2.2} /> : null}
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
              className={on ? 'fill-amber' : a % 120 === 0 ? 'fill-[#f2dcae]' : 'fill-[#d9b46f]'}
              transform={`rotate(${a})`}
            />
          ))}
          <circle r={5} className="fill-[#5a4026]" />
        </g>
      )}
    </g>
  );
}

function NewColorStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const am = voicing('am-open');
  const pairs = [
    { from: am, to: voicing('am7-open'), x: 235 },
    { from: am, to: voicing('a-open'), x: 365 },
  ];
  return (
    <IslandStage
      spec={spec}
      style={p.stageStyle}
      overlay={FLOWERS.map((f) => (
        <g key={f.id}>
          <HeardRing
            x={flowerHead(f.at)[0]}
            y={flowerHead(f.at)[1]}
            r={42}
            on={sound.heardIds.has(f.id) && !sound.soundingIds.has(f.id)}
          />
          <Flower
            x={f.at[0]}
            y={f.at[1]}
            kind={f.kind}
            on={sound.soundingIds.has(f.id)}
            chosen={choice === f.id}
            reducedMotion={reducedMotion}
          />
        </g>
      ))}
    >
      {/* the garden paths from Am, each with its finger count (from the domain) */}
      {pairs.map((pr) => (
        <Hotspot key={pr.to.id} at={[pr.x, 410]}>
          <span className={SCENE_CHIP}>
            <span className="sr-only">
              {pr.from.displayName} to {pr.to.displayName}:{' '}
            </span>
            {fingerMoveText(pr.from, pr.to)}
          </span>
        </Hotspot>
      ))}
      {FLOWERS.map((f) => (
        <ObjectColumn key={f.id} at={flowerHead(f.at)}>
          <ObjectButton
            name={voicing(f.id).displayName}
            before="Hear "
            pressed={onNeck(sound, f.id)}
            chosen={choice === f.id}
            sounding={sound.soundingIds.has(f.id)}
            heard={sound.heardIds.has(f.id)}
            onClick={() => sound.hear(f.id)}
          />
        </ObjectColumn>
      ))}
    </IslandStage>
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
  const anchor = analyzeTransition(em, g).retained[0];
  return (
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
              <HeardRing
                x={h.medallion[0]}
                y={h.medallion[1]}
                r={52}
                on={sound.heardIds.has(h.id) && !sound.soundingIds.has(h.id)}
              />
              <Medallion
                x={h.medallion[0]}
                y={h.medallion[1]}
                r={42}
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
            aria-label={`Hear ${voicing(h.id).displayName}${sound.heardIds.has(h.id) ? ', heard on your guitar' : ''}`}
            aria-pressed={onNeck(sound, h.id) ? true : undefined}
            data-heard={sound.heardIds.has(h.id) ? 'true' : undefined}
            onClick={() => sound.hear(h.id)}
          />
        </Hotspot>
      ))}
      <Hotspot at={[306, 268]} className="pointer-events-none flex flex-col items-center gap-1">
        <span className={SCENE_CHIP}>
          <span className="sr-only">Em and G: </span>
          {keepsPhrase(em, g)}
        </span>
        {anchor ? (
          <span className={cx(SCENE_CHIP, 'max-w-[10.5rem] rounded-xl! text-center whitespace-normal!')}>
            {FINGER_NAMES[anchor.finger].replace(/^./, (ch) => ch.toUpperCase())} finger ({anchor.finger}) stays on the{' '}
            {stringName(anchor.string)} string
          </span>
        ) : null}
      </Hotspot>
    </IslandStage>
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
        d={`M${x} ${y - 24}L${x + 5.5} ${y - 5.5}L${x + 24} ${y}L${x + 5.5} ${y + 5.5}L${x} ${y + 24}L${x - 5.5} ${y + 5.5}L${x - 24} ${y}L${x - 5.5} ${y - 5.5}Z`}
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
    <IslandStage
      spec={spec}
      style={p.stageStyle}
      overlay={
        <g>
          {STARS.map((s) => (
            <g key={s.id}>
              <HeardRing
                x={s.at[0]}
                y={s.at[1]}
                r={40}
                on={sound.heardIds.has(s.id) && !sound.soundingIds.has(s.id)}
              />
              <Star
                x={s.at[0]}
                y={s.at[1]}
                on={sound.soundingIds.has(s.id)}
                aimed={s.id === aimed.id}
                chosen={choice === s.id}
                reducedMotion={reducedMotion}
              />
            </g>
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
        <ObjectColumn key={s.id} at={s.at}>
          <ObjectButton
            name={voicing(s.id).displayName}
            before="Hear "
            pressed={onNeck(sound, s.id)}
            chosen={choice === s.id}
            sounding={sound.soundingIds.has(s.id)}
            heard={sound.heardIds.has(s.id)}
            onClick={() => sound.hear(s.id)}
          />
        </ObjectColumn>
      ))}
      {/* the telescope's reading: the one string that differs, playable on its own */}
      <Hotspot at={[300, 412]}>
        <button
          type="button"
          className={CHIP_ACTION}
          aria-label={`Hear only the B string: ${fretWord(v, 4)} (${v.displayName})`}
          onClick={() => sound.hearString(v.id, 4)}
        >
          <span>
            <Glyph name="sound-on" className="size-3.5 text-amber" />
            B string: {fretWord(v, 4)}
          </span>
        </button>
      </Hotspot>
    </IslandStage>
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
    <g opacity={faint ? 0.8 : 1}>
      {/* a soft shadow under the floating stone */}
      <ellipse cx={x} cy={y + 16} rx={22} ry={4} className="fill-night-deep/50" />
      <SoundGlow x={x} y={y - 6} r={44} on={on} reducedMotion={reducedMotion} />
      {chosen ? (
        <ellipse cx={x} cy={y - 8} rx={38} ry={26} fill="none" className="stroke-ivory" strokeWidth={2.4} />
      ) : null}
      <path
        d={`M${x - 28} ${y}C${x - 30} ${y - 14} ${x - 18} ${y - 24} ${x - 2} ${y - 25}C${x + 16} ${y - 26} ${x + 28} ${y - 15} ${x + 28} ${y - 4}C${x + 28} ${y + 3} ${x + 16} ${y + 6} ${x} ${y + 6}C${x - 16} ${y + 6} ${x - 27} ${y + 4} ${x - 28} ${y}Z`}
        className={on ? 'fill-[#5e4a2a]' : 'fill-[#4a4570]'}
      />
      <path
        d={`M${x - 28} ${y}C${x - 30} ${y - 14} ${x - 18} ${y - 24} ${x - 2} ${y - 25}C${x + 16} ${y - 26} ${x + 28} ${y - 15} ${x + 28} ${y - 4}`}
        fill="none"
        className={on ? 'stroke-amber' : 'stroke-[#c3b4e6]/70'}
        strokeWidth={1.4}
      />
      <text
        x={x}
        y={y - 9}
        textAnchor="middle"
        dominantBaseline="central"
        className={cx('font-display font-semibold', on ? 'fill-amber-bright' : 'fill-ivory')}
        style={{ fontSize: 26 }}
      >
        {letter}
      </text>
    </g>
  );
}

/** Where each stone floats: across in playing order, up by the pitch of its lowest note (bassStoneY). */
export function bassStones(dfsId: string): { id: string; x: number; y: number; optional: boolean }[] {
  return [
    { id: 'g-open', x: 150, optional: false },
    { id: 'gb-open', x: 286, optional: false },
    { id: dfsId, x: 322, optional: true },
    { id: 'em-open', x: 455, optional: false },
  ].map((s) => ({ ...s, y: bassStoneY(voicing(s.id)) }));
}

function BassStage(p: StageProps): ReactElement {
  const { sound, spec, reducedMotion, choice } = p;
  const dfsId = p.easierBass ? 'dfs-partial' : 'dfs-full';
  const stones = bassStones(dfsId);
  const [g, gb, dfs, em] = stones as [(typeof stones)[0], (typeof stones)[0], (typeof stones)[0], (typeof stones)[0]];
  const chosenStone = (id: string) => choice === id || (choice === 'dfs-full' && id === dfsId);
  const top = (s: { x: number; y: number }) => `${s.x} ${s.y - 10}`;
  // A stone is lit by ear when its chord was strummed or its lowest note plucked on the learner's guitar.
  const stoneHeard = (id: string) => sound.heardIds.has(id) || sound.heardIds.has(bassId(id));
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <IslandStage
        spec={spec}
        style={p.stageStyle}
        overlay={
          <g>
            {/* upper path G → G/B → Em (dotted), lower path G → D/F# → Em (optional, dashed) */}
            <path
              d={`M${top(g)}L${top(gb)}L${top(em)}`}
              fill="none"
              className="stroke-ivory/60"
              strokeWidth={2.4}
              strokeDasharray="1 7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={`M${top(g)}L${top(dfs)}L${top(em)}`}
              fill="none"
              className="stroke-ivory/45"
              strokeWidth={2}
              strokeDasharray="8 6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {stones.map((s) => (
              <g key={s.x}>
                <HeardRing x={s.x} y={s.y - 8} r={36} on={stoneHeard(s.id) && !sound.soundingIds.has(s.id)} />
                <Stone
                  x={s.x}
                  y={s.y}
                  on={sound.soundingIds.has(s.id)}
                  chosen={chosenStone(s.id)}
                  letter={bassName(s.id)}
                  faint={s.optional}
                  reducedMotion={reducedMotion}
                />
              </g>
            ))}
          </g>
        }
      >
        {/* the stone itself sounds its lowest note; the name under it sounds the whole chord */}
        {stones.map((s) => {
          const v = voicing(s.id);
          const low = lowestString(v);
          const side = s.id === 'gb-open';
          return (
            <div key={s.x}>
              <Hotspot at={[s.x, s.y - 9]}>
                <button
                  type="button"
                  className={cx(OBJECT_BUTTON, 'size-12')}
                  aria-label={`Hear only the lowest note of ${v.displayName}: ${bassName(s.id)}${sound.heardIds.has(bassId(s.id)) ? ', heard on your guitar' : ''}`}
                  data-heard={stoneHeard(s.id) ? 'true' : undefined}
                  disabled={!low}
                  onClick={() => (low ? sound.hearString(s.id, low.string) : undefined)}
                />
              </Hotspot>
              <Hotspot at={side ? [s.x - 78, s.y - 9] : [s.x, s.y + 34]}>
                <button
                  type="button"
                  className={CHIP_ACTION}
                  aria-label={`Hear ${v.displayName}, lowest note ${bassName(s.id)}${s.optional ? ' (optional path)' : ''}${sound.heardIds.has(s.id) ? ', heard on your guitar' : ''}`}
                  aria-pressed={onNeck(sound, s.id) ? true : undefined}
                  onClick={() => sound.hear(s.id)}
                >
                  <span
                    className={cx(
                      'font-display text-[16px] leading-tight',
                      sound.soundingIds.has(s.id) && 'border-amber! text-amber-bright',
                      chosenStone(s.id) && 'border-ivory!',
                    )}
                  >
                    {v.displayName}
                  </span>
                </button>
              </Hotspot>
            </div>
          );
        })}
        <Hotspot at={[300, 446]}>
          <span className={cx(SCENE_CHIP, 'text-ivory-dim')}>Higher stone, higher note</span>
        </Hotspot>
      </IslandStage>
      {p.step.voicingIds.includes('dfs-full') ? (
        <label className="relative mx-auto flex min-h-11 w-full max-w-lg items-start gap-2 rounded-xl border border-brass/25 bg-night/70 p-2 text-[13px] text-ivory">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-[#e6b86b]"
            checked={p.easierBass ?? false}
            onChange={(e) => p.onEasierBass?.(e.currentTarget.checked)}
          />
          <span>
            Use the easier shape. <span className="text-ivory-dim">{voicing('dfs-partial').description}</span>{' '}
            <span className="text-ivory-dim">
              Neither D/F# shape has been checked on a real guitar yet; if one feels awkward, skip it.
            </span>
          </span>
        </label>
      ) : null}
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
