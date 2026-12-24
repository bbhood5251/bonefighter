// 九套套装的身体外观、发型、表情和立绘。全是原创设计：每套一份配置（肤色、衣服、脸上的特征、发型、立绘的底色），
// 用同一套画法生成。装备照旧盖在上面。
//
// 身体一律按标准身材画：游戏里躯体和装备一样跟着体型收细（女性体型四肢细、收腰），所以配哪种体型都对得上。
// 男女老少的差别在脸上（头是单独的一件「脸」，可以和别的躯体、体型随便搭）。
// 画布和挂点跟同一个骨骼的装备一致（头 50×50 挂点 25,38；躯干 52×68 挂点 26,56 ……），
// 大腿、小腿要盖住整根骨骼（40 像素），所以画布比装备的长：大腿 50×24 挂点 6,12，小腿 50×20 挂点 5,10。
// 发型的画布各自定（HAIRS 里写着大小和挂点，挂点 = 脖子根）。四肢的图上面那一边是身体的正面。
// 内置外观 <前缀>_body / 发型 <前缀>_hair（src/data/equipment.ts）的图由 scripts/gen-gear.cjs 调 build() 导出。
const { lg, P, line, shade, O } = require('../.claude/skills/gear-from-art/pack.cjs');

const svg = (w, h, defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>\n`;
const FLAME = [[0, '#fff3a8'], [0.35, '#ffb347'], [0.7, '#ff5a1f'], [1, '#b3180f']];
const WRAP = '#eadfc4';
const WRAP_D = '#b3a584';
const wrapLines = (list, c = WRAP_D) => list.map((d) => line(d, c, 0.8)).join('');
const dark = (hex, k = 0.62) => {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.round(v * k).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
};

// ---------------------------------------------------------------- 九套的配置
// skin: [亮, 中, 暗]；muscle: 肌肉线；top: 上身（bare 赤膊 / tank 背心 / suit 紧身衣）；sleeve: none / long；
// hand: wrap 缠绷带 / bare / 手套的颜色；shin: wraps 缠绷带 / plain / hem 带一圈花边；foot: wrap / 鞋的颜色
const CHARS = {
  // 炎拳：晒黑的武者，赤膊缠腰布，暗红练功裤配火纹裤脚，脸颊一道火纹
  fl: {
    skin: ['#e2a878', '#c98a5e', '#a2683f'], muscle: '#8a5330', eye: '#ff8a1f', brow: '#5a240c',
    top: 'bare', sash: true, scar: true, sleeve: 'none', band: '#e2491c', hand: 'wrap',
    pants: '#6a1d16', trim: '#e2491c', belt: '#2a1a16', buckle: '#f2c14e', tail: '#e2491c', shin: 'hem', foot: 'wrap',
    mark: (q) => P(q ? 'M21.5 29.5 Q23.7 26 23.1 31 Q24.9 29.8 24.1 33.8 Q21.3 33.2 21.5 29.5 Z' : 'M27 29.5 Q29.2 26 28.6 31 Q30.4 29.8 29.6 33.8 Q26.8 33.2 27 29.5 Z', '#e2491c', 0.6),
    art: { bg: ['#1a0806', '#4a120a', '#a8300c'], aura: ['#ffb347', '#b3180f'], head: ['crown_flame_q', 22, 40], torso: ['robe_flame_q', 26, 56] },
  },
  // 疾风忍者：瘦，一身墨青紧身衣，下半张脸蒙着面罩，青绿色的眼睛
  nj: {
    skin: ['#e6c3a2', '#cfa482', '#a67c5c'], muscle: '#8a6244', eye: '#28f0b4', brow: '#15181e',
    top: 'suit', suit: '#1f3a40', seam: '#28f0b4', sleeve: 'long', hand: '#131c20',
    pants: '#18242b', trim: '#28f0b4', belt: '#0e1518', buckle: '#28f0b4', shin: 'wraps', wrap: '#33474e', foot: '#131c20',
    mask: '#16232a',
    art: { bg: ['#04100f', '#0c2a2a', '#16504a'], aura: ['#28f0b4', '#0c3a36'], head: ['hood_ninja_q', 26, 36] },
  },
  // 重装：大块头，赤着两条粗胳膊，灰背心，络腮胡，眉骨一道疤
  jg: {
    skin: ['#e0a384', '#c48466', '#99604a'], muscle: '#7d4a36', eye: '#ffb21f', brow: '#4a3a2c',
    top: 'tank', suit: '#4a4f57', scar: true, sleeve: 'none', band: '#33373d', hand: 'wrap',
    pants: '#3d4136', trim: '#6b6f5a', belt: '#1c1a17', buckle: '#8f969e', shin: 'plain', foot: '#26221e',
    mark: (q) => line(q ? 'M26 18.4 L29 22.6' : 'M31.6 18.2 L34.4 22.4', '#f1c6ac', 1.2),
    over: (q) => P(q ? 'M22 38.4 Q31 42.6 38.4 37 L39.7 30.6 L36 33.6 Q31 36 25 33.6 Z' : 'M24 38.5 Q30 41.4 36 38 Q39.5 35.5 39.4 31.4 L36.4 33.4 Q31 35.6 25.4 34 Z', '#6b5a48', 1),
    art: { bg: ['#0b0b0d', '#25272c', '#5a4a34'], aura: ['#ffb21f', '#3a2c16'], head: ['helm_iron_q', 26, 38], torso: ['chest_iron_q', 24, 56] },
  },
  // 盾卫：深肤色的老兵，蓝色军服，花白的短发和胡子
  bw: {
    skin: ['#a8795c', '#8a5d43', '#66432f'], muscle: '#55372a', eye: '#6fb7ff', brow: '#d8d2c4',
    top: 'suit', suit: '#2f4a6b', seam: '#6fb7ff', sleeve: 'long', hand: '#1c2a3d',
    pants: '#2a3340', trim: '#6fb7ff', belt: '#141a22', buckle: '#c2cbd5', shin: 'plain', foot: '#161b22',
    over: (q) => P(q ? 'M29.4 31 Q33.6 29.4 37.8 31 Q33.6 33.2 29.4 31 Z' : 'M34.6 30.4 Q38 29.6 40 31 Q38 32.8 34.6 31.8 Z', '#e8e4da', 0.8),
    art: { bg: ['#060a12', '#14243a', '#2f4a6b'], aura: ['#6fb7ff', '#16263c'], head: ['helm_iron_q', 26, 38], torso: ['chest_iron_q', 24, 56] },
  },
  // 钢誓动力甲：驾驶员，剃光头，墨绿的内衬服，脸上一道条码纹
  pa: {
    skin: ['#ecc9ae', '#d4a98c', '#ab8268'], muscle: '#8a644c', eye: '#9dff3a', brow: '#2b2b33',
    top: 'suit', suit: '#2c3a2a', seam: '#9dff3a', sleeve: 'long', hand: '#1a2218',
    pants: '#252f24', trim: '#9dff3a', belt: '#141a13', buckle: '#b08d3c', shin: 'plain', foot: '#161c15',
    mark: (q) => line(q ? 'M21.6 28 V33 M23.2 28 V33 M25.4 28 V33' : 'M26.4 28 V33 M28 28 V33 M30.2 28 V33', '#2b2b33', 0.8),
    art: { bg: ['#060a05', '#18261a', '#3d4a38'], aura: ['#9dff3a', '#1c2c16'], head: ['pa_helm_q', 20, 39], torso: ['pa_chest_q', 27, 58] },
  },
  // 铁舞竞速：纤细的女选手，紫黑的竞速服，品红的灯线
  mb: {
    female: true,
    skin: ['#f6d6c2', '#e2b8a0', '#b98c76'], muscle: '#a67a66', eye: '#ff4fd8', brow: '#7a1f66',
    top: 'suit', suit: '#2a2440', seam: '#ff4fd8', sleeve: 'long', hand: '#1a1630',
    pants: '#1d1a2e', trim: '#ff4fd8', belt: '#120f20', buckle: '#ff4fd8', shin: 'plain', foot: '#151226',
    mark: (q) => line(q ? 'M22 30.4 H26' : 'M27 30.4 H31', '#ff4fd8', 1),
    art: { bg: ['#0a0614', '#241a3c', '#5a1f66'], aura: ['#ff4fd8', '#2a1440'], head: ['mb_visor_q', 20, 36], torso: ['mb_suit_q', 25, 58] },
  },
  // 血爪：苍白的野兽，赤膊，身上几道血红的爪痕纹身，白色长发
  bl: {
    skin: ['#d9cdc6', '#b9a39a', '#8a7770'], muscle: '#6e5c56', eye: '#ff2a4a', brow: '#d9d9d9',
    top: 'bare', claw: '#c41f3a', sleeve: 'none', band: '#3a1018', hand: 'bare',
    pants: '#2a1217', trim: '#c41f3a', belt: '#14090c', buckle: '#c41f3a', tail: '#c41f3a', shin: 'wraps', wrap: '#4a2028', foot: 'wrap',
    mark: (q) => line(q ? 'M28.4 26.4 L28 30.4 M36.4 26.4 L36.8 30' : 'M33.6 26.6 L33 30.6', '#c41f3a', 1.2),
    art: { bg: ['#0a0406', '#2a0c14', '#6a1424'], aura: ['#ff2a4a', '#2a0810'], head: ['mask_oni_q', 22, 36], torso: ['robe_blood_q', 26, 56] },
  },
  // 银誓驱魔士：白皙的女剑士，黑色高领内衬，蓝眼睛（头发是她的头部装备）
  ex: {
    female: true,
    skin: ['#fbe3d4', '#e8c4ad', '#c09a84'], muscle: '#b08a76', eye: '#6fb7ff', brow: '#b3a35a',
    top: 'suit', suit: '#2a2a34', seam: '#c8d1dc', sleeve: 'long', hand: '#e8e8ee',
    pants: '#3a3f52', trim: '#c8d1dc', belt: '#1c1c24', buckle: '#d8a945', shin: 'plain', foot: '#2a2a34',
    art: { bg: ['#0a0e16', '#26324a', '#8fa6c4'], aura: ['#dfe9ff', '#2a3a58'], head: ['ex_hair_q', 25, 38], torso: ['ex_suit_q', 26, 56] },
  },
  // 绯红法师：暖肤色的女法师，深红的贴身短衣，琥珀色的眼睛（头发是她的头部装备）
  cm: {
    female: true,
    skin: ['#f8dcc6', '#e6c0a8', '#be957e'], muscle: '#ad8670', eye: '#ffb21f', brow: '#8a1a2a',
    top: 'suit', suit: '#4a1220', seam: '#ff5a1f', sleeve: 'none', band: '#ff5a1f', hand: 'bare',
    pants: '#2a1a22', trim: '#ff5a1f', belt: '#160c12', buckle: '#f2c14e', shin: 'plain', foot: '#1c1218',
    art: { bg: ['#12040a', '#3a0c1a', '#a8301c'], aura: ['#ff7a3a', '#3a0c14'], head: ['cm_hair_q', 25, 38], torso: ['cm_tunic_q', 26, 56] },
  },
  // 混元太极：清瘦的年轻拳手，黑色练功服、白色灯笼裤，空着手（推掌），头顶挽一个发髻，眉眼平静
  hy: {
    skin: ['#efcfb2', '#d9b092', '#b08668'], muscle: '#94694c', eye: '#3b2a1e', brow: '#1c1a18',
    top: 'suit', suit: '#2a2c33', seam: '#d8d2c4', sleeve: 'long', hand: 'bare',
    pants: '#ece6da', trim: '#2a2c33', belt: '#1c1a18', buckle: '#d8d2c4', shin: 'plain', foot: '#1c1a18',
    art: { bg: ['#08080a', '#22232a', '#6b6a66'], aura: ['#f4f1ea', '#2a2a30'] },
  },
  // 苍星枪手：二游式的少女枪手。白皙，大眼睛，藏青紧身衣露肩，短裤配过膝袜（中间露一截腿）
  gs: {
    female: true, anime: true,
    skin: ['#fde9dc', '#f4d8c6', '#cfa890'], muscle: '#c79f8a', eye: '#3ad0ff', brow: '#8fa3c4',
    top: 'suit', suit: '#1c2233', seam: '#3ad0ff', sleeve: 'none', band: '#3ad0ff', hand: 'bare',
    pants: '#1c2233', trim: '#3ad0ff', belt: '#e4e9f2', buckle: '#ffb21f', shin: 'plain', foot: '#e4e9f2',
    legs: 'zettai', sock: '#1c2233',
    mark: (q) => (q ? '<ellipse cx="25.6" cy="29.4" rx="2.2" ry="1.1" fill="#ff8fa3" opacity="0.5"/><ellipse cx="37.4" cy="29.4" rx="1.6" ry="1" fill="#ff8fa3" opacity="0.5"/>' : '<ellipse cx="31.6" cy="29.2" rx="2.2" ry="1.1" fill="#ff8fa3" opacity="0.5"/>'),
    art: { bg: ['#060a16', '#16284a', '#3a78b8'], aura: ['#3ad0ff', '#10224a'], head: ['gs_headset_q', 25, 38], torso: ['gs_jacket_q', 26, 56] },
  },
};

// ---------------------------------------------------------------- 发型（没有的：头发是头部装备，或者剃了光头）
// size / pivot：画布和挂点（脖子根）。头骨在挂点上方 0~29.5、左右各 14 的范围里，脸朝右
const HAIRS = {
  fl: {
    size: [64, 64], pivot: [32, 52], sway: 0.3, defs: lg('fh', FLAME),
    side: (q) => {
      const d = 'M45 34 Q47 26 42 22 L46 12 L38 18 L37 5 L30 16 L25 3 L22 17 L14 8 L15 22 L6 20 L12 30 L5 36 L14 38 Q15 44 19 47 L21 40 Q22 33 28 30 Q36 28 41 31 Z';
      return P(d, 'url(#fh)', 1.5) + `<path d="M37 22 L36 12 L30.6 21 L26 10.6 L24.4 22 L17.6 15.6 L19.6 27 Q27 23 37 25 Z" fill="#fff3a8" opacity="0.7"/>` +
        (q ? P('M36 30 L44 24 L48 30 L44.6 30.6 L46 37 L41 32.6 Z', '#ff8a2a', 1.1) + shade('M5 36 L12 30 L6 20 L15 22 L14.4 14 Q11 28 16 44 Q14.4 41 14 38 Z', 0.18) : line('M13 33 Q16 39 18.6 43', '#b3180f', 0.9, 'opacity="0.7"'));
    },
  },
  // 忍者：黑色的短刺头（戴着头巾时看不见）
  nj: {
    size: [64, 64], pivot: [32, 52], sway: 0.15, defs: '',
    side: (q) => P('M45 33 Q47 25 41 21 L43 15 L37 19 L34 12 L30 18 L25 13 L23 20 L17 18 L18 25 L13 27 L16 33 Q15 41 19 46 L21 39 Q23 32 29 30 Q36 28 41 31 Z', '#1a1f2b', 1.4) +
      line('M24 18 L26 24 M31 16.6 L32 23 M37 20 L37 25', '#28f0b4', 0.8, 'opacity="0.6"') + (q ? P('M37 29.6 L44 26 L45.6 33 L42 31.4 Z', '#1a1f2b', 1) : ''),
  },
  // 重装：贴头皮的寸头
  jg: {
    size: [64, 64], pivot: [32, 52], sway: 0, defs: '',
    side: (q) => P('M45 33 Q46 24 38 21.4 Q28 19.4 20 24 Q15 29 16 37 L19 38 Q20 31 27 29 Q36 27.5 42 31 Z', '#6b5a48', 1.3) + (q ? shade('M16 37 Q15 29 20 24 Q19 30 19 38 Z', 0.25) : ''),
  },
  // 盾卫：往后梳的花白短发
  bw: {
    size: [64, 64], pivot: [32, 52], sway: 0, defs: '',
    side: (q) => P('M45 33 Q47 24 39 20.4 Q28 17.4 19 22.4 Q12 28 13 38 L16 44 L19 40 Q20 32 27 29.5 Q36 28 42 31 Z', '#e8e4da', 1.3) +
      line('M22 23 Q30 20.6 40 24 M18 28 Q17 33 18 38', '#b9b4a6', 0.9) + (q ? shade('M13 38 Q12 28 19 22.4 Q16 32 16 44 Z', 0.2) : ''),
  },
  // 铁舞：品红的齐颈短发（戴着护目盔时看不见）
  mb: {
    size: [64, 64], pivot: [32, 52], sway: 0.25, defs: '',
    side: (q) => P('M46 34 Q48 23 39 19.4 Q27 16.4 18 22 Q11 28 12 40 Q12.5 48 16 53 L21 51 Q19.5 43 21 38 Q23 32 29 30 Q37 28.5 42 32 L44 40 L46.5 38 Z', '#ff4fd8', 1.4) +
      line('M22 22.6 Q30 20 40 23.6 M16 30 Q14.6 40 17.4 49', '#ffb0ee', 0.9) + (q ? shade('M12 40 Q11 28 18 22 Q15 34 16.6 52 Q12.6 48 12 40 Z', 0.2) : ''),
  },
  // 混元太极：往后梳的黑发，头顶挽一个发髻，系一根白发带
  hy: {
    size: [64, 64], pivot: [32, 52], sway: 0, defs: '',
    side: (q) => P('M45 33 Q47 24 39 20.4 Q28 17.4 19 22.4 Q13 28 14 37 L17 41 L19.4 38 Q20 32 27 29.5 Q36 28 42 31 Z', '#1c1a18', 1.3) +
      line('M22 23 Q30 20.6 40 24 M18 28 Q17 33 18 38', '#3a3734', 0.9) +
      P('M24 17.6 Q23.6 10 30 9.6 Q36.4 9.6 36.4 16 Q36.2 20.4 30 20.8 Q24.4 20.8 24 17.6 Z', '#1c1a18', 1.2) +
      line('M27 12.6 Q30 11 33.6 12.8', '#4a4642', 0.8) +
      line('M24.6 19.6 Q30 22.2 35.8 19.4', '#e8e4da', 1.2) +
      (q ? shade('M14 37 Q13 28 19 22.4 Q16.6 31 17 41 Z', 0.2) : ''),
  },
  // 血爪：披到背后的白色长发（画布往下加长，飘的是垂下来的那一截）
  bl: {
    size: [64, 92], pivot: [44, 36], sway: 0.5, defs: '',
    side: (q) => P('M57 17 Q59 7 50 3.6 Q38 0.6 29 6 Q21 12 21 24 Q20 40 14 56 Q11 68 5 80 L14 75 L14 88 L22 76 L25 86 Q30 66 31 46 Q32 30 33 23 Q35 16 41 14 Q49 12.5 54 15 Z', '#f2f2f2', 1.4) +
      line('M27 12 Q24 30 20 56 Q17 68 13 76 M33 9 Q29 30 27 56 Q26 68 22 76', '#b9b9b9', 0.9) +
      (q ? P('M49 14 L56 10 L58 18 L54 16.6 Z', '#f2f2f2', 1) + shade('M21 24 Q21 12 29 6 Q25 22 22 44 Q19 62 12 77 L5 80 Q11 68 14 56 Q20 40 21 24 Z', 0.16) : ''),
  },
  // 苍星：银白渐变到天蓝的高马尾，齐眉的刘海、鬓发、一根呆毛，系一个蓝色蝴蝶结（画布往上往下都加长）
  gs: {
    size: [64, 102], pivot: [44, 44], sway: 0.5, defs: lg('gh', [[0, '#f6f9fd'], [0.5, '#d3dcec'], [0.8, '#7fd6f5'], [1, '#2aa8e8']]),
    side: (q) => '<g transform="translate(0 8)">' +
      P('M31 7 Q22 1 14 8 Q6 17 8 34 Q10 50 6 66 Q4 76 1 84 L9 80 L10 91 L17 80 Q23 62 22 44 Q21 28 26 20 Q30 14 31 7 Z', 'url(#gh)', 1.4) +
      line('M22 8 Q12 18 14 36 Q16 52 12 68 Q10 76 8 82 M26 14 Q18 26 19 44 Q20 60 16 76', '#9fb0c8', 0.9) +
      P('M57.5 17 Q59 7 50 3.6 Q38 0.6 29 6 Q22 11 22.5 22 Q23 29 26 34 L28.5 28 Q30 22 33 19 L35 16.5 Q37 26 39.5 39 L42 30 Q43 22 42.5 15.5 L46 20.6 L48 14.5 L51.5 19 L53.5 14.5 L56 19.5 Z', 'url(#gh)', 1.4) +
      line('M30 9 Q40 4 52 8', '#ffffff', 1.1, 'opacity="0.9"') + line('M27 14 Q25 22 27.6 30 M37.4 19 Q38.6 28 39.6 35', '#9fb0c8', 0.8) +
      P('M44 4.6 Q44 -3.6 52 -5.2 Q47.6 -1.6 48 4.2 Z', '#f6f9fd', 1.1) +
      P('M26.4 2.4 L30.6 7 L26.4 11.4 Z', '#3ad0ff', 1) + P('M34.8 2.4 L30.6 7 L34.8 11.4 Z', '#3ad0ff', 1) + `<circle cx="30.6" cy="7" r="1.5" fill="#e9fbff" stroke="${O}" stroke-width="0.8"/>` +
      line('M43.6 8.4 L46.6 11.4 M46.6 8.4 L43.6 11.4', '#3ad0ff', 1.3) +
      (q ? P('M54.5 15 L58.5 16.5 Q59.6 26 58 35 L56 27 Z', 'url(#gh)', 1.1) + shade('M22.5 22 Q22 11 29 6 Q25.6 16 27 30 L26 34 Q23 29 22.5 22 Z', 0.16) : '') +
      '</g>',
  },
};

// ---------------------------------------------------------------- 头（带一截脖子）
const SKULL = 'M11 23 Q10 9 25 8.5 Q38 8.5 39 20 L39.5 24 L41.6 27.6 L39.3 28.6 L39.4 31 Q39.5 36 33 38.5 L24 38.5 Q12 36 11 23 Z';
const SKULL_Q = 'M11 23 Q10 9 25 8.5 Q38.5 8.5 39.6 21 L39.8 29 Q39 36.5 32 38.6 L23 38.6 Q12 36 11 23 Z';
const MOUTH = '#5a1410';

function headParts(c) {
  const [, , skinD] = c.skin;
  const neck = P('M20.5 33 L30.5 34.5 L31 45.5 L20 45.5 Z', c.sleeve === 'long' || c.top === 'suit' ? c.suit : skinD, 1.4);
  const animeEye = (x, y, rx, ry) =>
    `<ellipse cx="${x}" cy="${y + 0.5}" rx="${rx + 0.4}" ry="${ry * 1.6}" fill="#fff" stroke="${O}" stroke-width="0.8"/>` +
    `<ellipse cx="${x + rx * 0.3}" cy="${y + 0.7}" rx="${rx * 0.72}" ry="${ry * 1.35}" fill="${c.eye}"/><ellipse cx="${x + rx * 0.3}" cy="${y + 0.1}" rx="${rx * 0.72}" ry="${ry * 0.75}" fill="${dark(c.eye, 0.5)}" opacity="0.75"/>` +
    `<ellipse cx="${x + rx * 0.3}" cy="${y + 0.8}" rx="${rx * 0.3}" ry="${ry * 0.6}" fill="${O}"/><circle cx="${x - rx * 0.1}" cy="${y - ry * 0.5}" r="0.75" fill="#fff"/>` +
    line(`M${x - rx - 0.8} ${y - ry * 1.05 + 0.5} Q${x} ${y - ry * 1.9 + 0.5} ${x + rx + 0.9} ${y - ry * 1.0 + 0.5}`, O, 1.3);
  const eye = (x, y, rx = 2.6, ry = 1.9) => c.anime ? animeEye(x, y, rx, ry) :
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${O}" stroke-width="0.8"/>` +
    `<circle cx="${x + rx * 0.3}" cy="${y}" r="${Math.min(ry, 1.3)}" fill="${c.eye}"/><circle cx="${x + rx * 0.3}" cy="${y}" r="0.6" fill="${O}"/>`;
  const brow = (d) => (c.anime ? `<g transform="translate(0 -2.4)">${line(d, c.brow, 1.1)}</g>` : line(d, c.brow, 1.9));
  const lash = c.female && !c.anime ? line('M31.2 22.2 L36.8 21.8', O, 1) : '';
  const m = (s) => (c.mask ? '' : s);
  const faces = {
    idle: eye(34, 23.6) + lash + brow('M30.5 20.2 L37.6 19.4') + m(line('M34.6 32.4 L38.8 32', O, 1.1)),
    attack: eye(34, 23.8, 2.6, 1.4) + brow('M30.4 18.6 L37.8 21') +
      m(P('M34 30.8 L39.2 30 L38.8 34.8 Q36 35.8 34.4 34 Z', MOUTH, 0.9) + line('M35 31.3 L38.5 30.8', '#fff', 1)),
    hurt: line('M32 21.8 L35.6 23.8 L32 25.6', O, 1.2) + brow('M30.5 20.6 L37 18.2') +
      m(P('M34 31.1 L39 30.7 L38.8 33.5 L34.2 33.9 Z', '#fff', 0.8) + line('M36.5 31 V33.7', O, 0.7)),
    down: line('M32 21.8 L36 25.4 M36 21.8 L32 25.4', O, 1.2) + brow('M30.5 19.6 L37.4 19.6') +
      m(`<ellipse cx="37" cy="32.6" rx="1.6" ry="2.1" fill="${MOUTH}" stroke="${O}" stroke-width="0.8"/>`),
    win: line('M31.4 24.4 Q34 21 36.6 24.4', O, 1.3) + brow('M30.5 19 Q34 17.4 37.6 18.8') +
      m(P('M33.4 30.8 Q37 31.6 39.3 30.1 Q39.6 34.8 36 35.2 Q33.9 34.8 33.4 30.8 Z', '#fff', 0.9)),
  };
  const mask = (q) => (c.mask ? P(q ? 'M14.6 30 Q27 26.6 39.8 27.4 L39.8 29 Q39 36.5 32 38.6 L23 38.6 Q15.6 37 14.6 30 Z' : 'M18.6 30 Q28 27.2 39.5 27.4 L39.4 31 Q39.5 36 33 38.5 L24 38.5 Q19.2 37 18.6 30 Z', c.mask, 1.2) : '');
  const base = neck + P(SKULL, 'url(#sk)') + shade('M11 23 Q10 12 18 9.6 Q14.5 20 16.5 31.5 Q13 29 11 23 Z', 0.18) +
    `<ellipse cx="21.5" cy="26" rx="2.6" ry="3.7" fill="${skinD}" stroke="${O}" stroke-width="1"/>` + (c.mark ? c.mark(false) : '');
  const side = (mood) => base + faces[mood] + mask(false) + (c.over ? c.over(false) : '');
  const quarter =
    neck + P(SKULL_Q, 'url(#sk)') + shade('M11 23 Q10 12 17 9.8 Q14 20 15.5 31 Q12.5 28.5 11 23 Z', 0.2) +
    `<ellipse cx="14.6" cy="26" rx="2" ry="3.4" fill="${skinD}" stroke="${O}" stroke-width="1"/>` + (c.mark ? c.mark(true) : '') +
    eye(28.6, 23.6, 2.5, 1.9) + eye(36.4, 23.6, 2, 1.8) + brow('M25.6 20.2 L31.4 19.6') + brow('M34.2 19.6 L38.8 20.2') +
    line('M33.6 24.6 L34.8 29 L33 29.6', c.muscle, 1) + m(line('M29.4 32.8 Q33.4 33.8 37 32.4', O, 1.1)) + mask(true) + (c.over ? c.over(true) : '');
  return { side, quarter };
}

