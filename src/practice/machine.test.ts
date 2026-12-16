import { describe, expect, it } from 'vitest';
import { canSelfReport, initialPracticeState, isTerminal, practiceReducer } from './machine';
import type { PracticeEvent, PracticePhase, PracticeState } from './types';

const target = { voicingId: 'em-open' };

function run(events: PracticeEvent[], from: PracticeState = initialPracticeState): PracticeState {
  return events.reduce(practiceReducer, from);
}

const toReference: PracticeEvent[] = [{ type: 'START', target, playReference: true }];
const toReady: PracticeEvent[] = [{ type: 'START', target, playReference: false }];
const toAttempt: PracticeEvent[] = [...toReady, { type: 'BEGIN_ATTEMPT' }];
const toFeedback: PracticeEvent[] = [...toAttempt, { type: 'MANUAL', outcome: 'try-again' }];
const toComplete: PracticeEvent[] = [...toAttempt, { type: 'MANUAL', outcome: 'got-it' }];

const statesByPhase: Record<PracticePhase, PracticeState> = {
  idle: initialPracticeState,
  reference: run(toReference),
  ready: run(toReady),
  attempt: run(toAttempt),
  feedback: run(toFeedback),
  complete: run(toComplete),
};

const allPhases = Object.keys(statesByPhase) as PracticePhase[];

const allEvents: PracticeEvent[] = [
  { type: 'START', target, playReference: true },
  { type: 'START', target, playReference: false },
  { type: 'REFERENCE_DONE' },
  { type: 'SKIP_REFERENCE' },
  { type: 'BEGIN_ATTEMPT' },
  { type: 'MANUAL', outcome: 'got-it' },
  { type: 'MANUAL', outcome: 'try-again' },
  { type: 'MANUAL', outcome: 'easier-shape' },
  { type: 'MIC_REQUESTED' },
  { type: 'MIC_GRANTED' },
  { type: 'MIC_DENIED' },
  { type: 'MIC_UNAVAILABLE' },
  { type: 'MIC_FEEDBACK', feedback: 'matched' },
  { type: 'REPEAT' },
  { type: 'EXIT' },
];

describe('initialPracticeState', () => {
  it('is idle with the microphone unrequested', () => {
    expect(initialPracticeState).toEqual({
      phase: 'idle',
      target: {},
      attempts: 0,
      lastOutcome: null,
      mic: 'unrequested',
      micFeedback: null,
      evidence: null,
    });
  });

  it('is frozen so it cannot be mutated by accident', () => {
    expect(Object.isFrozen(initialPracticeState)).toBe(true);
    expect(Object.isFrozen(initialPracticeState.target)).toBe(true);
  });
});

