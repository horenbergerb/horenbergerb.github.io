// Say It Back: the page. Sound through Web Audio, speech through Kokoro (loaded only when you build your own lines).
import { LANES, WINDOWS, CUTS, judge, rechart } from './engine.js';
import { initFreestyle } from './freestyle.js';
import { clipOf, clipFor, clipsFor } from './clips.js';

const Q = new URLSearchParams(location.search);
const VENDOR = Q.get('vendor'); // tests point this at local copies of the two libraries
const KOKORO_URL = VENDOR ? VENDOR + 'kokoro-js/dist/kokoro.web.js' : 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
const PHONEMIZER_URL = VENDOR ? VENDOR + 'phonemizer/dist/phonemizer.js' : 'https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js';
const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
const VOICE_BASE = VENDOR ? `${VENDOR}kokoro-js/voices/` : 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/';
const VOICES = { af_heart: 'Heart (US, f)', af_bella: 'Bella (US, f)', am_michael: 'Michael (US, m)', am_fenrir: 'Fenrir (US, m)', bf_emma: 'Emma (UK, f)', bm_george: 'George (UK, m)' };
const COARSE = matchMedia('(pointer: coarse)').matches; // a touch screen
const KEYS = { a: 0, j: 0, ArrowLeft: 0, s: 1, k: 1, ArrowDown: 1, d: 2, l: 2, ArrowRight: 2 };

const $ = (id) => document.getElementById(id);
let ctx, master, noiseBuf;
let song = null, run = null, lastRun = null, view = 0, playerVoice = null;
let free = null; // freestyle mode, set up at the bottom

// ---------- sound ----------
function ensureAudio() {
  if (ctx) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older Safari */ } // keep sounding with the iPhone ring switch off
  ctx = new AudioContext({ latencyHint: 'interactive' });
  master = ctx.createGain(); master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
const clip = (line, k, room) => clipFor(ctx, line, k, room);

// The context time of the sound leaving the speakers at a given performance.now() value.
function audibleTime(perfMs = performance.now()) {
  const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
  if (ts && ts.performanceTime > 0 && ts.contextTime > 0) return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
  return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) + (perfMs - performance.now()) / 1000;
}

