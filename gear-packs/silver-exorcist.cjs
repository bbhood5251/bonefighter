// 银誓驱魔士：照着一张参考图做的整套装备（大剑角色）。
// 参考图里读出来的东西：淡金色的齐耳短发、白色紧身战衣、黑色高领上挂一圈银链、
// 两个圆鼓鼓的大银肩甲、腰下一圈叶片状的银色裙甲、身后一条白披风、白手套配银护腕、
// 银色长靴（膝盖到脚）、一把背着的宽刃大剑（金色弯钩护手、剑根一个红色小印记）。
// 这里只取配色、轮廓和这几样标志性的搭配，按游戏的画风重新画；名字和细节都是自己起的。
//
//   node .claude/skills/gear-from-art/pack.cjs gear-packs/silver-exorcist.cjs
// 内置装备 ex_*（src/data/equipment.ts）的图由 scripts/gen-gear.cjs 从这里的 art 导出。
const { svg, lg, rg, P, line, neon, dot, shade, part, O } = require('../.claude/skills/gear-from-art/pack.cjs');

const HAIR = [[0, '#fffbe0'], [0.55, '#efe6a6'], [1, '#c9b86a']];
const HAIR_D = '#b3a35a';
const WHITE = [[0, '#ffffff'], [0.6, '#e9edf4'], [1, '#b7bfcd']];
const WHITE_H = [[0, '#b7bfcd'], [0.3, '#f4f6fa'], [0.7, '#ffffff'], [1, '#c9d0dc']];
const SILVER = [[0, '#f6f8fb'], [0.42, '#bfc7d2'], [0.55, '#7c8695'], [1, '#d2d8e0']];
const SILVER_V = [[0, '#eef2f7'], [0.5, '#a3adba'], [1, '#5f6977']];
const BLACK = [[0, '#33313d'], [1, '#121117']];
const GOLD = [[0, '#fbe7a3'], [0.5, '#d8a945'], [1, '#8d6220']];
const SIGIL = '#d2283c';
const RUNE = '#9fd8ff';
const hi = (d, w = 1, o = 0.85) => line(d, '#ffffff', w, `opacity="${o}"`);

// ---------------------------------------------------------------- 头：淡金色齐耳短发（罩住头顶和后脑，脸露在外面）
const hairBody = 'M40 22 Q43 11 34 6 Q24 1 14 7 Q7 13 8 26 Q8 35 11 42 L17 40.5 L22 42 Q21 34 24 29 Q27 25 31 24 L33 27.5 L35 23 L38 26.5 Z';
const hair = svg(50, 50, lg('h', HAIR),
  P(hairBody, 'url(#h)') +
  // 鬓角垂下来的一缕
  P('M24 29 Q22 36 25 42 L27.5 41 Q26 35 27.5 29.5 Z', '#e2d68e', 1.1) +
  line('M15 12 Q22 8 30 10 M10 25 Q13 32 14 39 M17 22 Q18 31 19 39', HAIR_D, 0.9, 'opacity="0.7"') +
  hi('M17 7.5 Q24 4.5 31 7', 1.3, 0.9));
const hairQ = svg(50, 50, lg('h', HAIR),
  P(hairBody, 'url(#h)') +
  shade('M14 7 Q7 13 8 26 Q8 35 11 42 L17 40.5 Q14 30 15 20 Q15 12 14 7 Z', 0.2) +
  // 斜着看：刘海铺开，另一边的鬓角也露出来
  P('M27 10 Q37 8 43 14 L45 24 L42 21 L40 27 L37 21.5 L34 27 L31 21 L28 25 Z', '#f6efc2', 1.1) +
  P('M42 22 L46 32 L44 40 L41.5 31 Z', '#e2d68e', 1.1) +
  P('M24 29 Q22 36 25 42 L27.5 41 Q26 35 27.5 29.5 Z', '#e2d68e', 1.1) +
  line('M15 12 Q22 8 28 10 M10 25 Q13 32 14 39 M17 22 Q18 31 19 39', HAIR_D, 0.9, 'opacity="0.7"') +
  hi('M18 7.5 Q25 4.5 32 7.5', 1.3, 0.9));

