// Say It Back, freestyle battle: the page. Two MCs trade verses. Whoever's verse it is writes a phrase, chops it
// into a two-bar flip, and raps the flip back for a score (best of three takes). Then the other one gets a single
// take at the same flip and has to score higher.
//
// Writing a flip uses the pad board and loop of freestyle mode (../freestyle.js). Rapping one back uses the three
// mouth buttons of the call-and-response game: each press speaks the next syllable, and the button has to match the
// syllable's mouth shape. All timing is reckoned in heard time: the audio clock, less the device's output delay,
// less the calibrated offset.
import { LANES, WINDOWS, CUTS, rechart } from '../engine.js';
import { initFreestyle } from '../freestyle.js';
import { createAudio } from './audio.js';
import { clipOf, clipFor, clipsFor, layOut, giveWay } from '../clips.js';
import { CHARS } from './chars.js';
import { LOOP, MIN_HITS, STRAY, rng, notesOf, heat, tally, judgeNote, judgePresses, cpuTake, makeFlip, plainFlip, rankOf } from './brain.js';
import { encodeBattle, decodeBattle, cleanName, flipToText, textToFlip, newId, forSending, outcome, records, remember, pressMs, LINK_VERSION } from './friend.js';

const Q = new URLSearchParams(location.search);
const VENDOR = Q.get('vendor'); // tests point this at local copies of the two speech libraries
const SPEECH = {
  kokoroUrl: VENDOR ? VENDOR + 'kokoro-js/dist/kokoro.web.js' : 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js',
  phonemizerUrl: VENDOR ? VENDOR + 'phonemizer/dist/phonemizer.js' : 'https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js',
  voiceBase: VENDOR ? `${VENDOR}kokoro-js/voices/` : 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/',
  model: 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped', speed: 0.85,
};
const COARSE = matchMedia('(pointer: coarse)').matches;
const KEYS = { a: 0, j: 0, ArrowLeft: 0, s: 1, k: 1, ArrowDown: 1, d: 2, l: 2, ArrowRight: 2 };
const TAKES = 3;
const ABORT = Symbol('left the battle');
const POP = { tight: 'TIGHT!', good: 'GOOD', loose: 'LOOSE', wrong: 'WRONG MOUTH', miss: 'MISS', stray: 'OOPS' };

const stubs = {};
const $ = (id) => document.getElementById(id) || (stubs[id] ||= document.createElement('div')); // freestyle.js asks for a few controls this page does not have
const A = createAudio();
const random = rng(Q.has('seed') ? +Q.get('seed') : (Date.now() ^ (Math.random() * 2 ** 31)) >>> 0);
const pick = (arr) => arr[Math.floor(random() * arr.length)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const G = { me: null, opp: null, verses: 4, verse: 0, wins: [0, 0], rows: [], gen: 0, line: null, run: null, calib: null, bank: {}, used: {}, says: [], abort: null, lastLog: null, loopSig: '', flipHits: 0 };
const offset = () => +$('offset').value / 1000;
const tempo = () => +$('bpm').value; // a battle with a friend sets this once and locks it, so both raps are judged at one speed
const rivalName = () => (G.friend ? G.friend.them : G.opp.name);
const heardNow = (perfMs) => A.audibleTime(perfMs) - offset();
const phase = () => document.body.dataset.phase;
const setPhase = (p) => { document.body.dataset.phase = p; };
const show = (s) => { document.body.dataset.screen = s; };
const mc = (who) => $(who === 'me' ? 'mcMe' : 'mcOpp');
const charOf = (who) => (who === 'me' ? G.me : G.opp);

// ---------- waiting, and leaving ----------
// Everything the battle waits for goes through these, so leaving the battle can stop it wherever it is.
const wait = (ms) => new Promise((res, rej) => { const g = G.gen; setTimeout(() => (g === G.gen ? res() : rej(ABORT)), ms); });
const until = (setup) => new Promise((res, rej) => { const g = G.gen; G.abort = () => rej(ABORT); setup((v) => (g === G.gen ? res(v) : rej(ABORT))); });
function leave() {
  G.gen++;
  if (G.run) endRun(false);
  free.stopBeat();
  const a = G.abort; G.abort = null; if (a) a();
  G.says = []; setPhase('');
}

// ---------- the MCs on the stage ----------
function mount(el, c) { el.innerHTML = c.svg; }
function mouth(who, lane, dur = 0.15) {
  const svg = mc(who).querySelector('.char'); if (!svg) return;
  svg.dataset.m = lane; clearTimeout(svg._t); svg._t = setTimeout(() => { svg.dataset.m = 'r'; }, Math.max(100, Math.min(280, dur * 1000)));
  svg.classList.remove('say'); void svg.getBoundingClientRect(); svg.classList.add('say');
}
function bubble(who, text) { const b = $(who === 'me' ? 'bubMe' : 'bubOpp'); b.classList.remove('t'); b.querySelector('.btext').textContent = text || ''; }
const trails = { me: [], opp: [] };
function trailMode(who) { const b = $(who === 'me' ? 'bubMe' : 'bubOpp'); b.classList.add('t'); trails[who] = []; b.querySelector('.trail').innerHTML = ''; if (who === 'me') free.F.trail = []; }
function trailPush(who, label, lane) {
  const t = trails[who]; t.push({ label, lane }); if (t.length > 7) t.shift();
  $(who === 'me' ? 'ftrail' : 'otrail').innerHTML = t.map((x) => `<span class="l${x.lane}">${esc(x.label)}</span>`).join(' ');
}
function spotlight(who) { for (const w of ['me', 'opp']) { mc(w).classList.toggle('on', w === who); mc(w).classList.toggle('off', w !== who); } }
function pose(who, p) { const el = mc(who); el.classList.remove('win', 'lose'); if (p) el.classList.add(p); }
function flinch(who) { const el = mc(who); el.classList.remove('flinch'); void el.offsetWidth; el.classList.add('flinch'); }
function showPct(who, pct) { mc(who).querySelector('.pct').textContent = pct == null ? '' : pct + '%'; }
function banner(text) { const b = $('banner'); if (b.textContent === text) return; b.textContent = text; b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
function pop(who, cls) {
  const el = document.createElement('div'); el.className = `pop ${who} ${cls}`; el.textContent = POP[cls] || cls;
  el.style.top = 26 + Math.round(random() * 14) + '%';
  $('pops').appendChild(el); setTimeout(() => el.remove(), 600);
}
const flames = (n, of = 4) => Array.from({ length: of }, (_, i) => `<i class="flame${i < n ? ' on' : ''}"></i>`).join('');
function drawPips() {
  $('verseLabel').textContent = `VERSE ${Math.min(G.verse + 1, G.verses)}/${G.verses}`;
  $('pips').innerHTML = Array.from({ length: G.verses }, (_, i) => { const r = G.rows[i]; return `<i class="pip${r ? (r.winner < 0 ? ' wd' : ' w' + r.winner) : i === G.verse ? ' now' : ''}"></i>`; }).join('');
}

// ---------- phrases ----------
async function loadBank(c) {
  if (G.bank[c.id]) return G.bank[c.id];
  const j = await (await fetch(`phrases/${c.id}.json`)).json();
  await Promise.all(j.lines.map(async (l) => {
    const pcm = new Int16Array(await (await fetch('phrases/' + l.wav)).arrayBuffer(), 44);
    l.wave = Float32Array.from(pcm, (v) => v / 32768); l.sr = j.sr; l.owner = c.id;
  }));
  return (G.bank[c.id] = j.lines);
}
// Building speech runs in a worker where the browser has module workers, and on the page otherwise.
let worker = null, jobId = 0;
function buildVia(cfg, onStatus, onLine) {
  const inline = async () => (await import('../builder.js')).buildSong(cfg, onStatus, onLine);
  if (Q.get('worker') === '0') return inline();
  return new Promise((resolve, reject) => {
    let started = false;
    try { worker = worker || new Worker(new URL('../worker.js', import.meta.url), { type: 'module' }); } catch (e) { resolve(inline()); return; }
    const id = ++jobId;
    worker.onmessage = (e) => {
      const m = e.data; if (m.id !== id) return; started = true;
      if (m.type === 'status') onStatus(m.text); else if (m.type === 'line') onLine(m.line, m.i, m.n, m.total); else if (m.type === 'done') resolve(m.n); else if (m.type === 'error') reject(new Error(m.message));
    };
    worker.onerror = (e) => { worker = null; if (started) reject(new Error(e.message || 'the speech worker stopped')); else resolve(inline()); };
    worker.postMessage({ id, cfg });
  });
}
// The speech model is a large download, so the page asks first, once on each device.
const ttsOk = () => { try { return localStorage.getItem('sayitback.tts') === 'yes'; } catch (e) { return false; } };
function askTts(why) {
  if (ttsOk()) return Promise.resolve(true);
  return new Promise((res) => {
    $('ttsWhy').textContent = why; $('ttsAsk').hidden = false;
    const done = (yes) => { $('ttsAsk').hidden = true; if (yes) { try { localStorage.setItem('sayitback.tts', 'yes'); } catch (e) { /* private mode: it will ask again */ } } res(yes); };
    $('ttsYes').onclick = () => done(true); $('ttsNo').onclick = () => done(false);
  });
}
// Phrases you have typed are kept on this device, so a phone does not have to build them twice.
function idb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open('sayitback', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('songs');
    o.onerror = () => rej(o.error);
    o.onsuccess = () => { const tx = o.result.transaction('songs', mode), rq = fn(tx.objectStore('songs')); tx.oncomplete = () => { o.result.close(); res(rq.result); }; tx.onerror = () => { o.result.close(); rej(tx.error); }; };
  });
}
let mine = [];
const loadMine = () => idb('readonly', (st) => st.get('battle')).then((v) => { mine = ((v && v.lines) || []).filter((l) => l.v === CUTS); }).catch(() => {}); // phrases cut by an older version are dropped: their syllables start late
function keepMine(line) {
  mine = [line, ...mine.filter((l) => l.text !== line.text)].slice(0, 6);
  idb('readwrite', (st) => st.put({ lines: mine.map(({ buffer, clips, ...l }) => l) }, 'battle')).catch(() => {});
}
async function speakTyped(text) {
  let line = null, parts = 1;
  await buildVia({ text: text.replace(/\s+/g, ' '), voice: G.me.voice, bpm: tempo(), maxLines: 1, ...SPEECH }, (t) => { $('wstatus').textContent = t; }, (l, i, n, total) => { line = l; parts = total; });
  if (!line) throw new Error('nothing to say');
  line.owner = G.me.id;
  if (parts > 1) $('wstatus').textContent = `That was long, so the verse is the first part: "${line.text}"`;
  keepMine(line);
  return line;
}