function playSlice(dest, buffer, when, off, dur, gain = 1, detune = 0) {
  when = Math.max(when, ctx.currentTime);
  const src = ctx.createBufferSource(); src.buffer = buffer; if (detune) src.detune.value = detune;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(gain, when + 0.004);
  g.gain.setValueAtTime(gain, when + Math.max(0.006, dur - 0.012)); g.gain.linearRampToValueAtTime(0, when + dur);
  src.connect(g).connect(dest); src.start(when, Math.max(0, off), dur + 0.02);
  return { src, g, end: when + dur };
}
function kick(dest, t, v = 1) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.11);
  g.gain.setValueAtTime(0.9 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  o.connect(g).connect(dest); o.start(t); o.stop(t + 0.3);
}
function noise(dest, t, dur, freq, v, type = 'highpass') {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 0.5, dur + 0.02);
}
function snare(dest, t) {
  noise(dest, t, 0.16, 1800, 0.5);
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
  g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12); o.connect(g).connect(dest); o.start(t); o.stop(t + 0.14);
}
function bass(dest, t, dur, hz) {
  const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.value = hz; f.type = 'lowpass'; f.frequency.value = 320;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32, t + 0.01); g.gain.setValueAtTime(0.32, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(f).connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
}
function blip(dest, t, hz = 1200, v = 0.3) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = hz;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06); o.connect(g).connect(dest); o.start(t); o.stop(t + 0.07);
}
const ROOTS = [55, 55, 65.4, 49];
function scheduleBars(dest, start, bars, step, barIndex, quiet) {
  for (let b = 0; b < bars; b++) {
    const t = start + b * 16 * step, root = ROOTS[(barIndex + b) % 4];
    for (const s of [0, 7, 8]) kick(dest, t + s * step, s === 7 ? 0.6 : 1);
    for (const s of [4, 12]) snare(dest, t + s * step);
    for (let s = 0; s < 16; s += 2) noise(dest, t + s * step, 0.04, 7000, s % 4 === 0 ? 0.16 : 0.09);
    if (!quiet) for (const [s, len, m] of [[0, 3, 1], [3, 2, 1], [8, 2, 1], [11, 3, 1.5]]) bass(dest, t + s * step, len * step * 0.9, root * m);
    else for (const [s, len] of [[0, 2], [8, 2]]) bass(dest, t + s * step, len * step * 0.9, root);
  }
}
function scheduleTeacher(dest, line, start, step) {
  const P = line.pieces, due = P.map((p) => start + p.step * step), C = clipsFor(ctx, line, P.map((p, k) => k), due);
  const want = P.map((p, k) => due[k] - C[k].lead); // the vowel, not the first consonant, sits on the grid
  const at = [];
  P.forEach((p, k) => { at.push(k ? Math.max(want[k], at[k - 1] + 0.03) : want[k]); });
  P.forEach((p, k) => {
    const off = at[k] - want[k];
    let dur = C[k].dur - off;
    if (k + 1 < P.length) dur = Math.min(dur, at[k + 1] - at[k] + 0.012);
    if (dur > 0.02) playSlice(dest, C[k].buffer, at[k], off, dur, 1);
  });
}
function speak(line, k, detune = 0) {
  const c = clipOf(ctx, line, k, true);
  if (playerVoice && playerVoice.end > ctx.currentTime) { // choke what was sounding
    const g = playerVoice.g.gain; g.cancelScheduledValues(ctx.currentTime); g.setValueAtTime(g.value, ctx.currentTime); g.linearRampToValueAtTime(0, ctx.currentTime + 0.012);
    playerVoice.src.stop(ctx.currentTime + 0.02);
  }
  playerVoice = playSlice(run ? run.bus : master, c.buffer, ctx.currentTime, 0, c.dur, 1.1, detune); // the whole piece, consonant first
}

// ---------- a run ----------
function startRun() {
  if (calib) return;
  ensureAudio(); ctx.resume();
  const bpm = +$('bpm').value, beat = 60 / bpm, step = beat / 4, bar = beat * 4;
  song.lines.forEach((l) => rechart(l, bpm));
  const bus = ctx.createGain(); bus.connect(master);
  let t = ctx.currentTime + 0.3;
  const segs = [{ kind: 'count', start: t, end: t + bar }];
  for (let b = 0; b < 4; b++) blip(bus, t + b * beat, b === 3 ? 1600 : 1100);
  t += bar;
  let barIndex = 0;
  song.lines.forEach((line, i) => {
    const len = line.bars * bar;
    segs.push({ kind: 'call', line: i, start: t, end: t + len, times: line.pieces.map((p) => t + p.step * step) });
    scheduleBars(bus, t, line.bars, step, barIndex, false); scheduleTeacher(bus, line, t, step); t += len;
    segs.push({ kind: 'resp', line: i, start: t, end: t + len, notes: line.pieces.map((p) => ({ time: t + p.step * step, state: null, delta: null, points: 0 })) });
    scheduleBars(bus, t, line.bars, step, barIndex, true); t += len; barIndex += line.bars;
  });
  kick(bus, t); noise(bus, t, 0.5, 5000, 0.2);
  segs.push({ kind: 'out', start: t, end: t + beat * 2 });
  run = { bus, segs, step, bar, cur: -1, offset: +$('offset').value / 1000 };
  $('play').disabled = true; $('stop').disabled = false; $('results').innerHTML = '';
  document.body.classList.add('playing'); window.scrollTo(0, 0);
  requestAnimationFrame(frame);
}
function stopRun(finished) {
  if (!run) return;
  const r = run; run = null; lastRun = r;
  r.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.02); setTimeout(() => r.bus.disconnect(), 300);
  $('play').disabled = false; $('stop').disabled = true; document.body.classList.remove('playing');
  setPhase('READY', '', `line ${view + 1} of ${song.lines.length}`);
  if (finished) showResults(r);
  if (pendingSong) { const p = pendingSong; pendingSong = null; setSong(p, true); } else showLine(view, null);
}

