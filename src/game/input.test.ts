import { aimInDirection, commandForHeard, commandForKey, commandForStoneTap, commandForStringTap, commandForSwipe, type InputContext } from './input';

const ctx = (over: Partial<InputContext> = {}): InputContext => ({
  current: 'em-open',
  aimed: null,
  lumenPos: { x: 0, y: 0 },
  reachable: [
    { stone: 'em7-open', pos: { x: 150, y: -40 } },
    { stone: 'e-open', pos: { x: -150, y: 10 } },
    { stone: 'gb-open', pos: { x: 10, y: 160 } },
  ],
  ...over,
});

describe('keyboard → commands', () => {
  it('arrows aim by direction, Enter crosses, Space strums, H/M/B/I, Escape cancels', () => {
    expect(commandForKey({ key: 'ArrowRight' }, ctx())).toEqual({ kind: 'aim', stone: 'em7-open' });
    expect(commandForKey({ key: 'ArrowLeft' }, ctx())).toEqual({ kind: 'aim', stone: 'e-open' });
    expect(commandForKey({ key: 'ArrowDown' }, ctx())).toEqual({ kind: 'aim', stone: 'gb-open' });
    expect(commandForKey({ key: 'Enter' }, ctx({ aimed: 'gb-open' }))).toEqual({ kind: 'cross', stone: 'gb-open', source: 'key' });
    expect(commandForKey({ key: 'Enter' }, ctx())).toEqual({ kind: 'aim', stone: 'em7-open' });
    expect(commandForKey({ key: ' ' }, ctx())).toEqual({ kind: 'strum', source: 'key' });
    expect(commandForKey({ key: 'h' }, ctx())).toEqual({ kind: 'hear' });
    expect(commandForKey({ key: 'M' }, ctx())).toEqual({ kind: 'map' });
    expect(commandForKey({ key: 'Backspace' }, ctx())).toEqual({ kind: 'back' });
    expect(commandForKey({ key: 'b' }, ctx())).toEqual({ kind: 'back' });
    expect(commandForKey({ key: 'i' }, ctx())).toEqual({ kind: 'where' });
    expect(commandForKey({ key: 'Escape' }, ctx({ aimed: 'e-open' }))).toEqual({ kind: 'cancel' });
    expect(commandForKey({ key: 'Escape' }, ctx())).toEqual({ kind: 'none' });
  });

  it('modifiers and Shift+arrows (camera pan) map to nothing', () => {
    expect(commandForKey({ key: 'ArrowRight', shiftKey: true }, ctx())).toEqual({ kind: 'none' });
    expect(commandForKey({ key: 'h', ctrlKey: true }, ctx())).toEqual({ kind: 'none' });
  });

  it('arrows cycle when nothing lies that way, so every stone is reachable', () => {
    const c = ctx({ aimed: 'em7-open' });
    // nothing further right of Em7: cycle to the next in order
    expect(aimInDirection(c, 'right')).toBe('e-open');
    expect(aimInDirection(ctx({ reachable: [] }), 'left')).toBeNull();
  });
});

