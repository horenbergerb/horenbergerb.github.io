// Does the page load, play, and judge? One short run with a perfect bot, plus screenshots.
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
fs.mkdirSync("shots", { recursive: true });
const srv = await serve(); const c = await chrome();
await c.view(900, 760);
await c.send("Page.navigate", { url: "http://127.0.0.1:8377/index.html" }); await sleep(2500);
console.log("song", await c.ev("SIB.song && SIB.song.lines.map(l=>l.pieces.length).join(',')"));
await c.shot("shots/idle-desktop.png");
console.log(await c.ev(`(async()=>{ document.getElementById('bpm').value=120; SIB.startRun(); await new Promise(r=>setTimeout(r,1500)); const ts=SIB.ctx.getOutputTimestamp(); return JSON.stringify({state:SIB.ctx.state, cur:SIB.ctx.currentTime, base:SIB.ctx.baseLatency, out:SIB.ctx.outputLatency, ts, perf:performance.now(), audible:SIB.audibleTime(), sr:SIB.ctx.sampleRate}); })()`));
await sleep(2500); await c.shot("shots/call.png");
console.log("logs", c.logs);
c.close(); srv.close(); process.exit(0);