describe('practiceReducer — main flow', () => {
  it('START with reference → reference → REFERENCE_DONE → ready', () => {
    const s1 = practiceReducer(initialPracticeState, { type: 'START', target, playReference: true });
    expect(s1.phase).toBe('reference');
    expect(s1.target).toEqual(target);
    expect(s1.target).not.toBe(target); // copied, not aliased
    const s2 = practiceReducer(s1, { type: 'REFERENCE_DONE' });
    expect(s2.phase).toBe('ready');
  });

  it('START without reference (manual path) goes straight to ready', () => {
    const s = practiceReducer(initialPracticeState, { type: 'START', target, playReference: false });
    expect(s.phase).toBe('ready');
    expect(s.attempts).toBe(0);
  });

  it('SKIP_REFERENCE from reference → ready', () => {
    expect(practiceReducer(statesByPhase.reference, { type: 'SKIP_REFERENCE' }).phase).toBe('ready');
  });

  it('BEGIN_ATTEMPT ready → attempt', () => {
    expect(practiceReducer(statesByPhase.ready, { type: 'BEGIN_ATTEMPT' }).phase).toBe('attempt');
  });

  it.each(['ready', 'attempt', 'feedback'] as const)('MANUAL got-it from %s → complete with self-report', (phase) => {
    const s = practiceReducer(statesByPhase[phase], { type: 'MANUAL', outcome: 'got-it' });
    expect(s.phase).toBe('complete');
    expect(s.evidence).toBe('self-report');
    expect(s.lastOutcome).toBe('got-it');
    expect(s.attempts).toBe(statesByPhase[phase].attempts + 1);
  });

  it('manual path can mark self-reported success without ever hearing a reference', () => {
    const s = run([...toReady, { type: 'MANUAL', outcome: 'got-it' }]);
    expect(s.phase).toBe('complete');
    expect(s.evidence).toBe('self-report');
  });

  it.each(['ready', 'attempt', 'feedback'] as const)('MANUAL try-again from %s → feedback, attempts++', (phase) => {
    const before = statesByPhase[phase];
    const s = practiceReducer(before, { type: 'MANUAL', outcome: 'try-again' });
    expect(s.phase).toBe('feedback');
    expect(s.attempts).toBe(before.attempts + 1);
    expect(s.lastOutcome).toBe('try-again');
    expect(s.evidence).toBeNull();
  });

  it.each(['ready', 'attempt', 'feedback'] as const)('MANUAL easier-shape from %s → feedback', (phase) => {
    const before = statesByPhase[phase];
    const s = practiceReducer(before, { type: 'MANUAL', outcome: 'easier-shape' });
    expect(s.phase).toBe('feedback');
    expect(s.lastOutcome).toBe('easier-shape');
    expect(s.attempts).toBe(before.attempts);
  });

  it('easier-shape then START with the swapped voicing restarts the exercise', () => {
    const fb = run([...toAttempt, { type: 'MANUAL', outcome: 'easier-shape' }]);
    const s = practiceReducer(fb, { type: 'START', target: { voicingId: 'easier' }, playReference: true });
    expect(s.phase).toBe('reference');
    expect(s.target).toEqual({ voicingId: 'easier' });
    expect(s.attempts).toBe(0);
    expect(s.lastOutcome).toBeNull();
  });

  it('REPEAT from feedback → ready, keeping attempts', () => {
    const fb = run([...toFeedback, { type: 'BEGIN_ATTEMPT' }]); // ignored in feedback
    expect(fb.phase).toBe('feedback');
    const s = practiceReducer(fb, { type: 'REPEAT' });
    expect(s.phase).toBe('ready');
    expect(s.attempts).toBe(1);
  });

  it('REPEAT from complete → ready, keeping attempts and clearing evidence', () => {
    const s = practiceReducer(statesByPhase.complete, { type: 'REPEAT' });
    expect(s.phase).toBe('ready');
    expect(s.attempts).toBe(1);
    expect(s.evidence).toBeNull();
  });

  it('counts attempts across try-again / repeat cycles', () => {
    const s = run([
      ...toAttempt,
      { type: 'MANUAL', outcome: 'try-again' },
      { type: 'REPEAT' },
      { type: 'BEGIN_ATTEMPT' },
      { type: 'MANUAL', outcome: 'try-again' },
      { type: 'REPEAT' },
      { type: 'BEGIN_ATTEMPT' },
      { type: 'MANUAL', outcome: 'got-it' },
    ]);
    expect(s.phase).toBe('complete');
    expect(s.attempts).toBe(3);
  });
});

