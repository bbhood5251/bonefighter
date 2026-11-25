// 绯红法师：照着一张参考图做的整套装备（示例）。
// 参考图里读出来的东西：橙色的炸毛短发、玫红短衣配金色胸片、黑色尖肩甲、暗紫色长披风、
// 白手套和白长靴（袖口靴口各一颗青色宝石）、黑腰带配金色菱形扣。
// 这里只取配色、轮廓和这几样标志性的搭配，按游戏的画风重新画；名字和细节都是自己起的。
//
//   node .claude/skills/gear-from-art/pack.cjs gear-packs/crimson-mage.cjs
const { svg, lg, rg, P, line, dot, shade, part, O } = require('../.claude/skills/gear-from-art/pack.cjs');

const HAIR = [[0, '#ffb057'], [0.5, '#f07a1e'], [1, '#b84e10']];
const HAIR_D = '#a8450e';
const RED = [[0, '#f0527a'], [0.6, '#d6335a'], [1, '#8f1d3c']];
const RED_H = [[0, '#8f1d3c'], [0.3, '#d6335a'], [0.7, '#e84a70'], [1, '#a82446']];
const GOLD = [[0, '#ffe08a'], [0.5, '#f2b84b'], [1, '#b87a1e']];
const BLACK = [[0, '#3a3644'], [1, '#141219']];
const CAPE = [[0, '#3a2850'], [0.6, '#241733'], [1, '#110a1b']];
const WHITE = [[0, '#ffffff'], [0.6, '#e6ebf5'], [1, '#aab4cc']];
const WHITE_S = '#c3cbe0';
const TEAL = '#27c7c0';
const GEM = '#ff3b4f';
const trim = (d, w = 1.2) => line(d, '#ffffff', w, 'opacity="0.95"');

// ---------------------------------------------------------------- 头：炸毛短发（整个罩住头顶和后脑，脸露在外面）
const hairBack = 'M39 22 L43 15 L37 15 L40 7 L33 10 L32 2 L26 8 L22 1 L19 9 L12 5 L13 13 L5 13 L9 20 L3 25 L9 29 L5 36 L11 37 L10 44 L16 40 L20 45 L22 36 Q24 30 26 25 Q32 21 39 22 Z';
const hair = svg(50, 50, lg('h', HAIR),
  P(hairBack, 'url(#h)') +
  // 头顶翘起来的一撮
  P('M24 7 Q21 -1 30 0 Q26 3 28 8 Z', 'url(#h)', 1.2) +
  // 刘海：几撮尖的，搭在额头上
  P('M25 11 Q34 9 40 15 L41 24 L37 19 L35 27 L31 19 L28 26 L25 18 Z', '#ffb057', 1.2) +
  line('M14 14 Q20 10 27 12 M9 24 Q14 21 20 23 M12 34 Q16 31 21 33', HAIR_D, 1, 'opacity="0.7"') +
  line('M18 6 Q22 5 26 9', '#ffe1b0', 1.2, 'opacity="0.8"') +
  // 耳坠
  dot(27.5, 35, 1.1, '#f2b84b'));
const hairQ = svg(50, 50, lg('h', HAIR),
  P(hairBack, 'url(#h)') +
  shade('M5 13 L9 20 L3 25 L9 29 L5 36 L11 37 L10 44 L16 40 L15 30 Q12 22 13 13 Z', 0.22) +
  P('M24 7 Q21 -1 30 0 Q26 3 28 8 Z', 'url(#h)', 1.2) +
  // 斜着看：刘海铺得更开，另一边的鬓角也露出来
  P('M22 11 Q33 8 42 14 L45 25 L41 20 L40 28 L36 20 L33 28 L29 19 L26 26 L22 18 Z', '#ffb057', 1.2) +
  P('M42 22 L46 31 L43 37 L41 29 Z', '#f07a1e', 1.1) +
  line('M14 14 Q19 10 24 11 M9 24 Q14 21 19 23 M12 34 Q16 31 20 33', HAIR_D, 1, 'opacity="0.7"') +
  line('M18 6 Q22 5 26 9', '#ffe1b0', 1.2, 'opacity="0.8"') +
  dot(25, 35.5, 1.1, '#f2b84b'));

