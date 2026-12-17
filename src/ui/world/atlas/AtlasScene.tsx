import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { useApp } from '../../../app';
import { EXERCISES, getExercise, getVoicing } from '../../../catalog';
import { MARKER_LABELS, journeySummary, suggestPractice } from '../../../practice/progress';
import { cx } from '../../components';
import { ART_BASE, BRASS_BUTTON, DISPLAY_TITLE, GLASS_PANEL, QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import { useElementSize, useMediaQuery } from '../hooks';
import { PaperGrain } from '../SceneBackdrop';
import { SceneTopBar } from '../../shell';
import {
  OPEN_VERB,
  STATUS_TEXT,
  exerciseStatus,
  formatDuration,
  orderedExercises,
  prerequisiteTitles,
  suggestionKey,
  visibleSuggestions,
} from '../discoveries/journeyModel';
import type { ExerciseStatus } from '../discoveries/journeyModel';
import type { PracticeSuggestion } from '../../../practice/progress';
import { ISLANDS, ISLAND_CAP_Y, islandFor, narrowLayout, trailSegments, wideLayout } from './atlasModel';
import type { AtlasLayout, IslandPlacement } from './atlasModel';
import { MarkerHalo, MarkerObject } from './MarkerObject';

/** Desktops and landscape tablets get the wide panorama; phones and portrait tablets a vertical trail. */
export const ATLAS_WIDE_QUERY = '(min-width: 1024px) and (min-height: 600px)';

/** The discovery last opened from the atlas: focus returns to it when the atlas is shown again. */
let lastOpenedId: string | null = null;

/** Test hook: forget the remembered discovery (module state survives between tests). */
export function resetAtlasFocusMemory(): void {
  lastOpenedId = null;
}

/** Small non-colour status cue drawn beside the status words. */
function StatusCue({ status }: { status: ExerciseStatus }): ReactElement {
  return (
    <svg aria-hidden="true" viewBox="-8 -8 16 16" className="size-3.5 shrink-0" data-status-cue={status}>
      {status === 'completed' ? (
        <g>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse
              key={a}
              cx={0}
              cy={-3.6}
              rx={2.4}
              ry={3.6}
              className="fill-ivory"
              transform={`rotate(${a})`}
            />
          ))}
          <circle r={1.8} className="fill-amber" />
        </g>
      ) : status === 'seen' ? (
        <g>
          <circle r={5.5} className="fill-none stroke-ivory" strokeWidth={1.4} />
          <path d="M0 -5.5A5.5 5.5 0 0 1 0 5.5Z" className="fill-ivory" />
        </g>
      ) : (
        <circle r={5.5} className="fill-none stroke-ivory-dim" strokeWidth={1.4} strokeDasharray="2 2" />
      )}
    </svg>
  );
}

/** The far scenery of the atlas: night sky, the panorama of the six regions and the sea of clouds (decorative). */
function AtlasBackdrop({ wide }: { wide: boolean }): ReactElement {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-night">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#07101d_0%,#132440_48%,#2a3552_74%,#0b1424_100%)]" />
      <img
        src={`${ART_BASE}sky.svg`}
        alt=""
        draggable={false}
        className="absolute inset-0 size-full object-cover object-[50%_20%] lively:animate-drift"
      />
      <img
        src={`${ART_BASE}atlas-panorama.svg`}
        alt=""
        draggable={false}
        className={cx(
          'absolute inset-0 size-full',
          wide ? 'object-contain object-center' : 'object-cover object-[50%_60%]',
        )}
      />
      {wide ? (
        // beyond the contained panorama the cloud sea and sky simply continue
        <div className="absolute inset-x-0 bottom-0 h-[22%] bg-[linear-gradient(180deg,transparent,#0f1a2d_70%)]" />
      ) : null}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,transparent_50%,rgb(7_13_24/0.6)_100%)]" />
    </div>
  );
}

interface TrailProps {
  layout: AtlasLayout;
  statuses: ReadonlyMap<string, ExerciseStatus>;
  reducedMotion: boolean;
}

/**
 * The luminous trail of bridges between consecutive places. A bridge leaving a completed place glows softly (ivory,
 * solid, with a halo); the others stay visible as a quiet dashed rope. Nothing on the trail ever blocks a place.
 */
