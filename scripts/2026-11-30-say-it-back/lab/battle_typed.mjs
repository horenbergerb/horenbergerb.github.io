// The battle with a phrase the player types: built in the browser with the speech model, in the player's MC's voice,
// then flipped, rapped back, and offered again from the device's storage in the next battle.
// usage: node battle_typed.mjs       (the model comes from Hugging Face on the first run, from Chrome's cache afterwards)
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const srv = await serve(); const c = await chrome();
const now = () => performance.now();
const J = async (expr) => JSON.parse(await c.ev(`JSON.stringify(${expr})`));
async function waitFor(expr, timeout, what = expr) { const t = now(); for (;;) { if (await c.ev(`!!(${expr})`) === true) return now() - t; if (now() - t > timeout) throw new Error("timed out waiting for " + what + " | " + await c.ev("(document.getElementById('wstatus') || document.getElementById('status')).textContent") + " | logs " + JSON.stringify(c.logs.slice(-4))); await sleep(100); } }
const out = {};
try {
  await c.view(390, 844, true);
  await c.send("Page.navigate", { url: "http://127.0.0.1:8377/battle/index.html?vendor=/nm/&seed=3" }); await sleep(1500);
  await c.ev("indexedDB.deleteDatabase('sayitback'); localStorage.removeItem('sayitback.tts'); BATTLE.start('tosta', 'boo', 2); 1");
  await waitFor("document.body.dataset.phase === 'write'", 15000);
  const type = (text) => c.ev(`(()=>{ const i = document.getElementById('wtext'); i.value = ${JSON.stringify(text)}; document.getElementById('wform').requestSubmit(); })(); 1`);
  // the page asks before it downloads the voice: say no first, then yes
  await type("Peanut butter jelly sandwich for my lunch"); await sleep(400);
  out.asked = await J("({ shown: !document.getElementById('ttsAsk').hidden, why: document.getElementById('ttsWhy').textContent })"); await c.shot("shots/battle/d0-ask.png");
  await c.ev("document.getElementById('ttsNo').click(); 1"); await sleep(1500);
  out.afterNo = await J("({ phase: document.body.dataset.phase, status: document.getElementById('wstatus').textContent, modelRequests: performance.getEntriesByType('resource').filter((r) => /huggingface|kokoro|onnx/.test(r.name)).length })");
  await type("Peanut butter jelly sandwich for my lunch"); await sleep(400); await c.ev("document.getElementById('ttsYes').click(); 1");
  await sleep(1500); await c.shot("shots/battle/d1-building.png");
  out.buildMs = Math.round(await waitFor("document.body.dataset.phase === 'flip'", 240000, "the typed phrase to be spoken"));
  out.line = await J("({ text: BATTLE.G.line.text, owner: BATTLE.G.line.owner, seconds: +(BATTLE.G.line.wave.length / BATTLE.G.line.sr).toFixed(2), pads: [...document.querySelectorAll('#fboard .fpad')].map((p) => p.firstChild.textContent), lanes: BATTLE.G.line.pieces.map((p) => 'EAO'[p.lane]).join('') })");
  await c.ev("document.getElementById('fplain').click(); 1"); await sleep(1500); await c.shot("shots/battle/d2-typed-flip.png");
  await c.ev("document.getElementById('flock').click(); 1");
  await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'me'", 10000);
  await c.ev(`new Promise((res) => { const run = BATTLE.G.run, notes = run.resp.notes.slice(); let i = 0; const iv = setInterval(() => { if (BATTLE.G.run !== run) { clearInterval(iv); res(1); return; } const h = BATTLE.heardNow(); while (i < notes.length && notes[i].time <= h) { BATTLE.press(notes[i].lane, performance.now()); i++; } }, 1); })`);
  await waitFor("document.body.dataset.phase === 'choice'", 10000);
  out.take = await c.ev("document.getElementById('cmsg').textContent");
  // leave, start again: the phrase should be offered from storage, and a second typed phrase should need no download
  await c.ev("document.getElementById('quit').click(); 1"); await sleep(400);
  await c.ev("BATTLE.start('tosta', 'boo', 2); 1"); await waitFor("document.body.dataset.phase === 'write'", 15000);
  out.offeredAgain = await J("[...document.querySelectorAll('.wchip.mine')].map((b) => b.textContent)");
  out.askedAgain = await J("!document.getElementById('ttsAsk').hidden");
  await type("I would like to tell you every single thing that I ate for breakfast on the seventh of November");
  out.secondBuildMs = Math.round(await waitFor("document.body.dataset.phase === 'flip'", 240000, "the long phrase"));
  out.long = await J("({ text: BATTLE.G.line.text, syllables: BATTLE.G.line.pieces.length, status: document.getElementById('wstatus').textContent })");
  // reload: are both kept?
  await c.send("Page.navigate", { url: "http://127.0.0.1:8377/battle/index.html?vendor=/nm/&seed=3" }); await sleep(1500);
  await c.ev("BATTLE.start('lottie', 'boo', 2); 1"); await waitFor("document.body.dataset.phase === 'write'", 15000);
  out.afterReload = await J("[...document.querySelectorAll('.wchip.mine')].map((b) => b.textContent)");
  await c.ev("document.querySelector('.wchip.mine').click(); 1"); await waitFor("document.body.dataset.phase === 'flip'", 8000);
  out.borrowedVoice = await J("({ owner: BATTLE.G.line.owner, me: BATTLE.G.me.id })");
  // the first game asks too
  await c.send("Page.navigate", { url: "http://127.0.0.1:8377/index.html?vendor=/nm/" }); await sleep(2000);
  await c.ev("localStorage.removeItem('sayitback.tts'); document.getElementById('editor').open = true; document.getElementById('text').value = 'One two three four'; document.getElementById('build').click(); 1"); await sleep(400);
  const shown = await J("!document.getElementById('ttsAsk').hidden"); await c.shot("shots/battle/d3-first-game-ask.png");
  await c.ev("document.getElementById('ttsNo').click(); 1"); await sleep(600);
  out.firstGame = { asked: shown, afterNo: await c.ev("document.getElementById('status').textContent") };
  await c.ev("document.getElementById('build').click(); 1"); await sleep(400); await c.ev("document.getElementById('ttsYes').click(); 1");
  await waitFor("/^Built 1 line/.test(document.getElementById('status').textContent)", 240000, "the first game to build a line");
  out.firstGame.afterYes = await c.ev("document.getElementById('status').textContent");
} catch (e) { out.failed = e.message; await c.shot("shots/battle/d-failed.png"); }
out.logs = c.logs.filter((l) => !l.includes("favicon")).slice(0, 8);
console.log(JSON.stringify(out, null, 1));
fs.writeFileSync("data/battle_typed.json", JSON.stringify(out, null, 1));
c.close(); srv.close(); process.exit(0);
