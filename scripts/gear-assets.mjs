#!/usr/bin/env node
// 装备素材库：public/gear-assets/<素材名>/ 下每个文件夹是一份素材（侧面图 + 45 度图 + asset.json）。
// 这个脚本检查素材、生成游戏读的清单 src/data/gearAssets.json，另外还能新建素材文件夹、生成画师模板。
//
//   node scripts/gear-assets.mjs                 检查全部素材并更新清单
//   node scripts/gear-assets.mjs --check         只检查，不写清单（清单过期也算失败）
//   node scripts/gear-assets.mjs new <名字> <骨骼插槽> [--res 4] [--style 风格]
//   node scripts/gear-assets.mjs templates [--res 8]   生成画师模板到 gear-templates/
//
// 说明见 docs/gear-assets.md。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ASSET_DIR = path.join(ROOT, 'public', 'gear-assets');
export const MANIFEST = path.join(ROOT, 'src', 'data', 'gearAssets.json');
export const SLOTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'gearSlots.json'), 'utf8'));

const ID = /^[a-z][a-z0-9_]{1,39}$/;
const EXTS = ['svg', 'png', 'webp'];
/** 位图至少画到几倍（1 倍 = 游戏里 1 像素对图上 1 像素，镜头一拉近就糊） */
const MIN_RES = 3;
const MAX_BYTES = 400 * 1024;

/** 读图片的像素尺寸，不依赖任何库。返回 { w, h, alpha }；认不出来返回 null */
export function imageSize(buf, ext) {
  if (ext === 'svg') {
    const text = buf.toString('utf8');
    const tag = /<svg[^>]*>/.exec(text)?.[0] ?? '';
    const w = /\swidth="([\d.]+)(px)?"/.exec(tag);
    const h = /\sheight="([\d.]+)(px)?"/.exec(tag);
    if (w && h) return { w: Number(w[1]), h: Number(h[1]), alpha: true };
    const vb = /\sviewBox="[\d.\-]+[ ,]+[\d.\-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/.exec(tag);
    return vb ? { w: Number(vb[1]), h: Number(vb[2]), alpha: true } : null;
  }
  if (ext === 'png') {
    if (buf.length < 26 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    const type = buf[25];
    // 颜色类型 4 / 6 带透明通道；3（调色板）要看有没有 tRNS 块
    const alpha = type === 4 || type === 6 || (type === 3 && buf.includes(Buffer.from('tRNS')));
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), alpha };
  }
  if (ext === 'webp') {
    if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3), alpha: (buf[20] & 0x10) !== 0 };
    if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, alpha: false };
    if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff), alpha: ((b >> 28) & 1) === 1 };
    }
  }
  return null;
}

function findView(dir, view) {
  for (const ext of EXTS) {
    const f = path.join(dir, `${view}.${ext}`);
    if (fs.existsSync(f)) return { file: f, ext };
  }
  return null;
}

const pair = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n));

/**
 * 检查一份素材，返回清单里的一条。problems 是必须改的，warnings 是提醒。
 * dir：素材文件夹；id：文件夹名
 */
