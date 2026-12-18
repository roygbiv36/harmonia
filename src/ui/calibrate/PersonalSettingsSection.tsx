import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import { personalModelLabel } from '../../audio/listen/personal';
import { PERSONAL_VOICE_PLAN } from '../../audio/voice/personal';
import { cx } from '../components';
import { QUIET_BUTTON } from '../world/classes';
import { OVERLAY_CHOICE_INPUT, OVERLAY_CHOICE_ROW, OVERLAY_HEADING, OVERLAY_MUTED, OVERLAY_SECTION } from '../world/overlays/classes';
import { CalibrationOverlay, PERSONAL_PRIVACY } from './CalibrationOverlay';
import { useMicHandoff } from './useMicHandoff';
import { deleteAllPersonal, deletePersonalModel, deletePersonalVoice, formatBytes, setVoiceEnabled, usePersonalSnapshot } from './personalService';

/**
 * Settings → "Your guitar" (ADR 0019): the measured personal-model label, "Play with my guitar's sound", storage
 * used, the three deletions, and the way into "Teach Harmonia your guitar". Self-contained (renders its own overlay).
 */
export function PersonalSettingsSection(): ReactElement {
  const snap = usePersonalSnapshot();
  const mic = useMicHandoff();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | 'model' | 'voice' | 'all'>(null);
  const [done, setDone] = useState<string | null>(null);
  const titleId = useId();
  const hintId = useId();
  const usage = snap.usage;
  const act = async (what: 'model' | 'voice' | 'all'): Promise<void> => {
    if (what === 'model') await deletePersonalModel();
    else if (what === 'voice') await deletePersonalVoice();
    else await deleteAllPersonal();
    setConfirm(null);
    setDone(what === 'model' ? 'Personal model deleted.' : what === 'voice' ? 'Your guitar’s voice deleted: Harmonia plays the Martin guitar again.' : 'All personal data and recordings deleted.');
  };
  const confirmText = { model: 'Delete the personal model?', voice: 'Delete your guitar’s voice recordings?', all: 'Delete all recordings, strums and the model?' } as const;
  return (
    <section aria-labelledby={titleId} className={OVERLAY_SECTION} data-testid="settings-personal">
      <h3 id={titleId} className={OVERLAY_HEADING}>
        Your guitar
      </h3>
      <p className="text-sm font-semibold text-ivory" data-testid="settings-personal-label">
        {personalModelLabel(snap.model)}
      </p>
      <p className={OVERLAY_MUTED}>{PERSONAL_PRIVACY}</p>
      <div>
        <button type="button" aria-haspopup="dialog" className={cx(QUIET_BUTTON, 'border border-brass/40 text-amber-bright')} onClick={() => setOpen(true)}>
          Teach Harmonia your guitar
        </button>
      </div>
      <div className="flex flex-col">
        <label className={OVERLAY_CHOICE_ROW}>
          <input
            type="checkbox"
            className={OVERLAY_CHOICE_INPUT}
            checked={snap.voiceEnabled}
            disabled={snap.voiceRoots === 0}
            aria-describedby={hintId}
            onChange={(e) => void setVoiceEnabled(e.currentTarget.checked)}
          />
          <span>Play with my guitar’s sound</span>
        </label>
        <p id={hintId} className={cx(OVERLAY_MUTED, 'pl-11')}>
          {snap.voiceRoots ? `${snap.voiceRoots} of ${PERSONAL_VOICE_PLAN.length} notes recorded; the rest play the Martin guitar.` : 'Record your guitar’s voice first.'}
        </p>
      </div>
      <p className="text-sm text-ivory" data-testid="settings-personal-usage">
        {usage
          ? `Stored on this device: ${formatBytes(usage.totalBytes)} (${usage.examples} strums, ${usage.voiceRoots} voice notes${snap.model ? ', the model' : ''}).`
          : 'Stored on this device: checking…'}
        {snap.storageMode === 'memory' ? ' This browser cannot keep it after Harmonia closes.' : ''}
      </p>
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brass/40 p-2" role="group" aria-label={confirmText[confirm]}>
          <span className="text-sm text-ivory">{confirmText[confirm]}</span>
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40 text-amber-bright')} onClick={() => void act(confirm)}>
            Delete
          </button>
          <button type="button" className={QUIET_BUTTON} onClick={() => setConfirm(null)}>
            Keep
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} disabled={!snap.model} onClick={() => setConfirm('model')}>
            Delete personal model
          </button>
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} disabled={snap.voiceRoots === 0} onClick={() => setConfirm('voice')}>
            Delete my guitar’s voice
          </button>
          <button type="button" className={cx(QUIET_BUTTON, 'border border-brass/40')} disabled={!usage || usage.totalBytes === 0} onClick={() => setConfirm('all')}>
            Delete all recordings
          </button>
        </div>
      )}
      {done ? (
        <p className="text-sm text-ivory" role="status">
          {done}
        </p>
      ) : null}
      <CalibrationOverlay open={open} onClose={() => setOpen(false)} onMicStart={mic.onMicStart} onMicEnd={mic.onMicEnd} />
    </section>
  );
}
