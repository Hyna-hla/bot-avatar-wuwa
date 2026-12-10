// Run tools/maker-test.html headless: build a pack from two images, screenshot the pose grid,
// print rig + notes, optionally save the pack.
// usage: node tools/maker-run.mjs <url or path of maker-test.html?...> <out.png> [pack.json]
import { writeFileSync } from 'node:fs';
import { findBrowserExecutable, withHeadlessPage } from './lib/chrome-cdp.mjs';

const [URL_, PNG, PACK] = process.argv.slice(2);
if (!URL_ || !PNG) {
  console.error('usage: node tools/maker-run.mjs <url or path of maker-test.html?...> <out.png> [pack.json]');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const executablePath = findBrowserExecutable();

await withHeadlessPage(async ({ navigate, evaluate, screenshot, setViewport, logs }) => {
  await navigate(URL_);
  for (let i = 0; i < 240 && !(await evaluate('!!window.__done')); i++) await sleep(250);
  const err = await evaluate('window.__error || ""');
  const out = await evaluate('document.getElementById("out").textContent');
  const size = await evaluate('[document.documentElement.scrollWidth, document.documentElement.scrollHeight]');
  await setViewport(Math.max(1400, size[0]), size[1], 1);
  await sleep(800);
  writeFileSync(PNG, await screenshot({ captureBeyondViewport: true }));
  if (PACK) writeFileSync(PACK, await evaluate('JSON.stringify(window.__pack || null)'));
  const filteredLogs = logs.filter((l) => l.startsWith('[exception]') || l.startsWith('[console.error]') || l.startsWith('[console.warning]'));
  console.log(err ? 'ERROR ' + err : out);
  console.log('logs:', filteredLogs.length ? filteredLogs.join('\n') : '(none)');
}, { width: 1400, height: 900, executablePath });