describe('listening → commands (ADR 0016 verdicts)', () => {
  const heard = (o: Partial<Parameters<typeof commandForHeard>[0]>) => ({ verdict: null, expectedId: null, identifiedId: null, margin: 0, ...o });

  it('a verified match of the aimed stone crosses; a clear identification of any reachable stone crosses', () => {
    expect(commandForHeard(heard({ verdict: 'match', expectedId: 'gb-open' }), ctx({ aimed: 'gb-open' }))).toEqual({ kind: 'cross', stone: 'gb-open', source: 'heard' });
    expect(commandForHeard(heard({ verdict: 'not-yet', expectedId: 'em-open', identifiedId: 'em7-open', margin: 0.4 }), ctx())).toEqual({
      kind: 'cross',
      stone: 'em7-open',
      source: 'heard',
    });
  });

  it('a verified match of the expectation the world set (the one bridge from the threshold) crosses', () => {
    const landing = ctx({ current: null, reachable: [{ stone: 'em-open', pos: { x: 100, y: 0 } }] });
    expect(commandForHeard(heard({ verdict: 'match', expectedId: 'em-open' }), landing)).toEqual({ kind: 'cross', stone: 'em-open', source: 'heard' });
    expect(commandForHeard(heard({ verdict: 'not-yet', expectedId: 'em-open' }), landing)).toEqual({ kind: 'describe' });
  });

  it('playing the chord Lumen came from steps back (guitar-only play)', () => {
    const c = ctx({ previous: 'd-open' });
    expect(commandForHeard(heard({ verdict: 'not-yet', expectedId: 'em-open', identifiedId: 'd-open', margin: 0.4 }), c)).toEqual({ kind: 'back' });
    expect(commandForHeard(heard({ verdict: 'match', expectedId: 'd-open' }), c)).toEqual({ kind: 'back' });
    // a weak guess at it does nothing; the current stone is never "back"
    expect(commandForHeard(heard({ verdict: 'not-yet', expectedId: 'em-open', identifiedId: 'd-open', margin: 0.05 }), c)).toEqual({ kind: 'describe' });
    expect(commandForHeard(heard({ verdict: 'match', expectedId: 'em-open' }), ctx({ previous: 'em-open' }))).toEqual({ kind: 'strum', source: 'heard' });
  });

  it('a weak identification never moves Lumen', () => {
    expect(commandForHeard(heard({ verdict: 'not-yet', expectedId: 'em-open', identifiedId: 'em7-open', margin: 0.1 }), ctx())).toEqual({ kind: 'describe' });
  });

  it('a match of the current stone resonates; uncertain tilts the head; null does nothing', () => {
    expect(commandForHeard(heard({ verdict: 'match', expectedId: 'em-open' }), ctx())).toEqual({ kind: 'strum', source: 'heard' });
    expect(commandForHeard(heard({ verdict: 'uncertain', expectedId: 'em-open' }), ctx())).toEqual({ kind: 'tilt' });
    expect(commandForHeard(heard({}), ctx())).toEqual({ kind: 'none' });
  });

  it('unreachable identifications are only described', () => {
    expect(commandForHeard(heard({ verdict: 'not-yet', identifiedId: 'c-open', margin: 0.9 }), ctx())).toEqual({ kind: 'describe' });
  });
});

describe('touch → commands', () => {
  it('a swipe crosses to the aimed stone, otherwise strums', () => {
    expect(commandForSwipe(ctx({ aimed: 'e-open' }))).toEqual({ kind: 'cross', stone: 'e-open', source: 'touch' });
    expect(commandForSwipe(ctx())).toEqual({ kind: 'strum', source: 'touch' });
  });

  it('a string tap gives the note of the shown shape (open strings at the threshold)', () => {
    expect(commandForStringTap(2, ctx({ current: null }))).toEqual({ kind: 'note', midi: 50, string: 2, source: 'touch' });
    expect(commandForStringTap(2, ctx())).toEqual({ kind: 'note', midi: 52, string: 2, source: 'touch' }); // Em: D string fret 2 = E3
    expect(commandForStringTap(2, ctx({ aimed: 'em7-open' }))).toEqual({ kind: 'note', midi: 50, string: 2, source: 'touch' });
    expect(commandForStringTap(0, ctx({ current: 'd-open' }))).toEqual({ kind: 'none' }); // muted
  });

  it('stone taps: aim, tap again to cross, tap your own stone to strum, unreachable does nothing', () => {
    expect(commandForStoneTap('e-open', ctx())).toEqual({ kind: 'aim', stone: 'e-open' });
    expect(commandForStoneTap('e-open', ctx({ aimed: 'e-open' }))).toEqual({ kind: 'cross', stone: 'e-open', source: 'touch' });
    expect(commandForStoneTap('em-open', ctx())).toEqual({ kind: 'strum', source: 'touch' });
    expect(commandForStoneTap('c-open', ctx())).toEqual({ kind: 'none' });
  });
});