// ---------------------------------------------------------------- 躯干：玫红短衣 + 金色胸片 + 领口宝石 + 黑腰带 + 开衩的下摆
const tunic = svg(52, 68, lg('r', RED_H, 'h') + lg('g', GOLD) + lg('k', BLACK),
  // 下摆（腰带下面，中间开衩）
  P('M8 49 L44 49 L47 64 L30 66 L26 55 L22 66 L5 64 Z', 'url(#r)') +
  trim('M6 62.5 L21.5 64.5 M30.5 64.5 L46 62.5') +
  // 衣身和短袖
  P('M7 11 Q26 6 45 11 L44 48 L8 48 Z', 'url(#r)') +
  P('M2 13 L10 10 L12 21 L4 23 Z', 'url(#r)', 1.3) + P('M50 13 L42 10 L40 21 L48 23 Z', 'url(#r)', 1.3) +
  trim('M4.5 21.5 L11.5 19.8 M47.5 21.5 L40.5 19.8') +
  // 胸片
  P('M15 15 Q26 12 37 15 L37 31 Q26 33 15 31 Z', 'url(#g)', 1.3) +
  line('M17 17 Q26 14.5 35 17', '#fff3c4', 1, 'opacity="0.8"') +
  // 领口：一圈金边托着一颗红宝石
  P('M19 8 Q26 5 33 8 L32 13 Q26 11 20 13 Z', 'url(#k)', 1.2) +
  `<circle cx="26" cy="12.5" r="3.6" fill="url(#g)" stroke="${O}" stroke-width="1"/>` + dot(26, 12.5, 1.7, GEM) +
  // 腰带和菱形扣
  P('M7 43 L45 43 L45 49.5 L7 49.5 Z', 'url(#k)', 1.3) +
  P('M26 41.5 L31 46.2 L26 51 L21 46.2 Z', 'url(#g)', 1.1) + dot(26, 46.2, 1.3, TEAL) +
  P('M34 44 L37 46.2 L34 48.5 L31.5 46.2 Z', 'url(#g)', 0.9) + P('M18 44 L20.5 46.2 L18 48.5 L15 46.2 Z', 'url(#g)', 0.9));
const tunicQ = svg(52, 68, lg('r', RED_H, 'h') + lg('g', GOLD) + lg('k', BLACK),
  P('M8 49 L44 49 L47 64 L37 66 L33 55 L29 66 L5 64 Z', 'url(#r)') +
  trim('M6 62.5 L28.5 64.5 M37.5 64.5 L46 62.5') +
  P('M7 11 Q26 6 45 11 L44 48 L8 48 Z', 'url(#r)') +
  shade('M7 11 Q11 9.6 15 8.8 L16 48 L8 48 Z') +
  P('M2 13 L10 10 L12 21 L4 23 Z', '#a82446', 1.3) + P('M50 13 L42 10 L40 21 L48 23 Z', 'url(#r)', 1.3) +
  trim('M4.5 21.5 L11.5 19.8 M47.5 21.5 L40.5 19.8') +
  // 斜着看：胸片、宝石、腰带扣都往前（右）挪
  P('M21 15 Q32 12 42 15.5 L42 31 Q32 33 21 31 Z', 'url(#g)', 1.3) +
  line('M23 17 Q32 14.5 40 17.5', '#fff3c4', 1, 'opacity="0.8"') +
  P('M24 8 Q31 5 39 8.5 L38 13.5 Q31 11 25 13 Z', 'url(#k)', 1.2) +
  `<circle cx="32" cy="12.5" r="3.6" fill="url(#g)" stroke="${O}" stroke-width="1"/>` + dot(32, 12.5, 1.7, GEM) +
  `<path d="M7 43 Q26 45.5 45 42.6 L45 49 Q26 52 7 49.5 Z" fill="url(#k)" stroke="${O}" stroke-width="1.3"/>` +
  P('M33 41.5 L38 46.2 L33 51 L28 46.2 Z', 'url(#g)', 1.1) + dot(33, 46.2, 1.3, TEAL) +
  P('M41 43.6 L43.5 45.8 L41 48 L38.6 45.8 Z', 'url(#g)', 0.9) + P('M23 44.4 L25.5 46.6 L23 48.9 L20.4 46.6 Z', 'url(#g)', 0.9));

