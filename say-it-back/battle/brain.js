// Say It Back, freestyle battle: the parts with no screen and no sound. A "flip" is a two-bar loop of 32 sixteenth
// steps, each empty or holding one syllable of the phrase. This file turns a flip into notes, says how hard the
// notes are, scores a performance, plays a computer rival's take, and writes a rival's own flip.
import { WINDOWS, judge } from '../engine.js';

export const LOOP = 32;
export const STRAY = 30;      // points a press costs when it matches no note (so mashing the buttons loses)
export const WRONG = 0.4;     // share of the points kept for the right time on the wrong mouth
export const MIN_HITS = 4;    // a flip needs at least this many syllables

// A small seeded generator, so a battle can be replayed in tests.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
const clean = (s) => s.replace(/[,.!?;:]+$/, '');

// loop: 32 entries, each null, a syllable index, or { k } -> the notes in order
export function notesOf(loop, line) {
  const out = [];
  loop.forEach((e, step) => {
    const k = e == null ? null : typeof e === 'number' ? e : e.k, p = k == null ? null : line.pieces[k];
    if (p) out.push({ step, k, lane: p.lane, label: clean(p.label) });
  });
  return out;
}

// How hard each note is to land: 0 for a note on a beat with room around it. Off-beats, notes crowded against the
// one before, and a change of mouth at speed each add to it.
export function hardness(notes) {
  return notes.map((n, i) => {
    let d = n.step % 4 === 0 ? 0 : n.step % 2 === 0 ? 0.3 : 0.7;
    if (i) {
      const gap = n.step - notes[i - 1].step;
      d += gap === 1 ? 0.8 : gap === 2 ? 0.25 : 0;
      if (gap <= 2 && n.lane !== notes[i - 1].lane) d += 0.3;
    }
    return d;
  });
}
// One number for a whole flip, 0 (plain) to 1 (very hard): mostly how hard its notes are, partly how many there are.
export function heat(notes) {
  if (!notes.length) return 0;
  const h = hardness(notes), mean = h.reduce((a, b) => a + b, 0) / h.length;
  return Math.min(1, 0.75 * (mean / 1.5) + 0.25 * Math.max(0, Math.min(1, (notes.length - 6) / 14)));
}

// A score from per-note results. Each result: { state: 'tight' | 'good' | 'loose' | 'wrong' | 'miss', points }.
export function tally(results, strays = 0) {
  const s = { pts: 0, max: results.length * WINDOWS[0].points, tight: 0, good: 0, loose: 0, wrong: 0, miss: 0, strays, n: results.length };
  results.forEach((x) => { s.pts += x.points || 0; s[x.state || 'miss']++; });
  s.pts = Math.max(0, s.pts - strays * STRAY);
  s.pct = s.max ? Math.round((100 * s.pts) / s.max) : 0;
  return s;
}
export function judgeNote(deltaMs, right) {
  const w = judge(deltaMs);
  if (!w) return { state: 'miss', points: 0, delta: null };
  return { state: right ? w.name : 'wrong', points: right ? w.points : Math.round(w.points * WRONG), delta: deltaMs };
}

// A take that was recorded as presses ([ms after the start of the two bars, button, ...]), judged again the way the
// page judged it live: each press goes to the nearest note not yet judged if that is within the widest window, and
// notes it has passed are missed. -> per-note results in the shape cpuTake gives, and the number of stray presses.
export function judgePresses(notes, presses, stepMs) {
  const time = notes.map((n) => n.step * stepMs), res = notes.map(() => null), wide = WINDOWS[WINDOWS.length - 1].ms;
  let strays = 0;
  for (let i = 0; i + 1 < presses.length; i += 2) {
    const tp = presses[i], lane = presses[i + 1];
    let best = -1, bd = Infinity;
    time.forEach((t, k) => { if (!res[k] && tp <= t + wide + 1e-6 && Math.abs(tp - t) < bd) { bd = Math.abs(tp - t); best = k; } });
    if (best < 0 || bd > wide) { strays++; continue; }
    for (let k = 0; k < best; k++) if (!res[k]) res[k] = { miss: true, ...judgeNote(1e9, true) };
    res[best] = { miss: false, err: tp - time[best], lane, ...judgeNote(tp - time[best], lane === notes[best].lane) };
  }
  return { results: res.map((r) => r || { miss: true, ...judgeNote(1e9, true) }), strays };
}

