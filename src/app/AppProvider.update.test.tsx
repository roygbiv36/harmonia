import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RegisterServiceWorkerOptions } from './pwa';
import { createTestServices, type TestServices } from './testing';

const pwa = vi.hoisted(() => ({
  options: null as RegisterServiceWorkerOptions | null,
  applyServiceWorkerUpdate: vi.fn(async () => undefined),
  reloadPage: vi.fn(),
}));

vi.mock('./pwa', () => ({
  OFFLINE_READY_MESSAGE: 'Harmonia is ready to work offline.',
  shouldSkipRegistration: () => false,
  registerServiceWorker: vi.fn(async (opts: RegisterServiceWorkerOptions) => {
    pwa.options = opts;
    return true;
  }),
  applyServiceWorkerUpdate: pwa.applyServiceWorkerUpdate,
  reloadPage: pwa.reloadPage,
}));

// Imported after the mock so the provider and controller use the fake pwa module.
const { AppProvider, useApp } = await import('./AppProvider');

async function mount(services: TestServices) {
  const wrapper = ({ children }: { children: ReactNode }) => <AppProvider services={services}>{children}</AppProvider>;
  const hook = renderHook(() => useApp(), { wrapper });
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'));
  await waitFor(() => expect(pwa.options).not.toBeNull());
  return hook;
}

beforeEach(() => {
  pwa.options = null;
  pwa.applyServiceWorkerUpdate.mockClear();
  pwa.reloadPage.mockClear();
});

describe('AppProvider app updates (consent-based)', () => {
  it('a waiting update only sets state.update; nothing is applied or reloaded', async () => {
    const services = createTestServices();
    const hook = await mount(services);
    expect(hook.result.current.state.update).toBe('none');
    act(() => pwa.options!.onUpdateReady!());
    expect(hook.result.current.state.update).toBe('ready');
    expect(pwa.applyServiceWorkerUpdate).not.toHaveBeenCalled();
    expect(pwa.reloadPage).not.toHaveBeenCalled();
  });

  it('applyUpdate stops sound, then applies the waiting update', async () => {
    const services = createTestServices();
    const hook = await mount(services);
    await act(() => hook.result.current.actions.enableSound());
    services.audio.holdPlayback = true;
    await act(async () => {
      void hook.result.current.actions.playCurrent();
      await Promise.resolve();
    });
    act(() => pwa.options!.onUpdateReady!());
    services.audio.stop.mockClear();
    act(() => hook.result.current.actions.applyUpdate());
    expect(services.audio.stop).toHaveBeenCalled();
    expect(hook.result.current.state.playing.kind).toBe('none');
    expect(pwa.applyServiceWorkerUpdate).toHaveBeenCalledTimes(1);
    expect(services.audio.stop.mock.invocationCallOrder[0]!).toBeLessThan(
      pwa.applyServiceWorkerUpdate.mock.invocationCallOrder[0]!,
    );
    expect(pwa.reloadPage).not.toHaveBeenCalled();
  });

  it('dismissUpdate hides the notice without applying', async () => {
    const hook = await mount(createTestServices());
    act(() => pwa.options!.onUpdateReady!());
    act(() => hook.result.current.actions.dismissUpdate());
    expect(hook.result.current.state.update).toBe('none');
    expect(pwa.applyServiceWorkerUpdate).not.toHaveBeenCalled();
  });

  it('an update applied in another tab asks to reload; applyUpdate then reloads', async () => {
    const hook = await mount(createTestServices());
    act(() => pwa.options!.onReloadNeeded!());
    expect(hook.result.current.state.update).toBe('reload-needed');
    expect(pwa.reloadPage).not.toHaveBeenCalled();
    act(() => hook.result.current.actions.applyUpdate());
    expect(pwa.reloadPage).toHaveBeenCalledTimes(1);
    expect(pwa.applyServiceWorkerUpdate).not.toHaveBeenCalled();
  });

  it('applyUpdate with no waiting update does nothing', async () => {
    const services = createTestServices();
    const hook = await mount(services);
    services.audio.stop.mockClear();
    act(() => hook.result.current.actions.applyUpdate());
    expect(pwa.applyServiceWorkerUpdate).not.toHaveBeenCalled();
    expect(pwa.reloadPage).not.toHaveBeenCalled();
    expect(services.audio.stop).not.toHaveBeenCalled();
  });
});