function Trail({ layout, statuses }: TrailProps): ReactElement {
  const segments = useMemo(() => trailSegments(layout), [layout]);
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-visible"
      width={layout.width}
      height={layout.height}
    >
      {segments.map((s) => {
        const lit = statuses.get(s.fromId) === 'completed';
        return (
          <g key={s.fromId} data-trail={s.fromId} data-trail-lit={lit ? 'true' : 'false'}>
            {lit ? (
              <path d={s.d} fill="none" className="stroke-ivory/15" strokeWidth={14} strokeLinecap="round" />
            ) : null}
            <path
              d={s.d}
              fill="none"
              className="stroke-night-deep/70"
              strokeWidth={5}
              strokeLinecap="round"
              transform="translate(1 3)"
            />
            <path
              d={s.d}
              fill="none"
              className={lit ? 'stroke-[#f6e7c8]' : 'stroke-ivory-dim/55'}
              strokeWidth={lit ? 2.6 : 1.8}
              strokeDasharray={lit ? undefined : '6 6'}
              strokeLinecap="round"
            />
            {s.posts.map((p, i) => (
              <g key={i}>
                <path
                  d={`M${p.x} ${p.y}v-7`}
                  className={lit ? 'stroke-[#f6e7c8]/80' : 'stroke-ivory-dim/40'}
                  strokeWidth={1.2}
                />
                {lit && i % 3 === 1 ? <circle cx={p.x} cy={p.y - 9} r={2.4} className="fill-[#fbe9cc]" /> : null}
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** The lit lantern by the suggested place: the atlas's "try next", in the scenery instead of a card. */
export interface SignpostInfo {
  reason: string;
  onSkip: () => void;
}

interface PlaceProps {
  placement: IslandPlacement;
  status: ExerciseStatus;
  suggested: boolean;
  signpost: SignpostInfo | null;
  wide: boolean;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onOpen: () => void;
}

/** One discovery as a place: its island with the marker object, and a caption with title, status words and Open. */
function Place({ placement: p, status, suggested, signpost, wide, buttonRef, onOpen }: PlaceProps): ReactElement {
  const exercise = getExercise(p.exerciseId)!;
  const spec = islandFor(p.exerciseId);
  const haloId = useId();
  const statusId = useId();
  const titleId = useId();
  const verb = OPEN_VERB[status];
  const after = prerequisiteTitles(exercise);
  const caption = (
    <div
      className={cx(
        'flex flex-col gap-1',
        p.caption === 'below'
          ? 'items-center text-center'
          : p.caption === 'beside-left'
            ? 'items-end text-right'
            : 'items-start text-left',
      )}
    >
      <p className="font-display text-sm italic leading-none text-ivory-dim">
        <span className="sr-only">Discovery </span>
        {exercise.order} · {spec.place}
      </p>
      <h2
        id={titleId}
        className={cx(
          DISPLAY_TITLE,
          'text-[1.3rem] leading-tight [text-shadow:0_1px_8px_rgb(7_13_24/0.95)]',
          wide && 'text-[1.2rem]',
        )}
      >
        {exercise.title}
      </h2>
      <p
        id={statusId}
        className={cx(
          'flex flex-wrap items-center gap-x-1.5 text-[13px] font-medium text-ivory [text-shadow:0_1px_6px_rgb(7_13_24)]',
          p.caption === 'beside-left' && 'justify-end',
          p.caption === 'below' && 'justify-center',
        )}
      >
        <StatusCue status={status} />
        <span className="whitespace-nowrap">{STATUS_TEXT[status]}</span>
      </p>
      {signpost ? (
        <p
          className={cx(
            'flex items-center gap-1 text-[13px] text-amber-bright [text-shadow:0_1px_6px_rgb(7_13_24)]',
            p.caption === 'beside-left' && 'justify-end',
            p.caption === 'below' && 'justify-center',
          )}
          data-testid="signpost"
        >
          <LanternGlyph />
          <span className="font-display text-[15px] italic">Lit for you</span>
          <span className="sr-only">. {signpost.reason} Only a suggestion.</span>
          <button
            type="button"
            className="ml-0.5 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-2 text-[13px] font-medium text-ivory underline decoration-brass/60 underline-offset-4 hover:bg-ivory/10"
            aria-label={`Skip suggestion: ${exercise.title}`}
            onClick={signpost.onSkip}
          >
            Skip
          </button>
        </p>
      ) : null}
      <p className="sr-only">
        About {formatDuration(exercise.durationSeconds)}.
        {after.length > 0 ? ` Suggested after: ${after.join(', ')}.` : ''}
      </p>
      <button
        ref={buttonRef}
        type="button"
        data-open={exercise.id}
        aria-label={`${verb}: ${exercise.title}`}
        aria-describedby={statusId}
        onClick={onOpen}
        className={cx(
          signpost
            ? cx(BRASS_BUTTON, 'px-4 text-sm')
            : 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-brass/55 bg-night/70 px-4 text-sm font-semibold text-ivory hover:bg-ivory/10 active:bg-ivory/15',
          'mt-0.5',
        )}
      >
        {verb}
      </button>
    </div>
  );

  const besideWidth =
    p.caption === 'beside-right' || p.caption === 'beside-left' ? undefined : Math.max(180, p.width * 1.1);

  return (
    <li
      className="absolute"
      style={{ left: 0, top: 0, width: '100%', height: 0 }}
      data-place={exercise.id}
      data-status={status}
      aria-labelledby={titleId}
    >
      {/* The island itself is a large pointer target; keyboard and screen readers use the caption's button. */}
      <div
        aria-hidden="true"
        onClick={onOpen}
        className="group absolute cursor-pointer"
        style={{ left: p.left, top: p.top, width: p.width, height: p.height }}
        data-island={exercise.id}
      >
        <img
          src={`${ART_BASE}${spec.art}`}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full drop-shadow-[0_18px_24px_rgb(7_13_24/0.55)] lively:transition-transform lively:duration-300 lively:group-hover:-translate-y-1"
        />
        <svg viewBox="0 0 600 560" className="absolute inset-0 size-full overflow-visible">
          <defs>
            <MarkerHalo id={haloId} />
          </defs>
          <MarkerObject
            kind={spec.marker.kind}
            status={status}
            x={spec.marker.at[0]}
            y={spec.marker.at[1]}
            scale={wide ? 1.7 : 1.45}
            haloId={haloId}
            suggested={suggested}
          />
          {signpost ? <LanternPost x={spec.marker.at[0] + 92} y={ISLAND_CAP_Y} /> : null}
        </svg>
      </div>
      <div
        className="absolute"
        style={
          p.caption === 'below'
            ? {
                left: p.anchor.x - (besideWidth ?? 200) / 2,
                top: p.top + p.height * 0.84,
                width: besideWidth,
              }
            : p.caption === 'beside-right'
              ? {
                  left: p.left + p.width * 0.97,
                  top: p.top + p.height * 0.08,
                  right: 12,
                }
              : {
                  right: `calc(100% - ${p.left + p.width * 0.03}px)`,
                  top: p.top + p.height * 0.08,
                  left: 12,
                }
        }
      >
        {caption}
      </div>
    </li>
  );
}

/** Small lit lantern glyph (decorative) used by the signpost line. */
function LanternGlyph(): ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 24" className="h-6 w-4 shrink-0">
      <circle cx={8} cy={14} r={8} className="fill-amber/25" />
      <path d="M8 1v4" className="stroke-brass" strokeWidth={1.2} />
      <path d="M4.5 7h7l-1 11h-5z" className="fill-amber stroke-brass" strokeWidth={1} />
      <path d="M4 7h8M5 18h6" className="stroke-[#8c6a3a]" strokeWidth={1.4} />
    </svg>
  );
}

/** A lantern hung on a little post beside the suggested place's marker (island artboard coordinates). */
function LanternPost({ x, y }: { x: number; y: number }): ReactElement {
  return (
    <g aria-hidden="true" data-lantern-post="" transform={`translate(${x} ${y})`}>
      <circle cx={18} cy={-70} r={34} className="fill-amber/20 lively:animate-lantern" />
      <path d="M0 0V-96M0 -92H22" className="stroke-[#3a2a1c]" strokeWidth={5} strokeLinecap="round" />
      <path d="M0 0V-96M0 -92H22" className="stroke-[#8c6a3a]" strokeWidth={2} strokeLinecap="round" />
      <path d="M22 -92v8" className="stroke-brass" strokeWidth={1.6} />
      <path d="M11 -84h22l-3 30h-16z" className="fill-amber-bright stroke-[#8c6a3a]" strokeWidth={2} />
      <path d="M10 -84h24M13 -54h18" className="stroke-[#5a4026]" strokeWidth={3} strokeLinecap="round" />
    </g>
  );
}

/**
 * The atlas's one gentle suggestion at a time (practice from recent difficulty, or the next discovery), always
 * skippable. Skipping shows the next one; when nothing is left there is no signpost.
 */
function useSignpost(): { current: PracticeSuggestion | null; skip: () => void } {
  const { state } = useApp();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const { shapes, exercises } = state.progress;
  const current = useMemo(() => {
    // `now` only phrases "last tried N days ago"; it is not used for any rule.
    const all = suggestPractice({ shapes, exercises, now: new Date().toISOString() });
    return visibleSuggestions(all, skipped, exercises)[0] ?? null;
  }, [shapes, exercises, skipped]);
  return {
    current,
    skip: () => {
      if (current) setSkipped((prev) => new Set(prev).add(suggestionKey(current)));
    },
  };
}

/**
 * A shape that felt tricky: a wooden signpost with a lantern at the head of the trail ("Practice Am" / Skip). Words
 * over the scenery, no card.
 */
function ShapeSignpost({ suggestion, onSkip }: { suggestion: PracticeSuggestion; onSkip: () => void }): ReactElement {
  const { actions } = useApp();
  const name = getVoicing(suggestion.id)?.displayName ?? suggestion.id;
  return (
    <div className="flex items-center gap-2" data-testid="shape-signpost">
      <LanternGlyph />
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-ivory [text-shadow:0_1px_6px_rgb(7_13_24)]">
        {suggestion.reason} <span className="text-ivory-dim">Only a suggestion.</span>
      </p>
      <button type="button" className={cx(BRASS_BUTTON, 'px-3 text-sm')} aria-haspopup="dialog" onClick={() => actions.openPractice({ voicingId: suggestion.id })}>
        Practice {name}
      </button>
      <button type="button" className={cx(QUIET_BUTTON, 'text-sm')} aria-label={`Skip suggestion: ${name}`} onClick={onSkip}>
        Skip
      </button>
    </div>
  );
}

/**
 * Moments so far, on request: a small blossom button that opens the list of Moments earned (no points, levels or
 * streaks). It never covers a place's Open button while closed.
 */
function Moments({ className, up = false }: { className?: string; up?: boolean }): ReactElement {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const markers = state.progress.markers.filter((m) => MARKER_LABELS[m.id] !== undefined);
  const panelId = useId();
  return (
    <div className={cx('relative', className)}>
      <button
        type="button"
        className={cx(QUIET_BUTTON, 'border border-brass/40 bg-night/70 text-sm')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <StatusCue status="completed" />
        Moments so far{markers.length > 0 ? ` (${markers.length})` : ''}
      </button>
      <div
        id={panelId}
        hidden={!open}
        className={cx(
          GLASS_PANEL,
          'absolute z-40 mt-1.5 w-[min(22rem,calc(100vw-1.5rem))] p-3',
          up ? 'bottom-full left-0 mb-1.5' : 'top-full left-0',
        )}
      >
        {markers.length === 0 ? (
          <p className="text-[13px] text-ivory-dim">Small moments bloom here when they happen, like your first sound.</p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Moments so far">
            {markers.map((m) => (
              <li key={m.id} className="flex items-start gap-2 text-[13px] text-ivory">
                <StatusCue status="completed" />
                <span>
                  <span className="font-semibold">{MARKER_LABELS[m.id].title}.</span> {MARKER_LABELS[m.id].description}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Journey as an illustrated atlas: seven discoveries as seven floating places, joined by a luminous trail of bridges.
 * Every place is always open (prerequisites are only suggestions). A completed place's marker object wakes (the seed
 * sprouts, the lantern is lit) and the bridge leaving it glows softly; status is also given in words. On phones the
 * atlas is a vertical trail that scrolls; on desktops a wide panorama. The places form a real ordered list with a
 * named Open button each, so the whole atlas works by keyboard and screen reader.
 */
export function AtlasScene(): ReactElement {
  const { state, actions } = useApp();
  const wide = useMediaQuery(ATLAS_WIDE_QUERY);
  const [stageRef, size] = useElementSize<HTMLDivElement>({
    width: 390,
    height: 640,
  });
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const exercises = useMemo(() => orderedExercises(EXERCISES), []);
  const progress = state.progress.exercises;
  const statuses = useMemo(
    () => new Map(exercises.map((e) => [e.id, exerciseStatus(progress, e.id)])),
    [exercises, progress],
  );
  const summary = journeySummary(EXERCISES, progress);
  const layout = useMemo(
    () => (wide ? wideLayout(size.width, size.height) : narrowLayout(size.width)),
    [wide, size.width, size.height],
  );

  // Coming back from a discovery: focus its Open button again.
  useEffect(() => {
    const id = lastOpenedId;
    if (id === null) return;
    lastOpenedId = null;
    const el = buttons.current.get(id);
    el?.focus({ preventScroll: false });
    el?.scrollIntoView?.({ block: 'center' });
  }, []);

  const open = (id: string): void => {
    lastOpenedId = id;
    void actions.openLesson(id);
  };

  const intro =
    summary.completed === 0
      ? 'Nothing to catch up on: start wherever you like.'
      : `You have completed ${summary.completed} of ${summary.total}.`;

  const signpost = useSignpost();
  const suggestedId = signpost.current?.kind === 'exercise' ? signpost.current.id : null;

  // Screen readers hear where the lantern moved after Skip.
  const live = <p className="sr-only" aria-live="polite">{signpost.current ? `Lantern lit: ${signpost.current.reason}` : ''}</p>;

  // One short line over the sky, then the islands themselves (no paragraph, no card).
  const header = (
    <div className={cx('relative z-20 flex flex-col gap-1 px-4 pt-1', wide && 'max-w-2xl')}>
      {/* The top bar shows "Journey" as the location label; the h1 names the scene for assistive technology. */}
      <h1 className="sr-only">Journey</h1>
      {live}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="font-display text-base italic leading-snug text-ivory [text-shadow:0_1px_8px_rgb(7_13_24)]">
          Seven small places. Visit them in any order.
          {summary.completed === 0 ? <span className="sr-only"> {intro}</span> : null}
        </p>
        <button
          type="button"
          className={cx(QUIET_BUTTON, '-mr-2 pl-2 text-sm text-amber')}
          onClick={() => actions.navigate('explore')}
        >
          <Glyph name="phrase" className="size-5" />
          <span className="text-ivory">Explore freely</span>
        </button>
        {wide ? <Moments /> : null}
      </div>
      {summary.completed > 0 ? (
        <p className="text-[13px] text-ivory-dim [text-shadow:0_1px_6px_rgb(7_13_24)]">
          {intro}
        </p>
      ) : null}
      {signpost.current?.kind === 'shape' ? <ShapeSignpost suggestion={signpost.current} onSkip={signpost.skip} /> : null}
    </div>
  );

  const list = (
    <ol aria-label="Seven discoveries" className="absolute inset-0">
      {layout.islands.map((p) => (
        <Place
          key={p.exerciseId}
          placement={p}
          status={statuses.get(p.exerciseId) ?? 'not-started'}
          suggested={suggestedId === p.exerciseId}
          signpost={suggestedId === p.exerciseId && signpost.current ? { reason: signpost.current.reason, onSkip: signpost.skip } : null}
          wide={wide}
          buttonRef={(el) => {
            if (el) buttons.current.set(p.exerciseId, el);
            else buttons.current.delete(p.exerciseId);
          }}
          onOpen={() => open(p.exerciseId)}
        />
      ))}
    </ol>
  );


  return (
    <div
      className="relative isolate h-full min-h-0 overflow-hidden text-ivory"
      data-testid="atlas-scene"
      data-layout={layout.mode}
    >
      <AtlasBackdrop wide={wide} />
      {wide ? (
        <div className="relative flex h-full flex-col">
          <div className="relative z-30">
            <SceneTopBar title="Journey" />
          </div>
          <main className="relative min-h-0 flex-1">
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-4 *:pointer-events-auto">
              {header}
            </div>
            <section aria-label="Atlas of discoveries" className="absolute inset-0">
              <div ref={stageRef} className="absolute inset-0">
                <Trail layout={layout} statuses={statuses} reducedMotion={state.reducedMotion} />
                {list}
              </div>
            </section>
          </main>
        </div>
      ) : (
        <div
          className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain"
          data-testid="atlas-scroll"
          tabIndex={-1}
        >
          <SceneTopBar title="Journey" />
          <main className="flex flex-col">
            {header}
            <section aria-label="Atlas of discoveries" className="relative mt-4 shrink-0">
              <div ref={stageRef} className="relative w-full" style={{ height: layout.height } as CSSProperties}>
                <Trail layout={layout} statuses={statuses} reducedMotion={state.reducedMotion} />
                {list}
              </div>
            </section>
            <Moments className="relative z-20 mx-3 mt-2 mb-[max(env(safe-area-inset-bottom),1rem)]" />
          </main>
        </div>
      )}
      <PaperGrain />
    </div>
  );
}

/** Exposed for tests: the island table in journey order. */
export const ATLAS_ISLANDS = ISLANDS;
