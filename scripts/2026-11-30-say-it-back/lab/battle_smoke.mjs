// Load the battle page, walk the menus, and take screenshots of each screen at desktop and phone size.
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const srv = await serve(); const c = await chrome();
const URL = "http://127.0.0.1:8377/battle/index.html?seed=7";
fs.mkdirSync("shots/battle", { recursive: true });
const click = (sel) => c.ev(`document.querySelector(${JSON.stringify(sel)}).click(); 1`);
for (const [name, w, h, mobile] of [["desk", 1100, 800, false], ["phone", 390, 844, true]]) {
  await c.view(w, h, mobile);
  await c.send("Page.navigate", { url: URL }); await sleep(1500);
  await c.shot(`shots/battle/${name}-1-title.png`);
  await click("#start"); await sleep(400); await c.shot(`shots/battle/${name}-2-pick.png`);
  await click('.card[data-id="lottie"]'); await sleep(400); await c.shot(`shots/battle/${name}-3-rival.png`);
  await click('.card[data-id="tosta"]'); await sleep(700); await c.shot(`shots/battle/${name}-4-vs.png`);
  await sleep(3200); await c.shot(`shots/battle/${name}-5-write.png`);
  console.log(name, await c.ev("JSON.stringify({screen: document.body.dataset.screen, phase: document.body.dataset.phase, chips: document.querySelectorAll('.wchip').length})"));
  await click(".wchip"); await sleep(900);
  await c.ev("document.getElementById('fplain').click(); 1"); await sleep(1500);
  await c.shot(`shots/battle/${name}-6-flip.png`);
  console.log(name, await c.ev("JSON.stringify({phase: document.body.dataset.phase, hits: BATTLE.G.flipHits, beat: !!BATTLE.free.F.beat, lock: document.getElementById('flock').disabled})"));
  await click("#flock"); await sleep(4200); await c.shot(`shots/battle/${name}-7-listen.png`);
  await sleep(6500); await c.shot(`shots/battle/${name}-8-take.png`);
  await sleep(5000); await c.shot(`shots/battle/${name}-9-choice.png`);
  console.log(name, await c.ev("JSON.stringify({phase: document.body.dataset.phase, msg: document.getElementById('cmsg').textContent})"));
}
console.log("logs", c.logs.filter((l) => !l.includes("favicon")).slice(0, 12));
c.close(); srv.close(); process.exit(0);
