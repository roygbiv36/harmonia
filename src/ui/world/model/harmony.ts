/** Small pure helpers about what the learner hears (moved from the legacy Explore screen in R3). */
import { identifyVoicing, soundingNotes, voicingSummary } from '../../../domain';
import { displayNoteName } from '../../components/fretboardText';
import type { Voicing } from '../../../domain';

/**
 * Other names the same sounding notes can be heard as, when the domain finds the voicing ambiguous (e.g. Dsus2 is
 * also heard as Asus4/D). Ambiguity is shown, not hidden. Empty for an unambiguous voicing.
 */
export function alsoHeardAs(voicing: Voicing): string[] {
  const id = identifyVoicing(voicing);
  if (id.status !== 'ambiguous') return [];
  const level = id.candidates[0]?.match;
  const symbols = id.candidates.filter((c) => c.match === level).map((c) => c.symbol);
  return [...new Set(symbols)].filter((s) => s !== voicing.displayName);
}

/**
 * The notes two shapes share, spelled as the destination chord spells them, in chord order from its root:
 * Em → Em7 gives ['E', 'G', 'B']. Pitch classes from the domain (soundingNotes), spelling from voicingSummary.
 * Names use plain ASCII accidentals ('F#'); pass them through displayNoteName for ♯/♭ glyphs.
 */
export function keptNoteNames(from: Voicing, to: Voicing): string[] {
  const before = new Set(soundingNotes(from).map((n) => n.pc));
  const names = voicingSummary(to).noteNames;
  const kept: { name: string; step: number }[] = [];
  const seen = new Set<number>();
  for (const n of soundingNotes(to)) {
    if (!before.has(n.pc) || seen.has(n.pc)) continue;
    seen.add(n.pc);
    const name = names[n.string];
    if (name) kept.push({ name, step: (((n.pc - to.rootPc) % 12) + 12) % 12 });
  }
  // In chord order from the destination's root (root, third, fifth, seventh…), as the chord is spelled.
  return kept.sort((a, b) => a.step - b.step).map((k) => k.name);
}

/** "keeps E, G, B" / "keeps D" / "no shared notes" (display spelling with ♯/♭). */
export function keepsPhrase(from: Voicing, to: Voicing): string {
  const names = keptNoteNames(from, to).map(displayNoteName);
  return names.length === 0 ? 'no shared notes' : `keeps ${names.join(', ')}`;
}

/** Strings whose fret (or mute) is identical in both shapes, so they ring exactly as before (Em → Em7: 5). */
export function sameStringCount(from: Voicing, to: Voicing): number {
  return from.frets.reduce<number>((n, f, s) => (f === to.frets[s] ? n + 1 : n), 0);
}

/** "5 strings stay the same" / "1 string stays the same" / "no string stays the same". */
export function sameStringsPhrase(from: Voicing, to: Voicing): string {
  const n = sameStringCount(from, to);
  return n === 0 ? 'no string stays the same' : n === 1 ? '1 string stays the same' : `${n} strings stay the same`;
}
