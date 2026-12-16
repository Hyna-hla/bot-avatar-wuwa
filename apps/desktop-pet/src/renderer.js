'use strict';

(() => {
  const pet = document.getElementById('pet');
  const stage = document.getElementById('stage');
  const bubble = document.getElementById('bubble');
  const hud = document.getElementById('hud');
  const quickDock = document.getElementById('quickDock');
  const dockMenu = document.getElementById('dockMenu');
  const chatCapsule = document.getElementById('chat-capsule');
  const chatInput = document.getElementById('chatInput');
  const chatPanel = document.getElementById('chatPanel');
  const chatLog = document.getElementById('chatLog');
  const chatTitle = document.getElementById('chatTitle');
  const chatChips = document.getElementById('chatChips');
  const hudText = document.getElementById('hudText');
  const wpQuick = document.getElementById('wpQuick');
  let chatOpen = false;
  let chatBusy = false;
  let hasWaveplates = false;

  pet.unbindTracking?.();

  let currentState = {
    character: 'aemeath',
    characterName: '爱弥斯',
    size: 220,
    followCursor: true,
    lockedClickThrough: false,
  };

  const REACTIONS = [
    { clip: 'wink', lines: ['眨眨眼~ 收到我的信号了吗？', '哼哼，默契满分~ 😉'] },
    { clip: 'starry', lines: ['共鸣频率上升中！✦', '发现好东西啦！', '眼睛亮晶晶~'] },
    { clip: 'happy', lines: ['今天也很开心！', '收到你的信号啦~ ♪'] },
    { clip: 'cheer', lines: ['为你加油打气~ ♪', '冲呀漂泊者！', '状态满格！'] },
    { clip: 'greet', lines: ['你好呀漂泊者！', '随时听候调遣~'] },
    { clip: 'curious', lines: ['嗯？怎么啦？', '歪头盯——'] },
    { clip: 'shy', lines: ['呜…别一直盯着看啦…', '有点不好意思呢…'] },
    { clip: 'surprised', lines: ['哇！发现声匣了吗？！', '精神一振！'] },
    { clip: 'doze', lines: ['呼…差点睡着了…', '唔…我没打瞌睡哦！'] },
    { clip: 'angry', lines: ['别戳太多下啦！', '哼！(鼓脸)'] },
  ];
  let reactionIdx = 0;
  let toastTimer = 0;
  let dockHideTimer = 0;
  let dockVisible = false;

  // Q 版漫符粒子：摸头💖 / 单击随机 / 摇晃💫 / 瞌睡💤 / 应援❗（纯 CSS 动画，上限 6 颗）
  const emoteLayer = document.getElementById('emote-layer');
  const EMOTE_GLYPHS = { happy: '💖', love: '💕', dizzy: '💫', sleepy: '💤', alert: '❗', question: '❓', sweat: '💧', angry: '💢', butterfly: '🦋' };
  function spawnEmote(kind, x, y) {
    const glyph = EMOTE_GLYPHS[kind] || EMOTE_GLYPHS.happy;
    if (emoteLayer.childElementCount >= 6) emoteLayer.firstElementChild.remove();
    const box = pet.getBoundingClientRect();
    const px = typeof x === 'number' ? x : box.left + box.width * 0.5;
    const py = typeof y === 'number' ? y : box.top + box.height * 0.18;
    const el = document.createElement('span');
    el.className = 'emote';
    el.textContent = glyph;
    el.style.left = `${px}px`;
    el.style.top = `${py}px`;
    el.style.setProperty('--tilt', `${(Math.random() * 28 - 14).toFixed(1)}deg`);
    el.addEventListener('animationend', () => el.remove(), { once: true });
    emoteLayer.appendChild(el);
  }

  function showToast(text, duration) {
    if (!text) return;
    bubble.textContent = text;
    bubble.classList.add('visible');
    clearTimeout(toastTimer);
    const ms = typeof duration === 'number'
      ? duration
      : Math.min(6500, Math.max(2000, 1400 + String(text).length * 55));
    toastTimer = setTimeout(() => bubble.classList.remove('visible'), ms);
    if (!currentState.suspended) voice.speak(ttsMode, text);
  }

  let ttsMode = 'off';
  let sfxMute = false;
  let audioCtx;
  const context = () => audioCtx ??= new AudioContext();
  const voice = createVoicePlayer({ context, amplitude: value => pet.setVoiceAmplitude(value) });
  window.addEventListener('pagehide', voice.stop);

  let pokeCombo = 0;
  let lastPokeAt = 0;

  function playMochiBloop(combo = 1) {
    if (sfxMute) return;
    try {
      context();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      // 连击越高音调越清脆上扬，封顶 12 连击防刺耳
      const baseFreq = 340 + Math.min(12, combo) * 28;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.75, now + 0.085);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch {
      // 无声卡环境安全忽略
    }
  }

  function handleMochiClickCombo() {
    const now = performance.now();
    pokeCombo = (now - lastPokeAt < 1400) ? (pokeCombo + 1) : 1;
    lastPokeAt = now;
    playMochiBloop(pokeCombo);

    if (pokeCombo >= 10 && pokeCombo % 5 === 0) {
      pet.play?.('angry');
      pet.poke?.(0.22);
      if (typeof spawnEmote === 'function') spawnEmote('angry');
      showToast('呜…脸颊要被你戳扁啦！', 2200);
      return true; // 已接管高连击彩蛋反应
    }
    if (pokeCombo === 5) {
      pet.play?.('shy');
      pet.poke?.(0.16);
      if (typeof spawnEmote === 'function') spawnEmote('happy');
      showToast('怎、怎么一直戳我呀…', 2200);
      return true;
    }
    return false;
  }

  function bounds(el, pad = 0) {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { left: left - pad, top: top - pad, right: right + pad, bottom: bottom + pad };
  }

  let zones = [];
  function updateZones() {
    zones = [];
    if (chatOpen) {
      zones.push(bounds(chatCapsule, 5));
      zones.push(bounds(chatPanel, 5));
    }
    if (dockVisible) {
      zones.push(bounds(quickDock, 5));
      if (wpQuick.offsetWidth) zones.push(bounds(wpQuick, 4));
    }
    window.petAPI.setHitZones(zones);
  }

  function isPointInDock(x, y) {
    return zones.some(r => x >= r.left && x < r.right && y >= r.top && y < r.bottom);
  }

  function setDockVisible(show) {
    if (show) {
      clearTimeout(dockHideTimer);
      dockHideTimer = 0;
      if (dockVisible) return;
      dockVisible = true;
      quickDock.classList.add('visible');
      hud.classList.toggle('dock-hover', hasWaveplates);
      updateZones();
    } else if (dockVisible && !dockHideTimer) {
      dockHideTimer = setTimeout(() => {
        dockHideTimer = 0;
        dockVisible = false;
        quickDock.classList.remove('visible');
        hud.classList.remove('dock-hover');
        updateZones();
      }, 380);
    }
  }

  const chooseCharacter = createCharacterLoader({
    load: id => window.petAPI.loadPack(id),
    define: (id, pack) => window.BotAvatar.define(id, pack),
    release: id => window.BotAvatar.undefine(id),
    select: id => {
      if (pet.getAttribute('rig') !== id) pet.setAttribute('rig', id);
    },
    failed: error => {
      console.error(error);
      showToast('角色加载失败', 2200);
    },
  });

  // Read the first WebGL frame synchronously, before the compositor discards it.
  // The normalized silhouette survives resizing. Only the CSS bounds change.
  let silhouette = null;
  let revision = 0;
  let fallbackImage = null;
  function maskBounds() {
    if (!fallbackImage) return bounds(pet.canvas);
    const { left, top, width, height } = pet.getBoundingClientRect();
    const pad = (1 - fallbackImage.zoom) / 2;
    return { left: left + pad * width, top: top + pad * height,
      right: left + (1 - pad) * width, bottom: top + (1 - pad) * height };
  }
  function publishMask() {
    window.petAPI.sendAlphaMask(silhouette && { mask: silhouette, rect: maskBounds(), revision });
  }
  pet.addEventListener('load', () => {
    fallbackImage = null;
    bakeAlphaMask64(pet.canvas);
  });
  pet.addEventListener('avatar-fallback', ({ detail }) => {
    const img = new Image();
    fallbackImage = { img, zoom: detail.zoom };
    silhouette = null;
    publishMask();
    img.onload = () => {
      if (fallbackImage?.img === img) bakeAlphaMask64(img);
    };
    img.src = detail.flat;
  });
  pet.canvas.addEventListener('webglcontextlost', () => window.petAPI.graphicsLost(), { once: true });
  new ResizeObserver(() => {
    if (silhouette) publishMask();
  }).observe(pet.canvas);
  window.addEventListener('resize', () => {
    if (silhouette) publishMask();
    updateZones();
  });
  const MASK_DIM = 64;
  const maskOffscreen = document.createElement('canvas');
  maskOffscreen.width = MASK_DIM;
  maskOffscreen.height = MASK_DIM;
  const maskCtx = maskOffscreen.getContext('2d', { willReadFrequently: true });

  function bakeAlphaMask64(srcCanvas) {
    if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return;
    maskCtx.clearRect(0, 0, MASK_DIM, MASK_DIM);
    maskCtx.drawImage(srcCanvas, 0, 0, MASK_DIM, MASK_DIM);
    const raw = maskCtx.getImageData(0, 0, MASK_DIM, MASK_DIM).data;
    const rawGrid = new Uint8Array(MASK_DIM * MASK_DIM);
    let opaqueCount = 0;
    for (let i = 0; i < MASK_DIM * MASK_DIM; i++) {
      if (raw[i * 4 + 3] >= 22) {
        rawGrid[i] = 1;
        opaqueCount++;
      }
    }
    if (!opaqueCount) {
      silhouette = null;
      publishMask();
      return;
    }
    // 做 1 格邻域膨胀（3x3 Dilation），保证边缘细发丝、蝶翼尖端与轻微转头视差下依然 100% 顺手点中
    const dilated = new Uint8Array(MASK_DIM * MASK_DIM);
    for (let y = 0; y < MASK_DIM; y++) {
      for (let x = 0; x < MASK_DIM; x++) {
        let hit = 0;
        for (let dy = -1; dy <= 1 && !hit; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= MASK_DIM) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx >= 0 && nx < MASK_DIM && rawGrid[ny * MASK_DIM + nx]) {
              hit = 1;
              break;
            }
          }
        }
        dilated[y * MASK_DIM + x] = hit;
      }
    }
    revision++;
    silhouette = dilated;
    publishMask();
  }

  // Quick Dock button actions
  quickDock.addEventListener('pointerdown', (e) => e.stopPropagation());
  for (const btn of quickDock.querySelectorAll('[data-act]')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const act = btn.getAttribute('data-act');
      pet.play?.(act);
    });
  }
  for (const btn of quickDock.querySelectorAll('[data-nav]')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.petAPI.cycleCharacter(Number(btn.getAttribute('data-nav')));
    });
  }
  dockMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    window.petAPI.showContextMenu();
  });

  // Phase 7 + 20: AI 共鸣对话胶囊与滚动记录面板（Enter 发送，Esc 关闭）
  const dockChat = document.getElementById('dockChat');

  function scrollChatToEnd() {
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function clearChatMessages(notifyMain) {
    chatLog.textContent = '';
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.textContent = `和 ${currentState.characterName || '共鸣者'} 说点什么吧～ 对话只在本机模型与这台电脑之间流动`;
    chatLog.appendChild(empty);
    if (notifyMain) window.petAPI.clearChat?.();
  }

  function appendMessage(role, text, extraClass) {
    const emptyEl = chatLog.querySelector('.chat-empty');
    if (emptyEl) emptyEl.remove();
    const el = document.createElement('div');
    el.className = 'msg ' + role + (extraClass ? ' ' + extraClass : '');
    if (extraClass === 'thinking') {
      for (let i = 0; i < 3; i++) el.appendChild(document.createElement('i'));
    } else {
      el.textContent = text;
    }
    chatLog.appendChild(el);
    scrollChatToEnd();
    return el;
  }

  function toggleChatCapsule(force) {
    chatOpen = typeof force === 'boolean' ? force : !chatOpen;
    chatCapsule.classList.toggle('open', chatOpen);
    chatPanel.classList.toggle('open', chatOpen);
    stage.classList.toggle('chat-open', chatOpen);
    if (chatOpen) {
      if (!chatLog.childElementCount) clearChatMessages(false);
      chatTitle.textContent = currentState.characterName || '共鸣者';
      setDockVisible(false);
      updateZones();
      requestAnimationFrame(() => {
        chatInput.focus();
        scrollChatToEnd();
      });
    } else {
      chatInput.blur();
      updateZones();
      window.petAPI.chatClosed?.();
    }
  }
  dockChat.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleChatCapsule(true);
  });
  document.getElementById('chatSettings').addEventListener('click', (e) => {
    e.stopPropagation();
    window.petAPI.openSettings?.();
  });
  document.getElementById('chatClear').addEventListener('click', (e) => {
    e.stopPropagation();
    clearChatMessages(true);
    showToast('已清空对话上下文~', 1800);
  });
  chatChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    e.stopPropagation();
    submitChat(chip.getAttribute('data-say') || '');
  });
  for (const panel of [quickDock, chatCapsule, chatPanel]) {
    panel.addEventListener('transitionend', e => {
      if (e.target === panel && e.propertyName === 'transform') updateZones();
    });
  }
  chatCapsule.addEventListener('pointerdown', (e) => e.stopPropagation());
  chatPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
  chatInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') toggleChatCapsule(false);
  });

  async function submitChat(raw) {
    const msg = String(raw || '').trim();
    if (!msg || chatBusy) return;
    chatBusy = true;
    chatInput.value = '';
    chatInput.placeholder = '共鸣信号传输中…';
    appendMessage('user', msg);
    const pendingEl = appendMessage('pet', '', 'thinking');
    try {
      const res = await window.petAPI.askChat(msg);
      pendingEl.remove();
      if (res && res.ok) {
        const replyText = String(res.reply || '')
          .replace(/^\[(happy|cheer|shy|wink|angry|sleepy|surprised|dizzy)\]\s*/i, '')
          .trim();
        appendMessage('pet', replyText || '……');
      } else if (res && res.cancelled) {
        // 角色或人设已切换，面板已被清空，不再追加旧回复
      } else {
        appendMessage('sys', (res && res.error) || '共鸣链路中断，请检查本地模型服务');
        if (res?.error) showToast(res.error, 3600);
      }
    } catch {
      pendingEl.remove();
      appendMessage('sys', '共鸣链路中断，请检查本地模型服务');
      showToast('共鸣链路中断，请检查本地模型服务', 2600);
    } finally {
      chatBusy = false;
      chatInput.placeholder = '和团子聊聊… (Enter发送)';
      scrollChatToEnd();
    }
  }

  chatCapsule.addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitChat(chatInput.value);
  });
  window.petAPI.onToggleChat(() => toggleChatCapsule());

  // Head-pat gesture
  let lastPatX = null;
  let lastPatDir = 0;
  let patFlips = 0;
  let lastPatTime = 0;

  function checkHeadPat(x, y, hit) {
    if (!hit || isPointInDock(x, y)) return;
    const box = pet.getBoundingClientRect();
    const relY = (y - box.top) / Math.max(1, box.height);
    if (relY < 0.02 || relY > 0.42) return;
    const now = performance.now();
    if (now - lastPatTime > 700) {
      patFlips = 0;
      lastPatX = x;
      lastPatDir = 0;
    }
    lastPatTime = now;
    if (lastPatX != null) {
      const dx = x - lastPatX;
      if (Math.abs(dx) > 14) {
        const dir = Math.sign(dx);
        if (lastPatDir && dir !== lastPatDir) {
          patFlips++;
          if (patFlips >= 3) {
            patFlips = 0;
            pet.play?.('happy');
            pet.poke?.(0.12);
            spawnEmote('happy', x, y);
            showToast('摸头成功~ (^ ^)', 2000);
          }
        }
        lastPatDir = dir;
        lastPatX = x;
      }
    } else {
      lastPatX = x;
    }
  }

  // Drag-and-drop routing: .json 渲染角色包 / .png & 酒馆角色卡 .json → 人设卡导入
  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.png')) {
        const b64 = await readFileAsBase64(file);
        const res = await window.petAPI.importCharaCard(file.name, b64);
        if (res && !res.ok) showToast(res.error || '角色卡解析失败', 3200);
        return;
      }
      if (!lower.endsWith('.json')) return;
      const text = await file.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      const core = parsed && (parsed.data || parsed);
      const isCharaCard = parsed && !(parsed.layers && parsed.layers.face) &&
        (core?.description || core?.personality || core?.system_prompt);
      if (isCharaCard) {
        const b64 = await readFileAsBase64(file);
        const res = await window.petAPI.importCharaCard(file.name, b64);
        if (res && !res.ok) showToast(res.error || '角色卡解析失败', 3200);
        return;
      }
      await window.petAPI.importPackJson(file.name, text);
    } catch {
      showToast('角色包格式无效', 2200);
    }
  });

  // Drag vs click + Double-click wink + Drag-Shake-to-Dizzy detection!
  let pointerDownPos = null;
  let didDrag = false;
  let lastDragScreenX = null;
  let lastDragDir = 0;
  let dragShakeFlips = 0;
  let lastTapTime = 0;
  let singleTapTimer = 0;

  window.addEventListener('pointerdown', (e) => {
    if (isPointInDock(e.clientX, e.clientY)) return;
    if (e.button !== 0) return;
    if (currentState.lockedClickThrough) return;
    e.target.setPointerCapture(e.pointerId);
    pointerDownPos = { x: e.screenX, y: e.screenY };
    didDrag = false;
    lastDragScreenX = e.screenX;
    lastDragDir = 0;
    dragShakeFlips = 0;
    pet.classList.add('dragging');
    window.petAPI.startDrag();
  });

  window.addEventListener('pointermove', (e) => {
    if (!pointerDownPos) return;
    if (Math.hypot(e.screenX - pointerDownPos.x, e.screenY - pointerDownPos.y) > 5) {
      didDrag = true;
    }
    if (lastDragScreenX != null) {
      const dx = e.screenX - lastDragScreenX;
      if (Math.abs(dx) > 36) {
        const dir = Math.sign(dx);
        if (lastDragDir && dir !== lastDragDir) dragShakeFlips++;
        lastDragDir = dir;
        lastDragScreenX = e.screenX;
      }
    }
  });

  const endPointer = event => {
    if (!pointerDownPos) return;
    const wasTap = !didDrag;
    const shookHard = didDrag && dragShakeFlips >= 4;
    pointerDownPos = null;
    didDrag = false;
    dragShakeFlips = 0;
    pet.classList.remove('dragging');
    window.petAPI.stopDrag();
    if (event.type !== 'pointerup') return;

    if (shookHard) {
      pet.play?.('dizzy');
      spawnEmote('dizzy');
      showToast('呜哇…别晃啦，要转晕过去啦 (>_<)', 2600);
      return;
    }

    if (wasTap) {
      const now = performance.now();
      if (now - lastTapTime < 260) {
        clearTimeout(singleTapTimer);
        lastTapTime = 0;
        pet.play?.('wink');
        spawnEmote('love');
        showToast('啾咪~ 😉', 1900);
      } else {
        lastTapTime = now;
        singleTapTimer = setTimeout(() => {
          if (handleMochiClickCombo()) return;
          const r = REACTIONS[reactionIdx % REACTIONS.length];
          reactionIdx++;
          pet.play?.(r.clip);
          pet.poke?.(0.1);
          spawnEmote(['happy', 'love', 'question'][Math.floor(Math.random() * 3)]);
          const line = r.lines[Math.floor(Math.random() * r.lines.length)];
          showToast(line, 2200);
        }, 220);
      }
    }
  };

  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  window.addEventListener('lostpointercapture', endPointer);

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    window.petAPI.showContextMenu();
  });

  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.altKey) return;
      e.preventDefault();
      window.petAPI.resizeStep(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );

  window.petAPI.onCursor(({ x, y, inside, hit }) => {
    if (pointerDownPos) return;
    if (currentState.followCursor) pet.lookAt?.(x, y);
    const active = inside && !currentState.lockedClickThrough && !chatOpen;
    setDockVisible(active && hit);
    if (active) checkHeadPat(x, y, hit);
  });

  window.petAPI.onState(st => {
    const previous = currentState;
    currentState = st;
    pet.setSuspended(st.suspended);
    if (st.suspended) {
      voice.stop();
      pointerDownPos = null;
      pet.classList.remove('dragging');
    }
    if (previous.character !== st.character || previous.packVersion !== st.packVersion) voice.stop();
    if (previous.character !== st.character) clearChatMessages(false);
    if (st.characterName) chatTitle.textContent = st.characterName;
    pet.maxFps = st.maxFps ?? 60;
    if (st.size !== previous.size) pet.style.width = st.size + 'px';
    stage.classList.toggle('ghost', st.lockedClickThrough);
    if (st.lockedClickThrough) {
      setDockVisible(false);
      pointerDownPos = null;
      pet.classList.remove('dragging');
    }
    if (!st.followCursor && previous.followCursor) pet.rest?.();
    chooseCharacter(st.character, st.packVersion);
  });

  window.petAPI.onHud(({ wpText, pomoText }) => {
    hasWaveplates = Boolean(wpText);
    const parts = [wpText, pomoText].filter(Boolean);
    hudText.textContent = parts.join('  ·  ');
    hud.classList.toggle('visible', parts.length > 0);
    if (dockVisible) {
      hud.classList.toggle('dock-hover', Boolean(wpText));
      updateZones();
    }
  });

  // Phase 8: HUD 快捷扣减波片（-40 声骸 / -60 无音区&周本）
  wpQuick.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.getElementById('wpMinus40').addEventListener('click', (e) => {
    e.stopPropagation();
    window.petAPI.adjustWaveplate(-40);
  });
  document.getElementById('wpMinus60').addEventListener('click', (e) => {
    e.stopPropagation();
    window.petAPI.adjustWaveplate(-60);
  });

  window.petAPI.onPlayAction((clip) => {
    if (typeof clip === 'string' && clip.startsWith('expr:')) {
      pet.setAttribute('expression', clip.slice(5));
      return;
    }
    if (clip === 'doze') {
      spawnEmote('sleepy');
    } else if (clip === 'cheer' || clip === 'surprised') {
      pet.poke?.(0.16);
      spawnEmote('alert');
    }
    pet.play?.(clip);
  });

  window.petAPI.onToast((msg) => {
    showToast(msg);
  });

  // Phase 15: 双共鸣者贴贴对视（主副宠互看 ±14°，2.6s 后自然恢复自由视线）
  window.petAPI.onBuddyResonance?.((info) => {
    if (!info || !pet) return;
    pet.setGaze?.(info.yaw || 0, info.pitch || 0);
    if (info.clip) pet.play?.(info.clip);
    pet.poke?.(0.14);
    if (info.emote && typeof spawnEmote === 'function') spawnEmote(info.emote);
    setTimeout(() => pet.rest?.(), 2600);
  });

  // 本地 AI 桥接总线命令：agent 状态 / 果冻戳 / 语音振幅包络
  window.petAPI.onBridgeCmd((cmd) => {
    if (!cmd || typeof cmd !== 'object') return;
    if (cmd.type === 'agent') {
      pet.setAgentState?.(cmd.state);
      if (cmd.state === 'thinking') spawnEmote('question');
    } else if (cmd.type === 'poke') {
      pet.poke?.(cmd.strength);
    } else if (cmd.type === 'voice') {
      pet.setVoiceAmplitude?.(cmd.amp);
    } else if (cmd.type === 'groove') {
      pet.setGrooveBpm?.(cmd.bpm);
    } else if (cmd.type === 'sfx-mute') {
      sfxMute = cmd.mute;
    } else if (cmd.type === 'tts-mode') {
      if (ttsMode !== cmd.mode) voice.stop();
      ttsMode = cmd.mode || 'off';
    }
  });
})();
