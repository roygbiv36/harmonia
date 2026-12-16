/**
 * Deterministic test doubles for the audio module (also usable by UI/integration tests).
 * Not exported from the barrel; import from 'src/audio/fakes' in tests only.
 */
import type { AudioClock, NoteOutput, ScheduledNote } from './types';

/** Manually advanced audio clock. */
export class FakeClock implements AudioClock {
  constructor(public time = 0) {}
  now(): number {
    return this.time;
  }
  advance(seconds: number): void {
    this.time += seconds;
  }
}

export interface RecordedNote extends ScheduledNote {
  /** Clock time at which scheduleNote was called. */
  scheduledAt: number;
  cancelled: boolean;
  cancelledAt: number | null;
}

/** Records every scheduled and cancelled note. */
export class FakeOutput implements NoteOutput {
  readonly scheduled: RecordedNote[] = [];
  constructor(readonly clock: AudioClock) {}

  scheduleNote(note: ScheduledNote): { cancel(): void } {
    const rec: RecordedNote = { ...note, scheduledAt: this.clock.now(), cancelled: false, cancelledAt: null };
    this.scheduled.push(rec);
    return {
      cancel: () => {
        if (rec.cancelled) return;
        rec.cancelled = true;
        rec.cancelledAt = this.clock.now();
      },
    };
  }

  get cancelled(): RecordedNote[] {
    return this.scheduled.filter((n) => n.cancelled);
  }

  get live(): RecordedNote[] {
    return this.scheduled.filter((n) => !n.cancelled);
  }
}

/** Fake interval timers fired explicitly by the test (or via FakeAudioRig.advance). */
export class FakeTimers {
  private next = 1;
  readonly active = new Map<number, { fn: () => void; ms: number }>();
  readonly cleared: number[] = [];

  setInterval = (fn: () => void, ms: number): unknown => {
    const id = this.next++;
    this.active.set(id, { fn, ms });
    return id;
  };

  clearInterval = (handle: unknown): void => {
    if (this.active.delete(handle as number)) this.cleared.push(handle as number);
  };

  /** Fire every active interval once. */
  fire(): void {
    for (const { fn } of [...this.active.values()]) fn();
  }

  get count(): number {
    return this.active.size;
  }
}

/** Clock + timers advanced together in tick-sized steps. */
export function advanceRig(clock: FakeClock, timers: FakeTimers, seconds: number, stepSec = 0.025): void {
  const steps = Math.round(seconds / stepSec);
  for (let i = 0; i < steps; i++) {
    clock.advance(stepSec);
    timers.fire();
  }
  const rest = seconds - steps * stepSec;
  if (rest > 1e-9) {
    clock.advance(rest);
    timers.fire();
  }
}
