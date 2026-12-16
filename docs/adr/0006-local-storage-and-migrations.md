# ADR 0006: Local storage and migrations

Status: Accepted (provisional)

## Context
docs/ARCHITECTURE.md asks for IndexedDB with versioned migrations, repositories for settings, sequences and
progress, catalog and schema versions stored separately, and corrupt records handled "without deleting
unrelated data". docs/CURRICULUM.md says completion is idempotent and exercise revisions "must preserve old
progress or migrate explicitly". docs/AUDIO.md separates self-reported from detected evidence. docs/UX.md asks for
a "session-only warning" when storage is unavailable. The spec leaves the store layout, the corrupt-record policy,
version-bump behaviour and the fallback trigger open. The `Repositories` contract is in
`src/persistence/types.ts`.

## Decision
**Layout (schema v1, database `harmonia`).** There is one object store per aggregate:
- `settings`: one record under the out-of-line key `'app'`.
- `sequences`: keyPath `id`, with an `updatedAt` index.
- `exerciseProgress`: keyPath `exerciseId`.
- `shapeProgress`: keyPath `voicingId`.
- `noteProgress`: keyPath `midi`.
- `markers`: keyPath `id`.
- `meta`: key-value, holding `schemaVersion` and `catalogVersionSeen`.

Every repository call is its own short transaction. Read-modify-write operations (completion, attempts, shape
outcomes, note matches, markers) read and write inside one `readwrite` transaction, and the write is issued in the
`get` success callback. Concurrent calls are therefore serialised and do not lose updates.
`sequences.list()` sorts in code (newest `updatedAt` first, then `id`) and does not use the index. Records with a
broken `updatedAt` would be missing from the index, and they must still be seen and reported.

**Schema and catalog versioning are separate.** The IndexedDB version (`DB_SCHEMA_VERSION`) changes only when the
store or record layout changes. The catalog version travels on each `Sequence.catalogVersion` and in
`meta.catalogVersionSeen` (`readCatalogVersionSeen` / `writeCatalogVersionSeen`). Catalog revisions never trigger a
schema migration.

**Migration registry.** `MIGRATIONS` is an append-only list of `{ version, description, upgrade(db, tx,
oldVersion) }`. Its versions must be contiguous starting at 1, and this is validated. `runMigrations` applies the
pending steps in ascending order inside the single `versionchange` transaction, then writes
`meta.schemaVersion`. A future step can transform records in place with `tx.objectStore(...).openCursor()` /
`cursor.update()`. If a step throws, the upgrade aborts and the database stays at the old version with its data
intact (this is tested). A test-only v2 migration checks that existing data survives and records are transformed.

**Corrupt-record policy.** All stored data is untrusted. Structural validators (`records.ts`) run on every read.
A record that fails is skipped by `get`/`list`, reported once per store and key through `console.warn`, and
**never deleted**. Other records keep loading. Three exceptions are deliberate:
- When a write targets the key of a corrupt *progress* record, the record is repaired by keeping every field that
  is still valid (salvage helpers). A valid first `completedAt` therefore survives a corrupted `attempts`.
- A corrupt *marker* record still counts as "already awarded" and is left untouched.
- Settings are never treated as corrupt. `get()` returns `sanitizeSettings(raw)`, which merges onto the defaults,
  clamps ranges and drops fields of the wrong type. `update()` writes the sanitised values and keeps any unknown
  keys that newer builds wrote.

Invalid input passed to write methods (an invalid sequence, a non-ISO timestamp, an unknown marker id, a
non-integer MIDI number) makes the method reject with a `TypeError`. Nothing is written, so the app cannot create
corrupt records itself. Reads (`get`, `remove`, `getExercise`, `getShape`) also reject a non-string or empty id
with a `TypeError`, so both implementations behave the same (IndexedDB would otherwise throw a `DataError` while
the memory store returned null).

