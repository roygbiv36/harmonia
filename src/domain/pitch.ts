import type { Fret, Midi, PitchClass, SixTuple, SoundingNote, Tuning, Voicing } from './types';

export const STANDARD_TUNING: Tuning = {
  id: 'standard',
  name: 'Standard (E A D G B E)',
  openMidi: [40, 45, 50, 55, 59, 64],
  stringLabels: ['E', 'A', 'D', 'G', 'B', 'E'],
};

const TUNINGS: Record<string, Tuning> = { [STANDARD_TUNING.id]: STANDARD_TUNING };

export function getTuning(id: string): Tuning {
  const t = TUNINGS[id];
  if (!t) throw new Error(`Unknown tuning: ${id}`);
  return t;
}

/** Non-negative modulo 12 (transposition-safe for negative inputs). */
export function mod12(n: number): PitchClass {
  return ((n % 12) + 12) % 12;
}

export function pitchClassOf(midi: Midi): PitchClass {
  return mod12(midi);
}

/** Sounding notes low → high string order. Muted strings never sound. Duplicates preserved. */
export function soundingNotesFromFrets(frets: SixTuple<Fret>, tuning: Tuning = STANDARD_TUNING): SoundingNote[] {
  const out: SoundingNote[] = [];
  frets.forEach((fret, string) => {
    if (fret === null) return;
    const midi = tuning.openMidi[string]! + fret;
    out.push({ string, fret, midi, pc: mod12(midi) });
  });
  return out;
}

export function soundingNotes(voicing: Pick<Voicing, 'frets' | 'tuningId'>): SoundingNote[] {
  return soundingNotesFromFrets(voicing.frets, getTuning(voicing.tuningId));
}

/** Unique pitch classes, ascending. Used for classification (register ignored). */
export function uniquePitchClasses(notes: readonly SoundingNote[]): PitchClass[] {
  return [...new Set(notes.map((n) => n.pc))].sort((a, b) => a - b);
}

/** Bass = lowest sounding MIDI note (not assumed root). null if all strings muted. */
export function bassNote(notes: readonly SoundingNote[]): SoundingNote | null {
  let lowest: SoundingNote | null = null;
  for (const n of notes) if (!lowest || n.midi < lowest.midi) lowest = n;
  return lowest;
}

/** Equal-tempered frequency, A4 = 440 Hz = MIDI 69. */
export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}
