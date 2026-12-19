'use strict';

(() => {
  const api = window.settingsAPI;
  const $ = (id) => document.getElementById(id);
  const dirty = new Set();
  let snap = null;
  let personaCharId = null;
  let provider;
  let formRevision = 0;
  let toastTimer = 0;

  const TAB_META = {
    assistant: ['AI 共鸣对话', '发送消息时，所选服务会收到角色人设和最近三轮对话。'],
    appearance: ['外观与互动', '切换共鸣者、尺寸、帧率与桌面互动行为。'],
    audio: ['语音与音效', '100% 本机语音合成与音效设置，关闭时不占用资源。'],
    system: ['系统与快捷键', '全局快捷键、开机自启、本地桥接服务与便携模式。'],
    about: ['数据与关于', '运行信息与恢复默认设置。'],
  };
  const SHORTCUT_LABELS = {
    chat: '打开 / 关闭 AI 对话胶囊',
    cycle: '切换到下一位共鸣者',
    ghost: '锁定鼠标全穿透模式',
    hide: '隐藏 / 显示桌宠',
  };

  function showToast(message, isError = false) {
    const el = $('toast');
    el.textContent = message;
    el.classList.toggle('err', isError);
    el.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('visible'), 2400);
  }

  function setStatus(el, text, kind = '') {
    el.textContent = text || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  function setFieldIfClean(el, key, value) {
    if (dirty.has(key) || document.activeElement === el) return;
    if (el.value !== value) el.value = value;
  }

  function applySnapshot(next) {
    if (!next) return;
    snap = next;
    renderAll();
  }

  async function update(patch, { toast, onError } = {}) {
    let res;
    try {
      res = await api.update(patch);
    } catch (error) {
      res = { ok: false, error: String(error?.message || error) };
    }
    if (!res || !res.ok) {
      const message = res?.error || '保存失败';
      showToast(message, true);
      if (onError) onError(message);
      return false;
    }
    if (res.snapshot) snap = res.snapshot;
    renderAll();
    if (toast) showToast(toast);
    return true;
  }

  async function runAction(name, payload, { toast, confirmText } = {}) {
    let res;
    try {
      res = await api.action(name, payload);
    } catch (error) {
      res = { ok: false, error: String(error?.message || error) };
    }
    if (!res || !res.ok) {
      showToast(res?.error || '操作失败', true);
      return res || { ok: false };
    }
    if (res.cancelled) return res;
    if (res.snapshot) snap = res.snapshot;
    renderAll();
    if (toast) showToast(toast);
    return res;
  }

  // ------------------------------------------------------------------ render
  function renderChrome() {
    $('versionText').textContent = 'v' + snap.version;
    $('portableBadge').textContent = snap.isPortable ? '便携模式' : '本地运行';
    $('portableBadge').classList.toggle('warn', snap.isPortable);
  }

  function renderAssistant() {
    const llm = snap.current.llmConfig;
    if (!dirty.has('llm')) {
      provider = llm.provider;
      $('llmEnabled').checked = llm.enabled;
      $('llmBase').value = llm.baseUrl;
      $('llmModel').value = llm.model;
      $('llmKey').value = '';
    }
    const reusable = llm.hasKey && llm.provider === provider && llm.baseUrl === $('llmBase').value.trim();
    $('llmKey').placeholder = reusable ? '本次运行已配置，留空沿用' : '输入 ' + snap.current.presets[provider].label + ' 密钥';
    for (const btn of document.querySelectorAll('[data-preset]')) {
      const active = btn.dataset.preset === provider;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    renderPersonaOptions();
    renderPersona();
  }

  function renderPersonaOptions() {
    const select = $('personaChar');
    if (!personaCharId || !snap.characters.some((c) => c.id === personaCharId)) {
      personaCharId = snap.current.character;
    }
    const signature = snap.characters.map((c) => c.id + '|' + c.name).join(';');
    if (select.dataset.sig !== signature) {
      select.dataset.sig = signature;
      select.textContent = '';
      for (const c of snap.characters) {
        const option = document.createElement('option');
        option.value = c.id;
        option.textContent = c.name;
        select.appendChild(option);
      }
    }
    select.value = personaCharId;
  }

  function renderPersona() {
    const char = snap.characters.find((c) => c.id === personaCharId) || snap.characters[0];
    if (!char) return;
    setFieldIfClean($('personaText'), 'persona', char.persona || '');
    $('personaNameHint').textContent = char.personaName
      ? `已载入角色卡「${char.personaName}」`
      : (char.builtin ? '内置角色 · 当前使用默认/自定义人设' : '自定义导入角色包');
    $('personaDefault').textContent = char.persona
      ? `内置原味人设（供参考）：${char.defaultPersona}`
      : `内置原味人设：${char.defaultPersona}`;
  }

  function renderAppearance() {
    const cur = snap.current;

    const grid = $('charGrid');
    const sig = snap.characters.map((c) => c.id + '|' + c.name).join(';') + '|' + cur.character;
    if (grid.dataset.sig !== sig) {
      grid.dataset.sig = sig;
      grid.textContent = '';
      for (const c of snap.characters) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'char-btn' + (c.id === cur.character ? ' active' : '');
        btn.dataset.char = c.id;
        const dot = document.createElement('span');
        dot.className = 'char-dot';
        const label = document.createElement('span');
        label.className = 'grow';
        label.textContent = c.name;
        btn.append(dot, label);
        btn.addEventListener('click', () => {
          update({ character: c.id }, { toast: `已切换为 ${c.name}` });
        });
        grid.appendChild(btn);
      }
    }

    const range = $('sizeRange');
    if (document.activeElement !== range) range.value = String(cur.size);
    $('sizeValue').textContent = cur.size + ' px';
    const fill = Math.round(((cur.size - 130) / (420 - 130)) * 100);
    range.style.setProperty('--fill', fill + '%');
    for (const chip of document.querySelectorAll('.size-chip')) {
      chip.classList.toggle('active', Number(chip.dataset.size) === cur.size);
    }
    for (const btn of $('fpsSeg').querySelectorAll('button')) {
      btn.classList.toggle('active', Number(btn.dataset.fps) === cur.maxFps);
    }
    $('followCursor').checked = Boolean(cur.followCursor);
    $('edgeSnap').checked = cur.edgeSnap;
    $('ambientIdle').checked = Boolean(cur.ambientIdle);
    $('showHudPill').checked = Boolean(cur.showHudPill);
    $('lockedClickThrough').checked = Boolean(cur.lockedClickThrough);
    $('autoGhostInGame').checked = Boolean(cur.autoGhostInGame);
    $('perchOnActiveWindow').checked = Boolean(cur.perchOnActiveWindow);
    $('buddyEnabled').checked = Boolean(cur.buddyEnabled);
    $('autoGhostRow').classList.toggle('hidden', !snap.capabilities.windows);
    $('perchRow').classList.toggle('hidden', !snap.capabilities.perch);

    const buddy = $('buddyChar');
    if (buddy.dataset.sig !== snap.characters.map((c) => c.id + '|' + c.name).join(';')) {
      buddy.dataset.sig = snap.characters.map((c) => c.id + '|' + c.name).join(';');
      buddy.textContent = '';
      for (const c of snap.characters) {
        const option = document.createElement('option');
        option.value = c.id;
        option.textContent = c.name;
        buddy.appendChild(option);
      }
    }
    buddy.value = cur.buddyCharacter;
  }

  function renderAudio() {
    const cur = snap.current;
    for (const btn of $('ttsSeg').querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.tts === (cur.ttsMode || 'off'));
    }
    $('sfxMute').checked = Boolean(cur.sfxMute);
    for (const btn of $('grooveSeg').querySelectorAll('button')) {
      btn.classList.toggle('active', Number(btn.dataset.groove) === Number(cur.grooveBpm || 0));
    }
  }

  function renderSystem() {
    const cur = snap.current;
    const list = $('shortcutList');
    list.textContent = '';
    const keys = [
      ['chat', snap.shortcuts.chat],
      ['cycle', snap.shortcuts.cycle],
      ['ghost', snap.shortcuts.ghost],
      ['hide', snap.shortcuts.hide],
    ];
    for (const [id, key] of keys) {
      const item = document.createElement('div');
      item.className = 'shortcut';
      const label = document.createElement('span');
      label.textContent = SHORTCUT_LABELS[id];
      item.appendChild(label);
      if (/^(Ctrl|Alt)/.test(key || '')) {
        const kbd = document.createElement('kbd');
        kbd.textContent = key;
        item.appendChild(kbd);
      } else {
        const span = document.createElement('span');
        span.className = 'hint';
        span.textContent = key || '未注册';
        item.appendChild(span);
      }
      list.appendChild(item);
    }

    $('autostartRow').classList.toggle('hidden', !snap.capabilities.autostart);
    $('autostart').checked = Boolean(cur.autostart);
    $('bridgeEnabled').checked = Boolean(cur.bridgeEnabled);
    setFieldIfClean($('bridgePort'), 'bridgePort', String(cur.bridgePort));

    $('portableState').textContent = snap.isPortable
      ? `已启用 · 设置与角色包保存在程序同级 data 目录`
      : `未启用 · 当前存档位置：${snap.storagePath}`;
    $('btnPortable').disabled = Boolean(snap.isPortable);
    $('btnPortable').textContent = snap.isPortable ? '已启用便携模式' : '切换为便携模式';
  }

  function renderAbout() {
    const cur = snap.current;
    $('aboutVersion').textContent = `v${snap.version}`;
    const platformName = snap.platform === 'win32' ? 'Windows' : snap.platform === 'darwin' ? 'macOS' : snap.platform;
    $('aboutPlatform').textContent = platformName;
    $('aboutStorage').textContent = snap.storagePath;
    const customCount = snap.characters.filter((c) => !c.builtin).length;
    $('aboutChars').textContent = `${snap.characters.length} 位（内置 ${snap.characters.length - customCount} · 自定义 ${customCount}）`;
    $('aboutPomo').textContent = cur.pomodoro?.active ? `进行中 · 剩余 ${cur.pomodoro.text}` : '未开始';
  }

  function renderAll() {
    if (!snap) return;
    renderChrome();
    renderAssistant();
    renderAppearance();
    renderAudio();
    renderSystem();
    renderAbout();
  }

  // ------------------------------------------------------------------ wiring
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.addEventListener('click', () => {
      const tab = item.dataset.tab;
      document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n === item));
      document.querySelectorAll('.tab').forEach((section) => section.classList.toggle('active', section.id === 'tab-' + tab));
      const [title, desc] = TAB_META[tab] || ['', ''];
      $('pageTitle').textContent = title;
      $('pageDesc').textContent = desc;
    });
  });

  $('closeBtn').addEventListener('click', () => api.close());
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') api.close();
  });

  function editModelForm() {
    formRevision++;
    dirty.add('llm');
    setStatus($('llmStatus'), '');
    renderAssistant();
  }

  for (const id of ['llmBase', 'llmModel', 'llmKey', 'llmEnabled']) {
    $(id).addEventListener('input', () => {
      if (id === 'llmBase') $('llmKey').value = '';
      if (id === 'llmKey' && $('llmKey').value.trim()) $('llmEnabled').checked = true;
      editModelForm();
    });
  }
  $('bridgePort').addEventListener('input', () => dirty.add('bridgePort'));
  $('personaText').addEventListener('input', () => dirty.add('persona'));

  for (const btn of document.querySelectorAll('[data-preset]')) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.preset;
      if (next === provider) return;
      provider = next;
      const saved = snap.current.llmConfig;
      const preset = saved.provider === next ? saved : snap.current.presets[next];
      $('llmBase').value = preset.baseUrl;
      $('llmModel').value = preset.model;
      $('llmKey').value = '';
      editModelForm();
    });
  }

  function llmFormConfig() {
    return {
      provider, enabled: $('llmEnabled').checked,
      baseUrl: $('llmBase').value.trim(),
      model: $('llmModel').value.trim(),
      apiKey: $('llmKey').value.trim(),
    };
  }

  $('btnSaveLlm').addEventListener('click', async () => {
    const status = $('llmStatus');
    const revision = ++formRevision;
    const cfg = llmFormConfig();
    const ok = await update({ llmConfig: cfg }, { onError: message => setStatus(status, message, 'err') });
    if (ok && revision === formRevision) {
      dirty.delete('llm');
      renderAssistant();
      setStatus(status, cfg.enabled ? '已启用 ' + cfg.model + '，右键桌宠即可聊天' : '对话已关闭，密钥已清除', 'ok');
    }
  });

  $('btnTestLlm').addEventListener('click', async () => {
    const status = $('llmStatus');
    const revision = ++formRevision;
    setStatus(status, '正在测试所选模型…', 'info');
    $('btnTestLlm').disabled = true;
    try {
      const res = await api.testLlm(llmFormConfig());
      if (revision !== formRevision) return;
      if (res?.ok) setStatus(status, dirty.has('llm') ? '连接成功，保存后生效' : '连接成功', 'ok');
      else setStatus(status, res?.error || '连接已取消', 'err');
    } catch {
      if (revision === formRevision) setStatus(status, '测试连接失败', 'err');
    } finally {
      $('btnTestLlm').disabled = false;
    }
  });

  $('personaChar').addEventListener('change', () => {
    personaCharId = $('personaChar').value;
    dirty.delete('persona');
    renderPersona();
    setStatus($('personaStatus'), '');
  });

  $('btnSavePersona').addEventListener('click', async () => {
    const status = $('personaStatus');
    const characterId = personaCharId;
    const text = $('personaText').value;
    dirty.delete('persona');
    const ok = await update({ persona: { characterId, systemPrompt: text } }, {
      onError: (message) => setStatus(status, message, 'err'),
    });
    if (ok) {
      setStatus(status, text.trim() ? '人设已保存，下次对话立即生效 ✓' : '已恢复为内置人设 ✓', 'ok');
      showToast(text.trim() ? '人设已保存' : '已恢复内置人设');
    }
  });

  $('btnResetPersona').addEventListener('click', async () => {
    const status = $('personaStatus');
    const characterId = personaCharId;
    dirty.delete('persona');
    const ok = await update({ persona: { characterId, systemPrompt: '' } });
    if (ok) {
      $('personaText').value = '';
      renderPersona();
      setStatus(status, '已恢复内置原味人设 ✓', 'ok');
      showToast('已恢复内置人设');
    } else {
      setStatus(status, '恢复失败', 'err');
    }
  });

  // ---- Appearance tab
  $('sizeRange').addEventListener('input', () => {
    const value = Number($('sizeRange').value);
    $('sizeValue').textContent = value + ' px';
    const fill = Math.round(((value - 130) / (420 - 130)) * 100);
    $('sizeRange').style.setProperty('--fill', fill + '%');
  });
  $('sizeRange').addEventListener('change', () => {
    update({ size: Number($('sizeRange').value) });
  });
  document.querySelectorAll('.size-chip').forEach((chip) => {
    chip.addEventListener('click', () => update({ size: Number(chip.dataset.size) }));
  });
  $('fpsSeg').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-fps]');
    if (btn) update({ maxFps: Number(btn.dataset.fps) });
  });
  for (const id of ['followCursor', 'ambientIdle', 'edgeSnap', 'showHudPill', 'lockedClickThrough', 'autoGhostInGame', 'perchOnActiveWindow', 'buddyEnabled']) {
    $(id).addEventListener('change', () => update({ [id]: $(id).checked }));
  }
  $('buddyChar').addEventListener('change', () => update({ buddyCharacter: $('buddyChar').value }));

  // ---- Audio tab
  $('ttsSeg').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-tts]');
    if (btn) update({ ttsMode: btn.dataset.tts }, { toast: btn.dataset.tts === 'off' ? '已关闭语音播报' : '语音模式已更新' });
  });
  $('btnTestVoice').addEventListener('click', () => {
    runAction('test-voice', null, { toast: '已让桌宠试说一句~' });
  });
  $('sfxMute').addEventListener('change', () => update({ sfxMute: $('sfxMute').checked }));
  $('grooveSeg').addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-groove]');
    if (btn) update({ grooveBpm: Number(btn.dataset.groove) }, { toast: Number(btn.dataset.groove) ? `律动已设为 ${btn.dataset.groove} BPM` : '已关闭节拍律动' });
  });

  // ---- System tab
  $('autostart').addEventListener('change', () => {
    runAction('set-autostart', { enabled: $('autostart').checked }, {
      toast: $('autostart').checked ? '已开启开机自动启动' : '已关闭开机自动启动',
    });
  });
  $('bridgeEnabled').addEventListener('change', () => {
    update({ bridgeEnabled: $('bridgeEnabled').checked }, { toast: $('bridgeEnabled').checked ? '本地桥接服务已启动' : '本地桥接服务已停止' });
  });
  $('btnSaveBridge').addEventListener('click', async () => {
    const status = $('bridgeStatus');
    const port = Number($('bridgePort').value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setStatus(status, '端口需为 1-65535 的整数', 'err');
      return;
    }
    dirty.delete('bridgePort');
    const ok = await update({ bridgePort: port }, { onError: (message) => setStatus(status, message, 'err') });
    if (ok) {
      setStatus(status, `已应用 · http://127.0.0.1:${port}/emit`, 'ok');
      showToast('桥接端口已更新');
    }
  });
  $('btnPortable').addEventListener('click', () => {
    runAction('portable', null, { toast: '已切换为绿色便携模式，数据已迁移到 ./data' });
  });
  $('btnReloadPet').addEventListener('click', () => runAction('reload-pet', null, { toast: '已重新加载桌宠画面' }));
  $('btnResetPos').addEventListener('click', () => runAction('reset-position', null, { toast: '已重置到屏幕右下角' }));
  $('btnOpenPacks').addEventListener('click', () => runAction('open-packs', null));
  $('btnOpenWorkshop').addEventListener('click', () => runAction('open-workshop', null, { toast: '正在打开离线角色工坊…' }));

  // ---- About tab
  $('btnResetAll').addEventListener('click', () => {
    dirty.delete('llm');
    formRevision++;
    setStatus($('llmStatus'), '');
    runAction('reset-all', null, { toast: '已恢复全部默认设置' });
  });

  api.onChanged((snapshot) => applySnapshot(snapshot));

  (async () => {
    try {
      const snapshot = await api.getSnapshot();
      applySnapshot(snapshot);
      const cur = snapshot.current;
      if (cur?.pomodoro?.active) {
        // keep the pomodoro readout ticking while the page is open
        setInterval(async () => {
          const fresh = await api.getSnapshot();
          if (fresh?.current?.pomodoro) {
            snap.current.pomodoro = fresh.current.pomodoro;
            renderAbout();
          }
        }, 1000);
      }
    } catch (error) {
      showToast('读取设置失败：' + String(error?.message || error), true);
    }
  })();
})();