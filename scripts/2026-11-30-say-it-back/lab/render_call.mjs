// Render what the teacher voice does to a line, as a sound file: the line as the model spoke it, a short gap,
// then its syllables re-timed onto the grid over a plain kick, snare and hat. Same placement rule as the page.
// usage: node render_call.mjs "<text>" <out.wav> [bpm] [speed] [voice]
import fs from "fs";
import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine, encodeWav } from "../game/engine.js";
const [text, outFile, bpmArg, speedArg, voice] = process.argv.slice(2);
const bpm = +(bpmArg || 88), speed = +(speedArg || 0.85), sr = 24000;
await init();
const b = await buildLine(text, { phonemize, synth: makeSynth(voice || "af_heart", speed), bpm });
const step = 60 / bpm / 4, bar = 16 * step;
const natural = b.wave.length / sr + 0.5;
const out = new Float32Array(Math.ceil((natural + bar * (b.bars + 0.25) + 0.5) * sr));
out.set(b.wave, 0);
const start = natural;
const add = (when, f, dur) => { const a = Math.round(when * sr); for (let i = 0; i < dur * sr && a + i < out.length; i++) out[a + i] += f(i / sr); };
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
for (let br = 0; br < b.bars; br++) for (let s = 0; s < 16; s++) {
  const t = start + br * bar + s * step;
  if (s === 0 || s === 8 || s === 7) add(t, (x) => 0.5 * Math.sin(2 * Math.PI * (45 * x + (105 / 30) * (1 - Math.exp(-30 * x)))) * Math.exp(-x * 14), 0.25);
  if (s === 4 || s === 12) add(t, (x) => 0.22 * rnd() * Math.exp(-x * 30), 0.15);
  if (s % 2 === 0) add(t, (x) => 0.05 * rnd() * Math.exp(-x * 90), 0.04);
}
const P = b.pieces, want = P.map((p) => start + p.step * step - (p.tv - p.t0)), at = [];
P.forEach((p, k) => at.push(k ? Math.max(want[k], at[k - 1] + 0.03) : want[k]));
P.forEach((p, k) => {
  const off = p.t0 + (at[k] - want[k]); let dur = p.t1 - off; if (k + 1 < P.length) dur = Math.min(dur, at[k + 1] - at[k] + 0.012);
  const a = Math.round(at[k] * sr), o = Math.round(off * sr), n = Math.round(dur * sr);
  for (let i = 0; i < n; i++) { const g = Math.min(1, i / (0.004 * sr), (n - i) / (0.012 * sr)); out[a + i] += b.wave[o + i] * g; }
});
fs.writeFileSync(outFile, Buffer.from(encodeWav(out, sr)));
console.log(b.text, "| bars", b.bars, "|", P.map((p) => `${p.label}@${p.step}`).join(" "));
process.exit(0);
