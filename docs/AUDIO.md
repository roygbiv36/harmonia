# Audio and practice
## Audition
Use Web Audio after user gesture. Start with synthesized plucked-string approximation; optional licensed samples later. Play actual voicing pitches in low-to-high strum order with 20–35 ms stagger, envelope with fast attack and decay, conservative gain and limiter. Provide individual string audition, volume and stop. Do not play muted strings. Cancel scheduled notes on stop or mode exit. A/B comparison uses equal loudness and duration.
## Rhythm
Schedule against AudioContext clock, not UI timers. Lookahead scheduling; visual beat derived from audio time. Tempo 40–160 BPM. Pause/resume and interruption recovery. No automatic scoring for latency without calibration.
## Microphone phase 2
Explicit permission only when requested. Process locally; no recordings or uploads. Single-note pitch estimation via autocorrelation/YIN-like method, confidence gate and silence detection. Start with isolated open strings; target within ±25 cents for stable 200 ms as provisional threshold. Display uncertainty and retry rather than guessing. Test ambient noise, octave errors, acoustic and electric guitars, mobile browser permissions and audio interruption. Avoid simultaneous reference playback contaminating capture; use headphones or sequential listen/play.
Polyphonic chord recognition is research scope, not MVP. Do not treat pitch-class energy as reliable chord recognition without validation.
## Practice state
Idle → reference → ready → attempt → feedback → repeat/complete. Manual path can skip reference and mark self-reported success. Microphone denied/unavailable returns to manual path. Stop tracks on exit/background. Distinguish self-report from detected evidence.
