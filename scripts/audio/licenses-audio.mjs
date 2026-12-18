// Adds (or refreshes) the audio-samples section in docs/THIRD_PARTY_LICENSES.md and
// public/third-party-licenses.txt. Run it after tests/e2e/tools/third-party-licenses.mjs, which
// regenerates both files from node_modules and knows nothing about the samples:
//   node tests/e2e/tools/third-party-licenses.mjs . && node scripts/audio/licenses-audio.mjs
// Idempotent: the section sits between BEGIN/END markers. See docs/adr/0018-realistic-guitar-voice.md.
import { readFileSync, writeFileSync } from 'node:fs';

const BEGIN = '<!-- BEGIN audio-samples (scripts/audio/licenses-audio.mjs) -->';
const END = '<!-- END audio-samples -->';
const PLAIN_BEGIN = '=== BEGIN audio samples (scripts/audio/licenses-audio.mjs) ===';
const PLAIN_END = '=== END audio samples ===';
const cc0 = readFileSync('scripts/audio/CC0-1.0.txt', 'utf8').replace(/\r\n/g, '\n').trim();

const OLD_SENTENCE =
  /No audio samples or images from third parties are shipped\. The sound is synthesized \(ADR 0005\); the icon and\nthe illustrated art kit/;
const NEW_SENTENCE =
  'The guitar sound is recorded acoustic steel-string guitar samples released under CC0 1.0 (see "Audio samples"\nbelow and ADR 0018), with the synthesized voice of ADR 0005 as a fallback. No images from third parties are\nshipped: the icon and the illustrated art kit';

const body = `## Audio samples: Martin HD-28 steel-string guitar (CC0-1.0)

Shipped as \`public/audio/guitar/*.m4a\` (13 files, AAC, about 0.9 MB; precached for offline use).

- Instrument: 2017 Martin HD-28 Vintage Series acoustic steel-string guitar, one recorded note every three
  semitones from E2 to F5 (MIDI 40–77).
- Recorded and mapped by Jeff Learman for the Discord SFZ General MIDI Bank, program 026 "Acoustic Guitar
  (steel)": https://github.com/sfzinstruments/Discord-SFZ-GM-Bank/tree/master/Discord%20GM/Melodic
  (files \`026-Acoustic Guitar (steel)/MartinGM2_*.wav\`, taken at commit 2b58d62da87d9cf16dcb6299abd1d298b67bfc4b).
- License, as stated in the instrument's own SFZ files (\`026-Acoustic Guitar (steel).sfz\` and
  \`_MartinGM2-loop-sw.sfz\`): "License: Creative Commons CC0". The bank's README says each instrument is
  licensed by its creator, as given in its .sfz file.
- License text: https://creativecommons.org/publicdomain/zero/1.0/legalcode (copied below).
- Changes made by Harmonia (scripts/audio/build-guitar-samples.ts): only the 13 roots up to F5 are used; each
  note is extended past the end of the recording by repeating the author's loop with the measured natural decay,
  faded out, loudness-normalised and encoded as AAC. Each file's measured tuning is corrected at playback.
  CC0 requires no attribution; we credit the author anyway.

\`\`\`text
${cc0}
\`\`\`
`;

function update(path, plain) {
  let text = readFileSync(path, 'utf8');
  text = text.replace(OLD_SENTENCE, NEW_SENTENCE);
  const [b, e] = plain ? [PLAIN_BEGIN, PLAIN_END] : [BEGIN, END];
  const start = text.indexOf(b);
  if (start >= 0) {
    const stop = text.indexOf(e, start);
    text = text.slice(0, start).trimEnd() + '\n' + text.slice(stop + e.length).replace(/^\n+/, '\n');
  }
  let section = body;
  if (plain) section = body.replace(/```text\n|```\n/g, '').replace(/`/g, '');
  text = `${text.trimEnd()}\n\n${b}\n${section.trimEnd()}\n${e}\n`;
  writeFileSync(path, text);
}

update('docs/THIRD_PARTY_LICENSES.md', false);
update('public/third-party-licenses.txt', true);
console.log('audio-samples license section written');
