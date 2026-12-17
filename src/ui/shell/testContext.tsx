/** Test helper: renders shell pieces against a hand-built AppState and spy actions (tests only). */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { AppContext, createInitialAppState } from '../../app';
import type { AppActions, AppState } from '../../app';

/** Every action is a vi.fn(), created on first access. */
export function spyActions(): AppActions & Record<string, ReturnType<typeof vi.fn>> {
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  return new Proxy(fns, {
    get: (target, key: string) => (target[key] ??= vi.fn()),
  }) as AppActions & Record<string, ReturnType<typeof vi.fn>>;
}

/** A ready state (audio unlocked, persistent storage) with the given overrides. */
export function readyState(patch: Partial<AppState> = {}): AppState {
  const base = createInitialAppState();
  return {
    ...base,
    status: 'ready',
    storageMode: 'persistent',
    audio: { ...base.audio, status: 'ready' },
    ...patch,
  };
}

export function renderWithState(ui: ReactElement, state: AppState, actions = spyActions()) {
  const view = render(<AppContext.Provider value={{ state, actions }}>{ui}</AppContext.Provider>);
  return { ...view, actions };
}
