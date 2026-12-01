// Say It Back: the parts that do not touch the screen or the sound card.
// Shared by the page (game.js) and by the node scripts in ../lab.
//
// text line -> phonemes (espeak, through the `phonemizer` package)
//           -> syllables (nucleus + maximal legal onset)
//           -> times (from the speech model's own per-phoneme durations)
//           -> a chart (which sixteenth note each syllable sits on)

export const VOCAB = '$;:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ';
const VOCAB_SET = new Set([...VOCAB]);
const VOW = new Set([...'aeiouɑɐɒæɔəɚɛɜɪʊʌᵻ']);
export const REDUCED = new Set(['ə', 'ɐ', 'ᵻ']);
// The speech model's audio runs ahead of its own frame count, and by how much depends on what is starting. These are
// the middle values over four voices and two speaking speeds, measured against a forced aligner (lab/seg_align.py,
// seg_rules.py). A stressed syllable begins its consonant much earlier than an unstressed one, and a stress mark has a
// length of its own that belongs to the vowel. The model's own Python code subtracts a flat three frames (75 ms) and
// asks in a comment whether that is right.
// The one thing that differs between voices: the two men's voices tested start a stressed consonant about 20 ms
// earlier still than the two women's (`deep`).
export const LEAD_OF = { cut: 0.072, cutStressed: 0.09, cutStressedHiss: 0.112, deep: 0.02, cutVowel: 0.075, inside: 0.06, vowel: 0.065, vowelStressed: 0.04 };
export const isDeep = (voice) => /^[a-z]m_/.test(voice || ''); // Kokoro names its voices like am_michael, bf_emma
export const LAG = 0.08; // a typical value, for anything that only needs one number
export const CUTS = 2;    // version of the cutting rules, kept on every line so pages can tell old saved lines from new
const VOICELESS = new Set([...'ptkfθsʃh']), VOICED = new Set([...'aeiouɑɐɒæɔəɚɛɜɪʊʌᵻmnŋlɹwj']);
// Where does the voice stop? Loudness below about 900 Hz, in decibels, every 2.5 ms; then the time near t where it
// falls fastest over 15 ms. A cut before "p", "t", "k", "s", "f" or "sh" that follows a vowel belongs there.
function voiceStops(wave, sr, t) {
  const w0 = (2 * Math.PI * 900) / sr, al = Math.sin(w0) / Math.SQRT2, c = Math.cos(w0), a0 = 1 + al, b0 = (1 - c) / 2 / a0, b1 = (1 - c) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
  const from = Math.max(0, Math.round((t - 0.07) * sr)), to = Math.min(wave.length, Math.round((t + 0.085) * sr)), y = new Float64Array(Math.max(0, to - from));
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < y.length; i++) { const x = wave[from + i], v = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = v; y[i] = v * v; }
  const hop = Math.round(sr * 0.0025), n = Math.round(sr * 0.01), skip = Math.round(0.02 * sr), db = [];
  for (let i = skip; i + n <= y.length; i += hop) { let e = 0; for (let j = 0; j < n; j++) e += y[i + j]; db.push(10 * Math.log10(e / n + 1e-10)); }
  let best = 0, k = -1;
  for (let i = 0; i + 6 < db.length; i++) if (db[i] - db[i + 6] > best) { best = db[i] - db[i + 6]; k = i; }
  return k < 0 || best < 10 ? null : (from + skip + (k + 3) * hop) / sr + 0.005 - 0.008;
}
export const ALIGN_LEAD = 0.05; // the first version's shift, per unit of speaking speed; only the first article's lab scripts still read it
// How a piece is played. A piece keeps everything before its vowel, but pauses inside it are shortened and, if it is
// still longer than a cap, the steady middle of its longest sounds is taken out. Nothing is cut off the front.
// Every piece is planned twice: `wide` for when it is scheduled ahead and there is room (the teacher, a loop, a
// rival), `tight` for when a player triggers it and the vowel should follow the press closely.
export const ONSET = { wide: 0.14, tight: 0.07, quiet: 0.03, minRun: 0.015, gap: 0.014, pre: 0.006, post: 0.01, xfade: 0.005, head: 0.01, tail: 0.015, keepFric: 0.025, keepSon: 0.03, keepStop: 0.045 };
const STOPS = new Set([...'ptkbdɡɾʔ']), FRICS = new Set([...'szʃʒfvθðh']);
const PUNCT = new Set([...';:,.!?—…"()“”']);
const ONSETS = new Set(('pl pɹ pj bl bɹ bj tɹ tw tj dɹ dw dj kl kɹ kw kj ɡl ɡɹ ɡw ɡj fl fɹ fj θɹ θw ʃɹ ' +
  'sl sw sm sn sp st sk sf hj mj nj vj lj spl spɹ spj stɹ stj skɹ skw skj').split(' '));

