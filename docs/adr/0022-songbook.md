# ADR 0022: Lumen's songbook replaces the Library and the phrase scene (G3)

Status: Accepted (G3). Listening stays beta (ADR 0015/0016): real-guitar accuracy is NOT YET MEASURED. Every songbook
action works by touch and keyboard too. The owner waived approval check-ins, so these decisions were taken
autonomously and are recorded here for review.

## Context

GAME-DESIGN §5 (island 7) and §9 ask for an in-world songbook that is played with the guitar. Before G3, saved phrases
lived in two places reached through the top-bar map:

- the Library (R3 LibraryScene): saved paths, rename and delete, export and import, learned shapes;
- the phrase scene (R3 PhraseScene, with its orrery): writing a phrase, beats, tempo, play-along, record by playing.

Both were full-screen "places" with an app header. That is the dashboard feel CREATIVE-DIRECTION asks us to remove.

## Decision

**One bound book, opened over the world.** `src/ui/game/songbook` exports
`Songbook({ open, onClose, initialSongId?, initialPage? })`. It is a modal dialog named "Lumen’s songbook" with:

- a leather cover, a stitched spine (on phones), page edges and a ribbon;
- lamplit indigo vellum pages, with gilt corners and ivory ink.

The art comes from `scripts/art/songbook.mjs`, which writes `public/art/songbook-*.svg`. The pages use dark vellum
rather than cream paper because every engraved component (shapes, medallions, fretboards) is drawn for dark grounds
and meets AA there. Rose is never used: it is reserved for feedback.

Phones turn one page at a time. Wide screens (`WIDE_QUERY`) show a two-page spread. The pages are, in order:

1. the frontispiece: the guitar-gesture legend, and an invitation to the Loom while the book is empty;
2. one page per saved song;
3. a page for writing a song;
4. Learned shapes;
5. Keep a copy.

**Nothing the old scenes did is lost:**

| Before | In the songbook |
| --- | --- |
| Library path plate | a song page: constellation, chord tablets with real shapes, tempo, date, Play / Stop / Pause / Resume, inline Rename and Delete ("Tear out…?"), Play from shapes with names hidden |
| "Open in phrase" | "Edit this page": loads the song into the writing page, asking before it replaces unkept chords |
| "Open in Explore" | dropped: Explore is no longer routed (ADR 0017) |
| Phrase orrery and editor | the writing page: tablets with beat lights, select to move earlier or later, change beats, hear or remove a chord, Add the chord Lumen stands on, New song (asks first), Keep (inline name form), tempo |
| Phrase play-along | a path of stepping stones on every song page and on the writing page. A heard match hops Lumen on. Close or not-yet counts a retry. Uncertain tilts Lumen's head ("strum again"). There is a summary at the end and a manual "Next" button, so it works without a microphone |
| Record by playing | on the writing page, unchanged |
| Learned shapes | three separate sections: your own reports (Comfortable, Tried; `data-evidence="self-report"`), "Heard by listening" (`data-evidence="detected"`), and notes heard by the microphone (detected) |
| Export / import | Keep a copy, with the same size limit and parse error messages |

A song page also gets a tempo control. A song plays from the draft, so changing a song's tempo loads the song there,
asking first if that would replace unkept chords. "Keep N BPM" then writes the new tempo into the saved song. No new
app action was needed.

**Guitar-only inside the book.** While the book is open it always sets a listen focus: the current play-along chord,
the record anchor, or the chords of the page. While a focus is set, `src/app/listening.ts` does not route heard events
to the world. A gesture detector (`src/game/gestures.ts`) turns double plucks of open strings into book actions:

- A: previous page;
- D: next page;
- G: start or stop play-along;
- B: close the book;
- low E: hear this song (never replacing unkept chords without asking);
- high E: Lumen helps.

The controls carry the same letters as carved glyphs (`data-sign`), and every gesture is announced in a polite status
line. The keyboard turns pages with ←/→ and Page Up/Page Down. Arrow keys inside the chord list move between chords
instead of turning pages.

When songs are added or removed, the page that holds focus stays in view. For example, keeping a song adds a page
before the writing page, and a spread turns with it. A torn-out page leaves the book open on the page before it.

**Routes.** `Route` keeps `'library'` and `'phrase'`. The routing, scene and legacy discovery code and tests use them,
and every app action is unchanged. Neither is a destination any more: the map no longer lists them, and the pause
menu's "Songbook" tile (wired in GameWorld) opens the book. If legacy code still navigates to one of them, App renders
the world and opens the book over it ('phrase' opens it at the writing page). Closing the book calls `navigateBack`.
The R3 Library and phrase scene code (`src/ui/world/library`, `src/ui/world/phrase`) has been removed. The shared
helpers moved into the songbook:

- `ChordGlyph.tsx`, which the Dock also uses;
- `playAlong.ts`;
- the library model.

## Consequences

- The e2e helpers keep their names for continuity. `openPhrase` now opens the book at the writing page, and
  `goTo('Library')` opens it at the frontispiece. New helpers: `songbook`, `openSongbook`, `closeSongbook`,
  `turnToPage`, `songPage`.
- A song that is still playing when the book closes keeps playing. The world controller's Stop ends it. Before, leaving
  the phrase route stopped it.
- `scripts/art/library-art.mjs` and `phrase-art.mjs`, and the `public/art/library-*` and `phrase-*` assets, are now
  unused. They are left in place for a later clean-up.
