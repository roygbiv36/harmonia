/** "Teach Harmonia your guitar": personal chord model and own-guitar voice (docs/adr/0019-personal-model-and-voice.md). */
export { CalibrationOverlay, DEFAULT_CALIBRATION_DEPS, PERSONAL_PRIVACY, type CalibrationDeps, type CalibrationOverlayProps, type CalibrationListener } from './CalibrationOverlay';
export { PersonalSettingsSection } from './PersonalSettingsSection';
export { bootstrapPersonal, loadPersonal, deleteAllPersonal, deletePersonalModel, deletePersonalVoice, setVoiceEnabled, usePersonalSnapshot } from './personalService';
export { useMicHandoff } from './useMicHandoff';
