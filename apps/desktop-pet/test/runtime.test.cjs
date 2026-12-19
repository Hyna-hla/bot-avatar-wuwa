'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCursorRouter, hitTest } = require('../src/cursor.cjs');
const { createSettingsStore, normalizeSettings } = require('../src/settings.cjs');
const { createCharacterLoader } = require('../src/characters.js');
const { createChat } = require('../src/chat.cjs');
const { createVoicePlayer } = require('../src/voice.js');
const { createRecovery } = require('../src/recovery.cjs');
const {
  sanitizeSettingsPatch,
  validateLlmConfig,
  describePomodoro,
} = require('../src/control.cjs');

const { presets, sameEndpoint } = require('../src/providers.cjs');
const { dockAt, dockLayout } = require('../src/edge.cjs');
const openai = { provider: 'openai', enabled: true, ...presets.openai, apiKey: 'fake-openai' };

test('late replies cannot reach a new persona or its chat history', async () => {
  const commands = [];
  const calls = [];
  const chat = createChat({
    dispatch: cmd => commands.push(cmd),
    request: (url, options) => new Promise(resolve => calls.push({ url, options, resolve })),
  });
  const config = openai;
  const reply = content => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
  chat.bind('first', 0);
  const first = chat.ask('one', config, 'persona');
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].url.pathname, '/v1/chat/completions');
  calls[0].resolve(reply('[happy]hi'));
  await first;
  const late = chat.ask('two', config, 'persona');
  assert.equal(JSON.parse(calls[1].options.body).messages.length, 4);
  chat.bind('second', 0);
  assert(calls[1].options.signal.aborted);
  const next = chat.ask('three', config, 'other persona');
  assert.equal(JSON.parse(calls[2].options.body).messages.length, 2);
  calls[1].resolve(reply('late'));
  assert((await late).cancelled);
  assert.equal(commands.at(-1).agent, 'thinking');
  calls[2].resolve(reply('[wink]ok'));
  await next;
  assert.equal(commands.at(-2).text, 'ok');
  assert.equal(commands.at(-1).agent, 'idle');
  assert(!commands.some(cmd => cmd.text === 'late'));
});

test('chat deadline covers an unfinished response body', async () => {
  const commands = [];
  const chat = createChat({
    timeout: 20,
    dispatch: cmd => commands.push(cmd),
    request: async (_, { signal }) => ({
      ok: true, json: () => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
    }),
  });
  const result = await chat.ask('hi', openai, '');
  assert.match(result.error, /超时/);
  assert.equal(commands.at(-1).agent, 'idle');
});

test('stale decoding and audio completion cannot interrupt the current speaker', async t => {
  const sources = [];
  let resolveDecode;
  const audio = {
    decodeAudioData: () => new Promise(resolve => { resolveDecode = resolve; }),
    createBufferSource() {
      const src = { connect() {}, disconnect() {}, start() {}, stop() { this.stopped = true; } };
      sources.push(src);
      return src;
    },
    createAnalyser: () => ({ connect() {}, disconnect() {}, getByteTimeDomainData() {} }),
  };
  const player = createVoicePlayer({
    context: () => audio, amplitude() {},
    request: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }),
  });
  t.after(player.stop);
  const old = player.speak('sovits', 'old');
  await new Promise(resolve => setImmediate(resolve));
  audio.decodeAudioData = async () => ({});
  await player.speak('sovits', 'second');
  resolveDecode({});
  await old;
  assert.equal(sources.length, 1);
  const ended = sources[0].onended;
  await player.speak('sovits', 'third');
  ended();
  assert.equal(sources[0].stopped, true);
  assert.equal(sources[1].stopped, undefined);
  player.stop();
  assert.equal(sources[1].stopped, true);
});

test('GPU failures back off, stop at three and cancel on close', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reloads = 0, blocked = 0, now = 0;
  const recovery = createRecovery({
    reload: () => reloads++, exhausted: () => blocked++, reset() {}, now: () => now,
  });
  for (const delay of [300, 600, 1200]) {
    const previous = reloads;
    recovery.fail();
    recovery.fail();
    t.mock.timers.tick(delay - 1);
    assert.equal(reloads, previous);
    t.mock.timers.tick(1);
    assert.equal(reloads, previous + 1);
  }
  recovery.fail();
  assert.equal(blocked, 1);
  now = 61000;
  recovery.fail();
  recovery.dispose();
  t.mock.timers.tick(5000);
  assert.equal(reloads, 3);
  assert.equal(blocked, 1);
});

