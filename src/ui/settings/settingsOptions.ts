/** Static option lists and wording for the Settings sheet (pure data, no React). */

/** Pitch classes for the optional home note, C = 0, with both spellings for the black keys. */
export const PITCH_CLASS_OPTIONS: readonly { pc: number; label: string }[] = [
  { pc: 0, label: 'C' },
  { pc: 1, label: 'C♯ / D♭' },
  { pc: 2, label: 'D' },
  { pc: 3, label: 'D♯ / E♭' },
  { pc: 4, label: 'E' },
  { pc: 5, label: 'F' },
  { pc: 6, label: 'F♯ / G♭' },
  { pc: 7, label: 'G' },
  { pc: 8, label: 'G♯ / A♭' },
  { pc: 9, label: 'A' },
  { pc: 10, label: 'A♯ / B♭' },
  { pc: 11, label: 'B' },
];

export type ReducedMotionChoice = 'system' | 'on' | 'off';

/** Settings.reducedMotion (null = follow the system) → radio value. */
export function reducedMotionChoice(value: boolean | null): ReducedMotionChoice {
  if (value === null) return 'system';
  return value ? 'on' : 'off';
}

/** Radio value → Settings.reducedMotion. */
export function reducedMotionValue(choice: ReducedMotionChoice): boolean | null {
  if (choice === 'system') return null;
  return choice === 'on';
}

/** maxFingers when "Allow four-finger shapes" is on / off. */
export const FOUR_FINGERS = 4;
export const DEFAULT_MAX_FINGERS = 3;

/** Volume 0..1 → whole percent 0..100. */
export function volumePercent(volume: number): number {
  if (!Number.isFinite(volume)) return 0;
  return Math.round(Math.min(1, Math.max(0, volume)) * 100);
}
