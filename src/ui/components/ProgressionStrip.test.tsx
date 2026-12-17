import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { requireVoicing } from '../../catalog';
import { ProgressionStrip, EMPTY_SEQUENCE_TEXT } from './ProgressionStrip';
import type { ProgressionEntry, ProgressionStripProps } from './ProgressionStrip';

const entries: ProgressionEntry[] = [
  { key: 'k1', voicing: requireVoicing('em-open'), beats: 4 },
  { key: 'k2', voicing: requireVoicing('c-open'), beats: 4 },
  { key: 'k3', voicing: requireVoicing('g-open'), beats: 2 },
];

function setup(overrides: Partial<ProgressionStripProps> = {}) {
  const props = {
    entries,
    onInspect: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
    ...overrides,
  };
  const utils = render(<ProgressionStrip {...props} />);
  return { ...utils, props, user: userEvent.setup() };
}

/** Stateful harness so moves/removals re-render like the real app. */
function Harness({ initial }: { initial: ProgressionEntry[] }) {
  const [list, setList] = useState(initial);
  return (
    <ProgressionStrip
      entries={list}
      onInspect={() => {}}
      onRemove={(key) => setList((l) => l.filter((e) => e.key !== key))}
      onMove={(key, to) =>
        setList((l) => {
          const from = l.findIndex((e) => e.key === key);
          const next = [...l];
          const [item] = next.splice(from, 1);
          next.splice(to, 0, item!);
          return next;
        })
      }
    />
  );
}

const menuButton = (name: string, pos: number) =>
  screen.getByRole('button', { name: `More options for ${name}, position ${pos}` });

