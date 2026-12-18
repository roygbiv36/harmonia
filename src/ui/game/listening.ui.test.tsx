/**
 * Listening surfaces in the game (ADR 0016, G4 port of the former Explore listening tests), driven by the scripted
 * listener: listening in the pause menu (the microphone opens only from a tap), permission denied → touch with a calm
 * notice, per-string verdicts on the strings on screen, the uncertain strum, practice detected vs self-report and the
 * tuner readout. The heard crossings themselves are in GameWorld.test.tsx and src/app/world.test.ts.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, LISTENING_LABEL, UNCERTAIN_TEXT, useApp } from '../../app';
import type { AppActions, AppState } from '../../app';
import { FakeAudioEngine, createTestServices, withStrings, type TestServices } from '../../app/testing';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import { ShellContext } from '../shell/ShellContext';
import { PracticeOverlay } from '../world/overlays/PracticeOverlay';
import { TunerOverlay, tunerWords } from '../world/overlays/TunerOverlay';
import { GameWorld } from './GameWorld';

let actionsRef: AppActions | null = null;
let stateRef: AppState | null = null;
function Probe() {
  const app = useApp();
  actionsRef = app.actions;
  stateRef = app.state;
  return null;
}

async function renderGame(opts: { returning?: boolean; services?: TestServices; tuner?: boolean } = {}) {
  const repositories = { ...createMemoryRepositories(), mode: 'persistent' as const };
  if (opts.returning ?? true) await repositories.settings.update({ onboardingDone: true });
  const services = opts.services ?? createTestServices({ repositories });
  Object.assign(services, { repositories });
  const user = userEvent.setup();
  const shell = { openSettings: () => undefined, destinations: [], back: null, notices: true, openTuner: () => undefined };
  render(
    <AppProvider services={services} registerPwa={false}>
      <ShellContext.Provider value={shell}>
        <Probe />
        <GameWorld destinations={[]} onOpenSettings={() => undefined} />
        <PracticeOverlay />
        {opts.tuner ? <TunerOverlay open onClose={() => undefined} /> : null}
      </ShellContext.Provider>
    </AppProvider>,
  );
  await screen.findByTestId('game-world');
  return { services, user, actions: () => actionsRef!, state: () => stateRef! };
}

/** The pause menu's Listening tile (its name carries the status). */
async function listeningTile(user: ReturnType<typeof userEvent.setup>) {
  if (!screen.queryByRole('dialog', { name: 'Paused' })) await user.click(screen.getByRole('button', { name: 'Menu' }));
  return within(screen.getByRole('dialog', { name: 'Paused' })).getByRole('button', { name: /^Listening:/ });
}

async function listen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await listeningTile(user));
  await user.click(within(screen.getByTestId('listen-menu')).getByRole('button', { name: 'Listen to my guitar' }));
}

describe('listening in the pause menu', () => {
  it('opens the microphone only from the menu tap, says its status, and offers the headphones tip once', async () => {
    const { services, user, state } = await renderGame();
    const tile = await listeningTile(user);
    expect(tile).toHaveAccessibleName('Listening: Listening is off');
    await user.click(tile);
    const menu = screen.getByTestId('listen-menu');
    expect(menu).toHaveTextContent(LISTENING_LABEL);
    expect(services.createListener).not.toHaveBeenCalled();
    await user.click(within(menu).getByRole('button', { name: 'Listen to my guitar' }));
    await waitFor(() => expect(state().listening.status).toBe('live'));
    expect(services.listener().startCalls).toBe(1);
    expect(await listeningTile(user)).toHaveAccessibleName('Listening: Listening to your guitar');
    await user.click(within(screen.getByRole('dialog', { name: 'Paused' })).getByRole('button', { name: 'Resume' }));
    // The level shows on Lumen's listening ear; the one-time headphones tip is Lumen's own line.
    act(() => services.listener().emit({ type: 'level', time: 1, rms: 0.05 }));
    expect(state().listening.level).toBe(0.75);
    expect(screen.getByTestId('lumen-ear')).toBeInTheDocument();
    expect(screen.getByTestId('listen-tip')).toHaveTextContent(/headphones help/);
  });

  it('says "paused while Harmonia plays" while the app sounds', async () => {
    const audio = new FakeAudioEngine('ready');
    audio.holdPlayback = true;
    const { user, actions, state } = await renderGame({ services: createTestServices({ audio }) });
    await listen(user);
    await waitFor(() => expect(state().listening.status).toBe('live'));
    act(() => void actions().playCurrent());
    await waitFor(async () => expect(await listeningTile(user)).toHaveAccessibleName('Listening: Listening paused while Harmonia plays'));
    act(() => audio.finishPlayback());
    await waitFor(async () => expect(await listeningTile(user)).toHaveAccessibleName('Listening: Listening to your guitar'));
  });
});

describe('first run', () => {
  it('permission denied returns to touch with a calm notice', async () => {
    const services = createTestServices({ listenResult: 'denied' });
    const { user, state } = await renderGame({ returning: false, services });
    expect(screen.getByTestId('session-gate')).toHaveTextContent('Tap anywhere, then pick up your guitar');
    await user.click(screen.getByTestId('session-gate'));
    await waitFor(() => expect(state().listening.status).toBe('denied'));
    // Touch takes over: the strings on screen open and Lumen asks for a touch, not a strum.
    expect(screen.getByTestId('game-world')).toHaveAttribute('data-neck', 'open');
    expect(screen.getByTestId('world-invitation')).toHaveTextContent('Touch each string below, or swipe across all six.');
    expect(screen.getByTestId('listen-notice')).toHaveTextContent(/can’t use the microphone, and that’s fine/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('the strings on screen while listening', () => {
  it('show per-string verdicts after a wrong-note strum, in their names too', async () => {
    const { services, user, actions, state } = await renderGame();
    await act(async () => actions().worldVisit('arch'));
    await listen(user);
    await waitFor(() => expect(state().listening.status).toBe('live'));
    await user.click(screen.getByRole('button', { name: 'Strings on screen' }));
    // Lumen on Em (the arch's first stone, reached by touch).
    await act(async () => actions().worldCommand({ kind: 'cross', stone: 'em-open', source: 'touch' }));
    await waitFor(() => expect(state().world.lumen.stone).toBe('em-open'));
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
  });

  it('an uncertain strum leaves no marks, tilts Lumen’s head and says "strum again"', async () => {
    const { services, user, state } = await renderGame();
    await listen(user);
    await waitFor(() => expect(state().listening.status).toBe('live'));
    await user.click(screen.getByRole('button', { name: 'Strings on screen' }));
    act(() =>
      services.listener().heard({
        verdict: 'uncertain',
        perString: withStrings('em-open', [0, 1, 2, 3, 4, 5].map((s) => ({ string: s, status: 'uncertain' as const }))),
      }),
    );
    expect(await screen.findByTestId('world-tilt')).toHaveTextContent('strum again');
    expect(state().announcement).toBe(UNCERTAIN_TEXT);
    expect(screen.getByTestId('instrument').querySelector('[data-heard="present"]')).toBeNull();
  });
});

describe('practice by listening', () => {
  it('per-string feedback on a miss, then detected evidence (Got it stays, as a secondary choice)', async () => {
    const { services, user, actions } = await renderGame();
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
    const { user, actions } = await renderGame();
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
    const { services, user } = await renderGame({ tuner: true });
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
