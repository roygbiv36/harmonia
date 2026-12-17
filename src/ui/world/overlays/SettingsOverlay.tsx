import { useId, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { useApp } from '../../../app';
import { CATALOG_VERSION, JOURNEY_VERSION } from '../../../catalog';
import type { Settings } from '../../../persistence/types';
import { version as APP_VERSION } from '../../../../package.json';
import { Sheet, TempoControl, cx } from '../../components';
import { QUIET_BUTTON } from '../classes';
import { Glyph } from '../Glyph';
import {
  OVERLAY_CHOICE_INPUT,
  OVERLAY_CHOICE_ROW,
  OVERLAY_FIELD,
  OVERLAY_HEADING,
  OVERLAY_MUTED,
  OVERLAY_SECTION,
} from './classes';
import { OverlayOrnament } from './OverlayOrnament';
import {
  DEFAULT_MAX_FINGERS,
  FOUR_FINGERS,
  PITCH_CLASS_OPTIONS,
  reducedMotionChoice,
  reducedMotionValue,
  volumePercent,
} from './settingsOptions';
import type { ReducedMotionChoice } from './settingsOptions';

export interface SettingsOverlayProps {
  open: boolean;
  onClose: () => void;
}

/** Wording of the experimental microphone option (honest: accuracy has not been measured). */
export const MIC_SETTING_HINT =
  'Experimental — accuracy not yet measured on real devices. Sound is analysed on this device only; nothing is recorded ' +
  'or uploaded. It listens for single notes only, never chords, and asks for permission only when you press “Use ' +
  'microphone” in note practice. The buttons always work without it.';

function Section({ title, children }: { title: string; children: ReactNode }): ReactElement {
  const id = useId();
  return (
    <section aria-labelledby={id} className={OVERLAY_SECTION}>
      <h3 id={id} className={OVERLAY_HEADING}>
        {title}
      </h3>
      {children}
    </section>
  );
}

function CheckRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}): ReactElement {
  const hintId = useId();
  return (
    <div className="flex flex-col">
      <label className={OVERLAY_CHOICE_ROW}>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.currentTarget.checked)}
          aria-describedby={hint ? hintId : undefined}
          className={OVERLAY_CHOICE_INPUT}
        />
        <span>{label}</span>
      </label>
      {hint ? (
        <p id={hintId} className={cx(OVERLAY_MUTED, 'pl-11')}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function RadioGroup<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}): ReactElement {
  const name = useId();
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-sm font-semibold text-ivory">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className={OVERLAY_CHOICE_ROW}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className={OVERLAY_CHOICE_INPUT}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Settings as a quiet overlay (never a destination): sound (volume, mute), default tempo, diagrams (handedness, pitch
 * names, string labels), reduced motion (System / On / Off), the optional home note, neighbor filters, the
 * experimental microphone with an honest explanation, "Replay the introduction", storage mode and About / privacy.
 * Every change is applied and saved immediately through updateSettings.
 */
