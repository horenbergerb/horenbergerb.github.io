// Freestyle with a listener who hears everything late (wireless headphones). The page cannot be given a real output
// delay in headless Chrome, so the listener is modelled: their ears are `extra` ms behind the device's own output, the
// timing offset is set to that (what Calibrate would find), and every tap is timed against the beat as they HEAR it.
// For each tap: which loop square was it written to, and on which beat was its sound heard?
// usage: node freestyle_lag.mjs [url of a published copy] [label]
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const srv = await serve(); const c = await chrome();
const BASE = process.argv[2] && process.argv[2] !== "local" ? process.argv[2] : "http://127.0.0.1:8377/index.html";
const label = process.argv[3] || (BASE.includes("8377") ? "new" : "published");
const now = () => performance.now();
const J = async (expr) => JSON.parse(await c.ev(`JSON.stringify(${expr})`));
const key = async (k) => { c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: "Key" + k.toUpperCase(), text: k }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: "Key" + k.toUpperCase() }); };
async function syncCtx() { let best = null; for (let i = 0; i < 6; i++) { const a = now(); const t = await c.ev("SIB.ctx.currentTime"); const b = now(); if (!best || b - a < best.rt) best = { node: (a + b) / 2, audio: t, rt: b - a }; } return best; }
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());

async function condition(extraMs, bpm, deltas, name) {
  await c.view(900, 800, false);
  await c.send("Page.navigate", { url: BASE }); await sleep(2500);
  await c.ev(`(()=>{ const o = document.getElementById('offset'); o.value = ${extraMs}; o.oninput(); const b = document.getElementById('bpm'); b.value = ${bpm}; b.oninput(); document.getElementById('modeFree').click(); document.getElementById('frec').click(); })(); 1`);
  await sleep(600);
  const b = await J("({ t0: SIB.free.F.beat.t0, step: SIB.free.F.beat.step, dev: SIB.ctx.currentTime - SIB.audibleTime() })");
  let s = await syncCtx();
  const first = Math.ceil((s.audio + 0.6 - b.t0) / b.step / 4) * 4;
  const rows = [];
  for (const [i, d] of deltas.entries()) {
    const n = first + 4 * i; // meant for this beat, d seconds off it as heard
    if (i % 8 === 0) s = await syncCtx();
    const before = await J("SIB.free.F.log.length");
    const due = b.t0 + n * b.step + d + b.dev + extraMs / 1000; // the audio-clock reading at the moment the listener, hearing late, taps
    const w = s.node + (due - s.audio) * 1000 - now(); if (w > 0) await sleep(w);
    await key("1"); await sleep(90);
    const r = await J(`({ loop: SIB.free.F.loop.map((e, i) => e ? i : -1).filter((i) => i >= 0), play: SIB.free.F.log.slice(${before}).filter((l) => l.how !== 'loop').map((l) => ({ how: l.how, vowel: l.vowel, start: l.start }))[0], note: (document.getElementById('fnote') || {}).textContent || '' })`);
    await c.ev("SIB.free.F.loop.fill(null); 1");
    const slot = r.loop.length === 1 ? r.loop[0] : null, want = ((n % 32) + 32) % 32;
    let off = slot == null ? null : (((slot - want + 16) % 32) + 32) % 32 - 16;
    const vowelStep = (r.play.vowel - b.t0) / b.step - n; // beats after the meant one that the vowel is heard
    rows.push({ d: Math.round(d * 1000), slotOff: off, how: r.play.how, heardLate: +(vowelStep * b.step * 1000).toFixed(1), heardSteps: +vowelStep.toFixed(3), note: r.note });
  }
  const right = rows.filter((r) => r.slotOff === 0).length, onGrid = rows.filter((r) => Math.abs(r.heardSteps - Math.round(r.heardSteps)) < 0.03).length;
  const lateSteps = {}; rows.forEach((r) => { const k = Math.round(r.heardSteps); lateSteps[k] = (lateSteps[k] || 0) + 1; });
  const med = rows.map((r) => r.heardLate).sort((a, b) => a - b)[rows.length >> 1];
  console.log(`${name}: device delay ${(b.dev * 1000).toFixed(0)} ms + ${extraMs} ms extra, step ${(b.step * 1000).toFixed(0)} ms | written to the square that was meant: ${right}/${rows.length} | sound heard exactly on a beat: ${onGrid}/${rows.length} | beats late (count): ${JSON.stringify(lateSteps)} | median ${med} ms after the meant beat`);
  if (rows[0].note) console.log("   note shown:", rows[rows.length - 1].note);
  return { name, extraMs, bpm, devMs: +(b.dev * 1000).toFixed(1), stepMs: +(b.step * 1000).toFixed(1), right, n: rows.length, onGrid, lateSteps, medianHeardLateMs: med, rows };
}

const fixed = [-0.07, -0.03, 0, 0.025, 0.05, 0.09];
const jit = Array.from({ length: 32 }, () => Math.max(-0.08, Math.min(0.08, gauss() * 0.03))); // a decent tapper: 30 ms spread around the beat
const out = { label, base: BASE, conditions: [] };
for (const extra of [0, 60, 200, 280]) {
  out.conditions.push(await condition(extra, 88, fixed, `fixed taps, extra ${extra}`));
  out.conditions.push(await condition(extra, 88, jit, `32 jittered taps, extra ${extra}`));
}
out.conditions.push(await condition(200, 110, jit, "32 jittered taps, extra 200, tempo 110"));
for (const cnd of out.conditions.filter((x) => x.name.startsWith("fixed"))) console.log(cnd.name, cnd.rows.map((r) => `${r.d > 0 ? "+" : ""}${r.d}ms: square ${r.slotOff === 0 ? "ok" : r.slotOff}, ${r.how}, heard ${r.heardLate} ms late`).join(" | "));
fs.writeFileSync(`data/freestyle_lag_${label}.json`, JSON.stringify(out, null, 1));
console.log("logs", c.logs.filter((l) => !l.includes("favicon")).slice(0, 6));
c.close(); srv.close(); process.exit(0);
