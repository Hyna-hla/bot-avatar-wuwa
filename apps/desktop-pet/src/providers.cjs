'use strict';

const presets = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5' },
};

function normalizeBaseUrl(raw, provider) {
  try {
    const text = String(raw || '').trim();
    const url = new URL(text);
    const host = url.hostname.replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(text) ||
        !host.includes('.') || host.endsWith('.localhost') || host.endsWith('.local') ||
        /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.)/.test(host)) return null;
    let path = url.pathname.replace(/\/+$/, '');
    const endpoint = provider === 'anthropic' ? '/messages' : '/chat/completions';
    if (path.endsWith(endpoint)) path = path.slice(0, -endpoint.length);
    if (/\/(messages|chat\/completions|responses)$/.test(path)) return null;
    return url.origin + (path || '/v1');
  } catch {
    return null;
  }
}

// Keep the key out of preferences. Never reuse it after a host or protocol change.
function validateLlmConfig(raw, fallback = {}) {
  const provider = raw?.provider ?? fallback.provider;
  if (typeof provider !== 'string' || !Object.hasOwn(presets, provider)) return { ok: false, error: '请选择 OpenAI 或 Anthropic' };
  const prior = provider === fallback.provider ? fallback : presets[provider];
  const baseUrl = normalizeBaseUrl(raw.baseUrl ?? prior.baseUrl, provider);
  if (!baseUrl) return { ok: false, error: '请填写外部 HTTPS 接口地址，例如服务商提供的 /v1 地址' };
  const model = String(raw.model ?? prior.model ?? '').trim();
  if (!model || model.length > 200) return { ok: false, error: '请填写有效的模型名称' };
  const enabled = raw.enabled ?? fallback.enabled ?? false;
  if (typeof enabled !== 'boolean') return { ok: false, error: '启用状态无效' };
  const apiKey = String(raw.apiKey || '').trim();
  if (apiKey && !/^[!-~]{1,4096}$/.test(apiKey)) return { ok: false, error: '请检查 API Key 是否有空格或换行' };
  return { ok: true, value: { provider, baseUrl, model, enabled }, apiKey };
}

function sameEndpoint(a, b) {
  return a.provider === b.provider && a.baseUrl === b.baseUrl;
}

function modelRequest(config, messages, system) {
  const { provider, model, baseUrl, apiKey } = config;
  const claude = provider === 'anthropic';
  const headers = { 'Content-Type': 'application/json' };
  if (claude) {
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = baseUrl === presets.anthropic.baseUrl ? '2026-10-21' : '2023-06-01';
  } else {
    headers.Authorization = 'Bearer ' + apiKey;
  }
  const body = claude
    ? { model, max_tokens: 512, system, messages }
    : { model, max_completion_tokens: 512, messages: [{ role: 'system', content: system }, ...messages] };
  return {
    url: new URL(baseUrl + (claude ? '/messages' : '/chat/completions')),
    options: { method: 'POST', headers, redirect: 'error', body: JSON.stringify(body) },
  };
}

function replyText(data, provider) {
  const content = provider === 'anthropic' ? data?.content : data?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) return content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('').trim();
  return typeof content === 'string' ? content.trim() : '';
}

function httpError(status) {
  const reason = {
    400: '请检查模型名称及接口格式', 401: '请检查 API Key', 403: '密钥无此模型的访问权限',
    404: '请检查接口地址和模型名称', 429: '请求过于频繁或额度不足', 529: '服务繁忙，请稍后再试',
  };
  return (reason[status] || '模型服务请求失败') + ' (HTTP ' + status + ')';
}

module.exports = { presets, validateLlmConfig, sameEndpoint, modelRequest, replyText, httpError };
