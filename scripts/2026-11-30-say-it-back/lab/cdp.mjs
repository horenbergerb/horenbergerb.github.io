// A static server for ../game (and node_modules at /nm/) plus a headless Chrome driven over the DevTools protocol.
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const here = path.dirname(new URL(import.meta.url).pathname);
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".wav": "audio/wav", ".wasm": "application/wasm", ".bin": "application/octet-stream" };
export function serve(port = 8377) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    const file = p.startsWith("/nm/") ? path.join(here, "node_modules", p.slice(4)) : path.join(here, "../game", p);
    if (!file.startsWith(path.join(here, "..")) && !file.startsWith(here)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => { if (err) { res.writeHead(404).end("not found"); return; } res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" }).end(data); });
  });
  return new Promise((r) => srv.listen(port, "127.0.0.1", () => r(srv)));
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function chrome(port = 9379) {
  const proc = spawn("/usr/bin/google-chrome", ["--headless=new", `--remote-debugging-port=${port}`, "--no-first-run", "--disable-gpu", "--autoplay-policy=no-user-gesture-required", `--user-data-dir=${here}/chrome-profile`, "about:blank"], { stdio: "ignore" });
  let targets;
  for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); } }
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") logs.push("EXC " + JSON.stringify(m.params.exceptionDetails).slice(0, 500)); else if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) logs.push(m.params.type + " " + JSON.stringify(m.params.args.map((a) => a.value ?? a.description)).slice(0, 400)); else if (m.method === "Network.responseReceived" && m.params.response.status >= 400) logs.push("HTTP " + m.params.response.status + " " + m.params.response.url); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) return "EVAL-EXC " + JSON.stringify(r.result.exceptionDetails).slice(0, 500); return r.result.result.value; };
  const shot = async (file) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(r.result.data, "base64")); };
  const view = (w, h, mobile) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await send("Runtime.enable"); await send("Network.enable"); await send("Page.enable");
  return { send, ev, shot, view, logs, close: () => { ws.close(); proc.kill(); } };
}
