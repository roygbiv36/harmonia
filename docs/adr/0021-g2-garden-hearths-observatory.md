# ADR 0021: G2: the Color Garden, Twin Hearths and the Quiet Observatory are places in the world

Status: accepted (owner waived approval check-ins; human visual review remains the release gate)

## Context

Discoveries 3–5 ("A new color", "Home and departure", "Open question") were separate discovery scenes reached from the
map. The game design (docs/game/GAME-DESIGN.md) asks for islands that are played, entirely with the guitar, in the one
world built in ADR 0017.

## Decision

- **Islands** (src/game/islands/{garden,hearths,observatory}.ts) are built from the shared puzzle kit, with a few small
  additive kit features: the `lifts`, `noteMidi` and `lit` conditions; `completesLesson`; a lock's `openText`; lantern
  `pluck`/`hint`; lantern-set `words` and `choice`; and an island's `singsOnArrival` and `invitation`.
- **The Color Garden.** The gate listens from Am and opens only for a chord that *lifts exactly one finger*. This is
  computed with `analyzeTransition`, so only Am7 (x02010) qualifies. Am → C also moves one finger, but it lifts nothing,
  so it does not count. The Bloomwing sings A (three fingers move) and answering it befriends it. Flowers open for Am,
  Am7 and A. The Bloomwing and the flowers are optional; only the gate completes the discovery. Asus2 is never presented
  as a one-finger move. The sky-bridge rises from Am7 to Twin Hearths.
- **Twin Hearths.** Playing Em or G lights its hearth. With both lit, playing a chord again by its hearth makes it home:
  the camp is pitched there and `world.home` is set. Any choice completes the discovery once. Home can be moved at any
  time, and nothing is judged. The sky-bridge onward rises from home. The observatory shows an amber home star when a
  home exists.
- **The Quiet Observatory.** Cmaj7, then C, swings the telescope. On the B string, open B (B3, midi 59) and then fret 1
  (C4, 60) light two stars along its line of sight and open the dome on a constellation pointing to the Falling Stones.
  The notes come from STANDARD_TUNING.
- **Evidence.** Completion in the world calls `completeLessonInternal` with `detected` when the solving input was heard
  and `self-report` for touch or keys. Detected evidence is never downgraded.
- **Legacy.** `openLesson` for d3–d5 walks Lumen to the island instead of opening a scene. The NewColor, Home and
  OpenQuestion stages were removed, and their tests were ported to src/game/islands/*.test.ts,
  src/app/world.islands.test.ts, src/ui/game/islands/garden/g2Islands.test.tsx and tests/e2e/g2-islands.spec.ts.
- **Art.** The art comes from original seeded generators (scripts/art/island-{garden,hearths,observatory}.mjs) that
  write symbol sheets public/art/isl-*.svg, using flat fills only.

## Unresolved

- On phones, the counter-scaled signpost boards (G1) cover part of each island at 390 px wide.
- Musical feedback on the stars depends on single-note detection, which has not been measured on real devices
  (docs/KNOWN_LIMITATIONS.md).