// ---------------------------------------------------------------- 胯：盖住默认的裤腰——玫红的下摆，中间开衩，白色滚边
const hips = svg(40, 26, lg('r', RED_H, 'h'),
  P('M2 1 L38 1 L39 21 L24 24 L20 12 L16 24 L1 21 Z', 'url(#r)') +
  trim('M2 19.6 L15.6 22.2 M24.4 22.2 L38 19.6'));
const hipsQ = svg(40, 26, lg('r', RED_H, 'h'),
  P('M2 1 L38 1 L39 21 L30 24 L26 12 L22 24 L1 21 Z', 'url(#r)') +
  shade('M2 1 L9 1 L8.4 22 L1 21 Z') +
  trim('M2 19.6 L21.6 22.2 M30.4 22.2 L38 19.6'));

// ---------------------------------------------------------------- 后背：暗紫色长披风，领口一道黑色的搭扣
const capeBody = 'M26 3 Q38 1 41 8 Q37 40 34 70 L31 74 L32 78 L27 76 L23 81 L20 77 L15 80 L12 76 L7 78 L3 76 Q9 48 26 3 Z';
const cape = svg(54, 84, lg('c', CAPE, 'h') + lg('k', BLACK) + lg('g', GOLD),
  P(capeBody, 'url(#c)') +
  line('M23 20 Q15 50 11 74', '#0c0714', 1.2) + line('M30 14 Q24 46 21 76', '#0c0714', 0.9) +
  line('M33 9 Q36 34 32 70', '#5a3f7a', 1.1, 'opacity="0.8"') +
  P('M26 3 L39 2 L40 8 L27 9 Z', 'url(#k)', 1.1) + line('M27 8 L39.5 7', '#f2b84b', 1) + dot(33, 5, 1, GEM));
const capeQ = svg(54, 84, lg('c', CAPE, 'h') + lg('k', BLACK) + lg('g', GOLD),
  // 斜着看：披风更宽，翻出一条里子
  P('M34 70 Q38 40 41 8 Q47 13 46.5 30 Q45 56 41 73 L37.5 76 Z', '#4a3566', 1.1) +
  P(capeBody, 'url(#c)') +
  line('M23 20 Q15 50 11 74', '#0c0714', 1.2) + line('M30 14 Q24 46 21 76', '#0c0714', 0.9) +
  line('M33 9 Q36 34 32 70', '#5a3f7a', 1.1, 'opacity="0.8"') + line('M42.5 14 Q44 36 40.5 66', '#6d5090', 0.9, 'opacity="0.8"') +
  P('M26 3 L39 2 L40 8 L27 9 Z', 'url(#k)', 1.1) + line('M27 8 L39.5 7', '#f2b84b', 1) + dot(33, 5, 1, GEM));

// ---------------------------------------------------------------- 手臂：黑色的尖肩甲，金边，中间一颗红宝石
const pauldronShape = 'M1 16 Q2 4 16 3 Q30 3 37 9 L31 16 L37 23 Q28 29 14 29 Q3 28 1 16 Z';
const pauldron = svg(38, 32, lg('k', BLACK),
  P(pauldronShape, 'url(#k)') +
  line('M4 20 Q14 26 30 22', '#f2b84b', 1.4) + line('M5 10 Q15 5 29 7.5', '#6a6578', 1.2, 'opacity="0.8"') +
  dot(17, 15, 1.7, GEM));
