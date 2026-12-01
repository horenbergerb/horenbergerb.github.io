// The freestyle battle, played by a robot in headless Chrome. It writes flips with real key presses timed against
// the beat as a listener would hear it, raps them back through the page's own press() at each note's heard time plus
// a chosen error, and reads the page's own scores. A listener with wireless headphones is modelled the same way as in
// freestyle_lag.mjs: their ears are `extra` ms behind the device, and the timing offset is set to that.
// usage: node battle.mjs [quick]         results to data/battle.json, screenshots to shots/battle/
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const quick = process.argv[2] === "quick";
const srv = await serve(); const c = await chrome();
const BASE = "http://127.0.0.1:8377/battle/index.html";
fs.mkdirSync("shots/battle", { recursive: true });
const now = () => performance.now();
const J = async (expr) => { const v = await c.ev(`JSON.stringify(${expr})`); try { return JSON.parse(v); } catch (e) { throw new Error(`bad result for ${expr}: ${v}`); } };
const click = (sel) => c.ev(`(()=>{ const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'no ' + ${JSON.stringify(sel)}; e.click(); return 1; })()`);
const key = async (k) => { c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: /\d/.test(k) ? "Digit" + k : "Key" + k.toUpperCase(), text: k }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: /\d/.test(k) ? "Digit" + k : "Key" + k.toUpperCase() }); };
async function waitFor(expr, timeout = 40000, what = expr) { const t = now(); for (;;) { if (await c.ev(`!!(${expr})`) === true) return; if (now() - t > timeout) throw new Error("timed out waiting for " + what + " | logs " + JSON.stringify(c.logs.slice(-5))); await sleep(60); } }
async function syncCtx() { let best = null; for (let i = 0; i < 6; i++) { const a = now(); const t = await c.ev("BATTLE.A.ctx.currentTime"); const b = now(); if (!best || b - a < best.rt) best = { node: (a + b) / 2, audio: t, rt: b - a }; } return best; }
let seed = 4242; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
const PADKEYS = "1234qwerasdfzxcv";

let wiped = false;
async function open(w, h, mobile, query = "seed=11") {
  await c.view(w, h, mobile);
  if (!wiped) { wiped = true; await c.send("Page.navigate", { url: BASE }); await sleep(800); await c.ev("new Promise((r) => { const d = indexedDB.deleteDatabase('sayitback'); d.onsuccess = d.onerror = d.onblocked = () => r(1); })"); } // phrases typed in an earlier test
  await c.send("Page.navigate", { url: `${BASE}?${query}` }); await sleep(1200);
  await c.ev("(()=>{ const o = document.getElementById('offset'); o.value = 0; o.oninput(); })(); 1"); // the test browser keeps the last offset between runs
  await c.ev(`window.T = {
    g() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); },
    // rap the take that is running: the right mouth at each note's heard time, plus an error; or mash one button
    take({ sd = 0, bias = 0, wrong = 0, extra = 0, mash = 0 }) {
      return new Promise((res) => {
        const run = BATTLE.G.run, heard = () => BATTLE.A.audibleTime() - extra;
        const notes = run.resp.notes.map((n) => ({ t: n.time + bias + sd * T.g(), lane: Math.random() < wrong ? (n.lane + 1) % 3 : n.lane })).sort((a, b) => a.t - b.t);
        let i = 0, nextMash = run.resp.start;
        const iv = setInterval(() => {
          if (BATTLE.G.run !== run) { clearInterval(iv); res(i); return; }
          const h = heard();
          if (mash) { while (nextMash <= h && nextMash < run.resp.end) { BATTLE.press(1, performance.now()); nextMash += mash; i++; } }
          else while (i < notes.length && notes[i].t <= h) { BATTLE.press(notes[i].lane, performance.now()); i++; }
        }, 1);
      });
    } }; 1`);
}
const setExtra = (ms) => c.ev(`(()=>{ const o = document.getElementById('offset'); o.value = ${ms}; o.oninput(); })(); 1`);
const state = () => J("({ screen: document.body.dataset.screen, phase: document.body.dataset.phase, banner: document.getElementById('banner').textContent, verse: BATTLE.G.verse, wins: BATTLE.G.wins, rows: BATTLE.G.rows, me: document.querySelector('#mcMe .pct').textContent, opp: document.querySelector('#mcOpp .pct').textContent })");

