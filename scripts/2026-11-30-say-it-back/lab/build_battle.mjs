// Prebuild every MC's phrases in their own voice, so a battle can be played without downloading the speech model.
// usage: node build_battle.mjs [speed] [bpm]      -> ../game/battle/phrases/<id>.json and <id>-<n>.wav
import fs from "fs";
import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine, encodeWav } from "../game/engine.js";
import { CHARS } from "../game/battle/chars.js";
const speed = +(process.argv[2] || 0.85), bpm = +(process.argv[3] || 88);
await init();
const dir = "../game/battle/phrases";
fs.mkdirSync(dir, { recursive: true });
for (const c of CHARS) {
  const synth = makeSynth(c.voice, speed), lines = [];
  for (let i = 0; i < c.phrases.length; i++) {
    const b = await buildLine(c.phrases[i], { phonemize, synth, bpm });
    fs.writeFileSync(`${dir}/${c.id}-${i}.wav`, Buffer.from(encodeWav(b.wave, b.sr)));
    const { wave, sr, ...rest } = b;
    rest.pieces.forEach((p) => { for (const k of ["t0", "tv", "t1"]) p[k] = +p[k].toFixed(4); });
    lines.push({ ...rest, wav: `${c.id}-${i}.wav` });
    console.log(`${c.id} | ${b.text} | ${b.pieces.length} syllables, ${b.bars} bar${b.bars > 1 ? "s" : ""}${b.fallback ? ", FALLBACK" : ""} | ${b.pieces.map((p) => `${p.label}:${"EAO"[p.lane]}${p.step}`).join(" ")}`);
  }
  fs.writeFileSync(`${dir}/${c.id}.json`, JSON.stringify({ voice: c.voice, speed, bpm, sr: 24000, lines }));
}
process.exit(0);
