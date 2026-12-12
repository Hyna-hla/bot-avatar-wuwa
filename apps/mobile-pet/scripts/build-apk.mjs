import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFrameworkSources } from './generate-framework.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(appRoot, '../..');

function findJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', 'javac.exe'))) {
    return process.env.JAVA_HOME;
  }
  const msRoot = 'C:\\Program Files\\Microsoft';
  if (fs.existsSync(msRoot)) {
    const jdk = fs.readdirSync(msRoot).find((d) => d.startsWith('jdk-'));
    if (jdk) return path.join(msRoot, jdk);
  }
  throw new Error('JDK not found. Set JAVA_HOME to JDK 17+.');
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makeLauncherPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const p = row + 1 + x * 4;
      if (r > 0.96) continue;
      const discA = Math.max(0, Math.min(1, (0.96 - r) * size * 0.4));
      const starDist = Math.pow(Math.abs(nx), 0.58) + Math.pow(Math.abs(ny), 0.58);
      const star = Math.max(0, Math.min(1, (0.82 - starDist) * 7.5));
      const core = Math.max(0, Math.min(1, (0.42 - r) * 5.0));
      const rim = Math.max(0, 1 - Math.abs(r - 0.85) * 11) * 0.72;
      let cr = 18 + 75 * rim;
      let cg = 26 + 195 * rim;
      let cb = 44 + 210 * rim;
      if (star > 0) {
        cr = cr * (1 - star) + (125 + 130 * core) * star;
        cg = cg * (1 - star) + (228 + 25 * core) * star;
        cb = cb * (1 - star) + 255 * star;
      }
      raw[p] = Math.round(Math.min(255, cr));
      raw[p + 1] = Math.round(Math.min(255, cg));
      raw[p + 2] = Math.round(Math.min(255, cb));
      raw[p + 3] = Math.round(discA * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function walkFiles(dir, ext) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full, ext));
    else if (!ext || full.endsWith(ext)) out.push(full);
  }
  return out;
}

const javaHome = findJavaHome();
const javaExe = path.join(javaHome, 'bin', 'java.exe');
const javacExe = path.join(javaHome, 'bin', 'javac.exe');
const jarExe = path.join(javaHome, 'bin', 'jar.exe');
const keytoolExe = path.join(javaHome, 'bin', 'keytool.exe');

// Ensure cached lightweight Google Android compiler tools (aapt2 + dalvik-dx + apksig)
const sdkMini = path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'mini-tools');
const tmpMini = path.join(process.env.LOCALAPPDATA || '', 'Temp', 'opencode', 'android-mini');
fs.mkdirSync(sdkMini, { recursive: true });

for (const f of ['aapt2-win.jar', 'apksig.jar', 'dalvik-dx.jar']) {
  const dst = path.join(sdkMini, f);
  const src = path.join(tmpMini, f);
  if (!fs.existsSync(dst) && fs.existsSync(src)) {
    fs.copyFileSync(src, dst);
  }
}

const aapt2Exe = path.join(sdkMini, 'aapt2.exe');
if (!fs.existsSync(aapt2Exe)) {
  const aapt2Jar = path.join(sdkMini, 'aapt2-win.jar');
  if (!fs.existsSync(aapt2Jar)) throw new Error(`Missing ${aapt2Jar}`);
  execFileSync(jarExe, ['xf', aapt2Jar, 'aapt2.exe'], { cwd: sdkMini, stdio: 'pipe' });
}
const apksigJar = path.join(sdkMini, 'apksig.jar');
const dxJar = path.join(sdkMini, 'dalvik-dx.jar');

// 1. Stage @bot-avatar/core + 7 refined WuWa packs + launcher mipmaps
const vendorAvatars = path.join(appRoot, 'assets', 'vendor', 'avatars');
fs.mkdirSync(vendorAvatars, { recursive: true });
fs.copyFileSync(
  path.join(repoRoot, 'packages/core/src/bot-avatar.js'),
  path.join(appRoot, 'assets', 'vendor', 'bot-avatar.js'),
);
const srcPacks = path.join(repoRoot, 'avatars/wuwa');
for (const f of fs.readdirSync(srcPacks).filter((x) => x.endsWith('.json'))) {
  fs.copyFileSync(path.join(srcPacks, f), path.join(vendorAvatars, f));
}

