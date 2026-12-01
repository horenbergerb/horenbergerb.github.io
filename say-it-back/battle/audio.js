// Say It Back, freestyle battle: sound. Drums and effects are made from oscillators and noise; voices are slices of
// the spoken phrases.
export function createAudio() {
  let ctx = null, master = null, noiseBuf = null;

  function ensure() {
    if (ctx) return ctx;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older Safari */ }
    ctx = new AudioContext({ latencyHint: 'interactive' });
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  const bufferOf = (line) => { if (!line.buffer) { line.buffer = ctx.createBuffer(1, line.wave.length, line.sr); line.buffer.getChannelData(0).set(line.wave); } return line.buffer; };

  // The audio-clock time of the sound leaving the device at a given performance.now() value.
  function audibleTime(perfMs = performance.now()) {
    const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    if (ts && ts.performanceTime > 0 && ts.contextTime > 0) return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) + (perfMs - performance.now()) / 1000;
  }

  // dur is how long the slice sounds; a detune (cents) plays the recording faster or slower, so it uses more or less of it
  function playSlice(dest, buffer, when, off, dur, gain = 1, detune = 0) {
    when = Math.max(when, ctx.currentTime);
    const src = ctx.createBufferSource(); src.buffer = buffer; if (detune) src.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(gain, when + 0.004);
    g.gain.setValueAtTime(gain, when + Math.max(0.006, dur - 0.012)); g.gain.linearRampToValueAtTime(0, when + dur);
    src.connect(g).connect(dest); src.start(when, Math.max(0, off), (dur + 0.02) * 2 ** (detune / 1200));
    return { src, g, end: when + dur, gain };
  }
  function choke(v, at) { // fade a sounding voice out at a time
    if (!v || v.end <= at) return;
    const g = v.g.gain; g.cancelScheduledValues(at); g.setValueAtTime(v.gain, at); g.linearRampToValueAtTime(0, at + 0.012);
    try { v.src.stop(at + 0.03); } catch (e) { /* already stopped */ }
    v.end = at + 0.012;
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
    return f;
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
  function tone(dest, t, hz, dur = 0.06, v = 0.3, type = 'square') {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = hz;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.01);
  }
  // One sixteenth step of a rival's drum pattern. quiet thins the bass so a voice over it stays clear.
  function drumStep(dest, beat, n, t, step, quiet) {
    const s = ((n % 16) + 16) % 16, root = beat.roots[Math.floor(n / 16) % beat.roots.length];
    if (beat.kick.includes(s)) kick(dest, t, s % 8 === 0 ? 1 : 0.65);
    if (beat.snare.includes(s)) snare(dest, t);
    for (const [hs, v] of beat.hat) if (hs === s) noise(dest, t, 0.04, 7000, v);
    for (const [bs, len, m] of beat.bass) if (bs === s && (!quiet || bs % 8 === 0)) bass(dest, t, len * step * 0.9, root * m);
  }
  // Effects for the moments between the music.
  const out = () => master;
  const sfx = {
    blip: (hz = 900) => { if (ctx) tone(out(), ctx.currentTime, hz, 0.05, 0.16); },
    ding: () => { if (!ctx) return; const t = ctx.currentTime; [660, 880, 1320].forEach((hz, i) => tone(out(), t + i * 0.07, hz, 0.25, 0.16, 'triangle')); },
    fanfare: () => { if (!ctx) return; const t = ctx.currentTime; [523, 659, 784, 1047, 784, 1047].forEach((hz, i) => tone(out(), t + i * 0.11, hz, i === 5 ? 0.5 : 0.14, 0.17, 'square')); },
    aww: () => { if (!ctx) return; const t = ctx.currentTime; [392, 370, 349, 262].forEach((hz, i) => tone(out(), t + i * 0.16, hz, 0.3, 0.14, 'sawtooth')); },
    cheer: (v = 0.25) => { if (!ctx) return; const t = ctx.currentTime, f = noise(out(), t, 1.4, 900, v, 'bandpass'); f.Q.value = 0.6; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(2400, t + 0.35); f.frequency.linearRampToValueAtTime(1300, t + 1.3); },
    scratch: () => { if (!ctx) return; const t = ctx.currentTime, f = noise(out(), t, 0.22, 600, 0.3, 'bandpass'); f.Q.value = 4; f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(3200, t + 0.09); f.frequency.exponentialRampToValueAtTime(700, t + 0.2); },
    roll: (dur = 1) => { if (!ctx) return; const t = ctx.currentTime; for (let x = 0; x < dur; x += 0.045) noise(out(), t + x, 0.05, 1500, 0.1 + 0.25 * (x / dur)); },
  };
  return { ensure, get ctx() { return ctx; }, get master() { return master; }, bufferOf, audibleTime, playSlice, choke, kick, snare, noise, bass, tone, drumStep, sfx };
}