// ---------- sound: voices ----------
// Whoever repeats a phrase recorded in somebody else's voice is pitched away from the original.
function detuneFor(who, line) {
  const c = charOf(who), owner = CHARS.find((x) => x.id === line.owner);
  if (!owner || owner.id === c.id) return 0;
  if (Math.sign(owner.pitch) !== Math.sign(c.pitch)) return Math.round(c.pitch * 0.75);
  const d = c.pitch - owner.pitch; return Math.abs(d) < 150 ? 150 * (d < 0 ? -1 : 1) : d;
}
const clip = (line, k, room) => clipFor(A.ctx, line, k, room);
// Schedule a performance of some notes: each item is { note, vowel time, lane shown, extra detune }. A piece is
// started early by its own consonant so its vowel arrives on time, and gives way to the next piece.
function scheduleVoice(bus, line, items, who, detune) {
  items = items.slice().sort((a, b) => a.t - b.t);
  const rate = (x) => 2 ** ((detune + (x.det || 0)) / 1200), C = clipsFor(A.ctx, line, items.map((x) => x.note.k), items.map((x) => x.t), (i) => rate(items[i]));
  const lay = layOut(C, items.map((x) => x.t), (i) => rate(items[i]));
  items.forEach((x, k) => {
    const { at, off, dur } = lay[k];
    if (dur > 0.02) A.playSlice(bus, C[k].buffer, at, off, dur, 1, detune + (x.det || 0));
    G.says.push({ t: x.t, who, lane: x.lane ?? x.note.lane, label: x.note.label, dur, i: x.i });
  });
}
function speak(line, k, detune) { // a syllable the player triggers: the whole piece, at once, consonant first
  const c = clipOf(A.ctx, line, k, true), run = G.run, now = A.ctx.currentTime, rate = 2 ** (detune / 1200);
  if (run.voice) A.choke(run.voice, giveWay(now, run.voice.vowel, now + c.lead / rate) - 0.012); // the syllable before keeps a moment of its vowel
  run.voice = A.playSlice(run.bus, c.buffer, now, 0, c.dur / rate, 1.1, detune); run.voice.vowel = now + c.lead / rate;
}

