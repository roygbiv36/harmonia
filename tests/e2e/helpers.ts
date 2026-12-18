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
 * The Stop control of the current scene, shown only while something plays: the world controller's strum turns into
 * Stop while a phrase or a comparison plays, the songbook's pages have their brass Stop, and every other scene has "Stop
 * sound" in its top bar. There is no floating playback bar over the instrument.
 */
export function stopControl(page: Page): Locator {
  // While the songbook is open (a modal over the world), its own Stop is the one in reach.
  return page.locator(
    '[role="dialog"] [data-testid="songbook-stop"], ' +
      'body:not(:has([role="dialog"][aria-label="Lumen’s songbook"])) :is([data-testid="world-stop"], [data-testid="topbar-stop"])',
  );
}

/**
 * Opens the app and waits until the game world is ready on Moss Hollow with Em current. A first run starts at the
 * Listening Arch; it is skipped ("Skip intro") so specs start in free exploration; use `openFresh` to keep it.
 */
export async function openApp(page: Page): Promise<void> {
  await openFresh(page);
  const skip = page.getByRole('button', { name: 'Skip intro' });
  if (await skip.isVisible()) {
    await skip.click();
    await expect(skip).toHaveCount(0);
  }
  await expect(currentChord(page)).toHaveText('Em');
}

/** Opens the app without touching the first run (the Listening Arch). */
export async function openFresh(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByTestId('game-world')).toBeVisible();
}

/** The current chord's name (Lumen's stone, shown on the plaque above the instrument). */
export function currentChord(page: Page): Locator {
  return page.locator('#world-current-chord');
}

/** The game world viewport. */
export function worldView(page: Page): Locator {
  return page.getByTestId('world-view');
}

/** A reachable (or Lumen's own) chord stone in the world, by chord symbol. */
export function tile(page: Page, symbol: string): Locator {
  const escaped = symbol.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return worldView(page).getByRole('button', { name: new RegExp(`^${escaped}( on [^:]+)?:`) });
}

/** The stones Lumen can reach (every stone button except Lumen's own). */
export function neighbors(page: Page): Locator {
  return worldView(page).locator('button[data-stone]:not([data-role="current"])');
}

/** Aims at a neighbor stone, crosses with Go and waits for it to become the current chord. */
export async function selectNeighbor(page: Page, symbol: string): Promise<void> {
  await tile(page, symbol).click();
  await goButton(page).click();
  await expect(currentChord(page)).toHaveText(symbol);
}

/** Go on the aimed stone's card (the controller while aiming). */
export function goButton(page: Page): Locator {
  return page.getByTestId('aim-go');
}

/** The controller's strum (strums the chord Lumen stands on). */
export function playButton(page: Page): Locator {
  return page.getByTestId('world-strum');
}

/** Opens the strings on screen (the world shows a compact controller until asked, or until playing on screen). */
export async function openNeck(page: Page): Promise<void> {
  const world = page.getByTestId('game-world');
  if ((await world.getAttribute('data-neck')) !== 'open') await page.getByTestId('neck-toggle').click();
  await expect(world).toHaveAttribute('data-neck', 'open');
}

/** True when the game world is the current scene. */
async function inWorld(page: Page): Promise<boolean> {
  return (await page.getByTestId('game-world').count()) > 0;
}

/** Opens the world's pause menu (its one corner glyph) and returns it. */
export async function openMenu(page: Page): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: 'Paused' });
  if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Clicks an item of the world's pause menu (opening it first). */
export async function menuItem(page: Page, name: string | RegExp): Promise<void> {
  if (name !== 'Songbook') await closeSongbook(page);
  const menu = await openMenu(page);
  await menu.getByRole('button', { name, exact: typeof name === 'string' }).click();
}

