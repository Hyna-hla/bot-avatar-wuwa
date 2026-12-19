'use strict';

(() => {
  const pet = document.getElementById('pet');
  const stage = document.getElementById('stage');
  const bubble = document.getElementById('bubble');
  const hud = document.getElementById('hud');
  const chatHistory = document.getElementById('chatHistory');
  const chatCapsule = document.getElementById('chat-capsule');
  const chatInput = document.getElementById('chatInput');
  const chatPanel = document.getElementById('chatPanel');
  const chatLog = document.getElementById('chatLog');
  const chatTitle = document.getElementById('chatTitle');
  const chatChips = document.getElementById('chatChips');
  const hudText = document.getElementById('hudText');
  let historyOpen = false;
  let chatOpen = false;
  let chatBusy = false;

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

  // Q 版漫符粒子：摸头💖 / 单击随机 / 摇晃💫 / 瞌睡💤 / 应援❗（纯 CSS 动画，上限 6 颗）
  const emoteLayer = document.getElementById('emote-layer');
  const EMOTE_GLYPHS = { snack: '🍓', happy: '💖', love: '💕', dizzy: '💫', sleepy: '💤', alert: '❗', question: '❓', sweat: '💧', angry: '💢', butterfly: '🦋' };
  function spawnEmote(kind, x, y) {
    if (currentState.peek || historyOpen) return;
    const glyph = EMOTE_GLYPHS[kind] || EMOTE_GLYPHS.happy;
    if (emoteLayer.childElementCount >= 6) emoteLayer.firstElementChild.remove();
    const box = pet.getBoundingClientRect();
    const px = typeof x === 'number' ? x : box.left + box.width * 0.5;
    const py = typeof y === 'number' ? y : box.top + box.height * 0.18;
    const el = document.createElement('span');
    el.className = kind === 'snack' ? 'emote snack' : 'emote';
    el.textContent = glyph;
    el.style.left = `${px}px`;
    el.style.top = `${py}px`;
    el.style.setProperty('--tilt', `${(Math.random() * 28 - 14).toFixed(1)}deg`);
    el.addEventListener('animationend', () => el.remove(), { once: true });
    emoteLayer.appendChild(el);
  }

  function showToast(text, duration) {
    if (!text || currentState.peek) return;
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
      motion.play('angry');
      motion.nudge(0.22);
      if (typeof spawnEmote === 'function') spawnEmote('angry');
      showToast('呜…脸颊要被你戳扁啦！', 2200);
      return true; // 已接管高连击彩蛋反应
    }
    if (pokeCombo === 5) {
      motion.play('shy');
      motion.nudge(0.16);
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

  function updateZones() {
    const zones = [];
    if (chatOpen) zones.push(bounds(chatCapsule));
    if (historyOpen) zones.push(bounds(chatPanel));
    window.petAPI.setHitZones(zones);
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
    if (!fallbackImage) {
      const box = bounds(pet.canvas);
      const transform = getComputedStyle(pet.canvas).transform;
      if (transform === 'none') return box;
      const { a, b } = new DOMMatrixReadOnly(transform);
      // Undo the rotated square's extra bounding-box width before testing alpha.
      const side = (box.right - box.left) / (Math.abs(a) + Math.abs(b));
      const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
      return { left: cx - side / 2, right: cx + side / 2, top: cy - side / 2, bottom: cy + side / 2, cos: a, sin: b };
    }
    const { left, top, width, height } = pet.getBoundingClientRect();
    const pad = (1 - fallbackImage.zoom) / 2;
    return { left: left + pad * width, top: top + pad * height,
      right: left + (1 - pad) * width, bottom: top + (1 - pad) * height };
  }
  const motion = createPetMotion(pet, () => {
    if (silhouette) window.petAPI.moveMask(maskBounds());
  });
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

  // Keep the face clear until the user explicitly opens history.
  function setHistory(open) {
    historyOpen = chatOpen && open;
    if (historyOpen) emoteLayer.replaceChildren();
    stage.classList.toggle('history', historyOpen);
    chatPanel.classList.toggle('open', historyOpen);
    chatHistory.setAttribute('aria-expanded', String(historyOpen));
    motion.showHistory(historyOpen);
    updateZones();
    if (historyOpen) scrollChatToEnd();
  }

  function scrollChatToEnd() {
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function clearChatMessages(notifyMain) {
    chatLog.textContent = '';
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.textContent = currentState.chatReady ? '想和我聊点什么？' : '请在设置中连接 OpenAI 或 Anthropic';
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
    setHistory(false);
    stage.classList.toggle('chat-open', chatOpen);
    if (chatOpen) {
      if (!chatLog.childElementCount) clearChatMessages(false);
      chatTitle.textContent = currentState.characterName.split(' (')[0];
      if (!currentState.chatReady) showToast('点左侧时钟，再选「设置」连接模型。', 3600);
      requestAnimationFrame(() => {
        chatInput.focus();
        scrollChatToEnd();
      });
    } else {
      chatInput.blur();
      bubble.classList.remove('visible');
      updateZones();
      window.petAPI.chatClosed?.();
    }
  }
  chatHistory.addEventListener('click', () => {
    setHistory(!historyOpen);
    chatInput.focus();
  });
  document.getElementById('chatClose').addEventListener('click', () => toggleChatCapsule(false));
  window.petAPI.onChatReset(() => clearChatMessages(false));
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
  for (const panel of [chatCapsule, chatPanel]) {
    panel.addEventListener('pointerdown', e => e.stopPropagation());
    panel.addEventListener('contextmenu', e => e.stopPropagation());
  }
  window.addEventListener('keydown', e => {
    if (chatOpen && !e.isComposing && e.key === 'Escape') toggleChatCapsule(false);
  });

  async function submitChat(raw) {
    const msg = String(raw || '').trim();
    if (!msg || chatBusy) return;
    if (!currentState.chatReady) {
      window.petAPI.openSettings();
      return;
    }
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
        appendMessage('sys', (res && res.error) || '请检查外接模型设置和网络连接');
        if (res?.error) showToast(res.error, 3600);
      }
    } catch {
      pendingEl.remove();
      appendMessage('sys', '请检查外接模型设置和网络连接');
      showToast('请检查外接模型设置和网络连接', 2600);
    } finally {
      chatBusy = false;
      chatInput.placeholder = '和我聊聊…';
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
  let nextPatAt = 0;

  function checkHeadPat(x, y, hit) {
    if (!hit || currentState.peek || performance.now() < nextPatAt) return;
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
      if (Math.abs(dx) > Math.min(16, box.width * 0.08)) {
        const dir = Math.sign(dx);
        if (lastPatDir && dir !== lastPatDir) {
          patFlips++;
          if (patFlips >= 2) {
            patFlips = 0;
            motion.play('happy');
            motion.nudge(0.12);
            spawnEmote('happy', x, y);
            nextPatAt = now + 1300;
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

  let pointerDownPos = null;
  let holdTimer;
  let lastTapTime = -Infinity;
  let singleTapTimer;
  let snackReady = 0;

  function cuddle() {
    motion.cuddle();
    spawnEmote('love');
    playMochiBloop(2);
  }

  function snack() {
    if (performance.now() < snackReady) return;
    snackReady = performance.now() + 980;
    const box = pet.getBoundingClientRect();
    motion.snack();
    spawnEmote('snack', box.left + box.width / 2, box.top + box.height * 0.8);
    playMochiBloop(4);
  }

  function stopPress() {
    clearTimeout(holdTimer);
    pointerDownPos = null;
    stage.classList.remove('dragging');
    pet.classList.remove('dragging');
  }

  window.addEventListener('pointerdown', e => {
    if (currentState.lockedClickThrough || currentState.suspended || pointerDownPos) return;
    if (e.button === 1) {
      e.preventDefault();
      snack();
      return;
    }
    if (e.button !== 0) return;
    e.target.setPointerCapture(e.pointerId);
    const box = pet.getBoundingClientRect();
    const press = pointerDownPos = {
      x: e.screenX, y: e.screenY, lastX: e.screenX, dir: 0, flips: 0, id: e.pointerId,
      u: (e.clientX - box.left) / box.width, v: (e.clientY - box.top) / box.height,
      docked: Boolean(currentState.peek),
    };
    window.petAPI.startDrag(e.clientX, e.clientY);
    if (press.docked) return;
    motion.nudge(0.055);
    holdTimer = setTimeout(() => {
      press.held = true;
      clearTimeout(singleTapTimer);
      cuddle();
    }, 520);
  });

  window.addEventListener('pointermove', e => {
    const press = pointerDownPos;
    if (!press || e.pointerId !== press.id) return;
    if (!press.drag && Math.hypot(e.screenX - press.x, e.screenY - press.y) > 5) {
      press.drag = true;
      clearTimeout(holdTimer);
      clearTimeout(singleTapTimer);
      stage.classList.add('dragging');
      pet.classList.add('dragging');
    }
    const dx = e.screenX - press.lastX;
    if (Math.abs(dx) > 36) {
      const dir = Math.sign(dx);
      if (press.dir && dir !== press.dir) press.flips++;
      press.dir = dir;
      press.lastX = e.screenX;
    }
  });

  const endPointer = event => {
    const press = pointerDownPos;
    if (!press || event.pointerId !== press.id) return;
    const released = event.type === 'pointerup';
    const moved = press.drag || (released && Math.hypot(event.screenX - press.x, event.screenY - press.y) > 5);
    stopPress();
    window.petAPI.stopDrag(!released ? 'cancel' : moved ? 'drag' : 'tap');
    if (!released || moved || press.held || press.docked) {
      if (released && press.flips >= 4) {
        motion.play('dizzy');
        spawnEmote('dizzy');
      }
      return;
    }
    const now = performance.now();
    if (now - lastTapTime < 250) {
      clearTimeout(singleTapTimer);
      lastTapTime = -Infinity;
      motion.play('wink');
      spawnEmote('love');
      playMochiBloop(3);
      return;
    }
    lastTapTime = now;
    singleTapTimer = setTimeout(() => {
      if (handleMochiClickCombo()) return;
      if (press.v < 0.37) {
        motion.play('nod');
      } else if (press.v > 0.50 && Math.abs(press.u - 0.5) > 0.115) {
        motion.cheek(Math.sign(press.u - 0.5));
      } else {
        const reaction = REACTIONS[reactionIdx++ % REACTIONS.length];
        motion.play(reaction.clip);
        showToast(reaction.lines[Math.floor(Math.random() * reaction.lines.length)], 2000);
      }
    }, 250);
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
    if (currentState.lockedClickThrough || currentState.suspended || chatOpen) return;
    if (currentState.peek) motion.approach(x, y);
    else if (inside) checkHeadPat(x, y, hit);
  });

  window.petAPI.onState(st => {
    const previous = currentState;
    currentState = st;
    pet.setSuspended(st.suspended);
    const switched = previous.character !== st.character || previous.packVersion !== st.packVersion;
    if (st.suspended || st.lockedClickThrough) stopPress();
    if (switched || st.suspended || st.lockedClickThrough || (st.peek && !previous.peek)) {
      clearTimeout(singleTapTimer);
      clearTimeout(holdTimer);
      lastTapTime = -Infinity;
      voice.stop();
      bubble.classList.remove('visible');
      emoteLayer.replaceChildren();
    }
    if (switched || st.chatRevision !== previous.chatRevision) clearChatMessages(false);
    if (st.characterName) chatTitle.textContent = st.characterName.split(' (')[0];
    document.getElementById('chatProvider').textContent = st.chatReady ? st.provider : '未连接';
    chatInput.placeholder = st.chatReady ? '和我聊聊…' : '发送前请先连接模型';
    if (pet.maxFps !== (st.maxFps ?? 60)) pet.maxFps = st.maxFps ?? 60;
    if (st.size !== previous.size) pet.style.width = st.size + 'px';
    if (st.peek && chatOpen) toggleChatCapsule(false);
    stage.classList.toggle('ghost', st.lockedClickThrough);
    stage.classList.toggle('peeking', Boolean(st.peek));
    motion.configure(st);
    if (!st.followCursor && previous.followCursor) pet.rest?.();
    chooseCharacter(st.character, st.packVersion);
  });

  window.petAPI.onHud(({ wpText, pomoText }) => {
    const parts = [wpText, pomoText].filter(Boolean);
    hudText.textContent = parts.join('  ·  ');
    hud.classList.toggle('visible', parts.length > 0);
  });

  window.petAPI.onPlayAction((clip) => {
    if (clip === 'cuddle') return cuddle();
    if (clip === 'snack') return snack();
    if (clip === 'land') return motion.nudge(0.10);
    if (typeof clip === 'string' && clip.startsWith('expr:')) {
      pet.setAttribute('expression', clip.slice(5));
      return;
    }
    if (clip === 'doze') {
      spawnEmote('sleepy');
    } else if (clip === 'cheer' || clip === 'surprised') {
      motion.nudge(0.16);
      spawnEmote('alert');
    }
    motion.play(clip);
  });

  window.petAPI.onToast((msg) => {
    showToast(msg);
  });

  // Phase 15: 双共鸣者贴贴对视（主副宠互看 ±14°，2.6s 后自然恢复自由视线）
  window.petAPI.onBuddyResonance?.((info) => {
    if (!info || !pet) return;
    pet.setGaze?.(info.yaw || 0, info.pitch || 0);
    if (info.clip) motion.play(info.clip);
    motion.nudge(0.14);
    if (info.emote && typeof spawnEmote === 'function') spawnEmote(info.emote);
    setTimeout(() => pet.rest?.(), 2600);
  });

  // 桌宠动作桥接命令：agent 状态 / 果冻戳 / 语音振幅包络
  window.petAPI.onBridgeCmd((cmd) => {
    if (!cmd || typeof cmd !== 'object') return;
    if (cmd.type === 'agent') {
      pet.setAgentState?.(cmd.state);
      if (cmd.state === 'thinking' && !chatOpen) spawnEmote('question');
    } else if (cmd.type === 'poke') {
      motion.nudge(cmd.strength);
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