// ---------- a run: count in, an optional clean listen, then somebody's take ----------
// o: { notes, line, performer: 'me' | 'opp' | null, listen: who says it clean first (or null), cpu: outcomes for a
//      rival's take, title, countBeats, reveal: notes appear as they are first said }
function performRun(o) {
  return new Promise((resolve, reject) => {
    A.ensure(); A.ctx.resume();
    const beat = 60 / tempo(), step = beat / 4, bar = beat * 4, bus = A.ctx.createGain();
    bus.connect(A.master);
    const drums = (from, steps, quiet, first = 0) => { for (let n = 0; n < steps; n++) A.drumStep(bus, G.opp.beat, first + n, from + n * step, step, quiet); };
    const count = o.countBeats ?? 4, segs = [];
    let t = A.ctx.currentTime + 0.3;
    const t0 = t - (4 - count) * beat; // where the bar line before the count would be, for the bounce
    segs.push({ kind: 'count', start: t, end: t + count * beat });
    drums(t, count * 4, true, 16 - count * 4);
    for (let b = 0; b < count; b++) A.tone(bus, t + b * beat, b === count - 1 ? 1600 : 1100, 0.06, 0.28);
    t += count * beat;
    G.says = [];
    if (o.listen) {
      segs.push({ kind: 'listen', start: t, end: t + 2 * bar });
      drums(t, 32, false);
      scheduleVoice(bus, o.line, o.notes.map((n, i) => ({ note: n, i, t: t + n.step * step })), o.listen, detuneFor(o.listen, o.line));
      t += 2 * bar;
    }
    let resp = null;
    if (o.performer) {
      resp = { kind: 'resp', start: t, end: t + 2 * bar, notes: o.notes.map((n) => ({ ...n, time: t + n.step * step, state: null, delta: null, points: 0 })) };
      segs.push(resp); drums(t, 32, true);
      if (o.performer === 'opp') {
        const items = [];
        o.cpu.forEach((c, i) => { if (!c.miss) items.push({ note: o.notes[i], i, t: resp.notes[i].time + c.err / 1000, lane: c.lane, det: c.state === 'wrong' ? -500 : 0 }); });
        scheduleVoice(bus, o.line, items, 'opp', detuneFor('opp', o.line));
        // a note they miss altogether would be a hole in the rap with nothing to say why: mark it with a low blip
        o.cpu.forEach((c, i) => { if (c.miss) A.tone(bus, resp.notes[i].time, 165, 0.1, 0.2, 'triangle'); });
      }
      t += 2 * bar;
    }
    A.kick(bus, t); A.noise(bus, t, 0.5, 5000, 0.2);
    segs.push({ kind: 'out', start: t, end: t + beat * 1.5 });
    G.says.sort((a, b) => a.t - b.t);
    G.run = { ...o, bus, segs, resp, step, beat, bar, t0, cur: -1, strays: o.strays || 0, presses: [], voice: null, offset: offset(), resolve, reject, gen: G.gen };
    setPhase(o.performer === 'me' ? 'run' : 'watch');
    drawChart(o.notes, !!o.reveal); $('score').textContent = ''; $('msg').textContent = o.msg || '';
  });
}
function endRun(finished) {
  const r = G.run; if (!r) return;
  G.run = null;
  r.bus.gain.setTargetAtTime(0, A.ctx.currentTime, 0.03); setTimeout(() => r.bus.disconnect(), 400);
  if (!finished) { r.reject(ABORT); return; }
  const result = r.resp ? { ...tally(r.resp.notes, r.strays), presses: r.presses, notes: r.resp.notes.map(({ state, delta, points, step, lane }) => ({ state, delta, points, step, lane })) } : null;
  if (result && G.friend && r.performer === 'me') { const j = judgePresses(r.notes, r.presses, r.step * 1000); Object.assign(result, tally(j.results, j.strays)); } // from the presses as the link will hold them, so both devices get the same number
  r.resolve(result);
}
function setNote(i, j) { // record a judgement on note i of the take, and show it
  const r = G.run, n = r.resp.notes[i]; Object.assign(n, j);
  const el = noteEls[i]; if (el) el.classList.add(j.state, 'done');
}
function tick(tp, lane, cls) {
  const r = G.run, pos = (tp - r.resp.start) / r.step; if (pos < 0 || pos >= LOOP) return;
  const el = document.createElement('div'); el.className = 'tk ' + cls;
  el.style.left = ((pos % 16) / 16) * 100 + '%'; el.style.top = (lane / 3) * 100 + '%';
  $('chart').children[Math.floor(pos / 16)]?.appendChild(el);
}
function press(lane, perfMs) {
  const pad = $('pads').children[lane];
  if (pad) { pad.classList.add('down'); setTimeout(() => pad.classList.remove('down'), 90); }
  if (!A.ctx) return;
  if (G.calib) { calibTap(A.audibleTime(perfMs)); return; }
  const r = G.run; if (!r || r.performer !== 'me') return;
  const tp = A.audibleTime(perfMs) - r.offset, seg = r.resp;
  if (tp < seg.start - 0.25 || tp >= seg.end + 0.05) return;
  r.presses.push(pressMs((tp - seg.start) * 1000), lane); // kept, to the 4 ms a link holds, so a friend's browser can play the take back
  let best = -1, bd = 1e9;
  seg.notes.forEach((n, k) => { if (n.state) return; const d = Math.abs(tp - n.time); if (d < bd) { bd = d; best = k; } });
  let k, cls;
  if (best >= 0 && bd <= WINDOWS[WINDOWS.length - 1].ms / 1000) {
    k = best;
    for (let j = 0; j < k; j++) if (!seg.notes[j].state) setNote(j, { state: 'miss', points: 0 });
    const j = judgeNote((tp - seg.notes[k].time) * 1000, seg.notes[k].lane === lane); setNote(k, j); cls = j.state;
  } else { // a press that matches nothing stutters the next syllable and costs points
    k = seg.notes.findIndex((n) => !n.state); if (k < 0) k = seg.notes.length - 1;
    cls = 'stray'; r.strays++;
  }
  const n = seg.notes[k];
  speak(r.line, n.k, (n.lane === lane ? 0 : -500) + detuneFor('me', r.line));
  mouth('me', lane); trailPush('me', n.label, lane); pop('me', cls); tick(tp, lane, cls);
  if (cls === 'wrong' || cls === 'stray') flinch('me');
}
function runFrame(now) {
  const r = G.run, idx = r.segs.findIndex((s) => now < s.end);
  if (idx < 0) { endRun(true); return; }
  const seg = r.segs[idx];
  if (idx !== r.cur) {
    r.cur = idx;
    if (seg.kind === 'count') banner(r.title || 'GET READY');
    if (seg.kind === 'listen') { banner(r.listenTitle || 'LISTEN'); spotlight(r.listen); trailMode(r.listen); }
    if (seg.kind === 'resp') { banner(r.goTitle || r.title || 'GO!'); spotlight(r.performer); trailMode(r.performer); bubble(r.performer === 'me' ? 'opp' : 'me', ''); }
  }
  const bars = $('chart').children, live = seg.kind === 'listen' || seg.kind === 'resp' ? Math.min(1, Math.floor((now - seg.start) / r.step / 16)) : -1;
  for (let b = 0; b < bars.length; b++) {
    bars[b].classList.toggle('live', b === live);
    if (b === live) bars[b].querySelector('.head').style.left = Math.max(0, Math.min(100, (((now - seg.start) / r.step - 16 * b) / 16) * 100)) + '%';
  }
  if (r.resp && now >= r.resp.start - 0.3) {
    const late = WINDOWS[WINDOWS.length - 1].ms / 1000;
    r.resp.notes.forEach((n, i) => {
      if (n.state) return;
      if (r.performer === 'opp') { const c = r.cpu[i]; if (now >= n.time + (c.miss ? late : c.err / 1000)) { setNote(i, { state: c.state, delta: c.delta, points: c.points }); if (c.miss) { pop('opp', 'miss'); flinch('opp'); } else { tick(n.time + c.err / 1000, c.lane, c.state); pop('opp', c.state); } } }
      else if (now > n.time + late) { setNote(i, { state: 'miss', points: 0 }); pop('me', 'miss'); }
    });
    const s = tally(r.resp.notes, r.strays);
    $('score').textContent = `${s.pct}%`;
  }
}

// ---------- the chart: two bars, three rows of mouths ----------
let noteEls = [];
function drawChart(notes, hidden) {
  const chart = $('chart'); chart.innerHTML = ''; noteEls = [];
  for (let b = 0; b < 2; b++) {
    const bar = document.createElement('div'); bar.className = 'cbar';
    let h = '';
    for (let l = 0; l < 3; l++) h += `<div class="ln l${l}" style="top:${(l / 3) * 100}%"></div>`;
    for (let q = 1; q < 16; q++) if (q % 2 === 0) h += `<div class="bl${q % 4 ? '' : ' b'}" style="left:${(q / 16) * 100}%"></div>`;
    bar.innerHTML = h; chart.appendChild(bar);
  }
  notes.forEach((n, i) => {
    const el = document.createElement('div'), s = n.step % 16;
    let room = 16 - s; // a note may spread right until the next note in its row, three columns at most
    for (let j = i + 1; j < notes.length && notes[j].step < (Math.floor(n.step / 16) + 1) * 16; j++) if (notes[j].lane === n.lane) { room = notes[j].step - n.step; break; }
    el.className = `note l${n.lane}` + (hidden ? ' hid' : ''); el.textContent = n.label;
    el.style.left = (s / 16) * 100 + '%'; el.style.top = (n.lane / 3) * 100 + '%'; el.style.width = `calc(${(Math.min(room, 3) / 16) * 100}% - 2px)`;
    chart.children[Math.floor(n.step / 16)].appendChild(el); noteEls.push(el);
  });
  for (const bar of chart.children) { const hd = document.createElement('div'); hd.className = 'head'; bar.appendChild(hd); }
}

// ---------- the loop that keeps the stage moving ----------
function ui() {
  requestAnimationFrame(ui);
  if (!A.ctx || document.body.dataset.screen !== 'battle') return;
  const now = heardNow();
  if (G.run) runFrame(now);
  // mouths and words, at the moment each syllable is heard
  while (G.says.length && G.says[0].t <= now) {
    const s = G.says.shift(); if (s.t < now - 0.5) continue;
    mouth(s.who, s.lane, s.dur);
    if (s.label != null) trailPush(s.who, s.label, s.lane);
    if (G.run && s.i != null && noteEls[s.i]) { const el = noteEls[s.i]; el.classList.remove('hid'); if (G.run.segs[G.run.cur]?.kind === 'listen') { el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 140); } }
  }
  let clock = null;
  if (G.run) clock = { t0: G.run.t0, beat: G.run.beat };
  else if (free.F.beat) clock = { t0: free.F.beat.t0, beat: free.F.beat.step * 4 };
  if (phase() === 'flip') flipFrame();
  const ph = clock ? (((now - clock.t0) / clock.beat) % 1 + 1) % 1 : 1;
  $('stage').style.setProperty('--bob', clock ? Math.exp(-ph * 5).toFixed(3) : '0');
}

