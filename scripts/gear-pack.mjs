#!/usr/bin/env node
// 装备方案包：一个文件夹（pack.json + 图片）= 一整套装备的图、属性、标签，外加建议的体型和站姿。
// 玩家在素材工作台（assets.html）「导入方案包」一次导入。格式说明见 .claude/skills/gear-pack/SKILL.md。
//
//   node scripts/gear-pack.mjs check <文件夹>             检查
//   node scripts/gear-pack.mjs bundle <文件夹> [-o 文件]   检查并打成一个文件（图片内嵌），发给玩家导入
//   node scripts/gear-pack.mjs new <文件夹> <id>           新建一个方案包的骨架（pack.json + 各部位模板）
//   node scripts/gear-pack.mjs kit [--check]              更新 public/gear-pack/（给绘图 agent 的资料：说明、模板、示例）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SLOTS, imageSize, templateSvg } from './gear-assets.mjs';
import { COSMETIC_BONES, PACK_FORMAT, PACK_ID, SLOT_BONES, SLOT_NAMES, checkPack, normRef, packImageRefs } from './gear-pack-spec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KIT_DIR = path.join(ROOT, 'public', 'gear-pack');
/** 内置招式表（从游戏数据导出，tests/moveRef.test.mjs 保证没过期）：方案包里的招式照着其中一个改 */
export const MOVE_REF = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'move-ref.json'), 'utf8'));
export const SKILL_FILE = path.join(ROOT, '.claude', 'skills', 'gear-pack', 'SKILL.md');
const MIME = { png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml' };
/** 方案包里用得到的骨骼（武器不在方案包里） */
const BONES = Object.values(SLOT_BONES).flat();

const extOf = (name) => path.extname(name).slice(1).toLowerCase();

/** data URL → { ext, buf }；不是图片返回 null */
function decodeDataUrl(url) {
  const m = /^data:image\/(png|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  return m ? { ext: m[1] === 'svg+xml' ? 'svg' : m[1], buf: Buffer.from(m[2], 'base64') } : null;
}

function info(buf, ext) {
  const d = MIME[ext] ? imageSize(buf, ext) : null;
  return d && d.w > 0 && d.h > 0 ? { w: d.w, h: d.h, alpha: d.alpha, vector: ext === 'svg' } : null;
}

/**
 * 读一个方案包文件夹并检查。返回 { raw, files, problems, warnings, pack }；
 * files：文件名 → Buffer（只有 pack.json 里引用到、并且读得到的图）
 */
export function readPack(dir) {
  const file = path.join(dir, 'pack.json');
  if (!fs.existsSync(file)) return { raw: null, files: new Map(), problems: [`${file} 不存在`], warnings: [], pack: null };
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { raw: null, files: new Map(), problems: [`pack.json 不是合法的 JSON：${e.message}`], warnings: [], pack: null };
  }
  const files = new Map();
  const sizeOf = (ref) => {
    if (ref.startsWith('data:')) {
      const d = decodeDataUrl(ref);
      return d ? info(d.buf, d.ext) : null;
    }
    const name = normRef(ref);
    const f = path.resolve(dir, name);
    // 只读包里的文件
    if (path.relative(dir, f).startsWith('..') || !fs.existsSync(f) || !fs.statSync(f).isFile()) return null;
    const buf = fs.readFileSync(f);
    const d = info(buf, extOf(name));
    if (d) files.set(name, buf);
    return d;
  };
  return { raw, files, ...checkPack(raw, SLOTS, sizeOf, MOVE_REF) };
}

/** 打成一个文件：pack.json 的内容 + files（文件名 → data URL） */
export function bundleText(raw, files) {
  const out = {};
  for (const ref of packImageRefs(raw)) {
    if (ref.startsWith('data:')) continue;
    const name = normRef(ref);
    const buf = files.get(name);
    if (buf) out[name] = `data:${MIME[extOf(name)]};base64,${buf.toString('base64')}`;
  }
  return JSON.stringify({ ...raw, files: out });
}

function report(r) {
  for (const w of r.warnings) console.log(`  ! ${w}`);
  for (const p of r.problems) console.log(`  ✗ ${p}`);
  if (!r.pack) return;
  const t = r.pack.total;
  console.log(`  全套属性（含角色本身的 10）：力 ${t.str} / 敏 ${t.agi} / 耐 ${t.end} / 魔 ${t.mag}${t.tech ? ` / 科技 ${t.tech}` : ''} / 重量 ${t.wgt}`);
  if (r.pack.missing.length) console.log(`  没做的部位：${r.pack.missing.map((s) => SLOT_NAMES[s]).join('、')}`);
  for (const m of r.pack.moves ?? []) {
    const how = m.bind.kind === 'motion' ? `${m.bind.input}${m.bind.button}` : m.bind.kind === 'command' ? `${m.bind.dir}${m.bind.button}` : `换掉 ${m.bind.slot}`;
    const need = [`穿 ${m.pieces} 件`, ...Object.entries(m.stats).map(([k, v]) => `${k} ≥ ${v}`)].join('、');
    console.log(`  招式「${m.name}」：${how}，照着 ${m.like}（${MOVE_REF[m.like]?.name ?? '?'}）改，${need}`);
  }
  const look = [r.pack.tagline && `定位「${r.pack.tagline}」`, r.pack.colors && `配色 ${r.pack.colors}`, r.pack.victory && `胜利动作 ${r.pack.victory}`, r.pack.stage && `舞台 ${r.pack.stage}`].filter(Boolean);
  if (look.length) console.log(`  ${look.join('，')}`);
}

function cmdCheck([dir]) {
  if (!dir) throw new Error('用法：node scripts/gear-pack.mjs check <文件夹>');
  const r = readPack(path.resolve(dir));
  report(r);
  if (r.problems.length) {
    console.log(`✗ ${r.problems.length} 个问题要改`);
    process.exit(1);
  }
  console.log(`✓「${r.pack.name}」${r.pack.items.length} 件装备，可以导入`);
}

function cmdBundle(args) {
  const dir = args[0];
  if (!dir) throw new Error('用法：node scripts/gear-pack.mjs bundle <文件夹> [-o 文件]');
  const r = readPack(path.resolve(dir));
  report(r);
  if (r.problems.length) {
    console.log(`✗ ${r.problems.length} 个问题要改，没有打包`);
    process.exit(1);
  }
  const o = args.indexOf('-o');
  const out = path.resolve(o >= 0 && args[o + 1] ? args[o + 1] : `${r.pack.id}.gearpack.json`);
  fs.writeFileSync(out, bundleText(r.raw, r.files));
  console.log(`✓「${r.pack.name}」${r.pack.items.length} 件 → ${out}（${(fs.statSync(out).size / 1024).toFixed(0)} KB）`);
  console.log('  玩家在素材工作台（assets.html）点「导入方案包」选这个文件');
}

/** 新方案包的 pack.json：七个部位都列上，图片文件名按骨骼起 */
export function skeletonPack(id) {
  const file = (bone) => bone.replace(/_R$/, '');
  return {
    format: PACK_FORMAT,
    id,
    name: '这一套的名字',
    author: '',
    style: '',
    note: '一两句话：这是个什么样的角色，怎么打',
    body: 'standard',
    stance: 'karate',
    items: Object.entries(SLOT_BONES).map(([slot, bones]) => ({
      slot,
      name: `${SLOT_NAMES[slot]}部装备的名字`,
      stats: { str: 0, agi: 0, end: 0, wgt: 1, mag: 0 },
      tags: [],
      parts: bones.map((bone) => ({ bone, side: `${file(bone)}.png`, quarter: `${file(bone)}_q.png` })),
    })),
  };
}

function cmdNew([dir, id]) {
  if (!dir || !PACK_ID.test(id ?? '')) throw new Error('用法：node scripts/gear-pack.mjs new <文件夹> <id>；id 要是小写字母开头，只含小写字母、数字、下划线，2~24 个字符');
  const abs = path.resolve(dir);
  if (fs.existsSync(path.join(abs, 'pack.json'))) throw new Error(`已经有 ${path.join(abs, 'pack.json')} 了`);
  fs.mkdirSync(path.join(abs, 'templates'), { recursive: true });
  fs.writeFileSync(path.join(abs, 'pack.json'), JSON.stringify(skeletonPack(id), null, 2) + '\n');
  for (const bone of BONES) fs.writeFileSync(path.join(abs, 'templates', `${bone}.svg`), templateSvg(bone, 8));
  console.log(`✓ 新建了 ${abs}`);
  console.log('  照 templates/ 里的模板画图，按 pack.json 里写的文件名存到这个文件夹；不做的部位 / 部件从 pack.json 里删掉');
  console.log(`  画完检查：node scripts/gear-pack.mjs check ${dir}`);
}

// ---------------------------------------------------------------- 示例方案包（简单的色块，说明格式用，也是测试用的样本）

const O = '#0b0a10';
const MAIN = '#2f6fb5';
const DARK = '#1d4573';
const GOLD = '#ffd166';
const svg = (bone, body) => {
  const [w, h] = SLOTS[bone].canvas;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
};
const shape = (d, fill = MAIN) => `<path d="${d}" fill="${fill}" stroke="${O}" stroke-width="1.6" stroke-linejoin="round"/>`;
const box = (x, y, w, h, r, fill = MAIN) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${O}" stroke-width="1.6"/>`;
const stripe = (d, color = GOLD) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`;
const shadeQ = (d) => `<path d="${d}" fill="#000" opacity="0.25"/>`;

/** 骨骼 → [主体, 侧面图的点缀, 45 度图的点缀] */
const EXAMPLE_ART = {
  head: [shape('M9 27 A16 16 0 0 1 41 27 Z'), shape('M38 23 L48 27 L38 28 Z', DARK), shape('M30 23 L46 26 L46 29 L30 28 Z', DARK) + shadeQ('M9 27 A16 16 0 0 1 16 14 L16 27 Z')],
  torso: [shape('M6 10 L46 10 L42 56 L10 56 Z'), stripe('M44 14 L41 52'), stripe('M36 14 L34 52') + stripe('M41 14 L39 52') + shadeQ('M6 10 L14 10 L16 56 L10 56 Z')],
  pelvis: [box(2, 0.8, 36, 18.4, 5, DARK), box(31, 5, 6, 8, 1.5, GOLD), box(22, 5, 9, 8, 1.5, GOLD) + shadeQ('M2 3 H9 V17 H2 Z')],
  back: [box(20, 20, 20, 30, 5, DARK), stripe('M24 28 H36'), stripe('M24 28 H36') + stripe('M24 34 H36') + shadeQ('M20 24 H25 V46 H20 Z')],
  upper_arm_R: [box(7, 8, 24, 16, 6), stripe('M12 12 H26'), stripe('M12 14 H26') + shadeQ('M9 19 H29 V23 H9 Z')],
  forearm_R: [box(6, 3, 16, 12, 3, DARK), stripe('M9 6.5 H19'), stripe('M9 8 H19') + shadeQ('M7 11.5 H21 V14 H7 Z')],
  hand_R: [box(2, 2, 17, 16, 6), stripe('M15 6 V14'), box(13, 4, 6, 12, 2.5, GOLD) + shadeQ('M3 13 H16 V17 H3 Z')],
  thigh_R: [box(2, 1.5, 36, 19, 7, DARK), stripe('M8 6 H32', MAIN), stripe('M8 8 H32', MAIN) + shadeQ('M4 15 H36 V19 H4 Z')],
  shin_R: [box(6, 2, 34, 16, 6), stripe('M12 6 H34'), stripe('M12 8 H34') + shadeQ('M8 13 H38 V17 H8 Z')],
  foot_R: [shape('M3 8 L14 8 L26 13.5 Q30 17 28 20.5 L3 20.5 Z', DARK), stripe('M5 18 H27'), shape('M19 12 L26 14 Q29 17 27 20 L19 20 Z', MAIN) + stripe('M5 18 H18')],
};

// 示例外观：一个木头人偶。每段身体一张图，头另有四张表情图
const WOOD = '#d9a066';
const WOOD_D = '#a8743f';
const eye = (x, y) => `<circle cx="${x}" cy="${y}" r="2" fill="${O}"/>`;
const mouth = (d) => `<path d="${d}" fill="none" stroke="${O}" stroke-width="1.5" stroke-linecap="round"/>`;
const HEAD_BASE = box(20, 32, 10, 10, 2, WOOD_D) + `<circle cx="25" cy="22" r="14.5" fill="${WOOD}" stroke="${O}" stroke-width="1.6"/>`;
/** 骨骼 → [主体, 侧面图的点缀, 45 度图的点缀] */
const EXAMPLE_SKIN = {
  head: [HEAD_BASE, eye(33, 20) + mouth('M32 28 H38'), eye(28, 20) + eye(36, 20) + mouth('M28 28 H37') + shadeQ('M10.5 22 A14.5 14.5 0 0 1 16 10 V34 A14.5 14.5 0 0 1 10.5 22 Z')],
  torso: [box(21, 3, 10, 12, 3, WOOD_D) + shape('M9 12 L43 12 L40 56 L12 56 Z', WOOD), mouth('M38 18 V50'), mouth('M30 18 V50') + shadeQ('M9 12 L16 12 L17 56 L12 56 Z')],
  pelvis: [box(4, 2, 32, 17, 5, WOOD_D), '', shadeQ('M4 5 H10 V16 H4 Z')],
  upper_arm_R: [box(4, 10, 28, 12, 6, WOOD), '', shadeQ('M6 18 H30 V21 H6 Z')],
  forearm_R: [box(1, 4, 26, 10, 5, WOOD), '', shadeQ('M3 11 H25 V13.5 H3 Z')],
  hand_R: [box(3, 4, 14, 12, 5, WOOD_D), '', shadeQ('M4 12 H16 V15.5 H4 Z')],
  thigh_R: [box(1, 3, 38, 16, 7, WOOD), '', shadeQ('M4 15 H36 V18.5 H4 Z')],
  shin_R: [box(2, 4, 40, 12, 6, WOOD), '', shadeQ('M5 12.5 H39 V15.5 H5 Z')],
  foot_R: [shape('M4 9 L13 9 L25 14 Q28 17 27 20 L4 20 Z', WOOD_D), '', shadeQ('M5 17 H26 V20 H5 Z')],
};
/** 表情 → 画在头上的五官（代替平时的那一对） */
const EXAMPLE_FACES = {
  attack: mouth('M29 16 L36 18.5') + eye(33, 21) + mouth('M31 29 Q35 27 38 29'),
  hurt: mouth('M30 18 L36 23 M36 18 L30 23') + `<ellipse cx="35" cy="29" rx="2.6" ry="3.2" fill="${O}"/>`,
  down: mouth('M30 21 H36') + mouth('M31 29 Q34.5 27.5 38 29.5'),
  win: mouth('M30 21.5 Q33 18 36 21.5') + mouth('M29.5 27 Q34 32.5 38.5 27'),
};
const HAIR = '#7c4dff';
const EXAMPLE_HAIR = [
  shape('M11 24 Q7 7 23 5 Q40 3 41 19 L36 13 L32 20 L27 11 L22 20 L17 13 Z', HAIR),
  '',
  shape('M30 9 L33 17 L37 11 Z', '#9d7bff') + shadeQ('M11 24 Q8 12 15 8 L17 13 Z'),
];

/** 示例方案包：{ 'pack.json': 文本, '<文件名>.svg': 文本 } */
export function exampleFiles() {
  const file = (bone) => bone.replace(/_R$/, '');
  const def = {
    head: ['训练帽', { str: 0, agi: 2, end: 1, wgt: 1 }, ['cloth'], { hidesHair: true }],
    torso: ['训练背心', { str: 1, agi: 1, end: 3, wgt: 3 }, ['cloth']],
    back: ['训练背包', { str: 0, agi: 0, end: 3, wgt: 3 }, ['leather']],
    arms: ['训练护臂', { str: 2, agi: 1, end: 1, wgt: 2 }, ['leather']],
    hands: ['训练拳套', { str: 4, agi: 1, end: 0, wgt: 2 }, ['fist']],
    legs: ['训练长裤', { str: 0, agi: 3, end: 1, wgt: 2 }, ['cloth']],
    feet: ['训练鞋', { str: 1, agi: 4, end: 0, wgt: 1 }, ['kick']],
  };
  const pack = {
    format: PACK_FORMAT,
    id: 'example_trainee',
    name: '示例·训练服',
    author: 'Bone Fighter',
    style: '示例',
    note: '说明格式用的样本：每个部件只是几块颜色。7 件装备 + 一张脸（带四张表情图）+ 一个发型 + 一套躯体（木头人偶）+ 一张立绘。照这个结构换成自己画的图。',
    body: 'standard',
    stance: 'karate',
    tagline: '刚进道场的新人',
    blurb: '一身训练服的木头人偶。会一招自己琢磨出来的「训练飞踢」，别的全靠基本功。',
    colors: { neon: '#9d7bff' },
    victory: 'bow',
    stage: 'dawn',
    moves: [
      { id: 'kick', name: '训练飞踢', desc: '助跑两步飞身踢出去，比飞身蹬轻一些', like: 'sp_dropkick', input: '41236K', pieces: 3, stats: { agi: 14 }, damage: 70 },
    ],
    items: Object.entries(SLOT_BONES).map(([slot, bones]) => ({
      slot,
      name: `示例·${def[slot][0]}`,
      stats: def[slot][1],
      tags: def[slot][2],
      parts: bones.map((bone) => ({ bone, side: `${file(bone)}.svg`, quarter: `${file(bone)}_q.svg`, ...(def[slot][3] ?? {}) })),
    })),
  };
  // 外观部位：发型 + 一整套身体的图（木头人偶），头带四张表情图
  pack.items.push(
    { slot: 'hair', name: '示例·刺头', parts: [{ bone: 'head', side: 'hair.svg', quarter: 'hair_q.svg' }] },
    {
      slot: 'skin',
      name: '示例·木头人偶',
      parts: COSMETIC_BONES.skin.filter((bone) => bone !== 'head').map((bone) => ({ bone, side: `skin_${file(bone)}.svg`, quarter: `skin_${file(bone)}_q.svg` })),
    },
    {
      slot: 'face',
      name: '示例·木头脸',
      parts: [{ bone: 'head', side: 'skin_head.svg', quarter: 'skin_head_q.svg', faces: Object.fromEntries(Object.keys(EXAMPLE_FACES).map((m) => [m, `skin_head_${m}.svg`])) }],
    },
  );
  const out = { 'pack.json': JSON.stringify(pack, null, 2) + '\n' };
  // 立绘：一张 3:4 的竖图（这里只是把木头人偶的头画大）
  out['portrait.svg'] =
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400">` +
    `<rect width="300" height="400" fill="#1d2a44"/><path d="M0 400 L300 250 L300 400 Z" fill="${MAIN}" opacity="0.5"/>` +
    `<path d="M70 400 L96 300 L204 300 L230 400 Z" fill="${MAIN}" stroke="${O}" stroke-width="6" stroke-linejoin="round"/>` +
    `<rect x="126" y="250" width="48" height="60" rx="10" fill="${WOOD_D}" stroke="${O}" stroke-width="6"/>` +
    `<circle cx="150" cy="170" r="96" fill="${WOOD}" stroke="${O}" stroke-width="6"/>` +
    `<path d="M62 150 Q50 50 150 44 Q250 40 246 130 L214 96 L190 140 L158 84 L128 140 L98 96 Z" fill="${HAIR}" stroke="${O}" stroke-width="6" stroke-linejoin="round"/>` +
    `<circle cx="118" cy="176" r="11" fill="${O}"/><circle cx="186" cy="176" r="11" fill="${O}"/>` +
    `<path d="M112 216 Q150 250 192 216" fill="none" stroke="${O}" stroke-width="7" stroke-linecap="round"/></svg>` + '\n';
  pack.portrait = 'portrait.svg';
  out['pack.json'] = JSON.stringify(pack, null, 2) + '\n';
  out['hair.svg'] = svg('head', EXAMPLE_HAIR[0] + EXAMPLE_HAIR[1]);
  out['hair_q.svg'] = svg('head', EXAMPLE_HAIR[0] + EXAMPLE_HAIR[2]);
  for (const bone of COSMETIC_BONES.skin) {
    const [main, side, quarter] = EXAMPLE_SKIN[bone];
    out[`skin_${file(bone)}.svg`] = svg(bone, main + side);
    out[`skin_${file(bone)}_q.svg`] = svg(bone, main + quarter);
  }
  for (const [mood, art] of Object.entries(EXAMPLE_FACES)) out[`skin_head_${mood}.svg`] = svg('head', HEAD_BASE + art);
  for (const bone of BONES) {
    const [main, side, quarter] = EXAMPLE_ART[bone];
    out[`${file(bone)}.svg`] = svg(bone, main + side);
    out[`${file(bone)}_q.svg`] = svg(bone, main + quarter);
  }
  return out;
}

