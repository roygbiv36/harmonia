import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { NeighborsView } from '../../app';
import { createTestServices } from '../../app/testing';
import { requireVoicing } from '../../catalog';
import { ExploreWorld } from './ExploreWorld';
import { persistentRepositories, renderWithApp } from './renderWithApp';

// The real catalog always has reachable neighbors for Em, so the empty state is driven by a stubbed hook.
const view: { current: NeighborsView } = { current: { suggestions: [], excluded: [], easier: [] } };

vi.mock('../../app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app')>();
  return { ...actual, useNeighbors: () => view.current };
});

describe('ExploreWorld — no reachable neighbor', () => {
  it('is never a dead end: offers an easier shape and Broaden filters', async () => {
    view.current = {
      suggestions: [],
      excluded: [
        { voicing: requireVoicing('bm7-open'), reasons: ['needs a wide stretch'] },
        { voicing: requireVoicing('dfs-full'), reasons: ['uses four fingers'] },
      ],
      easier: [requireVoicing('g-easy')],
    };
    const repositories = persistentRepositories();
    await repositories.settings.update({ onboardingDone: true });
    const { app } = await renderWithApp(<ExploreWorld destinations={[]} onOpenSettings={() => undefined} />, createTestServices({ repositories }));
    const user = userEvent.setup();
    expect(await screen.findByText(/No reachable neighbor for Em/)).toBeInTheDocument();

    // The shapes the filters hid are listed with the domain's reasons (docs/UX.md empty state).
    await user.click(screen.getByText('Hidden by your filters (2)'));
    const hidden = screen.getByRole('list', { name: 'Hidden by your filters' });
    expect(hidden).toHaveTextContent('Bm7: needs a wide stretch');
    expect(hidden).toHaveTextContent('D/F#: uses four fingers');

    await user.click(screen.getByRole('button', { name: 'Broaden filters' }));
    await waitFor(() => expect(app.current.state.settings.allowStretch).toBe(true));
    expect(app.current.state.settings.maxFingers).toBe(4);

    await user.click(screen.getByRole('button', { name: 'Easier shape: G/D' }));
    await waitFor(() => expect(app.current.state.currentId).toBe('g-easy'));
  });
});