function press(lane, perfMs) {
  if (free && free.F.active) return;
  const pad = $('pads').children[lane]; pad.classList.add('down'); setTimeout(() => pad.classList.remove('down'), 90);
  if (!ctx) ensureAudio();
  if (calib) { calibTap(audibleTime(perfMs)); return; }
  if (!run) return;
  const tp = audibleTime(perfMs) - run.offset;
  const seg = run.segs.find((s) => s.kind === 'resp' && tp >= s.start - 0.25 && tp < s.end + 0.05);
  if (!seg) return;
  const line = song.lines[seg.line];
  let best = -1, bd = 1e9;
  seg.notes.forEach((n, k) => { if (n.state) return; const d = Math.abs(tp - n.time); if (d < bd) { bd = d; best = k; } });
  let k, cls;
  if (best >= 0 && bd <= WINDOWS[WINDOWS.length - 1].ms / 1000) {
    k = best;
    for (let j = 0; j < k; j++) if (!seg.notes[j].state) seg.notes[j].state = 'miss';
    const n = seg.notes[k], w = judge((tp - n.time) * 1000), right = line.pieces[k].lane === lane;
    n.delta = (tp - n.time) * 1000; n.state = right ? w.name : 'wrong'; n.points = right ? w.points : Math.round(w.points * 0.4);
    cls = n.state;
  } else { // a press that matches nothing: stutter the next piece, score nothing
    k = seg.notes.findIndex((n) => !n.state); if (k < 0) k = seg.notes.length - 1;
    cls = 'stray';
  }
  speak(line, k, line.pieces[k].lane === lane ? 0 : -500);
  if (seg === run.segs[run.cur]) {
    const tick = document.createElement('div'); tick.className = 'tick ' + cls;
    tick.style.left = xOf(seg, tp) + '%'; tick.style.top = laneY(lane);
    $('grid').appendChild(tick);
  }
}

// ---------- calibration: tap along with clicks, and the median of your taps becomes the timing offset ----------
// This absorbs whatever the device adds (touch screen, speaker or Bluetooth delay) together with your own habit of
// tapping a little ahead of a beat, which is what the game needs to subtract.
let calib = null;
const CAL = { beat: 0.6, lead: 4, count: 12 };
function startCalibration() {
  if (run || calib) return;
  ensureAudio(); ctx.resume();
  const bus = ctx.createGain(); bus.connect(master);
  const t0 = ctx.currentTime + 0.5, times = [];
  for (let i = 0; i < CAL.count; i++) { times.push(t0 + i * CAL.beat); blip(bus, times[i], i < CAL.lead ? 800 : 1300, 0.35); }
  calib = { bus, times, taps: [], end: times[CAL.count - 1] + 0.45 };
  $('play').disabled = true; $('calib').disabled = true; $('results').innerHTML = ''; document.body.classList.add('playing');
  setPhase('TAP ALONG', 'turn', ''); $('grid').innerHTML = ''; $('grid').hidden = true; $('score').textContent = '';
  $('chips').innerHTML = times.map((_, i) => `<span class="chip ${i < CAL.lead ? 'miss' : 'l2'}">${i < CAL.lead ? i + 1 : '●'}</span>`).join('');
  $('msg').textContent = 'Four clicks to listen, then tap any button on each of the next eight.';
  window.scrollTo(0, 0);
  requestAnimationFrame(calibFrame);
}
function calibTap(t) {
  let best = -1, bd = 0.3;
  calib.times.forEach((c, i) => { if (i >= CAL.lead && Math.abs(t - c) < bd) { bd = Math.abs(t - c); best = i; } });
  if (best >= 0) { calib.taps.push((t - calib.times[best]) * 1000); $('chips').children[best]?.classList.add('tight'); }
}
function calibFrame() {
  if (!calib) return;
  const now = audibleTime();
  calib.times.forEach((c, i) => $('chips').children[i]?.classList.toggle('on', now >= c && now < c + 0.15));
  if (now < calib.end) { requestAnimationFrame(calibFrame); return; }
  const taps = calib.taps.slice().sort((a, b) => a - b); calib.bus.disconnect(); calib = null;
  $('play').disabled = false; $('calib').disabled = false; document.body.classList.remove('playing'); $('grid').hidden = false;
  if (taps.length >= 5) {
    const med = taps[Math.floor(taps.length / 2)], v = Math.max(-300, Math.min(300, Math.round(med / 5) * 5));
    setOffset(v);
    $('msg').textContent = `Timing offset set to ${v} ms from ${taps.length} taps (they ranged from ${taps[0].toFixed(0)} to ${taps[taps.length - 1].toFixed(0)} ms).`;
  } else $('msg').textContent = `Only ${taps.length} taps landed near a click, so the offset was left alone. Try again?`;
  setPhase('READY', '', `line ${view + 1} of ${song.lines.length}`); showLine(view, null);
}
function setOffset(v) { $('offset').value = v; $('offv').textContent = v; try { localStorage.setItem('sayitback.offset', String(v)); } catch (e) { /* private mode */ } free?.onOffset(); }