/** Opens Settings: from the pause menu in the world, from the top bar elsewhere. */
export async function openSettings(page: Page): Promise<Locator> {
  await closeSongbook(page);
  if (await inWorld(page)) await menuItem(page, 'Settings');
  else await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Settings' });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Lumen's songbook (G3): the saved songs, the page for writing a song, learned shapes, a copy. A modal dialog. */
export function songbook(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Lumen’s songbook' });
}

/** Opens the songbook from the world's pause menu ("Songbook"), no-op when it is already open. */
export async function openSongbook(page: Page): Promise<Locator> {
  const book = songbook(page);
  if (!(await book.isVisible())) await menuItem(page, 'Songbook');
  await expect(book).toBeVisible();
  return book;
}

/** Closes the songbook (its "Close the book" clasp), if it is open. */
export async function closeSongbook(page: Page): Promise<void> {
  const book = songbook(page);
  if (await book.isVisible()) {
    await book.getByRole('button', { name: 'Close the book' }).click();
    await expect(book).toHaveCount(0);
  }
}

/** Turns the songbook's pages forward (‹ › page turns) until `target` is shown; back to the title page first. */
export async function turnToPage(page: Page, target: Locator): Promise<void> {
  const book = await openSongbook(page);
  if (await target.isVisible()) return;
  const prev = book.getByRole('button', { name: 'Previous page' });
  for (let i = 0; i < 60 && (await prev.getAttribute('aria-disabled')) !== 'true'; i++) await prev.click();
  const next = book.getByRole('button', { name: 'Next page' });
  for (let i = 0; i < 60 && !(await target.isVisible()); i++) {
    if ((await next.getAttribute('aria-disabled')) === 'true') break;
    await next.click();
  }
  await expect(target).toBeVisible();
}

/** The songbook page with this saved song's name. */
export function songPage(page: Page, name: string): Locator {
  return songbook(page).getByTestId('song-page').filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
}

/** Adds the chord Lumen stands on to the song being written (in the songbook: the world has no Add button), then closes it. */
export async function addToPhrase(page: Page): Promise<void> {
  await openPhrase(page);
  await page.locator('[data-phrase-add]').click();
  await closePhrase(page);
}

/** The songbook's page for writing a song (the phrase scene before G3). */
export function phraseScene(page: Page): Locator {
  return page.getByTestId('draft-page');
}

/** Opens the songbook at the page for writing a song (no-op when it is already shown). */
export async function openPhrase(page: Page): Promise<Locator> {
  const scene = phraseScene(page);
  await turnToPage(page, scene);
  return scene;
}

/** Closes the songbook if it is open (the page being written is kept, never saved by closing). */
export async function closePhrase(page: Page): Promise<void> {
  await closeSongbook(page);
}

/** The chords of the song being written, as tablets (on the songbook's writing page). */
export function sequenceStrip(page: Page): Locator {
  return page.getByRole('list', { name: 'Song chords' });
}

/** Chord symbols of the song being written, in order (opens the songbook at its writing page when needed). */
export async function sequenceSymbols(page: Page): Promise<string[]> {
  await openPhrase(page);
  const labels = await sequenceStrip(page)
    .getByRole('button', { name: /^[^,]+, \d+ beats?, position \d+/ })
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-label') ?? ''));
  return labels.map((l) => l.split(',')[0]!.trim());
}

/** The map glyph in the top bar (the archipelago map and the world). */
export function mapButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Map', exact: true });
}

/**
 * Navigates: the world (closing the songbook, or by the map glyph elsewhere); 'Library' opens the songbook at its title
 * page and 'Phrase' at its writing page (the Library and the phrase scene became the songbook).
 */
export async function goTo(page: Page, route: 'The world' | 'Library' | 'Phrase'): Promise<void> {
  if (route === 'The world') {
    await closeSongbook(page);
    if (!(await inWorld(page))) {
      await mapButton(page).click();
      await page.getByRole('button', { name: 'The world', exact: true }).click();
    }
    await expect(page.getByTestId('game-world')).toBeVisible();
    return;
  }
  if (!(await inWorld(page))) await goTo(page, 'The world');
  if (route === 'Phrase') await openPhrase(page);
  else await turnToPage(page, songbook(page).getByTestId('songbook-title'));
}

/** Drives the scripted listener (ADR 0016 testing seam; install with `installListenHook` before the app loads). */
export async function installListenHook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __HARMONIA_LISTEN_HOOK__: object }).__HARMONIA_LISTEN_HOOK__ = {};
  });
}

/** Opens the microphone through the session's one tap (the title screen) or the pause menu's Listening. */
export async function startListening(page: Page): Promise<void> {
  const invite = page.getByRole('button', { name: 'Tap anywhere, then pick up your guitar' });
  if (await invite.isVisible()) await invite.click();
  else {
    await openListening(page);
    await page.getByTestId('listen-menu').getByRole('button', { name: 'Listen to my guitar' }).click();
  }
  await expectListening(page);
}

/** Opens the pause menu's listening section (status, start or stop, the beta label, the tuner). */
export async function openListening(page: Page): Promise<Locator> {
  const menu = await openMenu(page);
  const section = page.getByTestId('listen-menu');
  if (!(await section.isVisible())) await menu.getByRole('button', { name: /^Listening:/ }).click();
  await expect(section).toBeVisible();
  return section;
}

/** The world is listening (Lumen's lantern ear glows; the status is in the pause menu). */
export async function expectListening(page: Page, timeout?: number): Promise<void> {
  await expect(page.getByTestId('game-world')).toHaveAttribute('data-listening', 'live', timeout ? { timeout } : undefined);
}

/** Presses "Enable sound" (the pause menu in the world) and waits until audio is unlocked. */
export async function enableSound(page: Page): Promise<void> {
  if (await inWorld(page)) {
    await menuItem(page, 'Enable sound');
    const menu = await openMenu(page);
    await expect(menu.getByRole('button', { name: 'Mute sound' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  } else {
    await page.getByRole('button', { name: 'Enable sound' }).click();
    await expect(page.getByRole('button', { name: 'Enable sound' })).toHaveCount(0);
  }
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