function fakeWindow(x) {
  return Object.assign(new EventEmitter(), {
    webContents: new EventEmitter(),
    isDestroyed: () => false,
    getBounds: () => ({ x, y: 0, width: 160, height: 160 }),
    frames: [],
    ignored: [],
  });
}

test('moving the rotated silhouette preserves transparent click-through outside the face', () => {
  const mask = new Uint8Array(4096);
  mask[32 * 64 + 52] = 1;
  const theta = 17 * Math.PI / 180;
  const rect = { left: 0, top: 0, right: 64, bottom: 64, cos: Math.cos(theta), sin: Math.sin(theta) };
  const entry = { zones: [], rect, mask };
  assert(!hitTest(entry, 52, 32));
  assert(hitTest(entry, 32 + 20.5 * rect.cos - 0.5 * rect.sin, 32 + 20.5 * rect.sin + 0.5 * rect.cos));
  assert(!hitTest(entry, 0, 0));
});

test('dual windows share sampling, hit actual canvas coordinates and handle stationary changes', () => {
  const main = fakeWindow(0);
  const buddy = fakeWindow(200);
  let pt = { x: 49, y: 32 };
  let locked = false;
  let reads = 0;
  const router = createCursorRouter({
    position: () => { reads++; return pt; },
    follow: () => false,
    locked: () => locked,
    activity: () => {},
    sendCursor: (w, frame) => w.frames.push(frame),
    ignoreMouse: (w, value) => w.ignored.push(value),
  });
  const rect = { left: 48, top: 32, right: 112, bottom: 96 };
  const mask = new Uint8Array(4096);
  mask[1] = 1;
  for (const w of [main, buddy]) {
    router.attach(w);
    router.setMask(w, { mask, rect });
  }
  assert.equal(router.sample(0), 16);
  assert.equal(reads, 1);
  assert.deepEqual(main.ignored, [true, false]);
  assert.deepEqual(buddy.ignored, [true]);
  router.sample(16);
  assert.equal(main.frames.length, 1);
  pt = { x: 249, y: 32 };
  router.sample(32);
  assert.equal(main.frames.at(-1).inside, false);
  assert.equal(buddy.frames.at(-1).hit, true);
  locked = true;
  router.invalidate();
  router.sample(48);
  assert.equal(buddy.ignored.at(-1), true);
  locked = false;
  router.setMask(buddy, null);
  router.setZones(buddy, [rect]);
  router.sample(64);
  assert.equal(buddy.ignored.at(-1), false);
  buddy.emit('closed');
  assert.equal(router.sample(640), 80);
  assert.equal(main.frames.length, 2);
});

test('out-of-order loads, repeated selection and same-name reimport', async () => {
  const pending = [];
  const defined = [];
  const selected = [];
  const released = [];
  const choose = createCharacterLoader({
    load: id => new Promise(resolve => pending.push({ id, resolve })),
    define: (id, pack) => defined.push(pack),
    select: id => selected.push(id),
    release: id => released.push(id),
    failed: assert.fail,
  });
  const a = choose('a', 0);
  const b = choose('b', 0);
  const again = choose('a', 0);
  assert.equal(pending.length, 2);
  pending[0].resolve('first');
  pending[1].resolve('late');
  await Promise.all([a, b, again]);
  assert.deepEqual(selected, ['a']);
  await choose('a', 0);
  for (const id of ['a', 'b', 'c', 'd']) {
    const task = choose(id, 1);
    pending.at(-1).resolve(id);
    await task;
  }
  assert.deepEqual(defined, ['first', 'a', 'b', 'c', 'd']);
  assert.deepEqual(released, ['a']);
});

test('partial settings migrate and pending updates survive immediate quit', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({
    buddy: { character: 'removed', size: -1 }, llmConfig: { model: 'local' }, x: 'bad', bridgePort: -1,
  }));
  const store = createSettingsStore(() => file, () => state);
  const state = store.load([{ id: 'aemeath' }, { id: 'rover-female' }]);
  assert.equal(state.buddy.character, 'rover-female');
  assert.equal(state.buddy.size, 200);
  assert.equal(state.x, null);
  assert.equal(state.bridgePort, 18765);
  assert.equal(state.llmConfig.enabled, false);
  store.schedule();
  state.x = -720;
  store.schedule();
  store.flush();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), state);
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
});