const pauldronQ = svg(38, 32, lg('k', BLACK),
  P(pauldronShape, 'url(#k)') +
  shade('M1 16 Q1.5 8 7 5 Q5 15 7 27 Q3 24 1 16 Z', 0.3) +
  line('M6 21 Q16 26.5 31 22', '#f2b84b', 1.4) + line('M9 9 Q18 5 31 8', '#6a6578', 1.2, 'opacity="0.8"') +
  dot(21, 14.5, 1.7, GEM));

// ---------------------------------------------------------------- 手：白手套，袖口外翻，上面一颗青色宝石
const glove = svg(24, 20, lg('w', WHITE),
  P('M2 4 L13 3 Q21 3 21.5 8 L21.5 12 Q21 17 13 17 L2 16 Z', 'url(#w)') +
  line('M15 4 V16 M18 5 V15', '#aab4cc', 0.7) +
  P('M0 1.5 L6 3 L6 17 L0 18.5 Z', WHITE_S, 1.2) + line('M1 4 L5 4.8', '#ffffff', 0.9) +
  dot(3.2, 10, 1.2, TEAL));
const gloveQ = svg(24, 20, lg('w', WHITE),
  P('M2 4 L12 3 Q21 3 21.5 8 L21.5 12 Q21 17 12 17 L2 16 Z', 'url(#w)') +
  // 指节那一面转过来了
  P('M11.5 4 L20.5 5 L20.5 15 L11.5 16 Z', '#dfe5f2', 0.9) +
  line('M12 8 L20.5 8.3 M12 12 L20.5 11.7 M15.8 4.6 V15.4', '#aab4cc', 0.7) +
  P('M0 1.5 L6 3 L6 17 L0 18.5 Z', WHITE_S, 1.2) + line('M1 4 L5 4.8', '#ffffff', 0.9) +
  dot(3.2, 8.6, 1.2, TEAL));

// ---------------------------------------------------------------- 腿：玫红紧身裤（大腿）+ 白长靴的靴筒（小腿，靴口外翻带宝石）
const thigh = svg(40, 22, lg('r', RED),
  P('M2 3 Q20 1 38 4 L38 18 Q20 21 2 19 Z', 'url(#r)') +
  line('M6 6.5 Q20 4.5 34 7', '#ff9db5', 1.1, 'opacity="0.75"'));
const thighQ = svg(40, 22, lg('r', RED),
  P('M2 3 Q20 1 38 4 L38 18 Q20 21 2 19 Z', 'url(#r)') +
  shade('M2.6 15 Q20 17.5 38 14.6 L38 18 Q20 21 2 19 Z') +
  line('M6 5.5 Q20 3.6 34 6', '#ff9db5', 1.1, 'opacity="0.75"'));
const bootTop = svg(44, 20, lg('r', RED) + lg('w', WHITE),
  P('M2 4 L19 4.5 L19 15.5 L2 16 Z', 'url(#r)') +
  P('M17 3 L42 4.5 L42 15.5 L17 17 Z', 'url(#w)') +
  line('M22 6 L40 7', '#ffffff', 1, 'opacity="0.9"') +
  P('M14.5 1 L21 2 L21 18 L14.5 19 Z', WHITE_S, 1.2) + line('M15.5 3.5 L20 4', '#ffffff', 0.9) +
  dot(17.8, 10, 1.5, TEAL));
const bootTopQ = svg(44, 20, lg('r', RED) + lg('w', WHITE),
  P('M2 4 L19 4.5 L19 15.5 L2 16 Z', 'url(#r)') +
  P('M17 3 L42 4.5 L42 15.5 L17 17 Z', 'url(#w)') +
  shade('M17 13.2 L42 12.6 L42 15.5 L17 17 Z', 0.16) +
  line('M22 5.4 L40 6.4', '#ffffff', 1, 'opacity="0.9"') +
  P('M14.5 1 L21 2 L21 18 L14.5 19 Z', WHITE_S, 1.2) + line('M15.5 3.5 L20 4', '#ffffff', 0.9) +
  dot(17.8, 8.4, 1.5, TEAL));

