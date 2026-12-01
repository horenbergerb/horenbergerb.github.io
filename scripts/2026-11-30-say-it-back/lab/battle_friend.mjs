// A battle between two friends, passed back and forth as links, played by a robot on two pretend devices.
// One headless browser plays both: before each player's turn the page's list of battles (localStorage) is swapped for
// that player's own, and the saved phrases are wiped, so nothing carries over from one "device" to the other except
// the link. Checks that the scores each side sees agree, that a typed phrase is rebuilt on the other device, that a
// link opened by the wrong player or a second time is not played again, and that a rematch carries the tally on.
// usage: node battle_friend.mjs       -> data/battle_friend.json, screenshots in shots/battle/
import { serve, chrome, sleep } from "./cdp.mjs";
import fs from "fs";
const srv = await serve(); const c = await chrome();
const BASE = "http://127.0.0.1:8377/battle/index.html?vendor=/nm/&seed=31";
fs.mkdirSync("shots/battle", { recursive: true });
const now = () => performance.now();
const J = async (expr) => { const v = await c.ev(`JSON.stringify(${expr})`); try { return JSON.parse(v); } catch (e) { throw new Error(`bad result for ${expr}: ${v}`); } };
const click = (sel) => c.ev(`(()=>{ const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'no ' + ${JSON.stringify(sel)}; e.click(); return 1; })()`);
async function waitFor(expr, timeout = 40000, what = expr) { const t = now(); for (;;) { if (await c.ev(`!!(${expr})`) === true) return; if (now() - t > timeout) throw new Error("timed out waiting for " + what + " | " + await c.ev("JSON.stringify({ s: document.body.dataset.screen, p: document.body.dataset.phase, b: document.getElementById('banner').textContent, m: document.getElementById('msg').textContent })") + " | logs " + JSON.stringify(c.logs.slice(-4))); await sleep(60); } }
const stores = { A: null, B: null };
async function device(who, url) { // become that player's device, then open the url
  await c.send("Page.navigate", { url: BASE }); await sleep(700);
  await c.ev(`(async () => { localStorage.removeItem('sayitback.friends'); localStorage.removeItem('sayitback.name'); localStorage.removeItem('sayitback.tts'); localStorage.setItem('sayitback.offset', '0'); ${stores[who] ? `localStorage.setItem('sayitback.friends', ${JSON.stringify(stores[who])});` : ""} await new Promise((r) => { const d = indexedDB.deleteDatabase('sayitback'); d.onsuccess = d.onerror = d.onblocked = () => r(1); }); })()`);
  await c.send("Page.navigate", { url: "about:blank" }); await sleep(200);
  await c.send("Page.navigate", { url: url || BASE }); await sleep(1300);
  await c.ev(`window.T = { g() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); },
    take({ sd = 0 }) { return new Promise((res) => { const run = BATTLE.G.run, notes = run.resp.notes.map((n) => ({ t: n.time + sd * T.g(), lane: n.lane })).sort((a, b) => a.t - b.t); let i = 0;
      const iv = setInterval(() => { if (BATTLE.G.run !== run) { clearInterval(iv); res(i); return; } const h = BATTLE.heardNow(); while (i < notes.length && notes[i].t <= h) { BATTLE.press(notes[i].lane, performance.now()); i++; } }, 1); }); } }; 1`);
}
const leaveDevice = async (who) => { stores[who] = await c.ev("localStorage.getItem('sayitback.friends')"); };
async function myTake(sd) { await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'me'", 240000, "my take"); await c.ev(`T.take({ sd: ${sd} })`); }
const choiceText = () => c.ev("document.getElementById('cmsg').textContent");
async function verse({ chip, type, takes }) { // write, flip the plain line, rap it back; takes = spreads in seconds, keeping the last
  await waitFor("document.body.dataset.phase === 'write'", 60000, "the write phase");
  if (type) { await c.ev(`(()=>{ const i = document.getElementById('wtext'); i.value = ${JSON.stringify(type)}; document.getElementById('wform').requestSubmit(); })(); 1`); await sleep(400); await click("#ttsYes"); } // the page asks before it downloads the voice
  else await click(chip || ".wchip");
  await waitFor("document.body.dataset.phase === 'flip'", 240000, "the flip phase"); await click("#fplain"); await sleep(400); await click("#flock");
  const seen = [];
  for (const [i, sd] of takes.entries()) {
    await myTake(sd);
    if (i === 2) break;
    await waitFor("document.body.dataset.phase === 'choice'", 8000, "the choice after a take"); seen.push(await choiceText());
    await click(i === takes.length - 1 ? '#cbtns [data-i="0"]' : '#cbtns [data-i="1"]');
  }
  await waitFor("document.body.dataset.screen === 'link'", 12000, "the link screen");
  return { takes: seen, link: await c.ev("document.getElementById('linkUrl').value"), title: await c.ev("document.getElementById('linkTitle').textContent"), text: await c.ev("document.getElementById('linkText').textContent") };
}
const verdictNext = async (n) => { await waitFor(`BATTLE.G.rows.length === ${n} && document.getElementById('cbtns').children.length`, 60000, `verdict ${n}`); await sleep(200); const rows = await J("BATTLE.G.rows"); await click('#cbtns [data-i="0"]'); return rows; };
const inboxInfo = () => J("({ screen: document.body.dataset.screen, title: document.getElementById('inboxTitle').textContent, text: document.getElementById('inboxText').textContent })");

const out = { steps: [] };
try {
  await c.view(390, 844, true);
  // A starts a two-verse battle and writes verse one with a ready-made phrase
  await device("A");
  await click("#friend"); await sleep(300); await c.shot("shots/battle/f1-start.png");
  await c.ev("document.getElementById('fname').value = 'Ada'; 1"); await click('[data-v="2"]'); await click('.card[data-id="lottie"]');
  await waitFor("document.body.dataset.phase === 'write'", 20000); await sleep(300); await c.shot("shots/battle/f2-first-verse.png");
  const a1 = await verse({ takes: [0] }); await sleep(300); await c.shot("shots/battle/f3-send.png");
  await leaveDevice("A"); out.steps.push({ who: "A", did: "wrote verse 1", ...a1, linkLength: a1.link.length });
  console.log("A wrote verse 1:", a1.takes[0], "| link of", a1.link.length, "characters |", a1.title);
  // B opens it, joins, answers, and writes verse two with a typed phrase
  await device("B", a1.link);
  const in1 = await inboxInfo(); await c.shot("shots/battle/f4-inbox.png");
  await click("#inboxGo"); await sleep(300); await c.ev("document.getElementById('fname').value = 'Bo'; 1"); await c.shot("shots/battle/f5-join.png"); await click('.card[data-id="tosta"]');
  await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'opp'", 60000, "the replay of A's take"); await sleep(4200); await c.shot("shots/battle/f6-replay.png");
  const replayed = await new Promise(async (res) => { await waitFor("document.querySelector('#mcOpp .pct').textContent", 20000); res(await c.ev("document.querySelector('#mcOpp .pct').textContent")); });
  await myTake(0.03);
  const rowsB1 = await verdictNext(1);
  const b2 = await verse({ type: "Peanut butter jelly sandwich for my lunch", takes: [0.07, 0.01] }); await c.shot("shots/battle/f7-send-back.png");
  await leaveDevice("B"); out.steps.push({ who: "B", did: "answered verse 1, wrote verse 2", inbox: in1, sawAsBest: replayed, rows: rowsB1, ...b2, linkLength: b2.link.length });
  console.log("B saw:", in1.title, "| A's take replayed as", replayed, "| B's rows:", JSON.stringify(rowsB1), "| B's takes:", b2.takes.join(" / "), "| link of", b2.link.length);
  // B opens the link it has already answered: nothing to play
  await device("B", a1.link); out.again = await J("({ screen: document.body.dataset.screen, title: document.getElementById('linkTitle').textContent })"); await leaveDevice("B");
  // A opens B's link: watches B's answer, then B's verse (typed: built on this device), answers, and the battle is over
  await device("A", b2.link);
  const in2 = await inboxInfo(); await click("#inboxGo"); await sleep(400);
  // B's phrase was typed, so A is asked before the voice is downloaded: no, then yes
  const ask = await J("({ shown: !document.getElementById('ttsAsk').hidden, why: document.getElementById('ttsWhy').textContent })"); await c.shot("shots/battle/f9-ask.png");
  await click("#ttsNo"); await sleep(300); ask.afterNo = await J("({ screen: document.body.dataset.screen, note: document.getElementById('inboxNote').textContent })");
  await click("#inboxGo"); await sleep(400); await click("#ttsYes"); out.ask = ask;
  const rowsA1 = await verdictNext(1);
  await waitFor("BATTLE.G.run && BATTLE.G.run.performer === null", 240000, "B's flip (after the typed phrase is built here)");
  const built = await J("({ text: BATTLE.G.line.text, owner: BATTLE.G.line.owner, syllables: BATTLE.G.line.pieces.length })");
  await myTake(0);
  const rowsA2 = await verdictNext(2);
  await waitFor("document.body.dataset.screen === 'final'", 8000); await sleep(300); await c.shot("shots/battle/f8-final.png");
  const finA = await J("({ title: document.getElementById('finalTitle').textContent, say: document.getElementById('finalSay').textContent, mode: document.body.dataset.final })");
  await click("#sendResult"); await sleep(200); const a3 = await c.ev("document.getElementById('linkUrl').value");
  await leaveDevice("A"); out.steps.push({ who: "A", did: "saw B's answer, answered verse 2", inbox: in2, rebuilt: built, rows: rowsA2, final: finA, link: a3, linkLength: a3.length });
  console.log("A saw:", in2.title, "| rows after B's answer:", JSON.stringify(rowsA1), "| typed phrase rebuilt:", JSON.stringify(built), "| A's rows:", JSON.stringify(rowsA2), "|", finA.title, "| link of", a3.length);
  // A opens its own outgoing link: it should just be told to wait
  await device("A", a3); out.own = await J("({ screen: document.body.dataset.screen, title: document.getElementById('linkTitle').textContent })"); await leaveDevice("A");
  // B opens the last link: watches A's answer, sees the result, asks for a rematch and writes verse one of it
  await device("B", a3);
  const in3 = await inboxInfo(); await click("#inboxGo"); await sleep(400);
  if (await c.ev("!document.getElementById('ttsAsk').hidden")) await click("#ttsYes"); // this pretend device was wiped, so B's own typed phrase has to be built again
  const rowsB2 = await verdictNext(2);
  await waitFor("document.body.dataset.screen === 'final'", 8000); await sleep(300);
  const finB = await J("({ title: document.getElementById('finalTitle').textContent, say: document.getElementById('finalSay').textContent, mode: document.body.dataset.final })");
  await click("#rematch");
  const b4 = await verse({ takes: [0.02] });
  const re = await J("(async () => { const m = await import('./friend.js'); const L = await m.decodeBattle(document.getElementById('linkUrl').value.split('#b=')[1], BATTLE.CHARS); return { to: L.to, fw: L.fw, s: L.s, n: L.n, turns: L.t.length, players: L.p.map((p) => p.n) }; })()").catch(() => null);
  const re2 = JSON.parse(await c.ev("(async () => { const m = await import('./friend.js'); const L = await m.decodeBattle(document.getElementById('linkUrl').value.split('#b=')[1], BATTLE.CHARS); return JSON.stringify({ to: L.to, fw: L.fw, s: L.s, n: L.n, turns: L.t.length, players: L.p.map((p) => p.n) }); })()"));
  await leaveDevice("B"); out.steps.push({ who: "B", did: "saw A's answer and the result, started a rematch", inbox: in3, rows: rowsB2, final: finB, rematch: re2, linkLength: b4.link.length });
  console.log("B saw:", in3.title, "| B's rows:", JSON.stringify(rowsB2), "|", finB.title, "| rematch link:", JSON.stringify(re2), "of", b4.link.length);
  // a damaged link
  await device("A", BASE + "#b=zNotARealLink"); out.bad = await J("({ screen: document.body.dataset.screen, note: document.getElementById('titleNote').textContent })");
  const flip = (rows) => rows.map((r) => [r.theirs, r.mine]);
  out.agree = JSON.stringify(rowsA2.map((r) => [r.mine, r.theirs])) === JSON.stringify(flip(rowsB2));
  console.log("both devices have the same scores:", out.agree, "| answered link opened again:", JSON.stringify(out.again), "| own link opened:", JSON.stringify(out.own), "| damaged link:", JSON.stringify(out.bad));
} catch (e) { console.log("FAILED:", e.message); out.failed = e.message; await c.shot("shots/battle/f-failed.png"); }
out.logs = c.logs.filter((l) => !l.includes("favicon"));
fs.writeFileSync("data/battle_friend.json", JSON.stringify(out, null, 1));
console.log("logs", out.logs.slice(0, 8));
c.close(); srv.close(); process.exit(0);
