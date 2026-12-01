// An automated player. It presses the right button at each note's time plus a bias and Gaussian jitter, using the
// page's own press() entry point, and reads back the page's own scoring.
// usage: node bot.mjs            (several jitter levels at 120 BPM, results to data/bot.json)
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const srv = await serve(); const c = await chrome();
await c.view(900, 760);
await c.send("Page.navigate", { url: "http://127.0.0.1:8377/index.html" }); await sleep(2500);
const play = (sigma, bias, wrong, shotAt) => c.ev(`(async()=>{
  const g = () => { let u = 0, v = 0; while (!u) u = Math.random(); v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  document.getElementById('bpm').value = 120; SIB.startRun();
  const notes = [];
  SIB.run.segs.filter(s => s.kind === 'resp').forEach(s => s.notes.forEach((n, k) => { const lane = SIB.song.lines[s.line].pieces[k].lane; notes.push({ t: n.time + ${bias} + ${sigma} * g(), lane: Math.random() < ${wrong} ? (lane + 1) % 3 : lane, n, at: null }); }));
  notes.sort((a, b) => a.t - b.t);
  let i = 0;
  await new Promise(res => { const iv = setInterval(() => { if (!SIB.run) { clearInterval(iv); res(); return; } const now = SIB.audibleTime(); while (i < notes.length && notes[i].t <= now) { notes[i].at = now; SIB.press(notes[i].lane, performance.now()); i++; } }, 1); });
  const s = SIB.summarise(SIB.lastRun);
  const lag = notes.filter(x => x.at != null).map(x => (x.at - x.t) * 1000);
  const states = {}; notes.forEach(x => { states[x.n.state] = (states[x.n.state] || 0) + 1; });
  return JSON.stringify({ pct: s.pct, pts: s.pts, max: s.max, mean: s.mean, n: notes.length, states, botLagMeanMs: lag.reduce((a, b) => a + b, 0) / lag.length, botLagMaxMs: Math.max(...lag), deltas: notes.map(x => x.n.delta == null ? null : +x.n.delta.toFixed(1)), intended: notes.map((x, j) => +(((x.t - x.n.time)) * 1000).toFixed(1)) });
})()`);
const out = [];
const conds = process.argv[2] === "quick" ? [[0, 0, 0]] : [[0, 0, 0], [0.015, 0, 0], [0.03, 0, 0], [0.06, 0, 0], [0.1, 0, 0], [0.03, 0.06, 0], [0, 0, 0.25]];
for (const [sigma, bias, wrong] of conds) {
  const p = play(sigma, bias, wrong);
  if (sigma === 0 && wrong === 0) { await sleep(5200); await c.shot("shots/response.png"); }
  const r = JSON.parse(await p);
  out.push({ sigma, bias, wrong, ...r });
  console.log(`sigma ${sigma * 1000} ms bias ${bias * 1000} ms wrong ${wrong}: ${r.pct.toFixed(1)}%  mean ${r.mean?.toFixed(1)} ms  states ${JSON.stringify(r.states)}  bot lag mean ${r.botLagMeanMs.toFixed(1)} max ${r.botLagMaxMs.toFixed(1)}`);
  await sleep(600);
}
await c.shot("shots/results.png");
fs.writeFileSync("data/bot.json", JSON.stringify(out));
console.log("logs", c.logs.filter((l) => !l.includes("favicon")));
c.close(); srv.close(); process.exit(0);
