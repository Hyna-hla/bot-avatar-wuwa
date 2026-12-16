import { mkdirSync, writeFileSync } from 'node:fs';
import { withHeadlessPage } from '../../../tools/lib/chrome-cdp.mjs';

const characters = {
  denia: '达妮娅', qingxiao: '清宵', 'rover-female': '女漂泊者', aemeath: '爱弥斯',
  shorekeeper: '守岸人', lily: '莉莉', 'rover-male': '男漂泊者',
};
const poses = {
  左上: [-32, -22], 抬头: [0, -28], 右上: [32, -22],
  左侧: [-40, 0], 正面: [0, 0], 右侧: [40, 0],
  左下: [-32, 22], 低头: [0, 28], 右下: [32, 22],
};
const out = new URL('../release/portrait-qa/', import.meta.url);
mkdirSync(out, { recursive: true });

// Runs in Chrome. Both rows use the same core and gaze inputs.
async function render({ columns, rows, size, cell, characters, poses }) {
  const ids = new Set(rows.flatMap(row => row.items.map(item => item.id)));
  for (const id of ids) {
    for (const original of new Set(rows.map(row => !!row.original))) {
      const base = original ? '/avatars/wuwa/' : '/apps/desktop-pet/vendor/avatars/';
      const pack = await fetch(base + id + '.json').then(r => r.json());
      if (!original && !pack.rig.portrait) throw Error('Unstyled pack: ' + id);
      BotAvatar.define((original ? 'old-' : 'new-') + id, pack);
    }
  }
  document.body.replaceChildren();
  document.body.style.cssText = 'padding:0;width:100vw;display:grid;background:#222936;' +
    'font:15px "Microsoft YaHei UI",sans-serif;grid-template-columns:100px repeat(' + columns.length + ',1fr)';
  function tile(label, height, bg) {
    const div = document.createElement('div');
    div.textContent = label;
    div.style.cssText = 'display:grid;place-items:center;height:' + height + 'px;background:' + bg;
    document.body.append(div);
    return div;
  }
  for (const title of ['', ...columns]) tile(title, 46, '#191f2a');
  const loaded = [];
  for (const [index, row] of rows.entries()) {
    const bg = index % 2 ? '#303949' : '#2a3241';
    tile(row.label, cell, bg);
    for (const { id, pose, action } of row.items) {
      const a = document.createElement('bot-avatar');
      a.style.width = size + 'px';
      a.pose = poses[pose];
      a.rig = (row.original ? 'old-' : 'new-') + id;
      a.blink = 'off';
      loaded.push(new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Load timeout: ' + id)), 15000);
        a.addEventListener('load', () => {
          clearTimeout(timer);
          resolve({ a, action });
        }, { once: true });
      }));
      tile('', cell, bg).append(a);
    }
  }
  const pets = await Promise.all(loaded);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const { a, action } of pets) {
    if (action) a._seek(...action);
    const { width, height } = a.canvas;
    const data = a.canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let visible = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 128) visible++;
    if (!visible) throw Error('Empty render: ' + characters[a.rig.slice(4)]);
  }
}

await withHeadlessPage(async ({ navigate, evaluate, screenshot, setViewport }) => {
  async function sheet(name, columns, rows, size) {
    const cell = Math.round(size * 1.25);
    await setViewport(100 + columns.length * cell, 46 + rows.length * cell, 1);
    await navigate('/tools/wuwa-pipeline/qa-stage.html');
    const spec = { columns, rows, size, cell, characters, poses };
    await evaluate('(' + render.toString() + ')(' + JSON.stringify(spec) + ')');
    writeFileSync(new URL(name + '.png', out), await screenshot());
  }
  const items = ['左下', '右下', '左下', '右上'].map((pose, i) => ({ id: Object.keys(characters)[i], pose }));
  await sheet('comparison', items.map(({ id, pose }) => characters[id] + ' · ' + pose), [
    { label: '调整前', original: true, items }, { label: '调整后', items },
  ], 176);
  const rows = makeItems => Object.entries(characters).map(([id, label]) => ({ label, items: makeItems(id) }));
  await sheet('angles', Object.keys(poses), rows(id => Object.keys(poses).map(pose => ({ id, pose }))), 130);
  await sheet('expressions', ['睁眼', '眨眼', '俏皮', '开心'], rows(id =>
    [null, ['blink', 0.09], ['wink', 0.3], ['happy', 0.3]].map(action => ({ id, pose: '右下', action }))), 130);
});
console.log('Saved comparison, angles and expressions in release/portrait-qa/');