describe('practiceReducer — microphone', () => {
  it('MIC_REQUESTED → requesting, MIC_GRANTED → granted + listening', () => {
    const s1 = practiceReducer(statesByPhase.ready, { type: 'MIC_REQUESTED' });
    expect(s1.mic).toBe('requesting');
    expect(s1.phase).toBe('ready');
    const s2 = practiceReducer(s1, { type: 'MIC_GRANTED' });
    expect(s2.mic).toBe('granted');
    expect(s2.micFeedback).toBe('listening');
  });

  it.each([
    ['MIC_DENIED', 'denied'],
    ['MIC_UNAVAILABLE', 'unavailable'],
  ] as const)('%s while requesting → %s, phase unchanged, micFeedback null', (type, mic) => {
    for (const phase of allPhases) {
      const requesting = practiceReducer(statesByPhase[phase], { type: 'MIC_REQUESTED' });
      const s = practiceReducer(requesting, { type });
      expect(s.mic).toBe(mic);
      expect(s.phase).toBe(phase);
      expect(s.micFeedback).toBeNull();
    }
  });

  it.each(['MIC_DENIED', 'MIC_UNAVAILABLE'] as const)('%s after granted returns to the manual path', (type) => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    const s = practiceReducer(granted, { type });
    expect(s.phase).toBe('attempt');
    expect(s.micFeedback).toBeNull();
  });

  it.each(['MIC_DENIED', 'MIC_UNAVAILABLE'] as const)('manual path is never blocked after %s', (type) => {
    const denied = run([{ type: 'MIC_REQUESTED' }, { type }], statesByPhase.ready);
    expect(canSelfReport(denied)).toBe(true);
    const attempt = practiceReducer(denied, { type: 'BEGIN_ATTEMPT' });
    expect(attempt.phase).toBe('attempt');
    const tryAgain = practiceReducer(attempt, { type: 'MANUAL', outcome: 'try-again' });
    expect(tryAgain.phase).toBe('feedback');
    const easier = practiceReducer(attempt, { type: 'MANUAL', outcome: 'easier-shape' });
    expect(easier.phase).toBe('feedback');
    const done = practiceReducer(attempt, { type: 'MANUAL', outcome: 'got-it' });
    expect(done.phase).toBe('complete');
    expect(done.evidence).toBe('self-report');
    expect(done.mic).toBe(type === 'MIC_DENIED' ? 'denied' : 'unavailable');
  });

  it('mic can be requested again after denial / unavailability', () => {
    const denied = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_DENIED' }], statesByPhase.ready);
    expect(practiceReducer(denied, { type: 'MIC_REQUESTED' }).mic).toBe('requesting');
    const unavailable = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_UNAVAILABLE' }], statesByPhase.ready);
    expect(practiceReducer(unavailable, { type: 'MIC_REQUESTED' }).mic).toBe('requesting');
  });

  it('MIC_FEEDBACK matched during attempt → complete with detected evidence', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    const s = practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'matched' });
    expect(s.phase).toBe('complete');
    expect(s.evidence).toBe('detected');
    expect(s.micFeedback).toBe('matched');
    expect(s.attempts).toBe(1);
    expect(isTerminal(s)).toBe(true);
  });

  it.each(['listening', 'uncertain', 'retry'] as const)('MIC_FEEDBACK %s only updates micFeedback, never fails', (fb) => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    const pre = fb === 'listening' ? practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'uncertain' }) : granted;
    const s = practiceReducer(pre, { type: 'MIC_FEEDBACK', feedback: fb });
    expect(s.micFeedback).toBe(fb);
    expect(s.phase).toBe('attempt');
    expect(s.attempts).toBe(0);
    expect(s.evidence).toBeNull();
    expect(s.lastOutcome).toBeNull();
  });

  it('MIC_FEEDBACK matched outside attempt only updates micFeedback', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.ready);
    const s = practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'matched' });
    expect(s.phase).toBe('ready');
    expect(s.micFeedback).toBe('matched');
    expect(s.evidence).toBeNull();
  });

  it('MIC_FEEDBACK is ignored unless the mic is granted', () => {
    for (const s of [statesByPhase.attempt, run([{ type: 'MIC_REQUESTED' }], statesByPhase.attempt)]) {
      expect(practiceReducer(s, { type: 'MIC_FEEDBACK', feedback: 'matched' })).toBe(s);
    }
  });

  it.each(['idle', 'reference', 'complete'] as const)(
    'MIC_FEEDBACK is ignored in %s even with the mic granted (no reference contamination, frozen result)',
    (phase) => {
      const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase[phase]);
      expect(granted.mic).toBe('granted');
      for (const feedback of ['listening', 'uncertain', 'matched', 'retry'] as const) {
        expect(practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback })).toBe(granted);
      }
    },
  );

  it('the reference sounding through the speakers cannot complete the exercise', () => {
    const s = run([
      { type: 'MIC_REQUESTED' },
      { type: 'MIC_GRANTED' },
      { type: 'START', target: { noteMidi: 45 }, playReference: true },
      { type: 'MIC_FEEDBACK', feedback: 'matched' }, // reference picked up by the mic: ignored
      { type: 'REFERENCE_DONE' },
    ]);
    expect(s.phase).toBe('ready');
    expect(s.micFeedback).toBe('listening');
    expect(s.evidence).toBeNull();
  });

  it('a detected match stays matched in complete while the note decays', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    const done = run(
      [
        { type: 'MIC_FEEDBACK', feedback: 'matched' },
        { type: 'MIC_FEEDBACK', feedback: 'uncertain' },
        { type: 'MIC_FEEDBACK', feedback: 'listening' },
      ],
      granted,
    );
    expect(done.phase).toBe('complete');
    expect(done.micFeedback).toBe('matched');
    expect(done.evidence).toBe('detected');
  });

  it('mic feedback updates in feedback phase without changing phase', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.feedback);
    const s = practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'matched' });
    expect(s.phase).toBe('feedback');
    expect(s.micFeedback).toBe('matched');
    expect(s.evidence).toBeNull();
  });

  it('a stale MIC_GRANTED / MIC_DENIED arriving after EXIT is ignored', () => {
    const requesting = run([{ type: 'MIC_REQUESTED' }], statesByPhase.attempt);
    const exited = practiceReducer(requesting, { type: 'EXIT' });
    expect(practiceReducer(exited, { type: 'MIC_GRANTED' })).toBe(initialPracticeState);
    expect(practiceReducer(exited, { type: 'MIC_DENIED' })).toBe(initialPracticeState);
    expect(practiceReducer(exited, { type: 'MIC_UNAVAILABLE' })).toBe(initialPracticeState);
  });

  it('identical MIC_FEEDBACK returns the same object', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    expect(practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'listening' })).toBe(granted);
  });

  it('self-report and detected evidence stay distinct with mic granted', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    expect(practiceReducer(granted, { type: 'MANUAL', outcome: 'got-it' }).evidence).toBe('self-report');
    expect(practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'matched' }).evidence).toBe('detected');
  });

  it('REPEAT and BEGIN_ATTEMPT reset micFeedback to listening when granted', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.attempt);
    const done = practiceReducer(granted, { type: 'MIC_FEEDBACK', feedback: 'matched' });
    const again = practiceReducer(done, { type: 'REPEAT' });
    expect(again.phase).toBe('ready');
    expect(again.micFeedback).toBe('listening');
    expect(again.mic).toBe('granted');
    const retried = practiceReducer(practiceReducer(again, { type: 'MIC_FEEDBACK', feedback: 'retry' }), {
      type: 'BEGIN_ATTEMPT',
    });
    expect(retried.micFeedback).toBe('listening');
  });

  it('a restart START keeps granted mic state', () => {
    const granted = run([{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }], statesByPhase.feedback);
    const s = practiceReducer(granted, { type: 'START', target: { noteMidi: 40 }, playReference: false });
    expect(s.mic).toBe('granted');
    expect(s.micFeedback).toBe('listening');
  });

  it('ignores MIC_GRANTED when not requesting, and duplicate MIC_REQUESTED', () => {
    expect(practiceReducer(statesByPhase.ready, { type: 'MIC_GRANTED' })).toBe(statesByPhase.ready);
    const requesting = practiceReducer(statesByPhase.ready, { type: 'MIC_REQUESTED' });
    expect(practiceReducer(requesting, { type: 'MIC_REQUESTED' })).toBe(requesting);
    const granted = practiceReducer(requesting, { type: 'MIC_GRANTED' });
    expect(practiceReducer(granted, { type: 'MIC_REQUESTED' })).toBe(granted);
    expect(practiceReducer(granted, { type: 'MIC_GRANTED' })).toBe(granted);
    expect(practiceReducer(statesByPhase.ready, { type: 'MIC_DENIED' })).toBe(statesByPhase.ready);
    expect(practiceReducer(statesByPhase.ready, { type: 'MIC_UNAVAILABLE' })).toBe(statesByPhase.ready);
  });
});