// Three buttons, one per mouth shape. A syllable's button is decided by its vowel.
export const LANES = [
  { name: 'EE', hint: 'wide', color: '#e2a03f' },
  { name: 'AH', hint: 'open', color: '#d9534f' },
  { name: 'OO', hint: 'round', color: '#4a90d9' },
];
export function laneOfVowel(key) {
  if (/^(aɪ|aʊ)/.test(key)) return 1;   // "my", "now": the jaw starts open
  if (/^(eɪ)/.test(key)) return 0;       // "say": starts as a smile
  const c = key[0];
  if ('iɪeᵻ'.includes(c)) return 0;       // smile: "see", "sit"
  if ('uʊoɔɒɚɜ'.includes(c)) return 2;    // lips rounded: "you", "go", "saw", and the American "er"
  return 1;                               // jaw open: "bed", "cat", "cup", "hot", and a bare "uh"
}

// The same clean-up kokoro-js applies after espeak, plus dropping anything the model has no token for.
export function cleanPhonemes(s) {
  s = s.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l').replace(/g/g, 'ɡ');
  return [...s].filter((c) => VOCAB_SET.has(c)).join('').replace(/ +/g, ' ').trim();
}

const isDiph = (key, c) => key.length === 1 && (('eaɔoɐ'.includes(key) && c === 'ɪ') || ('aoəɐ'.includes(key) && c === 'ʊ'));

// Split a phoneme string into syllables. Indices are character positions in `phon`.
export function syllabify(phon) {
  const syl = [];
  let group = [];
  const flush = () => {
    if (!group.length) return;
    const units = [];
    let pend = 0, pendAt = -1;
    for (const i of group) {
      const c = phon[i];
      if (c === 'ˈ' || c === 'ˌ') { pend = c === 'ˈ' ? 2 : 1; pendAt = i; continue; }
      const last = units[units.length - 1];
      if (c === 'ː' || c === '̃' || c === 'ʰ') { if (last) last.i1 = i + 1; continue; }
      if (VOW.has(c)) {
        if (last && last.v && !pend && last.i1 === i && isDiph(last.key, c)) { last.key += c; last.i1 = i + 1; }
        else { units.push({ v: true, i0: pend && pendAt === i - 1 ? pendAt : i, iv: i, i1: i + 1, key: c, stress: pend }); pend = 0; }
      } else if (last && !last.v && last.i1 === i && ((last.key === 't' && c === 'ʃ') || (last.key === 'd' && c === 'ʒ'))) {
        last.key += c; last.i1 = i + 1;
      } else units.push({ v: false, i0: i, i1: i + 1, key: c });
    }
    const nuc = units.map((u, k) => (u.v ? k : -1)).filter((k) => k >= 0);
    let prev = -1;
    nuc.forEach((u, n) => {
      let start = group[0];
      if (n > 0) {
        const cons = units.slice(prev + 1, u);
        let take = 0;
        for (let j = cons.length; j >= 1; j--) {
          const s = cons.slice(cons.length - j).map((x) => x.key).join('');
          if ((j === 1 && s !== 'ŋ') || ONSETS.has(s)) { take = j; break; }
        }
        start = take ? cons[cons.length - take].i0 : units[u].i0;
      }
      syl.push({ i0: start, iv: units[u].iv, ivs: units[u].i0, i1: -1, stress: units[u].stress, vowel: units[u].key });
      prev = u;
    });
    group = [];
  };
  for (let i = 0; i < phon.length; i++) {
    const c = phon[i];
    if (c === ' ' || PUNCT.has(c)) flush(); else group.push(i);
  }
  flush();
  for (let k = 0; k < syl.length; k++) {
    syl[k].i1 = k + 1 < syl.length ? syl[k + 1].i0 : phon.length;
    syl[k].phon = phon.slice(syl[k].i0, syl[k].i1).trim();
    syl[k].lane = laneOfVowel(syl[k].vowel);
  }
  return syl;
}
export const countSyllables = (phon) => syllabify(phon).length;

