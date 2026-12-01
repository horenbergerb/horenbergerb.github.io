// Can you start playing while later lines are still being spoken? usage: node progressive.mjs
import { serve, chrome, sleep } from "./cdp.mjs";
const srv = await serve(); const c = await chrome();
await c.view(390, 844, true); await c.send("Page.navigate", { url: "http://127.0.0.1:8377/index.html" }); await sleep(2500);
const r = await c.ev(`(async()=>{ document.getElementById('text').value = "Pack your bags, we leave at dawn\\nSlow and steady wins the race\\nCount the stars and call it a night";
  const t0 = performance.now(); const done = SIB.buildCustom();
  while (!(SIB.song.lines[0].text.startsWith('Pack'))) await new Promise(r => setTimeout(r, 100));
  const firstPlayable = performance.now() - t0; SIB.startRun(); const whilePlaying = [];
  let finished = false; done.then(() => { finished = true; });
  while (!finished) { whilePlaying.push(SIB.song.lines.length); await new Promise(r => setTimeout(r, 500)); }
  const total = performance.now() - t0; const during = SIB.song.lines.length; SIB.stopRun(false); await new Promise(r => setTimeout(r, 100));
  const after = SIB.song.lines.length;
  await new Promise(r => { const d = indexedDB.deleteDatabase('sayitback'); d.onsuccess = d.onerror = d.onblocked = () => r(1); });
  return JSON.stringify({ firstPlayableMs: Math.round(firstPlayable), totalMs: Math.round(total), linesWhileRunning: during, linesAfterStop: after, status: document.getElementById('status').textContent }); })()`);
console.log(r); console.log("logs", c.logs.filter((l) => !l.includes("favicon") && !l.includes("content-length")));
c.close(); srv.close(); process.exit(0);
