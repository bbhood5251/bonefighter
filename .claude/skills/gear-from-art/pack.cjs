#!/usr/bin/env node
// 把一份「装备包定义」（.cjs）打成游戏能直接导入的 JSON：图片内嵌成 data URL，不依赖游戏代码。
//
//   node .claude/skills/gear-from-art/pack.cjs gear-packs/<名字>.cjs
//     → 写出 gear-packs/<名字>.json（装备编辑器「导入 JSON」一次导入整套）
//
// 定义文件 require 这个文件拿到画 SVG 的小工具和 part()，导出 { id, name, items }，写法见 SKILL.md。
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------- 画 SVG 的小工具（和 scripts/gen-gear.cjs 同一套写法）
const O = '#0b0a10';
const svg = (w, h, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>`;
/** 线性渐变：stops = [[offset, color], ...]，dir: 'v' 竖直 / 'h' 水平 / 'd' 斜 */
const lg = (id, stops, dir = 'v') => {
  const xy = dir === 'v' ? 'x1="0" y1="0" x2="0" y2="1"' : dir === 'h' ? 'x1="0" y1="0" x2="1" y2="0"' : 'x1="0" y1="0" x2="1" y2="1"';
  return `<linearGradient id="${id}" ${xy}>${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
};
const rg = (id, stops) =>
  `<radialGradient id="${id}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
/** 带描边的实心形状 */
const P = (d, fill, sw = 1.6, extra = '') => `<path d="${d}" fill="${fill}" stroke="${O}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
const line = (d, color, w = 1, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
/** 发光线：宽的半透明光晕 + 细的亮芯 */
const neon = (d, color, core = '#ffffff', w = 1.3) =>
  line(d, color, w * 3.2, 'opacity="0.3"') + line(d, color, w * 1.6) + line(d, core, w * 0.6, 'opacity="0.85"');
/** 发光的小圆点（宝石、指示灯） */
const dot = (x, y, r, color) =>
  `<circle cx="${x}" cy="${y}" r="${r * 2.2}" fill="${color}" opacity="0.3"/><circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/><circle cx="${x}" cy="${y}" r="${r * 0.45}" fill="#fff"/>`;
/** 压暗一块（45 度图里转过去的那一侧） */
const shade = (d, o = 0.25) => `<path d="${d}" fill="#000" opacity="${o}"/>`;

// ---------------------------------------------------------------- 各骨骼插槽的模板：画布大小、挂点、旋转、图层
// 画布和挂点沿用内置装备里已经对好位置的那几件，照着画就不用再调。
const TEMPLATES = {
  // 头：竖着画，脸朝右。头骨圆心在 (25, 26)、半径约 15；挂点是后脑勺下面的颈关节
  head: { canvas: [50, 50], pivot: [25, 38], rotation: 90, layer: 'over' },
  // 躯干：竖着画，胸口朝右。肩线在 y≈10，腰（骨盆）在 y=56，再往下是下摆
  torso: { canvas: [52, 68], pivot: [26, 56], rotation: 90, layer: 'over' },
  // 胯：横着画，前面朝右。身体的胯是一块 34×18 的裤腰（画在躯干上面），想换掉裤子的颜色或者加裙摆就盖这一块
  pelvis: { canvas: [40, 26], pivot: [20, 13], rotation: 0, layer: 'over' },
  // 后背：披风 / 背包。挂点在右上（贴着后颈），东西往左下垂。画在整个角色后面
  back: { canvas: [54, 84], pivot: [40, 22], rotation: -90, layer: 'behind' },
  // 四肢：横着画，左端是靠近身体的关节，右端是远端。自动贴到左右两侧
  upper_arm_R: { canvas: [38, 32], pivot: [9, 16], rotation: 0, layer: 'over', symmetric: true },
  forearm_R: { canvas: [28, 18], pivot: [1, 9], rotation: 0, layer: 'over', symmetric: true },
  hand_R: { canvas: [24, 20], pivot: [4, 10], rotation: 0, layer: 'over', symmetric: true },
  thigh_R: { canvas: [40, 22], pivot: [3, 11], rotation: 0, layer: 'over', symmetric: true },
  shin_R: { canvas: [44, 20], pivot: [4, 10], rotation: 0, layer: 'over', symmetric: true },
  // 脚：横着画，脚踝在左上，鞋头朝右，鞋底在 y≈17~21
  foot_R: { canvas: [30, 22], pivot: [8, 15], rotation: 0, layer: 'over', symmetric: true },
};

/** 每个装备部位可以用哪些骨骼插槽 */
const SLOT_BONES = {
  head: ['head'],
  torso: ['torso', 'pelvis'],
  back: ['back'],
  arms: ['upper_arm_R', 'forearm_R'],
  hands: ['hand_R'],
  legs: ['thigh_R', 'shin_R'],
  feet: ['foot_R'],
};

/** 游戏里已有的标签（别的标签不参与任何技能解锁，只是个名字） */
const KNOWN_TAGS = ['metal', 'heavy', 'wind', 'cloth', 'fire', 'leather', 'wings', 'blade', 'fist', 'claw', 'kick', 'blood', 'shield', 'tech', 'jet', 'cyborg', 'wheel', 'palm'];

/**
 * 一个部件：bone 是骨骼插槽，side 是侧面图，quarter 是 45 度图（可以不给），extra 覆盖模板里的字段
 * （例如 { hidesHair: true }、{ layer: 'front' }、{ offset: [0, 2] }）。
 */
function part(bone, side, quarter, extra = {}) {
  const t = TEMPLATES[bone];
  if (!t) throw new Error(`没有这个骨骼插槽的模板：${bone}（可用：${Object.keys(TEMPLATES).join(', ')}）`);
  return { bone, side, quarter, extra };
}

const dataUrl = (text) => `data:image/svg+xml;base64,${Buffer.from(text, 'utf8').toString('base64')}`;
const sizeOf = (text) => {
  const m = /<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/.exec(text);
  return m ? [Number(m[1]), Number(m[2])] : null;
};

function build(def, file) {
  const problems = [];
  const warn = [];
  if (!/^[a-z][a-z0-9_]{1,23}$/.test(def.id || '')) problems.push('id 要是小写字母开头、只含小写字母数字下划线、不超过 24 个字符');
  const seen = new Set();
  const items = (def.items || []).map((it) => {
    const where = `${it.slot}「${it.name}」`;
    if (!SLOT_BONES[it.slot]) problems.push(`${where}：部位不对，只能是 ${Object.keys(SLOT_BONES).join(' / ')}`);
    if (seen.has(it.slot)) problems.push(`${where}：一个部位只能有一件`);
    seen.add(it.slot);
    const stats = {};
    for (const k of ['str', 'agi', 'end', 'wgt', 'mag']) {
      const v = it.stats?.[k] ?? 0;
      if (!Number.isInteger(v) || v < -5 || v > 14) problems.push(`${where}：属性 ${k}=${v} 要是 -5~14 的整数`);
      stats[k] = v;
    }
    if (!stats.mag) delete stats.mag;
    const plus = ['str', 'agi', 'end', 'mag'].reduce((t, k) => t + Math.max(0, stats[k]), 0);
    if (plus > 11) warn.push(`${where}：力敏耐的正值加起来是 ${plus}，内置装备一般在 6~10`);
    if (stats.wgt < 1) warn.push(`${where}：重量至少给 1`);
    for (const t of it.tags || []) if (!KNOWN_TAGS.includes(t)) warn.push(`${where}：标签 ${t} 游戏里没有对应的技能规则`);
    const parts = (it.parts || []).map((p) => {
      const t = TEMPLATES[p.bone];
      if (SLOT_BONES[it.slot] && !SLOT_BONES[it.slot].includes(p.bone)) problems.push(`${where}：${p.bone} 不属于这个部位（可用：${SLOT_BONES[it.slot].join(', ')}）`);
      const a = sizeOf(p.side);
      const custom = p.extra.pivot;
      if (!a) problems.push(`${where}：${p.bone} 的侧面图不是合法的 SVG（要有 width / height）`);
      else if (!custom && (a[0] !== t.canvas[0] || a[1] !== t.canvas[1])) {
        problems.push(`${where}：${p.bone} 的画布是 ${a.join('×')}，模板是 ${t.canvas.join('×')}。照模板的大小画，或者在 extra 里自己给 pivot`);
      }
      if (p.quarter) {
        const b = sizeOf(p.quarter);
        if (!b || !a || b[0] !== a[0] || b[1] !== a[1]) problems.push(`${where}：${p.bone} 的 45 度图要和侧面图一样大`);
      } else warn.push(`${where}：${p.bone} 没有 45 度图，转身时会一直用侧面图`);
      const { canvas: _c, ...layout } = t;
      return {
        slot: p.bone,
        image: dataUrl(p.side),
        ...(p.quarter ? { image45: dataUrl(p.quarter) } : {}),
        offset: [0, 0],
        scale: 1,
        ...layout,
        ...p.extra,
      };
    });
    if (!parts.length) problems.push(`${where}：至少要有一个部件`);
    return {
      // custom_ 开头的 id 导入时会原样保留，所以重新导入同一个包是覆盖而不是多出一份
      id: `custom_${def.id}_${it.slot}`,
      name: String(it.name).slice(0, 32),
      slot: it.slot,
      stats,
      tags: [...(it.tags || [])],
      parts,
      ...(it.sounds ? { sounds: it.sounds } : {}),
    };
  });
  if (!items.length) problems.push('items 是空的');
  for (const w of warn) console.warn(`! ${w}`);
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  const out = file.replace(/\.cjs$/, '.json');
  fs.writeFileSync(out, JSON.stringify(items));
  const total = items.reduce((t, it) => ({ str: t.str + it.stats.str, agi: t.agi + it.stats.agi, end: t.end + it.stats.end, wgt: t.wgt + it.stats.wgt, mag: t.mag + (it.stats.mag || 0) }), { str: 10, agi: 10, end: 10, wgt: 10, mag: 10 });
  const missing = Object.keys(SLOT_BONES).filter((s) => !seen.has(s));
  console.log(`✓ ${def.name}：${items.length} 件 → ${out}（${(fs.statSync(out).size / 1024).toFixed(1)} KB）`);
  console.log(`  全套属性（含角色本身的 10）：力 ${total.str} / 敏 ${total.agi} / 耐 ${total.end} / 魔 ${total.mag} / 重量 ${total.wgt}${total.wgt > 50 ? '（超重！超过 50 会大幅减速）' : ''}`);
  if (missing.length) console.log(`  没做的部位：${missing.join(', ')}`);
}

module.exports = { O, svg, lg, rg, P, line, neon, dot, shade, part, TEMPLATES, SLOT_BONES, KNOWN_TAGS };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node .claude/skills/gear-from-art/pack.cjs gear-packs/<名字>.cjs');
    process.exit(1);
  }
  build(require(path.resolve(file)), file);
}
