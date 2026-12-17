import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Counters written by the instrumentation init script (see `instrument`). */
export interface Probe {
  getUserMedia: number;
  audioContexts: number;
  resumes: number;
  sourceStarts: number;
}

/**
 * Installs spies before any app script runs: getUserMedia calls, AudioContext constructions,
 * AudioContext.resume calls and AudioBufferSourceNode.start calls. Read them with `probe(page)`.
 * Every constructed AudioContext is also kept in `window.__audioContexts` (see `suspendAudio`).
 */
export async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counters = { getUserMedia: 0, audioContexts: 0, resumes: 0, sourceStarts: 0 };
    (window as unknown as { __probe: typeof counters }).__probe = counters;
    const contexts: AudioContext[] = [];
    (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts = contexts;

    const md = navigator.mediaDevices as MediaDevices | undefined;
    if (md && typeof md.getUserMedia === 'function') {
      const original = md.getUserMedia.bind(md);
      md.getUserMedia = (constraints?: MediaStreamConstraints) => {
        counters.getUserMedia += 1;
        return original(constraints);
      };
    }

    const host = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Native = host.AudioContext ?? host.webkitAudioContext;
    if (Native) {
      class CountingAudioContext extends Native {
        constructor(options?: AudioContextOptions) {
          super(options);
          counters.audioContexts += 1;
          contexts.push(this);
        }
      }
      const originalResume = Native.prototype.resume;
      Native.prototype.resume = function resume(this: AudioContext) {
        counters.resumes += 1;
        return originalResume.call(this);
      };
      if (host.AudioContext) host.AudioContext = CountingAudioContext;
      if (host.webkitAudioContext) host.webkitAudioContext = CountingAudioContext;
    }

    if (typeof AudioBufferSourceNode !== 'undefined') {
      const originalStart = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function start(this: AudioBufferSourceNode, ...args: number[]) {
        counters.sourceStarts += 1;
        return (originalStart as (...a: number[]) => void).apply(this, args);
      };
    }
  });
}

/** Current instrumentation counters. */
export function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => ({ ...(window as unknown as { __probe: Probe }).__probe }));
}

/**
 * Simulates an audio interruption (phone call, Siri, another app taking audio) by suspending every
 * AudioContext the app created. Requires `instrument(page)`.
 */
export async function suspendAudio(page: Page): Promise<void> {
  const count = await page.evaluate(async () => {
    const list = (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts;
    await Promise.all(list.map((ctx) => ctx.suspend()));
    return list.length;
  });
  expect(count, 'an AudioContext exists to suspend').toBeGreaterThan(0);
}

/** States of the AudioContexts the app created (requires `instrument(page)`). */
export function audioContextStates(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts.map((ctx) => ctx.state),
  );
}

/**
 * The Stop control of the current scene, shown only while something plays: the dock's Play turns into Stop in
 * Explore, the phrase scene has its brass Stop, and every other scene has "Stop sound" in its top bar. There is no
 * floating playback bar over the instrument.
 */
export function stopControl(page: Page): Locator {
  return page.locator('[data-testid="dock-stop"], [data-testid="phrase-stop"], [data-testid="topbar-stop"]');
}

/**
 * Opens the app and waits until the Explore scene is ready (Em current). A first-run storyboard is skipped
 * ("Skip intro") so specs start in free exploration; use `openFresh` to keep it.
 */
export async function openApp(page: Page): Promise<void> {
  await openFresh(page);
  const skip = page.getByRole('button', { name: 'Skip intro' });
  if (await skip.isVisible()) {
    await skip.click();
    await expect(skip).toHaveCount(0);
  }
}

/** Opens the app without touching the first-run storyboard. */
export async function openFresh(page: Page): Promise<void> {
  await page.goto('./');
  await expect(currentChord(page)).toHaveText('Em');
}

