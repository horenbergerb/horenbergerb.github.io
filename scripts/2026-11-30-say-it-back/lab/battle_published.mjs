// Check a published copy of the battle: one verse played by an exact robot, and the article at phone width.
// usage: node battle_published.mjs [site root]
import { chrome, sleep } from "./cdp.mjs";
const ROOT = process.argv[2] || "http://127.0.0.1:4010";
const c = await chrome();
const waitFor = async (expr, ms) => { const t = performance.now(); while (await c.ev(`!!(${expr})`) !== true) { if (performance.now() - t > ms) throw new Error("timed out: " + expr); await sleep(80); } };
await c.view(390, 844, true);
await c.send("Page.navigate", { url: `${ROOT}/artifacts/say-it-back/battle/?seed=11` }); await sleep(1500);
await c.ev("(()=>{ const o = document.getElementById('offset'); o.value = 0; o.oninput(); BATTLE.start('boo', 'tosta', 2); })(); 1");
await waitFor("document.body.dataset.phase === 'write'", 15000);
await c.ev("document.querySelector('.wchip:not(.mine)').click(); 1"); await waitFor("document.body.dataset.phase === 'flip'", 8000);
await c.ev("document.getElementById('fplain').click(); 1"); await sleep(300); await c.ev("document.getElementById('flock').click(); 1");
await waitFor("BATTLE.G.run && BATTLE.G.run.performer === 'me'", 8000);
await c.ev(`new Promise((res) => { const run = BATTLE.G.run, notes = run.resp.notes.slice(); let i = 0; const iv = setInterval(() => { if (BATTLE.G.run !== run) { clearInterval(iv); res(1); return; } const h = BATTLE.heardNow(); while (i < notes.length && notes[i].time <= h) { BATTLE.press(notes[i].lane, performance.now()); i++; } }, 1); })`);
await waitFor("document.body.dataset.phase === 'choice'", 8000);
console.log("published battle, exact robot:", await c.ev("document.getElementById('cmsg').textContent"));
await c.send("Page.navigate", { url: `${ROOT}/2026/11/30/a-rhythm-game-from-typed-lines.html` }); await sleep(2500);
const m = JSON.parse(await c.ev(`JSON.stringify((() => { const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes('Freestyle battle')); h.scrollIntoView(); const imgs = [...document.querySelectorAll('img')].filter((i) => i.src.includes('battle-')); const tables = [...document.querySelectorAll('table')];
  return { vw: innerWidth, scrollW: document.documentElement.scrollWidth, images: imgs.map((i) => ({ src: i.src.split('/').pop(), ok: i.complete && i.naturalWidth > 0, w: Math.round(i.getBoundingClientRect().width) })), widestTable: Math.max(...tables.map((t) => Math.round(t.getBoundingClientRect().width))), tablesWiderThanScreen: tables.filter((t) => t.getBoundingClientRect().width > innerWidth).length, play: [...document.querySelectorAll('a.play')].map((a) => a.getAttribute('href')) }; })())`));
console.log("article at 390 wide:", JSON.stringify(m));
await sleep(500); await c.shot("shots/battle/post-phone.png");
console.log("logs", c.logs.filter((l) => !l.includes("favicon")).slice(0, 5));
c.close(); process.exit(0);
