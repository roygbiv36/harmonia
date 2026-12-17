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
import { ISLANDS, islandFor, narrowLayout, trailSegments, wideLayout } from './atlasModel';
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
              className="fill-rose-light"
              transform={`rotate(${a})`}
            />
          ))}
          <circle r={1.6} className="fill-ivory" />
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

interface PlaceProps {
  placement: IslandPlacement;
  status: ExerciseStatus;
  suggested: boolean;
  wide: boolean;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onOpen: () => void;
}

/** One discovery as a place: its island with the marker object, and a caption with title, status words and Open. */
function Place({ placement: p, status, suggested, wide, buttonRef, onOpen }: PlaceProps): ReactElement {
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
      <h3
        id={titleId}
        className={cx(
          DISPLAY_TITLE,
          'text-[1.3rem] leading-tight [text-shadow:0_1px_8px_rgb(7_13_24/0.95)]',
          wide && 'text-[1.2rem]',
        )}
      >
        {exercise.title}
      </h3>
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
        {suggested && status !== 'completed' ? (
          <span className="whitespace-nowrap text-ivory-dim">· suggested next</span>
        ) : null}
      </p>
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
          suggested && status !== 'completed'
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
                  top: p.top + p.height * 0.3,
                  right: 12,
                }
              : {
                  right: `calc(100% - ${p.left + p.width * 0.03}px)`,
                  top: p.top + p.height * 0.3,
                  left: 12,
                }
        }
      >
        {caption}
      </div>
    </li>
  );
}

/**
 * "Something to try next": one gentle suggestion at a time (practice from recent difficulty, or the next discovery),
 * always skippable. Skipping shows the next one; when nothing is left the panel goes away.
 */
function TryNext({ onOpen, className }: { onOpen: (id: string) => void; className?: string }): ReactElement | null {
  const { state, actions } = useApp();
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const { shapes, exercises } = state.progress;
  const suggestion = useMemo(() => {
    // `now` only phrases "last tried N days ago"; it is not used for any rule.
    const all = suggestPractice({
      shapes,
      exercises,
      now: new Date().toISOString(),
    });
    return visibleSuggestions(all, skipped, exercises)[0] ?? null;
  }, [shapes, exercises, skipped]);
  const headingId = useId();
  if (!suggestion) return null;
  const title =
    suggestion.kind === 'exercise'
      ? (getExercise(suggestion.id)?.title ?? suggestion.id)
      : (getVoicing(suggestion.id)?.displayName ?? suggestion.id);
  return (
    <section
      aria-labelledby={headingId}
      className={cx(GLASS_PANEL, 'flex flex-col gap-2 p-3', className)}
      data-testid="try-next"
    >
      <h2 id={headingId} className="font-display text-base italic leading-none text-ivory-dim">
        Something to try next
      </h2>
      <p aria-live="polite" className="text-sm text-ivory">
        {suggestion.reason} <span className="text-ivory-dim">Only a suggestion.</span>
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {suggestion.kind === 'exercise' ? (
          <button type="button" className={cx(BRASS_BUTTON, 'text-sm')} onClick={() => onOpen(suggestion.id)}>
            Open {title}
          </button>
        ) : (
          <button
            type="button"
            className={cx(BRASS_BUTTON, 'text-sm')}
            aria-haspopup="dialog"
            onClick={() => actions.openPractice({ voicingId: suggestion.id })}
          >
            Practise {title}
          </button>
        )}
        <button
          type="button"
          className={cx(QUIET_BUTTON, 'text-sm')}
          aria-label={`Skip suggestion: ${title}`}
          onClick={() => setSkipped((prev) => new Set(prev).add(suggestionKey(suggestion)))}
        >
          Skip
        </button>
      </div>
    </section>
  );
}

/** Moments so far: the discovery markers earned, as small blossoms with words (no points, levels or streaks). */
function Moments({ className }: { className?: string }): ReactElement {
  const { state } = useApp();
  const markers = state.progress.markers.filter((m) => MARKER_LABELS[m.id] !== undefined);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cx('flex flex-col gap-1.5', className)}>
      <h2 id={headingId} className="font-display text-base italic leading-none text-ivory-dim">
        Moments so far
      </h2>
      {markers.length === 0 ? (
        <p className="text-[13px] text-ivory-dim">Small moments bloom here when they happen, like your first sound.</p>
      ) : (
        <ul className="flex flex-col gap-1">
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
    </section>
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

  const header = (
    <header className={cx('relative z-20 flex flex-col gap-1 px-4 pt-1', wide && 'max-w-md')}>
      {/* The top bar shows "Journey" as the location label; the h1 names the scene for assistive technology. */}
      <h1 className="sr-only">Journey</h1>
      <p className="font-display text-lg italic leading-snug text-ivory [text-shadow:0_1px_8px_rgb(7_13_24)]">
        Seven small discoveries, each a minute or two. Visit them in any order.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className="text-[13px] text-ivory-dim [text-shadow:0_1px_6px_rgb(7_13_24)]">{intro}</p>
        <button
          type="button"
          className={cx(QUIET_BUTTON, '-mr-2 pl-2 text-sm text-amber')}
          onClick={() => actions.navigate('explore')}
        >
          <Glyph name="phrase" className="size-5" />
          <span className="text-ivory">Explore freely</span>
        </button>
      </div>
    </header>
  );

  const list = (
    <ol aria-label="Seven discoveries" className="absolute inset-0">
      {layout.islands.map((p) => (
        <Place
          key={p.exerciseId}
          placement={p}
          status={statuses.get(p.exerciseId) ?? 'not-started'}
          suggested={summary.nextId === p.exerciseId}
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
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex items-start justify-between gap-4 *:pointer-events-auto">
            {header}
          </div>
          <section aria-label="Atlas of discoveries" className="relative min-h-0 flex-1">
            <div ref={stageRef} className="absolute inset-0">
              <Trail layout={layout} statuses={statuses} reducedMotion={state.reducedMotion} />
              {list}
            </div>
          </section>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-4 p-4 *:pointer-events-auto">
            <Moments className={cx(GLASS_PANEL, 'max-w-sm p-3')} />
            <TryNext onOpen={open} className="max-w-sm" />
          </div>
        </div>
      ) : (
        <div
          className="relative flex h-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain"
          data-testid="atlas-scroll"
        >
          <SceneTopBar title="Journey" />
          {header}
          <TryNext onOpen={open} className="relative z-20 mx-3 mt-3" />
          <section aria-label="Atlas of discoveries" className="relative mt-10 shrink-0">
            <div ref={stageRef} className="relative w-full" style={{ height: layout.height } as CSSProperties}>
              <Trail layout={layout} statuses={statuses} reducedMotion={state.reducedMotion} />
              {list}
            </div>
          </section>
          <Moments
            className={cx(GLASS_PANEL, 'relative z-20 mx-3 mt-2 mb-[max(env(safe-area-inset-bottom),1rem)] p-3')}
          />
        </div>
      )}
      <PaperGrain />
    </div>
  );
}

/** Exposed for tests: the island table in journey order. */
export const ATLAS_ISLANDS = ISLANDS;
