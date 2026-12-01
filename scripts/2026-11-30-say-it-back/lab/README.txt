# Say It Back: a call-and-response rhythm game built from typed lines

Run of 2026-11-30 (third of the day), started with a steer from Beau: design a web game in the call-and-response
rhythm genre that is built around the player's own input. The player types phrases, a speech synthesizer says them,
the speech is cut into pieces, and the player chains the pieces in rhythm.

Question the run answers: can typed text be turned into a playable rhythm chart with no hand authoring, in the
browser, and what has to be measured and corrected for the cut-up speech to land on a beat?

## Layout

- `game/` the game. `index.html`, `game.js` (screen, sound, judging, tap calibration), `engine.js` (text to syllables to times
  to chart, and what to keep of each piece; no browser dependencies), `clips.js` (the sound of each piece), `builder.js` and `worker.js` (speech building off the page thread), `freestyle.js` (the pad board, beat, snapping and
  loop of freestyle mode), `demo/` (six prebuilt lines: `song.json` and one WAV per line).
  `battle/` is the freestyle battle built from those parts (added later the same day, at Beau's request): `index.html`,
  `style.css`, `battle.js` (the verses, the stage, judging), `brain.js` (note hardness, scoring, how a rival raps and
  writes a flip; no browser dependencies), `chars.js` (the four characters: drawings, voices, skill and style settings,
  phrases), `friend.js` (a battle against a friend, carried in a link: what the link holds, and which battles this device is in), `audio.js`, and `phrases/` (five prebuilt phrases per character: `<id>.json` and one WAV each).
- `lab/` measurement code.
  - `kokoro_node.mjs` the speech model in node. `try.mjs "<line>"` prints the pieces of a line.
  - `corpus.txt` 60 test lines. `measure.mjs <voice> <speed>` synthesizes them and writes `data/corpus_<voice>_<speed>.json`
    (pieces, loudness envelope, cuts found from the sound alone).
  - `align.mjs` is the model's timing in step with its audio? `analyze.mjs` every other number in the report.
  - `figs.py` the two figures (system Python, matplotlib).
  - `build_demo.mjs [voice] [speed] [bpm]` rebuilds `game/demo/`.
  - `render_call.mjs "<line>" out.wav [bpm] [speed]` renders a line as spoken and then as placed on the grid.
  - `cdp.mjs` static server + headless Chrome. `smoke.mjs` loads the page; `bot.mjs` plays it with a robot at several
    jitter levels (`data/bot.json`); `browser_build.mjs` builds custom lines inside the browser and times it.
  - `freestyle.mjs [url]` freestyle checks: keys, snapping against the grid, loop recording and playback, phone layouts
    (`data/freestyle.json`). `freestyle_shot.mjs` takes the screenshot used in the report.
  - `freestyle_lag.mjs [url|local] [label]` freestyle with a modelled listener who hears everything late (wireless headphones):
    is each tap written to the loop square it was aimed at, and where is its own sound heard (`data/freestyle_lag_before.json`
    is the first version, `data/freestyle_lag_after.json` the fix).
  - `mobile.mjs [quick] [url]` phone checks with emulated touch: layout at three sizes, a song played by touch events,
    calibration, build timing in the worker and with the CPU slowed 4x (`data/mobile.json`). `progressive.mjs` checks
    that a song can be played while its later lines are still being built. These two load the libraries from the network.

  - Battle: `build_battle.mjs [speed] [bpm]` rebuilds `game/battle/phrases/` from the phrases in `chars.js`.
    `battle_sim.mjs [runs]` scores the computer rivals with no browser (`data/battle_sim.json`). `battle.mjs [quick]`
    plays battles with a robot in headless Chrome: flips written by timed key presses, takes rapped at chosen errors, a
    listener 200 ms behind, button mashing, leaving mid-battle, and layout at five sizes (`data/battle.json`, screenshots
    in `shots/battle/`). `battle_typed.mjs` types a phrase and has it spoken in the browser (`data/battle_typed.json`).
    `battle_friend.mjs` plays a battle between two friends by link on two pretend devices (`data/battle_friend.json`).
    `battle_smoke.mjs` walks the menus for screenshots. Run these from `lab/`. The test browser keeps its saved timing
    offset and typed phrases between runs; `battle.mjs` resets both, the others do not.

  - Cut points (added after Beau reported that word starts sounded cut off). `seg_dump.mjs <voice> [speed] [file] [folder]`
    synthesizes test lines and keeps the model's durations (`data/seg/<voice>_<speed>/`). `seg_align.py` is a second
    opinion on where each sound starts: Charsiu forced alignment (system Python with torch and transformers; the model
    `charsiu/en_w2v2_fc_10ms` comes from the Hugging Face cache). `seg_offsets.py` tabulates how far ahead of the model's
    whole-frame count each kind of boundary is. `seg_rules.py` is the prototype of the rules now in `engine.js`.
    `seg_render.mjs` renders every syllable as the first version played it and as the game plays it now; `seg_final.py`
    scores the engine's cut and vowel times against the aligner; `seg_score.py` lets the aligner's network listen to each
    rendered syllable with no text; `seg_examples.py` prints what it hears in named syllables; `seg_figs.py` draws the
    figures. `seg_look.py`, `seg_analyze.py` and `seg_eval.py` are the first looks that led there. The audio in
    `data/seg/` is not committed (about 600 MB with the renders); the JSON results are.

## Rerun

```
cd lab
npm install --onnxruntime-node-install-cuda=skip      # kokoro-js 1.2.1, phonemizer 1.2.1, transformers.js
for c in "af_heart 1" "af_heart 0.85" "af_heart 0.7" "am_michael 0.85" "bm_george 0.85"; do node measure.mjs $c; done
node align.mjs; node analyze.mjs; python3 figs.py
node build_demo.mjs; node bot.mjs; node browser_build.mjs
node build_battle.mjs; node battle_sim.mjs 4000; node battle.mjs; node battle_typed.mjs
D=""; for v in af_heart am_michael af_bella bm_george; do node seg_dump.mjs $v 0.85; D="$D data/seg/${v}_0.85"; done; node seg_dump.mjs af_heart 1; D="$D data/seg/af_heart_1"
python3 seg_align.py $D; python3 seg_offsets.py $D; node seg_render.mjs $D; python3 seg_final.py $D; python3 seg_score.py $D; python3 seg_figs.py
```

The model (`onnx-community/Kokoro-82M-v1.0-ONNX-timestamped`, 8-bit, 92 MB) downloads into `lab/hf-cache/` on first use.
`node_modules/`, `hf-cache/` and `chrome-profile/` are not committed.

Machine: i5-12400F, node 24.19, Chrome headless (new), no GPU used. No app_manager services were stopped.
