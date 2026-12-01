// Are the model's durations in step with its audio? Slide every cut by the same amount and see where cuts are quietest
// and where vowel times meet the steepest rise in loudness.
import fs from "fs";
const HOP = 0.005;
for (const f of fs.readdirSync("data").filter((f) => f.startsWith("corpus_")).sort()) {
  const D = JSON.parse(fs.readFileSync("data/" + f)); if (!D.lines[0].env) continue;
  for (const l of D.lines) { const d = -(l.shift || 0); l.pieces.forEach((p, k) => { p.t0 += d; p.tv += d; p.tvc += d; if (k + 1 < l.pieces.length) p.t1 += d; }); } // back to the model's own timing
  const rows = [];
  for (let d = -120; d <= 60; d += 5) {
    let cut = 0, nc = 0, start = 0;
    for (const l of D.lines) {
      const e = l.env, mean = e.reduce((a, b) => a + b, 0) / e.length;
      l.pieces.forEach((p, k) => { if (k) { cut += (e[Math.round((p.t0 + d / 1000) / HOP)] ?? 0) / mean; nc++; } });
    }
    rows.push([d, cut / nc]);
  }
  const best = rows.reduce((a, b) => (b[1] < a[1] ? b : a));
  // first sound: when does loudness first pass 10% of the line's peak, against the first piece's nominal start
  const first = D.lines.map((l) => { const pk = Math.max(...l.env); return l.env.findIndex((x) => x > 0.1 * pk) * HOP - l.pieces[0].t0; }).sort((a, b) => a - b);
  const last = D.lines.map((l) => { const pk = Math.max(...l.env); let j = l.env.length - 1; while (j > 0 && l.env[j] < 0.05 * pk) j--; const nominalEnd = l.pieces.at(-1).t1; return j * HOP - nominalEnd; }).sort((a, b) => a - b);
  console.log(`${D.voice}@${D.speed}: mean loudness at cuts (1 = line average) by shift: ${rows.filter((r) => r[0] % 20 === 0).map((r) => `${r[0]}:${r[1].toFixed(2)}`).join("  ")}`);
  console.log(`   quietest at shift ${best[0]} ms (${best[1].toFixed(2)}); unshifted ${rows.find((r) => r[0] === 0)[1].toFixed(2)}; first sound minus nominal start: median ${(first[30] * 1000).toFixed(0)} ms [${(first[15] * 1000).toFixed(0)}, ${(first[45] * 1000).toFixed(0)}]`);
}
// Second check: for syllables that begin with a voiceless consonant the loudness jumps where the vowel begins.
const med = (a) => { const s = [...a].sort((x, y) => x - y); return [s[Math.floor(s.length / 2)], s[Math.floor(s.length / 4)], s[Math.floor((3 * s.length) / 4)]].map((x) => (x * 1000).toFixed(0)); };
for (const f of fs.readdirSync("data").filter((f) => f.startsWith("corpus_")).sort()) {
  const D = JSON.parse(fs.readFileSync("data/" + f)); if (!D.lines[0].env) continue;
  for (const l of D.lines) { const d = -(l.shift || 0); l.pieces.forEach((p, k) => { p.t0 += d; p.tv += d; p.tvc += d; if (k + 1 < l.pieces.length) p.t1 += d; }); } // back to the model's own timing
  const res = { stressed: [[], []], unstressed: [[], []] };
  const vowelLane = {};
  for (const l of D.lines) {
    const e = l.env, es = e.map((_, i) => (e[i - 2] ?? 0) + (e[i - 1] ?? 0) + e[i] + (e[i + 1] ?? 0) + (e[i + 2] ?? 0));
    l.pieces.forEach((p, k) => {
      vowelLane[p.vowel] = (vowelLane[p.vowel] || 0) + 1;
      if (!/^[ptksfʃθh]/.test(p.phon) || p.tvc - p.t0 < 0.02 || k === 0) return;
      let best = -1, bi = 0;
      for (let j = Math.round((p.t0 - 0.1) / HOP); j <= Math.round((p.tvc + 0.06) / HOP); j++) { const d = (es[j + 3] ?? 0) - (es[j - 3] ?? 0); if (d > best) { best = d; bi = j; } }
      const r = res[p.stress ? "stressed" : "unstressed"]; r[0].push(bi * HOP - p.tvc); r[1].push(bi * HOP - p.tv);
    });
  }
  console.log(`${D.voice}@${D.speed}: loudness jump minus nominal vowel time, voiceless onsets. unstressed (n=${res.unstressed[0].length}): median ${med(res.unstressed[0])[0]} ms [${med(res.unstressed[0]).slice(1)}]; stressed (n=${res.stressed[0].length}): from the vowel character ${med(res.stressed[0])[0]} [${med(res.stressed[0]).slice(1)}], from the stress mark ${med(res.stressed[1])[0]} [${med(res.stressed[1]).slice(1)}]`);
  if (D.speed === 1) console.log("vowels:", Object.entries(vowelLane).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ${n}`).join(", "));
}
