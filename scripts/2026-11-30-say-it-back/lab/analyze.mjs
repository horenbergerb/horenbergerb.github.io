// Numbers for the report, from the files measure.mjs wrote. usage: node analyze.mjs
import fs from "fs";
import { makeChart, REDUCED, ALIGN_LEAD, laneOfVowel } from "../game/engine.js";
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const pct = (x) => (100 * x).toFixed(0) + "%";
const ms = (x) => (1000 * x).toFixed(0);
const summary = {};
for (const f of fs.readdirSync("data").filter((f) => f.startsWith("corpus_")).sort()) {
  const D = JSON.parse(fs.readFileSync("data/" + f));
  const L = D.lines;
  // Files written before the engine learned to shift carry the model's own timing; bring every file to the shifted timing.
  const want = -ALIGN_LEAD / D.speed;
  for (const l of L) { const d = want - (l.shift || 0); l.pieces.forEach((p, k) => { p.t0 += d; p.tv += d; p.tvc += d; if (k + 1 < l.pieces.length) p.t1 += d; p.laneByVowel = laneOfVowel(p.vowel); }); l.pieces.forEach((p, k) => { p.lane = k && REDUCED.has(p.vowel) ? l.pieces[k - 1].lane : p.laneByVowel; }); }
  const P = L.flatMap((l) => l.pieces);
  const key = `${D.voice}@${D.speed}`; const S = (summary[key] = {});
  console.log(`\n=== ${key}: ${L.length} lines, ${P.length} syllables, ${D.audioS.toFixed(0)} s of audio in ${(D.synthMs / 1000).toFixed(0)} s (${(D.synthMs / 1000 / D.audioS).toFixed(2)} x real time, 6 cores)`);
  const ioi = L.flatMap((l) => l.pieces.slice(1).map((p, k) => p.tv - l.pieces[k].tv));
  const rate = P.length / L.reduce((a, l) => a + (l.pieces.at(-1).t1 - l.pieces[0].t0), 0);
  console.log(`syllables per second ${rate.toFixed(2)}; gap between vowel onsets: median ${ms(q(ioi, 0.5))} ms, 10% ${ms(q(ioi, 0.1))}, 90% ${ms(q(ioi, 0.9))}`);
  const lead = P.map((p) => p.tv - p.t0), leadc = P.map((p) => p.tvc - p.t0);
  console.log(`consonant lead-in (piece start to vowel): median ${ms(q(lead, 0.5))}, 75% ${ms(q(lead, 0.75))}, 90% ${ms(q(lead, 0.9))}, max ${ms(Math.max(...lead))}; over 50 ms ${pct(lead.filter((x) => x > 0.0501).length / P.length)}, over 100 ms ${pct(lead.filter((x) => x > 0.1001).length / P.length)}, zero ${pct(lead.filter((x) => x < 0.001).length / P.length)}`);
  const len = P.map((p) => p.t1 - p.t0);
  console.log(`piece length: median ${ms(q(len, 0.5))}, 10% ${ms(q(len, 0.1))}, 90% ${ms(q(len, 0.9))}`);
  const HOP = 0.005;
  if (L[0].env) for (const l of L) { const e = l.env; l.pieces.forEach((p, k) => { if (!k) return; let s = 0, c = 0; for (let j = Math.round(l.pieces[k - 1].t0 / HOP); j < Math.round(p.t1 / HOP); j++) { s += e[j] || 0; c++; } p.cutLevel = (e[Math.round(p.t0 / HOP)] || 0) / (s / c); }); }
  const cut = P.filter((p) => p.cutLevel != null).map((p) => p.cutLevel);
  console.log(`loudness at a cut / mean loudness of the two pieces it separates: median ${q(cut, 0.5).toFixed(2)}, below 0.5 in ${pct(cut.filter((x) => x < 0.5).length / cut.length)}, above 1 in ${pct(cut.filter((x) => x > 1).length / cut.length)}`);
  // cutting by ear alone
  const ok = L.filter((l) => l.blind.found === l.pieces.length && l.pieces.length > 1);
  const err = ok.flatMap((l) => l.blind.cuts.map((c, k) => c - l.pieces[k + 1].t0));
  const errN = ok.flatMap((l) => l.blind.cuts.map((c, k) => Math.min(Math.abs(c - l.pieces[k + 1].t0), Math.abs(c - l.pieces[k + 1].tv))));
  const abs = err.map(Math.abs);
  const allgood = ok.filter((l) => l.blind.cuts.every((c, k) => Math.abs(c - l.pieces[k + 1].t0) <= 0.06)).length;
  console.log(`blind cutting: right number of humps found in ${ok.length}/${L.length} lines; in those, ${err.length} cuts, median |error| ${ms(q(abs, 0.5))} ms, within 30 ms ${pct(abs.filter((x) => x <= 0.03).length / abs.length)}, 60 ms ${pct(abs.filter((x) => x <= 0.06).length / abs.length)}, 120 ms ${pct(abs.filter((x) => x <= 0.12).length / abs.length)}; every cut within 60 ms in ${allgood}/${L.length} lines`);
  // buttons
  const count = (get) => { const c = [0, 0, 0]; P.forEach((p) => c[get(p)]++); return c.map((x) => pct(x / P.length)).join(" / "); };
  const change = (get) => { let c = 0, n = 0; L.forEach((l) => l.pieces.slice(1).forEach((p, k) => { n++; if (get(p) !== get(l.pieces[k])) c++; })); return pct(c / n); };
  console.log(`buttons EE/AH/OO by vowel alone ${count((p) => p.laneByVowel)} (button changes on ${change((p) => p.laneByVowel)} of steps); with reduced vowels riding ${count((p) => p.lane)} (changes ${change((p) => p.lane)}); reduced vowels are ${pct(P.filter((p) => REDUCED.has(p.vowel)).length / P.length)} of syllables; stress 2/1/0: ${[2, 1, 0].map((s) => pct(P.filter((p) => p.stress === s).length / P.length)).join(" / ")}`);
  S.rate = rate; S.lead = lead; S.len = len; S.rtf = D.synthMs / 1000 / D.audioS;
  // charts
  for (const bpm of [76, 88, 100, 112]) {
    const step = 60 / bpm / 4;
    let pos = { beat: 0, eighth: 0, off: 0 }, n2 = 0, fill = [], cutShort = 0, n = 0, bars2 = 0, stretch = [], pos0 = { beat: 0, eighth: 0, off: 0 }, n0 = 0;
    for (const l of L) {
      const c = makeChart(l.pieces.map((p) => p.tv), l.pieces.map((p) => p.stress), bpm);
      if (c.bars === 2) bars2++; stretch.push(c.stretch);
      l.pieces.forEach((p, k) => {
        const s = c.steps[k], where = s % 4 === 0 ? "beat" : s % 2 === 0 ? "eighth" : "off";
        if (p.stress === 2) { pos[where]++; n2++; } else if (p.stress === 0) { pos0[where]++; n0++; }
        if (k + 1 < l.pieces.length) { const slot = (c.steps[k + 1] - s) * step, sound = p.t1 - Math.max(p.t0, p.tv - 0.05); fill.push(sound / slot); if (sound > slot + 0.01) cutShort++; n++; }
      });
    }
    console.log(`  ${bpm} BPM (16th = ${ms(step)} ms): two-bar lines ${bars2}/${L.length}; stretch median ${q(stretch, 0.5).toFixed(2)}; main stresses on beat ${pct(pos.beat / n2)}, off-beat 8th ${pct(pos.eighth / n2)}, odd 16th ${pct(pos.off / n2)}; unstressed on beat ${pct(pos0.beat / n0)}, 8th ${pct(pos0.eighth / n0)}, odd ${pct(pos0.off / n0)}; sound/slot median ${q(fill, 0.5).toFixed(2)}, pieces cut short by the next ${pct(cutShort / n)}`);
    S["fill" + bpm] = q(fill, 0.5); S["cut" + bpm] = cutShort / n;
  }
}
fs.writeFileSync("data/summary.json", JSON.stringify(summary));
