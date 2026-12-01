// Freestyle mode checks in headless Chrome: keys and touches from outside the page, snapping, loop recording and
// playback, and the layout at phone sizes. usage: node freestyle.mjs [url of a published copy]
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const srv = await serve(); const c = await chrome();
const BASE = process.argv[2] || "http://127.0.0.1:8377/index.html";
const out = {}; const now = () => performance.now();
const J = async (expr) => JSON.parse(await c.ev(`JSON.stringify(${expr})`));
async function open(w, h, mobile) {
  await c.view(w, h, mobile); await c.send("Emulation.setTouchEmulationEnabled", { enabled: !!mobile, maxTouchPoints: 5 });
  await c.send("Page.navigate", { url: BASE }); await sleep(2500);
}
const rect = (sel) => J(`(()=>{ const b = document.querySelector('${sel}').getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); })()`);
const touch = async (x, y) => { c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
const key = async (k) => { c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: "Key" + k.toUpperCase(), text: k }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: "Key" + k.toUpperCase() }); };
async function syncCtx() { let best = null; for (let i = 0; i < 4; i++) { const a = now(); const t = await c.ev("SIB.ctx.currentTime"); const b = now(); if (!best || b - a < best.rt) best = { node: (a + b) / 2, audio: t }; } return best; }
const at = async (ctxTime, s, fn) => { const w = s.node + (ctxTime - s.audio) * 1000 - now(); if (w > 0) await sleep(w); return fn(); };

// ---- desktop, keyboard ----
await open(900, 800, false);
await c.ev("document.getElementById('modeFree').click(); 1"); await sleep(200);
out.desktop = await J("({ free: document.body.classList.contains('free'), pads: [...document.getElementById('fboard').children].map(p => p.textContent), mouthPadsHidden: getComputedStyle(document.getElementById('pads')).display === 'none' })");
console.log("desktop pads:", out.desktop.pads.join(" | "));
await key("q"); await sleep(150); await key("1"); await sleep(250);
out.keysNoBeat = await J("SIB.free.F.log.map(l => [l.k, l.how])");
console.log("keys Q then 1 with no beat ->", JSON.stringify(out.keysNoBeat), "| trail:", await c.ev("document.getElementById('ftrail').textContent"));
// beat on, snap on, loop on: taps well before a grid point, just after one, and well after one
await c.ev("document.getElementById('frec').click(); 1"); await sleep(400);
let b = await J("({ t0: SIB.free.F.beat.t0, step: SIB.free.F.beat.step, dev: SIB.ctx.currentTime - SIB.audibleTime() })"), s = await syncCtx();
const cases = [[8, -0.07, "w"], [12, 0.012, "e"], [16, 0.1, "1"], [22, -0.06, "2"], [28, 0.1, "3"]];
for (const [n, d, k] of cases) await at(b.t0 + n * b.step + d + b.dev, s, () => key(k)); // d is against the beat as heard: the audio clock runs b.dev ahead of the speakers
await sleep(300);
out.snap = await J(`SIB.free.F.log.filter(l => l.how !== 'loop' && l.how !== 'free').map(l => ({ k: l.k, how: l.how, step: (l.vowel - ${b.t0}) / ${b.step}, startStep: (l.start - ${b.t0}) / ${b.step} }))`);
out.loopAfterTaps = await J("SIB.free.F.loop.map((e, i) => e ? [i, e.k] : null).filter(Boolean)");
for (const [i, [n, d]] of cases.entries()) { const r = out.snap[i]; console.log(`tap ${d > 0 ? "+" : ""}${d * 1000} ms from step ${n}: ${r.how}, vowel at step ${r.step.toFixed(3)}, sound started at step ${r.startStep.toFixed(3)}`); }
console.log("loop now holds [step, pad]:", JSON.stringify(out.loopAfterTaps));
await c.shot("shots/f-desktop.png");
// let the loop come round and check it plays what was recorded, on the grid
await sleep((32 * b.step + 1) * 1000);
out.loopPlayback = await J(`SIB.free.F.log.filter(l => l.how === 'loop').map(l => ({ k: l.k, step: (l.vowel - ${b.t0}) / ${b.step} }))`);
console.log("loop playback (pad at step):", out.loopPlayback.map((l) => `${l.k}@${l.step.toFixed(3)}`).join(" "));
// erase one square by clicking it, then clear
await c.ev(`document.getElementById('floop').children[${out.loopAfterTaps[0][0]}].click(); 1`);
out.afterErase = (await J("SIB.free.F.loop.filter(Boolean).length"));
await c.ev("document.getElementById('fclear').click(); 1"); out.afterClear = await J("SIB.free.F.loop.filter(Boolean).length");
// snap off: sounds at once
await c.ev("document.getElementById('fsnap').click(); 1"); b = await J("({ t0: SIB.free.F.beat.t0, step: SIB.free.F.beat.step, n: SIB.free.F.log.length, dev: SIB.ctx.currentTime - SIB.audibleTime() })"); s = await syncCtx();
const nn = Math.ceil((s.audio + 0.4 - b.t0) / b.step);
await at(b.t0 + nn * b.step + 0.08 + b.dev, s, () => key("q")); await sleep(200);
out.noSnap = await J(`SIB.free.F.log.slice(${b.n}).filter(l => l.how !== 'loop').map(l => ({ how: l.how, startStep: (l.start - ${b.t0}) / ${b.step} - ${nn} }))`);
console.log(`erase -> ${out.afterErase} squares, clear -> ${out.afterClear}; snap off, tap 80 ms after a beat as heard: heard starting ${(out.noSnap[0].startStep * b.step * 1000).toFixed(0)} ms after that beat (${out.noSnap[0].how}; the device's own delay is ${(b.dev * 1000).toFixed(0)} ms)`);
await c.ev("document.getElementById('fbeat').click(); document.getElementById('modeGame').click(); 1");
out.backToGame = await J("({ free: document.body.classList.contains('free'), beat: !!SIB.free.F.beat })");

