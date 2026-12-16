import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppProvider, useApp } from '../../app';
import type { NeighborsView } from '../../app';
import { createTestServices } from '../../app/testing';
import { requireVoicing } from '../../catalog';
import { ExploreScreen } from './ExploreScreen';

// The real catalog always has reachable neighbors for Em, so the empty state is driven by a stubbed hook.
const view: { current: NeighborsView } = { current: { suggestions: [], excluded: [], easier: [] } };

vi.mock('../../app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app')>();
  return { ...actual, useNeighbors: () => view.current };
});

function Settings() {
  const { state } = useApp();
  return (
    <p data-testid="filters">
      {state.status} stretch={String(state.settings.allowStretch)} fingers={state.settings.maxFingers}
    </p>
  );
}

async function renderExplore() {
  const services = createTestServices();
  render(
    <AppProvider services={services} registerPwa={false}>
      <Settings />
      <ExploreScreen />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('filters')).toHaveTextContent('ready'));
  return { services, user: userEvent.setup() };
}

describe('ExploreScreen — no reachable neighbor', () => {
  it('offers an easier shape and Broaden filters, listing what was excluded and why', async () => {
    view.current = {
      suggestions: [],
      excluded: [
        { voicing: requireVoicing('bm7-open'), reasons: ['needs a wide stretch'] },
        { voicing: requireVoicing('dfs-full'), reasons: ['uses four fingers'] },
      ],
      easier: [requireVoicing('g-easy')],
    };
    const { user } = await renderExplore();
    const section = screen.getByRole('region', { name: 'Nearby chords' });
    expect(within(section).getByText(/No reachable neighbor for Em/)).toBeInTheDocument();
    const hidden = within(section).getByRole('list');
    expect(hidden).toHaveTextContent('Bm7: needs a wide stretch');
    expect(hidden).toHaveTextContent('uses four fingers');

    await user.click(within(section).getByRole('button', { name: 'Broaden filters' }));
    await waitFor(() => expect(screen.getByTestId('filters')).toHaveTextContent('stretch=true fingers=4'));
    expect(within(section).queryByRole('button', { name: 'Broaden filters' })).not.toBeInTheDocument();

    await user.click(within(section).getByRole('button', { name: 'Easier shape: G/D' }));
    await waitFor(() => expect(document.getElementById('explore-current-chord')).toHaveTextContent('G/D'));
  });
});