// ---------- writing a flip ----------
function flipFrame() {
  const F = free.F, log = F.log;
  if (F.trail.length > 6) F.trail.splice(0, F.trail.length - 6); // the bubble holds a few words, not the fourteen the practice room shows
  if (log.length && log[log.length - 1] !== G.lastLog) { // pads that have just been scheduled: open the mouth when each is heard
    let i = log.length - 1; while (i > 0 && log[i - 1] !== G.lastLog) i--;
    for (; i < log.length; i++) { const e = log[i], p = G.line.pieces[e.k]; if (p) { G.says.push({ t: e.vowel, who: 'me', lane: p.lane, dur: p.t1 - p.tv }); } }
    G.says.sort((a, b) => a.t - b.t); G.lastLog = log[log.length - 1];
  }
  const sig = F.loop.map((e) => (e ? e.k : '.')).join(',');
  if (sig !== G.loopSig) {
    G.loopSig = sig;
    const notes = notesOf(F.loop, G.line); G.flipHits = notes.length;
    $('heat').innerHTML = flames(notes.length ? 1 + Math.round(heat(notes) * 3) : 0);
    $('flock').disabled = notes.length < MIN_HITS;
    $('fhint').textContent = notes.length < MIN_HITS ? `Tap the pads over the beat to write your flip. It needs ${MIN_HITS} syllables or more; tap a square to rub one out.` : 'More flames, harder to rap back, for both of you. Lock it in when you like it.';
  }
}
const free = initFreestyle({ $, song: () => ({ lines: G.line ? [G.line] : [] }), ctx: () => A.ctx, master: () => A.master, ensureAudio: () => { A.ensure(); if (G.line) A.bufferOf(G.line); },
  audibleTime: (p) => A.audibleTime(p), playSlice: A.playSlice, clip, kick: A.kick, snare: A.snare, noise: A.noise, bass: A.bass, escapeHtml: esc,
  drums: (bus, n, t, step) => A.drumStep(bus, (G.opp || CHARS[0]).beat, n, t, step, true),
  offset, busy: () => !!(G.run || G.calib) || phase() !== 'flip', stopGame: () => {}, coarse: COARSE });
function setLine(line) {
  G.line = line; rechart(line, tempo());
  if (A.ctx) A.bufferOf(line);
  free.onSong(); free.setBank(0); free.redraw(); G.loopSig = ''; G.lastLog = free.F.log[free.F.log.length - 1] || null;
}

// ---------- the phases of a verse ----------
async function writePhase() {
  setPhase('write'); spotlight('me'); banner('YOUR VERSE'); bubble('me', 'What is the phrase?'); bubble('opp', '');
  const bank = G.bank[G.me.id], left = bank.filter((l) => !G.used.me.includes(l.text));
  $('wlabel').textContent = `or grab one of ${G.me.name}'s`;
  $('wstatus').textContent = 'Typing your own needs a 92 MB speech model; the page asks before fetching it. Nothing you type leaves the page.';
  $('wtext').value = ''; $('wbuild').disabled = false;
  const chips = [...mine.map((l) => ({ l, mine: true })), ...(left.length ? left : bank).map((l) => ({ l }))];
  $('wchips').innerHTML = chips.map((c, i) => `<button class="wchip${c.mine ? ' mine' : ''}" data-i="${i}">${esc(c.l.text)}</button>`).join('');
  const line = await until((done) => {
    $('wchips').onclick = (e) => { const b = e.target.closest('.wchip'); if (b) { A.ensure(); A.sfx.blip(); done(chips[+b.dataset.i].l); } };
    $('wform').onsubmit = async (e) => {
      e.preventDefault();
      const text = $('wtext').value.trim(); if (!text || $('wbuild').disabled) return;
      if (!(await askTts('To say a phrase you have typed, the page has to download a voice.'))) { $('wstatus').textContent = 'No download, then. The ready-made phrases below need none.'; return; }
      A.ensure(); $('wbuild').disabled = true; bubble('me', 'Hang on, finding my voice…');
      try { done(await speakTyped(text)); } catch (err) { console.error(err); $('wstatus').textContent = 'Could not speak that: ' + err.message; bubble('me', 'What is the phrase?'); }
      $('wbuild').disabled = false;
    };
  });
  $('wtext').blur(); G.used.me.push(line.text);
  return line;
}
async function flipPhase(line) {
  setLine(line); setPhase('flip'); banner('FLIP IT'); spotlight('me'); trailMode('me');
  if (!free.F.active) free.setActive(true);
  free.F.rec = true; free.startBeat();
  await until((done) => { $('flock').onclick = () => { if (G.flipHits >= MIN_HITS) done(); }; });
  free.stopBeat(); A.sfx.ding();
  return notesOf(free.F.loop, line);
}
function choice(html, buttons) {
  setPhase('choice'); $('cmsg').innerHTML = html;
  $('cbtns').innerHTML = buttons.map((b, i) => `<button class="btn${i === 0 ? ' go' : ''}" data-i="${i}">${esc(b)}</button>`).join('');
  return until((done) => { $('cbtns').onclick = (e) => { const b = e.target.closest('button'); if (b) { A.sfx.blip(); done(+b.dataset.i); } }; });
}
async function myTakes(notes, line) {
  let best = null;
  for (let t = 1; t <= TAKES; t++) {
    const r = await performRun({ notes, line, performer: 'me', listen: t === 1 ? 'me' : null, title: `TAKE ${t} OF ${TAKES}`, listenTitle: 'LISTEN', goTitle: 'RAP IT BACK!', msg: 'Press the mouth that matches each syllable, in time.' });
    if (!best || r.pct > best.pct) best = r;
    showPct('me', best.pct); banner(rankOf(r.pct)); A.sfx[r.pct >= 55 ? 'cheer' : 'aww'](0.18);
    if (t === TAKES) { await wait(1100); break; }
    const again = await choice(`<big>${r.pct}%</big>Take ${t}: ${r.tight} tight, ${r.good + r.loose} near, ${r.wrong} wrong mouth, ${r.miss} missed${r.strays ? `, ${r.strays} stray (−${STRAY} each)` : ''}.${t > 1 ? ` Your best is ${best.pct}%.` : ''}`, [`Keep ${best.pct}%`, `Go again (${TAKES - t} left)`]);
    if (again === 0) break;
  }
  return best;
}
async function rivalTake(notes, line, title, msg) {
  const r = await performRun({ notes, line, performer: 'opp', cpu: cpuTake(notes, G.opp.skill, random), title, goTitle: title, countBeats: 2, msg });
  return r;
}
async function rivalAnswers(notes, line) {
  bubble('opp', pick(['My turn.', 'Watch this.', 'Easy.'])); bubble('me', ''); spotlight('opp'); setPhase('watch'); drawChart(notes); await wait(900);
  const r = await rivalTake(notes, line, `${rivalName().toUpperCase()} ANSWERS`, `${rivalName()} gets one take at your flip.`);
  showPct('opp', r.pct);
  return r;
}
async function rivalVerse() {
  const bank = G.bank[G.opp.id], left = bank.filter((l) => !G.used.opp.includes(l.text)), line = pick(left.length ? left : bank);
  G.used.opp.push(line.text); G.line = line; rechart(line, tempo()); A.ensure(); A.ctx.resume();
  setPhase('watch'); spotlight('opp'); banner(`${G.opp.name.toUpperCase()}'S VERSE`); bubble('me', ''); bubble('opp', G.opp.say.write); $('chart').innerHTML = ''; $('msg').textContent = ''; $('score').textContent = '';
  await wait(1100);
  await sayStraight(line); // they say the phrase straight, once
  // then the flip, said clean while its notes appear
  const notes = notesOf(makeFlip(line, G.opp.style, random), line);
  await performRun({ notes, line, performer: null, listen: 'opp', reveal: true, title: 'HERE COMES THE FLIP', listenTitle: `${G.opp.name.toUpperCase()} FLIPS IT`, countBeats: 2, msg: `Heat ${1 + Math.round(heat(notes) * 3)} of 4. Watch which mouth each syllable takes.` });
  // their takes, up to three, until they like one
  let best = null;
  for (let t = 1; t <= TAKES; t++) {
    const r = await rivalTake(notes, line, `${G.opp.name.toUpperCase()}: TAKE ${t}`, `${G.opp.name} is setting the score you have to beat.`);
    if (!best || r.pct > best.pct) best = r;
    showPct('opp', best.pct);
    if (best.pct >= G.opp.skill.happy || t === TAKES) break;
    bubble('opp', pick(['Again!', 'One more.', 'I can do better.'])); await wait(900);
  }
  bubble('opp', `Beat ${best.pct}%.`); await wait(900);
  // and the player gets one take at it
  bubble('opp', '');
  const mineR = await performRun({ notes, line, performer: 'me', title: 'YOUR ANSWER: ONE TAKE', goTitle: 'RAP IT BACK!', msg: `One take. Beat ${best.pct}%.` });
  showPct('me', mineR.pct);
  return { line, notes, mine: mineR, theirs: best };
}
async function verdict(author, line, mineR, theirs) {
  setPhase('choice'); $('cmsg').innerHTML = '<big>…</big>'; $('cbtns').innerHTML = ''; banner('AND THE VERSE GOES TO');
  spotlight(null); A.sfx.roll(0.9); await wait(1000);
  const winner = mineR.pct > theirs.pct ? 0 : theirs.pct > mineR.pct ? 1 : -1;
  if (winner >= 0) G.wins[winner]++;
  G.rows.push({ author, text: line.text, mine: mineR.pct, theirs: theirs.pct, winner });
  pose('me', winner === 0 ? 'win' : winner === 1 ? 'lose' : null); pose('opp', winner === 1 ? 'win' : winner === 0 ? 'lose' : null);
  banner(winner === 0 ? 'YOU TAKE IT!' : winner === 1 ? `${rivalName().toUpperCase()} TAKES IT!` : 'DEAD HEAT!');
  bubble('opp', winner === 1 ? G.opp.say.win : winner === 0 ? G.opp.say.lose : G.opp.say.nice); bubble('me', '');
  if (winner === 0) { A.sfx.fanfare(); A.sfx.cheer(); } else if (winner === 1) A.sfx.aww(); else A.sfx.ding();
  drawPips();
  const last = G.verse + 1 >= G.verses;
  await choice(`<div class="duel"><span class="${winner === 0 ? 'w' : ''}"><small>YOU</small>${mineR.pct}%</span>vs<span class="${winner === 1 ? 'w' : ''}"><small>${esc(rivalName().toUpperCase())}</small>${theirs.pct}%</span></div>${winner < 0 ? 'Nobody takes this one.' : author === (winner === 0 ? 'me' : 'opp') ? 'The writer held their own verse.' : 'Stolen on the answer!'}`, [G.friend ? 'Go on' : last ? 'See who won' : 'Next verse']);
  pose('me', null); pose('opp', null); showPct('me', null); showPct('opp', null);
}

