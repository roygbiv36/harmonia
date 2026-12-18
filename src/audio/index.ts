/**
 * Audio module barrel (docs/AUDIO.md, docs/ARCHITECTURE.md "Audio").
 * The microphone adapter lives in ./mic and is imported from there directly.
 */
export * from './types';
export * from './strum';
export * from './synth';
export * from './scheduler';
export * from './engine';

import { AudioEngine } from './engine';

let engine: AudioEngine | null = null;

/**
 * The app-wide AudioEngine, created lazily on first call. Construction never creates an
 * AudioContext — call `unlock()` from a user gesture before playing.
 */
export function getAudioEngine(): AudioEngine {
  if (!engine) engine = new AudioEngine();
  return engine;
}

/** Test helper: dispose and forget the singleton. */
export function resetAudioEngineForTests(): void {
  engine?.dispose();
  engine = null;
}
export * from './voice';
