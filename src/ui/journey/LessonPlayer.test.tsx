import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeAudioEngine, createTestServices } from '../../app/testing';
import { getExercise } from '../../catalog';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import { JourneyScreen } from '../screens/JourneyScreen';
import { LessonPlayer } from './LessonPlayer';
import { renderWithApp } from './renderWithApp';

async function openLesson(id: string, services = createTestServices({ audio: new FakeAudioEngine('ready') })) {
  const result = await renderWithApp(<JourneyScreen />, services);
  await act(() => result.app.current.actions.openLesson(id));
  return result;
}

const next = () => screen.getByRole('button', { name: /^Next/ });
const back = () => screen.getByRole('button', { name: /Back$/ });
/** The fake engine receives catalog voicings; read their id. */
const idOf = (v: unknown): string | undefined => (v as { id?: string } | undefined)?.id;

const stepHeading = () => screen.getByRole('heading', { level: 2, name: /^Step \d+ of \d+/ });

describe('LessonPlayer', () => {
  it('renders nothing when no lesson is open', async () => {
    const { container } = await renderWithApp(<LessonPlayer />);
    expect(container.querySelector('article')).toBeNull();
  });

  it('steps through a discovery with Back / Next and "Step x of n"', async () => {
    const user = userEvent.setup();
    const { app } = await openLesson('d2-one-finger');
    const ex = getExercise('d2-one-finger')!;
    expect(screen.getByRole('heading', { level: 1, name: 'One finger changes everything' })).toHaveFocus();
    expect(stepHeading()).toHaveTextContent(`Step 1 of ${ex.steps.length}`);
    expect(screen.getByText(ex.steps[0]!.prompt)).toBeInTheDocument();
    expect(back()).toBeDisabled();

    await user.click(next());
    expect(app.current.state.lesson?.stepIndex).toBe(1);
    expect(stepHeading()).toHaveTextContent(`Step 2 of ${ex.steps.length}`);
    expect(stepHeading()).toHaveFocus();
    expect(screen.getByText(ex.steps[1]!.prompt)).toBeInTheDocument();

    await user.click(back());
    expect(stepHeading()).toHaveTextContent('Step 1 of');
  });

  it('shows the diagrams of a step with previous highlighting, focus string, Hear and Compare', async () => {
    const user = userEvent.setup();
    const { services } = await openLesson('d2-one-finger');
    await user.click(next()); // compare Dsus2 → D
    const shapes = screen.getByRole('list', { name: 'Shapes in this step' });
    expect(within(shapes).getByRole('img', { name: 'Dsus2 chord diagram' })).toBeInTheDocument();
    expect(within(shapes).getByRole('img', { name: 'D chord diagram, changes from Dsus2 highlighted' })).toBeInTheDocument();
    expect(within(shapes).getAllByText(/Focus: string 1, high E/)).toHaveLength(2);
    expect(within(shapes).getByText(/sounds F sharp — new/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Hear Dsus2/ }));
    expect(services.audio.playVoicing).toHaveBeenCalledTimes(1);
    expect(idOf(services.audio.playVoicing.mock.calls[0]?.[0])).toBe('dsus2-open');

    await user.click(screen.getByRole('button', { name: 'Compare Dsus2 and D' }));
    expect(services.audio.compare).toHaveBeenCalledTimes(1);
    const [a, b] = services.audio.compare.mock.calls[0]!;
    expect([idOf(a), idOf(b)]).toEqual(['dsus2-open', 'd-open']);
  });

  it('offers "Enable sound" while audio is locked', async () => {
    const user = userEvent.setup();
    const { services } = await openLesson('d1-first-sound', createTestServices());
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    expect(services.audio.unlock).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Enable sound' })).toBeNull());
  });

  it('lesson 1 open-strings step offers each open string', async () => {
    const user = userEvent.setup();
    const { services } = await openLesson('d1-first-sound');
    const group = screen.getByRole('group', { name: 'Hear the open strings' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons).toHaveLength(6);
    expect(buttons[0]).toHaveAccessibleName('Hear open string 6, low E');
    expect(buttons[5]).toHaveAccessibleName('Hear open string 1, high E');
    await user.click(buttons[1]!);
    expect(services.audio.playNote).toHaveBeenCalledWith(45);
  });

  it('imitate steps offer practice and a manual "I played it"', async () => {
    const user = userEvent.setup();
    const { app } = await openLesson('d1-first-sound');
    await act(async () => app.current.actions.lessonGoTo(2));
    await user.click(screen.getByRole('button', { name: 'I played it' }));
    expect(screen.getByRole('button', { name: /Played/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Noted. Move on whenever you are ready.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Practise this shape' }));
    expect(app.current.state.practice).toMatchObject({ voicingId: 'em-open', fromVoicingId: null });
  });

  it('multi-shape imitate steps practise each change as a transition, and easier shapes are offered', async () => {
    const user = userEvent.setup();
    const { app } = await openLesson('d4-home-departure');
    await act(async () => app.current.actions.lessonGoTo(2));
    expect(screen.getByText(/an easier shape is available/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Practise Em to G' }));
    expect(app.current.state.practice).toMatchObject({ voicingId: 'g-open', fromVoicingId: 'em-open' });
    await act(async () => app.current.actions.closePractice());
    await user.click(screen.getByRole('button', { name: 'Practise easier shape G/D' }));
    expect(app.current.state.practice?.voicingId).toBe('g-easy');
  });

  it('choose step offers radio choices with no wrong answer, and Finish needs a choice', async () => {
    const user = userEvent.setup();
    const { app, services } = await openLesson('d4-home-departure');
    const ex = getExercise('d4-home-departure')!;
    await act(async () => app.current.actions.lessonGoTo(ex.steps.length - 1));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByText('Make your choice first. Any answer is fine.')).toBeInTheDocument();
    expect(app.current.state.progress.exercises.find((p) => p.exerciseId === ex.id)?.completedAt ?? null).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Go to step 4' }));
    const group = screen.getByRole('group', { name: 'Which feels like home to you?' });
    expect(within(group).getByText('There is no wrong answer.')).toBeInTheDocument();
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).value)).toEqual(['em-open', 'g-open']);
    await user.click(within(group).getByRole('radio', { name: /G/ }));
    expect(app.current.state.lesson?.choice).toBe('g-open');
    expect(screen.getByText('You chose G. Any answer completes this discovery.')).toBeInTheDocument();
    expect(services.audio.playVoicing).not.toHaveBeenCalled(); // choosing never plays by itself

    await user.click(next());
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByText('Discovery complete: Home and departure.')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '✓ Completed')).toBeInTheDocument();
  });

  it('completion is idempotent and a completed discovery shows "Completed" on revisit and can be redone', async () => {
    const user = userEvent.setup();
    const repositories = createMemoryRepositories();
    const services = createTestServices({ repositories, audio: new FakeAudioEngine('ready') });
    const { app } = await openLesson('d5-open-question', services);
    const ex = getExercise('d5-open-question')!;
    await act(async () => app.current.actions.lessonGoTo(ex.steps.length - 1));
    expect(screen.getByText(/To finish:/).parentElement).toHaveTextContent(ex.completionEvidence);
    await user.click(screen.getByRole('button', { name: 'Got it, finish' }));
    await screen.findByText('Discovery complete: Open question.');
    const first = (await repositories.progress.getExercise(ex.id))?.completedAt;
    expect(first).toBe('2026-01-01T00:00:00.000Z');

    services.tick(60_000);
    await user.click(screen.getByRole('button', { name: 'Got it, finish' }));
    expect((await repositories.progress.getExercise(ex.id))?.completedAt).toBe(first);

    await user.click(screen.getByRole('button', { name: 'Back to all discoveries' }));
    await user.click(screen.getByRole('button', { name: 'Open again: Open question' }));
    expect(screen.getByText(/You completed this discovery/)).toBeInTheDocument();
    expect(stepHeading()).toHaveTextContent('Step 1 of');
    expect(next()).toBeEnabled();

    await act(async () => app.current.actions.lessonGoTo(ex.steps.length - 1));
    await user.click(screen.getByRole('button', { name: 'Got it, finish' }));
    await user.click(await screen.findByRole('button', { name: 'Go through it again' }));
    expect(app.current.state.lesson?.stepIndex).toBe(0);
  });

  it('lesson 7 builds, saves, varies and replays a phrase; saving 3 shapes completes it', async () => {
    const user = userEvent.setup();
    const { app, services } = await openLesson('d7-make-a-phrase');
    await user.click(next()); // pick
    expect(screen.getByText('Add 3 or 4 shapes to make a phrase.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add Em' }));
    await user.click(screen.getByRole('button', { name: 'Add Cmaj7' }));
    expect(screen.getByText('Add 1 more shape to make a phrase of 3.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all shapes' }));
    await user.click(within(screen.getByRole('list', { name: 'All shapes' })).getByRole('button', { name: 'Add Am' }));
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'cmaj7-open', 'am-open']);
    expect(screen.getByText('Your phrase: 3 shapes')).toBeInTheDocument();

    await user.click(next()); // save
    await user.click(screen.getByRole('button', { name: /Play phrase/ }));
    expect(services.audio.playProgression).toHaveBeenCalledTimes(1);
    await user.type(screen.getByLabelText('Name (optional)'), 'Evening');
    await user.click(screen.getByRole('button', { name: 'Save phrase' }));
    expect(await screen.findByText(/Saved as “Evening”\. This discovery is complete\./)).toBeInTheDocument();
    expect(app.current.state.savedSequences).toHaveLength(1);
    expect(app.current.state.progress.exercises.find((p) => p.exerciseId === 'd7-make-a-phrase')?.completedAt).not.toBeNull();

    await user.click(next()); // vary
    expect(screen.getByText(/Your phrase ends on Am\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'End on G' }));
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'cmaj7-open', 'g-open']);
    expect(screen.getByText('Not saved yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save this version' }));
    await screen.findByText(/Saved as “Evening”/);
    expect(app.current.state.savedSequences[0]?.entries.map((e) => e.voicingId)).toEqual(['em-open', 'cmaj7-open', 'g-open']);

    await user.click(next()); // play from diagrams
    expect(screen.getByRole('img', { name: 'Shape 1 of 3' })).toBeInTheDocument();
    expect(screen.getByText('Shape 3')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Hide chord names' }));
    expect(screen.getByRole('img', { name: 'G chord diagram, shape 3 of 3' })).toBeInTheDocument();
  });

  it('lesson 7 finish explains that a saved phrase is needed and links to the save step', async () => {
    const user = userEvent.setup();
    const { app } = await openLesson('d7-make-a-phrase');
    const ex = getExercise('d7-make-a-phrase')!;
    await act(async () => app.current.actions.lessonGoTo(ex.steps.length - 1));
    expect(screen.getByText('Your phrase is empty. Pick a few shapes first.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByText('Save a phrase of at least 3 shapes to finish this discovery.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Go to step 3' }));
    expect(app.current.state.lesson?.stepIndex).toBe(2);
  });

  it('shows a hints disclosure', async () => {
    const user = userEvent.setup();
    await openLesson('d1-first-sound');
    const ex = getExercise('d1-first-sound')!;
    await user.click(screen.getByText('Hints'));
    expect(screen.getByText(ex.hints[0]!)).toBeVisible();
  });
});