function frame() {
  if (!run) return;
  const now = audibleTime();
  const idx = run.segs.findIndex((s) => now < s.end);
  if (idx < 0) { stopRun(true); return; }
  const seg = run.segs[idx];
  if (idx !== run.cur) {
    run.cur = idx;
    if (seg.kind === 'count') { setPhase('GET READY', 'listen', ''); showLine(0, null); }
    if (seg.kind === 'call') { view = seg.line; setPhase('LISTEN', 'listen', `line ${seg.line + 1} of ${song.lines.length}`); showLine(seg.line, seg); }
    if (seg.kind === 'resp') { setPhase('YOUR TURN', 'turn', `line ${seg.line + 1} of ${song.lines.length}`); showLine(seg.line, seg); }
    if (seg.kind === 'out') setPhase('DONE', '', '');
  }
  const head = $('grid').querySelector('.head');
  if (head) head.style.left = Math.max(0, Math.min(100, xOf(seg, now))) + '%';
  const chips = $('chips').children, dots = $('grid').querySelectorAll('.dot');
  if (seg.kind === 'call') seg.times.forEach((t, k) => { const on = now >= t - 0.02 && (k + 1 === seg.times.length ? now < t + 0.4 : now < seg.times[k + 1] - 0.02); chips[k]?.classList.toggle('on', on); });
  if (seg.kind === 'resp') {
    let pts = 0;
    seg.notes.forEach((n, k) => {
      if (!n.state && now - run.offset > n.time + WINDOWS[WINDOWS.length - 1].ms / 1000) n.state = 'miss';
      if (n.state && chips[k] && !chips[k].dataset.s) { chips[k].dataset.s = n.state; chips[k].classList.add(n.state); if (n.state !== 'miss') chips[k].classList.add('on'); dots[k]?.classList.add('done'); }
    });
    run.segs.forEach((s) => { if (s.kind === 'resp') s.notes.forEach((n) => { pts += n.points; }); });
    $('score').innerHTML = `<b>${pts}</b> points`;
  }
  requestAnimationFrame(frame);
}