// Cut a spelled word into k pieces for display. Spelling is not pronunciation, so this is a guess that only
// has to look right: split between vowel-letter groups, keep common digraphs whole.
export function splitWord(word, k) {
  if (k <= 1) return [word];
  const m = word.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
  const pre = m[1], core = m[2], post = m[3];
  const low = core.toLowerCase();
  const isV = (ch) => 'aeiouy'.includes(ch);
  let groups = [];
  for (let i = 0; i < low.length; i++) {
    if (isV(low[i]) && !(low[i] === 'y' && i === 0)) {
      if (groups.length && groups[groups.length - 1][1] === i) groups[groups.length - 1][1] = i + 1; else groups.push([i, i + 1]);
    }
  }
  if (groups.length > k && low.endsWith('e') && !/[^aeiou]le$/.test(low)) groups.pop(); // silent e
  if (groups.length > k && /[^aeiouy]ed$/.test(low)) groups.splice(groups.length - 1, 1); // "jumped"
  while (groups.length > k) { // two vowel letters, one sound: merge the closest pair
    let best = 1, gap = 1e9;
    for (let j = 1; j < groups.length; j++) { const g = groups[j][0] - groups[j - 1][1]; if (g < gap) { gap = g; best = j; } }
    groups[best - 1][1] = groups[best][1]; groups.splice(best, 1);
  }
  let cuts = [];
  if (groups.length === k) {
    const DI = ['th', 'sh', 'ch', 'ph', 'ck', 'ng', 'qu', 'wh'];
    for (let j = 1; j < k; j++) {
      const a = groups[j - 1][1], b = groups[j][0];
      const n = b - a;
      let cut;
      if (n <= 1) cut = a; else if (n === 2 && DI.includes(low.slice(a, b))) cut = a; else cut = b - 1 - (DI.includes(low.slice(b - 2, b)) ? 1 : 0);
      cuts.push(Math.max(cut, a));
    }
  } else { for (let j = 1; j < k; j++) cuts.push(Math.round((core.length * j) / k)); }
  const out = [];
  let p = 0;
  for (const c of cuts) { out.push(core.slice(p, c)); p = c; }
  out.push(core.slice(p));
  out[0] = pre + out[0]; out[k - 1] += post;
  return out.map((s) => s || '·');
}

const FUNCTION_WORDS = { a: 'ɐ', the: 'ðə', to: 'tə', an: 'ɐn', of: 'ʌv', and: 'ænd', for: 'fɚ' };

