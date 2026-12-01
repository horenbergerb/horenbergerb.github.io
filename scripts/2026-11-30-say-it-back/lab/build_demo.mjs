// Prebuild the demo song so the page can be played without downloading the speech model.
// usage: node build_demo.mjs [voice] [speed] [bpm]
import fs from "fs";
import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine, encodeWav } from "../game/engine.js";
const voice = process.argv[2] || "af_heart", speed = +(process.argv[3] || 0.85), bpm = +(process.argv[4] || 88);
const TEXT = ["Mic check, one two, here we go", "Type a line and watch it flow", "Chop it up and say it back", "Every syllable on the track", "Keep it steady, nice and slow", "Now you know the way to go"];
await init();
const synth = makeSynth(voice, speed);
fs.mkdirSync("../game/demo", { recursive: true });
const lines = [];
for (let i = 0; i < TEXT.length; i++) {
  const b = await buildLine(TEXT[i], { phonemize, synth, bpm });
  fs.writeFileSync(`../game/demo/${i}.wav`, Buffer.from(encodeWav(b.wave, b.sr)));
  const { wave, sr, ...rest } = b;
  rest.pieces.forEach((p) => { for (const k of ["t0", "tv", "t1"]) p[k] = +p[k].toFixed(4); });
  lines.push({ ...rest, wav: `${i}.wav` });
  console.log(b.text, "|", b.pieces.map((p) => `${p.label}:${"EAO"[p.lane]}${p.step}`).join(" "));
}
fs.writeFileSync("../game/demo/song.json", JSON.stringify({ bpm, voice, speed, sr: 24000, lines }));
process.exit(0);
