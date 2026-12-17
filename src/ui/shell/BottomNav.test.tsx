import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BottomNav, NAV_ITEMS } from './BottomNav';
import { Header } from './Header';

describe('BottomNav', () => {
  it('lists Explore / Journey / Library (no Practice) and marks the current route', () => {
    render(<BottomNav route="library" onNavigate={() => undefined} />);
    expect(NAV_ITEMS.map((i) => i.label)).toEqual(['Explore', 'Journey', 'Library']);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Explore', 'Journey', 'Library']);
    expect(screen.getByRole('button', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('button', { name: /practice/i })).not.toBeInTheDocument();
  });

  it('navigates by click and keyboard', async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(<BottomNav route="explore" onNavigate={onNavigate} />);
    await user.click(screen.getByRole('button', { name: 'Journey' }));
    expect(onNavigate).toHaveBeenLastCalledWith('journey');
    screen.getByRole('button', { name: 'Library' }).focus();
    await user.keyboard('{Enter}');
    expect(onNavigate).toHaveBeenLastCalledWith('library');
  });

  it('is a plain flex child (never sticky or overlaid) and animates only with the lively variant', () => {
    render(<BottomNav route="explore" onNavigate={() => undefined} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.className).toMatch(/\bshrink-0\b/);
    expect(nav.className).not.toMatch(/\b(sticky|fixed|absolute)\b/);
    expect(nav.className).not.toMatch(/\bz-/);
    for (const b of screen.getAllByRole('button')) {
      expect(b.className).toContain('lively:transition-colors');
      expect(b.className).not.toContain('motion-safe:');
    }
  });
});

describe('Header', () => {
  it('shows the mode title and a Settings button', async () => {
    const onOpenSettings = vi.fn();
    const user = userEvent.setup();
    render(<Header title="Journey" onOpenSettings={onOpenSettings} />);
    expect(screen.getByRole('banner')).toHaveTextContent('Journey');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
