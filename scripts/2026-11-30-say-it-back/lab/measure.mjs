// Synthesize the corpus at one voice and speed, keep the pieces and a few acoustic checks. No audio is kept
// except for the lines named in KEEP.
// usage: node measure.mjs <voice> <speed>
import fs from "fs";
import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine, encodeWav } from "../game/engine.js";
const voice = process.argv[2] || "af_heart", speed = +(process.argv[3] || 1);
const KEEP = new Set([4, 16]);
const lines = fs.readFileSync(new URL("./corpus.txt", import.meta.url), "utf8").trim().split("\n");
await init();
const synth = makeSynth(voice, speed);
const HOP = 0.005;
function envelope(wave, sr) { // RMS, 20 ms window, 5 ms hop
  const hop = Math.round(sr * HOP), win = Math.round(sr * 0.02), n = Math.floor(wave.length / hop), e = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; const a = Math.max(0, i * hop - win / 2), b = Math.min(wave.length, i * hop + win / 2); for (let j = a; j < b; j++) s += wave[j] * wave[j]; e[i] = Math.sqrt(s / (b - a)); }
  return e;
}
const smooth = (e, w) => Float64Array.from(e, (_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(e.length - 1, i + w); j++) { s += e[j]; c++; } return s / c; });
// Cut by ear alone: given only the sound and the number of syllables, find the loudest S humps and cut at the dips between.
function blindCuts(env, S) {
  const e = smooth(env, 5); // about 50 ms
  const peaks = [];
  for (let i = 1; i < e.length - 1; i++) if (e[i] > e[i - 1] && e[i] >= e[i + 1]) peaks.push(i);
  peaks.sort((a, b) => e[b] - e[a]);
  const chosen = [];
  for (const p of peaks) { if (chosen.length >= S) break; if (chosen.every((q) => Math.abs(q - p) >= 16)) chosen.push(p); } // 80 ms apart
  chosen.sort((a, b) => a - b);
  const cuts = [];
  for (let k = 1; k < chosen.length; k++) { let m = chosen[k - 1]; for (let i = chosen[k - 1]; i <= chosen[k]; i++) if (e[i] < e[m]) m = i; cuts.push(m * HOP); }
  return { cuts, found: chosen.length };
}
const out = [];
let synthMs = 0, audioS = 0;
for (let i = 0; i < lines.length; i++) {
  const t = Date.now();
  const b = await buildLine(lines[i], { phonemize, synth, bpm: 88 });
  synthMs += Date.now() - t; audioS += b.wave.length / b.sr;
  const env = envelope(b.wave, b.sr), es = smooth(env, 2);
  const at = (t) => env[Math.max(0, Math.min(env.length - 1, Math.round(t / HOP)))];
  const P = b.pieces;
  P.forEach((p, k) => {
    // loudness at the cut that starts this piece, relative to the mean loudness of the two pieces it separates
    if (k) { let s = 0, c = 0; for (let j = Math.round(P[k - 1].t0 / HOP); j < Math.round(p.t1 / HOP); j++) { s += env[j] || 0; c++; } p.cutLevel = at(p.t0) / (s / c); }
    // where the loudness rises fastest near the start of the piece
    let best = -1, bi = 0; for (let j = Math.round((p.t0 - 0.03) / HOP); j <= Math.round((p.tvc + 0.1) / HOP); j++) { const d = (es[j + 2] ?? 0) - (es[j - 2] ?? 0); if (d > best) { best = d; bi = j; } }
    p.rise = bi * HOP;
  });
  const blind = blindCuts(env, P.length);
  out.push({ i, text: b.text, phon: b.phon, fallback: b.fallback, shift: b.shift, dur: b.wave.length / b.sr, pieces: P, blind, env: Array.from(env, (x) => +x.toFixed(4)) });
  if (KEEP.has(i)) { fs.writeFileSync(`data/keep_${voice}_${speed}_${i}.wav`, Buffer.from(encodeWav(b.wave, b.sr))); fs.writeFileSync(`data/keep_${voice}_${speed}_${i}.env.json`, JSON.stringify(Array.from(env, (x) => +x.toFixed(5)))); }
}
fs.writeFileSync(`data/corpus_${voice}_${speed}.json`, JSON.stringify({ voice, speed, synthMs, audioS, lines: out }));
console.log(voice, speed, "lines", out.length, "pieces", out.reduce((a, l) => a + l.pieces.length, 0), "synth ms", synthMs, "audio s", audioS.toFixed(1), "fallbacks", out.filter((l) => l.fallback).length);
process.exit(0);
