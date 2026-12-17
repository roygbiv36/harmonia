/**
 * Discoveries driven by listening (ADR 0016), with the scripted listener: each of the seven places advances when it
 * hears its target, choose steps choose by playing, the loom hangs heard shapes, misses are calm, completion by ear is
 * recorded as detected, and the touch path (Hear, "I played it", Got it) keeps working.
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LISTENING_LABEL, UNCERTAIN_TEXT } from '../../../app';
import { FakeAudioEngine, createTestServices, withStrings } from '../../../app/testing';
import { renderWithApp } from '../renderWithApp';
import { DiscoveryScene } from './DiscoveryScene';
import { HEARD_ADVANCE_MS } from './useDiscoveryListening';

type App = Awaited<ReturnType<typeof renderWithApp>>['app'];

async function openDiscovery(id: string, stepIndex = 0, opts: { listen?: boolean; denied?: boolean } = {}) {
  const services = createTestServices({
    audio: new FakeAudioEngine('ready'),
    listenResult: opts.denied ? 'denied' : 'granted',
  });
  const result = await renderWithApp(<DiscoveryScene />, services);
  await act(() => result.app.current.actions.openLesson(id));
  if (stepIndex > 0) act(() => result.app.current.actions.lessonGoTo(stepIndex));
  const user = userEvent.setup();
  if (opts.listen !== false) {
    await user.click(within(screen.getByTestId('discovery-listen')).getByRole('button', { name: 'Listen to my guitar' }));
    if (!opts.denied) await screen.findByTestId('discovery-heard');
  }
  return { ...result, services, user };
}

const heardLine = () => screen.getByTestId('discovery-heard');
const step = (app: App) => app.current.state.lesson?.stepIndex;
const progressOf = (app: App, id: string) => app.current.state.progress.exercises.find((p) => p.exerciseId === id);
const ADVANCE = { timeout: HEARD_ADVANCE_MS + 1500 };

describe('discoveries driven by listening', () => {
  it('asks for the microphone only after "Listen to my guitar", labels listening as beta, and says what it listens for', async () => {
    const { services, user } = await openDiscovery('d2-one-finger', 0, { listen: false });
    expect(services.createListener).not.toHaveBeenCalled();
    const strip = screen.getByTestId('discovery-listen');
    expect(strip).toHaveTextContent(LISTENING_LABEL);
    expect(document.body).not.toHaveTextContent(/does not listen/);
    await user.click(within(strip).getByRole('button', { name: 'Listen to my guitar' }));
    expect(services.createListener).toHaveBeenCalledTimes(1);
    await screen.findByTestId('discovery-heard');
    expect(screen.getByTestId('discovery-listen')).toHaveTextContent('Listening. Strum Dsus2, then D, then Dsus4.');
    expect(screen.getByTestId('discovery-listen')).toHaveTextContent(LISTENING_LABEL);
    // Small candidate set: the step's three shapes, identified among (no single expectation).
    const l = services.listener();
    expect(l.expectation).toBeNull();
    expect(l.candidates).toEqual(['dsus2-open', 'd-open', 'dsus4-open']);
  });

  it('permission denied falls back to touch calmly: the button stays, objects still play', async () => {
    const { services, user } = await openDiscovery('d2-one-finger', 0, { denied: true });
    await waitFor(() =>
      expect(screen.getByTestId('discovery-listen')).toHaveTextContent('Microphone not allowed — playing on screen.'),
    );
    expect(within(screen.getByTestId('discovery-listen')).getByRole('button', { name: 'Listen to my guitar' })).toBeEnabled();
    expect(screen.queryByTestId('discovery-heard')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Hear D, high E fret 2' }));
    expect(services.audio.playVoicing).toHaveBeenCalled();
  });

  it('1 · First sound: plucking the six open strings lights the lyre and moves on by itself', async () => {
    const { app, services } = await openDiscovery('d1-first-sound');
    const l = services.listener();
    act(() => l.pluck(40));
    expect(heardLine()).toHaveTextContent('Heard the low E string.');
    expect(screen.getByRole('button', { name: 'Hear low E, string 6, thickest, heard on your guitar' })).toHaveAttribute(
      'data-heard',
      'true',
    );
    expect(step(app)).toBe(0);
    for (const m of [45, 50, 55, 59]) act(() => l.pluck(m));
    expect(step(app)).toBe(0);
    act(() => l.pluck(64));
    expect(heardLine()).toHaveTextContent('Heard the high E string. On to the next step…');
    await waitFor(() => expect(step(app)).toBe(1), ADVANCE);
  });

  it('1 · First sound: an imitate step heard in full says "Heard by Harmonia"; uncertain and close strums say so calmly', async () => {
    const { app, services } = await openDiscovery('d1-first-sound', 2);
    const l = services.listener();
    expect(l.expectation).toBe('em-open');
    act(() => l.heard({ verdict: 'uncertain' }));
    expect(heardLine()).toHaveTextContent(UNCERTAIN_TEXT);
    expect(heardLine()).toHaveAttribute('data-tone', 'miss');
    act(() =>
      l.heard({ verdict: 'not-yet', perString: withStrings('em-open', [{ string: 2, status: 'wrong-note', heardMidi: 50 }]) }),
    );
    expect(heardLine()).toHaveTextContent(/^Not quite Em yet\. D string: heard D, Em wants E/);
    expect(heardLine()).not.toHaveTextContent(/correct/i);
    expect(screen.queryByTestId('step-heard')).toBeNull();
    // A pluck's chord verdict is ignored outside pluck steps.
    act(() => l.heard({ kind: 'pluck', verdict: 'match' }));
    expect(heardLine()).toHaveTextContent(/^Not quite Em yet/);
    act(() => l.heard());
    expect(heardLine()).toHaveTextContent('Heard Em. On to the next step…');
    expect(screen.getByTestId('step-heard')).toHaveTextContent('Heard by Harmonia');
    await waitFor(() => expect(step(app)).toBe(3), ADVANCE);
  });

  it('moving on by hand cancels a pending heard advance', async () => {
    const { app, services, user } = await openDiscovery('d1-first-sound', 2);
    act(() => services.listener().heard());
    await user.click(screen.getByRole('button', { name: /Back$/ }));
    expect(step(app)).toBe(1);
    await new Promise((r) => setTimeout(r, HEARD_ADVANCE_MS + 200));
    expect(step(app)).toBe(1);
  });

  it('2 · One finger: each lantern stays lit once heard; a weak identification counts for nothing', async () => {
    const { app, services } = await openDiscovery('d2-one-finger');
    const l = services.listener();
    act(() => l.heard({ identified: 'd-open', margin: 0.05 }));
    expect(heardLine()).toHaveTextContent('Didn’t hear Dsus2, D or Dsus4 in that — strum again.');
    expect(document.querySelector('[data-heard="true"]')).toBeNull();
    act(() => l.heard({ identified: 'dsus2-open' }));
    expect(heardLine()).toHaveTextContent('Heard Dsus2. Now play D, then Dsus4.');
    expect(screen.getByRole('button', { name: 'Hear Dsus2, high E open, heard on your guitar' })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-heard-ring]')).toHaveLength(1);
    act(() => l.heard({ identified: 'd-open' }));
    act(() => l.heard({ identified: 'dsus4-open' }));
    expect(heardLine()).toHaveTextContent('Heard Dsus4. On to the next step…');
    await waitFor(() => expect(step(app)).toBe(1), ADVANCE);
    // The next step listens afresh.
    await waitFor(() => expect(document.querySelector('[data-heard="true"]')).toBeNull());
  });

  it('2 · One finger: on the choose step, playing a lantern chooses it (no advance, any answer)', async () => {
    const { app, services } = await openDiscovery('d2-one-finger', 4);
    act(() => services.listener().heard({ identified: 'dsus4-open' }));
    expect(app.current.state.lesson?.choice).toBe('dsus4-open');
    expect(screen.getByRole('radio', { name: /^Dsus4/ })).toBeChecked();
    expect(heardLine()).toHaveTextContent('Heard Dsus4 — chosen. You can change your mind.');
    await new Promise((r) => setTimeout(r, HEARD_ADVANCE_MS + 200));
    expect(step(app)).toBe(4);
  });

  it('3 · A new color: flowers light by ear; playing the last choice completes with detected evidence', async () => {
    const { app, services } = await openDiscovery('d3-new-color');
    const l = services.listener();
    act(() => l.heard({ identified: 'am7-open' }));
    expect(screen.getByRole('button', { name: 'Hear Am7, heard on your guitar' })).toBeInTheDocument();
    act(() => l.heard({ identified: 'am-open' }));
    await waitFor(() => expect(step(app)).toBe(1), ADVANCE);
    act(() => app.current.actions.lessonGoTo(5));
    act(() => l.heard({ identified: 'a-open' }));
    expect(app.current.state.lesson?.choice).toBe('a-open');
    await waitFor(() => expect(progressOf(app, 'd3-new-color')?.completedAt).not.toBeNull());
    expect(progressOf(app, 'd3-new-color')?.evidence).toBe('detected');
    expect(screen.getByTestId('discovery-bloom')).toHaveTextContent('Discovery complete: A new color.');
  });

  it('4 · Home and departure: the home you play is your choice, recorded as heard', async () => {
    const { app, services } = await openDiscovery('d4-home-departure', 3);
    act(() => services.listener().heard({ identified: 'g-open' }));
    expect(app.current.state.lesson?.choice).toBe('g-open');
    await waitFor(() => expect(progressOf(app, 'd4-home-departure')?.completedAt).not.toBeNull());
    expect(progressOf(app, 'd4-home-departure')?.evidence).toBe('detected');
    expect(screen.getByRole('button', { name: 'Hear G, heard on your guitar' })).toBeInTheDocument();
  });

  it('5 · Open question: the last step heard in full (C, then Cmaj7) completes by ear', async () => {
    const { app, services } = await openDiscovery('d5-open-question', 4);
    const l = services.listener();
    expect(l.candidates).toEqual(['c-open', 'cmaj7-open']);
    act(() => l.heard({ identified: 'c-open' }));
    expect(heardLine()).toHaveTextContent('Heard C. Now play Cmaj7.');
    expect(progressOf(app, 'd5-open-question')?.completedAt ?? null).toBeNull();
    act(() => l.heard({ identified: 'cmaj7-open' }));
    await waitFor(() => expect(progressOf(app, 'd5-open-question')?.completedAt).not.toBeNull());
    expect(progressOf(app, 'd5-open-question')?.evidence).toBe('detected');
    expect(screen.getByRole('button', { name: 'Hear Cmaj7, heard on your guitar' })).toBeInTheDocument();
  });

  it('6 · Bass motion: a plucked lowest note lights its stone; the easier D/F# counts; playing a path chooses it', async () => {
    const { app, services, user } = await openDiscovery('d6-bass-motion');
    const l = services.listener();
    act(() => l.pluck(43));
    expect(heardLine()).toHaveTextContent('Heard G, the lowest note of G.');
    expect(screen.getByRole('button', { name: 'Hear only the lowest note of G: G, heard on your guitar' })).toHaveAttribute(
      'data-heard',
      'true',
    );
    // Plucked notes light stones but do not finish a chord step.
    expect(step(app)).toBe(0);

    act(() => app.current.actions.lessonGoTo(4));
    await user.click(screen.getByRole('checkbox', { name: /Use the easier shape/ }));
    expect(l.candidates).toEqual(['g-open', 'dfs-partial', 'em-open', 'dfs-full']);
    act(() => l.heard({ identified: 'g-open' }));
    act(() => l.heard({ identified: 'dfs-partial' }));
    act(() => l.heard({ identified: 'em-open' }));
    expect(screen.getByTestId('step-heard')).toBeInTheDocument();
    await waitFor(() => expect(step(app)).toBe(5), ADVANCE);

    act(() => l.heard({ identified: 'dfs-partial' }));
    expect(app.current.state.lesson?.choice).toBe('dfs-full');
    await waitFor(() => expect(progressOf(app, 'd6-bass-motion')?.evidence).toBe('detected'));
  });

  it('7 · Make a phrase: strummed shapes hang on the loom (no repeats in a row); a new ending replaces the last', async () => {
    const { app, services } = await openDiscovery('d7-make-a-phrase', 1);
    const l = services.listener();
    const ids = () => app.current.state.draft.entries.map((e) => e.voicingId);
    act(() => l.heard({ identified: 'em-open' }));
    expect(ids()).toEqual(['em-open']);
    expect(heardLine()).toHaveTextContent('Heard Em — hung on the loom.');
    act(() => l.heard({ identified: 'em-open' }));
    expect(ids()).toEqual(['em-open']);
    expect(heardLine()).toHaveTextContent('Heard Em again.');
    act(() => l.heard({ identified: 'g-open' }));
    act(() => l.heard({ identified: 'c-open' }));
    expect(ids()).toEqual(['em-open', 'g-open', 'c-open']);
    // Unknown strums never hang anything.
    act(() => l.heard());
    expect(ids()).toHaveLength(3);

    act(() => app.current.actions.lessonGoTo(3));
    act(() => l.heard({ identified: 'cmaj7-open' }));
    expect(ids()).toEqual(['em-open', 'g-open', 'cmaj7-open']);
    expect(heardLine()).toHaveTextContent('Heard Cmaj7 — your phrase now ends on Cmaj7.');
    // Completion still needs a saved phrase (listening never saves for the learner).
    expect(progressOf(app, 'd7-make-a-phrase')?.completedAt ?? null).toBeNull();
  });

  it('touch still works while listening: "I played it" and Got it complete as your own report', async () => {
    const { app, user } = await openDiscovery('d1-first-sound', 4);
    expect(screen.getByText(/Harmonia finishes when it hears it\. Or choose Got it; that is your own report\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'I played it' }));
    expect(screen.getByRole('button', { name: 'Played' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(progressOf(app, 'd1-first-sound')?.completedAt).not.toBeNull());
    expect(progressOf(app, 'd1-first-sound')?.evidence).toBe('self-report');
  });
});
