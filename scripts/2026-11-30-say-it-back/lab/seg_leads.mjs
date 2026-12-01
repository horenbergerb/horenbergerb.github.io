// How long from the start of a piece to its vowel, as spoken and as played, and which onsets stay long?
import fs from "fs";
for (const dir of process.argv.slice(2)) {
  const M = JSON.parse(fs.readFileSync(`${dir}/render.json`)), rows = M.lines.flatMap((l) => l.syl.map((s) => ({ on: s.phon.replace(/[ˈˌː]/g, "").replace(/[aeiouɑɐɒæɔəɚɛɜɪʊʌᵻ].*$/, ""), nat: (s.now.tv - s.now.t0) * 1000, lead: s.now.lead * 1000, label: s.label, cuts: s.now.keep.length - 1 })));
  const q = (v, p) => v.slice().sort((a, b) => a - b)[Math.floor(p * (v.length - 1))].toFixed(0), L = rows.map((r) => r.lead), N = rows.map((r) => r.nat);
  console.log(`${M.voice} ${M.speed}: as spoken median ${q(N, 0.5)} / 90% ${q(N, 0.9)} / max ${q(N, 1)} | as played median ${q(L, 0.5)} / 90% ${q(L, 0.9)} / max ${q(L, 1)} | over 100 ms: ${N.filter((x) => x > 100).length} -> ${L.filter((x) => x > 100).length}, over 130: ${N.filter((x) => x > 130).length} -> ${L.filter((x) => x > 130).length} of ${rows.length}; pieces with a splice: ${rows.filter((r) => r.cuts > 0).length}`);
  const by = {}; rows.filter((r) => r.lead > 100).forEach((r) => { (by[r.on || "(none)"] ||= []).push(Math.round(r.lead)); });
  console.log("   still over 100 ms, by onset:", Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, 14).map(([k, v]) => `${k}×${v.length}(${Math.max(...v)})`).join(" "));
}