// ---------- a battle ----------
function dressStage() { // the two MCs on the rival's home stage
  const root = document.documentElement.style;
  root.setProperty('--me', G.me.color); root.setProperty('--opp', G.opp.color);
  $('stage').style.setProperty('--stageA', G.opp.color2); $('stage').style.setProperty('--stageB', `color-mix(in srgb, ${G.opp.color2} 78%, #fff)`); $('stage').style.setProperty('--floor', G.opp.color);
  for (const who of ['me', 'opp']) { const el = mc(who); mount(el.querySelector('.figure'), charOf(who)); el.querySelector('.nm').textContent = who === 'me' ? 'YOU' : rivalName().toUpperCase(); showPct(who, null); pose(who, null); trailMode(who); }
  show('battle'); drawPips(); setPhase('watch'); $('chart').innerHTML = ''; $('msg').textContent = ''; $('score').textContent = ''; spotlight('opp'); bubble('me', ''); bubble('opp', '');
}
async function battle() {
  const g = ++G.gen;
  G.friend = null; $('bpm').disabled = false; mc('opp').classList.remove('mystery'); $('vsOpp').classList.remove('mystery');
  G.verse = 0; G.wins = [0, 0]; G.rows = []; G.used = { me: [], opp: [] }; G.says = [];
  try {
    show('vs'); $('vsStatus').textContent = 'Warming up the mics…';
    mount($('vsMe'), G.me); mount($('vsOpp'), G.opp); $('vsNames').textContent = `${G.me.name}  vs  ${G.opp.name}`;
    A.ensure(); A.ctx.resume(); A.sfx.scratch();
    await Promise.all([loadBank(G.me), loadBank(G.opp), loadMine(), wait(1500)]);
    if (g !== G.gen) return;
    dressStage(); banner(`VERSE 1`); bubble('opp', G.opp.say.hello);
    await wait(1700);
    for (G.verse = 0; G.verse < G.verses; G.verse++) {
      drawPips();
      if (G.verse % 2 === 0) {
        const line = await writePhase();
        const notes = await flipPhase(line);
        const mineR = await myTakes(notes, line);
        const theirs = await rivalAnswers(notes, line);
        await verdict('me', line, mineR, theirs);
      } else {
        const v = await rivalVerse();
        await verdict('opp', v.line, v.mine, v.theirs);
      }
    }
    finale();
  } catch (e) { if (e !== ABORT) { console.error(e); throw e; } }
}
function finale() {
  const total = (k) => G.rows.reduce((a, r) => a + r[k], 0);
  let w = G.wins[0] > G.wins[1] ? 0 : G.wins[1] > G.wins[0] ? 1 : total('mine') > total('theirs') ? 0 : total('theirs') > total('mine') ? 1 : -1;
  const tie = G.wins[0] === G.wins[1];
  setPhase(''); show('final');
  $('finalTitle').textContent = w === 0 ? 'YOU WIN!' : w === 1 ? `${rivalName().toUpperCase()} WINS!` : 'DEAD HEAT!';
  mount($('finalFig'), w === 1 ? G.opp : G.me);
  $('finalSay').textContent = `${rivalName()}: “${w === 1 ? G.opp.say.champ : w === 0 ? G.opp.say.beaten : G.opp.say.nice}”` + (tie && w >= 0 ? ` Verses were level at ${G.wins[0]} each, so it went on total score: ${total('mine')} to ${total('theirs')}.` : '');
  $('finalRows').innerHTML = `<tr><th></th><th>Phrase</th><th>You</th><th>${esc(rivalName())}</th></tr>` + G.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.text)}</td><td class="${r.winner === 0 ? 'w' : ''}">${r.mine}%</td><td class="${r.winner === 1 ? 'w' : ''}">${r.theirs}%</td></tr>`).join('');
  if (w === 0) { A.sfx.fanfare(); A.sfx.cheer(0.3); } else if (w === 1) A.sfx.aww(); else A.sfx.ding();
  G.winner = w;
  document.body.dataset.final = G.friend ? (G.friend.send ? 'send' : 'friend') : 'cpu';
  if (G.friend) { const s = [...G.friend.L.s]; if (w >= 0) s[w === 0 ? G.friend.role : 1 - G.friend.role]++; $('finalSay').textContent += ` Battles so far: you ${s[G.friend.role]}, ${rivalName()} ${s[1 - G.friend.role]}.`; }
}

// ---------- friends: a battle passed back and forth as links (friend.js has the link itself) ----------
// G.friend = { L: the battle, role: which player this device is, them: the other one's name, send: true when the
// last thing this device did has not been sent yet }
const charById = (id) => CHARS.find((c) => c.id === id);
const progress = (L) => L.t.length * 2 - (L.t.length && !L.t[L.t.length - 1].b ? 1 : 0); // takes made so far
const linkOf = async (L) => `${location.origin}${location.pathname}${location.search}#b=${await encodeBattle(forSending(L), CHARS)}`;
const typed = {}; // phrases built for a friend's verse, by voice and text
async function lineFor(turn) { // the spoken phrase of a verse: ready-made, saved here, or built now
  const owner = charById(turn.ph.c || turn.ph.o);
  if (turn.ph.c) { const bank = await loadBank(owner); return bank[turn.ph.i % bank.length]; }
  const key = owner.id + '|' + turn.ph.x, have = typed[key] || mine.find((l) => l.text === turn.ph.x && l.owner === owner.id);
  if (have) return have;
  if (!(await askTts('This verse was typed. To hear it, the page has to download a voice.'))) { leave(); show('title'); drawMyBattles(); $('titleNote').textContent = 'That battle is waiting. Open its link again when you are ready to download the voice.'; throw ABORT; }
  banner('ONE MOMENT'); $('msg').textContent = 'Getting the phrase spoken…';
  let line = null;
  await buildVia({ text: turn.ph.x, voice: owner.voice, bpm: tempo(), maxLines: 1, ...SPEECH }, (t) => { $('msg').textContent = t; }, (l) => { line = l; });
  if (!line) throw new Error('the phrase could not be spoken');
  line.owner = owner.id; $('msg').textContent = '';
  return (typed[key] = line);
}
const notesFor = (turn, line) => notesOf(textToFlip(turn.f, line.pieces.length), line);
const replay = (notes, t) => { const j = judgePresses(notes, t.slice(1), 60000 / tempo() / 4); return { cpu: j.results, strays: j.strays }; };
async function sayStraight(line) { // the phrase as it was spoken, once
  bubble('opp', `“${line.text}”`);
  const buf = A.bufferOf(line), last = line.pieces[line.pieces.length - 1], start = A.ctx.currentTime + 0.1;
  A.playSlice(A.master, buf, start, line.pieces[0].t0, last.t1 - line.pieces[0].t0, 1);
  line.pieces.forEach((p) => G.says.push({ t: start + (p.tv - line.pieces[0].t0), who: 'opp', lane: p.lane, dur: p.t1 - p.tv }));
  G.says.sort((a, b) => a.t - b.t);
  await wait((last.t1 - line.pieces[0].t0) * 1000 + 500);
}
async function friendTurn(L, role) {
  const g = ++G.gen, meP = L.p[role], themP = L.p[1 - role], NAME = (themP ? themP.n : 'Your friend'), T = L.t;
  G.friend = { L, role, them: NAME, send: false };
  G.me = charById(meP.c); G.opp = themP ? charById(themP.c) : CHARS.find((c) => c.id !== meP.c);
  G.verses = L.n; G.wins = [0, 0]; G.rows = []; G.used = { me: [], opp: [] }; G.says = [];
  $('bpm').value = L.bpm; $('bpmv').textContent = L.bpm; $('bpm').disabled = true;
  mc('opp').classList.toggle('mystery', !themP);
  const rowOf = (t) => { const a = t.w === role ? t.a[0] : t.b[0], b = t.w === role ? t.b[0] : t.a[0]; return { author: t.w === role ? 'me' : 'opp', mine: a, theirs: b, winner: a > b ? 0 : b > a ? 1 : -1 }; };
  const unseen = (t) => (t.w === role && t.b && t.b.length > 1) || (t.w !== role && !t.b);
  try {
    show('vs'); $('vsStatus').textContent = 'Warming up the mics…';
    mount($('vsMe'), G.me); mount($('vsOpp'), G.opp); $('vsOpp').classList.toggle('mystery', !themP); $('vsNames').textContent = `${meP.n}  vs  ${themP ? NAME : '???'}`;
    A.ensure(); A.ctx.resume(); A.sfx.scratch();
    await Promise.all([loadBank(G.me), loadBank(G.opp), loadMine(), wait(1300)]);
    if (g !== G.gen) return;
    for (const t of T) if (t.b && !unseen(t)) { const r = rowOf(t), line = t.ph.x ? { text: t.ph.x } : (await loadBank(charById(t.ph.c)))[t.ph.i]; G.rows.push({ ...r, text: line.text }); if (r.winner >= 0) G.wins[r.winner]++; }
    G.verse = G.rows.length; dressStage(); banner(T.length ? `${NAME.toUpperCase()} IS BACK` : 'VERSE 1'); if (themP) bubble('opp', G.opp.say.hello);
    await wait(1300);
    // 1. their answer to the verse I wrote last time
    const ans = T.find((t) => t.w === role && t.b && t.b.length > 1);
    if (ans) {
      G.verse = T.indexOf(ans); drawPips();
      const line = await lineFor(ans), notes = notesFor(ans, line);
      G.line = line; rechart(line, tempo());
      setPhase('watch'); spotlight('opp'); banner('YOUR VERSE, THEIR ANSWER'); bubble('me', `“${line.text}”`); bubble('opp', pick(['My turn.', 'Watch this.', 'Easy.'])); drawChart(notes); showPct('me', ans.a[0]);
      await wait(1500);
      const title = `${NAME.toUpperCase()} ANSWERS`;
      const r = await performRun({ notes, line, performer: 'opp', ...replay(notes, ans.b), title, goTitle: title, countBeats: 2, msg: `${NAME}'s one take at your flip. You scored ${ans.a[0]}%.` });
      showPct('opp', r.pct);
      await verdict('me', line, { pct: ans.a[0] }, r);
    }
    // 2. the verse they have written for me
    const last = T[T.length - 1];
    let answered = false;
    if (last && last.w !== role && !last.b) {
      G.verse = T.length - 1; drawPips();
      const line = await lineFor(last), notes = notesFor(last, line);
      G.line = line; rechart(line, tempo());
      setPhase('watch'); spotlight('opp'); banner(`${NAME.toUpperCase()}'S VERSE`); bubble('me', ''); bubble('opp', G.opp.say.write); $('chart').innerHTML = ''; $('msg').textContent = ''; $('score').textContent = '';
      await wait(1100);
      await sayStraight(line);
      await performRun({ notes, line, performer: null, listen: 'opp', reveal: true, title: 'HERE COMES THE FLIP', listenTitle: `${NAME.toUpperCase()} FLIPS IT`, countBeats: 2, msg: `Heat ${1 + Math.round(heat(notes) * 3)} of 4. Watch which mouth each syllable takes.` });
      const title = `${NAME.toUpperCase()}'S BEST TAKE`;
      const best = await performRun({ notes, line, performer: 'opp', ...replay(notes, last.a), title, goTitle: title, countBeats: 2, msg: `This is ${NAME}'s own take, played back press for press.` });
      showPct('opp', best.pct); bubble('opp', `Beat ${best.pct}%.`); await wait(900); bubble('opp', '');
      const mineR = await performRun({ notes, line, performer: 'me', title: 'YOUR ANSWER: ONE TAKE', goTitle: 'RAP IT BACK!', msg: `One take. Beat ${best.pct}%.` });
      showPct('me', mineR.pct);
      last.a[0] = best.pct; last.b = [mineR.pct, ...mineR.presses]; answered = true;
      await verdict('opp', line, mineR, best);
    }
    // 3. either it is over, or it is my verse
    if (T.length >= L.n && T.every((t) => t.b)) {
      G.friend.send = answered;
      if (answered) { L.to = 1 - role; G.friend.link = await linkOf(L); remember(L.id, { role, them: NAME, state: 'sent', link: G.friend.link, done: progress(L) }); history.replaceState(null, '', G.friend.link); }
      else remember(L.id, { role, them: NAME, state: 'done', done: progress(L) });
      finale();
      return;
    }
    G.verse = T.length; drawPips();
    const line = await writePhase(), notes = await flipPhase(line), best = await myTakes(notes, line);
    const bank = G.bank[G.me.id], i = bank.indexOf(line);
    T.push({ w: role, ph: i >= 0 ? { c: G.me.id, i } : { x: line.text, o: line.owner || G.me.id }, k: line.pieces.length, f: flipToText(free.F.loop), a: [best.pct, ...best.presses] });
    L.to = 1 - role;
    await sendScreen(L, role, NAME, themP ? `Your ${best.pct}% is on the table. ${NAME} gets one take to beat it, then writes a verse for you.` : `Your ${best.pct}% is on the table. Whoever opens the link picks an MC, gets one take to beat it, then writes a verse for you.`);
  } catch (e) { if (e !== ABORT) { console.error(e); throw e; } }
}
async function sendScreen(L, role, NAME, text) {
  const link = await linkOf(L);
  G.friend.link = link; remember(L.id, { role, them: NAME, state: 'sent', link, done: progress(L) });
  history.replaceState(null, '', link);
  showLink(link, `SEND IT TO ${NAME.toUpperCase()}`, text);
  A.sfx.ding();
}
function showLink(link, title, text) {
  setPhase(''); show('link');
  $('linkTitle').textContent = title; $('linkText').textContent = text; $('linkUrl').value = link; $('linkNote').textContent = '';
  mount($('linkFig'), G.me || CHARS[0]); $('linkShare').hidden = !navigator.share;
}
async function copyLink() {
  const el = $('linkUrl');
  try { await navigator.clipboard.writeText(el.value); } catch (e) { el.focus(); el.select(); try { document.execCommand('copy'); } catch (err) { /* the field is selected: copy it by hand */ } }
  $('linkNote').textContent = 'Copied. Paste it to your friend.'; A.sfx.blip(1200);
}
function friendNew(name, c) { // start a battle: this device is player 0 and writes verse one
  const L = { v: LINK_VERSION, id: newId(), n: G.verses, bpm: tempo(), to: 0, fw: 0, s: [0, 0], p: [{ n: cleanName(name) || 'A friend', c: c.id }, null], t: [] };
  try { localStorage.setItem('sayitback.name', L.p[0].n); } catch (e) { /* private mode */ }
  return friendTurn(L, 0);
}
function friendRematch() { // from the result screen: a new battle against the same friend, written first by whoever asks
  const old = G.friend.L, role = G.friend.role, o = outcome(old), s = [...old.s];
  if (o && o.winner >= 0) s[o.winner]++;
  return friendTurn({ v: LINK_VERSION, id: newId(), n: old.n, bpm: old.bpm, to: role, fw: role, s, p: old.p, t: [] }, role);
}
// A link has been opened. Whose move is it, and has this device already made it?
let inbox = null;
async function route() {
  if (!location.hash.startsWith('#b=')) return;
  const L = await decodeBattle(location.hash.slice(3), CHARS);
  leave();
  if (!L) { show('title'); $('titleNote').textContent = 'That battle link could not be read. Ask for it again?'; return; }
  const rec = records()[L.id], role = rec ? rec.role : L.to, them = L.p[1 - role];
  if (rec && (rec.role !== L.to || (rec.done || 0) >= progress(L))) { // a link this device sent, or one it has already answered
    G.me = L.p[role] ? charById(L.p[role].c) : G.me || CHARS[0];
    if (rec.state === 'done') { show('title'); $('titleNote').textContent = `That battle with ${rec.them} is finished.`; return; }
    showLink(rec.link || location.href, `WAITING FOR ${String(rec.them || 'your friend').toUpperCase()}`, 'It is their move. This is the link to send them, in case it has not reached them.');
    return;
  }
  remember(L.id, { role, them: them ? them.n : 'A friend', state: 'yours', link: location.href });
  await loadMine();
  const from = L.p[1 - role] || L.p[0], o = outcome(L), needs = L.t.filter((t) => t.ph.x && (t.w !== role ? !t.b : t.b && t.b.length > 1) && !mine.some((l) => l.text === t.ph.x && l.owner === t.ph.o)).length; // typed phrases this device has to build
  inbox = { L, role, needs, from: from.n }; $('inboxNote').textContent = '';
  show('inbox'); mount($('inboxFig'), charById(from.c));
  $('inboxTitle').textContent = !L.p[role] ? `${from.n.toUpperCase()} CHALLENGES YOU!` : o ? `${from.n.toUpperCase()} FINISHED IT` : `${from.n.toUpperCase()} HIT BACK`;
  $('inboxText').textContent = (!L.p[role] ? `A freestyle battle of ${L.n} verses. Watch their verse, try to beat it in one take, then write one of your own and send it back.` : o ? 'Watch their last answer and see who took the battle.' : `Verse ${L.t.length} of ${L.n}. See how they answered yours, then answer theirs.`)
    + (L.s[0] + L.s[1] ? ` Battles so far: ${L.p[0].n} ${L.s[0]}, ${L.p[1] ? L.p[1].n : 'you'} ${L.s[1]}.` : '')
    + (needs && !ttsOk() ? ' Their phrase was typed, so the page will ask to download a voice.' : '');
}
function drawMyBattles() {
  const rows = Object.entries(records()).filter(([, r]) => r.state === 'sent' || r.state === 'yours').sort((a, b) => b[1].at - a[1].at).slice(0, 4);
  $('mybattles').innerHTML = rows.map(([id, r]) => `<div class="mb"><span>vs <b>${esc(r.them || 'a friend')}</b> · ${r.state === 'yours' ? 'your move' : 'waiting for them'}</span><button class="btn sm" data-id="${esc(id)}">${r.state === 'yours' ? 'Play' : 'Link'}</button></div>`).join('');
}