// ---------- drawing ----------
// Horizontal position (percent) of a moment in a segment; step s sits at the middle of column s.
const laneY = (lane) => ((lane + 0.5) / 3) * 100 + '%';
const xOf = (seg, t) => (((t - seg.start) / run.step + 0.5) / ((seg.end - seg.start) / run.step)) * 100;
function setPhase(text, cls, where) { $('phase').className = 'phase ' + cls; $('phase').firstElementChild.textContent = text; $('where').textContent = where; }
function showLine(i, seg) {
  const line = song.lines[i], chips = $('chips'), grid = $('grid');
  chips.innerHTML = ''; grid.innerHTML = '';
  line.pieces.forEach((p, k) => {
    const c = document.createElement('button');
    c.className = `chip l${p.lane}` + (p.stress === 2 ? ' stress' : '') + (k && p.word !== line.pieces[k - 1].word ? ' gap' : '');
    c.innerHTML = `${escapeHtml(p.label)}<small>${LANES[p.lane].name}</small>`;
    c.onclick = () => { if (!run) { ensureAudio(); ctx.resume(); speak(line, k); } };
    chips.appendChild(c);
  });
  const cols = 16 * line.bars;
  for (let b = 0; b < 4 * line.bars; b++) { const d = document.createElement('div'); d.className = 'beat' + (b % 4 ? '' : ' bar'); d.style.left = ((4 * b + 0.5) / cols) * 100 + '%'; grid.appendChild(d); }
  for (let l = 0; l < 3; l++) { const d = document.createElement('div'); d.className = 'lane'; d.style.top = (l / 3) * 100 + '%'; grid.appendChild(d); }
  line.pieces.forEach((p) => {
    const d = document.createElement('div'); d.className = `dot l${p.lane} s${p.stress}`;
    d.style.left = ((p.step + 0.5) / cols) * 100 + '%'; d.style.top = laneY(p.lane); grid.appendChild(d);
  });
  if (seg) { const h = document.createElement('div'); h.className = 'head'; grid.appendChild(h); }
}
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function summarise(r) {
  const rows = [];
  let pts = 0, max = 0, sum = 0, n = 0;
  r.segs.filter((s) => s.kind === 'resp').forEach((s) => {
    const hit = s.notes.filter((x) => x.state && x.state !== 'miss');
    const d = hit.map((x) => x.delta);
    rows.push({ line: s.line, hit: hit.length, of: s.notes.length, tight: s.notes.filter((x) => x.state === 'tight').length, wrong: s.notes.filter((x) => x.state === 'wrong').length, mean: d.length ? d.reduce((a, b) => a + b, 0) / d.length : null });
    s.notes.forEach((x) => { pts += x.points; max += WINDOWS[0].points; }); d.forEach((x) => { sum += x; n++; });
  });
  return { rows, pts, max, pct: max ? (100 * pts) / max : 0, mean: n ? sum / n : null, n };
}
function showResults(r) {
  const s = summarise(r);
  const verdict = s.pct >= 85 ? 'Tight.' : s.pct >= 65 ? 'Solid.' : s.pct >= 40 ? 'Loose.' : 'Lost the beat.';
  let h = `<div class="stage" style="min-height:0"><div class="verdict">${verdict} ${s.pct.toFixed(0)}%</div><table><tr><th>Line</th><th>Hit</th><th>Tight</th><th class="opt">Wrong button</th><th>Timing</th></tr>`;
  s.rows.forEach((x) => { h += `<tr><td>${escapeHtml(song.lines[x.line].text)}</td><td>${x.hit}/${x.of}</td><td>${x.tight}</td><td class="opt">${x.wrong}</td><td>${x.mean == null ? '' : Math.abs(x.mean).toFixed(0) + ' ms ' + (x.mean > 0 ? 'late' : 'early')}</td></tr>`; });
  h += '</table>';
  if (s.n >= 8 && Math.abs(s.mean) > 25) h += `<p class="sub" style="margin:8px 0 0">You were ${Math.abs(s.mean).toFixed(0)} ms ${s.mean > 0 ? 'late' : 'early'} on average. If that happens every time it is probably the screen, speakers or headphones: use Calibrate, or set the timing offset to about ${Math.round((+$('offset').value + s.mean) / 5) * 5} ms.</p>`;
  $('results').innerHTML = h + '</div>';
}

