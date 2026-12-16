/** Practice contracts (docs/AUDIO.md "Practice state", docs/UX.md "Feedback"). */

export type PracticePhase = 'idle' | 'reference' | 'ready' | 'attempt' | 'feedback' | 'complete';

/** Self-report is always distinguished from detected evidence. */
export type EvidenceType = 'self-report' | 'detected';

export type ManualOutcome = 'got-it' | 'try-again' | 'easier-shape';

/** Microphone feedback states. There is no "failure" state: ambiguity is never red. */
export type MicFeedback = 'listening' | 'uncertain' | 'matched' | 'retry';

export type MicAvailability = 'unrequested' | 'requesting' | 'granted' | 'denied' | 'unavailable';

export interface PracticeTarget {
  /** Voicing practised (chord practice) … */
  voicingId?: string;
  /** … or a transition from → to. */
  fromVoicingId?: string;
  /** … or a single note (M4 mic note practice), MIDI number. */
  noteMidi?: number;
}

export interface PracticeState {
  phase: PracticePhase;
  target: PracticeTarget;
  attempts: number;
  lastOutcome: ManualOutcome | null;
  mic: MicAvailability;
  micFeedback: MicFeedback | null;
  /** Evidence recorded on completion. */
  evidence: EvidenceType | null;
}

export type PracticeEvent =
  | { type: 'START'; target: PracticeTarget; playReference: boolean }
  | { type: 'REFERENCE_DONE' }
  | { type: 'SKIP_REFERENCE' }
  | { type: 'BEGIN_ATTEMPT' }
  | { type: 'MANUAL'; outcome: ManualOutcome }
  | { type: 'MIC_REQUESTED' }
  | { type: 'MIC_GRANTED' }
  | { type: 'MIC_DENIED' }
  | { type: 'MIC_UNAVAILABLE' }
  | { type: 'MIC_FEEDBACK'; feedback: MicFeedback }
  | { type: 'REPEAT' }
  | { type: 'EXIT' };

/** Result of single-note pitch estimation over one analysis frame. */
export interface PitchEstimate {
  frequency: number | null; // Hz, null = no confident pitch
  confidence: number; // 0..1
  rms: number;
  /** 'silence' below level gate, 'unpitched' when confidence below gate. */
  kind: 'pitched' | 'silence' | 'unpitched';
}