test('model configuration is HTTPS-only, strips complete endpoints, and never migrates old keys', () => {
  for (const baseUrl of ['http://localhost:11434/v1', 'https://127.0.0.1/v1', 'https://[::1]/v1',
    'https://user:key@example.org', 'https://example.org/v1?key=x', 'https://example.org/#key',
    'https://localhost/v1', 'http://api.openai.com/v1', 'https://example.org/v1/messages']) {
    assert.equal(validateLlmConfig({ ...openai, baseUrl }).ok, false, baseUrl);
  }
  const ok = validateLlmConfig({ ...openai, baseUrl: 'https://gateway.example/prefix/v1/chat/completions/' });
  assert.equal(ok.value.baseUrl, 'https://gateway.example/prefix/v1');
  assert(!sameEndpoint(ok.value, openai));
  assert(!sameEndpoint(openai, { ...openai, provider: 'anthropic' }));
  assert(!('apiKey' in ok.value));
  const old = normalizeSettings({ llmConfig: { enabled: true, baseUrl: 'http://localhost:11434/v1', apiKey: 'old' } }, []);
  assert.equal(old.llmConfig.enabled, false);
  assert.equal(old.llmConfig.provider, 'openai');
  assert(!('apiKey' in normalizeSettings({ llmConfig: openai }, []).llmConfig));
});

test('disabled or missing credentials prevent requests and HTTP errors do not echo sensitive text', async () => {
  let calls = 0;
  const chat = createChat({ dispatch() {}, request: async () => {
    calls++;
    return { ok: false, status: 401, json: () => ({ error: openai.apiKey }) };
  } });
  for (const config of [{ ...openai, enabled: false }, { ...openai, apiKey: '' }]) {
    assert.equal((await chat.ask('hi', config, '')).ok, false);
  }
  assert.equal(calls, 0);
  const res = await chat.ask('hi', openai, '');
  assert.match(res.error, /401/);
  assert(!res.error.includes(openai.apiKey));
});

test('OpenAI and Anthropic use distinct auth, role, history, and response formats', async () => {
  for (const provider of Object.keys(presets)) {
    const config = { ...presets[provider], provider, enabled: true, apiKey: 'test' };
    const calls = [];
    const commands = [];
    const chat = createChat({ dispatch: cmd => commands.push(cmd), request: async (url, options) => {
      calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
      return { ok: true, json: () => provider === 'openai'
        ? { choices: [{ message: { content: '[shy]你好' } }] }
        : { content: [{ type: 'thinking', thinking: 'ignore' }, { type: 'text', text: '[shy]' }, { type: 'text', text: '你好' }] } };
    } });
    for (let i = 0; i < 5; i++) assert.equal((await chat.ask('hi', config, 'persona')).reply, '[shy]你好');
    assert.deepEqual(commands.at(-2), { emotion: 'shy', text: '你好' });
    const { url, headers, body } = calls.at(-1);
    if (provider === 'openai') {
      assert.equal(url.href, 'https://api.openai.com/v1/chat/completions');
      assert.equal(headers.Authorization, 'Bearer test');
      assert(!headers['x-api-key']);
      assert.deepEqual(body.messages.shift(), { role: 'system', content: 'persona' });
    } else {
      assert.equal(url.href, 'https://api.anthropic.com/v1/messages');
      assert.equal(headers['x-api-key'], 'test');
      assert(headers['anthropic-version']);
      assert(!headers.Authorization);
      assert.equal(body.system, 'persona');
      assert(body.max_tokens > 0);
    }
    assert.deepEqual(body.messages.map(m => m.role), ['user','assistant','user','assistant','user','assistant','user']);
  }
});

