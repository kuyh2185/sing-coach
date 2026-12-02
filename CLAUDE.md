# sing-coach (노래 코치)

Singing practice site: listens to the user sing, scores pitch / rhythm / stability and estimates chest vs falsetto, then gives rule-based Korean coaching. Static site, no build step, no server, no external AI call. Deployed by pushing `main` → https://kuyh2185.github.io/sing-coach/

## Rules
- UI text is Korean (해요체), plain words. Recordings never leave the device — do not add uploads or API calls without asking.
- Repo must stay public and AGPL-3.0 (vendor/essentia is AGPL).
- Before pushing: `npm test` and `npm run test:browser` must pass.
- Commit as `git -c user.name=kuyh2185 -c user.email=kuyh2185@users.noreply.github.com`.

## How it works
- Sources: `yt` (YouTube IFrame player inside the page + `getDisplayMedia({preferCurrentTab})` tab-audio capture), `tab` (capture another tab; needed because TJ karaoke videos block embedding, error 101/150), `file` (decodeAudioData), `free` (no reference).
- `js/recorder-worklet.js` records mic (input 0) and song (input 1) on one sample clock. After the take, `js/worker.js` runs `analyzeSession` (`js/analyze.js`): YIN+Viterbi pitch track of the voice, Melodia melody of the song (`voicingTolerance 1.4`, range 100–1200 Hz, hop 10 ms — defaults miss ~40% of notes), lag search, per-note match (octave-folded), onset timing, vibrato/wobble, register from harmonic richness.
- Latency: `measureLatency` plays clicks and finds them in the mic and tab streams. Tab capture itself lags ~110 ms; YouTube-mode correction = mic delay − tab delay (can be negative).
- Ref notes get `target` = ref pitch moved to the octave the user actually sang (Melodia octave errors must never show up as note names), `grade` perfect/great/good/miss, and `inSong` (intros/interludes excluded). Weak notes, bands and song range all use `target`.
- `breathStats` (analyze.js): phrases = voiced runs split by ≥250 ms gaps; weak ends, cut-short long notes, mid-melody breaths, late-phrase pitch drop, loudness wobble. Thresholds tuned on synthetic voices only.
- Coaching findings carry `why/steps/check/listen/drill`; `listen` plays synthetic tones (`js/tone.js`) or a clip of the take; `drill` opens the practice room (`js/practice.js`, live pitch via `io.onLevel`, nothing recorded).
- Live stage (`js/live.js` + `drawStage`): guide notes in song time; each mic chunk is placed at song time = `songAt(chunk ctx time) − latency.mic` (default 150 ms) and judged when the bar ends. File mode extracts the melody on file pick (cached in IndexedDB as `file:name:length`) and passes it as `refF0` to the analysis. YouTube "멜로디 미리 받기" plays the video at 2× (pitch preserved), maps rec time→video time from player samples, and fills 2 video frames per extracted frame; `test/diag-speed.mjs` showed 2× extraction is as accurate as 1× on synthetic songs, and a real karaoke video aligned at 0 ms offset (~72% note agreement with the 1× extraction).
- Extracted melody is stored per video id in IndexedDB (video-time axis) and shown as guide bars from the second take.
- "작은 창으로 띄우기" moves `.stagecard` into a Document Picture-in-Picture window (Chrome/Edge) so the pitch view floats over the karaoke tab in `tab` mode. `$()` also looks in the PiP document; the stage loop must run on the PiP window's requestAnimationFrame (the opener tab's rAF stops while hidden), and `loopGen` drops rAF callbacks queued on the old window so only one loop runs. `test/diag-pip.mjs` (headed) checks this.

## Testing notes
- `--mute-audio` and `--use-fake-device-for-media-stream` both break tab-audio capture in tests (silence / fake beep). `test/e2e-yt.mjs` runs unmuted at 3% player volume; YouTube errors in headless when unmuted, so use `headed`.
- Not yet verified with a real human voice: register estimate accuracy, melody extraction on dense mixes, and breath thresholds. Thresholds live in `chestness()`/`breathStats()` (analyze.js) and `makeMelodyExtractor` (melody.js).
- `test/e2e-file.mjs` also drives the practice room by plugging an oscillator in as the mic (`io.useMicStream`).