// ---------------------------------------------------------------- 躯干：白色紧身战衣，黑色高领挂一圈银链，领口一枚银色菱形徽记
const suitBody = 'M8 12 Q26 7 45 12 L44 57 L9 57 Z';
const suit = svg(52, 68, lg('w', WHITE_H, 'h') + lg('k', BLACK) + lg('s', SILVER),
  P(suitBody, 'url(#w)') +
  // 胸甲的分片线和腹部的护片
  line('M14 16 Q26 13 39 16 L40 30 Q27 33 14 30', '#aab3c3', 1) +
  line('M16 37 L38 37 M16 44 L38 44', '#c3cad6', 0.9) +
  hi('M33 17 Q37 24 35 31', 1.1, 0.9) +
  // 高领
  P('M18 3 Q27 0 36 3 L37 12 Q27 10 17 12 Z', 'url(#k)', 1.2) +
  // 银链
  line('M17 12.5 Q27 15 37 12.5', '#d6dce5', 1.6) +
  [19, 23, 27, 31, 35].map((x) => `<circle cx="${x}" cy="${13 + (x === 27 ? 1.2 : x === 23 || x === 31 ? 0.9 : 0.2)}" r="1.1" fill="none" stroke="#eef2f7" stroke-width="0.7"/>`).join('') +
  P('M27 3.5 L30 7 L27 10.5 L24 7 Z', 'url(#s)', 0.9) +
  // 腰带
  P('M9 52 L44 52 L44 57.5 L9 57.5 Z', 'url(#s)', 1.2) + dot(26.5, 54.7, 1.1, RUNE));
const suitQ = svg(52, 68, lg('w', WHITE_H, 'h') + lg('k', BLACK) + lg('s', SILVER),
  P(suitBody, 'url(#w)') +
  shade('M8 12 Q12 10.6 16 10 L16.5 57 L9 57 Z', 0.16) +
  line('M19 16 Q31 13 43 16.5 L43.5 30 Q31 33 19 30', '#aab3c3', 1) +
  line('M20 37 L42 37 M20 44 L42 44', '#c3cad6', 0.9) +
  hi('M38 17 Q41.5 24 40 31', 1.1, 0.9) +
  P('M22 3 Q31 0 40 3.4 L40.5 12.4 Q31 10 21 12 Z', 'url(#k)', 1.2) +
  line('M21 12.5 Q31 15 40.5 12.8', '#d6dce5', 1.6) +
  [23, 27, 31, 35, 39].map((x) => `<circle cx="${x}" cy="${13 + (x === 31 ? 1.2 : x === 27 || x === 35 ? 0.9 : 0.2)}" r="1.1" fill="none" stroke="#eef2f7" stroke-width="0.7"/>`).join('') +
  P('M32 3.2 L35.6 7 L32 10.8 L28.4 7 Z', 'url(#s)', 0.9) +
  `<path d="M9 52 Q27 53.5 44 51.6 L44 57 Q27 59 9 57.5 Z" fill="url(#s)" stroke="${O}" stroke-width="1.2"/>` + dot(32, 55, 1.1, RUNE));

// ---------------------------------------------------------------- 胯：一圈叶片状的银色裙甲（盖住默认的裤腰）
const leaf = (x, w, h) => `M${x} 4 L${x + w} 4 L${x + w} ${h - 6} L${x + w / 2} ${h} L${x} ${h - 6} Z`;
const tasset = svg(40, 26, lg('s', SILVER_V) + lg('w', WHITE),
  P('M1 0.5 L39 0.5 L39 6 L1 6 Z', 'url(#w)', 1.1) +
  [[1, 8, 23], [8.5, 8, 25], [16, 8, 25], [23.5, 8, 25], [31, 8, 23]].map(([x, w, h]) =>
    P(leaf(x, w, h), 'url(#s)', 1.1) + line(`M${x + w / 2} 6 L${x + w / 2} ${h - 3}`, '#5a6370', 0.7)).join('') +
  hi('M3 7 L3 16 M33 7 L33 15', 0.8, 0.7));
const tassetQ = svg(40, 26, lg('s', SILVER_V) + lg('w', WHITE),
  P('M1 0.5 L39 0.5 L39 6 L1 6 Z', 'url(#w)', 1.1) +
  [[1, 6, 22], [6.5, 7, 24], [13, 8, 25], [21, 9, 25.5], [30, 9, 24]].map(([x, w, h]) =>
    P(leaf(x, w, h), 'url(#s)', 1.1) + line(`M${x + w / 2 + 0.6} 6 L${x + w / 2 + 0.6} ${h - 3}`, '#5a6370', 0.7)).join('') +
  shade('M1 0.5 L8 0.5 L7 22 L4 22 L1 16 Z', 0.22) +
  hi('M32.5 7 L32.5 16', 0.8, 0.7));

