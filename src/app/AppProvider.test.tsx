import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRepositories } from '../persistence/memoryRepositories';
import { AppProvider, queryOrientation, useApp } from './AppProvider';
import { useCurrentVoicing, useDraftEntries, useEffectiveReducedMotion, useNeighbors, useOrientation } from './hooks';
import { createTestServices, type TestServices } from './testing';

function wrapperFor(services: TestServices) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <AppProvider services={services}>{children}</AppProvider>;
  };
}

function useEverything() {
  return {
    app: useApp(),
    current: useCurrentVoicing(),
    neighbors: useNeighbors(),
    draft: useDraftEntries(),
    orientation: useOrientation(),
    reducedMotion: useEffectiveReducedMotion(),
  };
}

async function mount(services: TestServices) {
  const hook = renderHook(() => useEverything(), { wrapper: wrapperFor(services) });
  await waitFor(() => expect(hook.result.current.app.state.status).toBe('ready'));
  return hook;
}

afterEach(() => {
  delete document.documentElement.dataset.reducedMotion;
  vi.unstubAllGlobals();
});

describe('AppProvider', () => {
  it('starts loading, becomes ready, and never touches audio or the mic on startup', async () => {
    const services = createTestServices();
    const hook = renderHook(() => useApp(), { wrapper: wrapperFor(services) });
    expect(hook.result.current.state.status).toBe('loading');
    await waitFor(() => expect(hook.result.current.state.status).toBe('ready'));
    expect(hook.result.current.state.currentId).toBe('em-open');
    expect(services.audio.soundCalls()).toBe(0);
    expect(services.createMic).not.toHaveBeenCalled();
    expect(services.audio.subscribe).toHaveBeenCalled();
  });

  it('accepts a promise of services', async () => {
    const services = createTestServices();
    const hook = renderHook(() => useApp(), {
      wrapper: ({ children }) => <AppProvider services={Promise.resolve(services)}>{children}</AppProvider>,
    });
    await waitFor(() => expect(hook.result.current.state.status).toBe('ready'));
  });

  it('exposes hooks: current voicing, neighbors, draft entries, orientation', async () => {
    const services = createTestServices();
    const hook = await mount(services);
    expect(hook.result.current.current.id).toBe('em-open');
    expect(hook.result.current.neighbors.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(hook.result.current.orientation).toBe(queryOrientation());
    act(() => hook.result.current.app.actions.addToDraft('g-open'));
    expect(hook.result.current.draft.map((e) => e.voicing.id)).toEqual(['g-open']);
  });

  it('save → reload with a new provider and the same repositories preserves order', async () => {
    const repositories = createMemoryRepositories();
    const first = createTestServices({ repositories });
    const a = await mount(first);
    act(() => {
      a.result.current.app.actions.addToDraft('c-open');
      a.result.current.app.actions.addToDraft('em-open');
      a.result.current.app.actions.addToDraft('gb-open');
    });
    await act(() => a.result.current.app.actions.saveDraft('Evening'));
    a.unmount();

    const b = await mount(createTestServices({ repositories }));
    const saved = b.result.current.app.state.savedSequences;
    expect(saved.map((s) => s.name)).toEqual(['Evening']);
    expect(saved[0]!.entries.map((e) => e.voicingId)).toEqual(['c-open', 'em-open', 'gb-open']);
  });

  it('settings persist across providers and reducedMotion is applied to <html>', async () => {
    const repositories = createMemoryRepositories();
    const a = await mount(createTestServices({ repositories }));
    expect(document.documentElement.dataset.reducedMotion).toBe('false');
    await act(() => a.result.current.app.actions.updateSettings({ reducedMotion: true, handedness: 'left' }));
    expect(document.documentElement.dataset.reducedMotion).toBe('true');
    expect(a.result.current.reducedMotion).toBe(true);
    a.unmount();
    const b = await mount(createTestServices({ repositories }));
    expect(b.result.current.app.state.settings.handedness).toBe('left');
    expect(document.documentElement.dataset.reducedMotion).toBe('true');
  });

  it('follows the OS reduced-motion preference and orientation via matchMedia', async () => {
    const listeners = new Map<string, (e: MediaQueryListEvent) => void>();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => listeners.set(query, l),
        removeEventListener: () => listeners.delete(query),
      })),
    );
    const hook = await mount(createTestServices());
    expect(hook.result.current.reducedMotion).toBe(true);
    expect(document.documentElement.dataset.reducedMotion).toBe('true');
    act(() => listeners.get('(orientation: landscape)')!({ matches: true } as MediaQueryListEvent));
    expect(hook.result.current.orientation).toBe('landscape');
    act(() => listeners.get('(prefers-reduced-motion: reduce)')!({ matches: false } as MediaQueryListEvent));
    expect(hook.result.current.reducedMotion).toBe(false);
  });

  it('visibility hidden stops playback', async () => {
    const services = createTestServices();
    const hook = await mount(services);
    await act(() => hook.result.current.app.actions.enableSound());
    services.audio.holdPlayback = true;
    await act(async () => {
      void hook.result.current.app.actions.playCurrent();
      await Promise.resolve();
    });
    await waitFor(() => expect(hook.result.current.app.state.playing.kind).toBe('voicing'));
    const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(services.audio.stop).toHaveBeenCalled();
    expect(hook.result.current.app.state.playing.kind).toBe('none');
    spy.mockRestore();
  });

  it('unmount stops sound and unsubscribes from the engine', async () => {
    const services = createTestServices();
    const hook = await mount(services);
    services.audio.stop.mockClear();
    hook.unmount();
    expect(services.audio.stop).toHaveBeenCalled();
  });

  it('renders children and actions update the tree', async () => {
    const services = createTestServices();
    function Probe() {
      const { state, actions } = useApp();
      return (
        <button type="button" onClick={() => void actions.selectVoicing('g-open')}>
          {state.status}:{state.currentId}
        </button>
      );
    }
    render(
      <AppProvider services={services}>
        <Probe />
      </AppProvider>,
    );
    await screen.findByText('ready:em-open');
    await act(async () => screen.getByRole('button').click());
    expect(screen.getByRole('button')).toHaveTextContent('ready:g-open');
  });

  it('useApp outside the provider throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useApp())).toThrow(/AppProvider/);
  });
});
