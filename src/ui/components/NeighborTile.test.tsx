import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { requireVoicing } from '../../catalog';
import { analyzeTransition, soundingNotes, uniquePitchClasses, voiceLeading } from '../../domain';
import type { NeighborCategory, NeighborSuggestion, Voicing } from '../../domain';
import { NeighborTile, categoryChip } from './NeighborTile';

function suggestion(from: Voicing, to: Voicing, categories: NeighborCategory[], descriptor?: string): NeighborSuggestion {
  const a = uniquePitchClasses(soundingNotes(from));
  const b = uniquePitchClasses(soundingNotes(to));
  const vl = voiceLeading(a, b);
  const s: NeighborSuggestion = {
    voicing: to,
    transition: analyzeTransition(from, to),
    sharedPitchClasses: vl.commonTones,
    voiceLeading: vl,
    categories,
  };
  if (descriptor) s.descriptor = descriptor;
  return s;
}

const em = requireVoicing('em-open');
const e = requireVoicing('e-open');
const g = requireVoicing('g-open');
const c = requireVoicing('c-open');
const cmaj7 = requireVoicing('cmaj7-open');

describe('NeighborTile', () => {
  it('shows symbol, movement count, chips and the hedged descriptor', () => {
    render(<NeighborTile suggestion={suggestion(em, e, ['one-finger', 'common-tone'], 'may sound brighter')} onSelect={() => {}} />);
    expect(screen.getByText('E')).toBeInTheDocument();
    expect(screen.getByText('1 finger moves')).toBeInTheDocument();
    expect(screen.getByText('one finger')).toBeInTheDocument();
    expect(screen.getByText('keeps 2 notes')).toBeInTheDocument();
    expect(screen.getByText('may sound brighter')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'E, 1 finger moves, one finger, keeps 2 notes, may sound brighter' }),
    ).toBeInTheDocument();
  });

  it('pluralises movement text', () => {
    const { rerender } = render(<NeighborTile suggestion={suggestion(em, g, ['contrasting'])} onSelect={() => {}} />);
    const moves = analyzeTransition(em, g).movementCount;
    expect(moves).toBeGreaterThan(1);
    expect(screen.getByText(`${moves} fingers move`)).toBeInTheDocument();
    expect(screen.getByText('contrast')).toBeInTheDocument();
    rerender(<NeighborTile suggestion={suggestion(em, em, [])} onSelect={() => {}} />);
    expect(screen.getByText('No fingers move')).toBeInTheDocument();
  });

  it('writes tension and release in words, visibly and in the name (no symbol read as "arrow")', () => {
    render(<NeighborTile suggestion={suggestion(c, cmaj7, ['one-finger', 'tension-release'])} onSelect={() => {}} />);
    expect(screen.getByText('tension and release')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tension and release/ })).toBeInTheDocument();
  });

  it('visible text is word-separated and contained in the accessible name (label-in-name)', () => {
    render(<NeighborTile suggestion={suggestion(c, cmaj7, ['one-finger', 'tension-release'])} onSelect={() => {}} />);
    const button = screen.getByRole('button', { pressed: false });
    const words = (t: string): string => t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
    expect(words(button.getAttribute('aria-label') ?? '')).toContain(words(button.textContent ?? ''));
  });

  it('aria-pressed reflects selected and click calls onSelect', async () => {
    const onSelect = vi.fn();
    const s = suggestion(em, e, ['one-finger']);
    const { rerender } = render(<NeighborTile suggestion={s} onSelect={onSelect} />);
    const tile = screen.getByRole('button', { name: /^E,/ });
    expect(tile).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(tile);
    expect(onSelect).toHaveBeenCalledTimes(1);
    rerender(<NeighborTile suggestion={s} onSelect={onSelect} selected />);
    expect(screen.getByRole('button', { name: /^E,/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a separate Compare button only when onCompare is given', async () => {
    const onCompare = vi.fn();
    const onSelect = vi.fn();
    const s = suggestion(em, e, ['one-finger']);
    const { rerender } = render(<NeighborTile suggestion={s} onSelect={onSelect} />);
    expect(screen.queryByRole('button', { name: /Compare/ })).toBeNull();
    rerender(<NeighborTile suggestion={s} onSelect={onSelect} onCompare={onCompare} />);
    const compare = screen.getByRole('button', { name: 'Compare with E' });
    expect(compare).toHaveTextContent('Compare');
    await userEvent.click(compare);
    expect(onCompare).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keyboard selects the tile', async () => {
    const onSelect = vi.fn();
    render(<NeighborTile suggestion={suggestion(em, e, [])} onSelect={onSelect} />);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('includes a mini diagram hidden from assistive technology', () => {
    const { container } = render(<NeighborTile suggestion={suggestion(em, e, [])} onSelect={() => {}} />);
    expect(container.querySelector('svg')?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('categoryChip handles singular common tones', () => {
    expect(categoryChip('common-tone', 1).text).toBe('keeps 1 note');
    expect(categoryChip('common-tone', 3).text).toBe('keeps 3 notes');
  });
});