// ---------------------------------------------------------------- 后背：白披风（单独一张）+ 驱魔大剑
const capeBody = 'M27 4 Q39 1 42 8 Q40 40 37 64 Q31 70 25 67 Q19 73 13 69 Q7 72 3 68 Q10 42 27 4 Z';
const cape = svg(54, 84, lg('c', WHITE_H, 'h') + lg('s', SILVER),
  P(capeBody, 'url(#c)') +
  line('M24 18 Q16 44 12 66 M31 14 Q26 42 24 64', '#aeb6c5', 1) +
  hi('M35 10 Q37 34 34 60', 1, 0.9) +
  P('M27 3 L40 2 L41 8 L28 9 Z', 'url(#s)', 1.1));
const capeQ = svg(54, 84, lg('c', WHITE_H, 'h') + lg('s', SILVER),
  // 斜着看：披风更宽，翻出一条灰白的里子
  P('M37 64 Q40 38 42 8 Q48 13 47.5 30 Q46 52 42 66 L39 68 Z', '#cdd3de', 1.1) +
  P(capeBody, 'url(#c)') +
  line('M24 18 Q16 44 12 66 M31 14 Q26 42 24 64', '#aeb6c5', 1) +
  hi('M35 10 Q37 34 34 60', 1, 0.9) + line('M44 14 Q45.5 36 41.5 60', '#e9edf4', 0.9) +
  P('M27 3 L40 2 L41 8 L28 9 Z', 'url(#s)', 1.1));

// 大剑：和背负大剑一样的画布（22×100，剑柄在上、剑尖朝下），挂点也一样，拔剑的招式能直接拿到手上
const swordBlade = 'M4.5 24 L17.5 24 L17.5 88 L11 99 L4.5 88 Z';
const swordHilt =
  // 金色护手，一侧带往上弯的钩
  P('M0.5 18.5 L21.5 18.5 L21.5 24 L0.5 24 Z', 'url(#g)', 1.2) +
  P('M17.5 18.5 L20 11 L22 12 L21.5 18.5 Z', 'url(#g)', 1) +
  P('M8 5 L14 5 L14 18.5 L8 18.5 Z', '#24232c', 1.2) +
  line('M8 8 L14 10 M8 12 L14 14 M8 16 L14 18', '#4b4a58', 0.9) +
  `<circle cx="11" cy="4.5" r="3.6" fill="url(#g)" stroke="${O}" stroke-width="1.2"/>`;
const sword = svg(22, 100, lg('b', [[0, '#f4f7fb'], [0.48, '#b4bfcc'], [0.52, '#6a7584'], [1, '#353b45']], 'h') + lg('g', GOLD),
  P(swordBlade, 'url(#b)', 1.4) +
  // 中间的血槽和一道淡蓝的符文光
  line('M11 27 L11 86', '#4d5663', 1.1) + neon('M11 30 L11 80', RUNE, '#ffffff', 0.5) +
  hi('M7 28 L7 84', 0.8, 0.6) +
  // 剑根的红色小印记
  `<circle cx="11" cy="31" r="2.4" fill="#f2f4f8" stroke="${SIGIL}" stroke-width="1.1"/>` + line('M11 29 L11 33', SIGIL, 0.9) +
  swordHilt);
const swordQ = svg(22, 100, lg('b', [[0, '#f4f7fb'], [0.34, '#cad3de'], [0.4, '#86919f'], [1, '#353b45']], 'h') + lg('g', GOLD),
  P('M5 24 L17.5 24 L17.5 88 L11.3 99 L5 88 Z', 'url(#b)', 1.4) +
  line('M9.6 26 L9.6 89', '#f7f9fc', 0.8, 'opacity="0.75"') +
  line('M12 27 L12 86', '#4d5663', 1.1) + neon('M12 30 L12 80', RUNE, '#ffffff', 0.5) +
  `<circle cx="12" cy="31" r="2.4" fill="#f2f4f8" stroke="${SIGIL}" stroke-width="1.1"/>` + line('M12 29 L12 33', SIGIL, 0.9) +
  swordHilt + shade('M0.5 21.6 L21.5 21.6 L21.5 24 L0.5 24 Z', 0.3));

