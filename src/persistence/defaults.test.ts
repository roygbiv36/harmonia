import { DEFAULT_SETTINGS, sanitizeSettings } from './defaults';

describe('DEFAULT_SETTINGS', () => {
  it('matches the specified defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      volume: 0.7,
      muted: false,
      tempo: 80,
      handedness: 'right',
      showPitchNames: false,
      showStringLabels: true,
      reducedMotion: null,
      tonalCenterPc: null,
      allowBarre: false,
      allowStretch: false,
      maxFingers: 3,
      experimentalMic: false,
      onboardingDone: false,
      listening: false,
      listeningTipSeen: false,
    });
  });

  it('is frozen so callers cannot mutate the shared defaults', () => {
    expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true);
  });
});

describe('sanitizeSettings', () => {
  it.each([undefined, null, 42, 'settings', [], [1, 2]])('returns defaults for non-object %j', (raw) => {
    expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('returns a fresh copy', () => {
    const s = sanitizeSettings(undefined);
    expect(s).not.toBe(DEFAULT_SETTINGS);
    s.volume = 0;
    expect(DEFAULT_SETTINGS.volume).toBe(0.7);
  });

  it('keeps valid values', () => {
    const raw = {
      volume: 0.2,
      muted: true,
      tempo: 120,
      handedness: 'left',
      showPitchNames: true,
      showStringLabels: false,
      reducedMotion: true,
      tonalCenterPc: 4,
      allowBarre: true,
      allowStretch: true,
      maxFingers: 4,
      experimentalMic: true,
      onboardingDone: true,
      listening: true,
      listeningTipSeen: true,
    };
    expect(sanitizeSettings(raw)).toEqual(raw);
  });

  it('clamps numeric ranges', () => {
    expect(sanitizeSettings({ volume: -1, tempo: 5, maxFingers: 0 })).toMatchObject({ volume: 0, tempo: 40, maxFingers: 1 });
    expect(sanitizeSettings({ volume: 9, tempo: 999, maxFingers: 10 })).toMatchObject({ volume: 1, tempo: 160, maxFingers: 4 });
    expect(sanitizeSettings({ maxFingers: 2.6 }).maxFingers).toBe(3);
  });

  it('drops wrong types and non-finite numbers', () => {
    const s = sanitizeSettings({
      volume: '0.5',
      tempo: Number.NaN,
      maxFingers: Infinity,
      muted: 1,
      handedness: 'ambidextrous',
      reducedMotion: 'auto',
      tonalCenterPc: 'E',
      showStringLabels: null,
    });
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it('normalises tonal centre modulo 12 and accepts explicit null', () => {
    expect(sanitizeSettings({ tonalCenterPc: 16 }).tonalCenterPc).toBe(4);
    expect(sanitizeSettings({ tonalCenterPc: -1 }).tonalCenterPc).toBe(11);
    expect(sanitizeSettings({ tonalCenterPc: 1.5 }).tonalCenterPc).toBeNull();
    expect(sanitizeSettings({ tonalCenterPc: null }, { ...DEFAULT_SETTINGS, tonalCenterPc: 7 }).tonalCenterPc).toBeNull();
  });

  it('reducedMotion supports null (follow OS) and explicit booleans', () => {
    const base = { ...DEFAULT_SETTINGS, reducedMotion: true };
    expect(sanitizeSettings({ reducedMotion: null }, base).reducedMotion).toBeNull();
    expect(sanitizeSettings({ reducedMotion: false }).reducedMotion).toBe(false);
  });

  it('merges onto a custom base, keeping base values for invalid fields', () => {
    const base = { ...DEFAULT_SETTINGS, volume: 0.4, tempo: 100 };
    expect(sanitizeSettings({ volume: 'x', tempo: 90 }, base)).toMatchObject({ volume: 0.4, tempo: 90 });
  });

  it('ignores unknown keys and never throws on hostile input', () => {
    const hostile = Object.create(null) as Record<string, unknown>;
    hostile.volume = 0.5;
    hostile.__proto__ = { muted: true };
    expect(sanitizeSettings(hostile)).toEqual({ ...DEFAULT_SETTINGS, volume: 0.5 });
    const withGetter = {
      get volume(): number {
        return 1;
      },
      extra: 'ignored',
    };
    expect(sanitizeSettings(withGetter)).not.toHaveProperty('extra');
  });

  it('never throws on throwing getters or revoked proxies', () => {
    const throwing = {
      get volume(): number {
        throw new Error('boom');
      },
      tempo: 90,
    };
    expect(sanitizeSettings(throwing)).toEqual({ ...DEFAULT_SETTINGS, tempo: 90 });
    const proxy = new Proxy(
      {},
      {
        get() {
          throw new Error('trap');
        },
      },
    );
    expect(sanitizeSettings(proxy)).toEqual(DEFAULT_SETTINGS);
    const { proxy: revoked, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(sanitizeSettings(revoked)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('onboardingDone (R2 additive field)', () => {
  it('reads as false for records saved before the field existed, and keeps a stored boolean', () => {
    expect(sanitizeSettings({ volume: 0.4 }).onboardingDone).toBe(false);
    expect(sanitizeSettings({ onboardingDone: true }).onboardingDone).toBe(true);
    expect(sanitizeSettings({ onboardingDone: 'yes' }).onboardingDone).toBe(false);
  });
});
