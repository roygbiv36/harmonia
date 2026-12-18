/**
 * The active personal chord model for this session (docs/adr/0019-personal-model-and-voice.md). The listener reads
 * it when it starts (unless its config sets `personal` explicitly) and follows changes, so training, loading at
 * start-up or deleting the model reaches the running listener without any app-layer wiring. Memory only: storage
 * lives in src/persistence/personal.ts.
 */
import type { PersonalModel } from './model';

let active: PersonalModel | null = null;
const listeners = new Set<(m: PersonalModel | null) => void>();

export function getActivePersonalModel(): PersonalModel | null {
  return active;
}

export function setActivePersonalModel(m: PersonalModel | null): void {
  if (m === active) return;
  active = m;
  for (const fn of [...listeners]) {
    try {
      fn(m);
    } catch {
      // A faulty subscriber must not stop the others.
    }
  }
}

export function onActivePersonalModel(fn: (m: PersonalModel | null) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
