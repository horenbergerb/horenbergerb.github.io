// Synthesize test lines and keep everything needed to study where the cuts fall: the audio, the phoneme string, the
// model's own start time for every phoneme character (unshifted), and the syllables.
// usage: node seg_dump.mjs <voice> [speed] [file of lines] [output folder]      -> data/seg/<voice>_<speed>/<n>.wav and lines.json
import fs from "fs";
import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { phonemizeLine, syllabify, tokenTimes, encodeWav, splitWord, soundStart, trimEnd } from "../game/engine.js";
const voice = process.argv[2] || "af_heart", speed = +(process.argv[3] || 0.85), file = process.argv[4] || "corpus.txt";
const texts = fs.readFileSync(file, "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
await init();
const synth = makeSynth(voice, speed), dir = process.argv[5] || `data/seg/${voice}_${speed}`;
fs.mkdirSync(dir, { recursive: true });
const lines = [];
for (const [n, text] of texts.entries()) {
  const ph = await phonemizeLine(text, phonemize);
  const { wave, sr, durations } = await synth(ph.phon);
  if (durations.length !== ph.phon.length + 2) { console.log("skip (token mismatch):", text); continue; }
  const tt = tokenTimes(durations, wave.length, sr); // tt[i + 1] is the model's start of character i
  const syl = syllabify(ph.phon);
  const labels = []; ph.words.forEach((w) => labels.push(...(/\p{L}/u.test(w.text) ? splitWord(w.text, w.n) : new Array(w.n).fill(null))));
  fs.writeFileSync(`${dir}/${n}.wav`, Buffer.from(encodeWav(wave, sr)));
  lines.push({ n, text: ph.text, phon: ph.phon, frames: durations, start: Array.from(tt.slice(1, ph.phon.length + 2), (x) => +x.toFixed(5)), seconds: wave.length / sr,
    onset: soundStart(wave, sr), end: trimEnd(wave, sr, tt[syl[syl.length - 1].iv + 1], wave.length / sr),
    syl: syl.map((s, k) => ({ i0: s.i0, ivs: s.ivs, iv: s.iv, i1: s.i1, stress: s.stress, vowel: s.vowel, lane: s.lane, phon: s.phon, label: labels[k] ?? s.phon, word: ph.owner[k] ?? 0 })) });
}
fs.writeFileSync(`${dir}/lines.json`, JSON.stringify({ voice, speed, sr: 24000, lines }));
console.log(voice, speed, lines.length, "lines,", lines.reduce((a, l) => a + l.syl.length, 0), "syllables");
process.exit(0);
