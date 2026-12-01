// How long before the reported start of its first phoneme does a line's sound begin? usage: node first_sound.mjs
import fs from "fs";
import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine } from "../game/engine.js";
const lines = fs.readFileSync(new URL("./corpus.txt", import.meta.url), "utf8").trim().split("\n").slice(0, 30);
await init();
const out = {};
for (const speed of [1, 0.85, 0.7]) {
  const d = [];
  for (const l of lines) { const b = await buildLine(l, { phonemize, synth: makeSynth("af_heart", speed), bpm: 88 }); d.push((b.onset - b.nominalStart) * 1000); }
  d.sort((a, b) => a - b);
  out[speed] = { median: d[15], q1: d[7], q3: d[22] };
  console.log(`speed ${speed}: sound starts ${(-d[15]).toFixed(0)} ms before the reported start (median of ${d.length} lines; quartiles ${(-d[22]).toFixed(0)} to ${(-d[7]).toFixed(0)})`);
}
fs.writeFileSync("data/first_sound.json", JSON.stringify(out));
process.exit(0);
