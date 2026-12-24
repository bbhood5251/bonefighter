// 装备方案包的格式和检查（纯函数，不碰文件和网络）：命令行脚本 scripts/gear-pack.mjs 和网页上的导入共用。
//
// 一个方案包 = pack.json + 若干张图：一整套装备（每个部位一件）的图、属性、标签，外加建议的体型和站姿。
// 格式说明见 .claude/skills/gear-pack/SKILL.md。

export const PACK_FORMAT = 'bone-fighter-gear-pack';
export const PACK_ID = /^[a-z][a-z0-9_]{1,23}$/;

/** 每个装备部位可以用哪些骨骼插槽 */
export const SLOT_BONES = {
  head: ['head'],
  torso: ['torso', 'pelvis'],
  back: ['back'],
  arms: ['upper_arm_R', 'forearm_R'],
  hands: ['hand_R'],
  legs: ['thigh_R', 'shin_R'],
  feet: ['foot_R'],
};
/**
 * 外观部位（只改样子，不带属性和标签）→ 能用的骨骼：
 * face 脸：头本身的图（可以带表情图）；hair 发型：贴在头上，代替角色自带的头发；
 * skin 躯体：脖子以下的身体的图，给了哪个骨骼，那一段身体就画这张图（也可以带着头，另外选了脸时用脸的）
 */
export const COSMETIC_BONES = {
  face: ['head'],
  hair: ['head'],
  skin: ['head', 'torso', 'pelvis', 'upper_arm_R', 'forearm_R', 'hand_R', 'thigh_R', 'shin_R', 'foot_R'],
};
const ALL_SLOT_BONES = { ...SLOT_BONES, ...COSMETIC_BONES };
export const SLOT_NAMES = { head: '头', torso: '身体', back: '后背', arms: '手臂', hands: '手', legs: '腿', feet: '足', face: '脸', hair: '发型', skin: '躯体' };
/** 立绘：3:4 的竖图。上传到素材库时借用头的插槽，画布按这个大小登记 */
export const PORTRAIT_SIZE = [300, 400];
export const packArtId = (packId) => `pk_${packId}_art`;
/** 表情（部件的 faces 里能写的）→ 素材名的后缀 */
export const MOOD_SUFFIX = { attack: 'atk', hurt: 'hurt', down: 'down', win: 'win' };
export const MOOD_NAMES = { attack: '出招', hurt: '挨打', down: '倒地', win: '胜利' };

/** 游戏里参与技能解锁的标签（别的标签只是个名字） */
export const KNOWN_TAGS = ['metal', 'heavy', 'wind', 'cloth', 'fire', 'leather', 'wings', 'blade', 'fist', 'claw', 'kick', 'blood', 'shield', 'tech', 'jet', 'cyborg', 'wheel', 'palm', 'gun', 'thunder', 'hunyuan', 'mech', 'barrier', 'emp', 'pod', 'drone'];
export const BODY_IDS = ['standard', 'lithe', 'agile'];
/** 体格（大小 / 胖瘦，百分比）能写的范围，和 src/data/bodies.ts 的 FRAME_RANGE 一致 */
export const FRAME_LIMITS = { size: [80, 125], girth: [80, 130] };
export const STANCE_IDS = ['karate', 'boxing', 'sword', 'ninja', 'heavy', 'ironwaltz', 'taichi', 'mech', 'gunner'];
export const STAT_KEYS = ['str', 'agi', 'end', 'wgt', 'mag', 'tech'];
const LAYERS = ['behind', 'under', 'body', 'over', 'front'];

/** 位图至少画到几倍，低了镜头拉近会糊 */
export const MIN_RES = 3;

/**
 * 方案包里一个部件上传到在线素材库时用的素材名。带 pk_ 前缀，免得和内置装备的图撞名
 * （撞名 = 替换那张内置图，管理员导入时会真的替换掉）
 */
export const packAssetId = (packId, bone, slot) => `pk_${packId}_${slot === 'skin' ? 's_' : slot === 'hair' ? 'h_' : slot === 'face' ? 'f_' : ''}${bone.replace(/_R$/, '')}`;
/** 方案包里一件装备导入后的 id（custom_ 开头 = 自制装备；重新导入同一个包是覆盖） */
export const packItemId = (packId, slot) => `custom_${packId}_${slot}`;