test('all four work area edges, screen seams, small sizes and corner clamping', () => {
  const display = { id: 3, workArea: { x: -1920, y: -120, width: 1920, height: 1040 } };
  const middle = { x: -960, y: 400 };
  assert.equal(dockAt(display, middle, middle, 200), null);
  for (const [edge, pt] of Object.entries({
    left: { x: -1919, y: 400 }, right: { x: -1, y: 400 },
    top: { x: -960, y: -118 }, bottom: { x: -960, y: 919 },
  })) {
    const dock = dockAt(display, pt, pt, 200);
    assert.deepEqual(dock, { edge, display: 3, ratio: 0.5 });
    const { x, y, peek } = dockLayout(dock, display.workArea, 384, 200);
    assert.equal(x, edge === 'left' ? -1920 : edge === 'right' ? -384 : -1152);
    assert.equal(y, edge === 'top' ? -120 : edge === 'bottom' ? 536 : 208);
    assert.equal(peek.along, 192);
    assert.equal(peek.diameter, 80);
    const corner = dockLayout({ ...dock, ratio: 0 }, display.workArea, 250, 130);
    assert(corner.peek.along >= corner.peek.diameter / 2);
    assert.equal(normalizeSettings({ dock }, []).dock.edge, edge);
    assert.equal(normalizeSettings({ dock, edgeSnap: false }, []).dock, null);
  }
});

test('settings patch sanitizer clamps ranges, rejects bad values and truncates personas', () => {
  const chars = [{ id: 'aemeath' }, { id: 'lily' }];
  const res = sanitizeSettingsPatch({
    size: 999, maxFps: 120, ttsMode: 'system', grooveBpm: -5,
    lockedClickThrough: true, character: 'lily', ignored: 'x',
  }, chars);
  assert.equal(res.ok, true);
  assert.deepEqual(res.clean, {
    size: 420, maxFps: 120, ttsMode: 'system', grooveBpm: 0,
    lockedClickThrough: true, character: 'lily',
  });
  for (const bad of [
    { character: 'nope' },
    { buddyCharacter: 'nope' },
    { maxFps: 45 },
    { bridgePort: 70000 },
    { bridgePort: 1.5 },
    { size: 'big' },
    { sfxMute: 'yes' },
    { ttsMode: 'cloud' },
  ]) {
    assert.equal(sanitizeSettingsPatch(bad, chars).ok, false, JSON.stringify(bad));
  }
  const withLlm = sanitizeSettingsPatch({ llmConfig: openai }, chars);
  assert.equal(withLlm.ok, true);
  assert.equal(withLlm.clean.llmConfig.baseUrl, openai.baseUrl);
  assert.equal(sanitizeSettingsPatch({ llmConfig: { baseUrl: 'http://evil.example/v1', model: 'm' } }, chars).ok, false);
  const persona = sanitizeSettingsPatch({ persona: { characterId: 'lily', systemPrompt: 'x'.repeat(5000) } }, chars);
  assert.equal(persona.ok, true);
  assert.equal(persona.clean.persona.systemPrompt.length, 4000);
});

test('pomodoro deadline persists, migrates and formats with ceiling seconds', () => {
  assert.deepEqual(describePomodoro(0, 1000), { active: false, remainingMs: 0, text: '' });
  assert.deepEqual(describePomodoro(1000 + 124000, 1000), { active: true, remainingMs: 124000, text: '02:04' });
  assert.deepEqual(describePomodoro(1000 + 1, 1000), { active: true, remainingMs: 1, text: '00:01' });
  assert.equal(describePomodoro(999, 1000).active, false);
  const state = normalizeSettings({ pomodoroEndsAt: 555 }, [{ id: 'aemeath' }]);
  assert.equal(state.pomodoroEndsAt, 555);
  const broken = normalizeSettings({ pomodoroEndsAt: 'soon' }, [{ id: 'aemeath' }]);
  assert.equal(broken.pomodoroEndsAt, 0);
});

test('chat reset clears history and cancels any in-flight reply', async () => {
  const commands = [];
  const calls = [];
  const chat = createChat({
    dispatch: cmd => commands.push(cmd),
    request: (url, options) => new Promise(resolve => calls.push({ url, options, resolve })),
  });
  const reply = content => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
  const config = openai;
  chat.bind('aemeath', 0);
  const first = chat.ask('one', config, 'persona');
  calls[0].resolve(reply('[happy]hi'));
  await first;
  chat.reset();
  const inflight = chat.ask('two', config, 'persona');
  assert.equal(JSON.parse(calls[1].options.body).messages.length, 2, 'history was cleared');
  const pending = chat.ask('three', config, 'persona');
  assert.equal(calls[1].options.signal.aborted, true);
  calls[1].resolve(reply('[angry]late'));
  assert.equal((await inflight).cancelled, true);
  calls[2].resolve(reply('[cheer]fresh'));
  assert.equal((await pending).ok, true);
  assert.equal(JSON.parse(calls[2].options.body).messages.length, 2, 'only the new turn remains');
});
