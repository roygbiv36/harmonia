import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { Banner } from './Banner';
import { Button, IconButton } from './Button';
import { LiveRegion } from './LiveRegion';

describe('Button', () => {
  it('is a ≥44px type="button" with the chosen variant', async () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Play
      </Button>,
    );
    const b = screen.getByRole('button', { name: 'Play' });
    expect(b).toHaveAttribute('type', 'button');
    expect(b).toHaveClass('min-h-touch', 'min-w-touch', 'bg-accent');
    await userEvent.click(b);
    expect(onClick).toHaveBeenCalled();
  });

  it('supports secondary and quiet variants, disabled and refs', () => {
    const ref = createRef<HTMLButtonElement>();
    const { rerender } = render(
      <Button ref={ref} disabled>
        Back
      </Button>,
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Back' }));
    expect(ref.current).toBeDisabled();
    expect(ref.current).toHaveClass('bg-surface');
    rerender(<Button variant="quiet">Back</Button>);
    expect(screen.getByRole('button', { name: 'Back' })).toHaveClass('bg-transparent');
  });
});

describe('IconButton', () => {
  it('is named by aria-label and hides its glyph', () => {
    render(<IconButton aria-label="Settings">⚙</IconButton>);
    const b = screen.getByRole('button', { name: 'Settings' });
    expect(b).toHaveClass('min-h-touch', 'min-w-touch');
    expect(b.querySelector('[aria-hidden="true"]')).toHaveTextContent('⚙');
  });
});

describe('LiveRegion', () => {
  it('is a polite, visually hidden status', () => {
    render(<LiveRegion message="Playing Em" />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveClass('sr-only');
    expect(region).toHaveTextContent('Playing Em');
  });
});

describe('Banner', () => {
  it('renders a calm warning with a dismiss button', async () => {
    const onDismiss = vi.fn();
    render(
      <Banner tone="warning" onDismiss={onDismiss}>
        Storage is unavailable; progress lasts for this session only.
      </Banner>,
    );
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Storage is unavailable');
    expect(banner.className).not.toMatch(/red/);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('wraps at large text so the dismiss button moves below the message', () => {
    render(
      <Banner tone="info" onDismiss={() => {}}>
        Saved on this device only.
      </Banner>,
    );
    expect(screen.getByRole('status')).toHaveClass('flex-wrap');
    expect(screen.getByRole('button', { name: 'Dismiss' })).toHaveClass('ml-auto');
  });

  it('has no dismiss button without onDismiss', () => {
    render(<Banner tone="info">Audio is not supported here.</Banner>);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'info');
  });
});