// ---------------------------------------------------------------- 这一套自带的招式、配色、胜利动作、舞台、简介

/** 一个部件的动图最多几帧（不算侧面图本身） */
export const MAX_PART_FRAMES = 7;
/** 一个方案包最多带几个招式 */
export const MAX_PACK_MOVES = 6;
/** 招式在包里的短名字：小写字母开头，只含小写字母和数字，最多 8 个字符 */
export const MOVE_KEY = /^[a-z][a-z0-9]{0,7}$/;
/** 招式在游戏里的 id（同时是技能规则的 id）：cm_<包 id>_<短名字>，整个不能超过 27 个字符 */
export const packMoveId = (packId, key) => `cm_${packId}_${key}`;
/** 这一套装备共有的标签：包里的招式靠「穿了几件带这个标签的」解锁 */
export const packSetTag = (packId) => `set_${packId}`.slice(0, 24);
export const VICTORY_IDS = ['fist', 'cross', 'bow', 'flex', 'spin'];
export const STAGE_IDS = ['wasteland', 'neon', 'snow', 'forge', 'dawn', 'px_city', 'px_dusk', 'px_forest', 'px_factory', 'px_deep', 'gl_grid', 'gl_hall', 'gl_orbit'];
export const COLOR_IDS = ['hair', 'skin', 'gi', 'pants', 'neon'];
/** 搓招指令（小键盘记法，面朝右） */
export const MOTION_INPUTS = ['236236', '214214', '41236', '63214', '623', '421', '236', '214'];
/** 招式里能改的数值和范围 */
export const MOVE_LIMITS = {
  startup: [1, 40], active: [1, 30], recovery: [2, 60], damage: [1, 300],
  hitstun: [0, 60], blockstun: [0, 60], hitstop: [0, 20], push: [0, 2000],
};
const HIT_LEVELS = ['high', 'mid', 'low'];
const BUTTONS4 = ['LP', 'HP', 'LK', 'HK'];

/**
 * 出招方式的写法 → 游戏里的绑定。三种：
 *   "236P" / "623K" / "236236P"   搓招 + 拳（P）或脚（K）：必杀技
 *   "6HP" / "3LK" / "4HK" / "1LP" 方向（6 前、3 前下、4 后、1 后下）+ 一个键：特殊技
 *   "stand.HP" / "crouch.LK" / "air.HK"  换掉这个位置的普通技
 * 认不出来返回 null
 */
export function parseMoveInput(s) {
  if (typeof s !== 'string') return null;
  const t = s.trim();
  const m = /^(\d+)(P|K)$/.exec(t);
  if (m && MOTION_INPUTS.includes(m[1])) return { kind: 'motion', input: m[1], button: m[2] };
  const c = /^([1346])(LP|HP|LK|HK)$/.exec(t);
  if (c) return { kind: 'command', dir: Number(c[1]), button: c[2] };
  const n = /^(stand|crouch|air)\.(LP|HP|LK|HK)$/.exec(t);
  if (n) return { kind: 'slot', slot: t };
  return null;
}

