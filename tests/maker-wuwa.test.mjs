import test from 'node:test';
import assert from 'node:assert/strict';
import { withHeadlessPage } from '../tools/lib/chrome-cdp.mjs';

async function setupMakerPage(ctx) {
  await ctx.navigate('/tools/poses.html?y=0&p=0&s=80');
  await ctx.evaluate(`import('/packages/maker/src/index.js').then(() => true)`);
}

test('maker WuWa 6-layer suite', async (t) => {
  await withHeadlessPage(async (ctx) => {
    await setupMakerPage(ctx);

    await t.test('test_multiToneGrow_preserves_black_and_white_streaks', async () => {
      const logStart = ctx.logs.length;
      const res = await ctx.evaluate(`(async () => {
        const w = 1024, h = 1024, n = w * h;
        const makePlane = () => ({
          w, h,
          r: new Float32Array(n),
          g: new Float32Array(n),
          b: new Float32Array(n),
          a: new Float32Array(n),
        });
        const F = makePlane();
        const BG = makePlane();
        const faceL = makePlane();
        const seed = new Uint8Array(n);
        const eyeGuard = new Uint8Array(n);

        const setPx = (img, x, y, r, g, b, a = 1) => {
          const i = y * w + x;
          img.r[i] = r; img.g[i] = g; img.b[i] = b; img.a[i] = a;
        };

        // Face skin in y in [380, 760), x in [320, 704)
        for (let y = 380; y < 760; y++) {
          for (let x = 320; x < 704; x++) {
            setPx(faceL, x, y, 246, 226, 208, 1);
            setPx(BG, x, y, 246, 226, 208, 1);
            setPx(F, x, y, 246, 226, 208, 1);
          }
        }

        // Upper back hair in y in [260, 380): majority black [340, 620), minority white streak [620, 670)
        for (let y = 260; y < 380; y++) {
          for (let x = 340; x < 620; x++) {
            setPx(BG, x, y, 30, 32, 40, 1);
            setPx(F, x, y, 30, 32, 40, 1);
          }
          for (let x = 620; x < 670; x++) {
            setPx(BG, x, y, 240, 243, 248, 1);
            setPx(F, x, y, 240, 243, 248, 1);
          }
        }

        // Contrasting gold hairclip at x in [480, 520), y in [350, 380) that must NOT be grown into
        for (let y = 350; y < 380; y++) {
          for (let x = 480; x < 520; x++) {
            setPx(BG, x, y, 235, 190, 55, 1);
            setPx(F, x, y, 235, 190, 55, 1);
          }
        }

        // Bangs seed overlapping forehead in y in [380, 480): black [340, 620) + white streak [620, 670)
        for (let y = 380; y < 480; y++) {
          for (let x = 340; x < 620; x++) {
            setPx(F, x, y, 28, 30, 38, 1);
            seed[y * w + x] = 1;
          }
          for (let x = 620; x < 670; x++) {
            setPx(F, x, y, 242, 245, 250, 1);
            seed[y * w + x] = 1;
          }
        }

        const grown = AvatarMaker.multiToneGrow(F, BG, faceL, seed, eyeGuard);

        let blackReach = 0;
        for (let y = 379; y >= 260; y--) {
          if (grown[y * w + 400]) blackReach = 380 - y;
          else break;
        }
        let whiteReach = 0;
        for (let y = 379; y >= 260; y--) {
          if (grown[y * w + 645]) whiteReach = 380 - y;
          else break;
        }

        // End-to-end check through buildLayers (extractFrontHair + multiToneGrow + taperFrontHairAtEars)
        const drawPng = (fn) => {
          const cv = document.createElement('canvas');
          cv.width = cv.height = 1024;
          const cx = cv.getContext('2d');
          fn(cx);
          return cv.toDataURL('image/png');
        };
        const backPng = drawPng((cx) => {
          cx.fillStyle = 'rgb(28, 30, 38)';
          cx.fillRect(300, 250, 320, 420);
          cx.fillStyle = 'rgb(242, 245, 250)';
          cx.fillRect(620, 250, 90, 420);
        });
        const facePng = drawPng((cx) => {
          cx.fillStyle = 'rgb(242, 212, 190)';
          cx.beginPath();
          cx.ellipse(512, 540, 180, 165, 0, 0, Math.PI * 2);
          cx.fill();
          // Protruding ears on both sides to exercise taperFrontHairAtEars
          cx.beginPath();
          cx.ellipse(322, 555, 26, 36, 0, 0, Math.PI * 2);
          cx.ellipse(702, 555, 26, 36, 0, 0, Math.PI * 2);
          cx.fill();
        });
        const flatPng = drawPng((cx) => {
          cx.fillStyle = 'rgb(28, 30, 38)';
          cx.fillRect(300, 250, 320, 420);
          cx.fillStyle = 'rgb(242, 245, 250)';
          cx.fillRect(620, 250, 90, 420);
          cx.fillStyle = 'rgb(242, 212, 190)';
          cx.beginPath();
          cx.ellipse(512, 540, 180, 165, 0, 0, Math.PI * 2);
          cx.fill();
          cx.beginPath();
          cx.ellipse(322, 555, 26, 36, 0, 0, Math.PI * 2);
          cx.ellipse(702, 555, 26, 36, 0, 0, Math.PI * 2);
          cx.fill();
          // Eyes
          cx.fillStyle = 'rgb(210, 150, 40)';
          cx.fillRect(420, 520, 36, 60);
          cx.fillRect(568, 520, 36, 60);
          // Dual-tone bangs overlapping forehead (y: 365..475)
          cx.fillStyle = 'rgb(28, 30, 38)';
          cx.fillRect(350, 365, 270, 110);
          cx.fillStyle = 'rgb(242, 245, 250)';
          cx.fillRect(620, 365, 55, 110);
        });

        const built = await AvatarMaker.buildLayers({ flat: flatPng, back: backPng, face: facePng });
        const hairIm = new Image();
        hairIm.src = built.layers.hair;
        await hairIm.decode();
        const hcv = document.createElement('canvas');
        hcv.width = hcv.height = 1024;
        const hcx = hcv.getContext('2d', { willReadFrequently: true });
        hcx.drawImage(hairIm, 0, 0);

        // Map working coords (x=450, y=365) and (x=645, y=365) just above the forehead hairline (375)
        // Core bbox is x:[296, 728] (w=432), y:[250, 705] (h=455) -> side = 455 / 0.84
        const hd = hcx.getImageData(0, 0, 1024, 1024).data;
        let grownWhitePixels = 0;
        let grownBlackPixels = 0;
        for (let i = 0; i < 1024 * 1024; i++) {
          const r = hd[i * 4], g = hd[i * 4 + 1], b = hd[i * 4 + 2], a = hd[i * 4 + 3];
          if (a > 200 && r > 225 && g > 225 && b > 230) grownWhitePixels++;
          if (a > 200 && r < 50 && g < 50 && b < 60) grownBlackPixels++;
        }

        return {
          isUint8: grown instanceof Uint8Array,
          onLib: typeof AvatarMaker._lib.multiToneGrow === 'function',
          blackReach,
          whiteReach,
          goldClipBlocked: grown[370 * w + 500] === 0,
          faceBlocked: grown[500 * w + 400] === 0,
          grownWhitePixels,
          grownBlackPixels,
        };
      })()`);

      assert.equal(res.isUint8, true);
      assert.equal(res.onLib, true);
      assert.ok(res.blackReach >= 22 && res.blackReach <= 25, `expected black hair root to grow ~24px, got ${res.blackReach}`);
      assert.ok(res.whiteReach >= 22 && res.whiteReach <= 25, `expected white streak root to grow ~24px, got ${res.whiteReach}`);
      assert.equal(res.goldClipBlocked, true, 'contrasting gold hairclip must not be absorbed into grown hair');
      assert.equal(res.faceBlocked, true, 'face skin must not be absorbed into grown hair');
      assert.ok(res.grownWhitePixels > 5000, `expected extracted hair layer to keep & grow white streak, got ${res.grownWhitePixels} px`);
      assert.ok(res.grownBlackPixels > 20000, `expected extracted hair layer to keep & grow black hair, got ${res.grownBlackPixels} px`);
      assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_svg_halo_routes_to_backExtra_without_shrinking_face', async () => {
      const logStart = ctx.logs.length;
      const res = await ctx.evaluate(`(async () => {
        const svg = \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
          <rect width="1024" height="1024" fill="#888888"/>
          <g id="energy-halo">
            <circle cx="512" cy="512" r="465" fill="none" stroke="#38e8ff" stroke-width="32"/>
          </g>
          <g id="back-hair">
            <circle cx="512" cy="500" r="280" fill="#ff78a8"/>
          </g>
          <g id="face">
            <ellipse cx="512" cy="548" rx="195" ry="175" fill="#fbf0e4"/>
          </g>
          <g id="eyes">
            <rect x="415" y="520" width="38" height="64" rx="19" fill="#d99b26"/>
            <rect x="571" y="520" width="38" height="64" rx="19" fill="#d99b26"/>
          </g>
          <g id="front-hair">
            <path d="M320,490 Q512,330 704,490 L690,620 L650,620 L645,485 L512,510 L379,485 L374,620 L334,620 Z" fill="#ff8db8"/>
          </g>
          <g id="butterfly-veil">
            <path d="M290,360 Q512,260 734,360 L750,580 Q690,560 675,430 Q512,350 349,430 Q334,560 274,580 Z" fill="#88d4ff" fill-opacity="0.62"/>
          </g>
        </svg>\`;

        const parsed = await AvatarMaker.parseSvgLayers(svg);
        const roles = Object.fromEntries(parsed.layers.map((l) => [l.id, l.role]));

        const packWithHalo = await AvatarMaker.buildFromSvgLayers(parsed.layers);
        const coreOnlyLayers = parsed.layers.filter((l) => l.id !== 'energy-halo' && l.id !== 'butterfly-veil');
        const packWithoutHalo = await AvatarMaker.buildFromSvgLayers(coreOnlyLayers);

        return {
          roles,
          rxWithHalo: packWithHalo.rig.head.rx,
          rxWithoutHalo: packWithoutHalo.rig.head.rx,
          extraExtent: packWithHalo.rig.extraExtent,
          versionWithHalo: packWithHalo.version,
          versionWithoutHalo: packWithoutHalo.version,
          hasBackExtra: Boolean(packWithHalo.layers.backExtra),
          hasFrontExtra: Boolean(packWithHalo.layers.frontExtra),
          coreHasBackExtra: Boolean(packWithoutHalo.layers.backExtra),
        };
      })()`);

      assert.equal(res.roles['energy-halo'], 'backExtra');
      assert.equal(res.roles['butterfly-veil'], 'frontExtra');
      assert.equal(res.roles['back-hair'], 'back');
      assert.equal(res.roles['face'], 'face');
      assert.equal(res.roles['eyes'], 'eyes');
      assert.equal(res.roles['front-hair'], 'hair');
      assert.ok(
        Math.abs(res.rxWithHalo - res.rxWithoutHalo) < 0.01,
        `expected halo not to shrink skull rx: with=${res.rxWithHalo}, without=${res.rxWithoutHalo}`,
      );
      assert.ok(res.extraExtent > 0.5, `expected rig.extraExtent > 0.5 for 94% halo, got ${res.extraExtent}`);
      assert.equal(res.versionWithHalo, 2);
      assert.equal(res.versionWithoutHalo, 1);
      assert.equal(res.hasBackExtra, true);
      assert.equal(res.hasFrontExtra, true);
      assert.equal(res.coreHasBackExtra, false);
      assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_short_no_locks_preset_disables_swing', async () => {
      const logStart = ctx.logs.length;
      const res = await ctx.evaluate(`(async () => {
        const svg = \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
          <g id="back-hair"><circle cx="512" cy="500" r="360" fill="#23252e"/></g>
          <g id="face"><ellipse cx="512" cy="548" rx="160" ry="145" fill="#f7e7d8"/></g>
          <g id="eyes">
            <rect x="435" y="525" width="32" height="54" rx="16" fill="#d89c2b"/>
            <rect x="557" y="525" width="32" height="54" rx="16" fill="#d89c2b"/>
          </g>
          <g id="front-hair"><path d="M360,490 Q512,370 664,490 L640,518 L512,492 L384,518 Z" fill="#23252e"/></g>
        </svg>\`;
        const parsed = await AvatarMaker.parseSvgLayers(svg);
        const pack = await AvatarMaker.buildFromSvgLayers(parsed.layers, { preset: 'short-no-locks' });

        // Also check other presets on cloned rigs
        const veilRig = AvatarMaker.applyWuwaPreset(structuredClone(pack.rig), 'veil-drape', { extraExtent: 0.58 });
        const ponytailRig = AvatarMaker.applyWuwaPreset(structuredClone(pack.rig), 'tall-ponytail');
        const bunRig = AvatarMaker.applyWuwaPreset(structuredClone(pack.rig), 'tall-bun');
        const spiralRig = AvatarMaker.applyWuwaPreset(structuredClone(pack.rig), 'spiral-locks');

        return {
          onLib: typeof AvatarMaker._lib.applyWuwaPreset === 'function',
          version: pack.version,
          rig: pack.rig,
          veilRig,
          ponytailRig,
          bunRig,
          spiralRig,
        };
      })()`);

      assert.equal(res.onLib, true);
      assert.equal(res.version, 2);
      assert.equal(res.rig.locks.swing, 0);
      assert.equal(res.rig.locks.maxSwing, 0);
      assert.equal(res.rig.locks.width[0], 1);
      assert.deepEqual(res.rig.hairSide, [0.26, 0.38]);
      assert.equal(res.rig.eyes.style, 'wuwa');
      // Large hair (r=360) with compact face (rx=160) should unlock zoom above legacy 1/0.84 = 1.1905 up toward 1.35
      assert.ok(res.rig.zoom > 1.2 && res.rig.zoom <= 1.35, `expected unlocked zoom in (1.2, 1.35], got ${res.rig.zoom}`);

      assert.equal(res.veilRig.frontExtra.mode, 'veil');
      assert.equal(res.veilRig.frontExtra.opacity, 0.86);
      assert.equal(res.veilRig.extraExtent, 0.58);
      assert.equal(res.ponytailRig.backExtra.lag, 0.14);
      assert.equal(res.ponytailRig.backExtra.unlit, true);
      assert.equal(res.bunRig.backExtra.lag, 0.08);
      assert.equal(res.bunRig.locks.swing, 0.25);
      assert.equal(res.spiralRig.locks.swing, 0.38);
      assert.equal(res.spiralRig.locks.maxSwing, 0.15);
      assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_edtBleed_cleans_outer_fringe_while_preserving_veil_interior', async () => {
      const logStart = ctx.logs.length;
      const res = await ctx.evaluate(`(async () => {
        const w = 128, h = 128, n = w * h;
        const img = {
          w, h,
          r: new Float32Array(n),
          g: new Float32Array(n),
          b: new Float32Array(n),
          a: new Float32Array(n),
        };
        // Translucent pure blue veil [40, 120, 250] at alpha = 0.6 inside [20..108, 20..108],
        // with outer 2px rim contaminated by #888888 neutral gray ([136, 136, 136])
        for (let y = 20; y <= 108; y++) {
          for (let x = 20; x <= 108; x++) {
            const i = y * w + x;
            const onRim = x < 22 || x > 106 || y < 22 || y > 106;
            if (onRim) {
              img.r[i] = 136;
              img.g[i] = 136;
              img.b[i] = 136;
              img.a[i] = 0.45;
            } else {
              img.r[i] = 40;
              img.g[i] = 120;
              img.b[i] = 250;
              img.a[i] = 0.6;
            }
          }
        }

        const out = AvatarMaker.edtBleed(img, { preserveTranslucentInterior: true });
        const rimIdx = 20 * w + 64;
        const rimIdx2 = 21 * w + 64;
        const innerIdx = 64 * w + 64;
        const outsideIdx = 10 * w + 10;

        // Also verify buildLayers preserves sheer alpha=0.6 frontExtra PNG via loadExtraLayer (not decontaminate)
        const mkPng = (fn) => {
          const cv = document.createElement('canvas');
          cv.width = cv.height = 1024;
          fn(cv.getContext('2d'));
          return cv.toDataURL('image/png');
        };
        const faceUrl = mkPng((cx) => {
          cx.fillStyle = 'rgb(250, 236, 224)';
          cx.beginPath();
          cx.arc(512, 540, 200, 0, Math.PI * 2);
          cx.fill();
        });
        const backUrl = mkPng((cx) => {
          cx.fillStyle = 'rgb(160, 205, 245)';
          cx.beginPath();
          cx.arc(512, 512, 260, 0, Math.PI * 2);
          cx.fill();
        });
        const flatUrl = mkPng((cx) => {
          cx.fillStyle = 'rgb(160, 205, 245)';
          cx.beginPath();
          cx.arc(512, 512, 260, 0, Math.PI * 2);
          cx.fill();
          cx.fillStyle = 'rgb(250, 236, 224)';
          cx.beginPath();
          cx.arc(512, 540, 200, 0, Math.PI * 2);
          cx.fill();
          cx.fillStyle = 'rgb(215, 165, 65)';
          cx.fillRect(425, 520, 36, 58);
          cx.fillRect(563, 520, 36, 58);
        });
        const veilUrl = mkPng((cx) => {
          // Include a small opaque ornament + sheer alpha=0.6 veil (decontaminate would have corrupted veil RGB near ornament!)
          cx.fillStyle = 'rgba(40, 120, 250, 0.6)';
          cx.fillRect(320, 280, 384, 150);
          cx.fillStyle = 'rgb(255, 255, 255)';
          cx.fillRect(500, 320, 24, 24);
        });
        const layerPack = await AvatarMaker.buildLayers(
          { flat: flatUrl, back: backUrl, face: faceUrl, frontExtra: veilUrl },
          { preset: 'veil-drape' },
        );
        const feIm = new Image();
        feIm.src = layerPack.layers.frontExtra;
        await feIm.decode();
        const feCv = document.createElement('canvas');
        feCv.width = feCv.height = 1024;
        const feCx = feCv.getContext('2d', { willReadFrequently: true });
        feCx.drawImage(feIm, 0, 0);
        // Sample 10px away from the white ornament inside the blue veil: must remain blue & alpha ~0.6 (not bled white!)
        const side = 520 / 0.84;
        const x0 = 512 - side / 2;
        const y0 = 512 - side / 2;
        const sx = Math.round(((488 - x0) / side) * 1024);
        const sy = Math.round(((332 - y0) / side) * 1024);
        const veilSample = [...feCx.getImageData(sx, sy, 1, 1).data];

        return {
          onLib: typeof AvatarMaker._lib.edtBleed === 'function',
          sameRef: out === img,
          rimRgb: [img.r[rimIdx], img.g[rimIdx], img.b[rimIdx]],
          rim2Rgb: [img.r[rimIdx2], img.g[rimIdx2], img.b[rimIdx2]],
          rimAlpha: img.a[rimIdx],
          innerRgb: [img.r[innerIdx], img.g[innerIdx], img.b[innerIdx]],
          innerAlpha: img.a[innerIdx],
          outsideAlpha: img.a[outsideIdx],
          veilSample,
          hasWuwaPrompts: Boolean(AvatarMaker.prompts?.wuwa?.front && AvatarMaker.prompts?.wuwa?.split),
        };
      })()`);

      assert.equal(res.onLib, true);
      assert.equal(res.sameRef, true);
      assert.deepEqual(res.rimRgb, [40, 120, 250], 'outermost 1px gray-contaminated fringe must bleed to pure blue');
      assert.deepEqual(res.rim2Rgb, [40, 120, 250], 'outer 2px gray-contaminated fringe must bleed to pure blue');
      assert.ok(Math.abs(res.rimAlpha - 0.45) < 1e-5, `rim alpha must remain unchanged, got ${res.rimAlpha}`);
      assert.deepEqual(res.innerRgb, [40, 120, 250]);
      assert.ok(Math.abs(res.innerAlpha - 0.6) < 1e-5, `veil interior alpha must stay 0.6, got ${res.innerAlpha}`);
      assert.equal(res.outsideAlpha, 0);
      assert.ok(
        res.veilSample[0] < 70 && res.veilSample[2] > 220 && res.veilSample[3] > 135 && res.veilSample[3] < 175,
        `expected buildLayers frontExtra veil near opaque ornament to stay translucent blue (~153 alpha), got [${res.veilSample.join(', ')}]`,
      );
      assert.equal(res.hasWuwaPrompts, true);
      assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_svg_builder_empty_back_and_multi_extra_buckets', async () => {
      const logStart = ctx.logs.length;
      const res = await ctx.evaluate(`(async () => {
        const makeLayerPng = (innerXml) => {
          const xml = \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">\${innerXml}</svg>\`;
          return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
        };

        // 0 back layers, 1 face, 1 eyes, 2 frontExtra layers (dark translucent veil below + white lily on top)
        const veilItem = {
          id: 'black-veil',
          name: 'Black Veil',
          role: 'frontExtra',
          src: makeLayerPng('<rect x="320" y="340" width="384" height="110" rx="30" fill="#14141e" fill-opacity="0.65"/>'),
        };
        const lilyItem = {
          id: 'white-lily',
          name: 'White Lily',
          role: 'frontExtra',
          src: makeLayerPng('<circle cx="600" cy="395" r="42" fill="#fcfdff"/>'),
        };
        const baseItems = [
          {
            id: 'face',
            name: 'Face',
            role: 'face',
            src: makeLayerPng('<ellipse cx="512" cy="540" rx="200" ry="180" fill="#faeee2"/>'),
          },
          {
            id: 'eyes',
            name: 'Eyes',
            role: 'eyes',
            src: makeLayerPng('<rect x="415" y="518" width="38" height="64" rx="19" fill="#7c4dff"/><rect x="571" y="518" width="38" height="64" rx="19" fill="#7c4dff"/>'),
          },
        ];

        const pack = await AvatarMaker.buildFromSvgLayers([...baseItems, veilItem, lilyItem], { preset: 'veil-drape' });
        const reversedPack = await AvatarMaker.buildFromSvgLayers([...baseItems, lilyItem, veilItem], { preset: 'veil-drape' });
        const rigJson = JSON.stringify(pack.rig);
        const metaJson = JSON.stringify(pack.meta);

        const sampleFrontExtra = async (url, x, y) => {
          const im = new Image();
          im.src = url;
          await im.decode();
          const cv = document.createElement('canvas');
          cv.width = cv.height = 1024;
          const cx = cv.getContext('2d', { willReadFrequently: true });
          cx.drawImage(im, 0, 0);
          const side = 400 / 0.84;
          const x0 = 512 - side / 2;
          const y0 = 540 - side / 2;
          const tx = Math.round(((x - x0) / side) * 1024);
          const ty = Math.round(((y - y0) / side) * 1024);
          return [...cx.getImageData(tx, ty, 1, 1).data];
        };

        const lilyPx = await sampleFrontExtra(pack.layers.frontExtra, 600, 395);
        const veilPx = await sampleFrontExtra(pack.layers.frontExtra, 424, 395);
        const reversedLilyPx = await sampleFrontExtra(reversedPack.layers.frontExtra, 600, 395);

        // Also test auto eye-extraction when no explicit 'eyes' layer exists and a frontExtra veil covers the face
        const faceWithDrawnEyes = {
          id: 'face-with-eyes',
          name: 'Face',
          role: 'face',
          src: makeLayerPng('<ellipse cx="512" cy="540" rx="200" ry="180" fill="#faeee2"/><rect x="415" y="518" width="38" height="64" rx="19" fill="#7c4dff"/><rect x="571" y="518" width="38" height="64" rx="19" fill="#7c4dff"/>'),
        };
        const fullFaceVeil = {
          id: 'full-veil',
          name: 'Full Veil',
          role: 'frontExtra',
          src: makeLayerPng('<rect x="300" y="340" width="424" height="320" fill="#14141e" fill-opacity="0.7"/>'),
        };
        const unveiledEyePack = await AvatarMaker.buildFromSvgLayers([faceWithDrawnEyes, fullFaceVeil]);

        const allFinite = (obj) => {
          if (typeof obj === 'number') return Number.isFinite(obj);
          if (Array.isArray(obj)) return obj.every(allFinite);
          if (obj && typeof obj === 'object') return Object.values(obj).every(allFinite);
          return true;
        };

        return {
          version: pack.version,
          rigJson,
          metaJson,
          rigAllFinite: allFinite(pack.rig),
          headRx: pack.rig.head.rx,
          hasFrontExtra: Boolean(pack.layers.frontExtra),
          hasBack: Boolean(pack.layers.back),
          lilyPx,
          veilPx,
          reversedLilyPx,
          autoExtractedEyesUnderVeil: Boolean(unveiledEyePack.rig.eyes && unveiledEyePack.layers.eyes),
        };
      })()`);

      assert.equal(res.version, 2);
      assert.equal(res.rigJson.includes('NaN'), false, `rig JSON contained NaN: ${res.rigJson}`);
      assert.equal(res.rigJson.includes('null'), false, `rig JSON contained null (NaN/Infinity serializes to null in JSON!): ${res.rigJson}`);
      assert.equal(res.metaJson.includes('NaN'), false, `meta JSON contained NaN: ${res.metaJson}`);
      assert.equal(res.rigAllFinite, true, `expected all numeric rig fields to be finite: ${res.rigJson}`);
      assert.ok(res.headRx > 0.1, `expected valid head.rx > 0.1 with empty back bucket, got ${res.headRx}`);
      assert.equal(res.hasFrontExtra, true);
      assert.equal(res.hasBack, true);

      // White lily (top frontExtra) must composite OPAQUELY in pure white over the dark veil (bottom frontExtra)
      assert.ok(
        res.lilyPx[0] > 245 && res.lilyPx[1] > 245 && res.lilyPx[2] > 245 && res.lilyPx[3] >= 250,
        `expected white lily pixel over veil to be bright white opaque, got [${res.lilyPx.join(', ')}]`,
      );
      // When Z-order is reversed ([lily, veil]), dark veil composites over white lily
      assert.ok(
        res.reversedLilyPx[0] < 120,
        `expected reversed frontExtra Z-order to darken lily under veil, got [${res.reversedLilyPx.join(', ')}]`,
      );
      // Veil-only pixel must stay dark and semi-transparent (~0.65 * 255 = 166)
      assert.ok(
        res.veilPx[0] < 35 && res.veilPx[1] < 35 && res.veilPx[2] < 45 && res.veilPx[3] > 140 && res.veilPx[3] < 190,
        `expected veil-only pixel to stay dark translucent, got [${res.veilPx.join(', ')}]`,
      );
      assert.equal(res.autoExtractedEyesUnderVeil, true, 'eye extraction must ignore frontExtra veil covering face');
      assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });
  });
});
