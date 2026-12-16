'use strict';

// A session belongs to one window and one character revision, including its persona.
// A late reply must never animate another pet or enter its conversation.
function createChat({ dispatch, request = fetch, timeout = 18000 }) {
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
  }

  function reset() {
    cancel();
    history = [];
  }

  async function ask(message, config, system) {
    const text = String(message || '').trim();
    if (!text) return { ok: false, error: '消息不能为空' };
    let url;
    try {
      url = new URL(config.baseUrl);
      if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
          url.username || url.password || url.search || url.hash) throw new Error();
      url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
    } catch {
      return { ok: false, error: '请设置本机 Ollama 或 LM Studio 的 HTTP 回环地址' };
    }

    cancel();
    const controller = new AbortController();
    current = controller;
    const timer = setTimeout(() => controller.abort(), timeout);
    const user = { role: 'user', content: text };
    try {
      dispatch({ agent: 'thinking' });
      const headers = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers.Authorization = 'Bearer ' + config.apiKey;
      const response = await request(url, {
        method: 'POST', headers, redirect: 'error', signal: controller.signal,
        body: JSON.stringify({
          model: config.model || 'qwen2.5:7b', max_tokens: 120, temperature: 0.78,
          messages: [{ role: 'system', content: system }, ...history, user],
        }),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (current !== controller) return { ok: false, cancelled: true };
      controller.signal.throwIfAborted();
      const reply = String(data?.choices?.[0]?.message?.content || '').trim();
      if (!reply) throw new Error('模型返回内容为空');
      history = [...history, user, { role: 'assistant', content: reply }].slice(-6);
      const tag = reply.match(/^\[(happy|cheer|shy|wink|angry|sleepy|surprised|dizzy)\]\s*/i);
      dispatch({ emotion: tag?.[1].toLowerCase(), text: reply.slice(tag?.[0].length || 0).trim() || reply });
      return { ok: true, reply };
    } catch (error) {
      if (current !== controller) return { ok: false, cancelled: true };
      dispatch({ emotion: 'dizzy' });
      return { ok: false, error: controller.signal.aborted ? '本地模型响应超时' : String(error.message || error) };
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