// ---------------------------------------------------------------- 手臂：圆鼓鼓的两层大银肩甲
const domeShape = 'M2 16 Q2 2 17 2 Q31 2.5 36 11 Q33 16 36 22 Q31 30 16 30 Q2 30 2 16 Z';
const pauldron = svg(38, 32, rg('r', [[0, '#ffffff'], [0.45, '#c9d0da'], [1, '#6e7887']]) + lg('s', SILVER),
  P(domeShape, 'url(#r)') +
  // 下面一层的护片
  P('M22 8 Q33 9 37 16 Q33 23 22 26 Q26 17 22 8 Z', 'url(#s)', 1.1) +
  line('M5 22 Q14 27.5 27 25', '#5f6977', 1) +
  hi('M7 9 Q12 5 19 5', 1.4, 0.95));
const pauldronQ = svg(38, 32, rg('r', [[0, '#ffffff'], [0.45, '#c9d0da'], [1, '#6e7887']]) + lg('s', SILVER),
  P(domeShape, 'url(#r)') +
  shade('M2 16 Q2 7 8 4 Q5.5 16 8 28.5 Q2 25 2 16 Z', 0.28) +
  P('M23.5 7.5 Q34 9 37.5 16 Q34 23.5 23.5 26.5 Q28 17 23.5 7.5 Z', 'url(#s)', 1.1) +
  line('M7 22.5 Q16 27.5 29 25', '#5f6977', 1) +
  hi('M10 8.5 Q15 5 22 5.5', 1.4, 0.95));

// ---------------------------------------------------------------- 手：白手套，手腕一圈银护腕
const glove = svg(24, 20, lg('w', WHITE) + lg('s', SILVER_V),
  P('M5 4 L14 3 Q21 3 21.5 8 L21.5 12 Q21 17 14 17 L5 16 Z', 'url(#w)') +
  line('M15 4 V16 M18 5 V15', '#aeb6c5', 0.7) +
  P('M0 1 L8 2.5 L8 17.5 L0 19 Z', 'url(#s)', 1.2) + hi('M1.2 3.5 L6.8 4.4', 0.9) + line('M4 2 L4 18', '#5f6977', 0.6));
const gloveQ = svg(24, 20, lg('w', WHITE) + lg('s', SILVER_V),
  P('M5 4 L13 3 Q21 3 21.5 8 L21.5 12 Q21 17 13 17 L5 16 Z', 'url(#w)') +
  P('M12 4 L20.5 5 L20.5 15 L12 16 Z', '#eef1f6', 0.9) +
  line('M12.5 8 L20.5 8.3 M12.5 12 L20.5 11.7 M16.2 4.6 V15.4', '#aeb6c5', 0.7) +
  P('M0 1 L8 2.5 L8 17.5 L0 19 Z', 'url(#s)', 1.2) + hi('M1.2 3.5 L6.8 4.4', 0.9) + line('M5 2.3 L5 17.8', '#5f6977', 0.6));

// ---------------------------------------------------------------- 腿：白色紧身裤（大腿）+ 银色长靴筒（膝盖到脚踝，带护膝）
const thigh = svg(40, 22, lg('w', WHITE),
  P('M2 3 Q20 1 38 4 L38 18 Q20 21 2 19 Z', 'url(#w)') +
  hi('M6 6.5 Q20 4.5 34 7', 1.1, 0.9) + line('M5 16 Q20 18 35 15.5', '#b7bfcd', 0.9));
const thighQ = svg(40, 22, lg('w', WHITE),
  P('M2 3 Q20 1 38 4 L38 18 Q20 21 2 19 Z', 'url(#w)') +
  shade('M2.6 15 Q20 17.5 38 14.6 L38 18 Q20 21 2 19 Z', 0.15) +
  hi('M6 5.5 Q20 3.6 34 6', 1.1, 0.9));
const greave = svg(44, 20, lg('s', SILVER_V) + rg('k', [[0, '#ffffff'], [0.5, '#c4ccd6'], [1, '#6e7887']]),
  P('M8 3 L42 4.5 L42 15.5 L8 17 Z', 'url(#s)') +
  hi('M13 6 L40 6.8', 1, 0.9) + line('M13 14 L40 13.4', '#4d5663', 0.8) +
  P('M1 2 Q9 -0.5 13 3 L13 17 Q9 20.5 1 18 Q-0.5 10 1 2 Z', 'url(#k)', 1.2));