// Write a flip with key presses: plan = [[loop step, pad index], ...], each aimed at its step as heard, off by a little.
async function writeFlip(plan, extraMs, spreadMs = 18) {
  await waitFor("document.body.dataset.phase === 'flip' && BATTLE.free.F.beat", 20000, "the flip phase");
  await sleep(300);
  const b = await J("({ t0: BATTLE.free.F.beat.t0, step: BATTLE.free.F.beat.step, dev: BATTLE.A.ctx.currentTime - BATTLE.A.audibleTime() })");
  let s = await syncCtx();
  const base = Math.ceil((s.audio + 0.5 - b.t0) / b.step / 32) * 32; // the next time the loop comes round
  const d = [];
  for (const [i, [step]] of plan.entries()) {
    if (i % 6 === 0) s = await syncCtx();
    const off = Math.max(-0.05, Math.min(0.045, (gauss() * spreadMs) / 1000)); d.push(Math.round(off * 1000));
    const due = b.t0 + (base + step) * b.step + off + b.dev + extraMs / 1000; // audio-clock reading when a listener who hears late taps
    const w = s.node + (due - s.audio) * 1000 - now(); if (w > 0) await sleep(w);
    await key(PADKEYS[plan[i][1]]);
  }
  await sleep(250);
  const got = await J("BATTLE.free.F.loop.map((e, i) => e ? [i, e.k] : null).filter(Boolean)");
  const want = plan.slice().sort((a, b2) => a[0] - b2[0]);
  return { want, got, ok: JSON.stringify(want) === JSON.stringify(got), deviceDelayMs: +(b.dev * 1000).toFixed(1), tapErrorsMs: d, note: await c.ev("document.getElementById('fnote').hidden ? '' : document.getElementById('fnote').textContent") };
}
async function myTake(opts) {
  await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'me'", 60000, "my take");
  const presses = await c.ev(`T.take(${JSON.stringify(opts)})`);
  return { presses };
}
const lastChoice = () => c.ev("document.getElementById('cmsg').textContent");

