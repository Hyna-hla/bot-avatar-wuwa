// The maker (packages/maker) reports its progress, notes and errors in Chinese. On the
// English site they're translated here; anything not listed is shown as it is.
import { lang } from './index';

const EXACT: Record<string, string> = {
  读取图片: 'Reading the pictures',
  '解析 SVG 图层': 'Parsing SVG layers',
  合成透明图层: 'Compositing transparent layers',
  对齐两张图: 'Aligning the two pictures',
  对齐各层: 'Aligning the layers',
  提取并绘制眼睛: 'Extracting and drawing crisp eyes',
  提取前发层: 'Extracting the front hair',
  量脸和眼睛: 'Measuring the face and eyes',
  后发层: 'Finishing the back hair layer',
  找肤色: 'Finding the skin color',
  '找脸、耳朵和眼睛': 'Finding the face, ears and eyes',
  拆出前发: 'Splitting off the bangs',
  '拆出后发、脸和眼睛': 'Splitting the back hair, face and eyes',
  生成贴图: 'Making the textures',
  计算头型参数: 'Fitting the head shape',
  没有脸那一层: 'Missing the face layer',
  '这不是有效的 SVG 文件': 'Not a valid SVG file',
  '这个 SVG 里没有找到可用图层': 'No usable layers found in this SVG',
  '请至少指定一个图层作为「脸」': 'Please assign at least one layer as Face',
  脸层里没有不透明的肤色像素: 'No opaque skin pixels found in the Face layer',
  图层图片解码失败: 'Failed to decode layer image',
  '眼睛图层里没找到左右一对眼睛，头像只会转头、眼睛不会单独动。':
    "No pair of eyes was found in the Eyes layer: the head will turn, but the eyes won't move on their own",
  '眼睛那一层里没找到左右一对眼睛，头像只会转头、眼睛不会单独动。':
    "No pair of eyes was found in the eye layer: the head will turn, but the eyes won't move on their own",
  '没找到被刘海挡住的额头，肤色是从脸中间估的；不对的话可以手动选肤色。':
    "Couldn't find the forehead under the bangs, so the skin color was taken from the middle of the face. If it looks wrong, pick it by hand",
  '脸的面积很小，识别可能不准；试试调整肤色。': 'The face is very small, so detection may be off. Try picking the skin color',
  '没认出眼睛，头像只会转头、眼睛不会单独动。': "No eyes were found: the head will turn, but the eyes won't move on their own",
  '几乎没找到前发（刘海）：第二张图可能没把刘海去掉，转头时就没有刘海的层次感。':
    "Hardly any bangs were found. The second picture may still have them, so turning won't show the bangs' depth",
  '第二张图的额头上还留着半透明的刘海痕迹，已经抹成肤色；效果不好的话让 AI 重画第二张。':
    'The second picture still had faint traces of bangs on the forehead; they were painted over with skin. If it looks off, ask the AI to redraw the second picture',
  '图里没有找到角色（整张都是背景？）': 'No character found in the picture (is it all background?)',
  '找不到脸（肤色）': "Couldn't find the face (skin color)",
  图里没有肤色区域: 'No skin-colored area in the picture',
  '第三张图里的前发没有改色，没有用它（提示词 ③ 要在第一张图上把前发改成品红）。':
    "Picture ③ doesn't have the front hair recolored, so it wasn't used (prompt ③ asks for the front hair of the first picture in magenta)",
};

const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [
    /^两张图的轮廓差别很大（重合度 (\d+)%），第二张可能不是在第一张上编辑出来的。$/,
    (p) => `The two outlines differ a lot (${p}% overlap). The second picture may not be an edit of the first`,
  ],
  [
    /^第二张图有偏移，已自动对齐（平移 (-?[\d.]+), (-?[\d.]+) px，缩放 ([\d.]+)）。$/,
    (x, y, s) => `The second picture was offset and has been aligned automatically (moved ${x}, ${y} px, scaled ${s})`,
  ],
  [
    /^第三张图（改色）和第一张的轮廓差别很大（重合度 (\d+)%），可能不是在第一张上改的颜色，没有用它。$/,
    (p) => `Picture ③ (recolored) has a very different outline from the first one (${p}% overlap). It may not be a recolor of it, so it wasn't used`,
  ],
  [
    /^第三张图有偏移，已自动对齐（平移 (-?[\d.]+), (-?[\d.]+) px，缩放 ([\d.]+)）。$/,
    (x, y, s) => `Picture ③ was offset and has been aligned automatically (moved ${x}, ${y} px, scaled ${s})`,
  ],
  [
    /^(\w+) 层是空的（(.+)），没有用它。$/,
    (k, msg) => `The ${k} layer was empty (${msg}), so it wasn't used`,
  ],
  [
    /^有一块 ① 里的东西哪一层都没画（(\d+) 像素），已经从 ① 补进前发层。$/,
    (px) => `A piece from picture ① was missing from all layers (${px} px) and was patched into the bangs layer from ①`,
  ],
  [
    /^脸层露出了 ① 里不是脸的地方（(\d+) 像素，比如画成了光头），已经挖掉。$/,
    (px) => `The face layer exposed non-face areas from ① (${px} px, e.g. a bald scalp) and was trimmed away`,
  ],
  [
    /^前发层有头发画到了脸上（(\d+) 像素），已经挖掉。$/,
    (px) => `The bangs layer drew hair over the face (${px} px) and was trimmed away`,
  ],
  [
    /^前发层把 ① 里头发上的东西画成了头发（(\d+) 像素，比如发饰），已经用 ① 的像素补回前发层。$/,
    (px) => `The bangs layer painted over hair accessories from ① (${px} px) and was restored from ①`,
  ],
  [
    /^(\w+) 层和第一张对不上（只有 (\d+)% 的像素颜色一致），可能被重画了。$/,
    (k, p) => `The ${k} layer doesn't match picture ① well (only ${p}% pixel agreement); it may have been redrawn`,
  ],
];

function stripTrailingPeriod(s: string): string {
  return s.endsWith('。') || (s.endsWith('.') && !s.endsWith('..')) ? s.slice(0, -1) : s;
}

export function makerText(msg: string): string {
  if (lang.value === 'zh') return stripTrailingPeriod(msg);
  const trail = msg.endsWith('…') ? '…' : '';
  const core = trail ? msg.slice(0, -1) : msg;
  if (EXACT[core]) return stripTrailingPeriod(EXACT[core]) + trail;
  for (const [re, f] of PATTERNS) {
    const m = core.match(re);
    if (m) return stripTrailingPeriod(f(...m.slice(1))) + trail;
  }
  return stripTrailingPeriod(msg);
}
