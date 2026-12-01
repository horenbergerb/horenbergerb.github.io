// Build custom lines inside headless Chrome (single-threaded WebAssembly, as on a page without cross-origin isolation)
// and time it. usage: node browser_build.mjs [url of a published copy] The model comes from Hugging Face on the first run and from Chrome's cache afterwards.
import { serve, chrome, sleep } from "./cdp.mjs";
const srv = await serve(); const c = await chrome();
await c.view(390, 800, true);
const URL_ = process.argv[2] || "http://127.0.0.1:8377/index.html?vendor=/nm/"; const TAG = process.argv[2] ? "published-" : "";
await c.send("Page.navigate", { url: URL_ }); await sleep(2500);
await c.shot(`shots/${TAG}phone-idle.png`);
const text = "My neighbor's cat is plotting something sinister\\nUnbelievable rhythm in the kitchen, yeah\\nStrawberries, blueberries, raspberries, cream\\nTomorrow I will definitely clean the garage and then maybe I will finally learn to play the trombone";
const r = await c.ev(`(async()=>{ document.getElementById('editor').open = true; document.getElementById('text').value = "${text}"; const t = performance.now(); await SIB.buildCustom(); const ms = performance.now() - t;
  return JSON.stringify({ ms, status: document.getElementById('status').textContent, isolated: self.crossOriginIsolated, secure: self.isSecureContext, hasCaches: 'caches' in self, threads: navigator.hardwareConcurrency, lines: SIB.song.lines.map(l => ({ text: l.text, audio: l.wave.length / l.sr, bars: l.bars, pieces: l.pieces.map(p => p.label + ':' + 'EAO'[p.lane] + p.step).join(' ') })) }); })()`);
console.log(r);
const r2 = await c.ev(`(async()=>{ const t = performance.now(); await SIB.buildCustom(); return JSON.stringify({ secondBuildMs: performance.now() - t, audio: SIB.song.lines.reduce((a, l) => a + l.wave.length / l.sr, 0) }); })()`);
console.log(r2);
await c.ev("window.scrollTo(0,0); 1"); await sleep(300); await c.shot(`shots/${TAG}phone-custom.png`);
console.log("logs", c.logs.filter((l) => !l.includes("favicon")).slice(0, 8));
c.close(); srv.close(); process.exit(0);
