/** Default settings and defensive settings sanitisation (docs/ARCHITECTURE.md "Data contracts"). */
import type { Handedness, Settings } from './types';

/** Tempo bounds from docs/AUDIO.md "Rhythm" (40–160 BPM). */
export const MIN_TEMPO = 40;
export const MAX_TEMPO = 160;
/** Finger-count bounds for the neighbor filter (fingers 1–4). */
export const MIN_MAX_FINGERS = 1;
export const MAX_MAX_FINGERS = 4;

/** Defaults used for a fresh install and as the fallback for any missing or invalid field. */
export const DEFAULT_SETTINGS: Settings = Object.freeze({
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
}) as Settings;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Copies the known settings fields of an untrusted object into a plain record. A throwing getter
 * or hostile proxy yields undefined for that field instead of propagating.
 */
function readFields(raw: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    try {
      out[key] = (raw as Record<string, unknown>)[key];
    } catch {
      out[key] = undefined;
    }
  }
  return out;
}

function pickBoolean(raw: Record<string, unknown>, key: keyof Settings, fallback: boolean): boolean {
  const value = raw[key];
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Merges an untrusted value (stored record, patch, imported data) onto `base`, keeping only
 * correctly-typed fields and clamping numeric ranges. Never throws; unknown keys are ignored.
 *
 * - volume: number clamped to 0..1
 * - tempo: number clamped to 40..160 BPM
 * - maxFingers: rounded and clamped to 1..4
 * - tonalCenterPc: integer normalised modulo 12, or null
 * - reducedMotion: boolean or null (null = follow the OS preference)
 * - handedness: 'right' | 'left'
 *
 * @param raw  Untrusted input; non-objects yield a copy of `base`.
 * @param base Values used for missing or invalid fields (defaults to {@link DEFAULT_SETTINGS}).
 */
export function sanitizeSettings(raw: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const out: Settings = { ...base };
  let isObject: boolean;
  try {
    isObject = isRecord(raw);
  } catch {
    isObject = false; // e.g. a revoked Proxy
  }
  if (!isObject) return out;
  const fields = readFields(raw as object);

  if (isFiniteNumber(fields.volume)) out.volume = clamp(fields.volume, 0, 1);
  if (isFiniteNumber(fields.tempo)) out.tempo = clamp(fields.tempo, MIN_TEMPO, MAX_TEMPO);
  if (isFiniteNumber(fields.maxFingers)) {
    out.maxFingers = clamp(Math.round(fields.maxFingers), MIN_MAX_FINGERS, MAX_MAX_FINGERS);
  }

  out.muted = pickBoolean(fields, 'muted', out.muted);
  out.showPitchNames = pickBoolean(fields, 'showPitchNames', out.showPitchNames);
  out.showStringLabels = pickBoolean(fields, 'showStringLabels', out.showStringLabels);
  out.allowBarre = pickBoolean(fields, 'allowBarre', out.allowBarre);
  out.allowStretch = pickBoolean(fields, 'allowStretch', out.allowStretch);
  out.experimentalMic = pickBoolean(fields, 'experimentalMic', out.experimentalMic);
  out.onboardingDone = pickBoolean(fields, 'onboardingDone', out.onboardingDone);
  out.listening = pickBoolean(fields, 'listening', out.listening);
  out.listeningTipSeen = pickBoolean(fields, 'listeningTipSeen', out.listeningTipSeen);

  const handedness = fields.handedness;
  if (handedness === 'right' || handedness === 'left') out.handedness = handedness as Handedness;

  const reducedMotion = fields.reducedMotion;
  if (reducedMotion === null || typeof reducedMotion === 'boolean') out.reducedMotion = reducedMotion;

  const pc = fields.tonalCenterPc;
  if (pc === null) {
    out.tonalCenterPc = null;
  } else if (isFiniteNumber(pc) && Number.isInteger(pc)) {
    out.tonalCenterPc = ((pc % 12) + 12) % 12;
  }

  return out;
}
