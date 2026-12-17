/**
 * Test helper (tests only): renders UI inside a real AppProvider with deterministic fake services and
 * waits until the app has loaded. `app.current` always holds the latest state and actions.
 */
import { render, waitFor } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { expect } from 'vitest';
import { AppProvider, useApp } from '../../app';
import type { AppContextValue } from '../../app';
import { createTestServices } from '../../app/testing';
import type { TestServices } from '../../app/testing';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import type { Repositories } from '../../persistence/types';

export interface RenderWithAppResult extends RenderResult {
  services: TestServices;
  app: { current: AppContextValue };
}

function Probe({ into }: { into: { current: AppContextValue | null } }): null {
  into.current = useApp();
  return null;
}

/** In-memory repositories that report persistent storage (no session-only notice). */
export function persistentRepositories(): Repositories {
  return { ...createMemoryRepositories(), mode: 'persistent' };
}

/** Renders `ui` in an AppProvider (fake audio, in-memory storage) and waits for status 'ready'. */
export async function renderWithApp(ui: ReactElement, services: TestServices = createTestServices()): Promise<RenderWithAppResult> {
  const ref: { current: AppContextValue | null } = { current: null };
  const result = render(
    <AppProvider services={services} registerPwa={false}>
      <Probe into={ref} />
      {ui}
    </AppProvider>,
  );
  await waitFor(() => expect(ref.current?.state.status).toBe('ready'));
  return { ...result, services, app: ref as { current: AppContextValue } };
}