export function SettingsOverlay({ open, onClose }: SettingsOverlayProps): ReactElement | null {
  const { state, actions } = useApp();
  const s = state.settings;
  const volumeId = useId();
  const homeId = useId();
  const homeHintId = useId();
  const update = (patch: Partial<Settings>): void => {
    void actions.updateSettings(patch);
  };
  const volume = volumePercent(s.volume);
  // Focus starts on this short intro (not on the Volume slider, where arrow keys would change the volume).
  const introRef = useRef<HTMLParagraphElement>(null);

  return (
    <Sheet open={open} title="Settings" onClose={onClose} initialFocusRef={introRef} tone="glass" ornament={<OverlayOrnament />}>
      <p ref={introRef} tabIndex={-1} className={cx(OVERLAY_MUTED, 'focus:outline-none')}>
        Changes are saved as you make them.
      </p>
      <Section title="Sound">
        <div className="flex flex-col gap-1">
          <label htmlFor={volumeId} className="text-sm font-semibold text-ivory">
            Volume
          </label>
          <div className="flex items-center gap-3">
            <input
              id={volumeId}
              type="range"
              min={0}
              max={100}
              step={5}
              value={volume}
              aria-valuetext={`${volume}%`}
              onChange={(e) => update({ volume: Number(e.currentTarget.value) / 100 })}
              className="h-11 min-w-0 flex-1 cursor-pointer accent-amber"
            />
            <output htmlFor={volumeId} className="w-12 text-right text-sm text-ivory tabular-nums">
              {volume}%
            </output>
          </div>
        </div>
        <CheckRow label="Mute sound" checked={s.muted} onChange={(muted) => update({ muted })} />
      </Section>

      <Section title="Default tempo">
        <p className={OVERLAY_MUTED}>New phrases start at this tempo.</p>
        <TempoControl value={s.tempo} onChange={(tempo) => update({ tempo })} />
      </Section>

      <Section title="Diagrams">
        <RadioGroup
          legend="Playing hand"
          value={s.handedness}
          options={[
            { value: 'right', label: 'Right-handed' },
            { value: 'left', label: 'Left-handed (mirrored diagram, every string labelled)' },
          ]}
          onChange={(handedness) => update({ handedness })}
        />
        <CheckRow label="Show pitch names" checked={s.showPitchNames} onChange={(showPitchNames) => update({ showPitchNames })} />
        <CheckRow
          label="Show string labels"
          checked={s.showStringLabels}
          onChange={(showStringLabels) => update({ showStringLabels })}
          hint={s.handedness === 'left' ? 'Left-handed diagrams always show string labels.' : undefined}
        />
      </Section>

      <Section title="Motion">
        <RadioGroup<ReducedMotionChoice>
          legend="Reduced motion"
          value={reducedMotionChoice(s.reducedMotion)}
          options={[
            {
              value: 'system',
              label: `Follow my device (currently ${state.systemReducedMotion ? 'reduced' : 'full'} motion)`,
            },
            { value: 'on', label: 'On: no movement' },
            { value: 'off', label: 'Off: gentle movement' },
          ]}
          onChange={(choice) => update({ reducedMotion: reducedMotionValue(choice) })}
        />
      </Section>

      <Section title="Home note">
        <label htmlFor={homeId} className="text-sm font-semibold text-ivory">
          Optional home note
        </label>
        <select
          id={homeId}
          aria-describedby={homeHintId}
          value={s.tonalCenterPc === null ? '' : String(s.tonalCenterPc)}
          onChange={(e) => {
            const v = e.currentTarget.value;
            update({ tonalCenterPc: v === '' ? null : Number(v) });
          }}
          className={OVERLAY_FIELD}
        >
          <option value="">None</option>
          {PITCH_CLASS_OPTIONS.map((o) => (
            <option key={o.pc} value={String(o.pc)}>
              {o.label}
            </option>
          ))}
        </select>
        <p id={homeHintId} className={OVERLAY_MUTED}>
          If you pick a note that feels like home, chords that fit around it are listed a little earlier among similar
          choices. Leave it on None if you are not sure.
        </p>
      </Section>

      <Section title="Neighbor suggestions">
        <CheckRow
          label="Allow four-finger shapes"
          checked={s.maxFingers >= FOUR_FINGERS}
          onChange={(on) => update({ maxFingers: on ? FOUR_FINGERS : DEFAULT_MAX_FINGERS })}
          hint="Off: suggestions use at most three fingers."
        />
        <CheckRow
          label="Allow stretches"
          checked={s.allowStretch}
          onChange={(allowStretch) => update({ allowStretch })}
          hint="Shapes where the fingers spread wider apart."
        />
        <CheckRow
          label="Allow barre shapes"
          checked={s.allowBarre}
          onChange={(allowBarre) => update({ allowBarre })}
          hint="One finger pressing several strings at once."
        />
      </Section>

      <Section title="Experimental microphone">
        <CheckRow
          label="Use the microphone for single-note practice"
          checked={s.experimentalMic}
          onChange={(experimentalMic) => update({ experimentalMic })}
          hint={MIC_SETTING_HINT}
        />
      </Section>

      <Section title="Introduction">
        <p className={OVERLAY_MUTED}>Start the first minute again: one string, one changed finger. Your phrases stay as they are.</p>
        <div>
          <button
            type="button"
            className={cx(QUIET_BUTTON, 'border border-brass/40 pl-2.5 text-amber-bright')}
            onClick={() => {
              onClose();
              void actions.replayIntroduction();
            }}
          >
            <Glyph name="bloom" className="size-5" />
            Replay the introduction
          </button>
        </div>
      </Section>

      <Section title="Storage">
        {state.storageMode === 'session' ? (
          <p className="text-sm text-ivory">
            <span className="font-semibold">This session only.</span> Storage is not available in this browser, so your
            phrases, settings and progress are lost when you close Harmonia. Export your phrases from the Library to keep
            a copy.
          </p>
        ) : state.storageMode === 'persistent' ? (
          <p className="text-sm text-ivory">
            <span className="font-semibold">Saved on this device.</span> Your phrases, settings and progress stay in this
            browser.
          </p>
        ) : (
          <p className={OVERLAY_MUTED}>Checking storage…</p>
        )}
      </Section>

      <Section title="About">
        <p className="text-sm text-ivory">
          Harmonia version {APP_VERSION} (shapes {CATALOG_VERSION}, journey {JOURNEY_VERSION}).
        </p>
        <p className="text-sm text-ivory">
          No account, no tracking and no analytics. Everything stays on your device, and practice works offline.
        </p>
      </Section>
    </Sheet>
  );
}