// ---------------------------------------------------------------- 给绘图 agent 的资料（public/gear-pack/，随站点发布）

/** 资料目录里应该有的全部文件：相对路径 → 文本 */
export function kitFiles() {
  const out = {};
  out['SKILL.md'] = fs.readFileSync(SKILL_FILE, 'utf8').replace(/\r\n/g, '\n');
  out['moves.json'] = JSON.stringify(MOVE_REF, null, 1) + '\n';
  out['slots.json'] = JSON.stringify(Object.fromEntries(BONES.map((b) => [b, SLOTS[b]])), null, 2) + '\n';
  for (const bone of BONES) out[`templates/${bone}.svg`] = templateSvg(bone, 8);
  const example = exampleFiles();
  for (const [name, text] of Object.entries(example)) out[`example/${name}`] = text;
  const files = new Map(Object.entries(example).filter(([n]) => n !== 'pack.json').map(([n, t]) => [n, Buffer.from(t)]));
  out['example.gearpack.json'] = bundleText(JSON.parse(example['pack.json']), files) + '\n';
  return out;
}

/** 资料目录里过期 / 缺少的文件 */
export function kitStale(dir = KIT_DIR) {
  return Object.entries(kitFiles())
    .filter(([name, text]) => {
      const f = path.join(dir, name);
      return !fs.existsSync(f) || fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') !== text;
    })
    .map(([name]) => name);
}

function cmdKit(args) {
  const stale = kitStale();
  if (args.includes('--check')) {
    if (stale.length) {
      console.log(`✗ public/gear-pack/ 过期了（${stale.join('、')}），运行 npm run pack kit 更新`);
      process.exit(1);
    }
    return void console.log('✓ public/gear-pack/ 是最新的');
  }
  const all = kitFiles();
  for (const name of stale) {
    const f = path.join(KIT_DIR, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, all[name]);
  }
  console.log(`✓ public/gear-pack/：${Object.keys(all).length} 个文件${stale.length ? `，更新了 ${stale.length} 个` : '，都是最新的'}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'check') cmdCheck(rest);
    else if (cmd === 'bundle') cmdBundle(rest);
    else if (cmd === 'new') cmdNew(rest);
    else if (cmd === 'kit') cmdKit(rest);
    else {
      console.log('用法：node scripts/gear-pack.mjs check <文件夹> | bundle <文件夹> [-o 文件] | new <文件夹> <id> | kit [--check]');
      process.exit(cmd ? 1 : 0);
    }
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
}
