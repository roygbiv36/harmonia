import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { requireVoicing } from '../../catalog';
import { StringAuditionRow } from './StringAuditionRow';

const em = requireVoicing('em-open');
const c = requireVoicing('c-open');

describe('StringAuditionRow', () => {
  it('renders six labelled buttons, low E first for right hand', () => {
    render(<StringAuditionRow voicing={em} onPlayString={() => {}} />);
    const group = screen.getByRole('group', { name: 'Play single strings' });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Play string 6, low E, open (E)',
      'Play string 5, A, fret 2 (B)',
      'Play string 4, D, fret 2 (E)',
      'Play string 3, G, open (G)',
      'Play string 2, B, open (B)',
      'Play string 1, high E, open (E)',
    ]);
    for (const b of buttons) expect(b).toHaveClass('min-h-touch', 'min-w-touch');
  });

  it('calls onPlayString with the string index', async () => {
    const onPlay = vi.fn();
    render(<StringAuditionRow voicing={em} onPlayString={onPlay} />);
    await userEvent.click(screen.getByRole('button', { name: 'Play string 5, A, fret 2 (B)' }));
    expect(onPlay).toHaveBeenCalledWith(1);
  });

  it('disables muted strings', async () => {
    const onPlay = vi.fn();
    render(<StringAuditionRow voicing={c} onPlayString={onPlay} />);
    const muted = screen.getByRole('button', { name: 'String 6 muted' });
    expect(muted).toBeDisabled();
    await userEvent.click(muted);
    expect(onPlay).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Play string 5, A, fret 3 (C)' })).toBeEnabled();
  });

  it('keyboard: Enter and Space play a string', async () => {
    const onPlay = vi.fn();
    render(<StringAuditionRow voicing={em} onPlayString={onPlay} />);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: /string 6/ })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await userEvent.keyboard(' ');
    expect(onPlay.mock.calls).toEqual([[0], [1]]);
  });

  it('left hand reverses the order (high E first) and moves the spacer to the end', () => {
    const { container } = render(<StringAuditionRow voicing={em} handedness="left" onPlayString={() => {}} />);
    const labels = screen.getAllByRole('button').map((b) => b.getAttribute('data-string'));
    expect(labels).toEqual(['5', '4', '3', '2', '1', '0']);
    const group = container.firstElementChild!;
    expect(group.lastElementChild!.tagName).toBe('SPAN');
    expect(group.firstElementChild!.tagName).toBe('BUTTON');
  });

  it('disabled disables every button', () => {
    render(<StringAuditionRow voicing={em} onPlayString={() => {}} disabled />);
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
  });
  it('landscape: a column with high E on top and the fret-number lane last', () => {
    const { container } = render(<StringAuditionRow voicing={em} orientation="landscape" onPlayString={() => {}} />);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('data-string'))).toEqual(['5', '4', '3', '2', '1', '0']);
    const group = container.firstElementChild!;
    expect(group).toHaveAttribute('data-orientation', 'landscape');
    expect(group.lastElementChild!.tagName).toBe('SPAN');
  });

  it('landscape left hand: low E on top and the fret-number lane first', () => {
    const { container } = render(
      <StringAuditionRow voicing={em} orientation="landscape" handedness="left" onPlayString={() => {}} />,
    );
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('data-string'))).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(container.firstElementChild!.firstElementChild!.tagName).toBe('SPAN');
  });
});
