import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeAudioEngine, createTestServices } from '../../../app/testing';
import { EXERCISES, getExercise } from '../../../catalog';
import { renderWithApp } from '../renderWithApp';
import { DiscoveryScene } from './DiscoveryScene';
import { STEP_KIND_LABEL, stepText } from './journeyModel';

async function openDiscovery(id: string, stepIndex = 0) {
  const services = createTestServices({ audio: new FakeAudioEngine('ready') });
  const result = await renderWithApp(<DiscoveryScene />, services);
  await act(() => result.app.current.actions.openLesson(id));
  if (stepIndex > 0) act(() => result.app.current.actions.lessonGoTo(stepIndex));
  return result;
}

/** The fake engine receives catalog voicings; read their id. */
const idOf = (v: unknown): string | undefined => (v as { id?: string } | undefined)?.id;
const stepHeading = () => screen.getByRole('heading', { level: 2, name: /^Step \d+ of \d+/ });
const completedAtOf = (app: { current: { state: { progress: { exercises: { exerciseId: string; completedAt: string | null }[] } } } }, id: string) =>
  app.current.state.progress.exercises.find((p) => p.exerciseId === id)?.completedAt ?? null;

describe('DiscoveryScene', () => {
  it('renders nothing when no lesson is open', async () => {
    const { container } = await renderWithApp(<DiscoveryScene />);
    expect(container.querySelector('[data-testid="discovery-scene"]')).toBeNull();
  });

  it('every discovery is its own place: one h1 title focused, step trail, short cue, and Back / Next', async () => {
    const user = userEvent.setup();
    for (const e of EXERCISES) {
      const { app, unmount } = await openDiscovery(e.id);
      expect(screen.getByRole('heading', { level: 1, name: e.title })).toHaveFocus();
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByTestId('discovery-scene')).toHaveAttribute('data-discovery', e.id);
      const trail = screen.getByRole('navigation', { name: 'Discovery steps' });
      expect(within(trail).getAllByRole('button')).toHaveLength(e.steps.length);
      expect(within(trail).getByRole('button', { name: /^Step 1 of/ })).toHaveAttribute('aria-current', 'step');
      // The step position is said to screen readers, not shouted on screen.
      expect(stepHeading()).toHaveAccessibleName(`Step 1 of ${e.steps.length}: ${STEP_KIND_LABEL[e.steps[0]!.kind]}`);
      expect(stepHeading()).toHaveTextContent(new RegExp(`^${STEP_KIND_LABEL[e.steps[0]!.kind]}$`));
      expect(document.body).not.toHaveTextContent(/STEP \d|Step \d+ of/);
      expect(screen.getByTestId('step-prompt')).toHaveTextContent(stepText(e, 0).cue);
      expect(screen.getByRole('button', { name: /Back$/ })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(app.current.state.lesson?.stepIndex).toBe(1);
      expect(stepHeading()).toHaveFocus();
      expect(screen.getByTestId('step-prompt')).toHaveTextContent(stepText(e, 1).cue);
      unmount();
    }
  }, 20_000);

  it('the lesson\'s full prompt, objective and hints wait behind "More" and "About this place", unchanged', async () => {
    const user = userEvent.setup();
    const e = getExercise('d2-one-finger')!;
    await openDiscovery(e.id, 1);
    expect(screen.getByTestId('step-more')).not.toBeVisible();
    const more = screen.getByRole('button', { name: 'More about this step' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(screen.getByRole('button', { name: 'Less about this step' })).toHaveAttribute('aria-expanded', 'true');
    // Cue + more together are exactly the lesson's own prompt (no musical claim reworded).
    const shown = `${screen.getByTestId('step-prompt').textContent} ${screen.getByTestId('step-more').textContent}`;
    expect(shown).toBe(e.steps[1]!.prompt);
    const about = screen.getByTestId('discovery-about');
    expect(about).not.toHaveAttribute('open');
    expect(within(about).getByText('About this place')).toBeInTheDocument();
    expect(about).toHaveTextContent(e.objective);
    for (const h of e.hints) expect(about).toHaveTextContent(h);
  });

  it('1 · First sound: six open strings on the lyre, then the Em orb; "Got it" completes once (idempotent)', async () => {
    const user = userEvent.setup();
    const { app, services } = await openDiscovery('d1-first-sound');
    const lyre = screen.getByRole('group', { name: 'Hear the open strings' });
    const strings = within(lyre).getAllByRole('button');
    const names = [
      'Hear low E, string 6, thickest',
      'Hear A, string 5',
      'Hear D, string 4',
      'Hear G, string 3',
      'Hear B, string 2',
      'Hear high E, string 1, thinnest',
    ];
    expect(strings).toHaveLength(6);
    strings.forEach((b, i) => expect(b).toHaveAccessibleName(names[i]!));
    // What you see on each string is part of what a screen reader says.
    for (const b of strings) expect(b.getAttribute('aria-label')).toContain(b.textContent);
    await user.click(strings[0]!);
    expect(services.audio.playNote).toHaveBeenLastCalledWith(40);
    expect(screen.getByRole('button', { name: 'I played it' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Hear Em' }));
    expect(idOf(services.audio.playVoicing.mock.calls.at(-1)?.[0])).toBe('em-open');
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('Em');

    act(() => app.current.actions.lessonGoTo(4));
    expect(screen.getByText(/Choose Got it; this is your own report\. Harmonia listens only when you choose Listen to my guitar\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(completedAtOf(app, 'd1-first-sound')).not.toBeNull());
    const first = completedAtOf(app, 'd1-first-sound');
    expect(screen.getByRole('status')).toHaveTextContent('Discovery complete: First sound.');
    expect(screen.getByRole('status')).toHaveTextContent('The seed by the arch has sprouted.');

    // Again: nothing changes (first completion kept), and the place can be walked again.
    await user.click(screen.getByRole('button', { name: 'Go through it again' }));
    expect(app.current.state.lesson?.stepIndex).toBe(0);
    act(() => app.current.actions.lessonGoTo(4));
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Discovery complete'));
    expect(completedAtOf(app, 'd1-first-sound')).toBe(first);
    expect(app.current.state.progress.exercises.filter((p) => p.exerciseId === 'd1-first-sound')).toHaveLength(1);
    expect(screen.getByTestId('discovery-completed')).toHaveTextContent('Completed');
  });

  it('2 · One finger: the lanterns are the controls, the high E open / fret 2 / fret 3, honest finger counts, then choose', async () => {
    const user = userEvent.setup();
    const { app, services } = await openDiscovery('d2-one-finger');
    // Each lantern is one button with a distinct name (its visible chord name plus its high E fret).
    expect(screen.getByRole('button', { name: 'Hear Dsus2, high E open' })).toHaveTextContent('Dsus2');
    expect(screen.getByRole('button', { name: 'Hear D, high E fret 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hear Dsus4, high E fret 3' })).toBeInTheDocument();
    // One high-E control per shape, each named for its own shape and fret.
    for (const [name, fret] of [['Dsus2', 'open'], ['D', 'fret 2'], ['Dsus4', 'fret 3']] as const)
      expect(screen.getByRole('button', { name: `Hear only the high E string of ${name}: ${fret}` })).toHaveTextContent(fret);
    // Dsus2 → D is one finger; D → Dsus4 is two finger changes, said honestly.
    expect(screen.getByText('1 finger moves')).toBeInTheDocument();
    expect(screen.getByText('2 fingers move')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hear Dsus4, high E fret 3' }));
    expect(idOf(services.audio.playVoicing.mock.calls.at(-1)?.[0])).toBe('dsus4-open');
    await user.click(screen.getByRole('button', { name: 'Hear only the high E string of D: fret 2' }));
    const [v, s] = services.audio.playString.mock.calls.at(-1)!;
    expect([idOf(v), s]).toEqual(['d-open', 5]);
    expect(app.current.state.currentId).toBe('em-open'); // Explore's chord is untouched
    expect(screen.getByText(/Listen to the thinnest string \(high E\)/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' })); // compare Dsus2 → D
    await user.click(screen.getByRole('button', { name: /Compare Dsus2 and D/ }));
    expect(services.audio.playVoicing).toHaveBeenCalled();
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('Dsus2 → D');
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('1 finger moves');
    await user.click(screen.getByRole('button', { name: 'Next' })); // compare D → Dsus4
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('2 fingers move');

    act(() => app.current.actions.lessonGoTo(4));
    const group = screen.getByRole('group', { name: 'Which lantern would you like to land on?' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    await user.click(within(group).getByRole('radio', { name: 'Dsus4 (high E fret 3)' }));
    expect(app.current.state.lesson?.choice).toBe('dsus4-open');
    expect(screen.getByText(/You chose Dsus4\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(completedAtOf(app, 'd2-one-finger')).not.toBeNull());
    expect(screen.getByRole('status')).toHaveTextContent('The middle lantern on the bridge is lit.');
  });

  it('3 · A new color: Am→Am7 lifts one finger; Am→A shows both diagrams and three moving fingers', async () => {
    const user = userEvent.setup();
    const { app } = await openDiscovery('d3-new-color');
    // The flowers are the controls; the garden paths carry the finger counts (from the domain).
    expect(screen.getByRole('button', { name: 'Hear Am7' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hear A' })).toBeInTheDocument();
    expect(screen.getByText('Am to Am7:', { exact: false }).parentElement).toHaveTextContent('1 finger moves');
    expect(screen.getByText('Am to A:', { exact: false }).parentElement).toHaveTextContent('3 fingers move');
    // Asus2 is only ever mentioned as not a one-finger change (the lesson's own hint).
    expect(document.body).not.toHaveTextContent(/Asus2[^.]*\bis a one-finger/);
    expect(screen.getByText(/Am to Asus2 is not a one-finger change/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' })); // compare Am → Am7
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('1 finger moves');
    act(() => app.current.actions.lessonGoTo(3)); // compare Am → A: the neck shows the change finger by finger
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('Am → A');
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('3 fingers move');
    expect(screen.getByTestId('discovery-neck')).toHaveTextContent('keeps A, E');
    expect(screen.getByText(/Listen to the B string/)).toBeInTheDocument();

    act(() => app.current.actions.lessonGoTo(5));
    const group = screen.getByRole('group', { name: 'Which new color would you like to keep after Am?' });
    await user.click(within(group).getByRole('radio', { name: 'A' }));
    expect(app.current.state.lesson?.choice).toBe('a-open');
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(completedAtOf(app, 'd3-new-color')).not.toBeNull());
  });

  it('4 · Home and departure: any choice of home completes it once; changing your mind keeps the first completion', async () => {
    const user = userEvent.setup();
    const { app, services } = await openDiscovery('d4-home-departure');
    await user.click(screen.getByRole('button', { name: 'Hear G' }));
    expect(idOf(services.audio.playVoicing.mock.calls.at(-1)?.[0])).toBe('g-open');
    expect(screen.getByText('keeps G, B')).toBeInTheDocument();
    expect(screen.getByText(/Middle finger \(2\) stays on the A string/)).toBeInTheDocument();

    act(() => app.current.actions.lessonGoTo(3));
    const group = screen.getByRole('group', { name: 'Which feels like home to you?' });
    expect(group).toHaveTextContent('There is no wrong answer.');
    await user.click(within(group).getByRole('radio', { name: 'G' }));
    await waitFor(() => expect(completedAtOf(app, 'd4-home-departure')).not.toBeNull());
    expect(screen.getByRole('status')).toHaveTextContent('Discovery complete: Home and departure.');
    const first = completedAtOf(app, 'd4-home-departure');
    await user.click(within(group).getByRole('radio', { name: 'Em' }));
    expect(app.current.state.lesson?.choice).toBe('em-open');
    expect(completedAtOf(app, 'd4-home-departure')).toBe(first);
  });

  it('4 · Finish without a choice explains it gently and links to the choose step', async () => {
    const user = userEvent.setup();
    const { app } = await openDiscovery('d4-home-departure', 4);
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('status')).toHaveTextContent('Make your choice first. Any answer is fine.');
    await user.click(screen.getByRole('button', { name: 'Go to step 4' }));
    expect(app.current.state.lesson?.stepIndex).toBe(3);
    expect(completedAtOf(app, 'd4-home-departure')).toBeNull();
  });

  it('5 · Open question: the telescope reads the B string, open for Cmaj7 and fret 1 for C', async () => {
    const user = userEvent.setup();
    const { app, services, container } = await openDiscovery('d5-open-question');
    expect(screen.getByRole('button', { name: 'Hear only the B string: open (Cmaj7)' })).toHaveTextContent('B string: open');
    await user.click(screen.getByRole('button', { name: 'Hear C' }));
    expect(container.querySelector('[data-telescope]')).toHaveAttribute('data-telescope', 'c-open');
    await user.click(screen.getByRole('button', { name: 'Hear only the B string: fret 1 (C)' }));
    const [v, s] = services.audio.playString.mock.calls.at(-1)!;
    expect([idOf(v), s]).toEqual(['c-open', 4]);

    act(() => app.current.actions.lessonGoTo(3));
    const group = screen.getByRole('group', { name: 'Which would you rather stop on?' });
    await user.click(within(group).getByRole('radio', { name: 'Cmaj7' }));
    expect(app.current.state.lesson?.choice).toBe('cmaj7-open');
    act(() => app.current.actions.lessonGoTo(4));
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(completedAtOf(app, 'd5-open-question')).not.toBeNull());
  });

  it('6 · Bass motion: stepping stones G, B, E; the optional F# path is honest and offers the easier shape', async () => {
    const user = userEvent.setup();
    const { app, services } = await openDiscovery('d6-bass-motion');
    expect(screen.getByRole('button', { name: 'Hear G/B, lowest note B' })).toHaveTextContent('G/B');
    // The stone is the control for its lowest note; on screen, higher stones sound higher (B2 > G2 > F♯2 > E2).
    const stoneTop = (name: string) =>
      parseFloat((screen.getByRole('button', { name: `Hear only the lowest note of ${name}` }).parentElement as HTMLElement).style.top);
    expect(stoneTop('G/B: B')).toBeLessThan(stoneTop('G: G'));
    expect(stoneTop('G: G')).toBeLessThan(stoneTop('D/F#: F♯'));
    expect(stoneTop('D/F#: F♯')).toBeLessThan(stoneTop('Em: E'));
    await user.click(screen.getByRole('button', { name: 'Hear only the lowest note of G/B: B' }));
    const [v, s] = services.audio.playString.mock.calls.at(-1)!;
    expect([idOf(v), s]).toEqual(['gb-open', 1]);

    act(() => app.current.actions.lessonGoTo(4)); // optional G, D/F#, Em
    expect(screen.getByText(/Neither D\/F# shape has been checked on a real guitar yet/)).toBeInTheDocument();
    // The easier D/F# is offered once, as a switch that swaps the stone and the neck to that shape.
    expect(screen.queryByRole('list', { name: 'Easier shapes' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Use the easier shape\. Three-finger D\/F#/ })).not.toBeChecked();
    expect(screen.getByRole('button', { name: /lowest note F♯ \(optional path\)/ })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Use the easier shape/ }));
    await user.click(screen.getByRole('button', { name: /lowest note F♯ \(optional path\)/ }));
    expect(idOf(services.audio.playVoicing.mock.calls.at(-1)?.[0])).toBe('dfs-partial');

    act(() => app.current.actions.lessonGoTo(5));
    const group = screen.getByRole('group', { name: 'Which bass path do you prefer?' });
    await user.click(within(group).getByRole('radio', { name: /^G, F♯, E/ }));
    expect(app.current.state.lesson?.choice).toBe('dfs-full');
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(completedAtOf(app, 'd6-bass-motion')).not.toBeNull());
  });

  it('7 · Make a phrase: hang three shapes on the loom, save, and the discovery completes; vary the ending', async () => {
    const user = userEvent.setup();
    const { app, services } = await openDiscovery('d7-make-a-phrase');
    // "One possible phrase" is said once (the step's cue), not three times.
    // (The rest of the lesson's prompt waits, hidden, behind "More".)
    expect(screen.getByTestId('step-more')).not.toBeVisible();
    const visibleText = (document.body.textContent ?? '').replace(screen.getByTestId('step-more').textContent ?? '', '');
    expect(visibleText.match(/example|one possible phrase/gi) ?? []).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Hear Cmaj7, example position 2' })).toHaveTextContent(/Cmaj7/);
    const ex = getExercise('d7-make-a-phrase')!;

    // Finishing with nothing saved explains what is needed.
    act(() => app.current.actions.lessonGoTo(ex.steps.length - 1));
    expect(screen.getByText('Your phrase is empty. Pick a few shapes first.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('status')).toHaveTextContent('Save a phrase of at least 3 shapes to finish this discovery.');

    act(() => app.current.actions.lessonGoTo(1));
    expect(screen.getByText(/Add 3 or 4 shapes to make a phrase\./)).toBeInTheDocument();
    const palette = screen.getByRole('list', { name: 'Shapes to choose from' });
    await user.click(within(palette).getByRole('button', { name: 'Hear Em' }));
    expect(idOf(services.audio.playVoicing.mock.calls.at(-1)?.[0])).toBe('em-open');
    await user.click(within(palette).getByRole('button', { name: 'Add Em' }));
    await user.click(within(palette).getByRole('button', { name: 'Add G' }));
    expect(screen.getByText(/Add 1 more shape to make a phrase of 3\./)).toBeInTheDocument();
    await user.click(within(palette).getByRole('button', { name: 'Add Dsus2' }));
    expect(screen.getByText(/Your phrase: Em, G, Dsus2\. That is a phrase\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hear G, your phrase position 2' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' })); // save
    await user.click(screen.getByRole('button', { name: 'Save phrase' }));
    await waitFor(() => expect(completedAtOf(app, 'd7-make-a-phrase')).not.toBeNull());
    expect(app.current.state.savedSequences).toHaveLength(1);
    expect(screen.getByText(/This discovery is complete\./)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' })); // vary
    expect(screen.getByText(/Your phrase ends on Dsus2\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'End on Am7' }));
    expect(app.current.state.draft.entries.map((e) => e.voicingId)).toEqual(['em-open', 'g-open', 'am7-open']);
    await user.click(screen.getByRole('button', { name: /Play phrase/ }));
    expect(services.audio.playProgression).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Next' })); // play from diagrams
    const diagrams = screen.getByRole('list', { name: 'Your phrase as diagrams' });
    expect(within(diagrams).getAllByRole('listitem')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Open the phrase instrument' }));
    expect(app.current.state.route).toBe('phrase');
  });
});
