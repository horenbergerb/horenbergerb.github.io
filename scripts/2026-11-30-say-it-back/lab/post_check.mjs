// Check a published article at phone width: images load, nothing is wider than the screen, links resolve.
// usage: node post_check.mjs <path of the article> [site root]
import { chrome, sleep } from "./cdp.mjs";
const ROOT = process.argv[3] || "http://127.0.0.1:4010", PATH = process.argv[2];
const c = await chrome();
await c.view(390, 844, true);
await c.send("Page.navigate", { url: ROOT + PATH }); await sleep(2500);
const m = JSON.parse(await c.ev(`JSON.stringify((() => { const imgs = [...document.querySelectorAll('.post-content img')], tables = [...document.querySelectorAll('.post-content table')];
  return { title: document.querySelector('h1')?.textContent.trim(), vw: innerWidth, scrollW: document.documentElement.scrollWidth, images: imgs.length, broken: imgs.filter((i) => !(i.complete && i.naturalWidth > 0)).map((i) => i.src), tables: tables.length, tablesWiderThanScreen: tables.filter((t) => t.getBoundingClientRect().width > innerWidth).length, h2: [...document.querySelectorAll('.post-content h2')].map((h) => h.textContent), links: [...new Set([...document.querySelectorAll('.post-content a')].map((a) => a.href).filter((h) => h.startsWith(location.origin)))] }; })())`));
const bad = [];
for (const l of m.links) { const r = await fetch(l, { method: "HEAD" }); if (!r.ok) bad.push(r.status + " " + l); }
console.log(JSON.stringify({ ...m, links: m.links.length, deadLinks: bad }, null, 1));
await c.shot("shots/battle/post-top.png");
console.log("logs", c.logs.filter((l) => !l.includes("favicon")).slice(0, 5));
c.close(); process.exit(0);
