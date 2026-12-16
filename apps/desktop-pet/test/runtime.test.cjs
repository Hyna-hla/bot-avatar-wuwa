'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCursorRouter } = require('../src/cursor.cjs');
const { createSettingsStore, normalizeSettings } = require('../src/settings.cjs');
const { createCharacterLoader } = require('../src/characters.js');
const { createChat } = require('../src/chat.cjs');
const { createVoicePlayer } = require('../src/voice.js');
const { createRecovery } = require('../src/recovery.cjs');
const {
  sanitizeSettingsPatch,
  validateLlmConfig,
  normalizeLoopbackBaseUrl,
  describePomodoro,
} = require('../src/control.cjs');

test('late replies cannot reach a new persona or its chat history', async () => {
  const commands = [];
  const calls = [];
  const chat = createChat({
    dispatch: cmd => commands.push(cmd),
    request: (url, options) => new Promise(resolve => calls.push({ url, options, resolve })),
  });
  const config = { baseUrl: 'http://127.0.0.1:11434/v1/' };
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
  const result = await chat.ask('hi', { baseUrl: 'http://localhost:1234/v1' }, '');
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

test('loopback-only LLM config validation rejects public hosts, credentials and fragments', () => {
  assert.equal(normalizeLoopbackBaseUrl('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1');
  assert.equal(normalizeLoopbackBaseUrl('http://localhost:1234/v1'), 'http://localhost:1234/v1');
  for (const bad of [
    'https://127.0.0.1:11434/v1',
    'http://api.openai.com/v1',
    'http://192.168.1.5:11434/v1',
    'http://user:pw@127.0.0.1:11434/v1',
    'http://127.0.0.1:11434/v1?x=1',
    'http://127.0.0.1:11434/v1#frag',
    '',
  ]) {
    assert.equal(normalizeLoopbackBaseUrl(bad), null, bad);
  }
  const ok = validateLlmConfig({ enabled: true, baseUrl: 'http://localhost:11434/v1/', model: ' qwen2.5:7b ', apiKey: ' k ' });
  assert.deepEqual(ok, {
    ok: true,
    value: { enabled: true, baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b', apiKey: 'k' },
  });
  assert.equal(validateLlmConfig({ baseUrl: 'http://example.com/v1', model: 'x' }).ok, false);
  assert.equal(validateLlmConfig({ baseUrl: 'http://127.0.0.1:11434/v1', model: '  ' }).ok, false);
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
  const withLlm = sanitizeSettingsPatch({
    llmConfig: { enabled: true, baseUrl: 'http://127.0.0.1:1234/v1', model: 'm' },
  }, chars, { baseUrl: 'http://127.0.0.1:11434/v1', model: 'old', apiKey: '', enabled: false });
  assert.equal(withLlm.ok, true);
  assert.equal(withLlm.clean.llmConfig.baseUrl, 'http://127.0.0.1:1234/v1');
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
  const config = { baseUrl: 'http://127.0.0.1:11434/v1' };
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