// ---------- calibration: tap along with clicks; the middle of your taps becomes the timing offset ----------
const CAL = { beat: 0.6, lead: 4, count: 12 };
function startCalibration() {
  if (G.run || G.calib) return;
  A.ensure(); A.ctx.resume(); free.stopBeat();
  const bus = A.ctx.createGain(); bus.connect(A.master);
  const t0 = A.ctx.currentTime + 0.5, times = [];
  for (let i = 0; i < CAL.count; i++) { times.push(t0 + i * CAL.beat); A.tone(bus, times[i], i < CAL.lead ? 800 : 1300, 0.06, 0.35); }
  G.calib = { bus, times, taps: [], end: times[CAL.count - 1] + 0.45 };
  $('caldots').innerHTML = times.map((_, i) => `<i class="${i < CAL.lead ? 'lead' : ''}"></i>`).join('');
  $('calmsg').textContent = 'Four clicks to listen, then tap on each of the next eight.';
  $('calib').hidden = true; $('caltap').hidden = false; $('closeSettings').disabled = true;
  requestAnimationFrame(calibFrame);
}
function calibTap(t) {
  const c = G.calib; let best = -1, bd = 0.3;
  c.times.forEach((x, i) => { if (i >= CAL.lead && Math.abs(t - x) < bd) { bd = Math.abs(t - x); best = i; } });
  if (best >= 0) { c.taps.push((t - c.times[best]) * 1000); $('caldots').children[best]?.classList.add('hit'); }
}
function calibFrame() {
  const c = G.calib; if (!c) return;
  const now = A.audibleTime();
  c.times.forEach((x, i) => $('caldots').children[i]?.classList.toggle('on', now >= x && now < x + 0.15));
  if (now < c.end) { requestAnimationFrame(calibFrame); return; }
  const taps = c.taps.slice().sort((a, b) => a - b); c.bus.disconnect(); G.calib = null;
  $('calib').hidden = false; $('caltap').hidden = true; $('closeSettings').disabled = false;
  if (taps.length >= 5) {
    const v = Math.max(-300, Math.min(300, Math.round(taps[Math.floor(taps.length / 2)] / 5) * 5));
    setOffset(v);
    $('calmsg').textContent = `Timing offset set to ${v} ms from ${taps.length} taps (they ranged from ${taps[0].toFixed(0)} to ${taps[taps.length - 1].toFixed(0)} ms).`;
  } else $('calmsg').textContent = `Only ${taps.length} taps landed near a click, so the offset was left alone. Try again?`;
}
function setOffset(v) { $('offset').value = v; $('offv').textContent = v; try { localStorage.setItem('sayitback.offset', String(v)); } catch (e) { /* private mode */ } free.onOffset(); }
let resumeBeat = false;
function openSettings() { if (G.run) return; resumeBeat = !!free.F.beat; free.stopBeat(); $('settings').hidden = false; $('calmsg').textContent = ''; $('caldots').innerHTML = ''; }
function closeSettings() { if (G.calib) return; $('settings').hidden = true; if (resumeBeat && phase() === 'flip') free.startBeat(); }