fs.mkdirSync(path.join(appRoot, 'res', 'mipmap-hdpi'), { recursive: true });
fs.mkdirSync(path.join(appRoot, 'res', 'mipmap-xxhdpi'), { recursive: true });
fs.writeFileSync(path.join(appRoot, 'res', 'mipmap-hdpi', 'ic_launcher.png'), makeLauncherPng(72));
fs.writeFileSync(path.join(appRoot, 'res', 'mipmap-xxhdpi', 'ic_launcher.png'), makeLauncherPng(144));

const buildDir = path.join(appRoot, 'build');
const releaseDir = path.join(appRoot, 'release');
fs.rmSync(buildDir, { recursive: true, force: true });
fs.mkdirSync(path.join(buildDir, 'gen'), { recursive: true });
fs.mkdirSync(path.join(buildDir, 'classes'), { recursive: true });
fs.mkdirSync(path.join(buildDir, 'dex'), { recursive: true });
fs.mkdirSync(path.join(buildDir, 'signer'), { recursive: true });
fs.mkdirSync(releaseDir, { recursive: true });

// 2. Build local AOSP framework-res.apk (0x01) + android-stubs.jar
const fwDir = path.join(buildDir, 'framework');
writeFrameworkSources(fwDir);
const fwResZip = path.join(fwDir, 'fw-res.zip');
const fwResApk = path.join(fwDir, 'framework-res.apk');
execFileSync(aapt2Exe, ['compile', '--dir', path.join(fwDir, 'res'), '-o', fwResZip], { stdio: 'pipe' });
execFileSync(
  aapt2Exe,
  [
    'link',
    '--manifest',
    path.join(fwDir, 'AndroidManifest.xml'),
    '-o',
    fwResApk,
    fwResZip,
  ],
  { stdio: 'pipe' },
);

const stubClassesDir = path.join(fwDir, 'classes');
fs.mkdirSync(stubClassesDir, { recursive: true });
const stubJavaFiles = walkFiles(path.join(fwDir, 'stubs'), '.java');
execFileSync(
  javacExe,
  ['-encoding', 'UTF-8', '--release', '8', '-d', stubClassesDir, ...stubJavaFiles],
  { stdio: 'pipe' },
);
const androidStubsJar = path.join(fwDir, 'android-stubs.jar');
execFileSync(jarExe, ['cf', androidStubsJar, '-C', stubClassesDir, '.'], { stdio: 'pipe' });

// 3. Compile & Link mobile-pet resources + assets via AAPT2
const appResZip = path.join(buildDir, 'app-res.zip');
const unalignedApk = path.join(buildDir, 'unaligned.apk');
execFileSync(aapt2Exe, ['compile', '--dir', path.join(appRoot, 'res'), '-o', appResZip], { stdio: 'pipe' });
execFileSync(
  aapt2Exe,
  [
    'link',
    '-I',
    fwResApk,
    '--manifest',
    path.join(appRoot, 'AndroidManifest.xml'),
    '-A',
    path.join(appRoot, 'assets'),
    '--java',
    path.join(buildDir, 'gen'),
    '-o',
    unalignedApk,
    appResZip,
  ],
  { stdio: 'pipe' },
);

// 4. Compile app Java sources -> .class -> classes.dex via javac (--release 8) + Google Dalvik DX
const appJavaFiles = [
  ...walkFiles(path.join(appRoot, 'java'), '.java'),
  ...walkFiles(path.join(buildDir, 'gen'), '.java'),
];
execFileSync(
  javacExe,
  ['-encoding', 'UTF-8', '--release', '8', '-cp', androidStubsJar, '-d', path.join(buildDir, 'classes'), ...appJavaFiles],
  { stdio: 'pipe' },
);