describe('ProgressionStrip', () => {
  it('shows the empty state', () => {
    setup({ entries: [] });
    expect(screen.getByText(EMPTY_SEQUENCE_TEXT)).toBeInTheDocument();
    expect(EMPTY_SEQUENCE_TEXT).toBe('Your sequence is empty — add the current chord to start a phrase.');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('renders a list of chips with symbol and beats', () => {
    setup();
    const list = screen.getByRole('list', { name: 'Sequence' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByText('Em')).toBeInTheDocument();
    expect(within(items[2]!).getByText('2 beats')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'C, 4 beats, position 2' })).toBeInTheDocument();
  });

  it('tapping a chip inspects it; selected chip is marked current', async () => {
    const { props, user, rerender } = setup();
    await user.click(screen.getByRole('button', { name: 'C, 4 beats, position 2' }));
    expect(props.onInspect).toHaveBeenCalledWith('k2');
    rerender(<ProgressionStrip {...props} selectedKey="k2" />);
    expect(screen.getByRole('button', { name: 'C, 4 beats, position 2' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Em, 4 beats, position 1' })).not.toHaveAttribute('aria-current');
  });

  it('marks the playing chip visually and in text, with a beat indicator', () => {
    const { container } = setup({ playingIndex: 1, currentBeat: 2 });
    expect(screen.getByText('now playing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'C, 4 beats, position 2, now playing' })).toBeInTheDocument();
    const playing = container.querySelector('li[data-playing="true"]')!;
    expect(playing).toHaveAttribute('data-key', 'k2');
    expect(playing).toHaveClass('ring-2');
    expect(playing.querySelector('[data-beat="2"]')).not.toBeNull();
  });

  it('says "paused" instead of "now playing" when paused', () => {
    setup({ playingIndex: 1, currentBeat: 2, paused: true });
    expect(screen.getByText('paused')).toBeInTheDocument();
    expect(screen.queryByText('now playing')).toBeNull();
    expect(screen.getByRole('button', { name: 'C, 4 beats, position 2, paused' })).toBeInTheDocument();
  });

  it('forwards handedness to the mini diagrams (default right)', () => {
    const { container, rerender, props } = setup();
    const minis = () => [...container.querySelectorAll('[data-handedness]')];
    expect(minis()).toHaveLength(entries.length);
    for (const mini of minis()) expect(mini).toHaveAttribute('data-handedness', 'right');
    rerender(<ProgressionStrip {...props} handedness="left" />);
    expect(minis()).toHaveLength(entries.length);
    for (const mini of minis()) expect(mini).toHaveAttribute('data-handedness', 'left');
  });

  it('uses a custom empty message', () => {
    setup({ entries: [], emptyMessage: 'Add a chord to build this phrase.' });
    expect(screen.getByText('Add a chord to build this phrase.')).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_SEQUENCE_TEXT)).toBeNull();
  });

  it('beat-indicator transitions use the lively: variant (honours the in-app motion override)', () => {
    const { container } = setup({ playingIndex: 0, currentBeat: 0 });
    const dots = container.querySelector('[data-beat]')!.children;
    for (const d of [...dots]) {
      expect(d.className).toMatch(/lively:transition-colors/);
      expect(d.className).not.toMatch(/motion-safe:/);
    }
  });

  it('reducedMotion removes beat-indicator transitions', () => {
    const { container } = setup({ playingIndex: 0, currentBeat: 0, reducedMotion: true });
    const dots = container.querySelector('[data-beat]')!.children;
    for (const d of [...dots]) expect(d.className).not.toMatch(/transition/);
  });

  it('opens the menu with Enter, focuses the first item and closes with Escape', async () => {
    const { user } = setup();
    const button = menuButton('C', 2);
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await user.keyboard('{Enter}');
    const menu = screen.getByRole('menu', { name: 'Options for C, position 2' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', menu.id);
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Move earlier', 'Move later', 'Remove']);
    expect(items[0]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('arrow keys move through items and wrap; Home/End jump', async () => {
    const { user } = setup();
    menuButton('C', 2).focus();
    await user.keyboard('{Enter}');
    const items = screen.getAllByRole('menuitem');
    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[2]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(items[2]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{End}');
    expect(items[2]).toHaveFocus();
  });

  it('ArrowDown / ArrowUp on the menu button open the menu at the first / last item', async () => {
    const { user } = setup();
    menuButton('C', 2).focus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Move earlier' })).toHaveFocus();
  });

  it('Move earlier / Move later / Remove call back with the entry key', async () => {
    const { props, user } = setup();
    menuButton('C', 2).focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}'); // Move earlier
    expect(props.onMove).toHaveBeenLastCalledWith('k2', 0);
    expect(screen.queryByRole('menu')).toBeNull();

    await user.click(menuButton('C', 2));
    await user.click(screen.getByRole('menuitem', { name: 'Move later' }));
    expect(props.onMove).toHaveBeenLastCalledWith('k2', 2);

    await user.click(menuButton('C', 2));
    await user.keyboard('{End}{Enter}');
    expect(props.onRemove).toHaveBeenCalledWith('k2');
  });

  it('does not offer Move earlier on the first entry nor Move later on the last', async () => {
    const { user } = setup();
    await user.click(menuButton('Em', 1));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Move later', 'Remove']);
    await user.keyboard('{Escape}');
    await user.click(menuButton('G', 3));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Move earlier', 'Remove']);
  });

  it('a single entry offers only Remove', async () => {
    const { user } = setup({ entries: [entries[0]!] });
    await user.click(menuButton('Em', 1));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Remove']);
  });

  it('clicking the menu button again or outside closes the menu', async () => {
    const { user } = setup();
    await user.click(menuButton('C', 2));
    await user.click(menuButton('C', 2));
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(menuButton('C', 2));
    await user.click(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Tab closes the menu', async () => {
    const { user } = setup();
    await user.click(menuButton('C', 2));
    await user.tab();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps focus on the moved entry and moves focus to a neighbour after removal', async () => {
    render(<Harness initial={entries} />);
    const user = userEvent.setup();
    menuButton('C', 2).focus();
    await user.keyboard('{Enter}{Enter}'); // Move earlier
    expect(menuButton('C', 1)).toHaveFocus();
    expect(screen.getAllByRole('listitem').map((li) => li.getAttribute('data-key'))).toEqual(['k2', 'k1', 'k3']);

    await user.keyboard('{ArrowUp}{Enter}'); // last item = Remove
    expect(screen.getAllByRole('listitem').map((li) => li.getAttribute('data-key'))).toEqual(['k1', 'k3']);
    expect(menuButton('Em', 1)).toHaveFocus();
  });

  it('removing the last remaining entry shows the empty state', async () => {
    render(<Harness initial={[entries[0]!]} />);
    const user = userEvent.setup();
    await user.click(menuButton('Em', 1));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(screen.getByText(EMPTY_SEQUENCE_TEXT)).toBeInTheDocument();
  });

  it('closes the menu when its entry disappears', () => {
    const props = { entries, onInspect: vi.fn(), onRemove: vi.fn(), onMove: vi.fn() };
    const { rerender } = render(<ProgressionStrip {...props} />);
    act(() => menuButton('C', 2).click());
    expect(screen.getByRole('menu')).toBeInTheDocument();
    rerender(<ProgressionStrip {...props} entries={[entries[0]!, entries[2]!]} />);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('chips are draggable (optional drag-to-reorder)', () => {
    setup();
    for (const li of screen.getAllByRole('listitem')) expect(li).toHaveAttribute('draggable', 'true');
  });
});
