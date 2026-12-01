// How do the computer rivals score? No browser: the same brain.js the page uses, run many times.
// For each MC: their own flips (heat, and their best of up to three takes), and one take at two flips a player might
// write (the plain line, and a busy one written in Kilo's style).
// usage: node battle_sim.mjs [runs]
import fs from "fs";
import { CHARS } from "../game/battle/chars.js";
import { rng, notesOf, heat, cpuTake, tally, makeFlip, plainFlip } from "../game/battle/brain.js";
const N = +(process.argv[2] || 2000), r = rng(20261130);
const bank = Object.fromEntries(CHARS.map((c) => [c.id, JSON.parse(fs.readFileSync(`../game/battle/phrases/${c.id}.json`)).lines]));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
const out = {};
for (const c of CHARS) {
  const own = { heat: [], hits: [], first: [], best: [], takes: [] }, plain = [], busy = [];
  for (let i = 0; i < N; i++) {
    const line = bank[c.id][i % bank[c.id].length], notes = notesOf(makeFlip(line, c.style, r), line);
    own.heat.push(heat(notes)); own.hits.push(notes.length);
    let best = 0, t = 0;
    for (t = 1; t <= 3; t++) { const s = tally(cpuTake(notes, c.skill, r)).pct; if (t === 1) own.first.push(s); best = Math.max(best, s); if (best >= c.skill.happy) break; }
    own.best.push(best); own.takes.push(Math.min(t, 3));
    const other = bank.boo[i % 5];
    plain.push(tally(cpuTake(notesOf(plainFlip(other), other), c.skill, r)).pct);
    busy.push(tally(cpuTake(notesOf(makeFlip(other, CHARS[3].style, r), other), c.skill, r)).pct);
  }
  out[c.id] = { hits: +mean(own.hits).toFixed(1), heat: +mean(own.heat).toFixed(2), ownFirst: +mean(own.first).toFixed(1), ownBest: +mean(own.best).toFixed(1), ownBestP10: q(own.best, 0.1), ownBestP90: q(own.best, 0.9), takes: +mean(own.takes).toFixed(2), onPlain: +mean(plain).toFixed(1), onPlainP10: q(plain, 0.1), onPlainP90: q(plain, 0.9), onBusy: +mean(busy).toFixed(1) };
  console.log(c.id.padEnd(7), JSON.stringify(out[c.id]));
}
const pl = bank.boo.map((l) => heat(notesOf(plainFlip(l), l)).toFixed(2));
console.log("heat of the plain flips of Boo's phrases:", pl.join(" "));
fs.writeFileSync("data/battle_sim.json", JSON.stringify({ runs: N, out }, null, 1));