// ---------------------------------------------------------------- 躯干
const TORSO_M = 'M12 56 L11 40 Q8 26 8 16 Q14 9 26 9 Q38 9 45 15 Q46 26 43 38 L41 56 Z';

function torsoBody(c, q) {
  const [, , skinD] = c.skin;
  const T = TORSO_M;
  const neckStub = P('M21 2 L31 2 L32 12 L20 12 Z', c.top === 'suit' ? dark(c.suit, 0.8) : skinD, 1.4);
  const back = shade('M12 56 L11 40 Q8 26 8 16 Q11 12 15 10.4 Q13 28 16 42 L17 56 Z', 0.2);
  if (c.top === 'suit') {
    const seam = (q ? line('M29.6 11 L29 56 M12 30 Q28 35 44 29', c.seam, 0.9, 'opacity="0.8"') : line('M38 11 Q42 26 39 40 L39.4 56 M10 30 Q27 35 44.6 29', c.seam, 0.9, 'opacity="0.8"'));
    const collar = P(q ? 'M20 9.6 L26 15 L32.6 9.6 L31.6 7 L21 7 Z' : 'M21 9.6 L29 14.6 L33 9.8 L31.6 7 L21 7 Z', dark(c.suit, 0.7), 1.1);
    return neckStub + P(T, c.suit) + back + seam + collar;
  }
  const m = c.muscle;
  const muscles = q
    ? line('M15 24 Q23 28.5 30 24.5 Q37 28.5 44.4 23', m, 1.1) + line('M30 13.5 L29.6 44', m, 0.9) + line('M23.6 33.4 L29.6 32.6 M30 32.6 L36.4 33 M23.4 38.8 L29.6 38.2 M30 38.2 L36 38.6', m, 0.9)
    : line('M27 24.5 Q36 28 44.4 23', m, 1.1) + line('M38.6 28.5 L37.6 44', m, 0.9) + line('M35.6 33 L41.8 32 M35.2 38.6 L41.2 37.8', m, 0.9);
  const scar = c.scar ? line(q ? 'M22 14.5 L28 20' : 'M30 14.5 L37 20.5', c.skin[0], 1.3) : '';
  const claw = c.claw ? line(q ? 'M18 15 L24 27 M22 14 L28 26 M26 13.6 L32 25.4' : 'M26 14.6 L33 27 M30 13.6 L37 26 M34 13 L41 24.6', c.claw, 1.4, 'opacity="0.9"') : '';
  const sash = c.sash ? P('M11.4 46 L42 44 L41 56 L12 56 Z', WRAP, 1.3) + wrapLines(['M11.8 49.6 L41.7 47.6', 'M12 53 L41.3 51.6']) : '';
  const tank = c.top === 'tank' ? P('M12.4 56 L11.6 40 Q10 28 12.4 17 L19 11.4 Q26 17 33 11.4 L41 14.6 Q44.6 26 42.6 38 L41 56 Z', c.suit, 1.3) + line(q ? 'M29.6 20 L29.2 54' : 'M38 20 L38.4 54', dark(c.suit), 0.9) : '';
  return neckStub + P(T, 'url(#sk)') + back + muscles + scar + claw + tank + sash;
}

