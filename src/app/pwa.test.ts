import { describe, expect, it, vi } from 'vitest';
import type { EngineSnapshot } from '../audio/engine';
import { OFFLINE_READY_MESSAGE, registerServiceWorker, shouldSkipRegistration } from './pwa';

type Handlers = { onNeedRefresh?: () => void; onOfflineReady?: () => void };

function fakeRegister() {
  const handlers: Handlers = {};
  const updateSW = vi.fn(async (_reload?: boolean) => undefined);
  const registerSW = vi.fn((opts: Handlers) => {
    Object.assign(handlers, opts);
    return updateSW;
  });
  return { handlers, updateSW, registerSW };
}

function fakeAudio(playing: boolean) {
  const listeners = new Set<(s: EngineSnapshot) => void>();
  let snap = { status: 'ready', volume: 1, muted: false, playing, paused: false, currentBeat: null } as EngineSnapshot;
  return {
    getSnapshot: () => snap,
    subscribe: (l: (s: EngineSnapshot) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    setPlaying(p: boolean) {
      snap = { ...snap, playing: p };
      for (const l of [...listeners]) l(snap);
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

describe('registerServiceWorker', () => {
  it('is skipped in tests (and dev) without registering', async () => {
    expect(shouldSkipRegistration()).toBe(true);
    const { registerSW } = fakeRegister();
    expect(await registerServiceWorker({ registerSW })).toBe(false);
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('applies an update immediately when nothing is playing', async () => {
    const { handlers, updateSW, registerSW } = fakeRegister();
    const audio = fakeAudio(false);
    expect(await registerServiceWorker({ registerSW, audio, force: true })).toBe(true);
    handlers.onNeedRefresh!();
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('waits until playback stops before applying an update', async () => {
    const { handlers, updateSW, registerSW } = fakeRegister();
    const audio = fakeAudio(true);
    const onNeedRefresh = vi.fn();
    await registerServiceWorker({ registerSW, audio, force: true, onNeedRefresh });
    handlers.onNeedRefresh!();
    handlers.onNeedRefresh!(); // duplicate notification while waiting
    expect(onNeedRefresh).toHaveBeenCalledTimes(2);
    expect(updateSW).not.toHaveBeenCalled();
    audio.setPlaying(true);
    expect(updateSW).not.toHaveBeenCalled();
    audio.setPlaying(false);
    expect(updateSW).toHaveBeenCalledTimes(1);
    expect(updateSW).toHaveBeenCalledWith(true);
    expect(audio.listenerCount).toBe(0);
  });

  it('announces offline-ready once', async () => {
    const { handlers, registerSW } = fakeRegister();
    const onOfflineReady = vi.fn();
    await registerServiceWorker({ registerSW, force: true, onOfflineReady });
    handlers.onOfflineReady!();
    handlers.onOfflineReady!();
    expect(onOfflineReady).toHaveBeenCalledTimes(1);
    expect(onOfflineReady).toHaveBeenCalledWith(OFFLINE_READY_MESSAGE);
  });
});
