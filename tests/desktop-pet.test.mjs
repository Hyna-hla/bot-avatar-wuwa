import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const petRoot = path.join(repoRoot, 'apps/desktop-pet');

test('desktop-pet stage-assets bundles @bot-avatar/core, all 7 WuWa packs, and PNG icons', () => {
  execFileSync(process.execPath, [path.join(petRoot, 'scripts/stage-assets.mjs')], {
    cwd: repoRoot,
    stdio: 'pipe',
  });

  const vendorDir = path.join(petRoot, 'vendor');
  assert.ok(fs.existsSync(path.join(vendorDir, 'bot-avatar.js')), 'bot-avatar.js staged');

  const expectedIds = [
    'shorekeeper',
    'aemeath',
    'qingxiao',
    'lily',
    'denia',
    'rover-female',
    'rover-male',
  ];
  for (const id of expectedIds) {
    const packPath = path.join(vendorDir, 'avatars', `${id}.json`);
    assert.ok(fs.existsSync(packPath), `${id}.json staged`);
    const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
    assert.equal(pack.version, 2);
  }

  for (const icon of ['tray-icon.png', 'app-icon.png']) {
    const buf = fs.readFileSync(path.join(vendorDir, icon));
    // Verify valid PNG magic header
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${icon} is valid PNG`);
  }
});

test('desktop-pet main, preload, and renderer HTML exist and wire required IPC channels', () => {
  const mainSrc = fs.readFileSync(path.join(petRoot, 'src/main.cjs'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(petRoot, 'src/preload.cjs'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(petRoot, 'src/index.html'), 'utf8');

  for (const channel of ['pet:state', 'pet:cursor', 'pet:hit', 'pet:drag-start', 'pet:drag-stop', 'pet:context-menu']) {
    assert.ok(mainSrc.includes(channel), `main.cjs handles ${channel}`);
    assert.ok(preloadSrc.includes(channel), `preload.cjs bridges ${channel}`);
  }
  assert.ok(mainSrc.includes('setIgnoreMouseEvents'), 'main.cjs implements transparent click-through');
  assert.ok(mainSrc.includes('getCursorScreenPoint'), 'main.cjs implements global cross-app cursor tracking');
  assert.ok(htmlSrc.includes('<bot-avatar id="pet"'), 'index.html mounts <bot-avatar>');
});
