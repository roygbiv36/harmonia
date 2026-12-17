# R1 art direction: The Resonant Garden

This direction applies docs/CREATIVE-DIRECTION.md and docs/ART-BIBLE.md, using art/explore.svg as the reference.
It covers the redesign stages R1 (art kit, tokens, regions) and R2 (the Explore scene). Everything here is
original. The art is generated procedurally by `scripts/art/generate-art.mjs` from seeded randomness, so the
output is the same on every run. No stock, traced or third-party imagery is used. The only third-party assets
are the two OFL-1.1 font families listed in docs/THIRD_PARTY_LICENSES.md.

## Concept

A floating, moss-capped island holds a flowering tree. It hangs in a night sky drawn with astronomical
linework. The tree cradles the current chord: a warm, luminous body, with six small lights under it, one per
string. Chords you can reach float around it as engraved brass medallions. Paths join them, and each path's
shape tells you how hard the change is.

The playable instrument is a crafted rosewood neck in the foreground, with fronds around it. Sound is what
brings the scene to life. When a string sounds, its line and glow light up, the lanterns brighten and the
tree catches the light. Nothing animates on its own except slow ambient drift, which stops under reduced
motion.

Layering, back to front:

1. Sky: a region gradient, then `sky.svg`, which holds stars, dust, sparkles, an armillary ring, constellations, the moon and a planet.
2. Far scenery: `far-{silhouette}.svg`, with paper-cut depth bands and mist. It crossfades in ≤ 450 ms when the region changes.
3. Mist tint: the region's mist colour, soft-light blended.
4. Midground: `mid.svg`, with a cliff and waterfall, arches, a bridge, and on desktop a great arch and a tower.
5. Island stage: `island.svg`. It has roots, strata, a moss cap, a ruin arch, a lantern post, the tree and its blossom clusters, lanterns and petals.
6. Constellation: the paths, the medallions, and the luminous central body with its six string voices. This layer is the SVG plus an HTML button layer.
7. Foreground: `fronds-left.svg` and `fronds-right.svg`, then the instrument (wood texture `fretboard-wood.svg`).
8. Paper grain: `grain.svg`, an overlay at about 10% opacity.

`art/explore-scene.svg` is the layered master. Its Inkscape layers carry the same names, and a hidden guide
layer shows the phone crop. The editable kit sources are in `art/kit/`. The optimized runtime copies are in
`public/art/`. The backdrops use a 1600×1000 artboard and are cropped with `object-fit: cover`, so wider
screens show more of the panorama. The island uses stage coordinates: a 390×420 stage with the tree cradle at
(195, 165).

## Palette

| Token | Hex | Role |
|---|---|---|
| `night` | #0B1424 | Canvas, deep sky, text on amber and rose |
| `indigo` | #1B2E4B | Sunken panels, night sky |
| `teal` | #2D6C6B | Far hills, region accent (Tidewater) |
| `moss` | #5B8F72 | Island cap, foliage, region accent (Moss Hollow) |
| `amber` | #E6B86B | **Active sound only**: the sounding chord, the previewed path, the playing entry, primary buttons |
| `rose` | #D67C8C | **Change**: changed voices, destination markers, blossoms |
| `ivory` | #F4E9D6 | Text, strings, kept voices before a change |
| Supporting | `ivory-dim` #C8BCA6, `brass` #C9A15A, `copper` #B9774A, `wood` / `wood-deep` / `wood-light`, `string` #EFE3CC | Captions, rims, wood, strings |

Measured contrast:

| Pair | Ratio |
|---|---|
| ivory on surface | 13.1 |
| ivory-dim on surface | 8.4 |
| ivory-dim on indigo | 7.3 |
| amber on indigo | 7.4 |
| rose on surface | 5.3 |
| night on amber | 10.0 |
| night on rose | 6.3 |

Colour is never the only cue:

- Kept voices are circles; changed voices are diamonds; muted voices are dark crosses.
- Destination markers are dashed rings.
- Departing fingers are dashed and faded.
- Move counts are dots.
- Common tones are shown by the dash pattern.

The tokens live in `src/styles/app.css` (`@theme`). The semantic tokens are the old names mapped onto the dark
palette: `canvas`, `surface`, `sunken`, `line`, `ink`, `ink-muted`, `accent`, `changed` and `calm`. The legacy
screens therefore pick up the new palette without being rewritten.

## Type

- **Cormorant Garamond** (500, 600 and 500 italic), as `font-display`. Used for chord names, chapter labels, invitations and titles.
- **Inter Variable**, as `font-sans`. Used for every label, caption and control.

Both fonts are bundled locally as latin WOFF2 files and precached for offline use. Captions are at least 11 px.
Chord names inside medallions are at least 12 px.

## Harmonic regions

