/** Pure helpers of Lumen's songbook (no React): saved songs, the song being written, export / import, page order. */
import { IMPORT_MAX_BYTES } from '../../../persistence';
import type { AppState, DraftEntryView } from '../../../app';
import { analyzeTransition } from '../../../domain';
import type { Sequence, SequenceEntry, Voicing } from '../../../domain';

/** Same chords (voicing identity, not just the symbol) and beats, in the same order. */
export function sameEntries(a: readonly SequenceEntry[], b: readonly SequenceEntry[]): boolean {
  return a.length === b.length && a.every((e, i) => e.voicingId === b[i]?.voicingId && e.beats === b[i]?.beats);
}

/**
 * True when loading the saved phrase `targetId` would discard chords the learner has not saved: the draft has chords,
 * they differ from the saved phrase being edited, and they are not already the target's chords.
 */
export function draftAtRisk(
  state: Pick<AppState, 'draft' | 'editingSequenceId' | 'savedSequences'>,
  targetId: string | null,
): boolean {
  const { draft, editingSequenceId, savedSequences } = state;
  if (draft.entries.length === 0) return false;
  const editing = editingSequenceId !== null ? savedSequences.find((s) => s.id === editingSequenceId) : undefined;
  if (editing && sameEntries(editing.entries, draft.entries)) return false;
  const target = targetId !== null ? savedSequences.find((s) => s.id === targetId) : undefined;
  return !(target && sameEntries(target.entries, draft.entries));
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
export { plural };

/** Medium date in the learner's locale ("16 Dec 2026"); '' for an invalid timestamp. */
export function formatUpdated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

/** File name for an export, e.g. "harmonia-phrases-2026-12-16.json". */
export function exportFileName(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `harmonia-phrases-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Starts a download of `text` as a JSON file via a Blob and a temporary object URL. */
export function downloadJson(text: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    // Give the browser a moment to start the download before releasing the URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Human-readable size for messages, in decimal units: "500 KB", "1 MB", "2.5 MB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${Math.round(bytes / 100_000) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** Calm message for a picked file that is too large to be a phrases file (null when the size is fine). */
export function importSizeMessage(size: number, max: number = IMPORT_MAX_BYTES): string | null {
  if (size <= max) return null;
  return `That file is larger than ${formatBytes(max)}, so it is probably not a Harmonia phrases file. Nothing was imported.`;
}

/** Reads a picked file as text (Blob.text where available, FileReader otherwise). */
export function readFileText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

/**
 * Miniature constellation layout of a phrase for its library plate: the chords as stars on a gentle spiral inside a
 * unit box (0..1), in order, so the shape of the path is recognisable at a glance. Deterministic from the voicing ids
 * (the same phrase always draws the same constellation); decorative only.
 */
export function miniConstellation(voicingIds: readonly string[]): { x: number; y: number }[] {
  const n = voicingIds.length;
  if (n === 0) return [];
  let seed = 2166136261;
  for (const id of voicingIds) for (let i = 0; i < id.length; i += 1) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const turn = 0.62 + rand() * 0.25; // fraction of a full turn the path makes
  const start = rand() * Math.PI * 2;
  return voicingIds.map((_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const a = start + t * turn * Math.PI * 2;
    const radius = 0.16 + 0.24 * (n === 1 ? 0 : t) + (rand() - 0.5) * 0.05;
    return {
      x: Math.round((0.5 + Math.cos(a) * radius) * 1000) / 1000,
      y: Math.round((0.5 + Math.sin(a) * radius) * 1000) / 1000,
    };
  });
}

/**
 * A short spoken description of a shape, so a learner using a screen reader can reproduce it without the chord name:
 * "string 5 fret 2 with finger 2, string 4 fret 2 with finger 3; open: strings 6, 3, 2, 1".
 */
export function shapeDescription(voicing: { frets: readonly (number | null)[]; fingers: readonly (number | null)[] }): string {
  const fretted: string[] = [];
  const open: number[] = [];
  const muted: number[] = [];
  voicing.frets.forEach((f, i) => {
    const number = 6 - i;
    if (f === null) muted.push(number);
    else if (f === 0) open.push(number);
    else {
      const finger = voicing.fingers[i];
      fretted.push(`string ${number} fret ${f}${finger ? ` with finger ${finger}` : ''}`);
    }
  });
  const parts = [fretted.join(', ')];
  if (open.length > 0) parts.push(`open: string${open.length === 1 ? '' : 's'} ${open.join(', ')}`);
  if (muted.length > 0) parts.push(`not played: string${muted.length === 1 ? '' : 's'} ${muted.join(', ')}`);
  return parts.filter(Boolean).join('; ');
}

/** Fingers moving between consecutive chords (domain analyzeTransition), one value per gap. */
export function movesBetween(voicings: readonly Voicing[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < voicings.length; i += 1) out.push(analyzeTransition(voicings[i - 1]!, voicings[i]!).movementCount);
  return out;
}

/** "1 finger moves" / "no fingers move" / "3 fingers move". */
export function movesText(moves: number): string {
  return moves === 0 ? 'no fingers move' : moves === 1 ? '1 finger moves' : `${moves} fingers move`;
}

/** Accessible name of one chord of the song being written: symbol, beats, position and the move from the chord before. */
export function entryLabel(entry: DraftEntryView, index: number, count: number, movesFromPrevious: number | null): string {
  const beats = `${entry.beats} beat${entry.beats === 1 ? '' : 's'}`;
  const from = movesFromPrevious === null ? '' : `, ${movesText(movesFromPrevious)} from the chord before`;
  return `${entry.voicing.displayName}, ${beats}, position ${index + 1} of ${count}${from}`;
}

/** The pages of the book, in order: the frontispiece, one page per saved song, the page being written, learned shapes, a copy. */
export type BookPage =
  | { kind: 'title'; key: 'title' }
  | { kind: 'song'; key: string; song: Sequence; number: number }
  | { kind: 'draft'; key: 'draft' }
  | { kind: 'shapes'; key: 'shapes' }
  | { kind: 'copy'; key: 'copy' };

export function bookPages(songs: readonly Sequence[]): BookPage[] {
  return [
    { kind: 'title', key: 'title' },
    ...songs.map((song, i) => ({ kind: 'song' as const, key: `song:${song.id}`, song, number: i + 1 })),
    { kind: 'draft', key: 'draft' },
    { kind: 'shapes', key: 'shapes' },
    { kind: 'copy', key: 'copy' },
  ];
}

/** First page index shown when the book shows `perView` pages at a time (1 on phones, a two-page spread on wide screens). */
export function spreadStart(index: number, perView: 1 | 2): number {
  return perView === 2 ? index - (index % 2) : index;
}

/** The page the guitar acts on in a spread: a song (or the page being written) when one is open, else the first. */
export function activePage(pages: readonly BookPage[], start: number, perView: 1 | 2): number {
  if (perView === 1) return start;
  const left = pages[start];
  const right = pages[start + 1];
  if (left && (left.kind === 'song' || left.kind === 'draft')) return start;
  if (right && (right.kind === 'song' || right.kind === 'draft')) return start + 1;
  return start;
}
