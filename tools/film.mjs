// Filmstrip of the hero avatar during a fast head turn (left → right), via CDP.
// usage: node film.mjs <outdir> <url>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = process.argv[2];
const URL_ = process.argv[3];
const PORT = 9334;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--use-angle=metal', '--hide-scrollbars', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rin-film-'))}`, '--allow-file-access-from-files',
  '--window-size=1100,720', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + JSON.stringify(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text));
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') logs.push('[console.error] ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.result.value;

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(1500);
const hero = JSON.parse(await evaluate(`JSON.stringify((() => { const b = document.querySelector('.hero bot-avatar').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })())`));
const pad = hero[2] * 0.15;
const clip = { x: hero[0] - pad, y: hero[1] - pad, width: hero[2] + 2 * pad, height: hero[3] + 2 * pad, scale: 1 };
const state = `(() => { const a = document.querySelector('.hero bot-avatar'); return [performance.now(), a.yaw, a.lockYaw]; })()`;

await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: hero[1] + hero[3] * 0.6 });
await sleep(2500);
await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1095, y: hero[1] + hero[3] * 0.6 });
const t0 = (await evaluate(state))[0];
const meta = [];
for (let i = 0; i < 26; i++) {
  const s = await evaluate(state);
  const r = await send('Page.captureScreenshot', { format: 'png', clip });
  writeFileSync(join(OUT, `f${String(i).padStart(2, '0')}.png`), Buffer.from(r.result.data, 'base64'));
  meta.push({ t: Math.round(s[0] - t0), yaw: +s[1].toFixed(1), lockYaw: +s[2].toFixed(1) });
  await sleep(45);
}
writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta));
console.log(JSON.stringify(meta));
console.log('logs:', logs.length ? logs.join('\n') : '(none)');
ws.close();
chrome.kill();
process.exit(0);
