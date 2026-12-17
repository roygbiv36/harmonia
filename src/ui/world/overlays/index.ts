/** Quiet overlays and in-world notices of the illustrated world (R3). */
export { SettingsOverlay, MIC_SETTING_HINT } from './SettingsOverlay';
export type { SettingsOverlayProps } from './SettingsOverlay';
export { PracticeOverlay, practiceTitle, noEasierShapeText, SELF_REPORT_TEXT, WoodPlaque, RIMMED_BUTTON } from './PracticeOverlay';
export {
  NotePracticeOverlay,
  NOTE_PRACTICE_TITLE,
  EXPERIMENTAL_LABEL,
  MIC_BUTTON_LABEL,
  MIC_UNAVAILABLE_TEXT,
  OPEN_STRING_TARGETS,
  micFeedbackText,
  centsText,
} from './NotePracticeOverlay';
export { PracticeSteps, PRACTICE_STEPS, stepIndexFor } from './PracticeSteps';
export {
  SceneNotices,
  MomentChip,
  MOMENT_MS,
  Notice,
  hasUnsavedDraft,
  MARKER_TEXT,
  SUSPENDED_SOUND_TEXT,
  AUDIO_UNSUPPORTED_TEXT,
  SESSION_STORAGE_TEXT,
  UPDATE_READY_TEXT,
  UPDATE_RELOAD_NEEDED_TEXT,
  UPDATE_SAVE_FIRST_TEXT,
  BLOCKED_SOUND_TEXT,
} from './Notices';
export { OverlayOrnament } from './OverlayOrnament';
