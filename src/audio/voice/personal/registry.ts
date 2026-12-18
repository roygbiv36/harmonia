/**
 * The active own-guitar voice for this session (docs/adr/0019-personal-model-and-voice.md). The engine reads it on
 * every note (AudioEngine's default `personal` dependency), so "Play with my guitar's sound" takes effect without
 * app-layer wiring. Active = a personal bank is loaded AND the player turned it on. Memory only.
 */
import type { PersonalVoiceBank, PersonalVoiceSource } from './bank';

let bank: PersonalVoiceBank | null = null;
let enabled = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* keep notifying */
    }
  }
}

/** The voice the engine should use, or null (Martin samples / synth). */
export function getActivePersonalVoice(): PersonalVoiceSource | null {
  return enabled && bank && bank.size > 0 ? bank : null;
}

export function getPersonalVoiceBank(): PersonalVoiceBank | null {
  return bank;
}

export function isPersonalVoiceEnabled(): boolean {
  return enabled;
}

export function setPersonalVoiceBank(b: PersonalVoiceBank | null): void {
  bank = b;
  emit();
}

export function setPersonalVoiceEnabled(on: boolean): void {
  enabled = on;
  emit();
}

export function onPersonalVoiceChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