// ---------------------------------------------------------------- 胯
function hips(c, bx) {
  const w = 17;
  const x0 = 20 - w;
  const x1 = 20 + w;
  return P(`M${x0} 4 L${x1} 4 L${x1} 21.5 Q20 25 ${x0} 21.5 Z`, c.pants, 1.5) + shade(`M${x0} 4 L${x0 + 7} 4 L${x0 + 7} 23 Q${x0 + 3} 22.6 ${x0} 21.5 Z`, 0.25) +
    P(`M${x0 - 0.6} 3 L${x1 + 0.6} 3 L${x1 + 0.6} 9.4 L${x0 - 0.6} 9.4 Z`, c.belt, 1.3) +
    (c.tail ? P(`M${bx + 0.6} 9.4 L${bx + 5} 9.4 L${bx + 6} 20.5 L${bx + 3.2} 17.6 L${bx + 1.4} 21.6 Z`, c.tail, 1) : '') +
    `<rect x="${bx}" y="3.6" width="5.6" height="5.2" rx="1" fill="${c.buckle}" stroke="${O}" stroke-width="0.9"/>`;
}

// ---------------------------------------------------------------- 四肢：一根两头圆的肉条，hw = 半宽
const cap = (x0, x1, cy, hw, r = hw) => `M${x0} ${cy - hw} L${x1 - r} ${cy - hw + 0.6} Q${x1} ${cy - hw + 1} ${x1} ${cy} Q${x1} ${cy + hw - 1} ${x1 - r} ${cy + hw - 0.6} L${x0} ${cy + hw} Q${x0 - r} ${cy + hw - 0.4} ${x0 - r} ${cy} Q${x0 - r} ${cy - hw + 0.4} ${x0} ${cy - hw} Z`;
const under = (x0, x1, cy, hw) => shade(`M${x0 - hw + 1.4} ${cy + hw * 0.45} Q${x0 - 2} ${cy + hw} ${x0} ${cy + hw} L${x1 - hw} ${cy + hw - 0.6} Q${x1 - 1.4} ${cy + hw - 1} ${x1 - 0.6} ${cy + hw * 0.45} Z`, 0.22);

