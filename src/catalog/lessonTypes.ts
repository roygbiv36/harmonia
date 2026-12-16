/** Curriculum contracts (docs/CURRICULUM.md "Exercise schema"). */

export type StepKind =
  | 'listen' // hear one or more reference voicings
  | 'compare' // A/B compare two voicings at equal loudness and duration
  | 'imitate' // play it physically; manual confirmation
  | 'choose' // learner makes a musical choice (e.g. which chord feels like home)
  | 'apply'; // learner builds / saves / plays back something of their own

export interface LessonStep {
  kind: StepKind;
  /** Plain-language prompt, no notation literacy assumed. */
  prompt: string;
  voicingIds: string[];
  /** Optional string index (0 = low E) to draw attention to, e.g. the high E string in lesson 2. */
  focusString?: number;
}

export type SuccessMode = 'self-report' | 'choice' | 'phrase-saved';

export type DiscoveryMarkerId = 'first-sound' | 'first-contrast' | 'first-common-tone-transition' | 'first-phrase';

export interface Exercise {
  id: string; // stable
  version: number; // bump on content revision; progress must migrate or remain valid
  order: number; // journey position 1..7
  title: string;
  objective: string;
  /** Suggestions only — never locks. */
  prerequisiteSuggestions: string[];
  referenceVoicingIds: string[];
  steps: LessonStep[];
  successMode: SuccessMode;
  hints: string[];
  /** Easier voicing IDs offered by "Easier shape". */
  easierAlternatives: string[];
  /** Human-readable description of what counts as completion evidence. */
  completionEvidence: string;
  /** Marker awarded (once) when this discovery is completed, if any. */
  awardsMarker?: DiscoveryMarkerId;
  /** Expected duration band in seconds (spec: 30–120). */
  durationSeconds: [number, number];
}
