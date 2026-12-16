import { render, screen, within } from '@testing-library/react';
import { requireVoicing } from '../../catalog';
import type { Voicing } from '../../domain';
import { FretboardDiagram } from './FretboardDiagram';

const em = requireVoicing('em-open');
const e = requireVoicing('e-open');
const c = requireVoicing('c-open');
const cmaj7 = requireVoicing('cmaj7-open');

function items(container: HTMLElement): string[] {
  const list = container.querySelector('ul');
  if (!list) throw new Error('no description list');
  return within(list).getAllByRole('listitem').map((li) => li.textContent ?? '');
}

function stringCoord(container: HTMLElement, s: number, attr: 'x1' | 'y1'): number {
  const line = container.querySelector(`line[data-string="${s}"]`);
  if (!line) throw new Error(`no string ${s}`);
  return Number(line.getAttribute(attr));
}

describe('FretboardDiagram', () => {
  it('is an SVG image named after the chord', () => {
    render(<FretboardDiagram voicing={em} />);
    const img = screen.getByRole('img', { name: 'Em chord diagram' });
    expect(img.tagName.toLowerCase()).toBe('svg');
  });

  it('accepts a custom title', () => {
    render(<FretboardDiagram voicing={em} title="Current chord: Em" />);
    expect(screen.getByRole('img', { name: 'Current chord: Em' })).toBeInTheDocument();
  });

  it('describes em-open string by string, low E first', () => {
    const { container } = render(<FretboardDiagram voicing={em} />);
    const list = container.querySelector('ul')!;
    expect(list).toHaveClass('sr-only');
    expect(items(container)).toEqual([
      'String 6, low E: open, sounds E',
      'String 5, A: fret 2, middle finger (2), sounds B',
      'String 4, D: fret 2, ring finger (3), sounds E',
      'String 3, G: open, sounds G',
      'String 2, B: open, sounds B',
      'String 1, high E: open, sounds E',
    ]);
  });

  it('describes c-open with string 6 muted and draws a muted marker', () => {
    const { container } = render(<FretboardDiagram voicing={c} />);
    expect(items(container)[0]).toBe('String 6, low E: muted, not played');
    expect(items(container)[1]).toBe('String 5, A: fret 3, ring finger (3), sounds C');
    expect(container.querySelector('[data-marker="muted"][data-string-index="0"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-marker="open"]')).toHaveLength(2);
  });

  it('draws numbered finger dots, open markers, nut and fret numbers', () => {
    const { container } = render(<FretboardDiagram voicing={em} />);
    const dots = container.querySelectorAll('[data-dot]');
    expect([...dots].map((d) => d.getAttribute('data-dot'))).toEqual(['1', '2']);
    expect(dots[0]!.textContent).toBe('2');
    expect(dots[1]!.textContent).toBe('3');
    expect(container.querySelectorAll('[data-marker="open"]')).toHaveLength(4);
    expect(container.querySelector('[data-fret-wire="0"]')).toHaveClass('stroke-ink');
    expect([...container.querySelectorAll('[data-fret-number]')].map((t) => t.textContent)).toEqual(['1', '2', '3', '4']);
  });

  it('shows string labels by default and pitch names on request', () => {
    const { container, rerender } = render(<FretboardDiagram voicing={e} />);
    const labels = [...container.querySelectorAll('[data-lane="label"]')].map((t) => t.textContent);
    expect(labels).toEqual(['E', 'A', 'D', 'G', 'B', 'E']);
    expect(container.querySelector('[data-lane="pitch"]')).toBeNull();
    rerender(<FretboardDiagram voicing={e} showPitchNames />);
    const pitches = [...container.querySelectorAll('[data-lane="pitch"]')].map((t) => t.textContent);
    expect(pitches).toEqual(['E', 'B', 'E', 'G\u266F', 'B', 'E']);
    rerender(<FretboardDiagram voicing={e} showStringLabels={false} />);
    expect(container.querySelector('[data-lane="label"]')).toBeNull();
  });

  describe('transitions', () => {
    it('em-open → e-open: finger 1 added on the G string at fret 1 is marked changed, others retained', () => {
      const { container } = render(<FretboardDiagram voicing={e} previous={em} />);
      const added = container.querySelector('[data-dot="3"]')!;
      expect(added).toHaveAttribute('data-state', 'added');
      expect(added).toHaveAttribute('data-finger', '1');
      expect(added.querySelector('circle')).toHaveClass('fill-changed');
      expect(added.querySelector('polygon')).not.toBeNull(); // diamond outline
      for (const s of ['1', '2']) {
        const dot = container.querySelector(`[data-dot="${s}"]`)!;
        expect(dot).toHaveAttribute('data-state', 'retained');
        expect(dot.querySelector('circle')).toHaveClass('fill-accent');
        expect(dot.querySelector('polygon')).toBeNull();
      }
      const cues = [...container.querySelectorAll('[data-lane="cue"]')];
      expect(cues.map((t) => [t.getAttribute('data-string-index'), t.textContent])).toEqual([['3', 'new']]);
      expect(items(container)[3]).toBe('String 3, G: fret 1, index finger (1), sounds G sharp — new');
      expect(items(container)[1]).toBe('String 5, A: fret 2, middle finger (2), sounds B');
    });

    it('c-open → cmaj7-open: finger 1 lifted is a dashed hollow circle at the old spot with a "lifted" label', () => {
      const { container } = render(<FretboardDiagram voicing={cmaj7} previous={c} />);
      const lifted = container.querySelector('[data-lifted="4"]')!;
      expect(lifted).toHaveAttribute('data-finger', '1');
      const ring = lifted.querySelector('circle')!;
      expect(ring).toHaveAttribute('stroke-dasharray');
      expect(ring).toHaveClass('stroke-changed');
      expect(ring).not.toHaveClass('fill-changed');
      // The B string is now open: the open marker gets the changed style.
      const marker = container.querySelector('[data-marker="open"][data-string-index="4"]')!;
      expect(marker).toHaveAttribute('data-changed', 'true');
      expect(container.querySelector('[data-marker="open"][data-string-index="3"]')).not.toHaveAttribute('data-changed');
      const cue = container.querySelector('[data-lane="cue"][data-string-index="4"]');
      expect(cue).toHaveTextContent('lifted');
      expect(items(container)[4]).toBe('String 2, B: open, sounds B — index finger (1) lifted from fret 1');
      // Retained fingers 2 and 3 stay plain.
      expect(container.querySelector('[data-dot="1"]')).toHaveAttribute('data-state', 'retained');
      expect(container.querySelector('[data-dot="2"]')).toHaveAttribute('data-state', 'retained');
    });

    it('marks a string whose open/muted state changed', () => {
      const am = requireVoicing('am-open');
      const { container } = render(<FretboardDiagram voicing={am} previous={em} />);
      expect(container.querySelector('[data-marker="muted"][data-string-index="0"]')).toHaveAttribute('data-changed', 'true');
      expect(container.querySelector('[data-lane="cue"][data-string-index="0"]')).toHaveTextContent('changed');
      expect(items(container)[0]).toBe('String 6, low E: muted, not played — changed (was open)');
    });

    it('marks moved fingers', () => {
      const am = requireVoicing('am-open');
      const { container } = render(<FretboardDiagram voicing={am} previous={e} />);
      expect(container.querySelector('[data-dot="2"]')).toHaveAttribute('data-state', 'moved');
      expect(container.querySelector('[data-lane="cue"][data-string-index="2"]')).toHaveTextContent('moved');
    });

    it('has no cues without a previous shape', () => {
      const { container } = render(<FretboardDiagram voicing={e} />);
      expect(container.querySelector('[data-lane="cue"]')).toBeNull();
      expect(container.querySelector('[data-dot="3"]')).toHaveAttribute('data-state', 'plain');
    });
  });

  describe('geometry', () => {
    it('portrait: low E on the left, nut at the top', () => {
      const { container } = render(<FretboardDiagram voicing={em} />);
      expect(stringCoord(container, 0, 'x1')).toBeLessThan(stringCoord(container, 5, 'x1'));
      const xs = [0, 1, 2, 3, 4, 5].map((s) => stringCoord(container, s, 'x1'));
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      const nut = container.querySelector('line[data-fret-wire="0"]')!;
      const last = container.querySelector('line[data-fret-wire="4"]')!;
      expect(Number(nut.getAttribute('y1'))).toBeLessThan(Number(last.getAttribute('y1')));
      expect(Number(nut.getAttribute('y1'))).toBe(Number(nut.getAttribute('y2'))); // horizontal nut
    });

    it('landscape: low E at the bottom, nut at the left', () => {
      const { container } = render(<FretboardDiagram voicing={em} orientation="landscape" />);
      expect(stringCoord(container, 0, 'y1')).toBeGreaterThan(stringCoord(container, 5, 'y1'));
      const nut = container.querySelector('line[data-fret-wire="0"]')!;
      const last = container.querySelector('line[data-fret-wire="4"]')!;
      expect(Number(nut.getAttribute('x1'))).toBeLessThan(Number(last.getAttribute('x1')));
      expect(Number(nut.getAttribute('x1'))).toBe(Number(nut.getAttribute('x2'))); // vertical nut
      const [, , w, h] = screen.getByRole('img').getAttribute('viewBox')!.split(' ').map(Number);
      expect(w!).toBeGreaterThan(h!);
      // The description list keeps low E first regardless of orientation.
      expect(items(container)[0]).toBe('String 6, low E: open, sounds E');
    });

    it('left-handed portrait mirrors horizontally, labels every string and shows the caption', () => {
      const { container } = render(<FretboardDiagram voicing={em} handedness="left" showStringLabels={false} />);
      expect(screen.getByText('Mirrored for left hand')).toBeVisible();
      expect(stringCoord(container, 0, 'x1')).toBeGreaterThan(stringCoord(container, 5, 'x1'));
      // Labels and string numbers drawn even though showStringLabels is false.
      const labels = [...container.querySelectorAll('[data-lane="label"]')];
      expect(labels).toHaveLength(6);
      const numbers = [...container.querySelectorAll('[data-lane="number"]')];
      const byX = [...numbers].sort((a, b) => Number(a.getAttribute('x')) - Number(b.getAttribute('x')));
      expect(byX.map((n) => n.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(items(container)[0]).toBe('String 6, low E: open, sounds E');
    });

    it('left-handed landscape mirrors vertically (low E on top)', () => {
      const { container } = render(<FretboardDiagram voicing={em} orientation="landscape" handedness="left" />);
      expect(stringCoord(container, 0, 'y1')).toBeLessThan(stringCoord(container, 5, 'y1'));
      expect(screen.getByText('Mirrored for left hand')).toBeInTheDocument();
    });

    it('right-handed shows no mirror caption', () => {
      render(<FretboardDiagram voicing={em} />);
      expect(screen.queryByText('Mirrored for left hand')).toBeNull();
    });

    it('shows a "fret N" window for shapes above fret 4', () => {
      const high: Voicing = {
        ...em,
        id: 'test-a-at-7',
        frets: [null, 0, 7, 9, 10, 9],
        fingers: [null, null, 1, 2, 4, 3],
        rootPc: 9,
        rootName: 'A',
        quality: 'major',
        spelling: ['A', 'C#', 'E'],
        displayName: 'A',
      };
      const { container } = render(<FretboardDiagram voicing={high} />);
      expect(screen.getByText('fret 7')).toBeInTheDocument();
      expect(container.querySelector('[data-fret-wire="0"]')).toHaveClass('stroke-line'); // no thick nut
      expect(container.querySelectorAll('[data-dot]')).toHaveLength(4);
      expect(items(container)[3]).toBe('String 3, G: fret 9, middle finger (2), sounds E');
      expect(items(container)[4]).toBe('String 2, B: fret 10, little finger (4), sounds A');
      expect(items(container)[5]).toBe('String 1, high E: fret 9, ring finger (3), sounds C sharp');
    });

    it('draws a barre as one bar', () => {
      const f: Voicing = {
        ...em,
        id: 'test-f',
        frets: [1, 3, 3, 2, 1, 1],
        fingers: [1, 3, 4, 2, 1, 1],
        rootPc: 5,
        rootName: 'F',
        quality: 'major',
        spelling: ['F', 'A', 'C'],
        displayName: 'F',
        barre: { finger: 1, fret: 1, fromString: 0, toString: 5 },
      };
      const { container } = render(<FretboardDiagram voicing={f} />);
      expect(container.querySelector('[data-barre="1"]')).not.toBeNull();
      expect([...container.querySelectorAll('[data-dot]')].map((d) => d.getAttribute('data-dot'))).toEqual(['1', '2', '3']);
    });
  });

  it('focusString draws a band and a text marker', () => {
    const { container } = render(<FretboardDiagram voicing={em} focusString={1} />);
    expect(container.querySelector('[data-focus-band="1"]')).not.toBeNull();
    expect(screen.getByText(/Focus: string 5, A/)).toBeInTheDocument();
  });

  it('mini size has no labels, no list and is hidden from assistive technology', () => {
    const { container } = render(<FretboardDiagram voicing={em} size="mini" handedness="left" />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('ul')).toBeNull();
    expect(container.querySelector('[data-lane]')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText('Mirrored for left hand')).toBeNull();
    expect(container.querySelectorAll('[data-dot]')).toHaveLength(2);
  });
});
