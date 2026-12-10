// Drive the demo page in headless Chrome via CDP: hover rows, move pointer, screenshot.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = process.argv[2];
const URL_ = process.argv[3];
const PORT = 9333;
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--use-angle=metal', '--hide-scrollbars', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'rin-cdp-'))}`, '--allow-file-access-from-files',
  '--window-size=1100,720', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.length) break; } catch {}
  await sleep(200);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const logs = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.consoleAPICalled') logs.push(`[console.${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  if (msg.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + JSON.stringify(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.result.value;

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 720, deviceScaleFactor: 2, mobile: false });
await send('Page.navigate', { url: URL_ });
await sleep(1500);

const rects = await evaluate(`JSON.stringify([...document.querySelectorAll('a.row')].map(r => { const b = r.getBoundingClientRect(); const a = r.querySelector('bot-avatar,.avatar').getBoundingClientRect(); return { row: [b.left, b.top, b.width, b.height], av: [a.left, a.top, a.width, a.height] }; }).concat([(() => { const b = document.querySelector('.hero bot-avatar').getBoundingClientRect(); return { hero: [b.left, b.top, b.width, b.height] }; })()]))`);
const R = JSON.parse(rects);
console.log(JSON.stringify(R));

const move = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
const shot = async (name, clip) => {
  const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
  writeFileSync(join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
};

const [r1, r2] = R;
const hero = R[R.length - 1].hero;
const center = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
const listClip = { x: r1.row[0] - 30, y: r1.row[1] - 40, width: r1.row[2] + 60, height: r1.row[3] * 2 + 80 };
const fullClip = { x: 0, y: 0, width: 1100, height: 720 };

const steps = [
  ['00-rest', null],
  ['01-row1-far-right', [r1.row[0] + r1.row[2] - 30, r1.row[1] + r1.row[3] / 2]],
  ['02-row1-on-avatar', center(r1.av)],
  ['03-row1-below-avatar', [r1.av[0] + r1.av[2] / 2, r1.row[1] + r1.row[3] - 3]],
  ['04-row2-left-edge', [r2.row[0] + 3, r2.row[1] + r2.row[3] / 2]],
  ['05-row2-top-right', [r2.row[0] + 220, r2.row[1] + 3]],
  ['06-outside-list', [r1.row[0] + 200, r2.row[1] + r2.row[3] + 140]],
  ['07-hero-topleft', [20, 20]],
  ['08-hero-bottomright', [hero[0] + hero[2] + 150, hero[1] + hero[3] + 150]],
];
for (const [name, pt] of steps) {
  if (pt) await move(...pt);
  await sleep(1300);
  await shot(name, fullClip);
}

// Spring check: sample hero yaw over time after a big jump.
await move(20, 360);
const samples = [];
for (let i = 0; i < 14; i++) {
  samples.push(await evaluate(`(() => { const a = document.querySelector('.hero bot-avatar'); return [Math.round(a.yaw*10)/10, Math.round(a.pitch*10)/10, renderer_active()]; function renderer_active(){ return 0 } })()`));
  await sleep(60);
}
console.log('spring samples (yaw,pitch):', JSON.stringify(samples));
await sleep(1200);
const idle = await evaluate(`(() => { let n = 0; const t0 = performance.now(); return new Promise(r => { const f = () => { n++; if (performance.now() - t0 < 500) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); }); })()`);
console.log('logs:', logs.length ? logs.join('\n') : '(none)');
ws.close();
chrome.kill();
process.exit(0);
