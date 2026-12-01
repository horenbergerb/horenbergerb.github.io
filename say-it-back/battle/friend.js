// Say It Back, freestyle battle: playing a friend by passing links back and forth. There is no server. A link holds
// the whole state of a battle: who is playing, the verses so far, and for the newest moves the presses themselves,
// so the other player's browser can play the take back exactly as it was made.
//
// A battle, as it travels:
//   { v: 1, id, n: verses, bpm, to: whose move it is (0 or 1), fw: who wrote verse one, s: [battles won by 0, by 1],
//     p: [{ n: name, c: character id }, the same for player 1 or null until they join],
//     t: [turn, ...] }
// A turn is one verse:
//   { w: writer (0 or 1), ph: the phrase, either { c: character id, i: index } for a ready-made one or { x: text,
//     o: character id of the voice } for a typed one, k: its number of syllables, f: the flip as 32 characters ('.'
//     or the syllable's index in base 36), a: [writer's best score, then their presses], b: [the answer's score, then
//     its presses] once it has been answered }
// Presses are pairs: milliseconds after the start of the two bars, and the button (0, 1 or 2).
export const LINK_VERSION = 1;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toB64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2], n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : '');
  }
  return out;
}
function fromB64(s) {
  const out = [];
  for (let i = 0; i < s.length; i += 4) {
    const v = [0, 1, 2, 3].map((j) => (i + j < s.length ? B64.indexOf(s[i + j]) : -1));
    if (v[0] < 0 || v[1] < 0) throw new Error('bad link');
    const n = (v[0] << 18) | (v[1] << 12) | (Math.max(0, v[2]) << 6) | Math.max(0, v[3]);
    out.push(n >> 16); if (v[2] >= 0) out.push((n >> 8) & 255); if (v[3] >= 0) out.push(n & 255);
  }
  return new Uint8Array(out);
}
async function pipe(bytes, stream) {
  const w = stream.writable.getWriter(), quiet = () => {}; // a damaged link fails on the reading side, below; these would only repeat it
  w.closed.catch(quiet); w.ready.catch(quiet); w.write(bytes).catch(quiet); w.close().catch(quiet);
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
// The text after "#b=" in a link. Squeezed with deflate where the browser can, plain otherwise.
export async function encodeBattle(L) {
  const bytes = new TextEncoder().encode(JSON.stringify(L));
  try { if (typeof CompressionStream === 'function') return 'z' + toB64(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch (e) { /* fall through */ }
  return 'j' + toB64(bytes);
}
export async function decodeBattle(s, chars) {
  try {
    let bytes = fromB64(s.slice(1));
    if (s[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw')); else if (s[0] !== 'j') return null;
    return sanitize(JSON.parse(new TextDecoder().decode(bytes)), chars);
  } catch (e) { return null; }
}

// A link is something a stranger could have written. Keep only what has the right shape, and nothing oversized.
const int = (v, lo, hi) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : lo);
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
function take(a) {
  if (!Array.isArray(a) || !a.length) return null;
  const out = [int(a[0], 0, 100)];
  for (let i = 1; i + 1 < a.length && i < 241; i += 2) out.push(int(a[i], -500, 20000), int(a[i + 1], 0, 2));
  return out;
}
export function sanitize(L, chars) {
  const isChar = (c) => chars.some((x) => x.id === c);
  if (!L || L.v !== LINK_VERSION || !Array.isArray(L.p) || !Array.isArray(L.t) || !L.p[0] || !isChar(L.p[0].c)) return null;
  const out = { v: LINK_VERSION, id: String(L.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'x', n: [2, 4, 6].includes(L.n) ? L.n : 4, bpm: int(L.bpm, 70, 120), to: L.to === 1 ? 1 : 0, fw: L.fw === 1 ? 1 : 0,
    s: [int(L.s?.[0], 0, 999), int(L.s?.[1], 0, 999)], p: [{ n: cleanName(L.p[0].n) || 'A friend', c: L.p[0].c }, L.p[1] && isChar(L.p[1].c) ? { n: cleanName(L.p[1].n) || 'A friend', c: L.p[1].c } : null], t: [] };
  for (const t of L.t.slice(0, out.n)) {
    if (!t || !t.ph || typeof t.f !== 'string' || !/^[.0-9a-d]{32}$/.test(t.f)) return null;
    const ph = isChar(t.ph.c) ? { c: t.ph.c, i: int(t.ph.i, 0, 9) } : isChar(t.ph.o) && typeof t.ph.x === 'string' && t.ph.x.trim() ? { x: t.ph.x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 90), o: t.ph.o } : null;
    const a = take(t.a), b = take(t.b);
    if (!ph || !a) return null;
    out.t.push({ w: t.w === 1 ? 1 : 0, ph, k: int(t.k, 1, 16), f: t.f, a, ...(b ? { b } : {}) });
  }
  if (!out.t.length || (out.to === 1 ? false : !out.p[1])) return null; // a link to player 0 means player 1 has joined
  return out;
}

export const flipToText = (loop) => loop.map((e) => { const k = e == null ? null : typeof e === 'number' ? e : e.k; return k == null ? '.' : k.toString(36); }).join('');
export const textToFlip = (f, syllables) => [...f].map((ch) => (ch === '.' ? null : parseInt(ch, 36) % syllables));
export const newId = () => Array.from({ length: 8 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
// What to send: the newest verse keeps its presses, and so does the answer to the verse before it. Older takes are
// only scores by now.
export function forSending(L) {
  const n = L.t.length;
  return { ...L, t: L.t.map((t, i) => ({ ...t, a: i === n - 1 && !t.b ? t.a : [t.a[0]], ...(t.b ? { b: (i === n - 1 && t.b) || (i === n - 2 && !L.t[n - 1].b) ? t.b : [t.b[0]] } : {}) })) };
}
// Who took the battle, once every verse has been written and answered: more verses, then the higher total.
export function outcome(L) {
  if (L.t.length < L.n || L.t.some((t) => !t.b)) return null;
  const wins = [0, 0], total = [0, 0];
  for (const t of L.t) { const s = [0, 0]; s[t.w] = t.a[0]; s[1 - t.w] = t.b[0]; total[0] += s[0]; total[1] += s[1]; if (s[0] !== s[1]) wins[s[0] > s[1] ? 0 : 1]++; }
  return { wins, total, winner: wins[0] !== wins[1] ? (wins[0] > wins[1] ? 0 : 1) : total[0] !== total[1] ? (total[0] > total[1] ? 0 : 1) : -1 };
}

// Battles this device is part of: which player it is in each, and the last link it sent or was sent.
const KEY = 'sayitback.friends';
export function records() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
export function remember(id, rec) {
  try {
    const all = records(); all[id] = { ...all[id], ...rec, at: Date.now() };
    const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch (e) { /* private mode: the battle still works, it just is not listed */ }
}