function limbs(c) {
  const k = 1;
  const long = c.sleeve === 'long';
  const armFill = long ? c.suit : 'url(#sk)';
  const armLine = long ? dark(c.suit) : c.muscle;
  const uw = 6.6 * k;
  const upper = (dx) =>
    P(cap(9, 37.5, 16, uw), armFill) + under(9, 37.5, 16, uw) + line(`M${13 + dx} ${16 - uw + 0.8} Q${19 + dx} 15.5 ${15 + dx} ${16 + uw - 0.6}`, armLine, 1) +
    (c.band ? P(`M${23 + dx} ${16 - uw + 0.5} L${27.5 + dx} ${16 - uw + 0.7} L${27.5 + dx} ${16 + uw - 0.7} L${23 + dx} ${16 + uw - 0.5} Z`, c.band, 1) : '') +
    (long ? line(`M11 ${16 - uw + 2.2} L35 ${16 - uw + 2.8}`, c.seam, 0.8, 'opacity="0.8"') : '');
  const fw = 5.4 * k;
  const wristWrap = c.hand === 'wrap';
  const fore = (dy) =>
    P(cap(3, 27.5, 9, fw), armFill) + under(3, 27.5, 9, fw) + line(`M5 ${9 - fw + 2.4 + dy} Q11 ${9 - fw + 1 + dy} 15 ${9 - fw + 2.8 + dy}`, armLine, 0.9) +
    (wristWrap ? P(`M17 ${9 - fw + 0.4} L24 ${9 - fw + 0.6} Q27.4 ${9 - fw + 1.2} 27.4 9 Q27.4 ${9 + fw - 1.2} 24 ${9 + fw - 0.6} L17 ${9 + fw - 0.4} Z`, WRAP, 1) + wrapLines([`M19.4 ${9 - fw + 0.6} L18.6 ${9 + fw - 0.6}`, `M22 ${9 - fw + 0.6} L21.2 ${9 + fw - 0.6}`, `M24.6 ${9 - fw + 1} L24 ${9 + fw - 1}`]) : '') +
    (long ? line(`M4 ${9 - fw + 2} L25 ${9 - fw + 2.4}`, c.seam, 0.8, 'opacity="0.8"') : '');
  // 手：拳头
  const hk = 1;
  const FIST = `M3 ${10 - 5 * hk} Q3 ${10 - 6.5 * hk} 6 ${10 - 6.5 * hk} L13 ${10 - 6.5 * hk} Q${17.5 * hk + (1 - hk) * 10} ${10 - 6 * hk} ${17.5 * hk + (1 - hk) * 10} 10 Q${17.5 * hk + (1 - hk) * 10} ${10 + 6 * hk} 13 ${10 + 6.5 * hk} L6 ${10 + 6.5 * hk} Q3 ${10 + 6.5 * hk} 3 ${10 + 5 * hk} Z`;
  const glove = c.hand !== 'wrap' && c.hand !== 'bare';
  const handFill = glove ? c.hand : 'url(#sk)';
  const knuckle = glove ? dark(c.hand, 1.6) : c.muscle;
  const hand = (q) =>
    P(FIST, handFill) + (wristWrap ? P(`M3 ${10 - 4.4 * hk} L${q ? 8 : 9} ${10 - 4.4 * hk} L${q ? 8 : 9} ${10 + 4.4 * hk} L3 ${10 + 4.4 * hk} Z`, WRAP, 0.9) + wrapLines([`M5.4 ${10 - 4.4 * hk} V${10 + 4.4 * hk}`]) : '') +
    line(q ? `M12 ${10 - 4.6 * hk} V${10 + 4.6 * hk} M14.6 ${10 - 3.6 * hk} V${10 + 3.6 * hk}` : `M13.6 ${10 - 4 * hk} V${10 + 4 * hk}`, knuckle, 0.9) +
    (q ? shade(`M4 ${10 + 3.4 * hk} H15.4 Q14.6 ${10 + 6.2 * hk} 13 ${10 + 6.5 * hk} L6 ${10 + 6.5 * hk} Q4 ${10 + 6.4 * hk} 4 ${10 + 3.4 * hk} Z`, 0.2) : '');
  // 腿
  const tw = 9.4 * k;
  const pd = dark(c.pants);
  // 短裤配过膝袜：大腿根是短裤，中间露一截腿，膝盖上面起是袜子
  const zettai = () =>
    P(cap(7, 48.5, 12, tw, 7), 'url(#sk)') + under(7, 48.5, 12, tw) +
    P(`M7 ${12 - tw} L19 ${12 - tw + 0.3} L20.5 ${12 + tw - 0.3} L7 ${12 + tw} Q0 ${12 + tw - 0.4} 0 12 Q0 ${12 - tw + 0.4} 7 ${12 - tw} Z`, c.pants, 1.3) +
    line(`M18 ${12 - tw + 1} L19.4 ${12 + tw - 1}`, c.trim, 1, 'opacity="0.9"') +
    P(`M31 ${12 - tw + 0.5} L41.5 ${12 - tw + 0.6} Q48.5 ${12 - tw + 1} 48.5 12 Q48.5 ${12 + tw - 1} 41.5 ${12 + tw - 0.6} L31 ${12 + tw - 0.5} Z`, c.sock, 1.3) +
    line(`M33 ${12 - tw + 1.2} V${12 + tw - 1.2}`, c.trim, 1.5, 'opacity="0.9"');
  const thigh = (dy) => c.legs === 'zettai' ? zettai() :
    P(cap(7, 48.5, 12, tw, 7), c.pants) + under(7, 48.5, 12, tw) +
    line(`M14 ${12 - tw + 2.6 + dy} Q18.4 12 13.6 ${12 + tw - 2.4 + dy} M28 ${12 - tw + 3 + dy} Q31 12 27.6 ${12 + tw - 2 + dy}`, pd, 1) +
    line(`M8 ${12 - tw + 3 + dy} L41 ${12 - tw + 4.2 + dy}`, c.trim, 1.1, 'opacity="0.9"');
  const sw = 7.4 * k;
  const wrapC = c.wrap ?? WRAP;
  const wrapD = c.wrap ? dark(c.wrap, 0.7) : WRAP_D;
  const ankle = c.shin === 'plain' ? '' :
    P(`M30 ${10 - sw + 0.8} L41 ${10 - sw + 1.8} Q45.6 ${10 - sw + 3} 45.6 10 Q45.6 ${10 + sw - 3} 41 ${10 + sw - 1.8} L30 ${10 + sw - 0.8} Z`, wrapC, 1) +
    wrapLines([`M33 ${10 - sw + 1} L32.4 ${10 + sw - 1}`, `M36.4 ${10 - sw + 1.4} L35.8 ${10 + sw - 1.4}`, `M39.8 ${10 - sw + 1.8} L39.2 ${10 + sw - 1.8}`, `M43 ${10 - sw + 3} L42.6 ${10 + sw - 3}`], wrapD);
  const hem = c.shin === 'hem' ? P(`M21 ${10 - sw + 0.5} L25.4 6.4 L22.6 10 L25.4 13.6 L21 ${10 + sw - 0.5} L30 ${10 + sw - 0.7} L30 ${10 - sw + 0.8} Z`, c.trim, 0.8) : '';
  const shin = (dy) =>
    P(cap(5, 46, 10, sw, 6), c.sock ?? c.pants) + under(5, 46, 10, sw) + line(`M11 ${10 - sw + 2 + dy} Q14 10 10.6 ${10 + sw - 1.4 + dy}`, c.sock ? dark(c.sock) : pd, 1) +
    (c.shin === 'plain' ? line(`M8 ${10 - sw + 2.6 + dy} L42 ${10 - sw + 3.6 + dy}`, c.trim, 1, 'opacity="0.8"') : '') + hem + ankle;
  const FOOT = 'M4 8 L13 8 L24.5 13.5 Q28.5 16.5 27.5 20.5 L4 20.5 Z';
  const shoe = c.foot !== 'wrap';
  const foot = (q) =>
    P(FOOT, shoe ? c.foot : 'url(#sk)') +
    (shoe ? line('M4.6 18.4 H27.4', dark(c.foot, 0.6), 1.4) + line('M12 9.4 L22 14.4', c.trim, 0.9, 'opacity="0.8"')
      : P('M4 8 L13 8 L15.4 13.2 L4 14.2 Z', wrapC, 0.9) + wrapLines(['M4.4 10.4 L14 9.8', 'M4.4 12.4 L15 11.8'], wrapD) + line(q ? 'M19.6 16.4 V20.2 M22 16.6 V20.2 M24.4 17.2 V20.2' : 'M23 17 V20.2 M25.4 17.6 V20.2', c.muscle, 0.8)) +
    (q ? shade('M5 18 H27.6 L27.5 20.5 L5 20.5 Z', 0.2) : '');
  return { upper, fore, hand, thigh, shin, foot };
}