/** 检查包里的 moves。gear = 这一套有几件装备（不算外观）；ref = 内置招式表（id → { name, stance }），不给就不检查 like 认不认识 */
function checkMoves(raw, packId, gear, ref, problems, warnings) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    problems.push('moves 要写成数组：[{ "id": "...", "name": "...", "like": "...", "input": "236P" }, ...]');
    return [];
  }
  if (raw.length > MAX_PACK_MOVES) problems.push(`moves 最多 ${MAX_PACK_MOVES} 个，现在有 ${raw.length} 个`);
  const out = [];
  const seenKey = new Set();
  const seenInput = new Set();
  for (const mv of raw.slice(0, MAX_PACK_MOVES)) {
    if (!mv || typeof mv !== 'object') continue;
    const name = text(mv.name, 16);
    const where = `招式「${name || mv.id || '未命名'}」`;
    const key = typeof mv.id === 'string' ? mv.id : '';
    if (!MOVE_KEY.test(key)) problems.push(`${where}：id 要是小写字母开头、只含小写字母和数字、最多 8 个字符（例如 "slash"）`);
    else if (packMoveId(packId, key).length > 27) problems.push(`${where}：包的 id 加招式的 id 太长了（两个加起来最多 23 个字符）`);
    if (seenKey.has(key)) problems.push(`${where}：id「${key}」重复了`);
    seenKey.add(key);
    if (!name) problems.push(`${where}：缺 name（招式叫什么，最多 16 个字）`);
    const like = typeof mv.like === 'string' ? mv.like : '';
    if (!like) problems.push(`${where}：缺 like（照着哪个内置招式改：动作和没写的数值都用它的，见 moves.json）`);
    else if (ref && !Object.hasOwn(ref, like)) problems.push(`${where}：like 写的「${like}」不是内置招式的 id（见 moves.json）`);
    const bind = parseMoveInput(mv.input);
    if (!bind) problems.push(`${where}：input（怎么出招）要写成 "236P" 这样的搓招、"6HP" 这样的方向 + 键，或 "stand.HP" 这样换掉一个普通技`);
    else {
      const sig = JSON.stringify(bind);
      if (seenInput.has(sig)) problems.push(`${where}：input「${mv.input}」和前面的招式重复了`);
      seenInput.add(sig);
      // 普通技的位置要和照着改的招式是同一种姿态，不然动作对不上
      const base = ref && like ? ref[like] : null;
      if (base && bind.kind === 'slot' && base.stance !== bind.slot.split('.')[0]) warnings.push(`${where}：input 是 ${bind.slot}，但照着改的「${base.name}」是${{ stand: '站着', crouch: '蹲着', air: '空中' }[base.stance] ?? ''}的招，动作可能对不上`);
      if (base && bind.kind !== 'slot' && base.stance === 'air') problems.push(`${where}：搓招和方向 + 键的招式不能照着空中的招（${like}）改`);
    }
    const maxPieces = Math.max(1, gear);
    const pieces = mv.pieces === undefined ? Math.min(3, maxPieces) : mv.pieces;
    if (!Number.isInteger(pieces) || pieces < 1 || pieces > 7) problems.push(`${where}：pieces（要穿这一套里的几件才会这招）要是 1~7 的整数`);
    else if (pieces > maxPieces) problems.push(`${where}：pieces 写了 ${pieces}，但这一套只有 ${gear} 件装备`);
    const stats = {};
    if (mv.stats !== undefined) {
      if (!mv.stats || typeof mv.stats !== 'object' || Array.isArray(mv.stats)) problems.push(`${where}：stats（属性门槛）要写成 { "str": 16 } 这样`);
      else {
        for (const [k, v] of Object.entries(mv.stats)) {
          if (!STAT_KEYS.includes(k)) problems.push(`${where}：stats 里的「${k}」不认识，只能是 ${STAT_KEYS.join(' / ')}`);
          else if (!Number.isInteger(v) || v < 0 || v > 99) problems.push(`${where}：stats.${k} 要是 0~99 的整数`);
          else stats[k] = v;
        }
      }
    }
    const over = {};
    for (const [k, [lo, hi]] of Object.entries(MOVE_LIMITS)) {
      if (mv[k] === undefined) continue;
      if (!Number.isInteger(mv[k]) || mv[k] < lo || mv[k] > hi) problems.push(`${where}：${k} 要是 ${lo}~${hi} 的整数`);
      else over[k] = mv[k];
    }
    if (mv.level !== undefined) {
      if (!HIT_LEVELS.includes(mv.level)) problems.push(`${where}：level（打哪一段）只能是 ${HIT_LEVELS.join(' / ')}`);
      else over.level = mv.level;
    }
    if (mv.super !== undefined) {
      if (![1, 2].includes(mv.super)) problems.push(`${where}：super（超必杀耗几格能量）只能是 1 或 2`);
      else if (bind && bind.kind !== 'motion') problems.push(`${where}：只有搓招的招式能当超必杀（super）`);
      else over.super = mv.super;
    }
    if (mv.hitboxes !== undefined) {
      const ok = Array.isArray(mv.hitboxes) && mv.hitboxes.length >= 1 && mv.hitboxes.length <= 3 && mv.hitboxes.every((b) => b && ['x', 'y', 'w', 'h'].every((k) => Number.isInteger(b[k])) && b.w >= 4 && b.h >= 4);
      if (!ok) problems.push(`${where}：hitboxes（攻击框）要写成 1~3 个 { "x": 40, "y": 60, "w": 70, "h": 40 }（整数，像素；x 往前、y 从脚底往上）`);
      else over.hitboxes = mv.hitboxes.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));
    }
    for (const k of ['knockdown', 'launch']) if (typeof mv[k] === 'boolean') over[k] = mv[k];
    if ((over.damage ?? 0) > 160 && !over.super) warnings.push(`${where}：伤害 ${over.damage} 很高（内置的必杀技一般 80~140），联机时容易被嫌弃`);
    if (MOVE_KEY.test(key) && name && like && bind) {
      out.push({ id: packMoveId(packId, key), key, name, desc: text(mv.desc, 60), like, bind, pieces: Number.isInteger(pieces) ? Math.max(1, Math.min(7, pieces)) : 1, stats, over });
    }
  }
  return out;
}