/** The current chord's name (inside the luminous central body of the scene). */
export function currentChord(page: Page): Locator {
  return page.locator('#explore-current-chord');
}

/** The semantic list of reachable chords (the constellation's bodies). */
export function neighbors(page: Page): Locator {
  return page.getByRole('list', { name: 'Nearby chords' });
}

/** A neighbor body (preview button) by chord symbol. */
export function tile(page: Page, symbol: string): Locator {
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return neighbors(page).getByRole('button', { name: new RegExp(`^${escaped},`) });
}

/** Previews a neighbor, commits it with "Move here" and waits for it to become the current chord. */
export async function selectNeighbor(page: Page, symbol: string): Promise<void> {
  await tile(page, symbol).click();
  await page.getByTestId('preview-card').getByRole('button', { name: 'Move here' }).click();
  await expect(currentChord(page)).toHaveText(symbol);
}

/** The scene's Play button (strums the current chord). */
export function playButton(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Scene controls' }).getByRole('button', { name: 'Play', exact: true });
}

/** The phrase scene (the brass phrase instrument). */
export function phraseScene(page: Page): Locator {
  return page.getByTestId('phrase-scene');
}

/** Opens the phrase scene from Explore's ribbon (no-op when it is already open). */
export async function openPhrase(page: Page): Promise<Locator> {
  const scene = phraseScene(page);
  if (!(await scene.isVisible())) await page.getByRole('button', { name: /^Your phrase/ }).click();
  await expect(scene).toBeVisible();
  return scene;
}

/** Leaves the phrase scene with its explicit Back control, if it is open. */
export async function closePhrase(page: Page): Promise<void> {
  const scene = phraseScene(page);
  if (await scene.isVisible()) {
    await page.getByRole('banner').getByRole('button', { name: /^Back to / }).click();
    await expect(scene).toHaveCount(0);
  }
}

/** The chords on the phrase instrument's orbit (inside the phrase scene). */
export function sequenceStrip(page: Page): Locator {
  return page.getByRole('list', { name: 'Phrase chords' });
}

/** Chord symbols of the phrase, in order (opens the phrase scene when needed). */
export async function sequenceSymbols(page: Page): Promise<string[]> {
  await openPhrase(page);
  const labels = await sequenceStrip(page)
    .getByRole('button', { name: /^[^,]+, \d+ beats?, position \d+/ })
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  return labels.map((l) => l.split(',')[0]!.trim());
}

/** The map glyph in the top bar (Explore, Journey, Library, Phrase). */
export function mapButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Map', exact: true });
}

/** Navigates with the map glyph (every scene has it; each non-Explore scene also has an explicit Back). */
export async function goTo(page: Page, route: 'Explore' | 'Journey' | 'Library' | 'Phrase'): Promise<void> {
  await mapButton(page).click();
  await page.getByRole('button', { name: route, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: route })).toBeAttached();
}

/** Presses "Enable sound" and waits until audio is unlocked. */
export async function enableSound(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Enable sound' }).click();
  await expect(page.getByRole('button', { name: 'Enable sound' })).toHaveCount(0);
}

/** Waits until at least `atLeast` buffer sources have started. */
export async function expectSourceStarts(page: Page, atLeast: number): Promise<void> {
  await expect.poll(async () => (await probe(page)).sourceStarts).toBeGreaterThanOrEqual(atLeast);
}

/**
 * Starts recording every message of the polite live region (later messages, such as the PWA "ready to work
 * offline" notice, may replace one before a test reads it). Read them with `announcements`.
 */
export async function recordAnnouncements(page: Page): Promise<void> {
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __announcements: string[] }).__announcements = log;
    const region = document.querySelector('[aria-live="polite"][aria-atomic="true"]');
    if (!region) return;
    new MutationObserver(() => log.push(region.textContent ?? '')).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
}

/** Messages recorded since `recordAnnouncements`. */
export function announcements(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __announcements?: string[] }).__announcements ?? []);
}
