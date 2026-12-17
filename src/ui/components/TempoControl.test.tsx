import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TempoControl, clampBpm } from './TempoControl';

describe('TempoControl', () => {
  it('shows a labelled range and a BPM readout', () => {
    render(<TempoControl value={80} onChange={() => {}} />);
    const slider = screen.getByRole('slider', { name: 'Tempo' });
    expect(slider).toHaveValue('80');
    expect(slider).toHaveAttribute('min', '40');
    expect(slider).toHaveAttribute('max', '160');
    expect(slider).toHaveAttribute('aria-valuetext', '80 BPM');
    expect(screen.getByText('80 BPM')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Tempo' })).toBeInTheDocument();
  });

  it('wraps instead of collapsing the range at large text sizes', () => {
    render(<TempoControl value={80} onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Tempo' })).toHaveClass('flex-wrap');
    expect(screen.getByRole('slider', { name: 'Tempo' })).toHaveClass('min-w-24', 'flex-1');
  });

  it('− / + step by 5', async () => {
    const onChange = vi.fn();
    render(<TempoControl value={80} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Faster' }));
    await userEvent.click(screen.getByRole('button', { name: 'Slower' }));
    expect(onChange.mock.calls).toEqual([[85], [75]]);
  });

  it('clamps to 160 at the top and disables +', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<TempoControl value={158} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Faster' }));
    expect(onChange).toHaveBeenLastCalledWith(160);
    rerender(<TempoControl value={160} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Faster' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Slower' })).toBeEnabled();
  });

  it('clamps to 40 at the bottom and disables −', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<TempoControl value={42} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Slower' }));
    expect(onChange).toHaveBeenLastCalledWith(40);
    rerender(<TempoControl value={40} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Slower' })).toBeDisabled();
  });

  it('displays out-of-range values clamped', () => {
    const { rerender } = render(<TempoControl value={300} onChange={() => {}} />);
    expect(screen.getByText('160 BPM')).toBeInTheDocument();
    rerender(<TempoControl value={10} onChange={() => {}} />);
    expect(screen.getByText('40 BPM')).toBeInTheDocument();
  });

  it('range input changes report clamped integers', () => {
    const onChange = vi.fn();
    render(<TempoControl value={80} onChange={onChange} />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '120' } });
    expect(onChange).toHaveBeenLastCalledWith(120);
  });

  it('clampBpm rounds and clamps', () => {
    expect(clampBpm(80.6)).toBe(81);
    expect(clampBpm(20)).toBe(40);
    expect(clampBpm(999)).toBe(160);
    expect(clampBpm(Number.NaN)).toBe(40);
  });
});
