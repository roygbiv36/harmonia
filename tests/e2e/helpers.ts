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

/** The always-visible playback bar (Stop / Pause / Resume while anything plays). */
export function playbackBar(page: Page): Locator {
  return page.getByRole('region', { name: 'Playback' });
}

/** Opens the app and waits until Explore is ready (Em selected). */
export async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(currentChord(page)).toHaveText('Em');
}

/** The large current-chord heading on Explore. */
export function currentChord(page: Page): Locator {
  return page.locator('#explore-current-chord');
}

/** The "Nearby chords" region. */
export function neighbors(page: Page): Locator {
  return page.getByRole('region', { name: 'Nearby chords' });
}

/** A neighbor tile (toggle button) by chord symbol. */
export function tile(page: Page, symbol: string): Locator {
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return neighbors(page).getByRole('button', { name: new RegExp(`^${escaped},`) });
}

/** Selects a neighbor tile and waits for it to become the current chord. */
export async function selectNeighbor(page: Page, symbol: string): Promise<void> {
  await tile(page, symbol).click();
  await expect(currentChord(page)).toHaveText(symbol);
}

/** The progression strip list. */
export function sequenceStrip(page: Page): Locator {
  return page.getByRole('list', { name: 'Sequence' });
}

/** Chord symbols of the sequence entries, in order. */
export async function sequenceSymbols(page: Page): Promise<string[]> {
  const labels = await sequenceStrip(page)
    .getByRole('button', { name: /^[^,]+, \d+ beats?, position \d+/ })
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  return labels.map((l) => l.split(',')[0]!.trim());
}

/** The main navigation. */
export function nav(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main' });
}

/** Navigates with the bottom navigation. */
export async function goTo(page: Page, route: 'Explore' | 'Journey' | 'Library'): Promise<void> {
  await nav(page).getByRole('button', { name: route }).click();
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
