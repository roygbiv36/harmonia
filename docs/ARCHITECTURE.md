# Architecture
## Proposed stack
TypeScript, React, Vite, responsive PWA, Web Audio API, IndexedDB with versioned migrations. Static hosting; no backend or account in MVP. Use SVG for diagrams and semantic HTML for controls. Stack is provisional; justify changes in ADR.
## Modules
Domain: tuning, pitch, chord templates, voicing validation, fingering and transition ranking. Pure deterministic functions with no UI/audio dependencies.
Catalog: versioned curated voicings and lessons, schema validation at build time.
Audio: playback scheduler, synthesis, optional microphone adapter. Expose start/stop and status; never couple audio clock to render cycle.
Practice: explicit state machine, evidence and completion events.
Persistence: repositories for settings, sequences and progress; transaction and migration handling.
UI: diagram, neighbor tile, progression strip, mode navigation, lesson player. Application layer orchestrates domain and audio.
## Data contracts
Voicing: id, tuningId, six frets (null muted), six finger assignments (null for open/muted), rootPc, quality, displayName, difficulty, tags, optional barre metadata. Validate finger/fret consistency; allow same finger on multiple strings only with explicit barre. 
Sequence: id, name, ordered entries (voicingId, beats), tempo, createdAt, updatedAt, catalogVersion. Settings: volume, tempo, handedness, labels, reducedMotion override. Progress: exerciseId/version, attempts, completion timestamp, evidence type. Store catalog version and schema version separately.
## Privacy and reliability
No telemetry by default, no microphone data persistence, no network required for practice after initial cache. Export/import user sequences as validated JSON later; handle corrupt records without deleting unrelated data. PWA cache update must not interrupt playing. No secrets in client. Pin dependencies, document licenses, test offline.