const greaveQ = svg(44, 20, lg('s', SILVER_V) + rg('k', [[0, '#ffffff'], [0.5, '#c4ccd6'], [1, '#6e7887']]),
  P('M8 3 L42 4.5 L42 15.5 L8 17 Z', 'url(#s)') +
  shade('M8 13.4 L42 12.8 L42 15.5 L8 17 Z', 0.2) +
  hi('M13 5.2 L40 6', 1, 0.9) +
  // 护膝转过来一点，显得更大
  P('M0.5 1 Q10 -1.5 14.5 3 L14.5 17 Q10 21.5 0.5 19 Q-1 10 0.5 1 Z', 'url(#k)', 1.2));

// ---------------------------------------------------------------- 足：银色战靴
const boot = svg(30, 22, lg('s', SILVER_V),
  P('M4 3 L14 3 L15 10 L24 11 Q28.5 12 28 17 L4 17 Z', 'url(#s)') +
  P('M3.5 17 L28.5 17 L28.5 20.5 L3.5 20.5 Z', '#4a525e', 1.2) +
  hi('M6 5 L6 14', 1.1, 0.9) + line('M16 12.5 Q22 12.5 26 14.5', '#5f6977', 0.8));
const bootQ = svg(30, 22, lg('s', SILVER_V),
  P('M4 3 L14 3 L15 10 L21 11 Q26.5 12 26 17 L4 17 Z', 'url(#s)') +
  P('M16.5 10.6 L21 11 Q26.5 12 26 17 L16.5 17 Q15 14 16.5 10.6 Z', '#dfe4eb', 1) +
  P('M3.5 17 L26.5 17 Q27 19 26.2 20.5 L3.5 20.5 Z', '#4a525e', 1.2) +
  hi('M6 5 L6 14', 1.1, 0.9));

// 属性和标签：高力高敏的大剑士。躯干、肩甲、大剑带「重型」（凑齐霸体、抱摔、铁山靠、铁山崩、碎岳投），
// 但每件都轻，敏捷不掉；大剑带「利刃」解锁大剑系的招。手不给拳套：623P 留给大剑的升龙斩
module.exports = {
  id: 'silver_exorcist',
  name: '银誓驱魔士',
  items: [
    { slot: 'head', name: '驱魔士·淡金短发', stats: { str: 1, agi: 2, end: 0, wgt: 1 }, tags: [], parts: [part('head', hair, hairQ, { hidesHair: true })] },
    { slot: 'torso', name: '驱魔士·白战衣', stats: { str: 2, agi: 1, end: 5, wgt: 5 }, tags: ['metal', 'heavy'], parts: [part('torso', suit, suitQ), part('pelvis', tasset, tassetQ)] },
    {
      slot: 'back', name: '驱魔大剑', stats: { str: 5, agi: 0, end: 0, wgt: 7 }, tags: ['metal', 'heavy', 'blade'],
      parts: [part('back', cape, capeQ), part('back', sword, swordQ, { pivot: [11, 50], rotation: -118, offset: [-4, 16] })],
    },
    { slot: 'arms', name: '驱魔士·银肩甲', stats: { str: 1, agi: 1, end: 3, wgt: 4 }, tags: ['metal', 'heavy'], parts: [part('upper_arm_R', pauldron, pauldronQ)] },
    { slot: 'hands', name: '驱魔士·银腕手套', stats: { str: 2, agi: 2, end: 0, wgt: 1 }, tags: ['metal'], parts: [part('hand_R', glove, gloveQ)] },
    { slot: 'legs', name: '驱魔士·银靴筒', stats: { str: 0, agi: 3, end: 1, wgt: 2 }, tags: ['metal'], parts: [part('thigh_R', thigh, thighQ), part('shin_R', greave, greaveQ)] },
    { slot: 'feet', name: '驱魔士·银战靴', stats: { str: 1, agi: 3, end: 0, wgt: 2 }, tags: ['metal', 'kick'], parts: [part('foot_R', boot, bootQ)] },
  ],
};

// 内置装备 ex_*（src/data/equipment.ts）：scripts/gen-gear.cjs 直接从这里拿图，画只有一份
module.exports.art = {
  ex_hair: hair, ex_hair_q: hairQ,
  ex_suit: suit, ex_suit_q: suitQ,
  ex_tasset: tasset, ex_tasset_q: tassetQ,
  ex_cape: cape, ex_cape_q: capeQ,
  ex_sword: sword, ex_sword_q: swordQ,
  ex_pauldron: pauldron, ex_pauldron_q: pauldronQ,
  ex_gloves: glove, ex_gloves_q: gloveQ,
  ex_thigh: thigh, ex_thigh_q: thighQ,
  ex_greave: greave, ex_greave_q: greaveQ,
  ex_boots: boot, ex_boots_q: bootQ,
};