// ---------------------------------------------------------------- 足：白靴
const boot = svg(30, 22, lg('w', WHITE),
  P('M4 3 L14 3 L15 10 L24 11 Q28.5 12 28 17 L4 17 Z', 'url(#w)') +
  P('M3.5 17 L28.5 17 L28.5 20.5 L3.5 20.5 Z', '#8d98b3', 1.2) +
  line('M6 5 L6 14', '#ffffff', 1.1, 'opacity="0.9"') + line('M17 12.5 Q22 12.5 26 14.5', '#aab4cc', 0.8));
const bootQ = svg(30, 22, lg('w', WHITE),
  P('M4 3 L14 3 L15 10 L21 11 Q26.5 12 26 17 L4 17 Z', 'url(#w)') +
  // 鞋头朝镜头转过来：变短变圆，鞋头整面可见
  P('M17 10.6 L21 11 Q26.5 12 26 17 L17 17 Q15.5 14 17 10.6 Z', '#f4f6fb', 1) +
  P('M3.5 17 L26.5 17 Q27 19 26.2 20.5 L3.5 20.5 Z', '#8d98b3', 1.2) +
  line('M6 5 L6 14', '#ffffff', 1.1, 'opacity="0.9"'));

// 属性和标签：火系远程法师。五件带「火」（凑齐波动、爆炎波、炎柱、陨炎弹），手是「掌」不是拳套（不走近身的升龙路线）
module.exports = {
  id: 'crimson_mage',
  name: '绯红法师',
  items: [
    { slot: 'head', name: '绯红法师·炎发', stats: { str: 0, agi: 0, end: 0, wgt: 1, mag: 4 }, tags: ['fire'], parts: [part('head', hair, hairQ, { hidesHair: true })] },
    { slot: 'torso', name: '绯红法师·短衣', stats: { str: -1, agi: 0, end: 3, wgt: 3, mag: 3 }, tags: ['fire', 'cloth'], parts: [part('torso', tunic, tunicQ), part('pelvis', hips, hipsQ)] },
    { slot: 'back', name: '绯红法师·夜幕披风', stats: { str: 0, agi: 1, end: 2, wgt: 2, mag: 3 }, tags: ['fire', 'cloth'], parts: [part('back', cape, capeQ)] },
    { slot: 'arms', name: '绯红法师·黑曜肩甲', stats: { str: 0, agi: -1, end: 2, wgt: 3, mag: 2 }, tags: ['fire'], parts: [part('upper_arm_R', pauldron, pauldronQ)] },
    { slot: 'hands', name: '绯红法师·咒文手套', stats: { str: -1, agi: 0, end: 0, wgt: 1, mag: 5 }, tags: ['fire', 'palm'], parts: [part('hand_R', glove, gloveQ)] },
    { slot: 'legs', name: '绯红法师·长靴筒', stats: { str: 0, agi: 1, end: 1, wgt: 1, mag: 2 }, tags: ['cloth'], parts: [part('thigh_R', thigh, thighQ), part('shin_R', bootTop, bootTopQ)] },
    { slot: 'feet', name: '绯红法师·白靴', stats: { str: 0, agi: 0, end: 0, wgt: 2, mag: 1 }, tags: ['kick'], parts: [part('foot_R', boot, bootQ)] },
  ],
};

// 这套后来也做成了内置装备（src/data/equipment.ts 的 cm_*）：scripts/gen-gear.cjs 直接从这里拿图，画只有一份
module.exports.art = {
  cm_hair: hair, cm_hair_q: hairQ,
  cm_tunic: tunic, cm_tunic_q: tunicQ,
  cm_hips: hips, cm_hips_q: hipsQ,
  cm_cape: cape, cm_cape_q: capeQ,
  cm_pauldron: pauldron, cm_pauldron_q: pauldronQ,
  cm_gloves: glove, cm_gloves_q: gloveQ,
  cm_thigh: thigh, cm_thigh_q: thighQ,
  cm_boottop: bootTop, cm_boottop_q: bootTopQ,
  cm_boots: boot, cm_boots_q: bootQ,
};
