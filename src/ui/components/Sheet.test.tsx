import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { Sheet } from './Sheet';

function Harness({ withInitial = false, onCloseSpy }: { withInitial?: boolean; onCloseSpy?: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Practice
      </button>
      <Sheet
        open={open}
        title="Practice Em"
        onClose={() => {
          onCloseSpy?.();
          setOpen(false);
        }}
        initialFocusRef={withInitial ? ref : undefined}
      >
        <button type="button">Play reference</button>
        <button type="button" ref={ref}>
          Skip
        </button>
        <button type="button" disabled>
          Disabled
        </button>
      </Sheet>
    </div>
  );
}

describe('Sheet', () => {
  it('renders nothing when closed', () => {
    render(<Sheet open={false} title="X" onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is a modal dialog labelled by its title', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Practice' }));
    const dialog = screen.getByRole('dialog', { name: 'Practice Em' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { name: 'Practice Em' })).toBeInTheDocument();
    expect(dialog.className).toMatch(/safe-area-inset-bottom/);
  });

  it('focuses the first control in the content, or initialFocusRef', async () => {
    const { unmount } = render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Practice' }));
    expect(screen.getByRole('button', { name: 'Play reference' })).toHaveFocus();
    unmount();
    render(<Harness withInitial />);
    await userEvent.click(screen.getByRole('button', { name: 'Practice' }));
    expect(screen.getByRole('button', { name: 'Skip' })).toHaveFocus();
  });

  it('traps Tab and Shift+Tab inside the dialog', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Practice' }));
    const close = screen.getByRole('button', { name: 'Close' });
    const play = screen.getByRole('button', { name: 'Play reference' });
    const skip = screen.getByRole('button', { name: 'Skip' });
    expect(play).toHaveFocus();
    await user.tab();
    expect(skip).toHaveFocus();
    await user.tab(); // last enabled control → wraps to the first (Close)
    expect(close).toHaveFocus();
    await user.tab({ shift: true }); // first → wraps to last
    expect(skip).toHaveFocus();
  });

  it('pulls focus back if it escapes the dialog', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Practice' }));
    screen.getByRole('button', { name: 'Practice', hidden: true }).focus();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('Escape closes and focus returns to the opener', async () => {
    const spy = vi.fn();
    render(<Harness onCloseSpy={spy} />);
    const user = userEvent.setup();
    const opener = screen.getByRole('button', { name: 'Practice' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('the Close button closes and restores focus', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    const opener = screen.getByRole('button', { name: 'Practice' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('a backdrop press closes; a press inside does not', async () => {
    const spy = vi.fn();
    render(<Harness onCloseSpy={spy} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Practice' }));
    await user.click(screen.getByRole('heading', { name: 'Practice Em' }));
    expect(spy).not.toHaveBeenCalled();
    const backdrop = document.querySelector('[data-sheet-backdrop]')!;
    await user.pointer({ keys: '[MouseLeft]', target: backdrop });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('locks body scroll while open', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Practice' }));
    expect(document.body).toHaveClass('overflow-hidden');
    await user.keyboard('{Escape}');
    expect(document.body).not.toHaveClass('overflow-hidden');
  });

  it('only animates when motion is allowed', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Practice' }));
    const cls = screen.getByRole('dialog').className;
    expect(cls).toMatch(/motion-safe:transition/);
    expect(cls).toMatch(/calm:transition-none/);
    expect(cls).not.toMatch(/(^|\s)transition(\s|$)/);
  });
});
