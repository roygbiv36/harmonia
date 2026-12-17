import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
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
    // lively: (not motion-safe:) so the in-app "gentle movement" override can re-enable motion.
    expect(cls).toMatch(/lively:transition/);
    expect(cls).not.toMatch(/motion-safe:/);
    expect(cls).toMatch(/calm:transition-none/);
    expect(cls).not.toMatch(/(^|\s)transition(\s|$)/);
  });

  it('Escape closes even when focus fell to <body> (the focused control unmounted)', async () => {
    const spy = vi.fn();
    render(<Harness onCloseSpy={spy} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Practice' }));
    act(() => (document.activeElement as HTMLElement).blur());
    // Escape dispatched on <body>, outside the dialog element.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves focus to the dialog when the focused button becomes disabled', async () => {
    function DisablingHarness() {
      const [busy, setBusy] = useState(false);
      return (
        <Sheet open title="Practice Em" onClose={() => {}}>
          <button type="button" disabled={busy} onClick={() => setBusy(true)}>
            Play reference
          </button>
        </Sheet>
      );
    }
    render(<DisablingHarness />);
    const user = userEvent.setup();
    const play = screen.getByRole('button', { name: 'Play reference' });
    expect(play).toHaveFocus();
    await user.click(play);
    expect(play).toBeDisabled();
    // Browsers drop focus to <body> when the focused control is disabled.
    act(() => play.blur());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('does not pull focus back while it moves between controls inside (Chrome runs microtasks mid-move)', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Practice' }));
    const play = screen.getByRole('button', { name: 'Play reference' });
    const skip = screen.getByRole('button', { name: 'Skip' });
    expect(play).toHaveFocus();
    // Simulate Chrome's sequence: focusout (with the next control as relatedTarget) while activeElement is
    // briefly <body>, and a microtask checkpoint before focus lands on the next control.
    const dialog = screen.getByRole('dialog');
    const focusSpy = vi.spyOn(dialog, 'focus');
    const spy = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
    play.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: skip }));
    await act(async () => {
      await Promise.resolve();
    });
    spy.mockRestore();
    expect(focusSpy).not.toHaveBeenCalled();
    act(() => skip.focus());
    expect(skip).toHaveFocus();
  });

  it('moves focus to the dialog when the focused control unmounts', async () => {
    function UnmountingHarness() {
      const [listening, setListening] = useState(false);
      return (
        <Sheet open title="Practice E" onClose={() => {}}>
          {listening ? <p>Listening…</p> : <button type="button" onClick={() => setListening(true)}>Use microphone</button>}
        </Sheet>
      );
    }
    render(<UnmountingHarness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Use microphone' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('with two sheets open, Escape closes only the topmost', async () => {
    const outerClose = vi.fn();
    function Nested() {
      const [inner, setInner] = useState(true);
      return (
        <Sheet open title="Settings" onClose={outerClose}>
          <button type="button">Outer control</button>
          <Sheet open={inner} title="Confirm" onClose={() => setInner(false)}>
            <button type="button">Inner control</button>
          </Sheet>
        </Sheet>
      );
    }
    render(<Nested />);
    expect(screen.getByRole('dialog', { name: 'Confirm' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Confirm' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    expect(outerClose).not.toHaveBeenCalled();
    expect(document.body).toHaveClass('overflow-hidden');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(outerClose).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to an open menu inside the sheet', async () => {
    const spy = vi.fn();
    render(
      <Sheet open title="Library" onClose={spy}>
        <ul role="menu">
          <li role="none">
            <button type="button" role="menuitem">
              Remove
            </button>
          </li>
        </ul>
      </Sheet>,
    );
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Remove' }), { key: 'Escape' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('pins the title bar (with Close) while the content scrolls', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Practice' }));
    const bar = document.querySelector('[data-sheet-titlebar]')!;
    expect(bar).toHaveClass('sticky', 'top-0', 'bg-surface');
    expect(bar).toContainElement(screen.getByRole('button', { name: 'Close' }));
    expect(bar).toContainElement(screen.getByRole('heading', { name: 'Practice Em' }));
  });
});
