// Say It Back: one small sound per syllable. A piece is not played straight out of the line's recording: engine.js
// decides which stretches of it to keep (renderPiece), and the result is kept here as an audio buffer. There are two
// of each: a roomy one, close to how the syllable was spoken, and a tight one whose vowel follows its start closely.
import { renderPiece } from './engine.js';

// -> { buffer, lead: seconds from the start of the clip to its vowel, dur }
export function clipOf(ctx, line, k, tight = false) {
  const all = line.clips || (line.clips = [[], []]), set = all[tight ? 1 : 0];
  if (!set[k]) {
    const r = renderPiece(line.wave, line.sr, line.pieces[k], tight);
    const buffer = ctx.createBuffer(1, Math.max(1, r.samples.length), line.sr);
    buffer.getChannelData(0).set(r.samples);
    set[k] = { buffer, lead: r.lead, dur: r.samples.length / line.sr };
  }
  return set[k];
}
// The roomy clip if it can start `room` seconds before its vowel, the tight one otherwise.
export function clipFor(ctx, line, k, room) {
  const w = clipOf(ctx, line, k, false);
  return room >= w.lead ? w : clipOf(ctx, line, k, true);
}
// For a run of pieces whose vowels are due at the times `t` (ascending): which clip each gets. A piece may start
// only once the piece before it has had `HOLD` seconds of its vowel. `pairs` holds each piece's [roomy, tight] clip.
export const HOLD = 0.07;
export const pickClips = (pairs, t, rate = () => 1) => pairs.map(([w, tight], i) => (i === 0 || t[i] - w.lead / rate(i) >= t[i - 1] + HOLD ? w : tight));
export const clipsFor = (ctx, line, ks, t, rate) => pickClips(ks.map((k) => [clipOf(ctx, line, k, false), clipOf(ctx, line, k, true)]), t, rate);
// When each piece of such a run starts, where in its clip, and for how long. A piece starts early by its lead so its
// vowel arrives on time. It gives way to the next piece, but not the moment the next one starts: the next piece
// begins with consonants, and if the vowel before stopped there, a quick run of syllables would lose most of its
// vowels (in the lab, one syllable in six of the fastest rival's lost over half of itself). So a piece keeps sounding
// under the next one's consonants until it has had VOWEL seconds of its own vowel, or until the next vowel is due.
export const VOWEL = 0.12;
export function layOut(C, t, rate = () => 1) {
  const want = C.map((c, i) => t[i] - c.lead / rate(i)), at = [];
  C.forEach((c, i) => at.push(i ? Math.max(want[i], at[i - 1] + 0.03) : want[i]));
  return C.map((c, i) => {
    const off = (at[i] - want[i]) * rate(i);
    let dur = (c.dur - off) / rate(i);
    if (i + 1 < C.length) dur = Math.min(dur, giveWay(at[i + 1], t[i], t[i + 1]) - at[i]);
    return { at: at[i], off, dur };
  });
}
// The moment a sounding piece (vowel at `vowel`) stops for a piece that starts at `start` with its vowel at `next`.
export const giveWay = (start, vowel, next) => Math.max(start + 0.012, Math.min(vowel + VOWEL, next - 0.01));