const dexOut = path.join(buildDir, 'dex', 'classes.dex');
execFileSync(
  javaExe,
  [
    '-cp',
    dxJar,
    'com.android.dx.command.Main',
    '--dex',
    '--min-sdk-version=26',
    `--output=${dexOut}`,
    path.join(buildDir, 'classes'),
  ],
  { stdio: 'pipe' },
);

// 5. Build a byte-exact, 4-byte zipaligned APK (NO 0x0008 data descriptors, NO 9-byte 0x5455 extra timestamp!)
//    Required by Android 11-16 (including Honor MagicOS / Android 16) where resources.arsc & uncompressed entries MUST have dataOffset % 4 === 0!
const unpackDir = path.join(buildDir, 'unpacked');
fs.mkdirSync(unpackDir, { recursive: true });
execFileSync(jarExe, ['xf', unalignedApk], { cwd: unpackDir, stdio: 'pipe' });
fs.copyFileSync(dexOut, path.join(unpackDir, 'classes.dex'));
fs.rmSync(path.join(unpackDir, 'META-INF'), { recursive: true, force: true });

function listRelativePosixFiles(baseDir, curDir = baseDir) {
  const out = [];
  for (const ent of fs.readdirSync(curDir, { withFileTypes: true })) {
    const full = path.join(curDir, ent.name);
    if (ent.isDirectory()) out.push(...listRelativePosixFiles(baseDir, full));
    else out.push(path.relative(baseDir, full).split(path.sep).join('/'));
  }
  return out;
}

function writeAlignedZip(sourceDir, outZipPath) {
  const relFiles = listRelativePosixFiles(sourceDir).sort((a, b) => {
    const rank = (n) =>
      n === 'AndroidManifest.xml' ? 0 : n === 'resources.arsc' ? 1 : n === 'classes.dex' ? 2 : 3;
    return rank(a) - rank(b) || a.localeCompare(b);
  });

  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const name of relFiles) {
    const raw = fs.readFileSync(path.join(sourceDir, name));
    const nameBuf = Buffer.from(name, 'utf8');
    const storeUncompressed =
      name === 'resources.arsc' ||
      name === 'classes.dex' ||
      name.endsWith('.png') ||
      name.endsWith('.webp');

    const compBuf = storeUncompressed ? raw : zlib.deflateRawSync(raw, { level: 9 });
    const method = storeUncompressed ? 0 : 8;
    const crc = crc32(raw);

    // Compute exact 0..3 padding bytes so uncompressed entry payload starts at (offset + 30 + nameLen + pad) % 4 === 0
    const padLen = storeUncompressed ? (4 - ((offset + 30 + nameBuf.length) % 4)) % 4 : 0;
    const extraBuf = Buffer.alloc(padLen, 0);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0); // Local file header signature
    lfh.writeUInt16LE(20, 4);         // Version needed to extract (2.0)
    lfh.writeUInt16LE(0x0800, 6);     // Flags: UTF-8 filename ONLY (zero data-descriptor flag!)
    lfh.writeUInt16LE(method, 8);     // Compression method (0 = STORED, 8 = DEFLATED)
    lfh.writeUInt16LE(0x0000, 10);    // DOS time 00:00:00
    lfh.writeUInt16LE(0x0021, 12);    // DOS date 1980-01-01
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(extraBuf.length, 28);

    const lfhOffset = offset;
    const dataOffset = lfhOffset + 30 + nameBuf.length + extraBuf.length;
    if (storeUncompressed && dataOffset % 4 !== 0) {
      throw new Error(`Internal alignment error on ${name}: dataOffset=${dataOffset}`);
    }

    localChunks.push(lfh, nameBuf, extraBuf, compBuf);
    offset = dataOffset + compBuf.length;

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0); // Central directory file header signature
    cdh.writeUInt16LE(20, 4);         // Version made by
    cdh.writeUInt16LE(20, 6);         // Version needed
    cdh.writeUInt16LE(0x0800, 8);     // Flags: UTF-8
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0x0000, 12);
    cdh.writeUInt16LE(0x0021, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);         // Central dir extra len = 0
    cdh.writeUInt16LE(0, 32);         // Comment len = 0
    cdh.writeUInt16LE(0, 34);         // Disk number = 0
    cdh.writeUInt16LE(0, 36);         // Internal attrs
    cdh.writeUInt32LE(0, 38);         // External attrs
    cdh.writeUInt32LE(lfhOffset, 42);
    centralChunks.push(cdh, nameBuf);
  }

  const cdStart = offset;
  const cdBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(relFiles.length, 8);
  eocd.writeUInt16LE(relFiles.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outZipPath, Buffer.concat([...localChunks, cdBuf, eocd]));
}

