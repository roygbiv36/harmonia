# Visual interaction specification
## Explore screen
Portrait layout: compact header (mode and settings), current chord name with plain-language optional description, large six-string diagram, audition/play controls, 3–5 neighboring chord tiles, horizontal progression strip. Bottom navigation Explore / Journey / Library. Practice is entered from a chord or transition. No modal on startup.
Fretboard shows low E through high E left to right, nut at top, first four frets, open circles and muted crosses above nut, numbered finger dots. Include string labels and optional pitch names. On landscape use horizontal fretboard with low E at bottom and nut at left; never silently change string order. Highlight changed fingers on transition; retain common fingers visually. Show both previous and next diagrams if movement is ambiguous.
## Neighbor tiles
Each tile shows chord symbol, tiny shape, movement count and optional descriptive phrase (e.g. brighter, suspended). Descriptors are suggestions, not universal emotional facts. Tap selects and auditions if audio is enabled; explicit play control replays. Long press is optional shortcut, never required. Selected tile becomes current only after selection; adding to sequence is a separate action. Back restores previous selection.
## Progression strip
Tap a chord to inspect, play all at adjustable tempo, remove via accessible menu, reorder via drag or buttons. Preserve voicing identity, not just chord symbol. Default playback 80 BPM, four beats per chord; stop always visible while playing.
## Feedback
Manual practice buttons: Got it / Try again / Easier shape. Microphone feedback, when available, distinguishes listening, uncertain, matched and retry; no red failure for ambiguous input. Offer mute and reduced motion. Avoid auto-playing on navigation.
## Design system
Warm neutral background, restrained accent for current selection, separate color for changed notes, high contrast text. Use shape and text in addition to color. Minimum 44 CSS px touch targets; WCAG AA contrast; screen reader labels describe string, fret, finger, pitch. Respect reduced motion and safe areas. No decorative animation during playing.
## Empty/error states
No saved sequences: invite saving current progression. No microphone: continue manually. Audio blocked: show Enable sound. Storage unavailable: session-only warning. No reachable neighbor: offer easier shape or broaden filters.