export function readAsset(dir, id) {
  const problems = [];
  const warnings = [];
  const fail = (m) => problems.push(`${id}：${m}`);
  const warn = (m) => warnings.push(`${id}：${m}`);
  if (!ID.test(id)) fail('文件夹名要是小写字母开头，只含小写字母、数字、下划线，不超过 40 个字符');
  const metaFile = path.join(dir, 'asset.json');
  if (!fs.existsSync(metaFile)) {
    fail('缺 asset.json');
    return { problems, warnings };
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch (e) {
    fail(`asset.json 不是合法的 JSON（${e.message}）`);
    return { problems, warnings };
  }
  const slot = SLOTS[meta.bone];
  if (!slot) {
    fail(`bone「${meta.bone}」不对，只能是 ${Object.keys(SLOTS).join(' / ')}`);
    return { problems, warnings };
  }
  const size = meta.size ?? slot.canvas;
  const pivot = meta.pivot ?? slot.pivot;
  if (!pair(size) || size[0] <= 0 || size[1] <= 0) fail('size 要是 [宽, 高]（游戏像素）');
  if (!pair(pivot)) fail('pivot 要是 [x, y]（游戏像素，从图的左上角算）');
  if (problems.length) return { problems, warnings };
  if (pivot[0] < 0 || pivot[1] < 0 || pivot[0] > size[0] || pivot[1] > size[1]) warn(`挂点 (${pivot}) 在画布 ${size[0]}×${size[1]} 外面，确认是不是故意的`);

  const side = findView(dir, 'side');
  if (!side) {
    fail(`缺侧面图 side.${EXTS.join(' / side.')}`);
    return { problems, warnings };
  }
  const quarter = findView(dir, 'quarter');
  if (!quarter) warn('没有 45 度图 quarter.*：角色斜对镜头时会一直用侧面图（平时就是斜着站的，建议补上）');
  const dims = {};
  for (const [view, v] of [['side', side], ['quarter', quarter]]) {
    if (!v) continue;
    const buf = fs.readFileSync(v.file);
    const d = imageSize(buf, v.ext);
    const name = path.basename(v.file);
    if (!d || !(d.w > 0 && d.h > 0)) {
      fail(`${name} 读不出尺寸（文件坏了，或者 SVG 没写 width / height）`);
      continue;
    }
    dims[view] = d;
    if (Math.abs(d.w / d.h - size[0] / size[1]) > 0.02) fail(`${name} 是 ${d.w}×${d.h}，和画布 ${size[0]}×${size[1]} 的比例不一样（照模板的画布画，别裁边）`);
    if (v.ext !== 'svg') {
      const res = d.w / size[0];
      if (res < MIN_RES) warn(`${name} 只有 ${res.toFixed(1)} 倍（${d.w}×${d.h}），镜头拉近会糊，建议至少 ${MIN_RES} 倍 = ${size[0] * MIN_RES}×${size[1] * MIN_RES}`);
      if (!d.alpha) warn(`${name} 没有透明通道：背景要是透明的，不然会带着一块底色`);
    } else if (/<filter|<foreignObject|<image|<script/i.test(buf.toString('utf8'))) {
      fail(`${name} 里有 filter / foreignObject / image / script：不能用（性能和安全）`);
    }
    if (buf.length > MAX_BYTES) warn(`${name} 有 ${(buf.length / 1024).toFixed(0)} KB，偏大（每张图建议 ${MAX_BYTES / 1024} KB 以内）`);
  }
  if (dims.side && dims.quarter && (dims.side.w !== dims.quarter.w || dims.side.h !== dims.quarter.h)) {
    fail(`侧面图 ${dims.side.w}×${dims.side.h} 和 45 度图 ${dims.quarter.w}×${dims.quarter.h} 不一样大（两张图共用挂点，必须同样大小）`);
  }
  if (meta.thrusters && !(Array.isArray(meta.thrusters) && meta.thrusters.every(pair))) fail('thrusters 要是 [[x, y], ...]（游戏像素）');
  if (problems.length || !dims.side) return { problems, warnings };

  const url = (v) => `/gear-assets/${id}/${path.basename(v.file)}`;
  const asset = {
    id,
    name: String(meta.name || id),
    bone: meta.bone,
    side: url(side),
    ...(quarter ? { quarter: url(quarter) } : {}),
    px: [dims.side.w, dims.side.h],
    size,
    pivot,
    style: String(meta.style || '未分类'),
    ...(meta.author ? { author: String(meta.author) } : {}),
    tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [],
    ...(meta.thrusters ? { thrusters: meta.thrusters } : {}),
  };
  return { asset, problems, warnings };
}

/** 扫描整个素材库 */
export function scan(dir = ASSET_DIR) {
  const assets = [];
  const problems = [];
  const warnings = [];
  const ids = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];
  for (const id of ids) {
    const r = readAsset(path.join(dir, id), id);
    problems.push(...r.problems);
    warnings.push(...r.warnings);
    if (r.asset) assets.push(r.asset);
  }
  return { assets, problems, warnings };
}

export const manifestText = (assets) => JSON.stringify({ version: 1, assets }, null, 2) + '\n';

// ---------------------------------------------------------------- 画师模板

/** 这个插槽里身体本身的轮廓（画布坐标），画装备时照着它盖 */
function bodyGuide(bone, [px, py]) {
  const limb = (len, w) => `<rect x="${px}" y="${py - w / 2}" width="${len}" height="${w}" rx="${w / 2}"/>`;
  switch (bone) {
    case 'upper_arm_R': return limb(27, 13);
    case 'forearm_R': return limb(25, 11);
    case 'thigh_R': return limb(40, 17);
    case 'shin_R': return limb(40, 14);
    case 'hand_R': return `<circle cx="${px + 5}" cy="${py}" r="7"/>`;
    case 'foot_R': return `<path d="M${px - 4} ${py - 6} L${px + 6} ${py - 6} L${px + 18} ${py - 1} Q${px + 22} ${py + 2} ${px + 20} ${py + 5} L${px - 5} ${py + 5} Z"/>`;
    // 躯干竖着：腰在挂点，往上 46 像素到肩；腰宽 30、肩宽 40
    case 'torso': return `<path d="M${px - 15} ${py} L${px - 20} ${py - 46} L${px + 20} ${py - 46} L${px + 15} ${py} Z"/>`;
    case 'pelvis': return `<rect x="${px - 17}" y="${py - 13}" width="34" height="18" rx="5"/>`;
    case 'head': return `<circle cx="${px}" cy="${py - 12}" r="15"/>`;
    // 后背：只标出脊柱（从后颈往下到腰）
    case 'back': return `<path d="M${px} ${py} L${px} ${py + 26}" fill="none"/>`;
    default: return '';
  }
}

