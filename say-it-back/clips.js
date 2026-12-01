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
// only once the piece before it has had `hold` seconds of its vowel.
export const HOLD = 0.07;
export function clipsFor(ctx, line, ks, t, rate = () => 1) {
  return ks.map((k, i) => { const w = clipOf(ctx, line, k, false); return i === 0 || t[i] - w.lead / rate(i) >= t[i - 1] + HOLD ? w : clipOf(ctx, line, k, true); });
}
