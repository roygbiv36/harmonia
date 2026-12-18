/**
 * Listening surfaces (ADR 0016), driven by the scripted listener: the glyph and its menu (the microphone opens only
 * from a tap), permission denied → touch, Explore per-string verdicts after a strum, a heard neighbor move with Undo,
 * the uncertain copy, the body glow, practice detected vs self-report, the tuner readout and self-mute words.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, LISTENING_LABEL, UNCERTAIN_TEXT, useApp } from '../../../app';
import type { AppActions } from '../../../app';
import { FakeAudioEngine, createTestServices, withStrings, type TestServices } from '../../../app/testing';
import { createMemoryRepositories } from '../../../persistence/memoryRepositories';
import { ShellContext } from '../../shell/ShellContext';
import { ExploreWorld } from '../ExploreWorld';
import { PracticeOverlay } from '../overlays/PracticeOverlay';
import { TunerOverlay, tunerWords } from '../overlays/TunerOverlay';

let actionsRef: AppActions | null = null;
function Probe() {
  actionsRef = useApp().actions;
  return null;
}

async function renderExplore(opts: { onboardingDone?: boolean; services?: TestServices; tuner?: boolean } = {}) {
  const repositories = { ...createMemoryRepositories(), mode: 'persistent' as const };
  await repositories.settings.update({ onboardingDone: opts.onboardingDone ?? true });
  const services = opts.services ?? createTestServices({ repositories });
  Object.assign(services, { repositories });
  const user = userEvent.setup();
  let tunerOpen = false;
  const shell = { openSettings: () => undefined, destinations: [], back: null, notices: true, openTuner: () => (tunerOpen = true) };
  render(
    <AppProvider services={services} registerPwa={false}>
      <ShellContext.Provider value={shell}>
        <Probe />
        <ExploreWorld destinations={[]} onOpenSettings={() => undefined} />
        <PracticeOverlay />
        {opts.tuner ? <TunerOverlay open onClose={() => undefined} /> : null}
      </ShellContext.Provider>
    </AppProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Explore' });
  // The R2 Explore scene is no longer home (the game world is, ADR 0017); its listening still works when routed.
  act(() => actionsRef!.navigate('explore'));
  return { services, user, actions: () => actionsRef!, tunerOpened: () => tunerOpen };
}

async function listen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /^Listening:/ }));
  await user.click(within(screen.getByTestId('listen-menu')).getByRole('button', { name: 'Listen to my guitar' }));
}

describe('listening glyph', () => {
  it('opens the microphone only from the menu tap, then breathes with the level and says its status', async () => {
    const { services, user } = await renderExplore();
    const glyph = screen.getByRole('button', { name: 'Listening: Listening is off' });
    await user.click(glyph);
    const menu = screen.getByTestId('listen-menu');
    expect(menu).toHaveTextContent(LISTENING_LABEL);
    expect(services.createListener).not.toHaveBeenCalled();
    await user.click(within(menu).getByRole('button', { name: 'Listen to my guitar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Listening: Listening to your guitar' })).toBeInTheDocument());
    expect(services.listener().startCalls).toBe(1);
    act(() => services.listener().emit({ type: 'level', time: 1, rms: 0.05 }));
    expect(screen.getByTestId('listen-glyph')).toHaveAttribute('data-level', '0.75');
    // the one-time headphones tip
    expect(screen.getByTestId('listen-tip')).toHaveTextContent(/headphones help/);
  });

  it('says "paused while Harmonia plays" while the app sounds', async () => {
    const audio = new FakeAudioEngine('ready');
    audio.holdPlayback = true;
    const { user, actions } = await renderExplore({ services: createTestServices({ audio }) });
    await listen(user);
    act(() => void actions().playCurrent());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Listening: Listening paused while Harmonia plays' })).toBeInTheDocument());
    act(() => audio.finishPlayback());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Listening: Listening to your guitar' })).toBeInTheDocument());
  });
});

describe('first run', () => {
  it('permission denied returns to touch with a calm notice', async () => {
    const services = createTestServices({ listenResult: 'denied' });
    const { user } = await renderExplore({ onboardingDone: false, services });
    const story = screen.getByTestId('storyboard');
    expect(story).toHaveTextContent('Strum your guitar');
    await user.click(within(story).getByRole('button', { name: 'Listen to my guitar' }));
    await waitFor(() => expect(screen.getByTestId('storyboard')).toHaveTextContent('Touch a string'));
    expect(screen.getByTestId('listen-notice')).toHaveTextContent(/can’t use the microphone, and that’s fine/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a heard strum answers, Em7 emerges with "Lift your ring finger", and hearing Em7 moves there', async () => {
    const { services, user } = await renderExplore({ onboardingDone: false });
    await user.click(within(screen.getByTestId('storyboard')).getByRole('button', { name: 'Listen to my guitar' }));
    await waitFor(() => expect(screen.getByTestId('storyboard')).toHaveTextContent('Strum your guitar'));
    act(() => services.listener().heard({ verdict: 'match' }));
    await waitFor(() => expect(screen.getByTestId('storyboard')).toHaveTextContent('Lift your ring finger, then strum.'));
    expect(screen.getByTestId('heard-glow')).toBeInTheDocument();
    expect(services.listener().candidates).toEqual(['em-open', 'em7-open']);
    act(() => services.listener().heard({ verdict: 'not-yet', identified: 'em7-open', margin: 0.4 }));
    await waitFor(() => expect(screen.getByTestId('heard-move')).toHaveTextContent('Heard Em7 — moved here'));
    expect(screen.getByTestId('storyboard')).toHaveAttribute('data-step', 'choose');
    expect(screen.getByTestId('moment-bloom')).toBeInTheDocument();
  });
});

describe('Explore by listening', () => {
  it('shows per-string verdicts on the neck after a wrong-note strum, in words too', async () => {
    const { services, user } = await renderExplore();
    await listen(user);
    act(() =>
      services.listener().heard({
        verdict: 'not-yet',
        perString: withStrings('em-open', [
          { string: 2, status: 'wrong-note', heardMidi: 50 },
          { string: 5, status: 'missing' },
          { string: 4, status: 'uncertain', reason: 'masked' },
        ]),
      }),
    );
    const neck = screen.getByTestId('instrument');
    await waitFor(() => expect(neck.querySelector('[data-heard-string="2"]')).toHaveAttribute('data-heard', 'wrong-note'));
    expect(neck.querySelector('[data-heard-string="2"]')).toHaveTextContent('heard D');
    expect(neck.querySelector('[data-heard-string="5"]')).toHaveTextContent('let it ring');
    expect(neck.querySelector('[data-heard-string="4"]')).toHaveAttribute('data-heard', 'uncertain');
    expect(neck.querySelector('[data-heard-string="4"]')?.textContent).toBe('');
    expect(neck.querySelector('[data-heard-string="0"]')).toHaveAttribute('data-heard', 'present');
    const strings = within(screen.getByRole('group', { name: /^Strings of Em/ })).getAllByRole('button');
    expect(strings[2]).toHaveAccessibleName(/heard D$/);
    expect(screen.getByTestId('heard-caption')).toHaveTextContent('Not quite Em yet. D string: heard D, Em wants E — press fret 2 with your ring finger.');
  });

  it('a heard neighbor moves there with an Undo chip; Undo goes back', async () => {
    const { services, user } = await renderExplore();
    await listen(user);
    const l = services.listener();
    expect(l.candidates?.[0]).toBe('em-open');
    expect(l.candidates).toContain('em7-open');
    act(() => l.heard({ verdict: 'not-yet', identified: 'em7-open', margin: 0.5 }));
    const chip = await screen.findByTestId('heard-move');
    expect(chip).toHaveTextContent(/Heard Em7 — moved here\s*·\s*Undo/);
    expect(document.getElementById('explore-current-chord')).toHaveTextContent('Em7');
    await user.click(within(chip).getByRole('button', { name: 'Undo: back to Em' }));
    await waitFor(() => expect(document.getElementById('explore-current-chord')).toHaveTextContent(/^Em$/));
    expect(screen.queryByTestId('heard-move')).not.toBeInTheDocument();
  });

  it('uncertain is "Didn’t quite catch that — strum again", with no marks on the neck', async () => {
    const { services, user } = await renderExplore();
    await listen(user);
    act(() =>
      services.listener().heard({
        verdict: 'uncertain',
        perString: withStrings('em-open', [0, 1, 2, 3, 4, 5].map((s) => ({ string: s, status: 'uncertain' as const }))),
      }),
    );
    expect(await screen.findByTestId('heard-caption')).toHaveTextContent(UNCERTAIN_TEXT);
    expect(screen.getByTestId('instrument').querySelector('[data-heard="present"]')).toBeNull();
    expect(screen.queryByTestId('heard-glow')).not.toBeInTheDocument();
  });

  it('a strum that verifies the previewed chord commits it', async () => {
    const { services, user } = await renderExplore();
    await listen(user);
    await user.click(within(screen.getByRole('list', { name: 'Nearby chords' })).getByRole('button', { name: /^Em7,/ }));
    expect(services.listener().expectation).toBe('em7-open');
    act(() => services.listener().heard({ verdict: 'match', identified: 'em7-open' }));
    await waitFor(() => expect(document.getElementById('explore-current-chord')).toHaveTextContent('Em7'));
    expect(screen.queryByTestId('preview-card')).not.toBeInTheDocument();
  });
});

describe('practice by listening', () => {
  it('per-string feedback on a miss, then detected evidence (Got it stays, as a secondary choice)', async () => {
    const { services, user, actions } = await renderExplore();
    await listen(user);
    act(() => actions().openPractice({ voicingId: 'em7-open', fromVoicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Em to Em7' });
    expect(within(dialog).getByTestId('practice-listening')).toHaveTextContent('Strum Em, then change to Em7.');
    expect(within(dialog).getByTestId('practice-listening')).toHaveTextContent(LISTENING_LABEL);
    const l = services.listener();
    act(() => l.heard({ verdict: 'match' }));
    await waitFor(() => expect(within(dialog).getByTestId('practice-cycles')).toHaveTextContent('Clean changes heard: 0 of 3 · listening for Em7'));
    expect(within(dialog).getByRole('button', { name: 'Got it' })).not.toHaveAttribute('data-primary');
    act(() => l.heard({ verdict: 'close', perString: withStrings('em7-open', [{ string: 2, status: 'wrong-note', heardMidi: 52 }]) }));
    await waitFor(() =>
      expect(within(dialog).getByTestId('practice-strings')).toHaveTextContent('D string: heard E, Em7 wants D — lift your ring finger.'),
    );
    for (let i = 0; i < 3; i++) {
      act(() => l.heard({ verdict: 'match' }));
      act(() => l.heard({ verdict: 'match' }));
    }
    await waitFor(() => expect(within(dialog).getByTestId('practice-evidence')).toHaveAttribute('data-evidence', 'detected'));
    expect(within(dialog).getByTestId('practice-evidence')).toHaveTextContent('Heard by Harmonia: 3 clean changes from Em to Em7');
  });

  it('self-report is worded as the learner’s own report', async () => {
    const { user, actions } = await renderExplore();
    await listen(user);
    act(() => actions().openPractice({ voicingId: 'em-open' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Em' });
    await user.click(within(dialog).getByRole('button', { name: 'Skip' }));
    await user.click(within(dialog).getByRole('button', { name: 'I’m ready' }));
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    expect(within(dialog).getByTestId('practice-evidence')).toHaveAttribute('data-evidence', 'self-report');
    expect(within(dialog).getByTestId('practice-evidence')).toHaveTextContent('your own report, not something Harmonia heard');
  });
});

describe('tuner', () => {
  it('words for readings', () => {
    expect(tunerWords({ string: 1, stringCents: -12.4, stable: false })).toBe('A string: 12 cents flat — tune up a little');
    expect(tunerWords({ string: 0, stringCents: 31, stable: false })).toBe('low E string: 31 cents sharp — tune down');
    expect(tunerWords({ string: 5, stringCents: 2, stable: true })).toBe('high E string: in tune');
    expect(tunerWords({ string: 5, stringCents: 2, stable: false })).toBe('high E string: nearly there, hold it');
  });

  it('shows the needle, cents and the in-tune state from tuner readings, with an accessible readout', async () => {
    const { services, user } = await renderExplore({ tuner: true });
    const tuner = screen.getByTestId('tuner');
    await user.click(within(tuner).getByRole('button', { name: 'Listen to my guitar' }));
    await waitFor(() => expect(services.listener().tunerMode).toBe(true));
    const reading = (stringCents: number, stable: boolean) => ({
      frequency: 110,
      midi: 45,
      noteCents: stringCents,
      string: 1,
      stringMidi: 45,
      stringCents,
      confidence: 0.95,
      stable,
    });
    act(() => services.listener().emit({ type: 'note', time: 2, midi: 45, cents: -12, frequency: 109, confidence: 0.95, tuner: reading(-12, false) }));
    expect(within(tuner).getByTestId('tuner-string')).toHaveTextContent('A string');
    expect(within(tuner).getByTestId('tuner-cents')).toHaveTextContent('-12 cents');
    expect(within(tuner).getByTestId('tuner-readout')).toHaveTextContent('A string: 12 cents flat — tune up a little');
    expect(tuner.querySelector('[data-needle]')).toHaveAttribute('data-needle', '-12');
    act(() => services.listener().emit({ type: 'note', time: 3, midi: 45, cents: 1, frequency: 110, confidence: 0.95, tuner: reading(1, true) }));
    expect(within(tuner).getByTestId('tuner-cents')).toHaveTextContent('In tune');
    expect(within(tuner).getByTestId('tuner-readout')).toHaveTextContent('A string: in tune');
  });
});