export function templateSvg(bone, res = 8) {
  const s = SLOTS[bone];
  const [w, h] = s.canvas;
  const [px, py] = s.pivot;
  const grid = [];
  for (let x = 0; x <= w; x += 2) grid.push(`M${x} 0V${h}`);
  for (let y = 0; y <= h; y += 2) grid.push(`M0 ${y}H${w}`);
  const facing = bone === 'back' ? '← 垂下来的方向' : s.rotation ? '脸 / 胸口朝右 →' : '→ 远离身体的一端';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * res}" height="${h * res}" viewBox="0 0 ${w} ${h}">
<!-- ${s.name}（${bone}）模板：画布 ${w}×${h} 游戏像素，按 ${res} 倍导出 = ${w * res}×${h * res}。${s.note}。
     在这张图上面新建图层画装备；导出时把模板图层隐藏，背景透明，不要裁边。 -->
<rect width="${w}" height="${h}" fill="#f4f4f6"/>
<path d="${grid.join('')}" stroke="#d9dbe3" stroke-width="0.06" fill="none"/>
<g fill="#b9c4d6" fill-opacity="0.75" stroke="#6b7a94" stroke-width="0.25">${bodyGuide(bone, s.pivot)}</g>
<rect x="0.1" y="0.1" width="${w - 0.2}" height="${h - 0.2}" fill="none" stroke="#e0457b" stroke-width="0.2" stroke-dasharray="1 0.6"/>
<g stroke="#00a8c8" stroke-width="0.25" fill="none"><path d="M${px - 3} ${py}H${px + 3}M${px} ${py - 3}V${py + 3}"/><circle cx="${px}" cy="${py}" r="1.4"/></g>
<text x="0.8" y="${h - 0.8}" font-size="1.9" font-family="sans-serif" fill="#3a4256">${s.name} ${w}×${h} · 挂点 (${px}, ${py}) · ${facing}</text>
</svg>
`;
}

// ---------------------------------------------------------------- 命令行

function arg(args, flag, d) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
}

function cmdNew(args) {
  const [id, bone] = args;
  if (!id || !ID.test(id)) throw new Error('用法：node scripts/gear-assets.mjs new <名字> <骨骼插槽>；名字要是小写字母开头，只含小写字母、数字、下划线');
  const slot = SLOTS[bone];
  if (!slot) throw new Error(`骨骼插槽只能是 ${Object.keys(SLOTS).join(' / ')}`);
  const dir = path.join(ASSET_DIR, id);
  if (fs.existsSync(dir)) throw new Error(`已经有这个素材了：${dir}`);
  const res = Number(arg(args, '--res', '4'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'asset.json'), JSON.stringify({ name: id, bone, style: arg(args, '--style', '未分类'), author: '', tags: [] }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, '_template.svg'), templateSvg(bone, res));
  const [w, h] = slot.canvas;
  console.log(`✓ 新建了 ${path.relative(ROOT, dir)}`);
  console.log(`  照 _template.svg 画（${slot.name}：${slot.note}）`);
  console.log(`  导出两张图放进这个文件夹：side.png（侧面）和 quarter.png（斜前方 45 度），都是 ${w * res}×${h * res}、透明背景；SVG 也行（side.svg / quarter.svg，width="${w}" height="${h}"）`);
  console.log('  画完运行：npm run assets');
}

function cmdTemplates(args) {
  const res = Number(arg(args, '--res', '8'));
  const out = path.join(ROOT, 'gear-templates');
  fs.mkdirSync(out, { recursive: true });
  for (const bone of Object.keys(SLOTS)) fs.writeFileSync(path.join(out, `${bone}.svg`), templateSvg(bone, res));
  console.log(`✓ ${Object.keys(SLOTS).length} 张模板 → ${path.relative(ROOT, out)}（${res} 倍）`);
}

function cmdIndex(check) {
  const { assets, problems, warnings } = scan();
  for (const w of warnings) console.log(`  ! ${w}`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  const text = manifestText(assets);
  const current = fs.existsSync(MANIFEST) ? fs.readFileSync(MANIFEST, 'utf8').replace(/\r\n/g, '\n') : '';
  if (problems.length) {
    console.log(`✗ ${problems.length} 个问题要改，清单没有更新`);
    process.exit(1);
  }
  if (check) {
    if (text !== current) {
      console.log('✗ 清单 src/data/gearAssets.json 过期了，运行 npm run assets 更新');
      process.exit(1);
    }
  } else if (text !== current) fs.writeFileSync(MANIFEST, text);
  const by = {};
  for (const a of assets) by[a.bone] = (by[a.bone] ?? 0) + 1;
  console.log(`✓ 素材库 ${assets.length} 份${assets.length ? '：' + Object.entries(by).map(([b, n]) => `${SLOTS[b].name} ${n}`).join('、') : ''}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === 'new') cmdNew(rest);
    else if (cmd === 'templates') cmdTemplates(rest);
    else cmdIndex(cmd === '--check');
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
}
