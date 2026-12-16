# Implementation roadmap and definition of done
## M0: Foundation
Scaffold app, domain types, catalog validator, unit tests and responsive shell. Acceptance: all starter fixtures classified or explicitly marked ambiguous; invalid fret/finger data rejected; build and tests reproducible.
## M1: Vertical slice
Explore Em and D-family shapes, SVG diagrams, audio audition, manual practice. Acceptance: fresh mobile session can hear Em and compare Dsus2/D/Dsus4; diagram matches pitches; mute/stop work; no permission prompt on startup; keyboard and screen reader usable.
## M2: Neighborhood and composition
Full starter catalog, ranked reachable neighbors, sequence editor, tempo and playback. Acceptance: same inputs yield same ranking; no barre in default filter; save/reload preserves voicing order; playback stops promptly; user can build a four-chord phrase.
## M3: Journey and persistence
Implement seven discoveries, local progress, library, offline cache, accessibility and error states. Acceptance: completion idempotent; storage migration tested; no network needed after cache; manual path complete; mobile portrait/landscape verified.
## M4: Optional microphone
Single-note tuning and note practice only. Acceptance: permission denial fallback; no recording uploads; tracks released on exit; publish measured accuracy/latency across real devices and noisy rooms before enabling by default.
## QA matrix
Unit: pitch, chord ambiguity, transitions, catalog schema, progression state, migrations. Integration: audio scheduling with fake clock, practice state, permission errors. Browser: mobile Safari and Chromium, desktop keyboard, reduced motion, offline reload, storage failure. Manual: actual acoustic guitar, finger comfort, volume and interruption. Test with at least five beginners before calling learning flow validated.
## Release gates
No critical musical correctness or accessibility bugs; no unexpected network or mic access; first-use task achievable without instructions; documented known limitations. No polyphonic recognition claims until independently validated.
## Open decisions
Native vs web long-term, visual brand, left-handed diagram behavior, exact audio timbre, scoring thresholds and eventual business model. Default to web, neutral styling, mirrored diagrams with explicit labels, synthesized audio, manual evidence, no monetization.
