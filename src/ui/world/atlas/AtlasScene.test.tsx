import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useApp } from '../../../app';
import { createTestServices } from '../../../app/testing';
import { EXERCISES } from '../../../catalog';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { DiscoveryScene } from '../discoveries';
import { renderWithApp } from '../renderWithApp';
import { AtlasScene, resetAtlasFocusMemory } from './AtlasScene';
import { ISLANDS, narrowLayout, trailSegments, wideLayout } from './atlasModel';

/** The Journey route as App renders it: the atlas, or the open discovery. */
function JourneyRoute(): ReactElement {
  const { state } = useApp();
  return state.lesson ? <DiscoveryScene /> : <AtlasScene />;
}

const list = () => screen.getByRole('list', { name: 'Seven discoveries' });

afterEach(() => resetAtlasFocusMemory());

describe('AtlasScene', () => {
  it('has an h1 "Journey" and a semantic list of the seven discoveries in order with status in words', async () => {
    await renderWithApp(<AtlasScene />);
    expect(screen.getByRole('heading', { level: 1, name: 'Journey' })).toBeInTheDocument();
    const items = within(list()).getAllByRole('listitem');
    expect(items).toHaveLength(7);
    EXERCISES.forEach((e, i) => {
      const item = items[i]!;
      expect(within(item).getByRole('heading', { level: 2 })).toHaveTextContent(e.title);
      expect(item).toHaveTextContent(ISLANDS[i]!.place);
      expect(item).toHaveTextContent('Not visited yet');
      expect(within(item).getByRole('button', { name: `Open: ${e.title}` })).toBeEnabled();
    });
    expect(screen.getByText(/Nothing to catch up on: start wherever you like\./)).toBeInTheDocument();
  });

  it('is never locked: every discovery opens, prerequisites are only suggestions', async () => {
    await renderWithApp(<AtlasScene />);
    expect(document.body).not.toHaveTextContent(/lock/i);
    for (const button of within(list()).getAllByRole('button')) expect(button).toBeEnabled();
    const items = within(list()).getAllByRole('listitem');
    expect(items[6]).toHaveTextContent('Suggested after: One finger changes everything, Home and departure');
    expect(items[0]).not.toHaveTextContent('Suggested after');
  });

  it('opens a later discovery directly, and focuses its title', async () => {
    const user = userEvent.setup();
    const { app } = await renderWithApp(<JourneyRoute />);
    await user.click(screen.getByRole('button', { name: 'Open: Bass motion' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Bass motion' })).toHaveFocus();
    expect(app.current.state.lesson?.id).toBe('d6-bass-motion');
    expect(screen.getByText(/Discovery 6 of 7/)).toBeInTheDocument();
  });

  it('tapping an island opens it too (pointer target), the island itself is hidden from assistive technology', async () => {
    const user = userEvent.setup();
    const { app, container } = await renderWithApp(<AtlasScene />);
    // (G2: discoveries 3–5 are places in the world now; discovery 2 still opens its scene from the atlas.)
    const island = container.querySelector('[data-island="d2-one-finger"]') as HTMLElement;
    expect(island).toHaveAttribute('aria-hidden', 'true');
    await user.click(island);
    await waitFor(() => expect(app.current.state.lesson?.id).toBe('d2-one-finger'));
  });

  it('shows visited and completed status with words and a non-colour cue, glows completed paths, returns focus', async () => {
    const user = userEvent.setup();
    const repositories = createMemoryRepositories();
    await repositories.progress.completeExercise('d1-first-sound', 1, 'self-report', '2026-01-01T00:00:00.000Z');
    await repositories.progress.recordExerciseSeen('d2-one-finger', 1, '2026-01-01T00:00:00.000Z');
    const { container, app } = await renderWithApp(<JourneyRoute />, createTestServices({ repositories }));
    const items = within(list()).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Completed');
    expect(within(items[0]!).getByRole('button', { name: 'Open again: First sound' })).toBeInTheDocument();
    expect(items[1]).toHaveTextContent('Visited');
    expect(within(items[1]!).getByRole('button', { name: 'Continue: One finger changes everything' })).toBeInTheDocument();
    expect(screen.getByText('You have completed 1 of 7.')).toBeInTheDocument();
    // The seed by the arch has sprouted; the bridge from island 1 to 2 is lit, the rest wait as dashed paths.
    expect(container.querySelector('[data-marker="seed"]')).toHaveAttribute('data-marker-state', 'awake');
    expect(container.querySelectorAll('[data-trail-lit="true"]')).toHaveLength(1);

    await user.click(within(items[1]!).getByRole('button', { name: 'Continue: One finger changes everything' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'One finger changes everything' })).toBeInTheDocument();
    act(() => app.current.actions.closeLesson()); // what the shell's 'Back to Journey' does
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue: One finger changes everything' })).toHaveFocus());
  });

  it('lights a lantern by the suggested place (no card) with Skip, and offers a way back to Explore', async () => {
    const user = userEvent.setup();
    const { app, container } = await renderWithApp(<AtlasScene />);
    expect(screen.queryByRole('region', { name: 'Something to try next' })).toBeNull();
    const items = within(list()).getAllByRole('listitem');
    expect(within(items[0]!).getByTestId('signpost')).toHaveTextContent('Lit for you');
    expect(items[0]).toHaveTextContent('Next discovery when you feel like it: First sound. Only a suggestion.');
    expect(container.querySelector('[data-place="d1-first-sound"] [data-lantern-post]')).not.toBeNull();
    await user.click(within(items[0]!).getByRole('button', { name: 'Skip suggestion: First sound' }));
    expect(within(items[0]!).queryByTestId('signpost')).toBeNull();
    expect(within(items[1]!).getByTestId('signpost')).toBeInTheDocument();
    expect(screen.getByText(/Lantern lit: Next discovery when you feel like it: One finger changes everything/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Explore freely/ }));
    expect(app.current.state.route).toBe('explore');
  });

  it('keeps Moments behind a small disclosure so it never covers a place', async () => {
    const user = userEvent.setup();
    await renderWithApp(<AtlasScene />);
    const toggle = screen.getByRole('button', { name: /Moments so far/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Small moments bloom here/)).toBeVisible();
  });
});

describe('atlas layouts', () => {
  it('narrow: one island per row, alternating, never wider than the screen (320 px)', () => {
    for (const width of [320, 390, 768]) {
      const l = narrowLayout(width);
      expect(l.islands).toHaveLength(7);
      for (const p of l.islands) {
        expect(p.width).toBeLessThanOrEqual(width);
        expect(p.anchor.x).toBeGreaterThan(0);
        expect(p.anchor.x).toBeLessThan(width);
      }
      expect(l.islands[0]!.caption).toBe('beside-right');
      expect(l.islands[1]!.caption).toBe('beside-left');
      const ys = l.islands.map((p) => p.top);
      expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    }
  });

  it('wide: every island inside the stage, walking left to right; six bridges join seven islands', () => {
    const l = wideLayout(1440, 820);
    for (const p of l.islands) {
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left + p.width).toBeLessThanOrEqual(1440);
    }
    const xs = l.islands.map((p) => p.anchor.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(trailSegments(l)).toHaveLength(6);
  });
});
