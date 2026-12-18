/**
 * Messages between the listener (main thread) and the ListenerCore worker (coreWorker.ts). L2 measured the
 * in-thread core at ~45 ms per strum analysis (up to ~146 ms long tasks, ~175 ms under a 4× CPU throttle) in
 * Chromium, so the core runs in a dedicated Worker when one is available (docs/redesign/listen/L2-PERFORMANCE.md).
 */
import type { Voicing } from '../../domain/types';
import type { CoreConfig } from './core';
import type { ListenEvent } from './types';
import type { PersonalModel } from './personal/model';

export type CoreCommand =
  | { type: 'init'; sampleRate: number; config?: Partial<CoreConfig> }
  | { type: 'push'; block: Float32Array; t: number }
  | { type: 'expectation'; voicing: Voicing | null }
  | { type: 'candidates'; ids: readonly string[] | null }
  | { type: 'mute-during'; from: number; to: number }
  | { type: 'muted'; muted: boolean }
  | { type: 'tuner'; on: boolean }
  | { type: 'personal'; model: PersonalModel | null }
  | { type: 'reset' };

export type CoreReply = { type: 'event'; event: ListenEvent; tuningCents: number | null } | { type: 'ready' };
