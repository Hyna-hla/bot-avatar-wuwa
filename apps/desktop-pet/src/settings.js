'use strict';

(() => {
  const api = window.settingsAPI;
  const $ = (id) => document.getElementById(id);
  const dirty = new Set();
  let snap = null;
  let personaCharId = null;
  let modelCache = [];
  let toastTimer = 0;

  const TAB_META = {
    assistant: ['AI 共鸣对话', '连接本机 Ollama / LM Studio，纯本地回环，不上传任何对话。'],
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

  function sameLlm(a, b) {
    return Boolean(a && b) && a.baseUrl === b.baseUrl && a.model === b.model && a.apiKey === b.apiKey && Boolean(a.enabled) === Boolean(b.enabled);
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
    const cur = snap.current;
    const llm = cur.llmConfig || {};
    $('llmEnabled').checked = Boolean(llm.enabled);
    setFieldIfClean($('llmBase'), 'llm', llm.baseUrl || '');
    setFieldIfClean($('llmModel'), 'llm', llm.model || '');
    setFieldIfClean($('llmKey'), 'llm', llm.apiKey || '');

    const base = String($('llmBase').value || '');
    for (const btn of document.querySelectorAll('.preset-btn[data-preset]')) {
      const preset = btn.dataset.preset;
      let active = false;
      if (preset === 'ollama') active = base.includes(':11434');
      else if (preset === 'lmstudio') active = base.includes(':1234');
      else active = Boolean(base) && !base.includes(':11434') && !base.includes(':1234');
      btn.classList.toggle('active', active);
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

  for (const [id, key] of [['llmBase', 'llm'], ['llmModel', 'llm'], ['llmKey', 'llm']]) {
    $(id).addEventListener('input', () => {
      dirty.add(key);
      if (id === 'llmBase') renderAssistant();
    });
  }
  $('bridgePort').addEventListener('input', () => dirty.add('bridgePort'));
  $('personaText').addEventListener('input', () => dirty.add('persona'));

  // ---- AI tab
  $('llmEnabled').addEventListener('change', () => {
    update({ llmConfig: { enabled: $('llmEnabled').checked } }, { toast: $('llmEnabled').checked ? '已启用本地共鸣对话' : '已关闭本地共鸣对话' });
  });

  document.querySelectorAll('.preset-btn[data-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const preset = btn.dataset.preset;
      if (preset === 'custom') {
        $('llmBase').focus();
        $('llmBase').select();
        return;
      }
      const values = preset === 'ollama'
        ? { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' }
        : { baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model' };
      $('llmBase').value = values.baseUrl;
      $('llmModel').value = values.model;
      dirty.delete('llm');
      const ok = await update(
        { llmConfig: { enabled: $('llmEnabled').checked, baseUrl: values.baseUrl, model: values.model, apiKey: $('llmKey').value } },
        { toast: preset === 'ollama' ? '已切换到 Ollama 预设' : '已切换到 LM Studio 预设' },
      );
      setStatus($('llmStatus'), ok ? '预设已保存，可点击「测试连接」检查本机服务。' : '预设保存失败', ok ? 'ok' : 'err');
    });
  });

  function llmFormConfig() {
    return {
      enabled: $('llmEnabled').checked,
      baseUrl: $('llmBase').value.trim(),
      model: $('llmModel').value.trim(),
      apiKey: $('llmKey').value.trim(),
    };
  }

  function fillModelList(models) {
    modelCache = Array.isArray(models) ? models : [];
    const list = $('modelList');
    list.textContent = '';
    for (const id of modelCache) {
      const option = document.createElement('option');
      option.value = id;
      list.appendChild(option);
    }
  }

  function modelSummary(models) {
    if (!models.length) return '服务已连接，但没有返回已下载的模型';
    const head = models.slice(0, 6).join('、');
    return models.length > 6 ? `${head} 等 ${models.length} 个模型` : head;
  }

  $('btnFetchModels').addEventListener('click', async () => {
    const status = $('llmStatus');
    setStatus(status, '正在读取本机模型列表…', 'info');
    $('btnFetchModels').disabled = true;
    try {
      const res = await api.listModels({ baseUrl: $('llmBase').value.trim(), apiKey: $('llmKey').value.trim() });
      if (res?.ok) {
        fillModelList(res.models || []);
        if (!res.models?.length) {
          setStatus(status, '已连接模型服务，但列表为空：请先在本机下载/加载一个模型。', 'info');
        } else {
          if (!$('llmModel').value.trim() && res.models[0]) {
            $('llmModel').value = res.models[0];
            dirty.add('llm');
          }
          setStatus(status, `连接成功 · 发现 ${res.models.length} 个模型：${modelSummary(res.models)}`, 'ok');
        }
      } else {
        fillModelList([]);
        setStatus(status, '读取失败：' + (res?.error || '未知错误'), 'err');
      }
    } catch (error) {
      setStatus(status, '读取失败：' + String(error?.message || error), 'err');
    } finally {
      $('btnFetchModels').disabled = false;
    }
  });

  $('btnSaveLlm').addEventListener('click', async () => {
    const status = $('llmStatus');
    const cfg = llmFormConfig();
    dirty.delete('llm');
    const ok = await update({ llmConfig: cfg }, {
      onError: (message) => setStatus(status, message, 'err'),
    });
    if (ok) {
      setStatus(status, `已保存 · 模型 ${cfg.model} · ${cfg.baseUrl}`, 'ok');
      showToast('AI 设置已保存');
    }
  });

  $('btnTestLlm').addEventListener('click', async () => {
    const status = $('llmStatus');
    const cfg = llmFormConfig();
    setStatus(status, '正在测试本机模型服务…', 'info');
    $('btnTestLlm').disabled = true;
    try {
      const res = await api.testLlm(cfg);
      if (res?.ok) {
        fillModelList(res.models || []);
        setStatus(status, `连接成功 · ${modelSummary(res.models || [])}`, 'ok');
      } else {
        setStatus(status, '连接失败：' + (res?.error || '未知错误'), 'err');
      }
    } catch (error) {
      setStatus(status, '连接失败：' + String(error?.message || error), 'err');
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
  for (const id of ['followCursor', 'ambientIdle', 'showHudPill', 'lockedClickThrough', 'autoGhostInGame', 'perchOnActiveWindow', 'buddyEnabled']) {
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