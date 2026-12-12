import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import './stage-assets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const require = createRequire(path.join(appRoot, 'package.json'));

const electronPkgDir = path.dirname(require.resolve('electron/package.json'));
const electronDistDir = path.join(electronPkgDir, 'dist');
if (!fs.existsSync(electronDistDir)) {
  throw new Error(`Electron dist not found at ${electronDistDir}. Run "pnpm install" first.`);
}

const outDir = path.join(appRoot, 'release', 'WuWaBotPet-win32-x64');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. Copy Electron runtime binaries
fs.cpSync(electronDistDir, outDir, { recursive: true });

// 2. Remove default_app.asar and bundle our self-contained desktop pet into resources/app
const defaultAsar = path.join(outDir, 'resources', 'default_app.asar');
if (fs.existsSync(defaultAsar)) fs.rmSync(defaultAsar, { force: true });

const resAppDir = path.join(outDir, 'resources', 'app');
fs.mkdirSync(resAppDir, { recursive: true });

const pkgRaw = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
const runtimePkg = {
  name: 'wuwa-bot-pet',
  productName: 'WuWaBotPet',
  version: pkgRaw.version || '1.0.0',
  description: pkgRaw.description,
  main: 'src/main.cjs',
};
fs.writeFileSync(path.join(resAppDir, 'package.json'), JSON.stringify(runtimePkg, null, 2));
fs.cpSync(path.join(appRoot, 'src'), path.join(resAppDir, 'src'), { recursive: true });
fs.cpSync(path.join(appRoot, 'vendor'), path.join(resAppDir, 'vendor'), { recursive: true });

// 若安装了 koffi，仅拷贝其核心 JS 入口与 win32_x64 预编译二进制（约 400KB），实现零闪烁 DWM 调用
try {
  const koffiPkgPath = require.resolve('koffi/package.json');
  const koffiSrcDir = path.dirname(koffiPkgPath);
  const koffiDestDir = path.join(resAppDir, 'node_modules', 'koffi');
  fs.mkdirSync(path.join(koffiDestDir, 'build', 'koffi'), { recursive: true });
  fs.copyFileSync(path.join(koffiSrcDir, 'package.json'), path.join(koffiDestDir, 'package.json'));
  fs.copyFileSync(path.join(koffiSrcDir, 'index.js'), path.join(koffiDestDir, 'index.js'));
  const binRel = path.join('build', 'koffi', 'win32_x64', 'koffi.node');
  if (fs.existsSync(path.join(koffiSrcDir, binRel))) {
    fs.mkdirSync(path.join(koffiDestDir, 'build', 'koffi', 'win32_x64'), { recursive: true });
    fs.copyFileSync(path.join(koffiSrcDir, binRel), path.join(koffiDestDir, binRel));
  }
} catch {
  // 未安装 koffi 时安全跳过，运行时自动回退 PowerShell DWM 逻辑
}

// 3. Rename electron.exe -> WuWaBotPet.exe on Windows
const srcExe = path.join(outDir, 'electron.exe');
const dstExe = path.join(outDir, 'WuWaBotPet.exe');
if (fs.existsSync(srcExe)) {
  fs.renameSync(srcExe, dstExe);
}

console.log(`[desktop-pet] Standalone Windows app built -> ${dstExe}`);
