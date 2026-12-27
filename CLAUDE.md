# WarmingUp

Hebrew (RTL) vocal warm-up app. All of the app is in `index.html`; no framework. `lib/` holds local copies of Tone.js, pitchy and Tailwind; `sw.js` is the offline cache.

## Rules
- Do not merge to `main` until Dean writes "תמזג".
- Bug fixes only change the bug: no new features or design changes unless asked. Reproduce first, then fix, then add a test.
- Every release: version +1 (for every version sent to Dean), in `VERSION` (index.html), `sw.js` (twice), `README.md`, a new entry at the top of `שינויים.md`, then `node build.cjs` and delete the previous `warmingup-v*.html`. `index.html` keeps its name (fixed link).
- Never edit `warmingup-v*.html` by hand; it is built from `index.html`.
- Note names follow the circle of fifths (Gb in Ebm, not F#). In a scale: `midiName`/`keySpell`. The root of another scale: `rootName`. No scale (range, voice limits): `plainName`.
- Scoring: `S.heard` keeps the round's pitch on the score's timeline, `measureDelay` finds the singer + device delay, `scoreNote` scores each note on its own shifted window. After changing it run `node tests/run.cjs timing:`.
- Keep the credit in the settings screen.
- Design: per theme one background, one surface, one accent (green/red only for feedback). No emoji, gradients, glows or borders around buttons; symbols are inline SVG with class `ico`. At most one `.modal.open`. `node tests/run.cjs design:` checks this.

## Tests
- `node tests/run.cjs [filter]` at 390 px, `SIZE=desktop node tests/run.cjs` at 1280 px (one at a time; parallel runs drop frames and fail falsely).
- `node tests/quick-full.cjs`: the whole quick warm-up in real time, about 5 minutes.
- `INDEX=/path/old.html` runs the tests on another version, to show that a new test fails before the fix.
- Fake microphone and piano: see `tests/harness.cjs`. Real microphones and iPhone Safari are not covered.
