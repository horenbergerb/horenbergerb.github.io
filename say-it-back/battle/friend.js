// Say It Back, freestyle battle: playing a friend by passing links back and forth. There is no server. A link holds
// the whole state of a battle: who is playing, the verses so far, and for the newest moves the presses themselves,
// so the other player's browser can play the take back exactly as it was made.
//
// A battle, as the page holds it:
//   { v: 1, id, n: verses, bpm, to: whose move it is (0 or 1), fw: who wrote verse one, s: [battles won by 0, by 1],
//     p: [{ n: name, c: character id }, the same for player 1 or null until they join],
//     t: [turn, ...] }
// A turn is one verse:
//   { w: writer (0 or 1), ph: the phrase, either { c: character id, i: index } for a ready-made one or { x: text,
//     o: character id of the voice } for a typed one, k: its number of syllables, f: the flip as 32 characters ('.'
//     or the syllable's index in base 36), a: [writer's best score, then their presses], b: [the answer's score, then
//     its presses] once it has been answered }
// Presses are pairs: milliseconds after the start of the two bars, and the button (0, 1 or 2).
//
// A link carries that after "#b=", in one of three forms, told apart by the first character:
//   b  the battle packed as bits (see pack below), written in the 64 characters that are safe in an address. This is
//      what the page makes.
//   z  the battle as JSON, deflated. The first format: links made before 1 December 2026 look like this, and they
//      still open. The page also falls back to it for a battle the bits cannot hold exactly.
//   j  the battle as plain JSON, for a browser with no deflate.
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