Regions are chosen deterministically by the current chord's root pitch class
(`src/ui/world/model/regions.ts`), so the same chord always lands in the same place. Each region sets the CSS
variables `--color-region-sky-top`, `-sky-mid`, `-sky-low`, `-glow`, `-accent` and `-mist`, and picks a
silhouette set.

| Region | Silhouette | Root pitch classes |
|---|---|---|
| Moss Hollow | peaks | E |
| Rose Dusk | arches | D, D♯ |
| Lantern Terraces | terraces | G, G♯ |
| Tidewater Reach | mesas | A, A♯ |
| Ivory Observatory | domes | C, F |
| Violet Spires | spires | C♯, F♯, B |

The region name is the chapter label in the top bar. Regions are decoration only. They do not encode distance
or function, and the legend says so.

## Constellation encoding

Recorded decision: **wider path = fewer fingers move**, so the easy change looks like the inviting, well-worn
path.

| Path width | Fingers moving |
|---|---|
| 5 | 1 |
| 3 | 2 |
| 1.8 | 3 |
| 1.2 | more than 3 |

| Dash pattern | Common tones |
|---|---|
| Solid | ≥ 3 |
| Long dashes | 2 |
| Dots | 1 |
| Sparse dash-dot | 0 |

A legend is available on demand (the glyph in the landscape's corner). Bodies sit on one orbit ring. Each
body's slot comes from a hash of its id, with linear probing, so a given chord's position is stable but
carries no meaning. The current chord's name is drawn inside the luminous body and stays secondary to the
shape and the sound.

## Motion vocabulary

All motion is CSS keyframes defined as tokens in `app.css`.

| Animation | Duration | Purpose |
|---|---|---|
| `string-vibrate` | 200 ms | The plucked string oscillates across its axis |
| `string-glow` | 1.1 s | An amber after-glow on the string |
| `voice-pulse` | 340 ms | The string's voice light under the body |
| `path-illuminate` | 300 ms | The previewed path draws in |
| `body-emerge` | 420 ms | A body appears for the first time in the storyboard |
| `scene-fade` | 420 ms | Region and overlay transitions |
| `bloom` | 450 ms | The answer when a phrase is saved |
| `destination` | 1.8 s loop | Destination markers breathe gently |
| `drift` | 14 s loop | Ambient sky drift |
| `lantern` | 5 s loop | Ambient lantern flicker |

Every string animation is delayed by that note's own offset in the audio plan (`planStrum` / `planString`), so
the light follows the strum order. Under reduced motion (the OS setting or the in-app override), ambient loops,
vibration and pulses are removed. A static amber highlight is shown while sound plays instead.

## The Em → Em7 interaction prototype

The storyboard runs in the live app, not as a mock-up.

1. **Quiet scene.** Em glows in the tree. No neighbors are shown yet. The invitation reads *"Touch a string"*.
2. **First touch.** Releasing a touch on a string turns sound on and plays that string, in the same gesture: a
   touch press does not count as a user activation for audio, but its release does. The string vibrates and
   glows. The Em7 medallion emerges, with the invitation *"Change one finger. Hear what happens."*
3. **Preview.** Tapping Em7 auditions it quietly if sound is on, and lights the path amber with a small label:
   "1 move · 3 kept". A compact strip docks above the instrument, holding Cancel, Compare, Practise and **Move
   here**. On the neck, finger 2 stays anchored with an ivory ring, finger 3 fades with a dashed outline, and the
   D string's mark turns into a dashed rose open ring. The voice that will change gets a dashed rose ring under
   the body.
4. **Commit.** After Move here, Em7 becomes the luminous body. Kept voices are amber circles and the changed
   voice is a rose diamond. A caption reads "From Em: 1 finger moved", with a button to practise that change.
5. **Two more paths** open, and the learner chooses one freely.
6. **Phrase offer.** *"Keep this path as a phrase?"* Choosing **Keep this path** saves Em → Em7 → (the choice)
   as a phrase. A small rose bloom appears on the phrase ribbon.

"Skip intro" is available at every step. There are no forced delays. Completion is stored in
`settings.onboardingDone`.

## Class vocabulary for later scenes (R3)

- `src/ui/world/classes.ts` defines `GLYPH_BUTTON`, `CAPTIONED_BUTTON`, `GLYPH_CAPTION`, `BRASS_BUTTON`, `QUIET_BUTTON`, `GLASS_PANEL`, `DISPLAY_TITLE`, `INVITATION` and `ART_BASE`.
- `src/ui/world/Glyph.tsx` draws the etched gold glyphs from `public/art/icons.svg`: settings, map, back, play, stop, pause, phrase, legend, close, notes, practice, add, sound-off, sound-on and bloom.
- Shared scene pieces: `SceneBackdrop`, `PaperGrain`, `ForegroundFronds` and `TopBar` / `MapMenu`.
