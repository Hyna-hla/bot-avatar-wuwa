'use strict';

const { validateLlmConfig, modelRequest, replyText, httpError } = require('./providers.cjs');

// A session belongs to one window and one character revision, including its persona.
// A late reply must never animate another pet or enter its conversation.
function createChat({ dispatch, request = fetch, timeout = 35000 }) {
  let identity;
  let history = [];
  let current;

  function cancel() {
    if (!current) return;
    current.abort();
    current = null;
    dispatch({ agent: 'idle' });
  }

  function bind(character, revision, persona) {
    if (identity?.character === character && identity.revision === revision && identity.persona === persona) return;
    cancel();
    identity = { character, revision, persona };
    history = [];
    return true;
  }

  function reset() {
    cancel();
    history = [];
  }

  async function ask(message, config, system) {
    const text = String(message || '').trim();
    if (!text) return { ok: false, error: '消息不能为空' };
    const checked = validateLlmConfig(config);
    if (!checked.ok) return checked;
    if (!checked.value.enabled) return { ok: false, error: '请先在控制中心启用外接对话' };
    if (!checked.apiKey) return { ok: false, error: '请在控制中心输入 API Key 并保存' };

    cancel();
    const controller = new AbortController();
    current = controller;
    const timer = setTimeout(() => controller.abort(), timeout);
    const user = { role: 'user', content: text };
    try {
      dispatch({ agent: 'thinking' });
      const { url, options } = modelRequest({ ...checked.value, apiKey: checked.apiKey }, [...history, user], system);
      const response = await request(url, { ...options, signal: controller.signal });
      if (current !== controller) return { ok: false, cancelled: true };
      if (!response.ok) return { ok: false, error: httpError(response.status) };
      const data = await response.json();
      if (current !== controller) return { ok: false, cancelled: true };
      controller.signal.throwIfAborted();
      const reply = replyText(data, checked.value.provider);
      if (!reply) return { ok: false, error: '模型没有返回文本，请检查模型与接口格式' };
      history = [...history, user, { role: 'assistant', content: reply }].slice(-6);
      const tag = reply.match(/^\[(happy|cheer|shy|wink|angry|sleepy|surprised|dizzy)\]\s*/i);
      dispatch({ emotion: tag?.[1].toLowerCase(), text: reply.slice(tag?.[0].length || 0).trim() || reply });
      return { ok: true, reply };
    } catch {
      if (current !== controller) return { ok: false, cancelled: true };
      dispatch({ emotion: 'dizzy' });
      return { ok: false, error: controller.signal.aborted ? '模型响应超时，请重试' : '连接失败，请检查网络、接口地址和返回格式' };
    } finally {
      clearTimeout(timer);
      if (current === controller) {
        current = null;
        dispatch({ agent: 'idle' });
      }
    }
  }

  return { bind, ask, cancel, reset };
}

module.exports = { createChat };