/** 配色：{ "hair": "#3ad0ff", "neon": "ff4fd8" } → "hair:3ad0ff,neon:ff4fd8"（游戏里的配色写法） */
function checkColors(raw, problems) {
  if (raw === undefined) return '';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    problems.push(`colors（配色）要写成 { "hair": "#3ad0ff", ... }，能写的有 ${COLOR_IDS.join(' / ')}`);
    return '';
  }
  const got = {};
  for (const [k, v] of Object.entries(raw)) {
    const hex = typeof v === 'string' ? v.replace(/^#/, '').toLowerCase() : '';
    if (!COLOR_IDS.includes(k)) problems.push(`colors 里的「${k}」不认识，只能是 ${COLOR_IDS.join(' / ')}`);
    else if (!/^[0-9a-f]{6}$/.test(hex)) problems.push(`colors.${k} 要是 6 位十六进制颜色（例如 "#3ad0ff"）`);
    else got[k] = hex;
  }
  return COLOR_IDS.filter((k) => got[k]).map((k) => `${k}:${got[k]}`).join(',');
}

const pair = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * 检查一个方案包。slots = src/data/gearSlots.json；sizeOf(ref) 给出一张图的 { w, h, alpha?, vector? }，读不到返回 null。
 * moveRef = 内置招式表（id → { name, stance }，即 moves.json 的内容），给了就检查 moves 里的 like 认不认识。
 * 返回 { problems, warnings, pack }：problems 非空就不能导入；pack 是整理好的内容（见下面的字段）
 */