// Bits, most significant first.
function writer() {
  const bytes = []; let cur = 0, n = 0;
  return {
    put(v, bits) { for (let i = bits - 1; i >= 0; i--) { cur = (cur << 1) | ((v >> i) & 1); if (++n === 8) { bytes.push(cur); cur = 0; n = 0; } } },
    done() { if (n) bytes.push(cur << (8 - n)); return new Uint8Array(bytes); },
  };
}
function reader(bytes) {
  let pos = 0;
  return (bits) => { let v = 0; for (let i = 0; i < bits; i++, pos++) { if (pos >= bytes.length * 8) throw new Error('short link'); v = (v << 1) | ((bytes[pos >> 3] >> (7 - (pos & 7))) & 1); } return v; };
}
// Text: five bits a character when it is all lower case, six when it is ordinary letters, bytes otherwise.
const LOW = "abcdefghijklmnopqrstuvwxyz ',.?!", MIX = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ \',.?!-:;"&/';
function putText(w, s) {
  const chars = [...s], set = chars.every((ch) => LOW.includes(ch)) ? LOW : chars.every((ch) => MIX.includes(ch)) ? MIX : null;
  if (set && chars.length < 128) { w.put(set === LOW ? 0 : 1, 2); w.put(chars.length, 7); for (const ch of chars) w.put(set.indexOf(ch), set === LOW ? 5 : 6); return; }
  const bytes = new TextEncoder().encode(s);
  if (bytes.length > 511) throw new Error('too long');
  w.put(2, 2); w.put(bytes.length, 9); for (const x of bytes) w.put(x, 8);
}
function getText(r) {
  const mode = r(2);
  if (mode > 2) throw new Error('bad text');
  if (mode === 2) { const n = r(9), bytes = new Uint8Array(n); for (let i = 0; i < n; i++) bytes[i] = r(8); return new TextDecoder().decode(bytes); }
  const n = r(7), set = mode ? MIX : LOW; let s = '';
  for (let i = 0; i < n; i++) s += set[r(mode ? 6 : 5)];
  return s;
}
// A press in a link: its time to the nearest 4 ms, from half a second before the two bars to 7.7 s into them (two
// bars at the slowest tempo last 6.9 s). The page rounds a press this way as it is made and scores from that, so both
// players' browsers judge the same numbers.
const STEP_MS = 4, EARLY = -500, TIME_BITS = 11;
export const pressMs = (ms) => Math.max(EARLY, Math.min(EARLY + (2 ** TIME_BITS - 1) * STEP_MS, Math.round(ms / STEP_MS) * STEP_MS));
const IDS = 'abcdefghijkmnpqrstuvwxyz23456789', BLANK = '.'.repeat(32), PACKED = 1;
// The packed form, in order. A character is its place in the list, so new characters go at the end of chars.js.
// Anything that does not fit throws, and the link is made the old way.
//   4 bits  format (1)                  40  id: 8 characters of 5 bits      2  verses: 2, 4 or 6
//   6  tempo, less 70                    1  whose move                      1  who wrote verse one
//   10 + 10  battles won                 3 + text  player 0                 1, then 3 + text  player 1, if joined
//   3  verses so far, then for each:
//     1  writer      1  typed?, then 3 + text (voice, phrase) or 3 + 4 (character, which phrase)
//     4  syllables, less 1               7  writer's score                  1  answered?, then 7  its score
//     1  flip sent?, then 32 (which sixteenths sound) and 4 for each that does (which syllable)
//     7  how many presses the writer made, each 11 (time) + 2 (button); then the same for the answer, if answered
// and one last byte that depends on all the others, so a link damaged on the way is turned away, not misread.
const check = (bytes, n) => { let h = 0x5b; for (let i = 0; i < n; i++) h = ((h * 31) ^ bytes[i]) & 255; return h; };
function fit(v, lo, hi) { if (!Number.isInteger(v) || v < lo || v > hi) throw new Error('does not fit'); return v - lo; }
function pack(L, chars) {
  const w = writer(), ch = (id) => fit(chars.findIndex((c) => c.id === id), 0, 7);
  const presses = (a) => { w.put(fit((a.length - 1) / 2, 0, 120), 7); for (let i = 1; i < a.length; i += 2) { if (pressMs(a[i]) !== a[i]) throw new Error('a press between the steps'); w.put((a[i] - EARLY) / STEP_MS, TIME_BITS); w.put(fit(a[i + 1], 0, 2), 2); } };
  w.put(PACKED, 4);
  if (L.id.length !== 8) throw new Error('id');
  for (const c of L.id) w.put(fit(IDS.indexOf(c), 0, 31), 5);
  w.put(fit(L.n / 2, 1, 3), 2); w.put(fit(L.bpm, 70, 120), 6); w.put(fit(L.to, 0, 1), 1); w.put(fit(L.fw, 0, 1), 1); w.put(fit(L.s[0], 0, 999), 10); w.put(fit(L.s[1], 0, 999), 10);
  w.put(ch(L.p[0].c), 3); putText(w, L.p[0].n);
  w.put(L.p[1] ? 1 : 0, 1); if (L.p[1]) { w.put(ch(L.p[1].c), 3); putText(w, L.p[1].n); }
  w.put(fit(L.t.length, 0, 6), 3);
  for (const t of L.t) {
    w.put(fit(t.w, 0, 1), 1);
    if (t.ph.x != null) { w.put(1, 1); w.put(ch(t.ph.o), 3); putText(w, t.ph.x); } else { w.put(0, 1); w.put(ch(t.ph.c), 3); w.put(fit(t.ph.i, 0, 9), 4); }
    w.put(fit(t.k, 1, 16), 4); w.put(fit(t.a[0], 0, 100), 7); w.put(t.b ? 1 : 0, 1); if (t.b) w.put(fit(t.b[0], 0, 100), 7);
    const flip = t.f !== BLANK; w.put(flip ? 1 : 0, 1);
    if (flip) {
      if (t.f.length !== 32) throw new Error('flip');
      const hits = [...t.f].map((c) => (c === '.' ? -1 : parseInt(c, 36)));
      for (const half of [0, 16]) { let m = 0; for (let i = 0; i < 16; i++) m = (m << 1) | (hits[half + i] >= 0 ? 1 : 0); w.put(m, 16); }
      for (const h of hits) if (h >= 0) w.put(fit(h, 0, 15), 4);
    }
    presses(t.a); if (t.b) presses(t.b);
  }
  const bytes = w.done();
  return Uint8Array.from([...bytes, check(bytes, bytes.length)]);
}
function unpack(bytes, chars) {
  if (bytes.length < 2 || check(bytes, bytes.length - 1) !== bytes[bytes.length - 1]) throw new Error('damaged');
  const r = reader(bytes.subarray(0, bytes.length - 1)), ch = () => { const c = chars[r(3)]; if (!c) throw new Error('who'); return c.id; };
  const presses = (score) => { const out = [score], n = r(7); for (let i = 0; i < n; i++) out.push(r(TIME_BITS) * STEP_MS + EARLY, r(2)); return out; };
  if (r(4) !== PACKED) throw new Error('format');
  const L = { v: LINK_VERSION, id: Array.from({ length: 8 }, () => IDS[r(5)]).join(''), n: (r(2) + 1) * 2, bpm: r(6) + 70, to: r(1), fw: r(1), s: [r(10), r(10)], p: [], t: [] };
  L.p.push({ c: ch(), n: getText(r) }); L.p.push(r(1) ? { c: ch(), n: getText(r) } : null);
  for (let n = r(3); n > 0; n--) {
    const t = { w: r(1) };
    t.ph = r(1) ? { o: ch(), x: getText(r) } : { c: ch(), i: r(4) };
    t.k = r(4) + 1;
    const a = r(7), b = r(1) ? r(7) : null;
    if (r(1)) { const mask = [r(16), r(16)]; t.f = Array.from({ length: 32 }, (x, i) => ((mask[i >> 4] >> (15 - (i & 15))) & 1 ? r(4).toString(36) : '.')).join(''); } else t.f = BLANK;
    t.a = presses(a); if (b != null) t.b = presses(b);
    L.t.push(t);
  }
  return L;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function encodeOld(L) {
  const bytes = new TextEncoder().encode(JSON.stringify(L));
  try { if (typeof CompressionStream === 'function') return 'z' + toB64(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch (e) { /* fall through */ }
  return 'j' + toB64(bytes);
}
// The text after "#b=" in a link: packed, if the packed form reads back as exactly this battle. The old way if not,
// or if the old way happens to come out shorter (it can, when the same typed phrase is used again and again).
// (old = true makes a link in the first format, for tests.)
export async function encodeBattle(L, chars, old = false) {
  let packed = null;
  if (!old) {
    try {
      const s = 'b' + toB64(pack(L, chars)), want = sanitize(JSON.parse(JSON.stringify(L)), chars);
      if (want && same(sanitize(unpack(fromB64(s.slice(1)), chars), chars), want)) packed = s;
    } catch (e) { /* the old format holds anything */ }
  }
  const first = await encodeOld(L);
  return packed && packed.length <= first.length ? packed : first;
}
export async function decodeBattle(s, chars) {
  try {
    let bytes = fromB64(s.slice(1));
    if (s[0] === 'b') return sanitize(unpack(bytes, chars), chars);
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
export const newId = () => Array.from({ length: 8 }, () => IDS[Math.floor(Math.random() * 32)]).join('');
// What to send: the newest verse keeps its presses, and so does the answer to the verse before it. Older takes are
// only scores by now, and an older verse no longer needs its flip, because nothing plays it again.
export function forSending(L) {
  const n = L.t.length, live = (i) => i === n - 1 || (i === n - 2 && !L.t[n - 1].b);
  const presses = (a) => a.map((v, i) => (i % 2 ? pressMs(v) : v));
  return { ...L, t: L.t.map((t, i) => ({ ...t, f: live(i) ? t.f : BLANK, a: i === n - 1 && !t.b ? presses(t.a) : [t.a[0]], ...(t.b ? { b: live(i) ? presses(t.b) : [t.b[0]] } : {}) })) };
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