// ---------- songs ----------
async function loadDemo() {
  const j = await (await fetch('demo/song.json')).json();
  for (const l of j.lines) {
    const buf = await (await fetch('demo/' + l.wav)).arrayBuffer();
    const pcm = new Int16Array(buf, 44);
    l.wave = Float32Array.from(pcm, (v) => v / 32768); l.sr = j.sr;
  }
  setSong(j, false);
  if (!$('text').value) $('text').value = j.lines.map((l) => l.text).join('\n');
}
function setSong(s, keepTempo) {
  if (run) stopRun(false);
  song = s; view = 0;
  if (!keepTempo && s.bpm) { $('bpm').value = s.bpm; $('bpmv').textContent = s.bpm; }
  song.lines.forEach((l) => rechart(l, +$('bpm').value));
  setPhase('READY', '', `line 1 of ${song.lines.length}`); showLine(0, null); $('score').textContent = '';
  if (free) free.onSong();
}

// Building runs in a worker when the browser has module workers, and on the page itself otherwise.
let worker = null, jobId = 0;
function buildVia(cfg, onStatus, onLine) {
  const inline = async () => (await import('./builder.js')).buildSong(cfg, onStatus, onLine);
  if (Q.get('worker') === '0') return inline();
  return new Promise((resolve, reject) => {
    let started = false;
    try { worker = worker || new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); } catch (e) { resolve(inline()); return; }
    const id = ++jobId;
    worker.onmessage = (e) => {
      const m = e.data; if (m.id !== id) return; started = true;
      if (m.type === 'status') onStatus(m.text); else if (m.type === 'line') onLine(m.line, m.i, m.n); else if (m.type === 'done') resolve(m.n); else if (m.type === 'error') reject(new Error(m.message));
    };
    worker.onerror = (e) => { worker = null; if (started) reject(new Error(e.message || 'the speech worker stopped')); else resolve(inline()); };
    worker.postMessage({ id, cfg });
  });
}
// A song you built is kept on this device (IndexedDB), so a phone does not have to download the model and build again.
function idb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open('sayitback', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('songs');
    o.onerror = () => rej(o.error);
    o.onsuccess = () => { const tx = o.result.transaction('songs', mode), rq = fn(tx.objectStore('songs')); tx.oncomplete = () => { o.result.close(); res(rq.result); }; tx.onerror = () => { o.result.close(); rej(tx.error); }; };
  });
}
const saveMine = (s) => idb('readwrite', (st) => st.put({ ...s, lines: s.lines.map(({ buffer, clips, ...l }) => l) }, 'last')).catch(() => {});
const loadMine = () => idb('readonly', (st) => st.get('last')).catch(() => null);

let pendingSong = null; // lines that arrived while a run was going; shown when it stops
function offerSong(s) { if (run || calib) pendingSong = s; else { pendingSong = null; setSong(s, true); } }
// The speech model is a large download, so the page asks first, once on each device.
function askTts() {
  try { if (localStorage.getItem('sayitback.tts') === 'yes') return Promise.resolve(true); } catch (e) { /* private mode */ }
  return new Promise((res) => {
    $('ttsAsk').hidden = false;
    const done = (yes) => { $('ttsAsk').hidden = true; if (yes) { try { localStorage.setItem('sayitback.tts', 'yes'); } catch (e) { /* it will ask again */ } } res(yes); };
    $('ttsYes').onclick = () => done(true); $('ttsNo').onclick = () => done(false);
  });
}
async function buildCustom() {
  const status = (t) => { $('status').textContent = t; };
  if (!(await askTts())) { status('Nothing was downloaded. The demo lines need no download.'); return; }
  $('build').disabled = true;
  const t0 = performance.now(), bpm = +$('bpm').value, lines = [];
  const cfg = { text: $('text').value, voice: $('voice').value, speed: +$('speed').value, bpm, kokoroUrl: KOKORO_URL, phonemizerUrl: PHONEMIZER_URL, voiceBase: VOICE_BASE, model: MODEL };
  try {
    await buildVia(cfg, status, (l, i, n) => {
      lines.push(l); offerSong({ bpm, lines: lines.slice() }); // playable as soon as the first line is in
      if (i + 1 < n) status(`${i + 1} of ${n} lines ready. You can already play them; speaking line ${i + 2}…`);
    });
    offerSong({ bpm, lines });
    saveMine({ bpm, lines, text: cfg.text, voice: cfg.voice, speed: cfg.speed });
    status(`Built ${lines.length} lines in ${((performance.now() - t0) / 1000).toFixed(1)} s and saved them on this device. Press Play.`);
    if (!run) window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) { console.error(e); status('Could not build: ' + e.message); }
  $('build').disabled = false;
}