export function checkPack(raw, slots, sizeOf, moveRef) {
  const problems = [];
  const warnings = [];
  const p = raw && typeof raw === 'object' ? raw : {};
  if (p.format !== PACK_FORMAT) problems.push(`pack.json 里要写 "format": "${PACK_FORMAT}"`);
  const id = typeof p.id === 'string' ? p.id : '';
  if (!PACK_ID.test(id)) problems.push('id 要是小写字母开头，只含小写字母、数字、下划线，2~24 个字符');
  const name = text(p.name, 32);
  if (!name) problems.push('缺 name（这一套叫什么）');
  if (p.body !== undefined && !BODY_IDS.includes(p.body)) problems.push(`body（体型）只能是 ${BODY_IDS.join(' / ')}`);
  for (const [key, label] of [['size', '大小'], ['girth', '胖瘦']]) {
    const [lo, hi] = FRAME_LIMITS[key];
    if (p[key] !== undefined && !(Number.isInteger(p[key]) && p[key] >= lo && p[key] <= hi)) problems.push(`${key}（体格·${label}，百分比）要是 ${lo}~${hi} 的整数，不写就是 100`);
  }
  if (p.stance !== undefined && !STANCE_IDS.includes(p.stance)) problems.push(`stance（站姿）只能是 ${STANCE_IDS.join(' / ')}`);

  // 立绘：一张 3:4 的竖图
  let portrait = null;
  if (p.portrait !== undefined && p.portrait !== null) {
    const d = typeof p.portrait === 'string' && p.portrait ? sizeOf(p.portrait) : null;
    if (!d) problems.push(`找不到立绘 ${typeof p.portrait === 'string' && !p.portrait.startsWith('data:') ? p.portrait : ''}，或者不是 PNG / WebP / SVG`);
    else if (Math.abs(d.w / d.h - PORTRAIT_SIZE[0] / PORTRAIT_SIZE[1]) > 0.02) problems.push(`立绘是 ${d.w}×${d.h}，要 3:4 的竖图（例如 900×1200）`);
    else {
      if (!d.vector && d.w < 600) warnings.push(`立绘只有 ${d.w}×${d.h}，放大了会糊，建议 900×1200`);
      portrait = { ref: p.portrait, assetId: packArtId(id), px: [d.w, d.h] };
    }
  }

  const seen = new Set();
  const total = { str: 10, agi: 10, end: 10, wgt: 10, mag: 10, tech: 0 };
  const items = [];
  for (const it of Array.isArray(p.items) ? p.items : []) {
    if (!it || typeof it !== 'object') continue;
    const where = `${SLOT_NAMES[it.slot] ?? it.slot}「${text(it.name, 32) || '未命名'}」`;
    const bones = Object.hasOwn(ALL_SLOT_BONES, it.slot) ? ALL_SLOT_BONES[it.slot] : null;
    if (!bones) {
      problems.push(`${where}：slot（部位）只能是 ${Object.keys(ALL_SLOT_BONES).join(' / ')}`);
      continue;
    }
    const cosmetic = Object.hasOwn(COSMETIC_BONES, it.slot);
    if (seen.has(it.slot)) problems.push(`${where}：一个部位只能有一件`);
    seen.add(it.slot);
    if (!text(it.name, 32)) problems.push(`${where}：缺 name`);

    const stats = {};
    for (const k of STAT_KEYS) {
      const v = cosmetic ? 0 : (it.stats?.[k] ?? 0);
      if (!Number.isInteger(v) || v < -5 || v > 14) problems.push(`${where}：属性 ${k}=${v} 要是 -5~14 的整数`);
      stats[k] = Number.isInteger(v) ? v : 0;
      total[k] += stats[k];
    }
    if (cosmetic) {
      // 外观只改样子：写了属性 / 标签也不算
      if (STAT_KEYS.some((k) => it.stats?.[k]) || (Array.isArray(it.tags) && it.tags.length)) warnings.push(`${where}：${SLOT_NAMES[it.slot]}只改样子，写的属性和标签不算（要属性就做成装备）`);
    } else {
      const plus = ['str', 'agi', 'end', 'mag'].reduce((t, k) => t + Math.max(0, stats[k]), 0);
      if (plus > 10) warnings.push(`${where}：力敏耐魔的正值加起来是 ${plus}，内置装备一般在 6~10`);
      if (stats.wgt < 1) warnings.push(`${where}：重量至少给 1`);
    }
    if (!stats.mag) delete stats.mag;
    if (!stats.tech) delete stats.tech;

    const tags = !cosmetic && Array.isArray(it.tags) ? it.tags.filter((t) => typeof t === 'string').slice(0, 12) : [];
    for (const t of tags) if (!KNOWN_TAGS.includes(t)) warnings.push(`${where}：标签 ${t} 游戏里没有对应的技能，只是个名字`);

    const usedBones = new Set();
    const parts = [];
    for (const part of Array.isArray(it.parts) ? it.parts : []) {
      if (!part || typeof part !== 'object') continue;
      const bone = part.bone;
      const at = `${where} 的 ${slots[bone]?.name ?? bone}`;
      if (!bones.includes(bone) || !slots[bone]) {
        problems.push(`${where}：bone「${bone}」不属于这个部位（可用：${bones.join(', ')}）`);
        continue;
      }
      if (usedBones.has(bone)) {
        problems.push(`${at}：同一个骨骼只能有一个部件`);
        continue;
      }
      usedBones.add(bone);
      const spec = slots[bone];
      const size = part.size ?? spec.canvas;
      const pivot = part.pivot ?? spec.pivot;
      if (!pair(size) || size[0] < 4 || size[1] < 4 || size[0] > 400 || size[1] > 400) {
        problems.push(`${at}：size 要是 [宽, 高]，4~400 游戏像素`);
        continue;
      }
      if (!pair(pivot)) problems.push(`${at}：pivot 要是 [x, y]`);
      if (part.layer !== undefined && !LAYERS.includes(part.layer)) problems.push(`${at}：layer 只能是 ${LAYERS.join(' / ')}`);
      if (part.offset !== undefined && !pair(part.offset)) problems.push(`${at}：offset 要是 [x, y]`);
      if (part.sway !== undefined && !(typeof part.sway === 'number' && part.sway >= 0 && part.sway <= 1)) problems.push(`${at}：sway（飘动）要是 0~1 的数`);
      if (part.flap !== undefined && !(typeof part.flap === 'number' && part.flap >= 0 && part.flap <= 1)) problems.push(`${at}：flap（扇动）要是 0~1 的数`);
      if (part.thrusters !== undefined && !(Array.isArray(part.thrusters) && part.thrusters.length <= 4 && part.thrusters.every(pair))) problems.push(`${at}：thrusters 要是 [[x, y], ...]，最多 4 个`);

      let px = null;
      if (typeof part.side !== 'string' || !part.side) problems.push(`${at}：缺 side（侧面图）`);
      else {
        const d = sizeOf(part.side);
        if (!d) problems.push(`${at}：找不到侧面图 ${part.side.startsWith('data:') ? '（内嵌的图读不出来）' : part.side}，或者不是 PNG / WebP / SVG`);
        else {
          px = [d.w, d.h];
          if (Math.abs(d.w / d.h - size[0] / size[1]) > 0.02) {
            problems.push(`${at}：侧面图是 ${d.w}×${d.h}，画布是 ${size[0]}×${size[1]}，比例不一样。按画布的整数倍导出（例如 ${size[0] * 4}×${size[1] * 4}），不要裁边`);
          } else if (!d.vector && d.w / size[0] < MIN_RES) warnings.push(`${at}：只有 ${(d.w / size[0]).toFixed(1)} 倍（${d.w}×${d.h}），镜头拉近会糊，建议 4 倍 = ${size[0] * 4}×${size[1] * 4}`);
          if (d.alpha === false) warnings.push(`${at}：侧面图没有透明通道，背景会是一块实心的方块`);
        }
      }
      if (part.quarter !== undefined && part.quarter !== null && typeof part.quarter !== 'string') problems.push(`${at}：quarter 要是文件名`);
      else if (part.quarter) {
        const d = sizeOf(part.quarter);
        if (!d) problems.push(`${at}：找不到 45 度图 ${part.quarter.startsWith('data:') ? '（内嵌的图读不出来）' : part.quarter}`);
        else {
          if (px && (d.w !== px[0] || d.h !== px[1])) problems.push(`${at}：45 度图是 ${d.w}×${d.h}，侧面图是 ${px[0]}×${px[1]}，两张要一样大`);
          if (d.alpha === false) warnings.push(`${at}：45 度图没有透明通道`);
        }
      } else warnings.push(`${at}：没有 45 度图，角色斜对镜头时（平时就是这样站的）会一直用侧面图`);

      // 状态图（头上的就是表情图）：哪个部件都能写；每张和侧面图一样大
      const faces = [];
      if (part.faces !== undefined) {
        if (!part.faces || typeof part.faces !== 'object' || Array.isArray(part.faces)) problems.push(`${at}：faces 要写成 { "hurt": "文件名", ... }`);
        else {
          for (const [mood, ref] of Object.entries(part.faces)) {
            if (!Object.hasOwn(MOOD_SUFFIX, mood)) {
              problems.push(`${at}：faces 里的「${mood}」不认识，只能是 ${Object.keys(MOOD_SUFFIX).join(' / ')}`);
              continue;
            }
            const d = typeof ref === 'string' && ref ? sizeOf(ref) : null;
            if (!d) problems.push(`${at}：找不到「${MOOD_NAMES[mood]}」的表情图 ${typeof ref === 'string' && !ref.startsWith('data:') ? ref : ''}`);
            else {
              if (px && (d.w !== px[0] || d.h !== px[1])) problems.push(`${at}：「${MOOD_NAMES[mood]}」的表情图是 ${d.w}×${d.h}，侧面图是 ${px[0]}×${px[1]}，要一样大`);
              faces.push({ mood, ref, assetId: `${packAssetId(id, bone, it.slot)}_${MOOD_SUFFIX[mood]}` });
            }
          }
        }
      }

      // 动图：接在侧面图后面循环播的几帧，每张和侧面图一样大
      const frames = [];
      if (part.frames !== undefined) {
        if (!Array.isArray(part.frames) || !part.frames.length || part.frames.length > MAX_PART_FRAMES) problems.push(`${at}：frames（动图）要写成 1~${MAX_PART_FRAMES} 个文件名的数组（不算侧面图本身）`);
        else {
          part.frames.forEach((ref, i) => {
            const d = typeof ref === 'string' && ref ? sizeOf(ref) : null;
            if (!d) problems.push(`${at}：找不到动图的第 ${i + 2} 帧 ${typeof ref === 'string' && !ref.startsWith('data:') ? ref : ''}`);
            else if (px && (d.w !== px[0] || d.h !== px[1])) problems.push(`${at}：动图的第 ${i + 2} 帧是 ${d.w}×${d.h}，侧面图是 ${px[0]}×${px[1]}，要一样大`);
            else frames.push({ ref, assetId: `${packAssetId(id, bone, it.slot)}_a${i + 1}` });
          });
        }
      }
      if (part.fps !== undefined && !(Number.isInteger(part.fps) && part.fps >= 1 && part.fps <= 30)) problems.push(`${at}：fps（动图每秒几帧）要是 1~30 的整数，不写就是 8`);
      else if (part.fps !== undefined && !frames.length) warnings.push(`${at}：写了 fps 但没有 frames（动图）`);

      // 破损图 / 崩坏图：这个部位挨打多了以后换上的图，每张和侧面图一样大。外观（脸、发型、躯体）不会坏，不能写
      const worn = [];
      for (const [key, label, suffix] of [['damaged', '破损图', 'd1'], ['broken', '崩坏图', 'd2']]) {
        if (part[key] === undefined) continue;
        if (cosmetic) {
          problems.push(`${at}：${key}（${label}）只有装备能写，脸、发型、躯体不会坏`);
          continue;
        }
        const d = typeof part[key] === 'string' && part[key] ? sizeOf(part[key]) : null;
        if (!d) problems.push(`${at}：找不到${label} ${typeof part[key] === 'string' && !part[key].startsWith('data:') ? part[key] : ''}`);
        else if (px && (d.w !== px[0] || d.h !== px[1])) problems.push(`${at}：${label}是 ${d.w}×${d.h}，侧面图是 ${px[0]}×${px[1]}，要一样大`);
        else worn.push({ key, ref: part[key], assetId: `${packAssetId(id, bone, it.slot)}_${suffix}` });
      }

      parts.push({
        bone,
        assetId: packAssetId(id, bone, it.slot),
        side: part.side,
        ...(part.quarter ? { quarter: part.quarter } : {}),
        size: [...size],
        pivot: pair(pivot) ? [...pivot] : [...spec.pivot],
        /** 画布 / 挂点和这个骨骼的约定不一样（上传素材时要一起传） */
        custom: size[0] !== spec.canvas[0] || size[1] !== spec.canvas[1] || pivot[0] !== spec.pivot[0] || pivot[1] !== spec.pivot[1],
        px,
        extra: {
          ...(part.hidesHair ? { hidesHair: true } : {}),
          // 躯体、脸的部件默认是「代替这一段身体」
          ...(LAYERS.includes(part.layer) ? { layer: part.layer } : it.slot === 'skin' || it.slot === 'face' ? { layer: 'body' } : {}),
          ...(pair(part.offset) ? { offset: [...part.offset] } : {}),
          ...(typeof part.sway === 'number' && part.sway > 0 && part.sway <= 1 ? { sway: part.sway } : {}),
          ...(typeof part.flap === 'number' && part.flap > 0 && part.flap <= 1 ? { flap: part.flap } : {}),
        },
        ...(Array.isArray(part.thrusters) && part.thrusters.length && part.thrusters.every(pair) ? { thrusters: part.thrusters.map((t) => [...t]) } : {}),
        ...(faces.length ? { faces } : {}),
        ...(worn.length ? { worn } : {}),
        ...(frames.length ? { frames, ...(Number.isInteger(part.fps) ? { fps: part.fps } : {}) } : {}),
      });
    }
    if (!parts.length) problems.push(`${where}：至少要有一个部件（parts）`);
    items.push({ id: packItemId(id, it.slot), slot: it.slot, name: text(it.name, 32) || '未命名', stats, tags, parts });
  }
  if (!items.length) problems.push('items 是空的：至少要有一件装备');
  if (total.wgt > 50) warnings.push(`全套重量 ${total.wgt}，超过 50 会大幅减速`);
  const missing = Object.keys(SLOT_BONES).filter((s) => !seen.has(s));
  const gearCount = items.filter((it) => !Object.hasOwn(COSMETIC_BONES, it.slot)).length;
  const moves = checkMoves(p.moves, id, gearCount, moveRef, problems, warnings);
  const colors = checkColors(p.colors, problems);
  if (p.victory !== undefined && !VICTORY_IDS.includes(p.victory)) problems.push(`victory（胜利动作）只能是 ${VICTORY_IDS.join(' / ')}`);
  if (p.stage !== undefined && !STAGE_IDS.includes(p.stage)) problems.push(`stage（舞台）只能是 ${STAGE_IDS.join(' / ')}`);
  for (const [k, max] of [['tagline', 30], ['blurb', 120]]) {
    if (p[k] !== undefined && typeof p[k] !== 'string') problems.push(`${k} 要是一段文字`);
    else if (typeof p[k] === 'string' && p[k].trim().length > max) warnings.push(`${k} 超过 ${max} 个字，多出来的会被截掉`);
  }

  return {
    problems,
    warnings,
    pack: {
      id,
      name: name || id,
      author: text(p.author, 32),
      style: text(p.style, 20),
      note: text(p.note, 400),
      ...(BODY_IDS.includes(p.body) ? { body: p.body } : {}),
      ...(Number.isInteger(p.size) ? { size: p.size } : {}),
      ...(Number.isInteger(p.girth) ? { girth: p.girth } : {}),
      ...(STANCE_IDS.includes(p.stance) ? { stance: p.stance } : {}),
      ...(portrait ? { portrait } : {}),
      ...(moves.length ? { moves } : {}),
      ...(colors ? { colors } : {}),
      ...(VICTORY_IDS.includes(p.victory) ? { victory: p.victory } : {}),
      ...(STAGE_IDS.includes(p.stage) ? { stage: p.stage } : {}),
      ...(text(p.tagline, 30) ? { tagline: text(p.tagline, 30) } : {}),
      ...(text(p.blurb, 120) ? { blurb: text(p.blurb, 120) } : {}),
      items,
      /** 全套属性（含角色本身的 10，不含体型的修正） */
      total,
      /** 没做的部位 */
      missing,
    },
  };
}

/** 方案包里引用到的全部图片（文件名或内嵌的 data URL） */
export function packImageRefs(raw) {
  const out = new Set();
  if (typeof raw?.portrait === 'string' && raw.portrait) out.add(raw.portrait);
  for (const it of Array.isArray(raw?.items) ? raw.items : []) {
    for (const p of Array.isArray(it?.parts) ? it.parts : []) {
      for (const k of ['side', 'quarter']) if (typeof p?.[k] === 'string' && p[k]) out.add(p[k]);
      if (p?.faces && typeof p.faces === 'object') for (const v of Object.values(p.faces)) if (typeof v === 'string' && v) out.add(v);
      if (Array.isArray(p?.frames)) for (const v of p.frames) if (typeof v === 'string' && v) out.add(v);
      for (const k of ['damaged', 'broken']) if (typeof p?.[k] === 'string' && p[k]) out.add(p[k]);
    }
  }
  return [...out];
}

/** 文件名规范成包内的相对路径：反斜杠换成斜杠，去掉开头的 ./ */
export const normRef = (ref) => String(ref).replace(/\\/g, '/').replace(/^(\.\/)+/, '');
