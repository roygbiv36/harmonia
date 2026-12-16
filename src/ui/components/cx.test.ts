import { cx } from './cx';

describe('cx', () => {
  it('joins truthy parts and skips falsy ones', () => {
    expect(cx('a', false, null, undefined, 0, 'b')).toBe('a b');
  });

  it('collapses whitespace', () => {
    expect(cx('  a   b ', '', ' c')).toBe('a b c');
  });

  it('returns an empty string for nothing', () => {
    expect(cx()).toBe('');
  });
});
