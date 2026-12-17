/**
 * Touch gestures on the instrument, as plain state (no DOM): a touch on one lane plucks that string; a swipe that
 * crosses at least STRUM_LANES lanes in one gesture becomes a strum of the whole chord.
 */

/** Lanes a swipe must cross (including the first) to count as a strum. */
export const STRUM_LANES = 3;

export interface StringGesture {
  /** String touched first (null when the gesture started outside the lanes). */
  first: number | null;
  /** Strings crossed so far, in order of first contact. */
  visited: number[];
  /** True once the gesture became a strum (reported once). */
  strummed: boolean;
}

export function startGesture(lane: number | null): StringGesture {
  return { first: lane, visited: lane === null ? [] : [lane], strummed: false };
}

/**
 * Feeds the lane under the pointer. Returns the new gesture and whether it just became a strum (true exactly once).
 */
export function moveGesture(g: StringGesture, lane: number | null): { gesture: StringGesture; becameStrum: boolean } {
  if (lane === null || g.visited.includes(lane)) return { gesture: g, becameStrum: false };
  const visited = [...g.visited, lane];
  const becameStrum = !g.strummed && visited.length >= STRUM_LANES;
  return { gesture: { ...g, visited, strummed: g.strummed || becameStrum }, becameStrum };
}
