import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createTestServices } from '../../app/testing';
import { EXERCISES } from '../../catalog';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import { MARKER_LABELS } from '../../practice/progress';
import { renderWithApp } from '../journey/renderWithApp';
import { JourneyScreen } from './JourneyScreen';

function discoveryList() {
  return screen.getByRole('heading', { level: 2, name: 'Discoveries' }).parentElement!.querySelector('ol')!;
}

describe('JourneyScreen', () => {
  it('lists the seven discoveries in order with title, objective, duration and status', async () => {
    await renderWithApp(<JourneyScreen />);
    // The header already shows "Journey": the h1 is for assistive technology only (as in Explore).
    expect(screen.getByRole('heading', { level: 1, name: 'Journey' })).toHaveClass('sr-only');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const items = within(discoveryList()).getAllByRole('listitem');
    expect(items).toHaveLength(7);
    EXERCISES.forEach((e, i) => {
      const item = items[i]!;
      expect(within(item).getByRole('heading', { level: 3 })).toHaveTextContent(`${e.order}. ${e.title}`);
      expect(item).toHaveTextContent(e.objective);
      expect(item).toHaveTextContent('Not started');
    });
    expect(items[0]).toHaveTextContent('About 30–60 seconds');
    expect(items[2]).toHaveTextContent('About 1–2 minutes');
  });

  it('is never locked: every discovery can be opened and prerequisites read as suggestions', async () => {
    await renderWithApp(<JourneyScreen />);
    const items = within(discoveryList()).getAllByRole('listitem');
    for (const item of items) {
      const button = within(item).getByRole('button', { name: /^Open/ });
      expect(button).toBeEnabled();
    }
    expect(document.body).not.toHaveTextContent(/locked/i);
    expect(items[1]).toHaveTextContent('Suggested after: First sound');
    expect(items[6]).toHaveTextContent('Suggested after: One finger changes everything, Home and departure');
    expect(items[0]).not.toHaveTextContent('Suggested after');
  });

  it('opens a later discovery directly, without doing the earlier ones', async () => {
    const user = userEvent.setup();
    const { app } = await renderWithApp(<JourneyScreen />);
    await user.click(screen.getByRole('button', { name: 'Open: Bass motion' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Bass motion' })).toHaveFocus();
    expect(app.current.state.lesson?.id).toBe('d6-bass-motion');
    expect(screen.getByText('Discovery 6 of 7')).toBeInTheDocument();
  });

  it('shows seen and completed status with icon and text, and returns focus after closing', async () => {
    const user = userEvent.setup();
    const repositories = createMemoryRepositories();
    await repositories.progress.completeExercise('d1-first-sound', 1, 'self-report', '2026-01-01T00:00:00.000Z');
    await repositories.progress.recordExerciseSeen('d2-one-finger', 1, '2026-01-01T00:00:00.000Z');
    await renderWithApp(<JourneyScreen />, createTestServices({ repositories }));
    const items = within(discoveryList()).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('✓ Completed');
    expect(within(items[0]!).getByRole('button', { name: 'Open again: First sound' })).toBeInTheDocument();
    expect(items[1]).toHaveTextContent('Seen');
    expect(within(items[1]!).getByRole('button', { name: 'Continue: One finger changes everything' })).toBeInTheDocument();
    expect(screen.getByText('You have completed 1 of 7.')).toBeInTheDocument();

    await user.click(within(items[2]!).getByRole('button', { name: 'Open: A new color' }));
    await user.click(screen.getByRole('button', { name: /All discoveries/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue: A new color' })).toHaveFocus());
  });

  it('leaves out a suggestion that only repeats the first discovery card', async () => {
    await renderWithApp(<JourneyScreen />);
    expect(screen.queryByRole('region', { name: 'Something to try next' })).toBeNull();
    expect(within(discoveryList()).getAllByRole('listitem')[0]).toHaveTextContent('First sound');
  });

  it('suggests the next discovery and lets the learner skip it', async () => {
    const user = userEvent.setup();
    const repositories = createMemoryRepositories();
    await repositories.progress.completeExercise('d1-first-sound', 1, 'self-report', '2026-01-01T00:00:00.000Z');
    const { app } = await renderWithApp(<JourneyScreen />, createTestServices({ repositories }));
    const card = screen.getByRole('region', { name: 'Something to try next' });
    expect(within(card).getByText('Next discovery when you feel like it: One finger changes everything.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Skip suggestion: One finger changes everything' }));
    expect(within(card).getByText('Next discovery when you feel like it: A new color.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Open A new color' }));
    expect(app.current.state.lesson?.id).toBe('d3-new-color');
  });

  it('lets the open discovery widen in landscape', async () => {
    const user = userEvent.setup();
    await renderWithApp(<JourneyScreen />);
    await user.click(screen.getByRole('button', { name: 'Open: Bass motion' }));
    const article = await screen.findByRole('article');
    expect(article.parentElement).toHaveClass('max-w-xl', 'landscape:max-w-4xl');
  });

  it('suggests practising a shape that has felt tricky', async () => {
    const user = userEvent.setup();
    const repositories = createMemoryRepositories();
    await repositories.progress.recordShapeOutcome('g-open', 'try-again', '2026-01-01T00:00:00.000Z');
    await repositories.progress.recordShapeOutcome('g-open', 'try-again', '2026-01-01T00:00:00.000Z');
    const { app } = await renderWithApp(<JourneyScreen />, createTestServices({ repositories }));
    const card = screen.getByRole('region', { name: 'Something to try next' });
    expect(card).toHaveTextContent('G has felt tricky recently');
    await user.click(within(card).getByRole('button', { name: 'Practise G' }));
    expect(app.current.state.practice?.voicingId).toBe('g-open');
  });

  it('shows earned moments warmly, without points', async () => {
    const repositories = createMemoryRepositories();
    await repositories.progress.awardMarker('first-sound', '2026-01-01T00:00:00.000Z');
    await renderWithApp(<JourneyScreen />, createTestServices({ repositories }));
    const section = screen.getByRole('region', { name: 'Moments so far' });
    expect(section).toHaveTextContent(MARKER_LABELS['first-sound'].title);
    expect(section).toHaveTextContent(MARKER_LABELS['first-sound'].description);
    expect(document.body).not.toHaveTextContent(/points|streak|level up/i);
  });

  it('explains moments before any are earned', async () => {
    await renderWithApp(<JourneyScreen />);
    expect(screen.getByRole('region', { name: 'Moments so far' })).toHaveTextContent(/Small moments are noted here/);
  });
});