const out = { runs: [] };
try {
  // ---- A: a whole battle on a desktop, no extra delay. Flip by keys, perfect robot, then a careful answer.
  {
    await open(1100, 800, false, "seed=11");
    await click("#start"); await sleep(200); await click('.card[data-id="lottie"]'); await sleep(200); await click('[data-v="2"]'); await click('.card[data-id="boo"]');
    await waitFor("document.body.dataset.phase === 'write'", 15000, "the write phase");
    await c.shot("shots/battle/a1-write.png");
    await click(".wchip");
    const plan = [[0, 0], [2, 1], [4, 5], [7, 5], [8, 8], [12, 0], [14, 1], [16, 5], [18, 5], [19, 5], [20, 8], [24, 0], [26, 0], [28, 8]];
    const flip = await writeFlip(plan, 0);
    await c.shot("shots/battle/a2-flip.png");
    await click("#flock");
    const p1 = myTake({ sd: 0 }); await sleep(6200); await c.shot("shots/battle/a3-listen.png"); await sleep(6300); await c.shot("shots/battle/a4-take.png"); await p1;
    await waitFor("document.body.dataset.phase === 'choice'", 8000, "the choice after take 1");
    const take1 = await lastChoice(); await c.shot("shots/battle/a5-choice.png");
    await click('#cbtns [data-i="0"]'); // keep it
    await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'opp'", 8000, "the rival's answer"); await sleep(5200); await c.shot("shots/battle/a6-rival-answers.png");
    await waitFor("BATTLE.G.rows.length === 1 && document.getElementById('cbtns').children.length", 20000, "verdict 1"); await sleep(300);
    const v1 = await state(); await c.shot("shots/battle/a7-verdict.png");
    await click('#cbtns [data-i="0"]');
    await sleep(1400); await c.shot("shots/battle/a8-rival-writes.png");
    await waitFor("BATTLE.G.run && BATTLE.G.run.performer === null", 15000, "the rival's flip"); await sleep(5000); await c.shot("shots/battle/a9-rival-flips.png");
    await myTake({ sd: 0.02 });
    await waitFor("BATTLE.G.rows.length === 2 && document.getElementById('cbtns').children.length", 20000, "verdict 2");
    const v2 = await state();
    await click('#cbtns [data-i="0"]'); await sleep(500);
    const fin = await J("({ screen: document.body.dataset.screen, title: document.getElementById('finalTitle').textContent, say: document.getElementById('finalSay').textContent, rows: document.getElementById('finalRows').rows.length })");
    await c.shot("shots/battle/a10-final.png");
    out.runs.push({ name: "A: desktop, no extra delay", flip, take1, afterVerse1: v1, afterVerse2: v2, final: fin });
    console.log("A flip written as tapped:", flip.ok, "| take 1:", take1, "| rows:", JSON.stringify(v2.rows), "| final:", fin.title);
  }
  // ---- B: a phone, and a listener 200 ms behind. Flip by keys in heard time; a sloppy take, then a good one; the
  //         rival's verse is answered by mashing one button.
  if (!quick) {
    await open(390, 844, true, "seed=23");
    await setExtra(200);
    await c.ev("BATTLE.start('kilo', 'tosta', 2); 1");
    await waitFor("document.body.dataset.phase === 'write'", 15000, "the write phase");
    await c.shot("shots/battle/b1-write.png");
    await click(".wchip:nth-child(2)");
    const plan = [[0, 0], [3, 1], [4, 2], [6, 3], [8, 4], [10, 4], [12, 7], [16, 0], [18, 0], [20, 3], [22, 7], [24, 4], [26, 5], [28, 7]];
    const flip = await writeFlip(plan, 200, 25);
    await c.shot("shots/battle/b2-flip.png");
    await click("#flock");
    await myTake({ sd: 0.09, extra: 0.2 });
    await waitFor("document.body.dataset.phase === 'choice'", 8000, "the choice after take 1"); const take1 = await lastChoice();
    await click('#cbtns [data-i="1"]'); // go again
    const p2 = myTake({ sd: 0.015, extra: 0.2 }); await sleep(5600); await c.shot("shots/battle/b3-take2.png"); await p2;
    await waitFor("document.body.dataset.phase === 'choice'", 8000, "the choice after take 2"); const take2 = await lastChoice();
    await c.shot("shots/battle/b4-choice.png");
    await click('#cbtns [data-i="0"]');
    await waitFor("BATTLE.G.rows.length === 1 && document.getElementById('cbtns').children.length", 30000, "verdict 1"); const v1 = await state();
    await c.shot("shots/battle/b5-verdict.png");
    await click('#cbtns [data-i="0"]');
    await myTake({ mash: 0.1, extra: 0.2 });
    await waitFor("BATTLE.G.rows.length === 2 && document.getElementById('cbtns').children.length", 20000, "verdict 2"); const v2 = await state();
    await click('#cbtns [data-i="0"]'); await sleep(500); await c.shot("shots/battle/b6-final.png");
    out.runs.push({ name: "B: phone, listener 200 ms behind, offset 200", flip, take1, take2, afterVerse1: v1, afterVerse2: v2, final: await c.ev("document.getElementById('finalTitle').textContent") });
    console.log("B flip written as tapped:", flip.ok, flip.note, "| take 1 (90 ms spread):", take1, "| take 2 (15 ms spread):", take2, "| mashing the rival's verse:", JSON.stringify(v2.rows[1]));
    // the same listener with the offset left at zero: every press is judged 200 ms late
    await open(390, 844, true, "seed=23"); await c.ev("BATTLE.start('kilo', 'tosta', 2); 1"); // open() puts the offset back to zero
    await waitFor("document.body.dataset.phase === 'write'", 15000); await click(".wchip:nth-child(2)");
    await waitFor("document.body.dataset.phase === 'flip'", 8000); await click("#fplain"); await sleep(300); await click("#flock");
    await myTake({ sd: 0.015, extra: 0.2 });
    await waitFor("document.body.dataset.phase === 'choice'", 8000); const uncal = await lastChoice();
    out.runs.push({ name: "B2: same listener, offset left at 0", take1: uncal }); console.log("B2 uncalibrated:", uncal);
    await click("#quit"); await sleep(300);
  }
  // ---- C: layout. Does every phase fit the screen, at five sizes?
  {
    const sizes = [["desktop", 1280, 800, false], ["phone", 390, 844, true], ["small phone", 360, 640, true], ["phone sideways", 740, 360, true], ["tablet", 820, 1180, true]];
    const measure = `(() => { const r = (id) => { const e = document.getElementById(id); if (!e || !e.offsetParent && getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return b.height ? { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) } : null; };
      const fig = document.querySelector('#mcMe .figure').getBoundingClientRect(), pads = [...document.querySelectorAll('#fboard .fpad, #pads .pad')].filter((p) => p.offsetParent).map((p) => p.getBoundingClientRect());
      return { vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight, stage: r('stage'), figureH: Math.round(fig.height), board: r('fboard'), pads: r('pads'), lock: r('flock'), chart: r('chart'), wchips: r('wchips'), cbtns: r('cbtns'), smallestPad: pads.length ? [Math.round(Math.min(...pads.map((p) => p.width))), Math.round(Math.min(...pads.map((p) => p.height)))] : null }; })()`;
    const layout = [];
    for (const [name, w, h, mobile] of sizes) {
      await open(w, h, mobile, "seed=5"); await c.ev("BATTLE.start('boo', 'lottie', 2); 1");
      await waitFor("document.body.dataset.phase === 'write'", 15000); const write = await J(measure);
      await c.ev("(() => { const l = BATTLE.G.bank.tosta ? 0 : 0; document.querySelectorAll('.wchip')[1].click(); })(); 1"); // "Floating through the wall, no feet at all": nine pads
      await waitFor("document.body.dataset.phase === 'flip'", 8000); await click("#fplain"); await sleep(400); const flip = await J(measure);
      if (name !== "desktop") await c.shot(`shots/battle/c-${name.replace(/ /g, "-")}-flip.png`);
      await click("#flock"); await sleep(9500); const run = await J(measure); await c.shot(`shots/battle/c-${name.replace(/ /g, "-")}-take.png`);
      await waitFor("document.body.dataset.phase === 'choice'", 12000); const choice = await J(measure);
      const fits = (m, ...ids) => m.scrollW <= m.vw && m.scrollH <= m.vh && ids.every((id) => m[id] && m[id].bottom <= m.vh + 1 && m[id].right <= m.vw + 1 && m[id].top >= 0);
      const row = { name, w, h, write: fits(write, "stage", "wchips"), flip: fits(flip, "stage", "board", "lock"), run: fits(run, "stage", "chart", "pads"), choice: fits(choice, "stage", "cbtns"), stageH: { write: write.stage.bottom - write.stage.top, flip: flip.stage.bottom - flip.stage.top, run: run.stage.bottom - run.stage.top }, figureH: { flip: flip.figureH, run: run.figureH }, smallestFlipPad: flip.smallestPad, mouthPad: run.smallestPad };
      layout.push(row); console.log("C", JSON.stringify(row));
      await click("#quit"); await sleep(200);
    }
    out.layout = layout;
    // leave in the middle of a take, in the middle of a flip and while the rival is rapping; then play on
    await open(900, 760, false, "seed=9"); await c.ev("BATTLE.start('boo', 'kilo', 2); 1");
    await waitFor("document.body.dataset.phase === 'write'", 15000); await click(".wchip"); await waitFor("document.body.dataset.phase === 'flip'", 8000); await click("#fplain"); await sleep(300); await click("#flock"); await sleep(4000);
    await click("#quit"); await sleep(300); const q1 = await J("({ screen: document.body.dataset.screen, run: !!BATTLE.G.run, beat: !!BATTLE.free.F.beat })");
    await c.ev("BATTLE.start('boo', 'kilo', 2); 1"); await waitFor("document.body.dataset.phase === 'write'", 15000); await click(".wchip"); await waitFor("document.body.dataset.phase === 'flip'", 8000); await sleep(800);
    await click("#quit"); await sleep(300); const q2 = await J("({ screen: document.body.dataset.screen, run: !!BATTLE.G.run, beat: !!BATTLE.free.F.beat })");
    await c.ev("BATTLE.start('boo', 'kilo', 2); 1"); await waitFor("document.body.dataset.phase === 'write'", 15000); await click(".wchip"); await waitFor("document.body.dataset.phase === 'flip'", 8000); await click("#fplain"); await sleep(300); await click("#flock");
    await myTake({ sd: 0.03 }); await waitFor("document.body.dataset.phase === 'choice'", 8000); await click('#cbtns [data-i="0"]');
    await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'opp'", 8000); await sleep(1500); await click("#quit"); await sleep(4000);
    const q3 = await J("({ screen: document.body.dataset.screen, run: !!BATTLE.G.run, phase: document.body.dataset.phase, rows: BATTLE.G.rows.length })");
    out.leaving = { duringTake: q1, duringFlip: q2, duringRival: q3 }; console.log("leaving:", JSON.stringify(out.leaving));
  }
} catch (e) { console.log("FAILED:", e.message); out.failed = e.message; await c.shot("shots/battle/failed.png"); console.log(await c.ev("JSON.stringify({ screen: document.body.dataset.screen, phase: document.body.dataset.phase, banner: document.getElementById('banner').textContent })")); }
out.logs = c.logs.filter((l) => !l.includes("favicon"));
fs.writeFileSync("data/battle.json", JSON.stringify(out, null, 1));
console.log("logs", out.logs.slice(0, 8));
c.close(); srv.close(); process.exit(0);
