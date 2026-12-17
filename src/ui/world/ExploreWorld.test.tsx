import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppProvider, useApp } from '../../app';
import type { AppActions } from '../../app';
import { createTestServices, type TestServices } from '../../app/testing';
import { requireVoicing } from '../../catalog';
import { createMemoryRepositories } from '../../persistence/memoryRepositories';
import type { Repositories } from '../../persistence/types';
import { LiveRegion } from '../components';
import { PracticeOverlay } from './overlays';
import { ExploreWorld } from './ExploreWorld';
import { instrumentGeometry, laneCenter } from './model';

function persistentRepositories(): Repositories {
  return { ...createMemoryRepositories(), mode: 'persistent' };
}

let lastRoute: string | null = null;

function ActionsProbe({ onActions }: { onActions: (a: AppActions) => void }) {
  const { state, actions } = useApp();
  lastRoute = state.route;
  onActions(actions);
  return null;
}

function Announcer() {
  return <LiveRegion message={useApp().state.announcement} />;
}

async function renderWorld(
  opts: { onboardingDone?: boolean; handedness?: 'left' | 'right'; services?: TestServices } = {},
) {
  const repositories = persistentRepositories();
  await repositories.settings.update({
    onboardingDone: opts.onboardingDone ?? true,
    handedness: opts.handedness ?? 'right',
  });
  const services = opts.services ?? createTestServices({ repositories });
  if (opts.services) Object.assign(services, { repositories });
  let actions: AppActions | null = null;
  const user = userEvent.setup();
  render(
    <AppProvider services={services} registerPwa={false}>
      <ActionsProbe onActions={(a) => (actions = a)} />
      <ExploreWorld destinations={[]} onOpenSettings={() => undefined} />
      <PracticeOverlay />
      <Announcer />
    </AppProvider>,
  );
  await screen.findByRole('heading', { level: 1, name: 'Explore' });
  await screen.findByRole('button', { name: /current chord/ });
  return { services, repositories, user, actions: () => actions! };
}

function currentChordName(): string {
  return document.getElementById('explore-current-chord')!.textContent ?? '';
}

function bodies(): HTMLElement[] {
  return within(screen.getByRole('list', { name: 'Nearby chords' })).queryAllByRole('button', { name: /Preview/ });
}

function body(name: string): HTMLElement {
  return within(screen.getByRole('list', { name: 'Nearby chords' })).getByRole('button', {
    name: new RegExp(`^${name.replace(/[/]/g, '\\/')},`),
  });
}

/** Pixel position of a string lane in the instrument (jsdom has no layout: the fallback 360×280 box is used). */
function lanePoint(stringIndex: number, handedness: 'left' | 'right' = 'right') {
  const g = instrumentGeometry({ width: 360, height: 280, orientation: 'portrait', handedness, showNotes: false });
  return { clientX: laneCenter(g, stringIndex), clientY: (g.alongs[1]! + g.alongs[2]!) / 2 };
}

function instrument(): HTMLElement {
  return screen.getByTestId('instrument');
}

