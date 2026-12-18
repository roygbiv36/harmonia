/**
 * Component tests for the G2 islands' in-world mechanisms (garden, hearths, observatory): every mechanism has a
 * screen-reader name with its state, touch does what the guitar does (ask to sing, play a note), and the scenery
 * reflects the persistent world (open gate, camp by home, open dome).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { createInitialAppState } from '../../../../app/reducer';
import { createWorld, travelTo, cross, playHere, playNote, type GameCommand, type WorldState } from '../../../../game';
import { B3, C4 } from '../../../../game/islands/observatory';
import { ISLAND_MECHANISMS, ISLAND_SCENERY } from '../registry';

const S = { filters: { allowBarre: false, allowStretch: false, maxFingers: 3 } };
const game = createInitialAppState().game;

function mechanisms(world: WorldState) {
  const Mech = ISLAND_MECHANISMS[world.lumen.island]!;
  const run = vi.fn<(c: GameCommand) => void>();
  render(<Mech world={world} game={game} run={run} live={false} reducedMotion />);
  return run;
}

function scenery(world: WorldState, island: WorldState['lumen']['island']) {
  const Scenery = ISLAND_SCENERY[island]!;
  const { container } = render(
    <svg>
      <Scenery world={world} singing={null} />
    </svg>,
  );
  return container;
}

const at = (island: 'garden' | 'hearths' | 'observatory') => travelTo(createWorld({ introDone: true }), island, S).world;

describe('the Color Garden mechanisms', () => {
  it('names the Bloomwing, the flowers and the gate with their states; touching asks them to sing', () => {
    const run = mechanisms(at('garden'));
    fireEvent.click(screen.getByRole('button', { name: 'The Bloomwing: asleep. Ask it to sing.' }));
    expect(run).toHaveBeenLastCalledWith({ kind: 'ask', target: 'bloomwing' });
    fireEvent.click(screen.getByRole('button', { name: 'Am7 flower: closed. Hear Am7.' }));
    expect(run).toHaveBeenLastCalledWith({ kind: 'ask', target: 'flower-am7' });
    expect(screen.getByRole('img', { name: /^The garden gate: closed\. It opens for a chord that lifts just one finger from Am\.$/ })).toBeInTheDocument();
  });

  it('after Am → Am7 the gate is open in the scenery and in words; the flower is open', () => {
    const w = cross(at('garden'), 'am7-open', 'touch', S).world;
    mechanisms(w);
    expect(screen.getByRole('img', { name: /^The garden gate: open/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Am7 flower: open. Hear Am7.' })).toBeInTheDocument();
    const svg = scenery(w, 'garden');
    expect(svg.querySelector('[data-gate="open"] use')?.getAttribute('href')).toMatch(/isl-garden\.svg#garden-gate-open$/);
    expect(svg.querySelector('[data-flower="flower-am7"]')?.getAttribute('data-open')).toBe('true');
  });

  it('the befriended Bloomwing leaves its perch (it follows Lumen)', () => {
    let w = cross(at('garden'), 'a-open', 'touch', S).world;
    w = { ...w, companions: [...w.companions, 'bloomwing'] };
    mechanisms(w);
    expect(screen.queryByRole('button', { name: /The Bloomwing/ })).toBeNull();
  });

  it('every control is at least 44 px (size-12)', () => {
    mechanisms(at('garden'));
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/size-12/);
  });
});

describe('Twin Hearths mechanisms', () => {
  it('hearths sing their chords; once home is chosen the camp is named, and drawn by its hearth', () => {
    let w = at('hearths');
    let run = mechanisms(w);
    fireEvent.click(screen.getByRole('button', { name: 'G hearth: cold. Hear G.' }));
    expect(run).toHaveBeenLastCalledWith({ kind: 'ask', target: 'hearth-g' });
    w = playHere(w, 'em-open', 'touch').world;
    w = cross(w, 'g-open', 'touch', S).world;
    w = playHere(w, 'g-open', 'touch').world;
    document.body.innerHTML = '';
    run = mechanisms(w);
    expect(screen.getByRole('button', { name: 'G hearth: burning; home, the camp stands here. Hear G.' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^The camp: pitched by the G hearth\. G is home/ })).toBeInTheDocument();
    const svg = scenery(w, 'hearths');
    expect(svg.querySelector('[data-camp="g-open"]')).not.toBeNull();
    expect(svg.querySelector('[data-hearth="hearth-em"]')?.getAttribute('data-lit')).toBe('true');
  });
});

describe('the Quiet Observatory mechanisms', () => {
  it('ring lamps sing; the stars appear once the telescope swings and play their notes on the B string', () => {
    let w = at('observatory');
    let run = mechanisms(w);
    expect(screen.getByRole('img', { name: 'The telescope: resting; play Cmaj7, then C, to swing it.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /star/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "The telescope's C ring: dim. Hear C." }));
    expect(run).toHaveBeenLastCalledWith({ kind: 'ask', target: 'ring-c' });
    w = playHere(w, 'cmaj7-open', 'touch').world;
    w = cross(w, 'c-open', 'touch', S).world;
    document.body.innerHTML = '';
    run = mechanisms(w);
    expect(screen.getByRole('img', { name: 'The telescope: swung up toward the B and C stars.' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'B star: dark. Play the open B string.' }));
    expect(run).toHaveBeenLastCalledWith({ kind: 'note', midi: B3, string: 4, source: 'touch', shape: null });
    fireEvent.click(screen.getByRole('button', { name: 'C star: dark. Play the B string at fret 1.' }));
    expect(run).toHaveBeenLastCalledWith({ kind: 'note', midi: C4, string: 4, source: 'touch', shape: 'c-open' });
  });

  it('B → C opens the dome: the constellation is revealed', () => {
    let w = playHere(at('observatory'), 'cmaj7-open', 'touch').world;
    w = cross(w, 'c-open', 'touch', S).world;
    w = playNote(w, B3, 4, 'touch').world;
    w = playNote(w, C4, 4, 'touch').world;
    mechanisms(w);
    expect(screen.getByRole('img', { name: /^The sky dome: open\. A constellation points the way to the Falling Stones\.$/ })).toBeInTheDocument();
    const svg = scenery(w, 'observatory');
    expect(svg.querySelector('[data-scenery="observatory"]')?.getAttribute('data-dome')).toBe('open');
    expect(svg.querySelector('[data-constellation="true"]')?.getAttribute('opacity')).toBe('1');
  });
});
