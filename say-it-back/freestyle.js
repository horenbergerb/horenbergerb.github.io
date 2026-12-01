// Say It Back: freestyle mode. Every syllable of a line is its own pad, labelled with what it says, and the pads can
// be played in any order over a looping beat. Taps can snap to the sixteenth-note grid, and can be recorded into a
// two-bar loop that keeps playing while more is added.
const KEYS = '1234qwerasdfzxcv'; // the same four-column shape as the pad board
const LOOP = 32; // steps: two bars of sixteenths
const LATE = 0.06; // a tap up to this long after the beat you hear still means that beat
const LEAD = 0.05; // about how long after a pad starts its vowel is heard (the middle value; each piece has its own)
const FAR = 0.15; // more delay than this between a tap and the ears is probably wireless headphones
const ROOTS = [55, 55, 65.4, 49];

export function initFreestyle(api) {
  const $ = api.$;
  const F = { active: false, beat: null, snap: true, rec: false, loop: new Array(LOOP).fill(null), bank: 0, voices: [], trail: [], log: [], dev: null, devs: [], K: 0 };
  const song = () => api.song();
  const T = (n) => F.beat.t0 + n * F.beat.step;
  const mod = (a, b) => ((a % b) + b) % b;

  // ---- what the player hears, and how far behind a tap its sound is ----
  // The audio clock runs ahead of the ears: by the device's output delay, and by whatever the calibration measured on
  // top of that (wireless headphones, mostly). Everything about "which beat did they mean" is worked out in heard time.
  const heardNow = (perfMs) => api.audibleTime(perfMs) - api.offset();
  const lag = () => Math.max(0, (F.dev ?? 0) + api.offset()); // seconds from a tap to the earliest moment its sound can be heard
  function measure(perfMs) { // the device's own share of the delay, as the middle of the last few readings
    F.devs.push(Math.max(0, api.ctx().currentTime - api.audibleTime(perfMs))); if (F.devs.length > 7) F.devs.shift();
    F.dev = F.devs.slice().sort((a, b) => a - b)[F.devs.length >> 1];
  }
  const lateWindow = () => Math.min(LATE, F.beat.step * 0.45);
  // A pad that sounds the moment it is tapped is heard lag + LEAD after the beat it was aimed at. While that is well
  // under a step, that is what happens. Once it is most of a step, snapping instead moves the pad a whole number of
  // steps later, the same number for every tap, so it lands in time and the rhythm tapped is the rhythm heard.
  function delaySteps() {
    if (!F.beat) return (F.K = 0);
    const l = lag(), step = F.beat.step, edge = 0.8 * step - LEAD;
    if (!(F.K >= 1 ? l > edge - 0.01 : l > edge + 0.01)) return (F.K = 0);
    const x = (l + 0.03) / step; // 30 ms of room for taps that come after the beat
    if (!(F.K >= 1) || x > F.K + 0.05 || x <= F.K - 1.05) F.K = Math.max(1, Math.ceil(x));
    return F.K;
  }
  function note() {
    const el = $('fnote'); if (!el) return;
    const K = F.beat ? delaySteps() : 0, l = lag(), far = l > FAR, moved = F.beat && F.snap && K >= 1, show = moved || far;
    document.body.classList.toggle('lag', show); el.hidden = !show;
    if (show) el.textContent = `Sound is about ${Math.round(l * 100) * 10} ms behind your taps${far ? ' (wireless headphones?)' : ''}. `
      + (moved ? `Snapped pads sound ${K} square${K === 1 ? '' : 's'} late, on the beat; ` : '') + 'the loop keeps the square you tapped.';
  }

  // ---- sound ----
  // vowelAt: the audio-clock time at which the vowel should begin, or null for "as soon as possible".
  // A piece is always played from its first consonant. If there is not enough time left for the consonant before
  // vowelAt, the piece starts at once and its vowel comes late by the shortfall; nothing is cut off the front.
  function play(e, vowelAt, how) {
    // The roomy version of the piece is used when it can start early enough and the piece before it has had its vowel.
    const ctx = api.ctx(), line = song().lines[e.line], p = line.pieces[e.k], now = ctx.currentTime;
    const c = api.clip(line, e.k, vowelAt == null ? 0 : Math.min(vowelAt - now, vowelAt - (F.lastVowel ?? -1) - 0.07));
    const start = vowelAt == null ? now : Math.max(now, vowelAt - c.lead);
    for (const v of F.voices) { // whatever is sounding gives way, but only once it has had a moment of its own vowel:
      if (v.start >= start || v.end <= start) continue; // the new piece opens with consonants, and a vowel can sound under those
      const at = Math.max(start, Math.min(v.vowel + 0.12, start + c.lead - 0.01));
      if (at < v.end) { const g = v.g.gain; g.cancelScheduledValues(at); g.setValueAtTime(1.1, at); g.linearRampToValueAtTime(0, at + 0.012); try { v.src.stop(at + 0.03); } catch (err) { /* already stopped */ } v.end = at + 0.012; }
    }
    const v = api.playSlice(F.beat ? F.beat.bus : api.master(), c.buffer, start, 0, c.dur, 1.1);
    v.start = start; v.vowel = start + c.lead; F.voices = F.voices.filter((x) => x.end > now - 0.1); F.voices.push(v);
    F.lastVowel = start + c.lead;
    F.log.push({ line: e.line, k: e.k, start, vowel: start + c.lead, how }); if (F.log.length > 300) F.log.shift();
    setTimeout(() => heard(e, how), Math.max(0, (start - heardNow()) * 1000));
  }
  function flash(k) { const pad = $('fboard').children[k]; if (pad) { pad.classList.add('down'); setTimeout(() => pad.classList.remove('down'), 110); } }
  function heard(e, how) { // add to the running text when the piece is actually heard; a looped piece also lights its pad
    const p = song().lines[e.line]?.pieces[e.k]; if (!p) return;
    if (how === 'loop' && e.line === F.bank) { const pad = $('fboard').children[e.k]; if (pad) { pad.classList.add('down'); setTimeout(() => pad.classList.remove('down'), 110); } }
    F.trail.push({ label: p.label.replace(/[,.!?;:]+$/, ''), lane: p.lane }); if (F.trail.length > 14) F.trail.shift();
    $('ftrail').innerHTML = F.trail.map((t) => `<span class="l${t.lane}">${api.escapeHtml(t.label)}</span>`).join(' ');
  }

  // ---- the beat: scheduled a little ahead, step by step, for as long as it runs ----
  function startBeat() {
    if (F.beat || api.busy()) return;
    api.ensureAudio(); const ctx = api.ctx(); ctx.resume();
    const bus = ctx.createGain(); bus.connect(api.master());
    F.beat = { bus, step: 60 / +$('bpm').value / 4, t0: ctx.currentTime + 0.15, next: 0, timer: 0 };
    F.beat.timer = setInterval(tick, 25); tick();
    measure(); note();
    $('fbeat').textContent = 'Stop beat'; $('fbeat').classList.add('on');
    requestAnimationFrame(frame);
  }
  function stopBeat() {
    if (!F.beat) return;
    const b = F.beat; F.beat = null; clearInterval(b.timer);
    b.bus.gain.setTargetAtTime(0, api.ctx().currentTime, 0.02); setTimeout(() => b.bus.disconnect(), 300);
    $('fbeat').textContent = 'Start beat'; $('fbeat').classList.remove('on');
    drawLoop(-1); note();
  }
  function tick() {
    const b = F.beat; if (!b) return;
    const ctx = api.ctx();
    while (T(b.next) < ctx.currentTime + 0.3) {
      const n = b.next++, t = T(n), s = n % 16, root = ROOTS[Math.floor(n / 16) % 4];
      if (api.drums) api.drums(b.bus, n, t, b.step); // a page may bring its own drum pattern
      else {
        if (s === 0 || s === 8) api.kick(b.bus, t, 1); if (s === 7) api.kick(b.bus, t, 0.6);
        if (s === 4 || s === 12) api.snare(b.bus, t);
        if (s % 2 === 0) api.noise(b.bus, t, 0.04, 7000, s % 4 === 0 ? 0.16 : 0.09);
        if (s === 0 || s === 8) api.bass(b.bus, t, 2 * b.step * 0.9, root);
      }
      const e = F.loop[n % LOOP];
      if (e && song().lines[e.line]?.pieces[e.k]) play(e, t, 'loop');
    }
  }
  function frame() {
    if (!F.beat) return;
    drawLoop(mod(Math.floor((heardNow() - F.beat.t0) / F.beat.step), LOOP));
    requestAnimationFrame(frame);
  }

  // ---- a tap on a pad ----
  function tap(k, perfMs) {
    if (api.busy()) return;
    api.ensureAudio(); const ctx = api.ctx(); ctx.resume();
    const e = { line: F.bank, k };
    if (!song().lines[e.line]?.pieces[k]) return;
    flash(k); // the pad answers the finger at once, whenever the sound arrives
    if (!F.beat) { play(e, null, 'free'); return; }
    measure(perfMs);
    const c = ctx.currentTime, h = heardNow(perfMs), step = F.beat.step;
    // the beat the player meant: the one they were hearing, or the next one if they were already well past it
    const fl = Math.floor((h - F.beat.t0) / step + 1e-6);
    let n = h - T(fl) <= lateWindow() ? fl : fl + 1;
    if (!F.snap) { play(e, null, 'free'); n = Math.round((h - F.beat.t0) / step); }
    else {
      const K = delaySteps(); let when = T(n + K);
      if (K === 0 && c + LEAD >= T(n + 1) - 0.02) when = T(n + 1); // so late that the next square is as near: land on it
      if (when <= c + 0.004) play(e, null, 'now'); // already due: sound at once
      else play(e, when, 'snap');                    // otherwise wait so the vowel lands on the grid
    }
    F.last = { n, K: F.snap ? F.K : 0, lag: lag() };
    if (F.rec) { F.loop[mod(n, LOOP)] = e; drawLoop(lastHead); }
    note();
  }

  // ---- drawing ----
  let lastHead = -1;
  function drawLoop(head) {
    lastHead = head;
    const cells = $('floop').children;
    for (let i = 0; i < LOOP; i++) {
      const c = cells[i], e = F.loop[i], p = e && song().lines[e.line]?.pieces[e.k];
      const cls = 'cell' + (i % 4 === 0 ? ' beat' : '') + (p ? ` full l${p.lane}` : '') + (i === head ? ' head' : '');
      if (c.className !== cls) c.className = cls;
      const text = p ? p.label.replace(/[,.!?;:]+$/, '') : '';
      if (c.textContent !== text) c.textContent = text;
    }
  }
  function drawBoard() {
    const s = song(); if (!s) return;
    F.bank = Math.min(F.bank, s.lines.length - 1);
    const line = s.lines[F.bank], board = $('fboard');
    $('fline').innerHTML = `<b>${F.bank + 1}/${s.lines.length}</b> ${api.escapeHtml(line.text)}`;
    board.innerHTML = '';
    line.pieces.forEach((p, k) => {
      const b = document.createElement('div'); b.className = `fpad l${p.lane}` + (p.stress === 2 ? ' stress' : '');
      b.innerHTML = `${api.escapeHtml(p.label)}<small>${KEYS[k] ? KEYS[k].toUpperCase() : ''}</small>`;
      b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); tap(k, ev.timeStamp); if (api.coarse && navigator.vibrate) navigator.vibrate(8); });
      b.addEventListener('contextmenu', (ev) => ev.preventDefault());
      board.appendChild(b);
    });
    board.style.setProperty('--rows', Math.ceil(line.pieces.length / 4));
  }
  function setBank(i) { const n = song().lines.length; F.bank = mod(i, n); drawBoard(); }
  function toggle(id, key) { F[key] = !F[key]; $(id).classList.toggle('on', F[key]); $(id).setAttribute('aria-pressed', F[key]); note(); }

  // ---- mode switching and wiring ----
  function setActive(on) {
    if (on === F.active || api.busy() && on) return;
    F.active = on; document.body.classList.toggle('free', on);
    $('modeGame').classList.toggle('on', !on); $('modeFree').classList.toggle('on', on);
    if (on) { api.stopGame(); drawBoard(); drawLoop(-1); if (api.ctx()) measure(); note(); window.scrollTo(0, 0); } else stopBeat();
  }
  function onSong() { F.loop.fill(null); F.trail = []; F.bank = 0; if ($('ftrail')) $('ftrail').innerHTML = ''; if (F.active) { drawBoard(); drawLoop(lastHead); } }
  function onTempo() { if (F.beat) { stopBeat(); startBeat(); } }
  function onOffset() { if (F.active) note(); }
  function key(e) { // returns true when the key was used
    const ch = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const k = KEYS.indexOf(ch);
    if (ch.length === 1 && k >= 0) { tap(k, e.timeStamp); return true; }
    if (e.key === ' ') { F.beat ? stopBeat() : startBeat(); return true; }
    if (e.key === 'ArrowLeft') { setBank(F.bank - 1); return true; }
    if (e.key === 'ArrowRight') { setBank(F.bank + 1); return true; }
    return false;
  }
  $('floop').innerHTML = new Array(LOOP).fill('<div class="cell"></div>').join('');
  [...$('floop').children].forEach((c, i) => { c.onclick = () => { if (F.loop[i]) { F.loop[i] = null; drawLoop(lastHead); } }; });
  $('modeGame').onclick = () => setActive(false); $('modeFree').onclick = () => setActive(true);
  $('fbeat').onclick = () => (F.beat ? stopBeat() : startBeat());
  $('fsnap').onclick = () => toggle('fsnap', 'snap');
  $('frec').onclick = () => { toggle('frec', 'rec'); if (F.rec && !F.beat) startBeat(); };
  $('fclear').onclick = () => { F.loop.fill(null); drawLoop(lastHead); };
  $('fprev').onclick = () => setBank(F.bank - 1); $('fnext').onclick = () => setBank(F.bank + 1);
  return { F, tap, key, setActive, onSong, onTempo, onOffset, startBeat, stopBeat, setBank, lag, heardNow, redraw: () => drawLoop(lastHead) };
}