Timestamps must be ISO 8601 date-times with an explicit offset *and* a real calendar date: `Date.parse` silently
rolls `2026-02-31` over to March, so the validator checks month length, leap years and time ranges itself.

Saving or importing a sequence additionally rejects duplicate entry keys, because the progression strip relies on
unique keys to reorder and remove duplicated voicings unambiguously. Stored records are read with the looser
structural check, so an older record with duplicate keys is still shown rather than hidden.

**Idempotent completion and evidence.** `completeExercise` keeps the first `completedAt` and also sets `seenAt`
if it was missing. Evidence only moves up the ranking self-report < detected. `exerciseVersion` is the maximum
version ever recorded: a version bump keeps the earlier completion and records the new version, and a stale lower
version never lowers it. Completing does not count as an attempt; attempts are counted only by
`incrementExerciseAttempt`. `recordExerciseSeen` keeps the first `seenAt`.

**Shape outcomes.** Every outcome increments `attempts`. `got-it` sets `comfortable = true` and lowers
`recentStruggles` by one (minimum 0). `try-again` and `easier-shape` raise it by one (maximum 5). A later struggle
does not clear `comfortable`.

**Session fallback.** `createRepositories()` falls back to in-memory repositories (`mode: 'session'`) when any of
these happens:
- IndexedDB is missing or `null`.
- `open` throws, for example a SecurityError in Safari private mode or sandboxed iframes.
- The open request errors.
- Reading `globalThis.indexedDB` itself throws (some sandboxed or third-party contexts).
- The open does not finish within 3 s. This covers both hung opens and a long `blocked` state.
- The database opens but a probe write fails. The probe re-writes `meta.schemaVersion` (the value the migration
  already stored), catching engines that open in private mode but refuse writes. The connection is then closed.

A connection that opens after the timeout is closed straight away. `createRepositories()` never rejects, even
if the `onFallback` listener throws. The
IndexedDB and memory implementations share one core (`repositoryCore.ts`) on top of a small key-value backend, so
their semantics match. One behavioural suite runs against both.

**Multiple tabs.** Each connection closes itself on `versionchange` so that a newer tab can upgrade, and then calls
`onVersionChange`. The app should ask the user to reload, because repository calls on the closed connection fail.

**Export/import.** The export file is an envelope `{ format: 'harmonia-sequences', version: 1, catalogVersion,
sequences }`. The parser never throws. A file that cannot be read gives a single error. A bad or duplicate
sequence (or one with duplicate entry keys) is skipped with a message. Accepted sequences are returned as fresh
copies holding only the known `Sequence` fields, so unknown properties in a file are never persisted. Voicing ids
and the 40–160 BPM tempo range are checked only for shape here (`domain/sequence.ts validateSequence` does the
catalog-aware check); the app layer must check them
against the catalog before saving.

## Consequences
- Users never lose data silently, but corrupt records stay in storage indefinitely. There is not yet any UI to
  inspect or remove them.
- In session mode all data is lost on reload. The UI must show the session-only warning whenever
  `repos.mode === 'session'`.
- Adding a store or transforming records means appending a migration and raising `DB_SCHEMA_VERSION`. Catalog
  changes do not need one.
- The 3 s timeout can turn a slow but working device into session mode for that page load.

## Open questions
- Should the app call `navigator.storage.persist()` to lower the risk of eviction, and should it tell users that
  browsers may clear site data?
- Is 3 s the right open timeout? Should a session fallback retry IndexedDB later in the session and offer to copy
  session data across?
- Should corrupt records be quarantined (for example in a `quarantine` store added in v2) and shown in a "repair
  data" screen?
- When a catalog revision removes or renames a voicing id that saved sequences use, should a catalog-level
  mapping (catalog vs `catalogVersionSeen`) rewrite the sequences, or should the UI flag them?
- Should `recentStruggles` decay over time, and not only on "Got it"? The spec says "recent difficulty"; for now
  it is a count capped at 5.
