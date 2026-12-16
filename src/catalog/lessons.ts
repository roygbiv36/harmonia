import type { Exercise } from './lessonTypes';

/**
 * Journey curriculum: seven short discoveries (docs/CURRICULUM.md "Journey").
 *
 * Content rules (docs/PRODUCT.md, docs/UX.md, AGENTS.md):
 * - Plain language; no notation literacy assumed. Strings are named by position and letter,
 *   fingers by name and number (1 index, 2 middle, 3 ring, 4 little).
 * - Sound descriptions are hedged ("may sound", "some people hear"); never stated as fact.
 * - Every voicing ID refers to src/catalog/voicings.ts and is checked by validateLessons.
 * - Prerequisites are suggestions only; nothing is ever locked.
 *
 * Bump an exercise's `version` when its content changes meaningfully, and bump
 * JOURNEY_VERSION when the set or order of exercises changes. Existing progress is preserved
 * by migrateExerciseProgress (src/practice/progress.ts). See docs/adr/0008-curriculum-interpretation.md.
 */
export const JOURNEY_VERSION = 1;

export const EXERCISES: readonly Exercise[] = [
  {
    id: 'd1-first-sound',
    version: 1,
    order: 1,
    title: 'First sound',
    objective: 'Make a full, ringing sound: first the open strings, then an E minor shape that uses just two fingers.',
    prerequisiteSuggestions: [],
    referenceVoicingIds: ['em-open'],
    steps: [
      {
        kind: 'imitate',
        prompt:
          'Without pressing anything, brush your thumb or pick slowly across all six strings, from the thickest to the thinnest. Let them ring.',
        voicingIds: [],
      },
      {
        kind: 'listen',
        prompt: 'Now listen to E minor (Em). It uses the same six strings, with two fingers pressing down.',
        voicingIds: ['em-open'],
      },
      {
        kind: 'imitate',
        prompt:
          'Place your middle finger (2) on the second-thickest string (the A string) just behind fret 2, and your ring finger (3) on the next string over (the D string), also at fret 2. Strum slowly across all six strings.',
        voicingIds: ['em-open'],
      },
      {
        kind: 'imitate',
        prompt:
          'Lift both fingers and strum, then put them back and strum again. Notice how two small presses change the whole sound.',
        voicingIds: ['em-open'],
      },
      {
        kind: 'apply',
        prompt: 'Strum Em four times, slowly and evenly, letting each strum ring before the next one.',
        voicingIds: ['em-open'],
      },
    ],
    successMode: 'self-report',
    hints: [
      'Press with your fingertips, close to the fret wire, not on top of it.',
      'If a string sounds buzzy or dull, arch your fingers a little so they do not touch the neighbouring strings.',
      'Slow is fine. There is no timer.',
    ],
    easierAlternatives: [],
    completionEvidence: 'You strum the Em shape and choose "Got it" when it rings to your satisfaction (self-reported).',
    awardsMarker: 'first-sound',
    durationSeconds: [30, 60],
  },
  {
    id: 'd2-one-finger',
    version: 1,
    order: 2,
    title: 'One finger changes everything',
    objective:
      'Hear how changing only the thinnest string (high E) moves the sound: open, fret 2, then fret 3, across Dsus2, D and Dsus4.',
    prerequisiteSuggestions: ['d1-first-sound'],
    referenceVoicingIds: ['dsus2-open', 'd-open', 'dsus4-open'],
    steps: [
      {
        kind: 'listen',
        prompt:
          'Listen to three shapes: Dsus2, D and Dsus4. Only the thinnest string (high E) changes: open, then fret 2, then fret 3.',
        voicingIds: ['dsus2-open', 'd-open', 'dsus4-open'],
        focusString: 5,
      },
      {
        kind: 'compare',
        prompt:
          'Compare Dsus2 and D. Your index (1) and ring (3) fingers stay where they are; adding your middle finger (2) at fret 2 on the thinnest string is the only change.',
        voicingIds: ['dsus2-open', 'd-open'],
        focusString: 5,
      },
      {
        kind: 'compare',
        prompt:
          'Compare D and Dsus4. The thinnest string goes up one more fret, to fret 3. Your ring finger is already busy, so with this fingering your middle finger lifts and your little finger (4) presses fret 3.',
        voicingIds: ['d-open', 'dsus4-open'],
        focusString: 5,
      },
      {
        kind: 'imitate',
        prompt:
          'Play Dsus2, then D, then Dsus4, strumming only the four thinnest strings. Keep your index and ring fingers planted the whole time.',
        voicingIds: ['dsus2-open', 'd-open', 'dsus4-open'],
        focusString: 5,
      },
      {
        kind: 'choose',
        prompt:
          'Which of the three would you like to land on? Some people hear D as settled and the other two as leaning somewhere. Your ear decides.',
        voicingIds: ['dsus2-open', 'd-open', 'dsus4-open'],
        focusString: 5,
      },
      {
        kind: 'apply',
        prompt: 'Rock back and forth between any two of them at your own pace and listen to the top note move.',
        voicingIds: ['dsus2-open', 'd-open', 'dsus4-open'],
        focusString: 5,
      },
    ],
    successMode: 'self-report',
    hints: [
      'Avoid the two thickest strings for these shapes. Start your strum on the D string, the fourth string from the thinnest.',
      'If reaching fret 3 with your little finger is tricky, go back and forth between Dsus2 and D first: that is a true one-finger change.',
      'Listen to the thinnest string only: it moves up a little at each step.',
    ],
    easierAlternatives: [],
    completionEvidence:
      'You play at least one change between these shapes and choose "Got it" (self-reported). Comparing two different shapes also counts as your first contrast.',
    awardsMarker: 'first-contrast',
    durationSeconds: [45, 90],
  },
  {
    id: 'd3-new-color',
    version: 1,
    order: 3,
    title: 'A new color',
    objective:
      'Change one note of A minor (Am) to reach two different colors: Am7 by lifting one finger, and A by moving the B-string note up one fret.',
    prerequisiteSuggestions: ['d1-first-sound'],
    referenceVoicingIds: ['am-open', 'am7-open', 'a-open'],
    steps: [
      {
        kind: 'listen',
        prompt: 'Listen to Am, then Am7. Only the G string (third from the thinnest) changes.',
        voicingIds: ['am-open', 'am7-open'],
        focusString: 3,
      },
      {
        kind: 'compare',
        prompt:
          'Compare Am and Am7. In Am your ring finger (3) presses the G string at fret 2. Lift just that finger and let the G string ring open: that is Am7.',
        voicingIds: ['am-open', 'am7-open'],
        focusString: 3,
      },
      {
        kind: 'imitate',
        prompt:
          'Play Am, lift your ring finger for Am7, then put it back. Strum from the A string (fifth from the thinnest) and skip the thickest string.',
        voicingIds: ['am-open', 'am7-open'],
        focusString: 3,
      },
      {
        kind: 'compare',
        prompt:
          'Now compare Am and A. Only one note changes: the B string (second thinnest) moves from fret 1 to fret 2. With the suggested fingering your hand rearranges, though: index (1) on the D string, middle (2) on the G string and ring (3) on the B string, all at fret 2.',
        voicingIds: ['am-open', 'a-open'],
        focusString: 4,
      },
      {
        kind: 'imitate',
        prompt: 'Play Am, then A, then Am again. Take your time with the change; watch the diagram if it helps.',
        voicingIds: ['am-open', 'a-open'],
        focusString: 4,
      },
      {
        kind: 'choose',
        prompt:
          'Which new color would you like to keep after Am: Am7 or A? Some people hear A as brighter and Am7 as softer, but there is no correct answer.',
        voicingIds: ['am7-open', 'a-open'],
      },
    ],
    successMode: 'self-report',
    hints: [
      'Am7 is the easier change: only one finger lifts.',
      'For A, three fingers sit side by side at fret 2. If they feel cramped, angle them slightly.',
      'You may see Asus2 elsewhere in the app. With the fingerings used here, Am to Asus2 is not a one-finger change, so this discovery uses Am7 and A instead.',
    ],
    easierAlternatives: [],
    completionEvidence:
      'You play Am and at least one of Am7 or A, then choose "Got it" (self-reported).',
    durationSeconds: [60, 120],
  },
  {
    id: 'd4-home-departure',
    version: 1,
    order: 4,
    title: 'Home and departure',
    objective:
      'Move between Em and G, two chords that share two of their three notes, and decide for yourself which one feels like home.',
    prerequisiteSuggestions: ['d1-first-sound'],
    referenceVoicingIds: ['em-open', 'g-open'],
    steps: [
      {
        kind: 'listen',
        prompt: 'Listen to Em, then G, then Em again. They share two notes, so the change may feel gentle.',
        voicingIds: ['em-open', 'g-open'],
      },
      {
        kind: 'compare',
        prompt:
          'Compare Em and G. Your middle finger (2) stays on the A string at fret 2. Your ring finger (3) moves to the thickest string at fret 3, and your little finger (4) adds fret 3 on the thinnest string.',
        voicingIds: ['em-open', 'g-open'],
      },
      {
        kind: 'imitate',
        prompt: 'Play Em, then G, then back to Em, slowly. Keep your middle finger down the whole time.',
        voicingIds: ['em-open', 'g-open'],
      },
      {
        kind: 'choose',
        prompt:
          'Which one feels like home to you, the place you would want to stop? Some people hear Em as home, others hear G. Either answer is fine.',
        voicingIds: ['em-open', 'g-open'],
      },
      {
        kind: 'apply',
        prompt:
          'Play back and forth a few times and stop on whichever chord you chose, or keep going without stopping. Nothing has to resolve.',
        voicingIds: ['em-open', 'g-open'],
      },
    ],
    successMode: 'choice',
    hints: [
      'Keeping your middle finger down is the anchor of this change.',
      'If the full G is a stretch, use the one-finger G: only your ring finger on the thinnest string at fret 3, strumming the four thinnest strings.',
      'Your choice of home can change from day to day. That is part of listening.',
    ],
    easierAlternatives: ['g-easy'],
    completionEvidence: 'You choose which chord feels like home. Any choice completes the discovery.',
    awardsMarker: 'first-common-tone-transition',
    durationSeconds: [45, 90],
  },
  {
    id: 'd5-open-question',
    version: 1,
    order: 5,
    title: 'Open question',
    objective:
      'Hear the single note that separates Cmaj7 from C: the B string open in Cmaj7, then fret 1 in C.',
    prerequisiteSuggestions: ['d1-first-sound'],
    referenceVoicingIds: ['cmaj7-open', 'c-open'],
    steps: [
      {
        kind: 'listen',
        prompt: 'Listen to Cmaj7, then C. Pay attention to the B string, the second thinnest.',
        voicingIds: ['cmaj7-open', 'c-open'],
        focusString: 4,
      },
      {
        kind: 'compare',
        prompt:
          'Compare them. Your ring (3) and middle (2) fingers stay put. In C your index finger (1) adds fret 1 on the B string, so that note steps up by the smallest possible amount.',
        voicingIds: ['cmaj7-open', 'c-open'],
        focusString: 4,
      },
      {
        kind: 'imitate',
        prompt: 'Play Cmaj7, then add your index finger for C. Strum from the A string and skip the thickest string.',
        voicingIds: ['cmaj7-open', 'c-open'],
        focusString: 4,
      },
      {
        kind: 'choose',
        prompt:
          'Which would you rather stop on? Some people hear Cmaj7 as a question left open and C as an answer; others hear it the other way round, or neither.',
        voicingIds: ['cmaj7-open', 'c-open'],
        focusString: 4,
      },
      {
        kind: 'apply',
        prompt: 'Try the reverse: play C, then lift your index finger for Cmaj7. Listen to the B string again.',
        voicingIds: ['c-open', 'cmaj7-open'],
        focusString: 4,
      },
    ],
    successMode: 'self-report',
    hints: [
      'Cmaj7 is a good place to start: it uses only two fingers.',
      'Curl your index finger so it does not touch the thinnest string, which stays open in both shapes.',
    ],
    easierAlternatives: [],
    completionEvidence: 'You play the change between Cmaj7 and C and choose "Got it" (self-reported).',
    durationSeconds: [30, 75],
  },
  {
    id: 'd6-bass-motion',
    version: 1,
    order: 6,
    title: 'Bass motion',
    objective:
      'Hear the lowest note move under the chords: G, B, E through G, G/B and Em, then optionally G, F#, E through G, D/F# and Em.',
    prerequisiteSuggestions: ['d4-home-departure'],
    referenceVoicingIds: ['g-open', 'gb-open', 'em-open', 'dfs-full'],
    steps: [
      {
        kind: 'listen',
        prompt: 'Listen to G, then G/B, then Em. Follow only the lowest note: G, then B, then E.',
        voicingIds: ['g-open', 'gb-open', 'em-open'],
      },
      {
        kind: 'compare',
        prompt:
          'Compare G and G/B. The upper notes stay the same. Lift your ring finger (3) off the thickest string and do not strum it, so the lowest note becomes the B on the A string, under your middle finger (2).',
        voicingIds: ['g-open', 'gb-open'],
      },
      {
        kind: 'imitate',
        prompt:
          'Play G, then G/B, then Em. For Em, lift your little finger, keep your middle finger on the A string at fret 2 and put your ring finger on the D string at fret 2.',
        voicingIds: ['g-open', 'gb-open', 'em-open'],
      },
      {
        kind: 'listen',
        prompt:
          'Another path: G, then D/F#, then Em. This time the lowest note walks down on the thickest string: fret 3, fret 2, then open.',
        voicingIds: ['g-open', 'dfs-full', 'em-open'],
        focusString: 0,
      },
      {
        kind: 'imitate',
        prompt:
          'Optional: try G, D/F#, Em yourself. This D/F# uses four fingers and the A string must stay silent. If it is too much, choose "Easier shape" for a three-finger version that also leaves out the thinnest string.',
        voicingIds: ['g-open', 'dfs-full', 'em-open'],
        focusString: 0,
      },
      {
        kind: 'choose',
        prompt:
          'Which bass path do you prefer: G, B, E or G, F#, E? Some people hear the second as a smoother walk downward. Pick whichever you like.',
        voicingIds: ['gb-open', 'dfs-full'],
      },
    ],
    successMode: 'self-report',
    hints: [
      'Strumming only from the string that holds the lowest note keeps the bass clear.',
      'The four-finger D/F# is optional. The three-finger easier shape has not yet been checked on a real guitar by a player; if it feels awkward, skip it.',
      'Silencing the A string for D/F#: let the underside of your index finger lightly touch it.',
    ],
    easierAlternatives: ['dfs-partial'],
    completionEvidence:
      'You play G, G/B, Em (the G, F#, E path is optional) and choose "Got it" (self-reported).',
    durationSeconds: [60, 120],
  },
  {
    id: 'd7-make-a-phrase',
    version: 1,
    order: 7,
    title: 'Make a phrase',
    objective: 'Choose three or four shapes, save them as your own phrase, play it back, and try a different ending.',
    prerequisiteSuggestions: ['d2-one-finger', 'd4-home-departure'],
    referenceVoicingIds: [
      'em-open',
      'g-open',
      'gb-open',
      'd-open',
      'dsus2-open',
      'dsus4-open',
      'am-open',
      'am7-open',
      'a-open',
      'c-open',
      'cmaj7-open',
    ],
    steps: [
      {
        kind: 'listen',
        prompt: 'Listen to one possible phrase made from shapes you have met. It is only an example, not a model to copy.',
        voicingIds: ['em-open', 'cmaj7-open', 'g-open', 'dsus2-open'],
      },
      {
        kind: 'choose',
        prompt:
          'Pick three or four shapes in any order. Tap a shape to hear it, then add it to your phrase. Repeats are allowed.',
        voicingIds: ['em-open', 'g-open', 'd-open', 'dsus2-open', 'am7-open', 'c-open', 'cmaj7-open'],
      },
      {
        kind: 'apply',
        prompt: 'Save your phrase and play it back. Stop is always available.',
        voicingIds: [],
      },
      {
        kind: 'apply',
        prompt: 'Change only the last shape and play the phrase again. Listen to how a different ending may change the whole phrase.',
        voicingIds: [],
      },
      {
        kind: 'imitate',
        prompt: 'Play your phrase on the guitar. Try it once using only the diagrams, without reading the chord names.',
        voicingIds: [],
      },
    ],
    successMode: 'phrase-saved',
    hints: [
      'Neighbouring shapes that keep a finger in place are easier to chain together.',
      'Ending on the chord you chose as home in "Home and departure" is one option; ending somewhere else is another.',
      'Use an easier shape whenever one is offered. The phrase is yours either way.',
    ],
    easierAlternatives: ['g-easy'],
    completionEvidence: 'You save a phrase of at least three shapes. Saving it completes the discovery.',
    awardsMarker: 'first-phrase',
    durationSeconds: [60, 120],
  },
];

const BY_ID: ReadonlyMap<string, Exercise> = new Map(EXERCISES.map((e) => [e.id, e]));

/** Look up a journey exercise by its stable ID. */
export function getExercise(id: string): Exercise | undefined {
  return BY_ID.get(id);
}