// ---------- wiring ----------
const MOUTHS = ['<ellipse cx="22" cy="11" rx="19" ry="4.5"/>', '<ellipse cx="22" cy="11" rx="13" ry="10"/>', '<circle cx="22" cy="11" r="6.5"/>'];
LANES.forEach((l, i) => {
  const b = document.createElement('div'); b.className = `pad l${i}`;
  b.innerHTML = `<svg viewBox="0 0 44 22" fill="none" stroke="currentColor" stroke-width="3">${MOUTHS[i]}</svg>${l.name}<small>${['A / J / ←', 'S / K / ↓', 'D / L / →'][i]}</small>`;
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(i, e.timeStamp); if (COARSE && navigator.vibrate) navigator.vibrate(8); });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  $('pads').appendChild(b);
});
for (const [v, name] of Object.entries(VOICES)) $('voice').add(new Option(name, v));
addEventListener('keydown', (e) => {
  if (e.repeat || e.target.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
  if (free.F.active) { // freestyle has its own keys
    const t = e.target.tagName; if (t === 'INPUT' || t === 'SELECT' || (t === 'BUTTON' && e.key === ' ')) return;
    if (free.key(e)) e.preventDefault(); return;
  }
  const lane = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (lane !== undefined) { e.preventDefault(); press(lane, e.timeStamp); }
  else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); run ? stopRun(false) : startRun(); }
});
$('play').onclick = startRun; $('stop').onclick = () => stopRun(false);
$('bpm').oninput = () => { $('bpmv').textContent = $('bpm').value; free.onTempo(); if (!run && song) { song.lines.forEach((l) => rechart(l, +$('bpm').value)); showLine(view, null); } };
$('offset').oninput = () => setOffset(+$('offset').value);
$('calib').onclick = startCalibration;
try { const saved = localStorage.getItem('sayitback.offset'); if (saved != null && isFinite(+saved)) { $('offset').value = +saved; $('offv').textContent = +saved; } } catch (e) { /* private mode */ }
if (COARSE) $('msg').textContent = 'Tap a syllable to hear it.';
$('speed').oninput = () => { $('speedv').textContent = (+$('speed').value).toFixed(2); };
$('build').onclick = buildCustom; $('demo').onclick = loadDemo;
$('phase').onclick = () => { if (!run && song) { view = (view + 1) % song.lines.length; setPhase('READY', '', `line ${view + 1} of ${song.lines.length}`); showLine(view, null); } };

free = initFreestyle({ $, song: () => song, ctx: () => ctx, master: () => master, ensureAudio, audibleTime, playSlice, clip, kick, snare, noise, bass, escapeHtml,
  offset: () => +$('offset').value / 1000, busy: () => !!(run || calib), stopGame: () => stopRun(false), coarse: COARSE });
await loadDemo();
{ const mine = await loadMine(); // the lines built on this device last time, if any
  if (mine && mine.lines && mine.lines.length) {
    $('text').value = mine.text || $('text').value; if (mine.voice) $('voice').value = mine.voice; if (mine.speed) { $('speed').value = mine.speed; $('speedv').textContent = (+mine.speed).toFixed(2); }
    setSong(mine, false); $('msg').textContent = 'These are the lines you built last time. The demo is under "Write your own lines".';
    if (mine.lines.some((l) => l.v !== CUTS)) $('msg').textContent = 'These lines were built before the cutting was improved, so some syllables start late. Open "Write your own lines" and press Build to cut them again.';
  } }
// for the automated player in the lab
window.SIB = { loadMine, free, get calib() { return calib; }, startCalibration,
  get run() { return run; }, get lastRun() { return lastRun; }, get song() { return song; }, get ctx() { return ctx; }, press, audibleTime, startRun, stopRun, summarise, buildCustom };
