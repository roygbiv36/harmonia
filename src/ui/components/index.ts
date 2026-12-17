/** Presentational UI components (props in, callbacks out). Styled with Tailwind utilities only. */
export { cx } from './cx';
export type { ClassPart } from './cx';
export { Button, IconButton, BUTTON_BASE, BUTTON_VARIANTS } from './Button';
export type { ButtonProps, ButtonVariant, IconButtonProps } from './Button';
export { Banner } from './Banner';
export type { BannerProps } from './Banner';
export { LiveRegion } from './LiveRegion';
export type { LiveRegionProps } from './LiveRegion';
export { Sheet, focusableWithin } from './Sheet';
export type { SheetProps } from './Sheet';
export { TempoControl, TEMPO_STEP, clampBpm } from './TempoControl';
export type { TempoControlProps } from './TempoControl';
export { FretboardDiagram, CUE_GLYPH, cueLegend } from './FretboardDiagram';
export type { FretboardDiagramProps } from './FretboardDiagram';
export { StringAuditionRow } from './StringAuditionRow';
export type { StringAuditionRowProps } from './StringAuditionRow';
export { NeighborTile, categoryChip, sharedNotesChip } from './NeighborTile';
export type { NeighborTileProps } from './NeighborTile';
export { ProgressionStrip, EMPTY_SEQUENCE_TEXT } from './ProgressionStrip';
export type { ProgressionEntry, ProgressionStripProps } from './ProgressionStrip';
export {
  FINGER_NAMES,
  describeStrings,
  displayNoteName,
  fingerPhrase,
  movementText,
  spokenNoteName,
  stringButtonLabel,
  stringName,
  stringNumber,
} from './fretboardText';
export type { Handedness, Orientation, StringCue, StringState } from './fretboardText';
export { computeLayout, fretWindow, stringOrder, DIAGRAM_MIN_FRETS } from './fretboardLayout';
export type { DiagramLayout, FretWindow, LayoutOptions, Point } from './fretboardLayout';