// text -> { phon, words: [{text, n}], owner: word index of each syllable }
export async function phonemizeLine(text, phonemize) {
  text = text.replace(/[‘’]/g, "'").replace(/[^\S ]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = text.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w));
  const one = async (w) => cleanPhonemes((await phonemize(w.replace(/[^\p{L}\p{N}']/gu, ' ').trim(), 'en-us')).join(' '));
  const per = [];
  for (const w of words) per.push(await one(w));
  const counts = per.map((p) => Math.max(1, countSyllables(p)));
  // whole line, with punctuation kept where it was
  const parts = text.split(/([;:,.!?—…]+)/);
  let phon = '';
  for (const part of parts) {
    if (/^[;:,.!?—…]+$/.test(part)) phon = phon.trimEnd() + part + ' ';
    else if (part.trim()) phon += cleanPhonemes((await phonemize(part.replace(/["()“”]/g, ' '), 'en-us')).join(' ')) + ' ';
  }
  phon = cleanPhonemes(phon);
  const total = counts.reduce((a, b) => a + b, 0);
  let fallback = false;
  if (countSyllables(phon) !== total) {
    // espeak dropped or added a syllable in running speech: fall back to word-by-word pronunciation
    fallback = true;
    phon = '';
    words.forEach((w, j) => {
      const bare = w.toLowerCase().replace(/[^a-z']/g, '');
      const p = FUNCTION_WORDS[bare] && j < words.length - 1 ? FUNCTION_WORDS[bare] : per[j];
      const tail = (w.match(/[;:,.!?—…]+$/) || [''])[0];
      phon += p + tail + ' ';
    });
    phon = cleanPhonemes(phon);
    words.forEach((w, j) => { const bare = w.toLowerCase().replace(/[^a-z']/g, ''); if (FUNCTION_WORDS[bare] && j < words.length - 1) counts[j] = 1; });
  }
  const owner = [];
  counts.forEach((c, j) => { for (let q = 0; q < c; q++) owner.push(j); });
  return { text, phon, words: words.map((w, j) => ({ text: w, n: counts[j] })), owner, fallback };
}

// durations: one number per token ($ + characters + $), in model frames. Returns start time of each token, seconds.
// The model reports fractions of a frame but makes the audio from whole frames: each token lasts its duration rounded
// to a whole number of 25 ms frames, at least one. The rounded numbers add up to the audio's length exactly (checked on
// 240 lines in the lab), so they are the ones to count with. Counting with the fractions and stretching the result to
// fit, as this function first did, puts every boundary off by an amount that grows along the line.
export function tokenTimes(durations, nSamples, sr) {
  const cum = new Float64Array(durations.length + 1);
  for (let j = 0; j < durations.length; j++) cum[j + 1] = cum[j] + Math.max(1, Math.round(durations[j]));
  const frame = nSamples / sr / cum[durations.length]; // 0.025 s
  return Array.from(cum, (x) => x * frame);
}

// ---- how a piece starts ----
// Loudness (root mean square over 5 ms) every 2.5 ms between two times.
function loudness(wave, sr, from, to) {
  const hop = Math.round(sr * 0.0025), half = hop, a = Math.max(0, Math.round(from * sr)), n = Math.max(0, Math.floor((Math.min(to, wave.length / sr) * sr - a) / hop));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; const c = a + i * hop; for (let j = Math.max(0, c - half); j < Math.min(wave.length, c + half); j++) s += wave[j] * wave[j]; out[i] = Math.sqrt(s / (2 * half)); }
  return { e: out, t: (i) => (a + i * hop) / sr };
}
// Decide which stretches of a piece to keep. p: { t0, tv, t1 }; phones: the consonants before the vowel, in order, as
// { c: character, a, b: start and end }. Returns { keep: [[from, to], ...], end: where the sound before this piece
// stops, if a silent gap shows it }.
export function planOnset(wave, sr, p, phones = [], cap = ONSET.wide) {
  const O = ONSET, total = wave.length / sr;
  let keep = [[p.t0, p.tv]], end = null;
  const cutOut = (a, b) => { // remove [a, b] from the kept stretches
    if (b - a < 0.004) return;
    keep = keep.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.min(a, y)], [Math.max(b, x), y]].filter(([u, v]) => v - u > 0.0015)));
  };
  if (p.tv - p.t0 > 0.012) {
    const L = loudness(wave, sr, p.tv, Math.min(p.t1, p.tv + 0.1)); let ref = 0; for (const v of L.e) if (v > ref) ref = v;
    // 1. the silent hold of a stop ("p", "t", "k"): at the front of a piece it goes, inside a cluster it shrinks
    phones.forEach((ph, j) => {
      if (!STOPS.has(ph.c)) return;
      const lo = Math.max(j ? p.t0 : Math.max(p.t0 - 0.04, p.floor ?? 0), ph.a - (j ? 0.012 : 0.04)), hi = Math.min(p.tv - 0.004, ph.b + 0.012), E = loudness(wave, sr, lo, hi);
      let best = [0, 0], run = -1;
      for (let i = 0; i <= E.e.length; i++) { const q = i < E.e.length && E.e[i] < O.quiet * ref; if (q && run < 0) run = i; if (!q && run >= 0) { if (i - run > best[1] - best[0]) best = [run, i]; run = -1; } }
      const qs = E.t(best[0]), qe = E.t(best[1]);
      if (qe - qs < O.minRun) return;
      if (j === 0) { cutOut(-1, qe - 0.006); end = qs + 0.006; } else cutOut(qs + O.gap / 2, qe - O.gap / 2);
    });
    // 2. still long: take the steady middle out of the hisses first ("s", "sh", "f"), then out of the hums ("m", "l",
    //    "r"), and last out of what is left of the stops (the murmur of "b", "d", "g"; the breath after "p", "t", "k")
    const lead = () => keep.reduce((a, [x, y]) => a + y - x, 0);
    const kind = (ph) => (STOPS.has(ph.c) ? 2 : FRICS.has(ph.c) ? 0 : 1), least = [O.keepFric, O.keepSon, O.keepStop];
    for (const cls of [0, 1, 2]) {
      let need = lead() - cap; if (need <= 0.004) break;
      const first = keep[0][0];
      const spare = phones.filter((ph) => kind(ph) === cls).map((ph) => { const a = Math.max(ph.a, first + O.head), b = Math.min(ph.b, p.tv - O.tail); const have = keep.reduce((n, [x, y]) => n + Math.max(0, Math.min(y, b) - Math.max(x, a)), 0); return { a, b, r: Math.min(have, b - a) - least[cls] }; }).filter((x) => x.r > 0.006);
      const all = spare.reduce((a, x) => a + x.r, 0); if (all <= 0) continue;
      const f = Math.min(1, need / all);
      spare.forEach((x) => { const m = (x.a + x.b) / 2, w = x.r * f; cutOut(m - w / 2, m + w / 2); });
    }
    // no consonants named (a line saved by an older version): take any excess out of the middle
    if (!phones.length && lead() > cap) { const a = p.t0 + 0.02, b = p.tv - O.tail, w = Math.min(lead() - cap, b - a - 0.01); if (w > 0.006) cutOut((a + b - w) / 2, (a + b + w) / 2); }
  }
  if (!keep.length) keep = [[p.tv, p.tv]];
  keep[0][0] = Math.max(0, keep[0][0] - O.pre);                    // a soft edge: start a little early, faded in
  keep[keep.length - 1][1] = Math.min(total, p.t1 + O.post);       // the last stretch runs on through the vowel to the end
  return { keep: keep.map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]), end };
}
// The sound of one piece as it is played, and how long after it starts its vowel begins.
// Stretches are joined with a short crossfade, placed where the two sides look most alike.
export function renderPiece(wave, sr, p, tight = false) {
  const O = ONSET, X = Math.round(O.xfade * sr), S = Math.round(0.003 * sr);
  const mine = tight ? p.tight : p.keep, keep = mine && mine.length ? mine : planOnset(wave, sr, p, [], tight ? O.tight : O.wide).keep;
  const out = []; let lead = null;
  const at = (i) => (i >= 0 && i < wave.length ? wave[i] : 0);
  let pos = Math.round(keep[0][0] * sr);
  keep.forEach(([a, b], n) => {
    const stop = Math.round(b * sr), tv = Math.round(p.tv * sr);
    if (n) { // join: fade the old stretch out over X samples past its end while the new one fades in
      let s = Math.round(a * sr), best = -Infinity, pick = s;
      for (let d = -S; d <= S; d += 2) { let num = 0, e1 = 0, e2 = 0; for (let i = 0; i < X; i += 2) { const u = at(pos + i), v = at(s + d + i); num += u * v; e1 += u * u; e2 += v * v; } const c = num / Math.sqrt(e1 * e2 + 1e-12); if (c > best) { best = c; pick = s + d; } }
      for (let i = 0; i < X; i++) { const w = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / X); out.push(at(pos + i) * (1 - w) + at(pick + i) * w); }
      pos = pick + X;
    }
    if (lead == null && tv >= pos && tv <= stop) lead = (out.length + tv - pos) / sr;
    for (; pos < stop; pos++) out.push(at(pos));
  });
  // fade in and out; how fast depends on the piece (assembleLine): a stop needs a sharp start, a hum or a hiss does not
  const samples = Float32Array.from(out), fin = Math.min(samples.length, Math.round((p.fin || O.pre * 1.25) * sr)), fout = Math.min(samples.length, Math.round(0.018 * sr));
  for (let i = 0; i < fin; i++) samples[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fin);
  for (let i = 0; i < fout; i++) samples[samples.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fout);
  return { samples, lead: lead == null ? 0 : lead };
}

// Where does the sound really stop? Walk back from the end to the last 10 ms block above a threshold.
export function trimEnd(wave, sr, from, to) {
  const hop = Math.round(sr * 0.01);
  let peak = 0;
  for (let i = 0; i < wave.length; i++) { const a = Math.abs(wave[i]); if (a > peak) peak = a; }
  const thr = peak * 0.03;
  let e = Math.round(to * sr);
  const lo = Math.round(from * sr);
  while (e - hop > lo) {
    let m = 0;
    for (let i = e - hop; i < e; i++) { const a = Math.abs(wave[i] || 0); if (a > m) m = a; }
    if (m > thr) break;
    e -= hop;
  }
  return Math.min(to, e / sr + 0.03);
}

export function soundStart(wave, sr) {
  let peak = 0;
  for (let i = 0; i < wave.length; i++) { const v = Math.abs(wave[i]); if (v > peak) peak = v; }
  const hop = Math.round(sr * 0.005);
  for (let i = 0; i < wave.length; i += hop) { let m = 0; for (let j = i; j < i + hop && j < wave.length; j++) { const v = Math.abs(wave[j]); if (v > m) m = v; } if (m > 0.03 * peak) return Math.max(0, i / sr - 0.01); }
  return 0;
}

// Put syllables on a grid of sixteenth notes.
// onsets: natural vowel-onset times (s). stress: 0, 1 or 2 per syllable. Returns { steps, bars, cost }.
export function makeChart(onsets, stress, bpm, opts = {}) {
  const S = onsets.length;
  const stepDur = 60 / bpm / 4;
  const bars = opts.bars || (S <= 9 ? 1 : 2);
  const L = 16 * bars - 2; // usable steps: leave the last two free so the line can breathe
  if (S === 1) return { steps: [0], bars, cost: 0, stretch: 1 };
  const nat = (onsets[S - 1] - onsets[0]) / stepDur;
  const want = Math.min(L - 1, Math.max(Math.min(nat, 3 * (S - 1)), 1.6 * (S - 1)));
  const stretch = Math.max(want, S - 1) / Math.max(nat, 1e-6);
  const tau = onsets.map((t) => ((t - onsets[0]) / stepDur) * stretch);
  const pen = (s, st) => {
    const strong = s % 4 === 0, mid = s % 2 === 0;
    if (st === 2) return strong ? 0 : mid ? 0.35 : 1.6;
    if (st === 1) return strong ? 0 : mid ? 0.1 : 0.7;
    return strong ? 0.25 : 0;
  };
  let best = null;
  for (let off = 0; off < 4; off++) {
    if (tau[S - 1] + off > L - 1 + 0.5) break;
    // dynamic programme over (syllable, step)
    let prev = new Float64Array(L).fill(Infinity), back = [];
    for (let s = 0; s < L; s++) prev[s] = (s - tau[0] - off) ** 2 + pen(s, stress[0]);
    for (let k = 1; k < S; k++) {
      const cur = new Float64Array(L).fill(Infinity), bk = new Int16Array(L).fill(-1);
      let m = Infinity, mi = -1;
      for (let s = 1; s < L; s++) {
        if (prev[s - 1] < m) { m = prev[s - 1]; mi = s - 1; }
        if (m < Infinity) { cur[s] = m + (s - tau[k] - off) ** 2 + pen(s, stress[k]); bk[s] = mi; }
      }
      back.push(bk); prev = cur;
    }
    let end = 0;
    for (let s = 1; s < L; s++) if (prev[s] < prev[end]) end = s;
    const cost = prev[end] + 0.15 * off;
    if (!best || cost < best.cost) {
      const steps = new Array(S);
      steps[S - 1] = end;
      for (let k = S - 1; k >= 1; k--) steps[k - 1] = back[k - 1][steps[k]];
      best = { steps, bars, cost, stretch };
    }
  }
  return best;
}

// Break text into lines the game can use: at most `max` syllables each, split at word boundaries.
export async function wrapLines(text, phonemize, max = 14) {
  const out = [];
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const words = line.split(/\s+/);
    const counts = [];
    for (const w of words) {
      const bare = w.replace(/[^\p{L}\p{N}']/gu, ' ').trim();
      counts.push(bare ? Math.max(1, countSyllables(cleanPhonemes((await phonemize(bare, 'en-us')).join(' ')))) : 0);
    }
    const total = counts.reduce((a, b) => a + b, 0);
    const pieces = Math.ceil(total / max);
    const target = total / pieces;
    let cur = [], n = 0;
    words.forEach((w, j) => {
      cur.push(w); n += counts[j];
      const left = counts.slice(j + 1).reduce((a, b) => a + b, 0);
      if (j < words.length - 1 && n >= target - 0.5 && left > 0 && (n + counts[j + 1] > max || n >= target)) {
        // do not leave "and", "the", "to" dangling at the end of a line
        let carry = [], carried = 0;
        if (cur.length > 1 && /^(and|the|a|an|to|of|in|on|or|but|for|with|my|your|is)$/i.test(w.replace(/[^A-Za-z]/g, ''))) { carry = [cur.pop()]; carried = counts[j]; }
        out.push(cur.join(' ')); cur = carry; n = carried;
      }
    });
    if (cur.length) out.push(cur.join(' '));
  }
  return out;
}

// The whole pipeline for one line. `synth(phon)` must return { wave: Float32Array, sr, durations: number[] }.
export async function buildLine(text, { phonemize, synth, bpm }) {
  const ph = await phonemizeLine(text, phonemize);
  const { wave, sr, durations, speed = 1, voice = '' } = await synth(ph.phon);
  if (durations.length !== ph.phon.length + 2) throw new Error(`token count mismatch: ${durations.length} durations for ${ph.phon.length} characters`);
  return assembleLine(ph, { wave, sr, durations, speed, voice }, bpm);
}
// Everything after the speech has been made: cut it into pieces and chart them.
export function assembleLine(ph, { wave, sr, durations, speed = 1, voice = '' }, bpm) {
  const deep = isDeep(voice) ? LEAD_OF.deep : 0;
  const shift = -LAG, phon = ph.phon;
  const raw = tokenTimes(durations, wave.length, sr), at = (i) => raw[i + 1]; // the model's own count for the start of character i
  const syl = syllabify(phon);
  // the two times every syllable needs: where it starts (the cut) and where its vowel starts
  const T = syl.map((s) => {
    const stressed = s.ivs !== s.iv, bare = s.i0 === s.ivs; // bare: no consonant before the vowel
    const tv = at(s.ivs) - (stressed ? LEAD_OF.vowelStressed : LEAD_OF.vowel);
    let t0 = bare ? at(s.ivs) - LEAD_OF.cutVowel : at(s.i0) - (!stressed ? LEAD_OF.cut : (FRICS.has(phon[s.i0]) ? LEAD_OF.cutStressedHiss : LEAD_OF.cutStressed) + deep);
    if (!bare && VOICELESS.has(phon[s.i0])) { // a voiceless consonant right after a voiced sound: cut where the voice stops
      let j = s.i0 - 1; while (j >= 0 && 'ˈˌː'.includes(phon[j])) j--;
      const v = j >= 0 && VOICED.has(phon[j]) ? voiceStops(wave, sr, t0) : null;
      if (v != null) t0 = v;
    }
    return { t0: Math.max(0, Math.min(t0, tv)), tv: Math.max(0, tv) };
  });
  T.forEach((x, k) => { if (k) { x.t0 = Math.max(x.t0, T[k - 1].tv + 0.02); x.tv = Math.max(x.tv, x.t0); } });
  const tt = raw.map((x) => Math.max(0, x + shift)); // one flat shift, good enough for finding where the speech ends
  const labels = [];
  ph.words.forEach((w) => labels.push(...(/\p{L}/u.test(w.text) ? splitWord(w.text, w.n) : new Array(w.n).fill(null)))); // digits: show the sound instead
  const endOfSpeech = trimEnd(wave, sr, tt[syl[syl.length - 1].iv + 1], wave.length / sr);
  const pieces = syl.map((s, k) => ({
    label: labels[k] ?? s.phon.replace(/[ˈˌ]/g, ''),
    word: ph.owner[k] ?? 0,
    phon: s.phon,
    vowel: s.vowel,
    stress: s.stress,
    lane: s.lane,
    t0: T[k].t0,
    tv: T[k].tv,
    t1: k + 1 < syl.length ? T[k + 1].t0 : Math.max(endOfSpeech, T[k].tv + 0.05),
  }));
  // the consonants before each vowel, with their times, for planOnset: the first starts at the cut, the last ends at the vowel
  const onsets = syl.map((s, k) => {
    const out = [];
    for (let i = s.i0; i < s.ivs; i++) { const c = phon[i]; if (STOPS.has(c) || FRICS.has(c) || 'mnŋlɹwj'.includes(c)) out.push({ c, a: out.length ? Math.min(T[k].tv, Math.max(out[out.length - 1].a + 0.01, at(i) - LEAD_OF.inside)) : T[k].t0, b: T[k].tv }); }
    out.forEach((o, j) => { if (j + 1 < out.length) o.b = out[j + 1].a; });
    return out;
  });
  // The first sound of a line can begin before the first phoneme's reported start (well before, in slowed speech): start the first piece where the sound starts.
  const onset = soundStart(wave, sr);
  const nominalStart = pieces[0].t0 - shift; // what the model itself reports, kept for the lab's measurements
  if (onset < pieces[0].t0) { if (pieces[0].tv - pieces[0].t0 < 0.001) pieces[0].tv = onset; pieces[0].t0 = onset; }
  else if (onset < pieces[0].tv) pieces[0].t0 = onset; // nothing but silence before it
  // a piece should not carry a long pause on its tail (commas): stop where its own sound stops
  pieces.forEach((p, k) => { if (k + 1 < pieces.length && p.t1 - p.tv > 0.25) p.t1 = Math.max(p.tv + 0.12, trimEnd(wave, sr, p.tv, p.t1)); });
  // what to keep of each piece when it is played; a silent gap found at the front of one also ends the piece before it
  pieces.forEach((p, k) => {
    p.floor = k ? pieces[k - 1].tv + 0.03 : 0;
    const plan = planOnset(wave, sr, p, onsets[k], ONSET.wide);
    if (plan.end != null && k && plan.end < pieces[k - 1].t1 && plan.end > pieces[k - 1].tv + 0.03) { const q = pieces[k - 1]; q.t1 = plan.end; for (const list of [q.keep, q.tight]) list[list.length - 1][1] = +Math.min(wave.length / sr, q.t1 + ONSET.post).toFixed(4); }
    p.keep = plan.keep; p.tight = planOnset(wave, sr, p, onsets[k], ONSET.tight).keep;
    // Edges. A cut that is a little early lets in the end of the sound before; a slower fade hides that, and suits
    // every start except the burst of a stop. (Measured in the lab: the recogniser then hears no more stray sound in
    // front of a piece than it does when the piece is cut at the aligner's own boundary.)
    const c0 = onsets[k][0]?.c, burst = plan.end != null || (k === 0 && STOPS.has(c0));
    p.fin = burst ? 0.006 : !c0 || !(STOPS.has(c0) || FRICS.has(c0)) ? 0.02 : 0.012;
    delete p.floor;
    p.lead = +renderPiece(wave, sr, p).lead.toFixed(4); p.leadTight = +renderPiece(wave, sr, p, true).lead.toFixed(4);
  });
  // A reduced vowel (the "uh" of "the", "a", "-er", "-en") has no mouth shape of its own: it rides on the button before it.
  pieces.forEach((p, k) => { p.laneByVowel = p.lane; if (k && REDUCED.has(p.vowel)) p.lane = pieces[k - 1].lane; });
  const chart = makeChart(pieces.map((p) => p.tv), pieces.map((p) => p.stress), bpm);
  pieces.forEach((p, k) => { p.step = chart.steps[k]; });
  return { v: CUTS, text: ph.text, phon: ph.phon, fallback: ph.fallback, words: ph.words.map((w) => w.text), pieces, bars: chart.bars, stretch: chart.stretch, bpm, shift, nominalStart, onset, wave, sr };
}

export function rechart(line, bpm) {
  const chart = makeChart(line.pieces.map((p) => p.tv), line.pieces.map((p) => p.stress), bpm);
  line.pieces.forEach((p, k) => { p.step = chart.steps[k]; });
  line.bars = chart.bars; line.bpm = bpm; line.stretch = chart.stretch;
  return line;
}

// Timing judgement, shared so the bot in the lab scores exactly as the page does.
export const WINDOWS = [
  { name: 'tight', ms: 45, points: 100 },
  { name: 'good', ms: 90, points: 70 },
  { name: 'loose', ms: 150, points: 35 },
];
export function judge(deltaMs) {
  const a = Math.abs(deltaMs);
  for (const w of WINDOWS) if (a <= w.ms) return w;
  return null;
}

// 16-bit mono WAV, for the prebuilt demo and for downloads.
export function encodeWav(wave, sr) {
  const buf = new ArrayBuffer(44 + wave.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + wave.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, wave.length * 2, true);
  for (let i = 0; i < wave.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, wave[i])) * 32767, true);
  return buf;
}
