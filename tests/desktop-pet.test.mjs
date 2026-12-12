import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const petRoot = path.join(repoRoot, 'apps/desktop-pet');
const mobileRoot = path.join(repoRoot, 'apps/mobile-pet');

test('desktop-pet stage-assets bundles @bot-avatar/core, all 7 WuWa packs (with SSAA & chin-shadow cull), and PNG icons', () => {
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
    assert.equal(pack.rig.supersample, 2, `${id} enables 2x supersampling anti-aliasing`);
    assert.equal(pack.rig.backShell?.minDepth, 0, `${id} tapers lower backShell depth to 0 under chin`);
    assert.ok(pack.rig.backShell?.chinInset >= 0.25, `${id} insets lower backShell behind chin`);
    assert.ok(pack.rig.backShell?.rimFeather > 0, `${id} enables analytical backShell horizon rim feathering`);
  }

  for (const icon of ['tray-icon.png', 'app-icon.png']) {
    const buf = fs.readFileSync(path.join(vendorDir, icon));
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${icon} is valid PNG`);
  }
});

test('desktop-pet removes Win11 DWM border and uses high-FPS setPosition drag loop', () => {
  const mainSrc = fs.readFileSync(path.join(petRoot, 'src/main.cjs'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(petRoot, 'src/preload.cjs'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(petRoot, 'src/index.html'), 'utf8');

  for (const channel of ['pet:state', 'pet:cursor', 'pet:hit', 'pet:drag-start', 'pet:drag-stop', 'pet:context-menu']) {
    assert.ok(mainSrc.includes(channel), `main.cjs handles ${channel}`);
    assert.ok(preloadSrc.includes(channel), `preload.cjs bridges ${channel}`);
  }
  assert.ok(mainSrc.includes('DwmSetWindowAttribute'), 'main.cjs strips Win11 DWM 1px window border');
  assert.ok(mainSrc.includes('thickFrame: false') && mainSrc.includes('roundedCorners: false'), 'disables thickFrame & roundedCorners');
  assert.ok(mainSrc.includes('win.setPosition(nx, ny, false)'), 'uses fast Win32 setPosition during high-FPS drag');
  assert.ok(mainSrc.includes('setIgnoreMouseEvents'), 'main.cjs implements transparent click-through');
  assert.ok(htmlSrc.includes('<bot-avatar id="pet"'), 'index.html mounts <bot-avatar>');
});

test('mobile-pet Android APK project wires MainActivity, FloatingPetService overlay, and mobile stage', () => {
  const manifest = fs.readFileSync(path.join(mobileRoot, 'AndroidManifest.xml'), 'utf8');
  const mainJava = fs.readFileSync(path.join(mobileRoot, 'java/com/botavatar/wuwa/mobile/MainActivity.java'), 'utf8');
  const svcJava = fs.readFileSync(path.join(mobileRoot, 'java/com/botavatar/wuwa/mobile/FloatingPetService.java'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(mobileRoot, 'assets/index.html'), 'utf8');
  const overlayHtml = fs.readFileSync(path.join(mobileRoot, 'assets/overlay.html'), 'utf8');

  assert.ok(manifest.includes('SYSTEM_ALERT_WINDOW'), 'manifest declares SYSTEM_ALERT_WINDOW');
  assert.ok(manifest.includes('.FloatingPetService'), 'manifest registers FloatingPetService');
  assert.ok(mainJava.includes('Sensor.TYPE_ACCELEROMETER'), 'MainActivity supports tilt sensor gaze tracking');
  assert.ok(svcJava.includes('TYPE_APPLICATION_OVERLAY'), 'FloatingPetService uses TYPE_APPLICATION_OVERLAY');
  assert.ok(indexHtml.includes('<bot-avatar id="pet"'), 'mobile index.html mounts <bot-avatar>');
  assert.ok(overlayHtml.includes('<bot-avatar id="pet"'), 'mobile overlay.html mounts <bot-avatar>');

  const apkPath = path.join(mobileRoot, 'release/WuWa-Mobile-Pet-v1.0.0.apk');
  if (fs.existsSync(apkPath)) {
    const buf = fs.readFileSync(apkPath);
    // ZIP local file header magic PK\x03\x04
    assert.deepEqual([...buf.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04], 'APK has valid ZIP header');
    const ascii = buf.toString('latin1');
    for (const entry of [
      'AndroidManifest.xml',
      'classes.dex',
      'resources.arsc',
      'assets/index.html',
      'assets/overlay.html',
      'assets/vendor/bot-avatar.js',
      'assets/vendor/avatars/aemeath.json',
      'assets/vendor/avatars/qingxiao.json',
      'assets/vendor/avatars/denia.json',
      'assets/vendor/avatars/shorekeeper.json',
    ]) {
      assert.ok(ascii.includes(entry), `APK contains ${entry}`);
    }
  }
});
