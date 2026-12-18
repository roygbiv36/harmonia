/**
 * Audio contracts (docs/AUDIO.md). The audio layer never depends on React render cycles:
 * all timing is expressed in AudioContext seconds, and UI state is derived from it.
 */

/** Minimal clock abstraction so schedulers can be tested with a fake clock. */
export interface AudioClock {
  /** Current audio time in seconds (AudioContext.currentTime in production). */
  now(): number;
}

/** A single scheduled note in audio time. Muted strings never produce a ScheduledNote. */
export interface ScheduledNote {
  string: number; // 0..5
  midi: number;
  startTime: number; // seconds, audio clock
  duration: number; // seconds
  gain: number; // 0..1 before master volume
  /**
   * Relative strike strength within a strum (src/audio/voice/articulation.ts), multiplied into gain
   * by the output. Energy-normalised per strum (Σ velocity² = strings), so equal loudness holds.
   * Absent = 1 (single notes).
   */
  velocity?: number;
}

export type AudioStatus =
  | 'locked' // no user gesture yet → UI shows "Enable sound"
  | 'ready'
  | 'playing'
  | 'suspended' // interrupted (phone call, tab background); resumable
  | 'unsupported'; // no Web Audio → app still fully usable visually

/** Low-level sound output. Implemented by WebAudioOutput; faked in tests. */
export interface NoteOutput {
  readonly clock: AudioClock;
  /** Schedule a plucked note. Returns a handle that can cancel it if not finished. */
  scheduleNote(note: ScheduledNote): { cancel(): void };
}

/** Beat callback for visual beat indicator; times are audio-clock seconds. */
export interface BeatEvent {
  entryIndex: number; // index into the progression
  beat: number; // 0-based beat within entry
  time: number; // audio time at which the beat sounds
}

export interface StrumOptions {
  /** Stagger between successive strings, seconds; clamped to 0.020–0.035. Default 0.028. */
  stagger?: number;
  /** Duration of each note, seconds. Default 1.6. */
  duration?: number;
  /** Strum direction. Default 'down' = low to high. */
  direction?: 'down' | 'up';
}

export interface ProgressionPlaybackOptions {
  tempo: number; // BPM, clamped to 40–160
  beatsPerEntry?: number[]; // per entry; default 4 each
  loop?: boolean;
}