// ---- phones, touch ----
for (const [name, w, h] of [["portrait", 390, 844], ["small", 360, 640], ["landscape", 740, 360]]) {
  await open(w, h, true);
  // the fullest layout: a 200 ms timing offset, as wireless headphones would calibrate to, brings up the delay note
  await c.ev("(()=>{ const o = document.getElementById('offset'); o.value = 200; o.oninput(); })(); 1");
  const m = await rect("#modeFree"); await touch(m[0] + m[2] / 2, m[1] + m[3] / 2); await sleep(250);
  // a 14-syllable line, the longest the game makes, to see the fullest board
  await c.ev("(()=>{ const l = SIB.song.lines[1]; l.pieces = l.pieces.concat(l.pieces).slice(0, 14); SIB.free.setBank(1); })(); 1"); await sleep(100);
  const pads = await J("[...document.getElementById('fboard').children].map(p => { const b = p.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round); })");
  const stage = await rect(".fstage"), g = await J("({ overflowX: document.documentElement.scrollWidth - innerWidth, vh: innerHeight })");
  const rb = await rect("#frec"); await touch(rb[0] + rb[2] / 2, rb[1] + rb[3] / 2); await sleep(500);
  for (const k of [0, 5, 2, 9, 13]) { const p = pads[k]; await touch(p[0] + p[2] / 2, p[1] + p[3] / 2); await sleep(230); }
  await sleep(250); await c.shot(`shots/f-${name}.png`);
  const played = await J("SIB.free.F.log.filter(l => l.how !== 'loop').map(l => l.k)"), loop = await J("SIB.free.F.loop.filter(Boolean).length");
  const stage2 = await rect(".fstage"), noteText = await c.ev("(()=>{ const n = document.getElementById('fnote'); return n && !n.hidden ? n.textContent : ''; })()");
  const minPad = [Math.min(...pads.map((p) => p[2])), Math.min(...pads.map((p) => p[3]))], padsTop = Math.min(...pads.map((p) => p[1])), padsBottom = Math.max(...pads.map((p) => p[1] + p[3]));
  out[name] = { pads: pads.length, minPad, stageBottom: stage[1] + stage[3], padsTop, padsBottom, clear: padsTop - (stage[1] + stage[3]), clearWithNote: padsTop - (stage2[1] + stage2[3]), note: noteText, fits: padsBottom <= g.vh, overflowX: g.overflowX, played, loop };
  console.log(`${name} ${w}x${h}: 14 pads, smallest ${minPad[0]}x${minPad[1]}, controls end at ${out[name].stageBottom}, pads ${padsTop} to ${padsBottom} of ${g.vh} (clear by ${out[name].clear}; with the delay note showing, by ${out[name].clearWithNote}), overflow ${g.overflowX}; touched pads ${JSON.stringify(played)}, ${loop} squares in the loop`);
}
fs.writeFileSync(process.argv[2] ? "data/freestyle_published.json" : "data/freestyle.json", JSON.stringify(out, null, 1));
console.log("back to game:", JSON.stringify(out.backToGame), "| logs", c.logs.filter((l) => !l.includes("favicon")).slice(0, 6));
c.close(); srv.close(); process.exit(0);