function assertSignedApkAlignment(apkPath) {
  const buf = fs.readFileSync(apkPath);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('EOCD not found in signed APK');
  const total = buf.readUInt16LE(eocd + 10);
  let cdOff = buf.readUInt32LE(eocd + 16);
  let sawArsc = false;
  let sawDex = false;
  for (let i = 0; i < total; i++) {
    const flags = buf.readUInt16LE(cdOff + 8);
    const method = buf.readUInt16LE(cdOff + 10);
    const nameLen = buf.readUInt16LE(cdOff + 28);
    const extraLen = buf.readUInt16LE(cdOff + 30);
    const commentLen = buf.readUInt16LE(cdOff + 32);
    const lfhOff = buf.readUInt32LE(cdOff + 42);
    const name = buf.subarray(cdOff + 46, cdOff + 46 + nameLen).toString('utf8');
    const lfhNameLen = buf.readUInt16LE(lfhOff + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOff + 28);
    const dataOff = lfhOff + 30 + lfhNameLen + lfhExtraLen;

    if ((flags & 0x0008) !== 0) {
      throw new Error(`APK entry ${name} still has streaming data-descriptor flag 0x0008`);
    }
    if (name === 'resources.arsc' || name === 'classes.dex' || name.endsWith('.png')) {
      if (method !== 0) throw new Error(`APK entry ${name} must be STORED (method=0), got ${method}`);
      if (dataOff % 4 !== 0) throw new Error(`APK entry ${name} is NOT 4-byte aligned: dataOff=${dataOff} (mod4=${dataOff % 4})`);
    }
    if (name === 'resources.arsc') sawArsc = true;
    if (name === 'classes.dex') sawDex = true;
    cdOff += 46 + nameLen + extraLen + commentLen;
  }
  if (!sawArsc || !sawDex) throw new Error('Signed APK missing resources.arsc or classes.dex');
}

const alignedApk = path.join(buildDir, 'aligned.apk');
writeAlignedZip(unpackDir, alignedApk);

const keystore = path.join(appRoot, 'wuwa-release-key.jks');
if (!fs.existsSync(keystore)) {
  execFileSync(
    keytoolExe,
    [
      '-genkeypair',
      '-v',
      '-keystore',
      keystore,
      '-alias',
      'wuwapet',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass',
      'wuwapet123',
      '-keypass',
      'wuwapet123',
      '-dname',
      'CN=WuWaBotPet, OU=MobilePet, O=BotAvatar, L=Jinzhou, S=Solaris3, C=CN',
    ],
    { stdio: 'pipe' },
  );
}

execFileSync(
  javacExe,
  ['-encoding', 'UTF-8', '-cp', apksigJar, '-d', path.join(buildDir, 'signer'), path.join(__dirname, 'SignAndAlign.java')],
  { stdio: 'pipe' },
);

const outApk = path.join(releaseDir, 'WuWa-Mobile-Pet-v1.0.1.apk');
const verifyLog = execFileSync(
  javaExe,
  [
    '-cp',
    `${path.join(buildDir, 'signer')};${apksigJar}`,
    'SignAndAlign',
    alignedApk,
    outApk,
    keystore,
    'wuwapet',
    'wuwapet123',
  ],
  { stdio: 'pipe' },
).toString('utf8');

assertSignedApkAlignment(outApk);

const stat = fs.statSync(outApk);
console.log(`[mobile-pet] Built & verified Android APK (${(stat.size / 1024 / 1024).toFixed(2)} MB) -> ${outApk}`);
console.log(`[mobile-pet] ${verifyLog.trim()}`);