// ---------- picking ----------
function drawCards(exclude) {
  $('cards').innerHTML = CHARS.filter((c) => c !== exclude).map((c) => `<button class="card" data-id="${c.id}" style="--c:${c.color}"><div class="cfig">${c.svg}</div><b>${esc(c.name)}</b><small>${esc(c.tag)}</small>${exclude ? `<span class="lvl">${flames(c.level)} ${esc(c.levelName)}</span>` : ''}</button>`).join('');
}
function pickStep(step) { // me and opp: a battle with the computer; friend: starting one with a friend; join: answering a friend's
  document.body.dataset.pick = step; show('pick');
  $('pickTitle').textContent = step === 'opp' ? 'PICK YOUR RIVAL' : 'PICK YOUR MC';
  drawCards(step === 'opp' ? G.me : step === 'join' ? charById(inbox.L.p[0].c) : null);
  if (step === 'join') for (const el of $('cards').querySelectorAll('.lvl')) el.remove();
  if (step === 'friend' || step === 'join') { try { $('fname').value = $('fname').value || localStorage.getItem('sayitback.name') || ''; } catch (e) { /* private mode */ } }
}

// ---------- wiring ----------
const MOUTHS = ['<ellipse cx="22" cy="11" rx="19" ry="4.5"/>', '<ellipse cx="22" cy="11" rx="13" ry="10"/>', '<circle cx="22" cy="11" r="6.5"/>'];
LANES.forEach((l, i) => {
  const b = document.createElement('div'); b.className = `pad l${i}`;
  b.innerHTML = `<svg viewBox="0 0 44 22" fill="#fff" stroke="currentColor" stroke-width="3.5">${MOUTHS[i]}</svg>${l.name}<small>${['A / J / ←', 'S / K / ↓', 'D / L / →'][i]}</small>`;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(i, e.timeStamp); if (COARSE && navigator.vibrate) navigator.vibrate(8); });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  $('pads').appendChild(b);
});
$('logo').innerHTML = ['SAY', 'IT', 'BACK!'].map((w) => `<span class="w">${[...w].map((ch, i) => `<span style="transform:rotate(${(i % 2 ? 4 : -5) + (w.length - i)}deg) translateY(${i % 2 ? 3 : -2}px)">${ch}</span>`).join('')}</span>`).join('');
$('lineup').innerHTML = CHARS.map((c) => `<div class="lu">${c.svg}</div>`).join('');
$('start').onclick = () => { A.ensure(); A.ctx.resume(); A.sfx.blip(); pickStep('me'); };
$('friend').onclick = () => { A.ensure(); A.ctx.resume(); A.sfx.blip(); pickStep('friend'); };
$('inboxGo').onclick = async () => {
  A.ensure(); A.ctx.resume(); A.sfx.blip();
  if (inbox.needs && !(await askTts(`${inbox.from} typed their own phrase. To hear it, the page has to download a voice.`))) { $('inboxNote').textContent = 'No download, then. The battle will wait: open the link again when you are ready.'; return; }
  if (!inbox.L.p[inbox.role]) pickStep('join'); else friendTurn(inbox.L, inbox.role);
};
$('linkCopy').onclick = copyLink;
$('linkShare').onclick = () => { navigator.share({ title: 'Say It Back: Freestyle Battle', text: 'Beat this verse.', url: $('linkUrl').value }).catch(() => {}); };
$('linkUrl').onfocus = () => $('linkUrl').select();
$('linkDone').onclick = () => { show('title'); drawMyBattles(); };
$('sendResult').onclick = () => showLink(G.friend.link, `SEND IT TO ${rivalName().toUpperCase()}`, 'This link lets them watch your last answer and see the result.');
$('mybattles').onclick = (e) => { const b = e.target.closest('[data-id]'); if (!b) return; const r = records()[b.dataset.id]; if (!r) return; A.ensure(); if (r.state === 'yours') { location.href = r.link; route(); } else { G.me = G.me || CHARS[0]; showLink(r.link, `WAITING FOR ${String(r.them).toUpperCase()}`, 'It is their move. This is the link to send them.'); } };
addEventListener('hashchange', route);
$('pickBack').onclick = () => { A.sfx.blip(700); const s = document.body.dataset.pick; if (s === 'opp') pickStep('me'); else if (s === 'join') show('inbox'); else { show('title'); drawMyBattles(); } };
$('cards').onclick = (e) => {
  const card = e.target.closest('.card'); if (!card) return;
  const c = CHARS.find((x) => x.id === card.dataset.id); A.ensure(); A.sfx.blip(1100);
  const step = document.body.dataset.pick;
  if (step === 'me') { G.me = c; pickStep('opp'); }
  else if (step === 'friend') friendNew($('fname').value, c);
  else if (step === 'join') { const L = inbox.L, name = cleanName($('fname').value) || 'A friend'; try { localStorage.setItem('sayitback.name', name); } catch (err) { /* private mode */ } L.p[1] = { n: name, c: c.id }; friendTurn(L, 1); }
  else { G.opp = c; battle(); }
};
$('verses').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; G.verses = +b.dataset.v; for (const x of $('verses').querySelectorAll('[data-v]')) x.classList.toggle('on', x === b); A.sfx.blip(); };
$('quit').onclick = () => { leave(); show('title'); drawMyBattles(); };
$('rematch').onclick = () => (G.friend ? friendRematch() : battle());
$('newmcs').onclick = () => pickStep('me');
$('toTitle').onclick = () => { show('title'); drawMyBattles(); };
$('gear').onclick = openSettings; $('gear0').onclick = () => { A.ensure(); openSettings(); };
$('closeSettings').onclick = closeSettings;
$('calib').onclick = startCalibration;
$('caltap').addEventListener('pointerdown', (e) => { e.preventDefault(); if (G.calib) calibTap(A.audibleTime(e.timeStamp)); });
$('bpm').oninput = () => { $('bpmv').textContent = $('bpm').value; if (G.line) rechart(G.line, tempo()); };
$('offset').oninput = () => setOffset(+$('offset').value);
$('fplain').onclick = () => { if (!G.line) return; plainFlip(G.line).forEach((k, i) => { free.F.loop[i] = k == null ? null : { line: 0, k }; }); free.redraw(); };
try { const saved = localStorage.getItem('sayitback.offset'); if (saved != null && isFinite(+saved)) { $('offset').value = +saved; $('offv').textContent = +saved; } } catch (e) { /* private mode */ }
addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target.tagName;
  if (tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'range')) return;
  if (G.calib) { if (e.key.length === 1) { e.preventDefault(); calibTap(A.audibleTime(e.timeStamp)); } return; }
  if (!$('settings').hidden) { if (e.key === 'Escape') closeSettings(); return; }
  if (document.body.dataset.screen !== 'battle') return;
  if (phase() === 'flip') { if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return; if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && free.key(e)) e.preventDefault(); return; }
  if (phase() === 'run') { const lane = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (lane !== undefined) { e.preventDefault(); press(lane, e.timeStamp); } return; }
  if (phase() === 'choice' && e.key === 'Enter' && tag !== 'BUTTON') { $('cbtns').querySelector('button')?.click(); }
});
requestAnimationFrame(ui);
drawMyBattles(); route();
// for the automated player in the lab
window.BATTLE = { friendTurn, friendNew, route, records, G, A, free, CHARS, press, heardNow, notesOf, plainFlip, startCalibration, pickStep, battle, leave,
  start(me, opp, verses = 4) { G.me = CHARS.find((c) => c.id === me); G.opp = CHARS.find((c) => c.id === opp); G.verses = verses; return battle(); } };