describe('practiceReducer — EXIT', () => {
  it.each(allPhases)('EXIT from %s returns initialPracticeState', (phase) => {
    expect(practiceReducer(statesByPhase[phase], { type: 'EXIT' })).toBe(initialPracticeState);
  });

  it('EXIT preserves nothing, including mic state and attempts', () => {
    const busy = run(
      [{ type: 'MIC_REQUESTED' }, { type: 'MIC_GRANTED' }, { type: 'MIC_FEEDBACK', feedback: 'uncertain' }],
      statesByPhase.feedback,
    );
    expect(busy.attempts).toBe(1);
    expect(practiceReducer(busy, { type: 'EXIT' })).toBe(initialPracticeState);
  });
});

describe('practiceReducer — invalid events are ignored', () => {
  const valid: Record<PracticePhase, Set<string>> = {
    idle: new Set(['START:true', 'START:false', 'MIC_REQUESTED', 'EXIT']),
    reference: new Set(['REFERENCE_DONE', 'SKIP_REFERENCE', 'MIC_REQUESTED', 'EXIT']),
    ready: new Set(['BEGIN_ATTEMPT', 'MANUAL:got-it', 'MANUAL:try-again', 'MANUAL:easier-shape', 'MIC_REQUESTED', 'EXIT']),
    attempt: new Set(['MANUAL:got-it', 'MANUAL:try-again', 'MANUAL:easier-shape', 'MIC_REQUESTED', 'EXIT']),
    feedback: new Set([
      'START:true',
      'START:false',
      'MANUAL:got-it',
      'MANUAL:try-again',
      'MANUAL:easier-shape',
      'REPEAT',
      'MIC_REQUESTED',
      'EXIT',
    ]),
    complete: new Set(['START:true', 'START:false', 'REPEAT', 'MIC_REQUESTED', 'EXIT']),
  };

  function key(e: PracticeEvent): string {
    if (e.type === 'START') return `START:${e.playReference}`;
    if (e.type === 'MANUAL') return `MANUAL:${e.outcome}`;
    return e.type;
  }

  for (const phase of allPhases) {
    for (const event of allEvents) {
      const k = key(event);
      if (valid[phase].has(k)) continue;
      it(`${k} in ${phase} returns the same state object`, () => {
        const s = statesByPhase[phase];
        expect(practiceReducer(s, event)).toBe(s);
      });
    }
  }

  it('ignores unknown event types', () => {
    const s = statesByPhase.ready;
    expect(practiceReducer(s, { type: 'NOPE' } as unknown as PracticeEvent)).toBe(s);
  });

  it('never mutates the input state', () => {
    for (const phase of allPhases) {
      const s = statesByPhase[phase];
      const snapshot = JSON.stringify(s);
      for (const e of allEvents) practiceReducer(s, e);
      expect(JSON.stringify(s)).toBe(snapshot);
    }
  });
});

describe('helpers', () => {
  it('canSelfReport only in ready / attempt / feedback', () => {
    expect(allPhases.filter((p) => canSelfReport(statesByPhase[p]))).toEqual(['ready', 'attempt', 'feedback']);
  });

  it('isTerminal only in complete', () => {
    expect(allPhases.filter((p) => isTerminal(statesByPhase[p]))).toEqual(['complete']);
  });
});
