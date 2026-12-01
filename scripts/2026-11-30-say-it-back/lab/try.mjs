import { init, makeSynth, phonemize } from "./kokoro_node.mjs";
import { buildLine, wrapLines } from "../game/engine.js";
await init();
const synth = makeSynth();
const lines = process.argv.slice(2).length ? process.argv.slice(2) : ["The quick brown fox jumps over the lazy dog", "Unbelievable rhythm in the kitchen, yeah", "I'm stirring up the soup of the day"];
for (const l of lines) {
  const t = Date.now();
  const b = await buildLine(l, { phonemize, synth, bpm: 92 });
  console.log(`\n${b.text}\n  ${b.phon}   (${Date.now() - t} ms, ${(b.wave.length / b.sr).toFixed(2)} s audio, bars ${b.bars}, stretch ${b.stretch.toFixed(2)}${b.fallback ? ", FALLBACK" : ""})`);
  for (const p of b.pieces) console.log(`  ${String(p.step).padStart(2)} ${"EAO"[p.lane]} s${p.stress} ${p.label.padEnd(10)} ${p.phon.padEnd(10)} t0 ${p.t0.toFixed(3)} tv ${p.tv.toFixed(3)} t1 ${p.t1.toFixed(3)} lead ${((p.tv - p.t0) * 1000).toFixed(0)} len ${((p.t1 - p.t0) * 1000).toFixed(0)}`);
}
console.log(await wrapLines("Peter Piper picked a peck of pickled peppers and then he went to the market to buy some more of them today", phonemize));
process.exit(0);