// ---------------------------------------------------------------- 立绘
/** 把另一张图（整段 svg 文本）嵌进来：去掉外层的 svg 标签，渐变的 id 加前缀免得撞名 */
function embed(text, prefix) {
  return text.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/id="([^"]+)"/g, `id="${prefix}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${prefix}$1)`);
}

function portrait(c, key, parts, gear) {
  const a = c.art;
  const hair = HAIRS[key];
  const headGear = a.head && gear[a.head[0]];
  const torsoGear = a.torso && gear[a.torso[0]];
  // 头部装备盖住头发的（头盔、头巾，或者它本身就是头发），立绘里不画自带的发型
  const showHair = hair && !(headGear && /helm|hood|visor|hair/.test(a.head[0]));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400"><defs>${lg('sk', [[0, c.skin[0]], [0.55, c.skin[1]], [1, c.skin[2]]], 'h')}${hair ? hair.defs : ''}` +
    lg('bg', [[0, a.bg[0]], [0.6, a.bg[1]], [1, a.bg[2]]]) + lg('bf', [[0, a.aura[0]], [1, a.aura[1]]]) + `</defs>` +
    `<rect width="300" height="400" fill="url(#bg)"/>` +
    `<path d="M0 400 L0 250 L30 290 L46 200 L78 280 L96 150 L130 250 L150 120 L176 240 L206 140 L226 270 L256 190 L270 290 L300 230 L300 400 Z" fill="url(#bf)" opacity="0.5"/>` +
    `<path d="M0 400 L0 320 L40 340 L70 280 L110 330 L150 250 L190 330 L230 280 L262 340 L300 310 L300 400 Z" fill="${a.aura[0]}" opacity="0.25"/>` +
    `<g transform="translate(9 214) scale(6)">${parts.torsoQ}</g>` +
    (torsoGear ? `<g transform="translate(${9 + (26 - a.torso[1]) * 6} ${214 + (56 - a.torso[2]) * 6}) scale(6)">${embed(torsoGear, 'tg')}</g>` : '') +
    `<g transform="translate(40 60) scale(5)">${parts.headQ}</g>` +
    (showHair ? `<g transform="translate(${40 + (25 - hair.pivot[0]) * 5} ${60 + (38 - hair.pivot[1]) * 5}) scale(5)">${hair.side(true)}</g>` : '') +
    (headGear ? `<g transform="translate(${40 + (25 - a.head[1]) * 5} ${60 + (38 - a.head[2]) * 5}) scale(5)">${embed(headGear, 'hg')}</g>` : '') +
    `</svg>\n`
  );
}

