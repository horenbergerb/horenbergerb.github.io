// Render every syllable of the test lines the way the game plays it, so a recogniser can listen (seg_score.py).
//   old-press   the first version, when a player triggers a piece: its cut points, and at most 50 ms before the vowel
//   old-whole   the first version's whole piece, as its teacher voice played it
//   press       the current engine's tight piece, which a player's press triggers
//   listen      the current engine's roomy piece, used when a piece is scheduled ahead (teacher, loop, rival)
// usage: node seg_render.mjs data/seg/<voice>_<speed> [...]   -> <dir>/render/<condition>/<n>.wav and render.json
import fs from "fs";
import { assembleLine, renderPiece, syllabify, encodeWav, soundStart, trimEnd } from "../game/engine.js";
const GAP = 0.4;
const readWav = (f) => { const b = fs.readFileSync(f); return Float32Array.from(new Int16Array(b.buffer, b.byteOffset + 44, (b.length - 44) >> 1), (v) => v / 32768); };
function oldPieces(line, wave, sr, speed) { // the first version of engine.js, kept here so it can still be measured
  const d = line.frames, tot = d.reduce((a, b) => a + b, 0), cum = [0]; d.forEach((x) => cum.push(cum[cum.length - 1] + x));
  const shift = -0.05 / speed, tt = cum.map((x) => Math.max(0, (x * wave.length) / sr / tot + shift)), syl = syllabify(line.phon);
  const end = trimEnd(wave, sr, tt[syl[syl.length - 1].iv + 1], wave.length / sr);
  const P = syl.map((s, k) => ({ t0: tt[s.i0 + 1], tv: tt[s.ivs + 1], t1: k + 1 < syl.length ? tt[syl[k + 1].i0 + 1] : end }));
  const onset = soundStart(wave, sr);
  if (onset < P[0].t0) { if (P[0].tv - P[0].t0 < 0.001) P[0].tv = onset; P[0].t0 = onset; }
  P.forEach((p, k) => { if (k + 1 < P.length && p.t1 - p.tv > 0.25) p.t1 = Math.max(p.tv + 0.12, trimEnd(wave, sr, p.tv, p.t1)); });
  return P;
}
const slice = (wave, sr, a, b) => { // what playSlice does: 4 ms in, 12 ms out
  const s = wave.slice(Math.max(0, Math.round(a * sr)), Math.round(b * sr)), fi = Math.min(s.length, Math.round(0.004 * sr)), fo = Math.min(s.length, Math.round(0.012 * sr));
  for (let i = 0; i < fi; i++) s[i] *= i / fi; for (let i = 0; i < fo; i++) s[s.length - 1 - i] *= i / fo; return s;
};
for (const dir of process.argv.slice(2)) {
  const J = JSON.parse(fs.readFileSync(`${dir}/lines.json`)), sr = J.sr, man = { voice: J.voice, speed: J.speed, gap: GAP, lines: [] };
  for (const c of ["old-press", "old-whole", "press", "listen"]) fs.mkdirSync(`${dir}/render/${c}`, { recursive: true });
  for (const line of J.lines) {
    const wave = readWav(`${dir}/${line.n}.wav`);
    const words = line.text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).map((w, j) => ({ text: w, n: line.syl.filter((s) => s.word === j).length }));
    const built = assembleLine({ text: line.text, phon: line.phon, words, owner: line.syl.map((s) => s.word), fallback: false }, { wave, sr, durations: line.frames, speed: J.speed, voice: J.voice }, 88);
    const old = oldPieces(line, wave, sr, J.speed);
    const clips = { "old-press": old.map((p) => slice(wave, sr, Math.max(p.t0, p.tv - 0.05), p.t1)), "old-whole": old.map((p) => slice(wave, sr, p.t0, p.t1)), press: built.pieces.map((p) => renderPiece(wave, sr, p, true).samples), listen: built.pieces.map((p) => renderPiece(wave, sr, p).samples) };
    const entry = { n: line.n, syl: line.syl.map((s, k) => ({ phon: s.phon, label: s.label, i0: s.i0, iv: s.iv, old: old[k], now: { t0: built.pieces[k].t0, tv: built.pieces[k].tv, t1: built.pieces[k].t1, keep: built.pieces[k].keep, tight: built.pieces[k].tight, lead: built.pieces[k].lead, leadTight: built.pieces[k].leadTight } })), at: {} };
    for (const [c, list] of Object.entries(clips)) {
      const pad = Math.round(GAP * sr), out = new Float32Array(list.reduce((a, x) => a + x.length + pad, pad)); let pos = pad; entry.at[c] = [];
      for (const x of list) { out.set(x, pos); entry.at[c].push([+(pos / sr).toFixed(4), +(x.length / sr).toFixed(4)]); pos += x.length + pad; }
      fs.writeFileSync(`${dir}/render/${c}/${line.n}.wav`, Buffer.from(encodeWav(out, sr)));
    }
    man.lines.push(entry);
  }
  fs.writeFileSync(`${dir}/render.json`, JSON.stringify(man));
  const q = (v, p) => v.slice().sort((a, b) => a - b)[Math.floor(p * (v.length - 1))].toFixed(0), col = (f) => man.lines.flatMap((l) => l.syl.map((s) => f(s) * 1000));
  const nat = col((s) => s.now.tv - s.now.t0), wide = col((s) => s.now.lead), tight = col((s) => s.now.leadTight), oldp = col((s) => Math.min(0.05, s.old.tv - s.old.t0));
  man.leads = Object.fromEntries(Object.entries({ "as spoken": nat, "first version, pressed": oldp, listen: wide, press: tight }).map(([k, v]) => [k, { median: +q(v, 0.5), p90: +q(v, 0.9), max: +q(v, 1), over100: v.filter((x) => x > 100).length }]));
  fs.writeFileSync(`${dir}/render.json`, JSON.stringify(man));
  console.log(`${J.voice} ${J.speed}: ${nat.length} syllables. From the start of a piece to its vowel, ms (median / 90% / longest):`, Object.entries(man.leads).map(([k, v]) => `${k} ${v.median} / ${v.p90} / ${v.max}`).join(" | "), "| pieces with a splice:", man.lines.flatMap((l) => l.syl).filter((s) => s.now.tight.length > 1).length, "press,", man.lines.flatMap((l) => l.syl).filter((s) => s.now.keep.length > 1).length, "listen");
}
