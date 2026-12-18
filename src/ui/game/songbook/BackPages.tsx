/**
 * The front and back matter of Lumen's songbook: the frontispiece (title, how the guitar turns the pages), the learned
 * shapes (your own reports kept apart from what listening heard and from microphone-detected notes), and "Keep a copy"
 * (export and import JSON).
 */
import { useRef, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { defaultPhraseName, midiNoteName, useApp } from '../../../app';
import type { ImportResult } from '../../../app';
import { VOICINGS, getVoicing } from '../../../catalog';
import type { ShapeProgress } from '../../../persistence/types';
import { cx, displayNoteName } from '../../components';
import { ART_BASE, BRASS_BUTTON, QUIET_BUTTON } from '../../world/classes';
import { Glyph } from '../../world/Glyph';
import { ChordMedallion, MedallionDefs } from './ChordGlyph';
import { downloadJson, exportFileName, importSizeMessage, plural, readFileText, sameEntries } from './model';
import { PAGE_TITLE, RIM, RUNNING_HEAD, Rule, StringGlyph, type SignLetter } from './parts';

const LEGEND: { letter: SignLetter; words: string }[] = [
  { letter: 'A', words: 'previous page' },
  { letter: 'D', words: 'next page' },
  { letter: 'G', words: 'play along with this song' },
  { letter: 'B', words: 'close the book' },
  { letter: 'E', words: 'low E: hear this song' },
  { letter: 'e', words: 'high E: Lumen helps' },
];

export function TitlePage({ headingId, onWrite }: { headingId: string; onWrite: () => void }): ReactElement {
  const { state, actions } = useApp();
  const count = state.savedSequences.length;
  const draftCount = state.draft.entries.length;
  const draftSaved =
    state.editingSequenceId !== null && state.savedSequences.some((s) => s.id === state.editingSequenceId && sameEntries(s.entries, state.draft.entries));
  return (
    <div className="flex flex-col items-center gap-3 text-center" data-testid="songbook-title">
      <img src={`${ART_BASE}songbook-vignette.svg`} alt="" aria-hidden="true" draggable={false} className="mt-1 h-auto w-64 max-w-[85%]" />
      <h2 id={headingId} className={cx(PAGE_TITLE, 'text-[2.1rem] md:text-[2.4rem]')}>
        Lumen’s songbook
      </h2>
      <Rule />
      {count === 0 ? (
        <div className="flex flex-col items-center gap-2" data-testid="songbook-empty">
          <p className="font-display text-xl text-ivory italic">The pages are waiting for their first song.</p>
          <p className="max-w-sm text-sm text-ivory">
            At the Loom, walk a route of three or four stones by playing their chords. The Loom weaves the route into a song
            and it is kept here, to play again.
          </p>
          {draftCount > 0 && !draftSaved ? (
            <button
              type="button"
              className={cx(BRASS_BUTTON, 'h-auto max-w-full flex-col gap-0 rounded-[1.6rem] px-5 py-1.5 whitespace-normal')}
              onClick={() => void actions.saveDraft()}
            >
              <span className="flex items-center gap-1.5">
                <Glyph name="bloom" className="size-5" />
                Keep this song
              </span>{' '}
              <span className="text-sm font-medium break-words">{defaultPhraseName(state.draft.entries)}</span>
            </button>
          ) : (
            <button type="button" className={RIM} onClick={onWrite}>
              <Glyph name="phrase" className="size-5 text-amber" />
              Write one by hand
            </button>
          )}
        </div>
      ) : (
        <p className="max-w-sm text-sm text-ivory">
          {plural(count, 'song')} kept. Turn the page to play one, or play along with your guitar.
        </p>
      )}
      <div className="mt-1 w-full max-w-sm rounded-2xl border border-brass/30 bg-night/50 p-3 text-left">
        <p className="font-display text-lg text-amber-bright">Turn the pages with your guitar</p>
        <p className="text-xs text-ivory-dim">Pluck an open string twice:</p>
        <ul className="mt-1.5 grid grid-cols-1 gap-1.5 min-[380px]:grid-cols-2" aria-label="Guitar gestures in the songbook">
          {LEGEND.map((l) => (
            <li key={l.letter} className="flex items-center gap-2 text-sm text-ivory">
              <StringGlyph letter={l.letter} />
              <span>
                <span className="sr-only">{l.letter === 'E' || l.letter === 'e' ? '' : `${l.letter} string: `}</span>
                {l.words}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------- learned shapes

const CATALOG_ORDER = new Map(VOICINGS.map((v, i) => [v.id, i]));

function byCatalogOrder(a: ShapeProgress, b: ShapeProgress): number {
  return (CATALOG_ORDER.get(a.voicingId) ?? 0) - (CATALOG_ORDER.get(b.voicingId) ?? 0);
}

/** Shapes pressed into the page like medallions: lit (comfortable, your own report) or unlit (tried). */
function ShapeRow({ shapes, label, lit, heard = false }: { shapes: ShapeProgress[]; label: string; lit: boolean; heard?: boolean }): ReactElement {
  const { state, actions } = useApp();
  const mirror = state.settings.handedness === 'left';
  return (
    <ul aria-label={label} className="flex flex-wrap gap-x-3 gap-y-3">
      {shapes.map((s) => {
        const v = getVoicing(s.voicingId);
        if (!v) return null;
        return (
          <li key={s.voicingId} className="flex w-[5.5rem] flex-col items-center gap-1 text-center" data-lit={lit ? 'true' : 'false'}>
            <svg aria-hidden="true" viewBox="0 0 92 92" className="size-[5.25rem]">
              <MedallionDefs />
              {lit ? <circle cx={46} cy={46} r={44} className="fill-amber/15" /> : null}
              <ChordMedallion voicing={v} x={46} y={46} r={36} state={lit ? 'playing' : 'idle'} mirror={mirror} />
              {!lit && !heard ? <circle cx={46} cy={46} r={37} className="fill-night/35" /> : null}
              {heard ? <circle cx={46} cy={46} r={41} fill="none" className="stroke-ivory-dim" strokeWidth={1.2} strokeDasharray="2 3" /> : null}
            </svg>
            {heard ? (
              <span className="flex items-center gap-1 text-xs text-ivory" data-testid="shape-heard">
                <Glyph name="listen" className="size-3.5 text-amber" />
                Heard {plural(s.heardMatches ?? 0, 'time')}
              </span>
            ) : (
              <span className="text-xs text-ivory-dim">Practiced {plural(s.attempts, 'time')}</span>
            )}
            <button
              type="button"
              className={cx(QUIET_BUTTON, 'min-h-11 px-2 text-sm text-amber-bright')}
              aria-label={`Practice ${v.displayName}`}
              aria-haspopup="dialog"
              onClick={() => actions.openPractice({ voicingId: v.id })}
            >
              Practice
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function ShapesPage({ headingId }: { headingId: string }): ReactElement {
  const { state } = useApp();
  const known = state.progress.shapes.filter((s) => getVoicing(s.voicingId) !== undefined);
  const comfortable = known.filter((s) => s.comfortable).sort(byCatalogOrder);
  const tried = known.filter((s) => !s.comfortable && s.attempts > 0).sort(byCatalogOrder);
  const heard = known.filter((s) => (s.heardMatches ?? 0) > 0).sort(byCatalogOrder);
  const notes = state.progress.notes.filter((n) => n.detectedMatches > 0).sort((a, b) => a.midi - b.midi);
  const empty = comfortable.length === 0 && tried.length === 0 && heard.length === 0 && notes.length === 0;

  return (
    <div className="flex flex-col gap-4" data-testid="shapes-page">
      <p className={RUNNING_HEAD}>Learned shapes</p>
      <div className="flex flex-col gap-0.5">
        <h2 id={headingId} className={PAGE_TITLE}>
          Learned shapes
        </h2>
        <p className="text-sm text-ivory-dim">The shapes your hands have practiced, pressed between the pages where you can find them again.</p>
      </div>
      {empty ? (
        <p className="flex items-center gap-2 text-sm text-ivory">
          <Glyph name="practice" className="size-5 shrink-0 text-amber" />
          Shapes appear here after you practice them. Open Practice from the pause menu on any chord.
        </p>
      ) : null}
      {comfortable.length > 0 ? (
        <section aria-labelledby={`${headingId}-comfortable`} className="flex flex-col gap-2" data-evidence="self-report">
          <h3 id={`${headingId}-comfortable`} className="font-display text-xl font-semibold text-amber-bright">
            Comfortable
          </h3>
          <p className="text-sm text-ivory-dim">Shapes you said felt comfortable (your own report).</p>
          <ShapeRow shapes={comfortable} label="Comfortable shapes" lit />
        </section>
      ) : null}
      {tried.length > 0 ? (
        <section aria-labelledby={`${headingId}-tried`} className="flex flex-col gap-2" data-evidence="self-report">
          <h3 id={`${headingId}-tried`} className="font-display text-xl font-semibold text-ivory">
            Tried
          </h3>
          <p className="text-sm text-ivory-dim">Shapes you have practiced. Come back to them whenever you like.</p>
          <ShapeRow shapes={tried} label="Shapes tried" lit={false} />
        </section>
      ) : null}
      {heard.length > 0 ? (
        <section aria-labelledby={`${headingId}-heard`} className="flex flex-col gap-2 border-t border-brass/25 pt-3" data-evidence="detected">
          <h3 id={`${headingId}-heard`} className="font-display text-xl font-semibold text-ivory">
            Heard by listening
          </h3>
          <p className="text-sm text-ivory-dim" data-testid="songbook-heard-note">
            Strums listening matched on your guitar, kept apart from your own reports. Listening is in beta: tested on
            synthetic audio; real-guitar accuracy not yet measured.
          </p>
          <ShapeRow shapes={heard} label="Shapes heard by listening" lit={false} heard />
        </section>
      ) : null}
      {notes.length > 0 ? (
        <section aria-labelledby={`${headingId}-notes`} className="flex flex-col gap-2 border-t border-brass/25 pt-3" data-evidence="detected">
          <h3 id={`${headingId}-notes`} className="font-display text-xl font-semibold text-ivory">
            Notes heard by the microphone
          </h3>
          <p className="text-sm text-ivory-dim">
            Single notes the experimental microphone detected on this device. Kept apart from your own reports; accuracy not
            yet measured.
          </p>
          <ul aria-label="Notes detected by the microphone" className="flex flex-wrap gap-3">
            {notes.map((n) => (
              <li key={n.midi} className="flex flex-col items-center gap-1 text-center">
                <svg aria-hidden="true" viewBox="0 0 48 56" className="h-14 w-12">
                  <path d="M24 2L44 14V42L24 54L4 42V14Z" className="fill-teal/40 stroke-[#9fd3c9]" strokeWidth={1.4} />
                  <path d="M24 2V54M4 14L44 42M44 14L4 42" className="stroke-[#9fd3c9]/40" strokeWidth={0.8} />
                </svg>
                <span className="font-display text-lg leading-none font-semibold text-ivory">{displayNoteName(midiNoteName(n.midi))}</span>
                <span className="text-xs text-ivory-dim">Detected {plural(n.detectedMatches, 'time')}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

// ----------------------------------------------------------------------------- export / import

export function CopyPage({ headingId }: { headingId: string }): ReactElement {
  const { state, actions } = useApp();
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ text: string; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const count = state.savedSequences.length;

  const onExport = (): void => {
    try {
      downloadJson(actions.exportSequences(), exportFileName());
      setStatus({ text: `Saved ${plural(count, 'song')} to a file.`, errors: [] });
    } catch {
      setStatus({ text: 'The file could not be created in this browser.', errors: [] });
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const tooLarge = importSizeMessage(file.size);
    if (tooLarge) {
      input.value = '';
      setStatus({ text: tooLarge, errors: [] });
      return;
    }
    setBusy(true);
    let result: ImportResult;
    try {
      result = await actions.importSequences(await readFileText(file));
    } catch {
      result = { imported: 0, errors: ['The file could not be read.'] };
    } finally {
      input.value = '';
      setBusy(false);
    }
    setStatus({
      text: result.imported > 0 ? `Imported ${plural(result.imported, 'song')}.` : 'Nothing was imported.',
      errors: result.errors,
    });
  };

  return (
    <div className="flex flex-col gap-3" data-testid="copy-page">
      <p className={RUNNING_HEAD}>Keep a copy</p>
      <h2 id={headingId} className={PAGE_TITLE}>
        Keep a copy
      </h2>
      <p className="text-sm text-ivory-dim">
        Save your songs to a file, or bring songs back from one. Files stay on your device; nothing is uploaded.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cx(RIM, 'pl-2.5')} onClick={onExport} disabled={count === 0}>
          <Glyph name="legend" className="size-5 text-amber" />
          Save songs to a file
        </button>
        <button type="button" className={cx(RIM, 'pl-2.5')} onClick={() => fileInput.current?.click()} disabled={busy || state.status === 'loading'}>
          <Glyph name="add" className="size-5 text-amber" />
          Import songs
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          aria-label="Choose a songs file to import"
          className="hidden"
          onChange={(e) => void onFile(e)}
        />
      </div>
      <div role="status" className="flex flex-col gap-1 text-sm text-ivory" data-testid="copy-status">
        {status ? (
          <>
            <p>{status.text}</p>
            {status.errors.length > 0 ? (
              <ul aria-label="Import notes" className="list-disc pl-5 text-ivory-dim">
                {status.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
      <Rule className="mt-4" />
      <p className="text-center font-display text-base text-ivory-dim italic">The end of the book, for now.</p>
    </div>
  );
}