// A computer rival's take on some notes: for each note, when they hit it (ms off the note) and on which mouth.
export function cpuTake(notes, skill, r) {
  const h = hardness(notes);
  return notes.map((n, i) => {
    const d = h[i];
    if (r() < skill.miss * (1 + 2 * d)) return { miss: true, ...judgeNote(1e9, true) };
    const err = skill.bias + gauss(r) * skill.sd * (1 + skill.sens * d);
    const wrong = r() < skill.wrong * (1 + d);
    const j = judgeNote(err, !wrong);
    return { miss: j.state === 'miss', err, lane: wrong ? (n.lane + 1 + Math.floor(r() * 2)) % 3 : n.lane, ...j };
  });
}

// A rival writes a flip on a line. Bar one is a rhythm drawn to their taste; bar two usually copies it with a change
// or two, which is what makes a loop sound like a loop. The words walk through the phrase in order, now and then
// repeating a syllable or leaping to the start of another word.
export function makeFlip(line, style, r) {
  const P = line.pieces, S = P.length, loop = new Array(LOOP).fill(null);
  const total = style.hits[0] + Math.floor(r() * (style.hits[1] - style.hits[0] + 1));
  const nA = Math.ceil(total / 2), nB = total - nA;
  const weight = (s) => (s === 0 ? 3 : s % 4 === 0 ? 1 : s % 2 === 0 ? 0.35 + 0.35 * style.sync : 0.04 + 0.6 * style.sync);
  const runOk = (set, s) => { let a = s, b = s; while (set.has(a - 1)) a--; while (set.has(b + 1)) b++; return b - a + 1 <= style.run; };
  const draw = (n, taken = new Set()) => {
    const set = new Set(taken);
    for (let guard = 0; set.size < n && guard < 400; guard++) {
      let tot = 0; const cand = [];
      for (let s = 0; s < 14; s++) if (!set.has(s) && runOk(set, s)) { cand.push(s); tot += weight(s); }
      if (!cand.length) break;
      let x = r() * tot, pick = cand[cand.length - 1];
      for (const s of cand) { x -= weight(s); if (x <= 0) { pick = s; break; } }
      set.add(pick);
    }
    return set;
  };
  const A = draw(Math.min(nA, 12));
  let B;
  if (r() < style.mirror) { // copy bar one, then move a note or two
    B = new Set(A);
    const moves = 1 + (r() < 0.5 ? 1 : 0);
    for (let m = 0; m < moves && B.size > 1; m++) { const arr = [...B].filter((s) => s !== 0); B.delete(arr[Math.floor(r() * arr.length)]); }
    B = draw(Math.max(1, Math.min(nB, 12)), [...B].slice(0, Math.max(1, Math.min(nB, 12))));
  } else B = draw(Math.max(1, Math.min(nB, 12)));
  const steps = [...[...A].sort((a, b) => a - b), ...[...B].sort((a, b) => a - b).map((s) => s + 16)];
  const wordStarts = P.map((p, k) => (k === 0 || p.word !== P[k - 1].word ? k : -1)).filter((k) => k >= 0);
  let k = 0, rep = 0;
  steps.forEach((s, i) => {
    loop[s] = k;
    if (i === steps.length - 1) return;
    const endOfWord = k === S - 1 || P[k + 1].word !== P[k].word;
    if (rep < 2 && r() < style.stutter) { rep++; return; }
    rep = 0;
    if (endOfWord && r() < style.jump) { const others = wordStarts.filter((w) => w !== k); k = others.length ? others[Math.floor(r() * others.length)] : (k + 1) % S; }
    else k = (k + 1) % S;
  });
  return loop;
}

// The phrase as the speech had it, laid on the loop: once if it fills two bars, twice if it fits in one.
export function plainFlip(line) {
  const loop = new Array(LOOP).fill(null);
  line.pieces.forEach((p, k) => { if (p.step < LOOP) loop[p.step] = k; if (line.bars === 1 && p.step + 16 < LOOP) loop[p.step + 16] = k; });
  return loop;
}

export const RANKS = [[90, 'ON FIRE!'], [75, 'FRESH!'], [55, 'WARM'], [35, 'SHAKY'], [0, 'COLD']];
export const rankOf = (pct) => RANKS.find(([min]) => pct >= min)[1];