describe('Instrument', () => {
  it('labels each string button with string, name, fret, finger and sounding pitch', async () => {
    await renderWorld();
    const strings = within(screen.getByRole('group', { name: /^Strings of Em/ })).getAllByRole('button');
    expect(strings).toHaveLength(6);
    expect(strings[0]).toHaveAccessibleName(/^Play string 6, low E: open, sounds E/);
    expect(strings[1]).toHaveAccessibleName(/^Play string 5, A: fret 2, middle finger \(2\), sounds B/);
    expect(strings[2]).toHaveAccessibleName(/^Play string 4, D: fret 2, ring finger \(3\), sounds E/);
  });

  it('first touch on a string (locked audio) enables sound, then plays that string, in the same gesture', async () => {
    const { services } = await renderWorld();
    expect(services.audio.getSnapshot().status).toBe('locked');
    const p = lanePoint(1);
    fireEvent.pointerDown(instrument(), { ...p, pointerId: 1, pointerType: 'touch', button: 0 });
    // A touch press is not a user activation: nothing is created yet.
    expect(services.audio.unlock).not.toHaveBeenCalled();
    fireEvent.pointerUp(instrument(), { ...p, pointerId: 1, pointerType: 'touch' });
    expect(services.audio.unlock).toHaveBeenCalled();
    await waitFor(() => expect(services.audio.playString).toHaveBeenCalledTimes(1));
    expect(services.audio.playString).toHaveBeenCalledWith(requireVoicing('em-open'), 1);
  });

  it('with sound on, a press plucks at once; a swipe across three strings strums the chord', async () => {
    const { services, user } = await renderWorld();
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await waitFor(() => expect(services.audio.getSnapshot().status).toBe('ready'));
    fireEvent.pointerDown(instrument(), { ...lanePoint(5), pointerId: 2, pointerType: 'touch', button: 0 });
    await waitFor(() => expect(services.audio.playString).toHaveBeenCalledWith(requireVoicing('em-open'), 5));
    fireEvent.pointerUp(instrument(), { ...lanePoint(5), pointerId: 2 });

    fireEvent.pointerDown(instrument(), { ...lanePoint(0), pointerId: 3, pointerType: 'touch', button: 0 });
    fireEvent.pointerMove(instrument(), { ...lanePoint(1), pointerId: 3 });
    expect(services.audio.playVoicing).not.toHaveBeenCalled();
    fireEvent.pointerMove(instrument(), { ...lanePoint(2), pointerId: 3 });
    await waitFor(() => expect(services.audio.playVoicing).toHaveBeenCalledTimes(1));
    fireEvent.pointerUp(instrument(), { ...lanePoint(2), pointerId: 3 });
  });

  it('keyboard Enter on a string button plays it (unlocking first) and the Play button strums', async () => {
    const { services, user } = await renderWorld();
    const strings = within(screen.getByRole('group', { name: /^Strings of Em/ })).getAllByRole('button');
    strings[3]!.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(services.audio.playString).toHaveBeenCalledWith(requireVoicing('em-open'), 3));
    expect(services.audio.unlock).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(services.audio.playVoicing).toHaveBeenCalled());
  });

  it('a muted string says so and plays nothing', async () => {
    const { services, actions } = await renderWorld();
    await act(() => actions().selectVoicing('c-open', { audition: false }));
    const low = within(screen.getByRole('group', { name: /^Strings of C/ })).getAllByRole('button')[0]!;
    expect(low).toHaveAccessibleName(/String 6, low E: muted/);
    fireEvent.click(low, { detail: 0 });
    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('muted'));
    expect(services.audio.playString).not.toHaveBeenCalled();
  });

  it('preview overlay: kept fingers anchored, departing fingers fade, destination markers appear', async () => {
    const { user } = await renderWorld();
    await user.click(body('Em7'));
    const dots = [...instrument().querySelectorAll('[data-dot]')].map((d) => ({
      state: d.getAttribute('data-dot'),
      finger: d.getAttribute('data-finger'),
      string: d.getAttribute('data-string'),
    }));
    expect(dots).toContainEqual({ state: 'anchored', finger: '2', string: '1' });
    expect(dots).toContainEqual({ state: 'departing', finger: '3', string: '2' });
    expect(dots.some((d) => d.state === 'arriving')).toBe(false); // Em7 only lifts a finger
    const mark = instrument().querySelector('[data-mark][data-next="open"]');
    expect(mark).not.toBeNull();
  });

  it('notes glyph toggles note names; left hand mirrors with an explicit label', async () => {
    const { user } = await renderWorld({ handedness: 'left' });
    expect(screen.getByText('Mirrored for left hand')).toBeInTheDocument();
    const strings = within(screen.getByRole('group', { name: /high E first/ })).getAllByRole('button');
    expect(strings[0]).toHaveAccessibleName(/string 1, high E/i);
    expect(instrument().querySelector('[data-note]')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Notes' }));
    await waitFor(() => expect(instrument().querySelectorAll('[data-note]')).toHaveLength(6));
    expect(screen.getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Constellation', () => {
  it('lists reachable chords with movement and shared notes; the current chord is a playable body', async () => {
    await renderWorld();
    expect(currentChordName()).toBe('Em');
    const list = bodies();
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(list.length).toBeLessThanOrEqual(5);
    expect(body('Em7')).toHaveAccessibleName('Em7, 1 finger moves, keeps E, G, B. Preview');
    expect(screen.getByRole('button', { name: 'Em, current chord. Play' })).toBeInTheDocument();
  });

  it('preview, then Move here commits; Back returns', async () => {
    const { services, user } = await renderWorld();
    await user.click(body('Em7'));
    expect(body('Em7')).toHaveAttribute('aria-pressed', 'true');
    expect(currentChordName()).toBe('Em'); // previewing never commits
    const card = screen.getByRole('group', { name: 'Preview of Em7' });
    expect(card).toHaveTextContent('1 finger moves · keeps E, G, B');
    expect(card).toHaveTextContent('5 strings stay the same');
    expect(services.audio.playVoicing).not.toHaveBeenCalled(); // sound is off: preview is silent
    await user.click(within(card).getByRole('button', { name: 'Move here' }));
    expect(currentChordName()).toBe('Em7');
    expect(screen.getByRole('button', { name: 'Em7, current chord. Play' })).toHaveFocus();
    expect(screen.getByTestId('transition-dock')).toHaveTextContent('From Em: 1 finger moved');
    await user.click(screen.getByRole('button', { name: 'Back to Em' }));
    expect(currentChordName()).toBe('Em');
  });

  it('previewing with sound on auditions the chord quietly; Compare and Practice work from the card', async () => {
    const { services, user } = await renderWorld();
    await user.click(screen.getByRole('button', { name: 'Enable sound' }));
    await waitFor(() => expect(services.audio.getSnapshot().status).toBe('ready'));
    await user.click(body('E'));
    await waitFor(() => expect(services.audio.playVoicing).toHaveBeenCalledWith(requireVoicing('e-open')));
    await user.click(screen.getByRole('button', { name: 'Compare with E' }));
    await waitFor(() => expect(services.audio.compare).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Practice Em to E' }));
    expect(screen.getByRole('dialog', { name: /Practice Em to E/ })).toBeInTheDocument();
  });

  it('keyboard: Tab to a body, arrows move between bodies, Enter previews, Escape cancels and restores focus', async () => {
    const { user } = await renderWorld();
    const first = bodies()[0]!;
    first.focus();
    await user.keyboard('{ArrowRight}');
    const second = document.activeElement as HTMLElement;
    expect(second).not.toBe(first);
    expect(bodies()).toContain(second);
    await user.keyboard('{ArrowLeft}');
    expect(first).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(first).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('preview-card')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('preview-card')).not.toBeInTheDocument();
    await waitFor(() => expect(bodies()[0]).toHaveFocus());
  });

  it('Cancel preview returns to the current chord without moving', async () => {
    const { user } = await renderWorld();
    await user.click(body('Em7'));
    await user.click(screen.getByRole('button', { name: 'Cancel preview' }));
    expect(screen.queryByTestId('preview-card')).not.toBeInTheDocument();
    expect(currentChordName()).toBe('Em');
    expect(document.querySelector('[aria-live="polite"][aria-atomic="true"]')).toHaveTextContent('Preview cancelled');
  });

  it('a legend explains path width and pattern on demand', async () => {
    const { user } = await renderWorld();
    await user.click(screen.getByRole('button', { name: 'Legend' }));
    expect(screen.getByText('Wide: one finger moves')).toBeInTheDocument();
    expect(screen.getByText('Solid: 3+ notes kept')).toBeInTheDocument();
  });
});

describe('First-run storyboard', () => {
  it('Touch a string → Em7 emerges → preview → commit → two choices → keep the path as a phrase (bloom)', async () => {
    const { services, repositories, user } = await renderWorld({ onboardingDone: false });
    const story = () => screen.getByTestId('storyboard');
    // Listening is offered first (ADR 0016); touch stays one tap away.
    expect(story()).toHaveTextContent('Strum your guitar');
    expect(within(story()).getByRole('button', { name: 'Listen to my guitar' })).toBeInTheDocument();
    await user.click(within(story()).getByRole('button', { name: 'Play on screen instead' }));
    expect(story()).toHaveTextContent('Touch a string');
    expect(services.createListener).not.toHaveBeenCalled();
    expect(bodies()).toHaveLength(0);

    const p = lanePoint(0);
    fireEvent.pointerDown(instrument(), { ...p, pointerId: 1, pointerType: 'touch', button: 0 });
    fireEvent.pointerUp(instrument(), { ...p, pointerId: 1, pointerType: 'touch' });
    await waitFor(() => expect(story()).toHaveTextContent('Change one finger. Hear what happens.'));
    expect(bodies().map((b) => b.getAttribute('data-body'))).toEqual(['em7-open']);

    await user.click(body('Em7'));
    expect(screen.getByTestId('preview-card')).toHaveTextContent('The kept notes stay lit');
    await user.click(screen.getByRole('button', { name: 'Move here' }));
    expect(currentChordName()).toBe('Em7');
    await waitFor(() => expect(story()).toHaveTextContent('Two more paths open'));
    expect(bodies()).toHaveLength(2);
    expect(bodies().map((b) => b.getAttribute('data-body'))).not.toContain('em-open');

    await user.click(bodies()[0]!);
    await user.click(screen.getByRole('button', { name: 'Move here' }));
    await waitFor(() => expect(story()).toHaveTextContent('Keep this path as a phrase?'));
    await user.click(screen.getByRole('button', { name: 'Keep this path' }));
    await waitFor(() => expect(screen.queryByTestId('storyboard')).not.toBeInTheDocument());
    expect(await screen.findByTestId('ribbon-bloom')).toBeInTheDocument();
    expect(screen.getByTestId('phrase-ribbon')).toHaveAccessibleName(/^Your phrase:\s*Em,\s*Em7,\s*\S+\.\s*1 saved\.\s*Open$/);
    expect((await repositories.settings.get()).onboardingDone).toBe(true);
    expect(await repositories.sequences.list()).toHaveLength(1);
    expect(services.createMic).not.toHaveBeenCalled();
  });

  it('every step can be skipped: Skip intro opens free exploration at once and is remembered', async () => {
    const { repositories, user } = await renderWorld({ onboardingDone: false });
    await user.click(screen.getByRole('button', { name: 'Skip intro' }));
    expect(screen.queryByTestId('storyboard')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Em, current chord. Play' })).toHaveFocus();
    expect(bodies().length).toBeGreaterThanOrEqual(3);
    await waitFor(async () => expect((await repositories.settings.get()).onboardingDone).toBe(true));
  });
  it('the phrase ribbon opens the phrase scene (no sheet); the dock Play turns into Stop while sound plays', async () => {
    const services = createTestServices();
    services.audio.holdPlayback = true;
    const { user, actions } = await renderWorld({ services });
    await act(async () => {
      await actions().enableSound();
    });
    await user.click(screen.getByRole('button', { name: 'Add to sequence' }));
    const ribbon = screen.getByTestId('phrase-ribbon');
    expect(ribbon).not.toHaveAttribute('aria-haspopup');
    const play = screen.getByTestId('dock-play');
    await user.click(play);
    const stop = await screen.findByTestId('dock-stop');
    expect(stop).toHaveAccessibleName('Stop');
    expect(stop).toHaveFocus();
    await user.click(stop);
    expect(services.audio.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('dock-play')).toBeInTheDocument());
    await user.click(ribbon);
    await waitFor(() => expect(lastRoute).toBe('phrase'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Instrument — R4 semantics', () => {
  function strings(): HTMLElement[] {
    return within(screen.getByRole('group', { name: /^Strings of/ })).getAllByRole('button');
  }

  it('the six strings are one Tab stop; arrow keys, Home and End move between them', async () => {
    const { user } = await renderWorld();
    const list = strings();
    expect(list.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    list[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(list[1]).toHaveFocus();
    expect(list[1]!.tabIndex).toBe(0);
    expect(list[0]!.tabIndex).toBe(-1);
    await user.keyboard('{End}');
    expect(list[5]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(list[0]).toHaveFocus();
  });

  it('while previewing, a string that will change says where it goes', async () => {
    const { user } = await renderWorld();
    await user.click(body('Em7'));
    const d = strings()[2]!;
    expect(d).toHaveAccessibleName(/^Play string 4, D: fret 2, ring finger \(3\), sounds E; then open, sounds D — ring finger \(3\) lifted from fret 2$/);
    expect(strings()[0]).not.toHaveAccessibleName(/then/);
  });

  it('colour means pitch: after Em → Em7 the changed open D string is ringed; the kept finger is not', async () => {
    const { user } = await renderWorld();
    await user.click(body('Em7'));
    await user.click(screen.getByRole('button', { name: 'Move here' }));
    const nut = instrument().querySelector('[data-mark][data-changed="true"]');
    expect(nut).not.toBeNull();
    expect(instrument().querySelector('[data-dot][data-string="1"]')!.getAttribute('data-pitch')).toBeNull();
    // the voice under the body is a rose diamond only for the changed string
    expect(document.querySelector('[data-voice="2"]')!.getAttribute('data-state')).toBe('changed');
    expect(document.querySelector('[data-voice="1"]')!.getAttribute('data-state')).toBe('kept');
  });

  it('a new finger on the same note gets the outline cue, not rose (Em → Cmaj7: D string fret 2)', async () => {
    const { user, actions } = await renderWorld();
    await act(async () => {
      await actions().selectVoicing('cmaj7-open');
    });
    await waitFor(() => expect(currentChordName()).toBe('Cmaj7'));
    void user;
    const dDot = instrument().querySelector('[data-dot][data-string="2"]')!;
    expect(dDot.getAttribute('data-finger')).toBe('2');
    expect(dDot.getAttribute('data-pitch')).toBe('same-new-finger');
    const aDot = instrument().querySelector('[data-dot][data-string="1"]')!;
    expect(aDot.getAttribute('data-pitch')).toBe('changed'); // A string: B → C
  });

  it('first-run "change one finger": the finger that would lift is hinted on the neck, near the invitation', async () => {
    await renderWorld({ onboardingDone: false });
    const p = lanePoint(1); // first touch
    fireEvent.pointerDown(instrument(), { ...p, pointerId: 1, pointerType: 'touch', button: 0 });
    fireEvent.pointerUp(instrument(), { ...p, pointerId: 1, pointerType: 'touch' });
    await waitFor(() => expect(screen.getByTestId('storyboard')).toHaveAttribute('data-step', 'emerge'));
    expect(instrument().querySelector('[data-hint="2"]')).not.toBeNull();
    expect(document.querySelector('[data-path="em7-open"]')!.getAttribute('data-invited')).toBe('true');
  });
});