/**
 * 生成全部图。gear = 已经画好的装备图（名字 → svg 文本），立绘里要把每套的头部装备、身体装备叠上去。
 * 返回 { '<前缀>_head': svg, '<前缀>_head_q': svg, ... , '<前缀>_art': svg }
 */
function build(gear = {}) {
  const out = {};
  for (const [key, c] of Object.entries(CHARS)) {
    const defs = lg('sk', [[0, c.skin[0]], [0.55, c.skin[1]], [1, c.skin[2]]], 'h');
    const h = headParts(c);
    const L = limbs(c);
    const torsoQ = torsoBody(c, true);
    Object.assign(out, {
      [`${key}_head`]: svg(50, 50, defs, h.side('idle')), [`${key}_head_q`]: svg(50, 50, defs, h.quarter),
      [`${key}_head_attack`]: svg(50, 50, defs, h.side('attack')), [`${key}_head_hurt`]: svg(50, 50, defs, h.side('hurt')),
      [`${key}_head_down`]: svg(50, 50, defs, h.side('down')), [`${key}_head_win`]: svg(50, 50, defs, h.side('win')),
      [`${key}_torso`]: svg(52, 68, defs, torsoBody(c, false)), [`${key}_torso_q`]: svg(52, 68, defs, torsoQ),
      [`${key}_pelvis`]: svg(40, 26, '', hips(c, 30)), [`${key}_pelvis_q`]: svg(40, 26, '', hips(c, 22)),
      [`${key}_upper_arm`]: svg(38, 32, defs, L.upper(0)), [`${key}_upper_arm_q`]: svg(38, 32, defs, L.upper(-1.5)),
      [`${key}_forearm`]: svg(28, 18, defs, L.fore(0)), [`${key}_forearm_q`]: svg(28, 18, defs, L.fore(1.2)),
      [`${key}_hand`]: svg(24, 20, defs, L.hand(false)), [`${key}_hand_q`]: svg(24, 20, defs, L.hand(true)),
      [`${key}_thigh`]: svg(50, 24, c.legs ? defs : '', L.thigh(0)), [`${key}_thigh_q`]: svg(50, 24, c.legs ? defs : '', L.thigh(1.2)),
      [`${key}_shin`]: svg(50, 20, '', L.shin(0)), [`${key}_shin_q`]: svg(50, 20, '', L.shin(1)),
      [`${key}_foot`]: svg(30, 22, defs, L.foot(false)), [`${key}_foot_q`]: svg(30, 22, defs, L.foot(true)),
      [`${key}_art`]: portrait(c, key, { torsoQ, headQ: h.quarter }, gear),
    });
    const hair = HAIRS[key];
    if (hair) {
      out[`${key}_hair`] = svg(hair.size[0], hair.size[1], hair.defs, hair.side(false));
      out[`${key}_hair_q`] = svg(hair.size[0], hair.size[1], hair.defs, hair.side(true));
    }
  }
  return out;
}

module.exports = { build, CHARS, HAIRS };
