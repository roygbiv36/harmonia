/** App shell pieces (header, bottom navigation, playback bar, status notices). */
export { Header } from './Header';
export type { HeaderProps } from './Header';
export { BottomNav, NAV_ITEMS } from './BottomNav';
export type { BottomNavProps } from './BottomNav';
export { PlaybackBar, isPlaybackActive } from './PlaybackBar';
export {
  StatusBanners,
  hasUnsavedDraft,
  ENABLE_SOUND_TEXT,
  SUSPENDED_SOUND_TEXT,
  AUDIO_UNSUPPORTED_TEXT,
  SESSION_STORAGE_TEXT,
  UPDATE_READY_TEXT,
  UPDATE_RELOAD_NEEDED_TEXT,
  UPDATE_SAVE_FIRST_TEXT,
} from './StatusBanners';
export { MarkerNote, MARKER_TEXT } from './MarkerNote';
