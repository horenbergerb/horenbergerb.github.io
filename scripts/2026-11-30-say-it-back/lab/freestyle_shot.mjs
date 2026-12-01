// A phone-size screenshot of freestyle mode with a few taps recorded into the loop. usage: node freestyle_shot.mjs
import { serve, chrome, sleep } from "./cdp.mjs";
const srv = await serve(); const c = await chrome();
await c.view(390, 844, true); await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await c.send("Page.navigate", { url: "http://127.0.0.1:8377/index.html" }); await sleep(2500);
await c.ev("document.getElementById('modeFree').click(); SIB.free.setBank(3); document.getElementById('frec').click(); 1"); await sleep(600);
const pads = JSON.parse(await c.ev("JSON.stringify([...document.getElementById('fboard').children].map(p => { const b = p.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }))"));
for (const k of [7, 7, 2, 0, 1, 5, 6, 7]) { c.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pads[k][0], y: pads[k][1] }] }); await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(k === 7 ? 340 : 510); }
await sleep(200); await c.shot("shots/f-portrait-real.png");
c.close(); srv.close(); process.exit(0);
