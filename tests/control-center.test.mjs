// Batch 4 (v1.3.0) regression: Control Center window, conversation panel,
// pomodoro persistence, hide/show hotkey and optional external chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const petDir = path.join(rootDir, 'apps/desktop-pet');
const read = (rel) => fs.readFileSync(path.join(petDir, rel), 'utf8');

test('Batch 4: Control Center files exist and stay offline-first', () => {
  for (const file of ['src/settings.html', 'src/settings.js', 'src/settings-preload.cjs', 'src/control.cjs']) {
    assert.ok(fs.existsSync(path.join(petDir, file)), `${file} exists`);
  }
  const html = read('src/settings.html');
  const js = read('src/settings.js');
  const preload = read('src/settings-preload.cjs');
  for (const id of ['llmBase', 'llmModel', 'llmKey', 'btnSaveLlm', 'btnTestLlm', 'personaChar', 'personaText', 'charGrid', 'sizeRange', 'ttsSeg', 'shortcutList', 'bridgePort', 'btnResetAll']) {
    assert.ok(html.includes(`id="${id}"`), `settings.html contains #${id}`);
  }
  assert.ok(html.includes('data-preset="openai"') && html.includes('data-preset="anthropic"'));
  assert.ok(!preload.includes('settings:list-models'));
  for (const channel of ['settings:get', 'settings:update', 'settings:action', 'settings:test-llm']) {
    assert.ok(preload.includes(channel), `settings preload exposes ${channel}`);
  }
  assert.ok(!/https?:\/\/(?!127\.0\.0\.1|localhost)/.test(html + js), 'settings UI must not reference external origins');
  assert.ok(html.includes("default-src 'none'"), 'settings window keeps a strict CSP');
  assert.ok(html.includes('data-tab="assistant"') && html.includes('data-tab="appearance"') && html.includes('data-tab="audio"') && html.includes('data-tab="system"') && html.includes('data-tab="about"'), 'all five tabs exist');
});

test('Batch 4: main process wires control IPC, provider tests, hide/show and persistent pomodoro', () => {
  const main = read('src/main.cjs');
  for (const marker of [
    'buildSettingsSnapshot',
    'applySettingsUpdate',
    'handleSettingsAction',
    'testConnection',
    'openSettingsWindow',
    'settings:get',
    'settings:update',
    'settings:action',
    'settings:test-llm',
    'restorePomodoro',
    'setPetVisible',
    'togglePetHidden',
    'CommandOrControl+Shift+H',
    'CommandOrControl+Shift+C',
    'sanitizeSettingsPatch',
    'describePomodoro',
  ]) {
    assert.ok(main.includes(marker), `main.cjs includes ${marker}`);
  }
  // The chat panel can request a history reset on the main side.
  assert.ok(read('src/chat.cjs').includes('reset'), 'chat session exposes reset()');
  assert.ok(read('src/preload.cjs').includes('pet:chat-clear'), 'preload bridges pet:chat-clear');
  assert.ok(read('src/preload.cjs').includes('pet:open-settings'), 'preload bridges pet:open-settings');
});

test('Batch 4: pet renderer ships a scrollable chat panel and wrapping bubble', () => {
  const html = read('src/index.html');
  const renderer = read('src/renderer.js');
  for (const id of ['chatPanel', 'chatLog', 'chatTitle', 'chatSettings', 'chatClear', 'chatChips']) {
    assert.ok(html.includes(`id="${id}"`), `index.html contains #${id}`);
  }
  assert.ok(html.includes('white-space: normal'), 'speech bubble wraps long text');
  assert.ok(html.includes('-webkit-line-clamp: 4'), 'speech bubble clamps to four lines');
  assert.ok(renderer.includes('appendMessage') && renderer.includes('clearChatMessages') && renderer.includes('submitChat'), 'renderer manages chat history');
  assert.ok(renderer.includes('window.petAPI.clearChat') && renderer.includes('window.petAPI.openSettings'), 'renderer bridges new controls');
});

test('Batch 4: package version is bumped to 1.4.0', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.version, '1.4.0');
  assert.ok(pkg.scripts['ui-qa'], 'ui-qa script is registered');
});