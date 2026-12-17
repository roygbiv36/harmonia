import { describe, expect, it, vi } from 'vitest';
import { OFFLINE_READY_MESSAGE, applyServiceWorkerUpdate, registerServiceWorker, shouldSkipRegistration } from './pwa';

type Handlers = { onNeedRefresh?: () => void; onNeedReload?: () => void; onOfflineReady?: () => void };

function fakeRegister() {
  const handlers: Handlers = {};
  const updateSW = vi.fn(async (_reload?: boolean) => undefined);
  const registerSW = vi.fn((opts: Handlers) => {
    Object.assign(handlers, opts);
    return updateSW;
  });
  return { handlers, updateSW, registerSW };
}

describe('registerServiceWorker', () => {
  it('is skipped in tests (and dev) without registering', async () => {
    expect(shouldSkipRegistration()).toBe(true);
    const { registerSW } = fakeRegister();
    expect(await registerServiceWorker({ registerSW })).toBe(false);
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('always passes onNeedReload so workbox never reloads a tab by itself', async () => {
    const { handlers, registerSW } = fakeRegister();
    await registerServiceWorker({ registerSW, force: true, reload: vi.fn() });
    expect(typeof handlers.onNeedReload).toBe('function');
  });

  it('a waiting update is reported but never applied automatically', async () => {
    const { handlers, updateSW, registerSW } = fakeRegister();
    const onUpdateReady = vi.fn();
    const reload = vi.fn();
    expect(await registerServiceWorker({ registerSW, force: true, onUpdateReady, reload })).toBe(true);
    handlers.onNeedRefresh!();
    handlers.onNeedRefresh!();
    expect(onUpdateReady).toHaveBeenCalledTimes(2);
    expect(updateSW).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('applyServiceWorkerUpdate applies the update; the resulting takeover reloads this tab', async () => {
    const { handlers, updateSW, registerSW } = fakeRegister();
    const reload = vi.fn();
    const onReloadNeeded = vi.fn();
    await registerServiceWorker({ registerSW, force: true, reload, onReloadNeeded });
    handlers.onNeedRefresh!();
    await applyServiceWorkerUpdate();
    expect(updateSW).toHaveBeenCalledTimes(1);
    expect(updateSW).toHaveBeenCalledWith(true);
    handlers.onNeedReload!(); // workbox 'controlling' after skip-waiting
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onReloadNeeded).not.toHaveBeenCalled();
  });

  it('an update applied by another tab does not reload; it asks for consent instead', async () => {
    const { handlers, updateSW, registerSW } = fakeRegister();
    const reload = vi.fn();
    const onReloadNeeded = vi.fn();
    await registerServiceWorker({ registerSW, force: true, reload, onReloadNeeded });
    handlers.onNeedRefresh!();
    handlers.onNeedReload!(); // external 'controlling'
    expect(reload).not.toHaveBeenCalled();
    expect(updateSW).not.toHaveBeenCalled();
    expect(onReloadNeeded).toHaveBeenCalledTimes(1);
  });

  it('a new registration forgets an earlier apply request', async () => {
    const first = fakeRegister();
    await registerServiceWorker({ registerSW: first.registerSW, force: true, reload: vi.fn() });
    await applyServiceWorkerUpdate();
    const second = fakeRegister();
    const reload = vi.fn();
    const onReloadNeeded = vi.fn();
    await registerServiceWorker({ registerSW: second.registerSW, force: true, reload, onReloadNeeded });
    second.handlers.onNeedReload!();
    expect(reload).not.toHaveBeenCalled();
    expect(onReloadNeeded).toHaveBeenCalledTimes(1);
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
