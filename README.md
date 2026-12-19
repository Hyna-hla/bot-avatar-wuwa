# WuWa 2.5D Resonator Pet · `bot-avatar-wuwa`

**English** | [简体中文](README.zh-CN.md)

An open-source, cross-platform **2.5D Wuthering Waves Desktop & Mobile Pet, Browser Character Maker, and WebGL Component Engine** built for Rovers and developers.

Turn a single front-facing chibi portrait (or 6 transparent layers) into an expressive 2.5D Resonator pet with **3D head-turn parallax, dynamic dual-catchlight eyes, floating astral halos/butterflies, translucent veils, and spring-physics side locks** — running natively as a **borderless Windows Desktop Pet (`.exe`)**, an **Android System Floating Overlay Pet (`.apk`)**, or a **Vue 3 / React / Web Component**, with **0.0% CPU & GPU usage when idle**.

---

## ✨ Key Features

- 🖥️ **Windows Borderless Desktop Pet (`apps/desktop-pet`)**
  - True frameless transparent always-on-top window (strips Windows 11 DWM 1px border frame automatically);
  - **Global cross-app cursor gaze tracking** + **pixel-accurate Alpha click-through** (transparent margins pass clicks straight through to VS Code / browsers / games);
  - Native dragging, `Alt + Wheel` continuous resizing, `Ctrl + Shift + M` Ghost Click-Through Lock, and `Ctrl + Shift + K` instant Resonator cycling.
  - **[Windows v1.4 guide](apps/desktop-pet/README.md)** · Drag to any screen edge to peek, click to return, stroke the head or middle-click to feed. Right-click to configure optional OpenAI or Anthropic chat. The API key stays in memory for the current session. All gestures work offline.
- 📱 **Android Mobile & System Floating Overlay Pet (`apps/mobile-pet`)**
  - **1.8 MB ultra-lean native APK** compatible with **Android 8.0 through Android 16** (strict 4-byte uncompressed `resources.arsc` / `classes.dex` alignment + APK Signature Scheme V1/V2/V3);
  - **`SYSTEM_ALERT_WINDOW` Cross-App Floating Pet**: floats right over your Android Home Screen, chat apps, or browser — drag freely, tap to react, **double-tap on the home screen to switch Resonators**;
  - Interactive app stage with **touch gaze tracking, head-pat gesture, and native accelerometer tilt tracking**.
- ⚡ **Daily Rover Companion Tools (PC & Android)**
  - **Live Waveplate Stamina Tracker (`240` cap, `6 min / pt`)**: 1-click sync, zero-CPU wall-clock recovery calculation, and automatic `180` / `240` cap reminders with character animations;
  - **Solaris Pomodoro Focus Companion (`25 / 45 min`)**: quiet study/work accompaniment with completion cheers (`♪`).
- 🎨 **Open UGC `.json` Character Pack Ecosystem**
  - Ships with **7 polished Resonators**: **Shorekeeper, Aemeath, Qingxiao, Lily, Denia, Rover (Female), and Rover (Male)**;
  - Build any character (Jinhsi, Changli, Camellya, Carlotta, Cartethyia, Zani, etc.) in the browser **Maker** and export a single `.json` pack — **drag-and-drop `.json` straight onto the Windows pet** or tap **`+ Import Pack (.json)`** on Android!
- 💎 **6-Layer 2.5D WebGL 4× SSAA Engine (`@bot-avatar/core`)**
  - 6-stage depth pipeline (`backExtra` → `backShell + back` with look-up chin-shadow culling → `face + wuwaEye` → `hair` → `frontExtra`) with 2× supersampling (**4× SSAA**) and analytical horizon rim anti-aliasing;
  - 9 procedural shader clips (`happy`, `curious` head-tilt, `cheer`, `surprised`, `doze`, `nod`, `shake`, `angry`, `blink`) and 4 held expressions (`neutral`, `happy`, `angry`, `sleepy`).

---

## 🚀 Quick Start

Requires [Node.js >= 20](https://nodejs.org/) and `pnpm`.

```bash
# 1. Install workspace dependencies
pnpm install

# 2. Launch the Windows Desktop Pet immediately on your screen
pnpm pet

# 3. Package standalone portable Windows .exe (apps/desktop-pet/release/WuWaBotPet-win32-x64/WuWaBotPet.exe)
pnpm pet:exe

# 4. Build & verify signed Android .apk (requires JDK 17+; outputs apps/mobile-pet/release/WuWa-Mobile-Pet-v1.2.0.apk)
pnpm pet:apk

# 5. Start the Web Playground & Online Character Maker (http://127.0.0.1:5173)
pnpm dev

# 6. Run the full 32-test automated WebGL + QA suite
pnpm test
```

---

## 📦 Embed `<bot-avatar>` in Web Apps (Vue / React / HTML)

Building a Wuthering Waves Convene tracker, Echo scorer, Wiki, or personal site? Embed any `.json` character pack in 3 lines:

```vue
<script setup>
import { BotAvatar } from '@bot-avatar/vue'
import shorekeeper from './shorekeeper.json'
</script>

<template>
  <BotAvatar :pack="shorekeeper" track="page" eye-style="wuwa" style="width: 220px" />
</template>
```

Full component documentation is available in [`docs/en/`](docs/en/getting-started.md).

---

## 🤝 Contributing New Resonators

We welcome community character packs, bug fixes, and feature PRs! See [CONTRIBUTING.md](CONTRIBUTING.md) for the character creation & automated 9-grid WebGL QA workflow.

---

## ⚖️ License & Fan-Work Disclaimer

- **Source Code**: Licensed under the **[MIT License](LICENSE)** (`packages/*`, `apps/*`, `tools/*`).
- **Non-Commercial Fan-Work Notice**:
  This is a free, non-commercial open-source fan project created for Wuthering Waves players. All Wuthering Waves character designs and names are the intellectual property of **Kuro Games (Guangzhou Kuro Technology Co., Ltd.)**. Built-in Rin / Nadeshiko demo assets belong to their respective copyright holders. **Commercial sale or paid redistribution of character assets or prebuilt packages is strictly prohibited.**
