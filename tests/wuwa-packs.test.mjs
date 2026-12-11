import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WUWA_CHARACTER_IDS, WUWA_CHARACTERS } from '../tools/wuwa-pipeline/characters.mjs';
import { runPackQa } from '../tools/wuwa-pipeline/qa-grid.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('all 7 Wuthering Waves v2 desktop-pet avatar packs pass schema, topology, and live 9-grid WebGL QA', async (t) => {
  for (const id of WUWA_CHARACTER_IDS) {
    await t.test(`character pack: ${id}`, async () => {
      const packPath = join(REPO_ROOT, 'avatars/wuwa', `${id}.json`);
      assert.ok(existsSync(packPath), `Missing pack file: ${packPath}`);

      const pack = JSON.parse(readFileSync(packPath, 'utf8'));
      const spec = WUWA_CHARACTERS[id];

      assert.equal(pack.format, 'bot-avatar-pack');
      assert.equal(pack.version, 2, `${id} must be AvatarPack version 2`);
      assert.ok(pack.rig && typeof pack.rig === 'object');
      assert.equal(pack.rig.eyes?.style, 'wuwa', `${id} must enable wuwa eye shader`);

      for (const reqLayer of ['face', 'back', 'hair', 'eyes', 'flat']) {
        assert.ok(
          typeof pack.layers?.[reqLayer] === 'string' && pack.layers[reqLayer].startsWith('data:image/'),
          `${id} missing required layer "${reqLayer}"`,
        );
      }

      // Character-specific topology checks from Spec Section 5.3
      if (id === 'shorekeeper' || id === 'lily') {
        assert.ok(pack.layers.frontExtra?.startsWith('data:image/'), `${id} must include translucent frontExtra veil`);
        assert.equal(pack.rig.frontExtra?.mode, 'veil', `${id} frontExtra must use veil mode`);
      }
      if (id === 'rover-male') {
        assert.equal(pack.rig.locks?.swing, 0, 'rover-male must disable side-lock swing (short-no-locks)');
      }
      if (id === 'aemeath' || id === 'qingxiao') {
        assert.ok(pack.layers.backExtra?.startsWith('data:image/'), `${id} must include floating backExtra layer`);
      }
      if (['qingxiao', 'denia', 'rover-female', 'aemeath'].includes(id)) {
        assert.ok(pack.layers.frontExtra?.startsWith('data:image/'), `${id} must include frontExtra accessory/horn layer`);
        assert.equal(pack.rig.frontExtra?.mode, 'crown', `${id} frontExtra must use crown mode`);
      }

      const qaPng = join(REPO_ROOT, 'tools/wuwa-pipeline/qa', `${id}-qa.png`);
      const report = await runPackQa(packPath, qaPng);
      assert.equal(
        report.ok,
        true,
        `${id} failed 9-grid WebGL QA: errors=${JSON.stringify(report.errors)} metrics=${JSON.stringify(report.metrics)}`,
      );
      assert.equal(report.metrics.hasEyes, true);
      assert.equal(report.metrics.borderClipPx, 0);
      assert.ok(report.metrics.chinDarkBowlRatio < 0.02, `expected chinDarkBowlRatio < 0.02, got ${report.metrics.chinDarkBowlRatio}`);
      assert.ok(existsSync(qaPng), `Expected QA sheet PNG at ${qaPng}`);
    });
  }
});
