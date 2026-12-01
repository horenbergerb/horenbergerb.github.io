// Phone checks in headless Chrome with a touch screen emulated. Real touch events are sent to the pads from outside
// the page (DevTools Input.dispatchTouchEvent), so the whole path is exercised: touch -> pointer event -> audio clock
// -> scoring. Loads the libraries and the model from the network (the same URLs the published page uses).
// usage: node mobile.mjs [quick]
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
fs.mkdirSync("shots", { recursive: true });
const srv = await serve(); const c = await chrome();
const BASE = process.argv[3] || "http://127.0.0.1:8377/index.html"; // pass the address of a published copy to test that instead
const out = {};
const now = () => performance.now();
async function open(w, h, query = "") {
  await c.view(w, h, true);
  await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await c.send("Page.navigate", { url: BASE + query }); await sleep(2500);
}
const geometry = () => c.ev(`JSON.stringify((()=>{ const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  return { vw: innerWidth, vh: innerHeight, overflowX: document.documentElement.scrollWidth - innerWidth, coarse: matchMedia('(pointer: coarse)').matches, stage: r(document.getElementById('stage')), grid: r(document.getElementById('grid')), pads: [...document.getElementById('pads').children].map(r), play: r(document.getElementById('play')), scrollY: Math.round(scrollY) }; })())`).then(JSON.parse);
// tie the page's audio clock to this process's clock
async function sync() {
  let best = null;
  for (let i = 0; i < 4; i++) { const a = now(); const t = await c.ev("SIB.audibleTime()"); const b = now(); if (!best || b - a < best.rt) best = { rt: b - a, node: (a + b) / 2, audio: t }; }
  return best;
}
async function tapAt(audioTime, x, y, s) {
  const wait = s.node + (audioTime - s.audio) * 1000 - now();
  if (wait > 0) await sleep(wait);
  c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
// play the whole song by touch, each tap `late` seconds after its note
async function playByTouch(late, shotAt) {
  await c.ev("document.getElementById('bpm').value = 110; SIB.startRun(); 1"); await sleep(300);
  const g = await geometry();
  const notes = JSON.parse(await c.ev("JSON.stringify(SIB.run.segs.filter(s => s.kind === 'resp').flatMap(s => s.notes.map((n, k) => ({ t: n.time, lane: SIB.song.lines[s.line].pieces[k].lane }))))"));
  let s = await sync(), last = now(), shots = 0;
  for (const n of notes) {
    if (now() - last > 700) { s = await sync(); last = now(); }
    const p = g.pads[n.lane];
    await tapAt(n.t + late, p[0] + p[2] / 2, p[1] + p[3] / 2, s);
    if (shotAt && shots < shotAt.length && notes.indexOf(n) === shotAt[shots][0]) { await c.shot(shotAt[shots][1]); shots++; }
  }
  while (await c.ev("!!SIB.run")) await sleep(200);
  const r = JSON.parse(await c.ev("JSON.stringify((()=>{ const s = SIB.summarise(SIB.lastRun); const d = SIB.lastRun.segs.filter(x => x.kind === 'resp').flatMap(x => x.notes.map(n => n.delta)).filter(x => x != null); const st = {}; SIB.lastRun.segs.filter(x => x.kind === 'resp').forEach(x => x.notes.forEach(n => { st[n.state] = (st[n.state] || 0) + 1; })); return { pct: s.pct, mean: s.mean, min: Math.min(...d), max: Math.max(...d), states: st }; })())"));
  return { ...r, geometryWhilePlaying: g };
}

// 1. upright phone, 390 x 844: layout, then a full song by touch
await open(390, 844);
out.portraitIdle = await geometry(); await c.shot("shots/m-portrait-idle.png");
out.portraitPlay = await playByTouch(0);
await sleep(300); await c.shot("shots/m-portrait-results.png");
{ await c.ev("SIB.startRun(); 1"); const seg = JSON.parse(await c.ev("JSON.stringify(SIB.run.segs.find(s => s.kind === 'resp').notes.map(n => n.time))")); const g = await geometry(); const s = await sync();
  for (const [k, lane] of [[0, 1], [1, 1], [2, 1]]) { const p = g.pads[lane]; await tapAt(seg[k], p[0] + p[2] / 2, p[1] + p[3] / 2, s); }
  await sleep(120); await c.shot("shots/m-portrait-turn.png"); await c.ev("SIB.stopRun(false); 1"); }
console.log("portrait: coarse pointer", out.portraitIdle.coarse, "| overflow", out.portraitIdle.overflowX, "| pads", JSON.stringify(out.portraitIdle.pads), "| touch play", out.portraitPlay.pct.toFixed(1) + "%", JSON.stringify(out.portraitPlay.states), "delta", out.portraitPlay.min.toFixed(1), "to", out.portraitPlay.max.toFixed(1), "ms");

// 2. calibration: a player whose taps arrive 90 ms late taps along; then plays the song just as late
await c.ev("SIB.startCalibration(); 1"); await sleep(250);
{ const g = await geometry(); const times = JSON.parse(await c.ev("JSON.stringify(SIB.calib.times)")); let s = await sync();
  await c.shot("shots/m-calibrate.png");
  for (const t of times.slice(4)) { const p = g.pads[1]; await tapAt(t + 0.09 + (Math.random() - 0.5) * 0.03, p[0] + p[2] / 2, p[1] + p[3] / 2, s); }
  while (await c.ev("!!SIB.calib")) await sleep(100); }
out.calibration = { offset: await c.ev("+document.getElementById('offset').value"), stored: await c.ev("localStorage.getItem('sayitback.offset')"), message: await c.ev("document.getElementById('msg').textContent") };
out.latePlayCalibrated = await playByTouch(0.09);
await c.ev("document.getElementById('offset').value = 0; document.getElementById('offset').oninput(); 1");
out.latePlayUncalibrated = await playByTouch(0.09);
console.log("calibration with taps 90 ms late:", JSON.stringify(out.calibration), "| then playing 90 ms late:", out.latePlayCalibrated.pct.toFixed(1) + "% calibrated,", out.latePlayUncalibrated.pct.toFixed(1) + "% with offset 0");

// 3. small phone and sideways phone: does the stage clear the pads while playing?
for (const [name, w, h] of [["small", 360, 640], ["landscape", 740, 360]]) {
  await open(w, h);
  await c.ev("SIB.startRun(); 1"); await sleep(4500);
  const g = await geometry(); await c.shot(`shots/m-${name}-play.png`);
  out[name] = { ...g, gridBottom: g.grid[1] + g.grid[3], padsTop: g.pads[0][1], clear: g.pads[0][1] - (g.grid[1] + g.grid[3]) };
  console.log(`${name} ${w}x${h}: grid ends at ${out[name].gridBottom}, pads start at ${out[name].padsTop} (clear by ${out[name].clear} px), pad ${g.pads[0][2]}x${g.pads[0][3]}, overflow ${g.overflowX}`);
  await c.ev("SIB.stopRun(false); 1");
}

if (process.argv[2] !== "quick") {
  // 4. building custom lines: in the worker (is the page still alive meanwhile?) and on the page under a 4x CPU slowdown
  const TEXT = "My neighbor's cat is plotting something sinister\\nUnbelievable rhythm in the kitchen, yeah\\nStrawberries, blueberries, raspberries, cream";
  const build = (label) => c.ev(`(async()=>{ document.getElementById('text').value = "${TEXT}"; let ticks = 0, worst = 0, last = performance.now(); const iv = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; ticks++; }, 50);
    const t = performance.now(); await SIB.buildCustom(); const ms = performance.now() - t; clearInterval(iv);
    return JSON.stringify({ label: "${label}", ms: Math.round(ms), audio: SIB.song.lines.reduce((a, l) => a + l.wave.length / l.sr, 0), lines: SIB.song.lines.length, longestFreezeMs: Math.round(worst), status: document.getElementById('status').textContent }); })()`).then(JSON.parse);
  await open(390, 844);
  out.buildWorkerFirst = await build("worker, first build (includes download)");
  out.buildWorker = await build("worker, model loaded");
  await c.ev("window.scrollTo(0,0); 1"); await sleep(300); await c.shot("shots/m-portrait-custom.png");
  out.customGeometry = await geometry();
  await open(390, 844, "?worker=0");
  out.buildInlineFirst = await build("page thread, first build");
  out.buildInline = await build("page thread, model loaded");
  await c.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  out.buildInlineSlow4 = await build("page thread, CPU slowed 4x");
  await c.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await open(390, 844);
  out.savedSong = JSON.parse(await c.ev("JSON.stringify({ lines: SIB.song.lines.map(l => l.text), msg: document.getElementById('msg').textContent })"));
  console.log("after a reload the page shows:", JSON.stringify(out.savedSong));
  await c.ev("new Promise(r => { const d = indexedDB.deleteDatabase('sayitback'); d.onsuccess = d.onerror = d.onblocked = () => r(1); })");
  for (const k of ["buildWorkerFirst", "buildWorker", "buildInlineFirst", "buildInline", "buildInlineSlow4"]) console.log(JSON.stringify(out[k]));
}
fs.writeFileSync(process.argv[3] ? "data/mobile_published.json" : "data/mobile.json", JSON.stringify(out, null, 1));
console.log("logs", c.logs.filter((l) => !l.includes("favicon") && !l.includes("content-length")).slice(0, 8));
c.close(); srv.close(); process.exit(0);
