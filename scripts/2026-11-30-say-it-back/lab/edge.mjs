import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine, wrapLines } from "../game/engine.js";
await init();
const synth = makeSynth("af_heart", 0.85);
const cases = ["Hi", "42 is the answer!!!", "Supercalifragilisticexpialidocious", "naïve café, déjà vu", "I", "Mr. Smith's dog can't swim.", "shh", "A B C D E F G", "well... okay then", "rock 'n' roll"];
for (const raw of cases) {
  try {
    const lines = await wrapLines(raw, phonemize);
    for (const l of lines) { const b = await buildLine(l, { phonemize, synth, bpm: 88 }); console.log(`${JSON.stringify(l)} -> ${b.phon} | ${b.pieces.map((p) => `${p.label}:${"EAO"[p.lane]}${p.step}`).join(" ")}${b.fallback ? " FALLBACK" : ""}`); }
    if (!lines.length) console.log(JSON.stringify(raw), "-> no lines");
  } catch (e) { console.log(JSON.stringify(raw), "-> ERROR", e.message); }
}
process.exit(0);
