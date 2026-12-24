// 生成赛博废土风格的装备 SVG（尺寸与挂点保持不变）
// 用法: node scripts/gen-gear.cjs public/equipment   （会覆盖内置装备图片）
const fs = require('fs');
const path = require('path');
const OUT_DIR = process.argv[2];

const O = '#0b0a10';
const svg = (w, h, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n<defs>${defs}</defs>\n${body}\n</svg>\n`;
// 线性渐变：stops = [[offset,color],...]，dir: 'v' 竖直 / 'h' 水平 / 'd' 斜
const lg = (id, stops, dir = 'v') => {
  const xy = dir === 'v' ? 'x1="0" y1="0" x2="0" y2="1"' : dir === 'h' ? 'x1="0" y1="0" x2="1" y2="0"' : 'x1="0" y1="0" x2="1" y2="1"';
  return `<linearGradient id="${id}" ${xy}>${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
};
const rg = (id, stops) =>
  `<radialGradient id="${id}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;
const P = (d, fill, sw = 1.6, extra = '') => `<path d="${d}" fill="${fill}" stroke="${O}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
const line = (d, color, w = 1, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
// 霓虹：宽的半透明光晕 + 细的亮芯
const neon = (d, color, core = '#ffffff', w = 1.3) =>
  line(d, color, w * 3.2, 'opacity="0.3"') + line(d, color, w * 1.6) + line(d, core, w * 0.6, 'opacity="0.85"');
const dot = (x, y, r, color) =>
  `<circle cx="${x}" cy="${y}" r="${r * 2.2}" fill="${color}" opacity="0.3"/><circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/><circle cx="${x}" cy="${y}" r="${r * 0.45}" fill="#fff"/>`;
const rivet = (x, y, r = 0.9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#20232b"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.4}" fill="#9aa3b0"/>`;
const rust = (x, y, rx, ry) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#8a4a2b" opacity="0.55"/>`;

// 常用色
const GUN = [[0, '#a7b0bc'], [0.45, '#6a727e'], [1, '#30353e']];
const GUN_D = [[0, '#6a727e'], [1, '#262a32']];
const CHROME = [[0, '#f2f6fb'], [0.5, '#9aa6b5'], [0.55, '#5d6876'], [1, '#c8d1dc']];
const AMBER = '#ffb21f';
const CYAN = '#1fe4ff';
const TEAL = '#28f0b4';
const FIRE = '#ff5a1f';
const BLOOD = '#ff2a4a';
const FLAME = [[0, '#fff3a8'], [0.35, '#ffb347'], [0.7, '#ff5a1f'], [1, '#b3180f']];

const items = {};

// ---------- 脚 ----------
items.boots_iron = svg(28, 18,
  lg('m', GUN) + lg('s', [[0, '#2a2c33'], [1, '#121216']]),
  P('M1 1 L12 1 L13 7 L24 8 Q27 9 27 13 L27 14 L1 14 Z', 'url(#m)') +
  P('M14 7.5 L24 8 Q27 9 27 13 L15 13 Z', '#545b66', 1.2) +
  P('M0.5 13 L27.5 13 L27.5 17 L0.5 17 Z', 'url(#s)', 1.4) +
  line('M3 17 L3 15 M7 17 L7 15 M11 17 L11 15 M15 17 L15 15 M19 17 L19 15 M23 17 L23 15', '#3c3f48', 1) +
  line('M3 3 L3 11', '#2b3038', 2.2) + line('M3 3 L3 7', '#c8d1dc', 1) +
  rust(20, 11, 2, 1) + rivet(7, 4) + rivet(7, 10) +
  neon('M15 11 L24 11', AMBER, '#fff3c4', 0.9));

items.boots_wind = svg(30, 22,
  lg('b', [[0, '#2f3f4a'], [1, '#141b22']]) + rg('j', [[0, '#e9fffb'], [0.4, TEAL, 0.9], [1, TEAL, 0]]),
  // 脚跟喷口与尾焰
  `<ellipse cx="2.8" cy="15" rx="3" ry="4" fill="url(#j)"/>` +
  P('M5 2 L9 1 L10 6 L6 6 Z', '#3a4a56', 1.2) + neon('M7 2.5 L8.5 5', TEAL, '#e9fffb', 0.6) +
  P('M4 5 L14 5 L15 11 L25 12 Q29 13 28 18 L4 18 Z', 'url(#b)') +
  P('M3 12 L6 12 L6 18 L3 18 Z', '#5d6876', 1.2) +
  P('M3.5 18 L28.5 18 L28.5 21 L3.5 21 Z', '#101116', 1.3) +
  neon('M7 9 L13 9 L15 14 L26 15', TEAL, '#e9fffb', 0.9) + rivet(10, 15));

// ---------- 小臂 ----------
items.bracer_iron = svg(28, 18,
  lg('m', GUN),
  P('M3 2.5 L26 2 L26 16 L3 15.5 Z', 'url(#m)') +
  line('M10 2.4 V15.6 M19 2.2 V15.8', O, 1.2) +
  line('M4 4.5 L25 4', '#dfe6ee', 0.9, 'opacity="0.7"') +
  rust(14, 13, 3, 1.2) +
  rivet(6.5, 9) + rivet(22.5, 6) + rivet(22.5, 12) +
  `<rect x="11.5" y="7" width="6" height="4" rx="0.5" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M12.5 9 L16.5 9', AMBER, '#fff3c4', 0.8));

// 神经臂环：深色环带 + 电路纹 + 一排青绿灯
items.neuro_bracer = svg(28, 18,
  lg('m', [[0, '#3a4250'], [0.5, '#232833'], [1, '#14171e']]),
  P('M3 2.5 L26 2 L26 16 L3 15.5 Z', 'url(#m)') +
  line('M5 5 L10 5 L12 8 L17 8 M5 13 L9 13 L11 10 L15 10 M18 13 L23 13', TEAL, 0.6, 'opacity="0.55"') +
  line('M3.5 4 L25.5 3.5', '#7a8494', 0.8, 'opacity="0.6"') +
  [8, 14, 20].map((x) => dot(x, 9, 0.9, TEAL)).join('') +
  rivet(5, 9) + rivet(24, 9));

items.bracer_flame = svg(28, 26,
  lg('f', FLAME) + lg('m', [[0, '#5a2a26'], [0.5, '#3a1d1c'], [1, '#1e1012']]),
  P('M4 10 Q6 3 9 1 Q10 6 13 6 Q14 1 18 0 Q18 6 21 7 Q23 3 26 4 Q25 8 26 10 Z', 'url(#f)', 1.2) +
  P('M3 9 L26 9 L26 23 L3 23 Z', 'url(#m)') +
  // 散热格栅
  [7, 11, 15, 19, 23].map((x) => `<rect x="${x - 1.2}" y="12" width="2.4" height="8" rx="0.8" fill="#16090a" stroke="${O}" stroke-width="0.6"/>` + line(`M${x} 13.3 L${x} 18.7`, FIRE, 1.4) + line(`M${x} 14 L${x} 18`, '#ffd27a', 0.5)).join('') +
  line('M3 10.5 L26 10.5', '#8a4a40', 0.9) + rivet(4.8, 21.5, 0.7) + rivet(24.2, 21.5, 0.7));

// ---------- 手 ----------
items.gauntlet_iron = svg(22, 20,
  lg('m', GUN) + lg('k', GUN_D),
  P('M1 3 L14 2 L14 18 L1 17 Z', 'url(#m)') +
  P('M13 2 L19 2.5 Q21 3 21 6 L21 14 Q21 17 19 17.5 L13 18 Z', 'url(#k)') +
  line('M14 6.5 L20.5 6.5 M14 10 L20.5 10 M14 13.5 L20.5 13.5', O, 0.9) +
  // 液压杆
  line('M3 6 L11 6', '#1a1c22', 2.4) + line('M3 6 L8 6', '#d6dde6', 1) +
  line('M3.5 4.6 L13 4', '#e3e9f0', 0.8, 'opacity="0.6"') +
  rivet(4, 12) + rivet(10, 12) +
  neon('M4 15 L10 15', AMBER, '#fff3c4', 0.8));

items.claws = svg(44, 22,
  lg('c', CHROME) + lg('h', GUN_D),
  ['M12 4 L42 6 L12 8 Z', 'M12 9 L43 11 L12 13 Z', 'M12 14 L42 16 L12 18 Z'].map((d) => P(d, 'url(#c)', 1.1)).join('') +
  line('M14 6 L38 6 M14 11 L39 11 M14 16 L38 16', BLOOD, 1.8, 'opacity="0.35"') +
  line('M14 6 L38 6 M14 11 L39 11 M14 16 L38 16', '#ff8a9a', 0.5) +
  P('M1 4 L15 3 L15 19 L1 18 Z', 'url(#h)') +
  line('M2 7 L14 7 M2 15 L14 15', O, 0.8) +
  line('M3 11 L11 11', '#1a1c22', 2.2) + line('M3 11 L7 11', '#d6dde6', 0.9) +
  dot(12.5, 5.3, 0.8, BLOOD));

items.gloves_wind = svg(24, 20,
  lg('g', [[0, '#2f3f4a'], [1, '#141b22']]),
  line('M20 5 Q24 4 23 8 M20 11 Q24 11 23 15', TEAL, 2.4, 'opacity="0.3"') + line('M20 5 Q24 4 23 8 M20 11 Q24 11 23 15', TEAL, 0.9) +
  P('M1 3 L14 2.5 Q20 2.5 20 7 L20 13 Q20 17.5 14 17.5 L1 17 Z', 'url(#g)') +
  // 露指的指节护片
  P('M14 4 L19 5 L19 15 L14 16 Z', '#4a5866', 1) +
  line('M14.5 8 L19 8.3 M14.5 12 L19 11.7', O, 0.7) +
  neon('M4 6 Q9 10 4 14', TEAL, '#e9fffb', 0.9) + rivet(10, 5) + rivet(10, 15));

items.gauntlet_flame = svg(26, 26,
  lg('f', FLAME) + lg('m', [[0, '#5a2a26'], [0.5, '#3a1d1c'], [1, '#1e1012']]),
  `<g transform="translate(0 0)">` + P('M4 9 Q5 3 9 1 Q10 6 13 5 Q15 0 19 1 Q18 6 22 7 Q25 6 25 10 Z', 'url(#f)', 1.1) + '</g>' +
  P('M3 8 L19 7 Q23 7 23 11 L23 20 Q23 24 19 24 L3 24 Z', 'url(#m)') +
  P('M17 8.5 L22 9 L22 22 L17 22.5 Z', '#2a1415', 1) +
  line('M18 12.5 L21 12.5 M18 16 L21 16 M18 19.5 L21 19.5', FIRE, 1.4) +
  line('M18 12.5 L21 12.5 M18 16 L21 16 M18 19.5 L21 19.5', '#ffd27a', 0.5) +
  neon('M6 13 Q10 16 14 13', FIRE, '#ffe9b0', 0.9) + rivet(6, 20, 0.7) + rivet(13, 20, 0.7));

// ---------- 小腿 ----------
items.greaves_iron = svg(44, 20,
  lg('m', GUN) + rg('k', [[0, '#a7b0bc'], [0.7, '#5a626d'], [1, '#30353e']]),
  P('M6 2.5 L41 2 Q42.5 2 42.5 4 L42.5 16 Q42.5 18 41 18 L6 17.5 Z', 'url(#m)') +
  line('M18 2.3 V17.7 M30 2.2 V17.8', O, 1) +
  line('M12 5 L40 4.6', '#e3e9f0', 0.9, 'opacity="0.7"') +
  rust(35, 14, 3, 1.3) + rivet(22, 14) + rivet(26, 14) +
  `<circle cx="7" cy="10" r="7" fill="url(#k)" stroke="${O}" stroke-width="1.6"/>` +
  `<circle cx="7" cy="10" r="3" fill="#1a1c22" stroke="${O}" stroke-width="0.8"/>` +
  dot(7, 10, 1.3, AMBER) +
  neon('M33 9.5 L39 9.5', AMBER, '#fff3c4', 0.8));

items.wraps_wind = svg(42, 18,
  lg('w', [[0, '#d9cfb4'], [1, '#9c927a']]),
  P('M3 3 L40 2.5 L40 15.5 L3 15 Z', 'url(#w)') +
  line('M8 3 L13 15 M16 3 L21 15 M24 3 L29 15 M32 3 L37 15', '#7a705a', 1.1) +
  `<ellipse cx="20" cy="11" rx="3" ry="1.5" fill="#6d3a22" opacity="0.45"/>` +
  P('M3 7 L40 6.6 L40 11 L3 11.4 Z', '#1d252c', 1) +
  neon('M5 9.1 L38 8.8', TEAL, '#e9fffb', 0.8) +
  P('M33 5.5 L37 5.5 L37 12.5 L33 12.5 Z', '#5d6876', 0.9));

// ---------- 头 ----------
// 铁盔：露脸的圆顶盔（kettle helm）。圆顶 + 一圈带琥珀灯条的盔沿；三块护片都顺着头贴下来：
// 后脑的护颈往后下方斜着盖住后颈，耳朵上的护颊顺着下颌垂下来，正前方一根护鼻条沿鼻梁竖直往下。
// 画布、挂点和头的图对齐（头 50×50 挂在 [25, 38]，这里每个点 = 头上同一点 x + 1）
items.helm_iron = svg(52, 48,
  lg('m', GUN) + lg('d', GUN_D),
  // 护颈：贴着后脑往后下方斜
  P('M11 19 L5.5 32.5 Q9.5 35.5 15 34 L17.5 21 Z', 'url(#d)') +
  line('M9.4 25 L16.4 26.2 M7.6 29.4 L15.6 30.4', O, 0.8) +
  // 圆顶
  P('M7.5 20 Q6.5 4 26 3.5 Q44.5 3.5 46.5 20 Z', 'url(#m)') +
  line('M27 3.8 L27.5 17', O, 0.9) + line('M13 11 Q20 5.5 29 5.6', '#e9eef4', 1.4, 'opacity="0.8"') +
  rust(37, 11, 2.4, 1.3) +
  // 护颊：挂在盔沿上，盖住耳朵，顺着下颌往前下方垂
  P('M19 20 L29 20 L30.5 30 Q26.5 33.6 21 32 Z', 'url(#d)', 1.3) +
  line('M21 26 L29.6 25.4', O, 0.7) + rivet(24, 22.6) +
  // 盔沿
  P('M5 15.5 L48 15.5 L48 20.5 L5 20.5 Z', '#262a32', 1.4) +
  neon('M31 18 L46.5 18', AMBER, '#fff3c4', 1) +
  rivet(9, 18) + rivet(17, 18) + rivet(25, 18) +
  // 护鼻条：从盔沿沿着鼻梁竖直往下，到鼻尖为止
  P('M40 19.5 L43.4 19.5 L43 28.4 Q41.6 30.2 40.3 28.4 Z', 'url(#d)', 1.2) +
  line('M41.7 21 L41.6 27.6', '#c8d1dc', 0.6, 'opacity="0.7"'));

items.hood_ninja = svg(50, 44,
  lg('h', [[0, '#353a4d'], [1, '#14161f']]),
  P('M11 19 Q4 14 1 21 Q6 24 11 23 Z', '#22263a') +
  P('M11 25 Q4 28 2 35 Q9 33 12 28 Z', '#22263a') +
  P('M9 24 A17 17 0 1 1 43 24 A17 17 0 1 1 9 24 Z M30 18 H45 V25 H30 Z', 'url(#h)', 1.6, 'fill-rule="evenodd"') +
  line('M15 12 Q23 6 33 9', '#5a6386', 1.6, 'opacity="0.8"') +
  // 脸部开口边缘的霓虹
  neon('M30 17 L45 17', CYAN, '#e6fbff', 0.8) +
  line('M12 30 Q20 39 33 38', '#0b0c12', 1) +
  rivet(14, 24) + dot(23, 13, 1, CYAN));

items.mask_oni = svg(46, 46,
  lg('r', [[0, '#c02436'], [0.6, '#7a1220'], [1, '#3a0810']]) + lg('c', CHROME),
  P('M8 14 L4 2 L15 10 Z M30 10 L41 2 L37 14 Z', 'url(#c)', 1.3) +
  P('M6 16 Q22 6 40 16 Q44 28 40 38 Q22 46 6 38 Q3 27 6 16 Z', 'url(#r)') +
  line('M22 8.5 L21 41', O, 0.8, 'opacity="0.6"') +
  line('M12 18 Q20 13 27 16', '#ff7a88', 1.4, 'opacity="0.8"') +
  P('M28 20 L38 18 L36 24 Z', '#1a0508', 1.2) + neon('M29.5 21 L36.5 19.5', BLOOD, '#ffd0d6', 0.9) +
  P('M27 32 Q34 36 41 31 L39 35 L36 33 L33 36 L30 33 Z', 'url(#c)', 1.1) +
  // 腮部散热口
  line('M9 26 L15 27 M9 29 L15 30 M9 32 L15 33', '#1a0508', 1.1) +
  rivet(12, 21) + rivet(36, 28));

items.crown_flame = svg(44, 48,
  lg('f', FLAME) + lg('b', GUN),
  P('M8 17 Q5 8 11 2 Q12 10 17 11 Q16 4 22 0 Q24 8 27 10 Q30 4 35 3 Q32 10 36 17 Z', 'url(#f)', 1.1) +
  `<path d="M13 17 Q13 11 16 8 Q18 13 22 12 Q23 7 26 5 Q27 12 31 17 Z" fill="#fff3a8" opacity="0.75"/>` +
  P('M6 15 L38 15 L38 21 L6 21 Z', 'url(#b)', 1.4) +
  line('M14 15 V21 M24 15 V21', O, 0.8) +
  dot(31, 18, 1.4, FIRE) + rivet(9, 18) + rivet(19, 18));

// 炎冠的动图：火苗另外两种形状（冠本身不变），游戏里三张轮着播
const crownFlame = (flame, core) => svg(44, 48,
  lg('f', FLAME) + lg('b', GUN),
  P(flame, 'url(#f)', 1.1) +
  `<path d="${core}" fill="#fff3a8" opacity="0.75"/>` +
  P('M6 15 L38 15 L38 21 L6 21 Z', 'url(#b)', 1.4) +
  line('M14 15 V21 M24 15 V21', O, 0.8) +
  dot(31, 18, 1.4, FIRE) + rivet(9, 18) + rivet(19, 18));
items.crown_flame_a1 = crownFlame(
  'M8 17 Q4 10 8 4 Q11 10 15 12 Q15 5 19 1 Q22 8 26 11 Q28 5 32 1 Q33 9 36 17 Z',
  'M13 17 Q12 12 14 9 Q17 13 21 13 Q21 8 23 6 Q26 12 31 17 Z');
items.crown_flame_a2 = crownFlame(
  'M8 17 Q6 9 13 3 Q12 10 18 12 Q18 6 24 2 Q24 9 28 11 Q32 7 37 5 Q33 11 36 17 Z',
  'M13 17 Q14 11 17 9 Q18 13 23 12 Q24 8 28 6 Q27 12 31 17 Z');

// 战术目镜：头带 + 前方一块发光的护目镜片 + 后脑的天线
items.tac_visor = svg(44, 44,
  lg('m', GUN) + lg('g', [[0, '#bff8ff'], [0.4, CYAN], [1, '#0a5a70']]),
  P('M4 20 Q3 13 9 12 L9 22 Z', '#262a32', 1.2) +
  line('M6 12 L2 3', '#4a4f5c', 1.4) + dot(2, 3, 1.1, CYAN) +
  P('M6 13 L30 12 L30 21 L6 22 Z', 'url(#m)', 1.3) +
  line('M8 14 L28 13.5', '#dfe6ee', 0.8, 'opacity="0.7"') +
  P('M27 10 L43 12 L42 22 L27 23 Z', 'url(#g)', 1.4) +
  line('M29 13 L40 14.5', '#ffffff', 1, 'opacity="0.8"') +
  neon('M28 21.5 L41 20.5', CYAN, '#e6fbff', 0.8) +
  rivet(12, 17) + rivet(22, 17) + dot(25, 16.5, 0.9, TEAL));

// ---------- 躯干 ----------
items.chest_iron = svg(48, 60,
  lg('m', GUN, 'h') + lg('d', GUN_D),
  P('M3 11 Q24 4 45 11 L41 47 Q24 53 7 47 Z', 'url(#m)') +
  P('M7 29 Q24 34 43 29 L41.5 33 Q24 38 7.5 33 Z', '#30353e', 1.2) +
  line('M24 9 L24 29', O, 1) + line('M24 34 L24 50', O, 1) +
  P('M10 7 Q24 2 38 7 L36 13 Q24 10 12 13 Z', 'url(#d)', 1.4) +
  line('M31 15 Q38 20 37 27', '#eef2f7', 1.5, 'opacity="0.75"') +
  rust(14, 42, 3.5, 2) + rust(36, 24, 1.5, 2.5) +
  rivet(12, 40) + rivet(36, 40) + rivet(12, 20) + rivet(38, 20) +
  `<rect x="17" y="38" width="14" height="7" rx="1" fill="#15161c" stroke="${O}" stroke-width="1"/>` +
  neon('M19 41.5 L29 41.5', AMBER, '#fff3c4', 1));

items.vest_leather = svg(48, 60,
  lg('l', [[0, '#7a4a2c'], [0.6, '#5a3520'], [1, '#3a2214']], 'h'),
  P('M5 11 Q24 6 43 11 L40 47 Q24 51 8 47 Z', 'url(#l)') +
  line('M9 16 Q10 30 11 44', '#a87348', 1.2, 'opacity="0.7"') +
  line('M8 13 L9 46 M40 13 L38 46', '#d9b98a', 0.6, 'stroke-dasharray="1.5 1.5" opacity="0.7"') +
  // 斜挎带 + 弹匣袋
  P('M9 12 L14 11 L41 38 L38 42 Z', '#2a2620', 1.2) +
  [16, 22, 28].map((t) => `<rect x="${t + 2}" y="${t - 2}" width="4" height="5" rx="0.6" fill="#4a4a3a" stroke="${O}" stroke-width="0.8" transform="rotate(45 ${t + 4} ${t + 0.5})"/>`).join('') +
  P('M18.5 21.5 L28.5 21.5 L28.5 30.5 L18.5 30.5 Z', '#3c3f48', 1.2) +
  P('M20.5 23.5 L26.5 23.5 L26.5 28.5 L20.5 28.5 Z', 'none', 0.9) +
  // 补丁
  `<rect x="29" y="40" width="7" height="5" fill="#4a5a3a" stroke="${O}" stroke-width="0.8" transform="rotate(-8 32 42)"/>` +
  dot(14, 37, 0.9, AMBER));

items.robe_blood = svg(52, 68,
  lg('r', [[0, '#2e2028'], [1, '#140c11']], 'h') + lg('h', [[0, '#a3182a'], [1, '#4a0a14']]),
  P('M6 11 Q26 5 46 11 L46 64 Q26 68 6 64 Z', 'url(#r)') +
  P('M6 64 L10 54 L14 63 L19 52 L24 64 L29 53 L34 64 L39 54 L46 64 Q26 68 6 64 Z', 'url(#h)', 1.3) +
  `<rect x="6" y="45.5" width="40" height="5" fill="#0b070a" stroke="${O}" stroke-width="1"/>` +
  `<rect x="23" y="45" width="6" height="6" rx="1" fill="#5d6876" stroke="${O}" stroke-width="0.9"/>` +
  neon('M7 12 L26 39 L45 12', BLOOD, '#ffd0d6', 1.1) +
  line('M18 22 Q26 30 34 22', '#d24a55', 1.2, 'opacity="0.8"') +
  line('M10 58 L10 50 M42 58 L42 50', '#3a2a30', 0.8));

items.robe_flame = svg(52, 68,
  lg('r', [[0, '#5a1a16'], [1, '#2a0c0b']], 'h') + lg('f', [[0, '#fff3a8'], [0.3, '#ffb347'], [0.7, '#ff5a1f'], [1, '#8a1410']]),
  P('M6 11 Q26 5 46 11 L46 64 Q26 68 6 64 Z', 'url(#r)') +
  `<path d="M6 64 Q9 52 13 56 Q15 46 20 52 Q24 42 28 52 Q32 45 35 55 Q40 48 42 57 Q45 54 46 64 Q26 68 6 64 Z" fill="${FIRE}" opacity="0.3" transform="translate(0 -2)"/>` +
  P('M6 64 Q9 52 13 56 Q15 46 20 52 Q24 42 28 52 Q32 45 35 55 Q40 48 42 57 Q45 54 46 64 Q26 68 6 64 Z', 'url(#f)', 1.2) +
  line('M26 10 L26 47', '#1a0606', 1.4) + neon('M24 12 L24 46', FIRE, '#ffe9b0', 0.7) + neon('M28 12 L28 46', FIRE, '#ffe9b0', 0.7) +
  `<rect x="6" y="47" width="40" height="5" fill="#140808" stroke="${O}" stroke-width="1"/>` +
  `<rect x="22.5" y="46.5" width="7" height="6" rx="1" fill="#6a727e" stroke="${O}" stroke-width="0.9"/>`);

// ---------- 背 ----------
items.cape_wind = svg(54, 84,
  lg('c', [[0, '#25363e'], [0.6, '#1a262d'], [1, '#0f171c']], 'h'),
  P('M26 3 Q38 1 41 8 Q37 40 34 70 L31 74 L32 78 L27 76 L23 81 L20 77 L15 80 L12 76 L7 78 L3 76 Q9 48 26 3 Z', 'url(#c)') +
  line('M23 20 Q15 50 11 74', '#0a1014', 1.2) + line('M30 14 Q24 46 21 76', '#0a1014', 0.9) +
  `<ellipse cx="20" cy="50" rx="2" ry="3" fill="#000" opacity="0.5"/>` +
  neon('M32 8 Q35 32 31 70', TEAL, '#e9fffb', 1) +
  P('M27 3.5 L38 2.5 L38.5 7 L27.5 7.5 Z', '#4a5866', 1) + rivet(30, 5.2) + rivet(35.5, 5));

items.wings = svg(80, 80,
  lg('a', CHROME, 'd') + lg('b', GUN, 'd'),
  // 骨架
  line('M60 44 Q40 12 8 5', O, 4) + line('M60 44 Q40 12 8 5', '#5d6876', 2.4) +
  // 金属羽片（每片带一个霓虹尖）
  P('M60 42 Q40 8 6 4 Q16 13 12 18 Q24 22 18 28 Q30 32 24 38 Q38 40 34 48 Q48 50 60 46 Z', 'url(#b)', 1.4) +
  P('M63 47 Q49 21 23 18 Q31 26 27 30 Q37 34 33 40 Q43 44 41 50 Q53 54 63 51 Z', 'url(#a)', 1.3) +
  line('M27 30 L48 38 M33 40 L52 44 M18 28 L40 30', O, 0.8) +
  [[12, 18], [18, 28], [24, 38], [34, 48]].map(([x, y]) => dot(x + 1.5, y - 0.5, 0.8, CYAN)).join('') +
  `<circle cx="61" cy="46" r="3.6" fill="#262a32" stroke="${O}" stroke-width="1.2"/>` + dot(61, 46, 1.4, CYAN));

// 背负塔盾（盾卫）：大块的长方塔盾，上沿微拱、下端收尖，竖着画（上沿在 y=0）。
// 高度差不多是身体加胯（背着从肩膀盖到屁股，举起来从头顶挡到腰下）。背在背上，防御 / 盾招时挂到前臂上
const hexes = (pts, r) => `<g fill="none" stroke="${CYAN}" stroke-width="0.7" opacity="0.4">` +
  pts.map(([x, y]) => `<path d="M${x - r} ${y} L${x - r / 2} ${y - r * 0.87} L${x + r / 2} ${y - r * 0.87} L${x + r} ${y} L${x + r / 2} ${y + r * 0.87} L${x - r / 2} ${y + r * 0.87} Z"/>`).join('') + '</g>';
const SHIELD_HEX = [[15, 16], [31, 16], [23, 23], [15, 49], [31, 49], [23, 56], [15, 63], [31, 63]];
items.shield_tower = svg(46, 80,
  lg('m', GUN) + lg('i', [[0, '#3a414c'], [1, '#1d2128']]),
  P('M2 7 Q23 0 44 7 L44 61 Q40 71 23 79 Q6 71 2 61 Z', 'url(#m)', 1.9) +
  P('M7 12 Q23 7 39 12 L39 59 Q36 67 23 73 Q10 67 7 59 Z', 'url(#i)', 1.3) +
  hexes(SHIELD_HEX, 4.2) +
  line('M5 9 Q23 3 41 9', '#e3e9f0', 1.1, 'opacity="0.7"') +
  // 两道横的铁箍 + 中间的盾心
  P('M2 30 L44 30 L44 36 L2 36 Z', 'url(#m)', 1.3) + P('M2 42 L44 42 L44 46 L2 46 Z', 'url(#m)', 1.2) +
  [5, 15, 31, 41].map((x) => rivet(x, 33) + rivet(x, 44)).join('') +
  `<circle cx="23" cy="38.5" r="7" fill="url(#m)" stroke="${O}" stroke-width="1.5"/>` +
  `<circle cx="23" cy="38.5" r="3.8" fill="#262a32" stroke="${O}" stroke-width="1"/>` + dot(23, 38.5, 1.8, CYAN) +
  // 竖着的琥珀色灯条
  neon('M23 13 L23 26', AMBER, '#fff3c4', 0.9) + neon('M23 51 L23 66', AMBER, '#fff3c4', 0.9) +
  rust(37, 55, 2.2, 4) + rust(10, 21, 1.8, 1.2) + rust(30, 70, 1.6, 1.1) +
  rivet(5.5, 10) + rivet(40.5, 10) + rivet(5.5, 58) + rivet(40.5, 58) + rivet(23, 75));

items.sword_back = svg(22, 100,
  lg('b', [[0, '#eef3f8'], [0.48, '#a7b3c2'], [0.52, '#5d6876'], [1, '#2e343d']], 'h') + lg('g', GUN),
  P('M6 23 L16 23 L16 86 L11 97 L6 86 Z', 'url(#b)', 1.4) +
  neon('M15 26 L15 85 L11 94', BLOOD, '#ffd0d6', 0.7) +
  line('M8.5 30 L8.5 50', '#ffffff', 0.8, 'opacity="0.6"') +
  line('M7 40 L10 40 M7 60 L10 60', O, 0.6) +
  P('M1 18 L21 18 L21 24 L1 24 Z', 'url(#g)', 1.3) + dot(11, 21, 1.1, BLOOD) +
  P('M8 4 L14 4 L14 19 L8 19 Z', '#1d1f26', 1.2) +
  line('M8 7 L14 9 M8 11 L14 13 M8 15 L14 17', '#4a4f5c', 0.9) +
  `<circle cx="11" cy="4" r="3.5" fill="url(#g)" stroke="${O}" stroke-width="1.3"/>` + rivet(11, 4, 1.1));


// ================= 钢誓动力甲（一整套重甲）=================
// 厚重的板甲：深石板灰陶钢 + 黄铜包边 + 红色目镜 + 琥珀色能量灯。全套 7 件，背包能二段跳
const PLATE = [[0, '#8593a3'], [0.4, '#4f5b6a'], [1, '#232a33']];
const PLATE_D = [[0, '#4f5b6a'], [1, '#1b2028']];
const BRASS = [[0, '#f6dc8c'], [0.5, '#b8862e'], [1, '#5e400f']];
const brassLine = (d, w = 1.2) => line(d, '#d9a640', w) + line(d, '#fff0b8', w * 0.35, 'opacity="0.8"');

// 头盔：圆顶 + 前凸的格栅面甲 + 一只红色目镜
items.pa_helm = svg(46, 46,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS),
  P('M5 36 Q1 14 13 6 Q23 0 33 4 Q41 8 42 18 L42 30 Q38 39 28 41 L12 41 Z', 'url(#m)') +
  line('M12 10 Q21 4 31 7', '#c9d3de', 1.4, 'opacity="0.7"') +
  // 头顶的加固脊
  P('M15 5 Q24 1 33 5 L32 8 Q24 5 16 8 Z', 'url(#b)', 1) +
  // 面甲
  P('M29 15 L45 18 L45 32 L36 39 L28 37 Z', 'url(#d)', 1.4) +
  line('M37 30 V37 M40 29.5 V35.5 M43 29 V33.5', '#0b0a10', 1.3) +
  line('M36.5 29 L44 28', '#9aa6b5', 0.7) +
  // 目镜
  `<ellipse cx="38" cy="22.5" rx="5" ry="3" fill="#1a0508" stroke="${O}" stroke-width="1"/>` +
  neon('M34.5 22.5 L41.5 22.5', BLOOD, '#ffd0d6', 1.1) +
  // 颈环
  P('M8 37 L30 38 L29 43 L9 43 Z', 'url(#b)', 1.2) +
  rivet(14, 40.3) + rivet(22, 40.5) + rivet(10, 24) + dot(20, 15, 1, AMBER));

// 胸甲：宽厚的板甲 + 护颈 + 胸口能源核 + 腹甲分段
items.pa_chest = svg(54, 64,
  lg('m', PLATE, 'h') + lg('d', PLATE_D) + lg('b', BRASS),
  P('M2 13 Q27 2 52 13 L48 51 Q27 60 6 51 Z', 'url(#m)') +
  // 护颈
  P('M13 6 Q27 -1 41 6 L39 14 Q27 9 15 14 Z', 'url(#d)', 1.3) +
  brassLine('M4 15 Q27 5 50 15') +
  // 胸口能源核：一圈黄铜 + 琥珀色的芯 + 左右两道 V 形饰条
  `<circle cx="29" cy="27" r="7.5" fill="url(#b)" stroke="${O}" stroke-width="1.3"/>` +
  `<circle cx="29" cy="27" r="4.6" fill="#1a1206" stroke="${O}" stroke-width="0.9"/>` +
  dot(29, 27, 2.4, AMBER) +
  brassLine('M8 22 L19 27 L8 32', 1.4) + brassLine('M50 22 L39 27 L50 32', 1.4) +
  // 腹甲分段
  P('M10 40 Q27 45 44 40 L43 46 Q27 51 11 46 Z', 'url(#d)', 1.1) +
  P('M12 47 Q27 52 42 47 L41 52 Q27 57 13 52 Z', 'url(#d)', 1.1) +
  line('M8 20 Q6 32 9 44', '#c9d3de', 1, 'opacity="0.5"') +
  rust(44, 36, 2.4, 1.3) +
  rivet(9, 17) + rivet(45, 17) + rivet(17, 43) + rivet(37, 43));

// 动力肩甲：罩住肩关节的巨大圆壳（贴在上臂，左端 = 肩）
items.pa_pauldron = svg(38, 32,
  lg('m', PLATE) + lg('b', BRASS),
  P('M1 16 Q1 2 16 2 Q34 2 37 14 Q37 26 26 30 L6 30 Q1 27 1 16 Z', 'url(#m)') +
  P('M3 25 Q20 31 35 23 L35 27 Q22 33 4 29 Z', 'url(#b)', 1.1) +
  line('M6 7 Q16 3 28 5', '#d6dee8', 1.4, 'opacity="0.75"') +
  // 肩甲上的徽记：一个原创的方形能源纹
  `<rect x="14" y="10" width="10" height="10" rx="1.5" transform="rotate(45 19 15)" fill="#1d2129" stroke="${O}" stroke-width="1"/>` +
  dot(19, 15, 1.6, AMBER) +
  rivet(6, 15) + rivet(32, 13) + rust(30, 20, 2, 1.2));

// 动力护臂（前臂）
items.pa_vambrace = svg(28, 20,
  lg('m', PLATE) + lg('b', BRASS),
  P('M2 2.5 L26 1.5 L27 18.5 L2 17.5 Z', 'url(#m)') +
  P('M2 2.5 L6 2.3 L6 17.7 L2 17.5 Z', 'url(#b)', 1) +
  line('M14 2 V18', O, 1.1) +
  line('M7 4.5 L25 4', '#d6dee8', 0.9, 'opacity="0.7"') +
  `<rect x="16.5" y="8" width="7" height="4.4" rx="0.6" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M17.5 10.2 L22.5 10.2', AMBER, '#fff3c4', 0.8) + rivet(10, 10));

// 动力拳套：比手大一圈的方头拳 + 指节上的能量线圈
items.pa_gauntlet = svg(30, 28,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS),
  P('M1 7 L12 4 L12 24 L1 21 Z', 'url(#d)', 1.3) +
  P('M10 2 L26 3 Q29 4 29 8 L29 21 Q29 25 25 25 L10 26 Z', 'url(#m)', 1.6) +
  line('M24 4 V25', O, 1) +
  [7.5, 12.5, 17.5, 22].map((y) => line(`M24.5 ${y} L28.5 ${y}`, '#0b0a10', 0.8)).join('') +
  neon('M14 8 L14 21', AMBER, '#fff3c4', 0.9) + neon('M19 7.5 L19 21.5', AMBER, '#fff3c4', 0.9) +
  P('M10 2 L13 2 L13 26 L10 26 Z', 'url(#b)', 1) +
  rivet(5, 10) + rivet(5, 18));

// 大腿甲
items.pa_cuisse = svg(40, 22,
  lg('m', PLATE) + lg('b', BRASS),
  P('M2 3 Q20 0 38 3 L37 19 Q20 22 3 19 Z', 'url(#m)') +
  brassLine('M5 4.5 Q20 2 35 4.5') +
  line('M20 2 V20.5', O, 1) + line('M6 8 L18 7', '#d6dee8', 0.9, 'opacity="0.7"') +
  rivet(10, 14) + rivet(30, 14) + rust(26, 9, 2, 1.1));

// 护胫：前面一块厚护膝
items.pa_greaves = svg(44, 22,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS),
  P('M3 3 L42 4 L42 18 L3 19 Z', 'url(#m)') +
  P('M1 1 Q9 -1 12 4 L12 18 Q9 23 1 21 Z', 'url(#b)', 1.2) +
  line('M16 6 L40 6.5', '#d6dee8', 0.9, 'opacity="0.7"') +
  line('M27 4 V18.5', O, 1) +
  `<rect x="30" y="10" width="9" height="4" rx="0.6" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M31 12 L38 12', AMBER, '#fff3c4', 0.8) + rivet(6.5, 11, 1.1));

// 喷气腿甲：护胫 + 小腿肚后面一个推进舱，喷口在脚踝上方、朝下偏后（图片 +y 是小腿后侧）。
// 喷口位置 [41, 23]，火焰方向在 equipment.ts 里用 thrustDir 转过来
items.pa_jetgreaves = svg(44, 28,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS) + rg('j', [[0, '#fff3c4'], [0.4, AMBER, 0.9], [1, AMBER, 0]]),
  // 推进舱（画在护胫后面）
  P('M15 16 L34 16 Q37 17 37 20 L37 25 Q36 27 33 27 L17 27 Q14 26 14 23 Z', 'url(#d)', 1.3) +
  P('M35 18 L41 19.5 L42.5 26 L36 26.5 Z', 'url(#b)', 1.1) +
  `<ellipse cx="41.5" cy="23" rx="1.6" ry="3" fill="url(#j)"/>` +
  line('M18 21.5 L33 21.5', '#3b4250', 1) + line('M18 24 L33 24', '#3b4250', 1) +
  // 护胫本体（和动力甲护胫一样）
  P('M3 3 L42 4 L42 18 L3 19 Z', 'url(#m)') +
  P('M1 1 Q9 -1 12 4 L12 18 Q9 23 1 21 Z', 'url(#b)', 1.2) +
  line('M16 6 L40 6.5', '#d6dee8', 0.9, 'opacity="0.7"') +
  line('M27 4 V18.5', O, 1) +
  `<rect x="30" y="9" width="9" height="4" rx="0.6" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M31 11 L38 11', AMBER, '#fff3c4', 0.8) + dot(20, 11, 1, AMBER) + rivet(6.5, 11, 1.1));

// 战靴：厚底、方头、脚背一块甲片
items.pa_boots = svg(32, 22,
  lg('m', PLATE) + lg('s', [[0, '#2a2c33'], [1, '#121216']]) + lg('b', BRASS),
  P('M1 1 L13 1 L14 8 L27 9 Q31 10 31 15 L31 16 L1 16 Z', 'url(#m)') +
  P('M15 8.5 L27 9 Q31 10 31 15 L16 15 Z', 'url(#b)', 1.1) +
  P('M0.5 15 L31.5 15 L31.5 21 L0.5 21 Z', 'url(#s)', 1.4) +
  line('M4 21 V18 M9 21 V18 M14 21 V18 M19 21 V18 M24 21 V18', '#3c3f48', 1) +
  line('M3 3 L3 12', '#c9d3de', 1.1, 'opacity="0.6"') +
  rivet(7, 5) + rivet(7, 11));

// 动力背包：方箱 + 两根朝下的推进器喷口（喷口里一圈琥珀色），上面两根排气管
items.pa_jumppack = svg(44, 62,
  lg('m', PLATE, 'h') + lg('d', PLATE_D) + lg('b', BRASS) + rg('j', [[0, '#fff3c4'], [0.4, AMBER, 0.9], [1, AMBER, 0]]),
  // 排气管
  P('M8 2 L13 2 L13 14 L8 14 Z', 'url(#d)', 1.1) + P('M17 0 L22 0 L22 12 L17 12 Z', 'url(#d)', 1.1) +
  // 主体
  P('M3 10 L38 8 Q42 9 42 14 L41 40 Q40 44 36 44 L6 45 Q2 44 2 40 Z', 'url(#m)') +
  brassLine('M4 13 L38 11') + brassLine('M4 41 L38 40') +
  `<rect x="12" y="19" width="16" height="13" rx="1.5" fill="#1d2129" stroke="${O}" stroke-width="1.1"/>` +
  [22.5, 26, 29.5].map((y) => line(`M14 ${y} L26 ${y}`, '#3b4250', 1)).join('') +
  dot(34, 18, 1.3, AMBER) +
  // 两个推进器
  P('M5 44 L15 44 L17 54 L3 54 Z', 'url(#d)', 1.2) + P('M21 44 L31 44 L33 54 L19 54 Z', 'url(#d)', 1.2) +
  P('M3 53 L17 53 L16 57 L4 57 Z', 'url(#b)', 1) + P('M19 53 L33 53 L32 57 L20 57 Z', 'url(#b)', 1) +
  `<ellipse cx="10" cy="59" rx="5" ry="3" fill="url(#j)"/><ellipse cx="26" cy="59" rx="5" ry="3" fill="url(#j)"/>` +
  rivet(6, 16) + rivet(6, 37) + rivet(36, 37) + rust(33, 28, 2.4, 1.4));


// ================= 铁舞竞速义体（高速轮滑格斗用的轻型义体）=================
// 珍珠白陶瓷外壳 + 深色关节 + 深红霓虹。轻、窄、流线型
const PEARL = [[0, '#ffffff'], [0.45, '#d5dbe4'], [1, '#808a98']];
const JOINT = [[0, '#4a5060'], [1, '#191c24']];
const CRIMSON = '#ff2a4a';

// 竞速头盔：贴头的半盔 + 横贯双眼的长条护目镜
items.mb_visor = svg(46, 44,
  lg('p', PEARL) + lg('j', JOINT),
  P('M4 30 Q2 12 14 5 Q26 0 35 6 Q40 10 40 16 L30 17 L28 30 Q18 36 6 34 Z', 'url(#p)') +
  line('M12 9 Q22 4 32 8', '#ffffff', 1.4, 'opacity="0.9"') +
  // 后脑的散热鳍
  P('M3 18 L-1 22 L3 26 Z', 'url(#j)', 1) +
  // 护目镜
  P('M24 15 L45 17 Q45 23 41 24 L24 24 Z', '#1a0508', 1.4) +
  neon('M26 19.5 L43 20', CRIMSON, '#ffd0d6', 1.2) +
  line('M10 28 Q18 31 26 29', CRIMSON, 0.8, 'opacity="0.7"') +
  rivet(9, 20) + dot(16, 13, 0.9, CRIMSON));

// 竞速义体：窄腰的胸甲 + 腹部的分节 + 两道红线
items.mb_suit = svg(50, 62,
  lg('p', PEARL, 'h') + lg('j', JOINT),
  P('M5 12 Q25 4 45 12 L40 34 Q35 40 34 52 Q25 57 16 52 Q15 40 10 34 Z', 'url(#p)') +
  P('M16 37 Q25 41 34 37 L33 51 Q25 55 17 51 Z', 'url(#j)', 1.1) +
  line('M17 42 Q25 45 33 42 M17 47 Q25 50 33 47', '#5a6070', 0.9) +
  neon('M10 15 Q16 26 22 30', CRIMSON, '#ffd0d6', 0.9) + neon('M40 15 Q34 26 28 30', CRIMSON, '#ffd0d6', 0.9) +
  line('M12 14 Q25 8 38 14', '#ffffff', 1.3, 'opacity="0.9"') +
  `<circle cx="25" cy="24" r="3" fill="#1a0508" stroke="${O}" stroke-width="0.9"/>` + dot(25, 24, 1.3, CRIMSON) +
  rivet(9, 18) + rivet(41, 18));

// 腕刃：前臂护甲上折叠的一片长刃（刃尖越过手腕）
items.mb_blades = svg(40, 20,
  lg('p', PEARL) + lg('c', CHROME),
  P('M6 2 L38 7 L40 9 L26 9 L6 7 Z', 'url(#c)', 1.1) +
  line('M9 3.6 L36 7.6', '#ffffff', 0.7, 'opacity="0.9"') +
  P('M2 6 L27 5.5 L27 17 L2 16 Z', 'url(#p)', 1.4) +
  line('M14 6 V16.5', O, 0.9) +
  neon('M5 13 L24 13', CRIMSON, '#ffd0d6', 0.7) + rivet(8, 9.5) + rivet(20, 9.5));

// 铁舞掌甲：贴手的薄甲手套，掌心一点红光
items.mb_knuckles = svg(24, 20,
  lg('p', PEARL) + lg('j', JOINT),
  P('M1 4 L9 3 L9 17 L1 16 Z', 'url(#j)', 1.2) +
  P('M8 2 L20 3 Q23 4 23 7 L23 14 Q23 17 20 17 L8 18 Z', 'url(#p)', 1.4) +
  line('M18 3.5 V17', O, 0.8) +
  line('M19 6.5 L22.5 6.5 M19 10 L22.5 10 M19 13.5 L22.5 13.5', '#5a6070', 0.7) +
  dot(13, 10, 1.2, CRIMSON));

// 轮滑护胫：流线型的长护胫
items.mb_greaves = svg(44, 20,
  lg('p', PEARL) + lg('j', JOINT),
  P('M2 4 Q22 1 42 4 L42 16 Q22 19 2 16 Z', 'url(#p)') +
  P('M1 2 Q7 0 10 4 L10 16 Q7 20 1 18 Z', 'url(#j)', 1.1) +
  line('M14 5 Q26 3 40 5.5', '#ffffff', 1, 'opacity="0.9"') +
  neon('M14 12 L38 12', CRIMSON, '#ffd0d6', 0.8));

// 高速轮刃靴：靴底一排四个直排轮
items.mb_skates = svg(36, 26,
  lg('p', PEARL) + lg('j', JOINT),
  P('M1 1 L12 1 L13 8 L27 9 Q32 10 32 14 L32 16 L1 16 Z', 'url(#p)') +
  P('M1 15 L33 15 L33 18 L1 18 Z', 'url(#j)', 1.2) +
  [5, 13, 21, 29].map((x) => `<circle cx="${x}" cy="21.5" r="3.6" fill="#1d2129" stroke="${O}" stroke-width="1"/><circle cx="${x}" cy="21.5" r="1.4" fill="#9aa3b0"/>`).join('') +
  neon('M14 12 L30 12.5', CRIMSON, '#ffd0d6', 0.8) +
  line('M3 3 L3 13', '#ffffff', 1, 'opacity="0.9"') + rivet(7, 8));

// ================================================================ 45 度图（<名字>_q）
// 从斜前方看的样子，尺寸、朝向（面朝右）和挂点都与侧面图相同。要点：靠镜头的一侧更宽、
// 正面的东西（宝石、衣襟、指节）从边缘挪到中间偏前、能看到一点另一侧。
// 每件内置装备都要有一张：src/data/equipment.ts 会给所有部件自动挂上 <名字>_q.svg，tests/yaw.test.ts 检查有没有漏。

// 炎冠：头箍绕成弧形，前排火焰亮、后排火焰暗，宝石转到正面
items.crown_flame_q = svg(44, 48,
  lg('f', FLAME) + lg('b', GUN) + lg('d', [[0, '#ffb347'], [0.6, '#b3380f'], [1, '#5a120c']]),
  P('M9 16 Q7 9 12 5 Q13 11 17 11 Q17 6 21 3 Q23 9 27 10 Q30 6 34 6 Q32 11 36 16 Z', 'url(#d)', 1) +
  P('M6 18 Q3 9 9 3 Q11 11 15 12 Q15 5 21 0 Q24 9 28 11 Q31 5 37 4 Q34 11 39 18 Z', 'url(#f)', 1.1) +
  `<path d="M12 18 Q12 12 15 9 Q17 14 21 13 Q23 8 26 6 Q27 13 33 18 Z" fill="#fff3a8" opacity="0.75"/>` +
  P('M5 15 Q22 20 39 14 L39 20 Q22 26 5 21 Z', 'url(#b)', 1.4) +
  line('M6 16.5 Q22 21.5 38 15.5', '#e3e9f0', 0.8, 'opacity="0.6"') +
  line('M13 17.5 V23.2 M32 16.8 V22.6', O, 0.8) +
  dot(25, 21, 1.7, FIRE) + rivet(9, 19) + rivet(17, 21.3) + rivet(35.5, 18.6));

// 火纹战袍：衣襟从正中挪到偏前，远侧的一片压暗，近侧肩头有一道受光
items.robe_flame_q = svg(52, 68,
  lg('r', [[0, '#3a100e'], [0.3, '#5a1a16'], [1, '#2a0c0b']], 'h') + lg('f', [[0, '#fff3a8'], [0.3, '#ffb347'], [0.7, '#ff5a1f'], [1, '#8a1410']]),
  P('M5 12 Q26 4 47 10 L47 64 Q26 68 5 64 Z', 'url(#r)') +
  `<path d="M5 12 Q10 9 15 8 L16 65 Q10 65 5 64 Z" fill="#000" opacity="0.28"/>` +
  line('M15.5 9 L16.5 47', '#1a0606', 1) +
  `<path d="M5 64 Q8 52 12 56 Q14 46 19 52 Q23 42 28 52 Q32 44 36 55 Q41 47 43 57 Q46 54 47 64 Q26 68 5 64 Z" fill="${FIRE}" opacity="0.3" transform="translate(0 -2)"/>` +
  P('M5 64 Q8 52 12 56 Q14 46 19 52 Q23 42 28 52 Q32 44 36 55 Q41 47 43 57 Q46 54 47 64 Q26 68 5 64 Z', 'url(#f)', 1.2) +
  line('M34 8 Q36 28 34 47', '#1a0606', 1.4) + neon('M32 10 Q34 28 32 46', FIRE, '#ffe9b0', 0.7) + neon('M36.5 10 Q38.5 28 36.5 46', FIRE, '#ffe9b0', 0.7) +
  line('M40 12 Q44 13 45.5 18', '#c9584a', 1, 'opacity="0.7"') +
  `<path d="M5 47 Q26 50 47 46.5 L47 51.5 Q26 55 5 52 Z" fill="#140808" stroke="${O}" stroke-width="1"/>` +
  `<rect x="30.5" y="47" width="7.5" height="6.5" rx="1" fill="#6a727e" stroke="${O}" stroke-width="0.9"/>`);

// 炎拳套：指节那一面转过来了，三道散热口整面可见，拳背在后面缩短
items.gauntlet_flame_q = svg(26, 26,
  lg('f', FLAME) + lg('m', [[0, '#5a2a26'], [0.5, '#3a1d1c'], [1, '#1e1012']]),
  P('M3 9 Q4 3 8 1 Q9 6 12 5 Q14 0 18 1 Q17 6 21 7 Q25 6 25 10 Z', 'url(#f)', 1.1) +
  P('M3 8 L16 7 Q23 7 24.5 11 L24.5 20 Q23 24 16 24 L3 24 Z', 'url(#m)') +
  P('M12.5 8.5 L23.5 9.5 L23.5 21.5 L12.5 22.5 Z', '#2a1415', 1) +
  line('M14.5 12.3 L22 12.6 M14.5 15.8 L22 15.8 M14.5 19.3 L22 19', FIRE, 1.6) +
  line('M14.5 12.3 L22 12.6 M14.5 15.8 L22 15.8 M14.5 19.3 L22 19', '#ffd27a', 0.5) +
  neon('M5 12 Q8 15 11 12', FIRE, '#ffe9b0', 0.9) + rivet(5.5, 20, 0.7) + rivet(10, 20.5, 0.7));

// 疾风靴：鞋头朝镜头转过来，变短变圆，鞋头的护片整面可见
items.boots_wind_q = svg(30, 22,
  lg('b', [[0, '#2f3f4a'], [1, '#141b22']]) + rg('j', [[0, '#e9fffb'], [0.4, TEAL, 0.9], [1, TEAL, 0]]),
  `<ellipse cx="3.2" cy="15" rx="2.6" ry="3.6" fill="url(#j)"/>` +
  P('M5 2 L10 1 L11 6 L6 6 Z', '#3a4a56', 1.2) + neon('M7.5 2.5 L9 5', TEAL, '#e9fffb', 0.6) +
  P('M4 5 L15 5 L16 10 L21 11 Q26.5 12 26 18 L4 18 Z', 'url(#b)') +
  P('M17 10.6 L21 11 Q26.5 12 26 18 L17 18 Q15.5 14 17 10.6 Z', '#3f5361', 1.2) +
  P('M3 12 L6 12 L6 18 L3 18 Z', '#5d6876', 1.2) +
  P('M3.5 18 L26.5 18 Q27 20 26 21 L3.5 21 Z', '#101116', 1.3) +
  neon('M7 9 L14 9 L16 14', TEAL, '#e9fffb', 0.9) + neon('M19 14.5 Q22.5 14 24 16', TEAL, '#e9fffb', 0.8) + rivet(10, 15));

// 远侧 / 转过去的一面压暗
const shadeQ = (d, o = 0.25) => `<path d="${d}" fill="#000" opacity="${o}"/>`;

// ---------- 脚 ----------
items.boots_iron_q = svg(28, 18,
  lg('m', GUN) + lg('s', [[0, '#2a2c33'], [1, '#121216']]),
  P('M1 1 L12 1 L13 7 L20 8 Q24.5 9 24.5 13 L24.5 14 L1 14 Z', 'url(#m)') +
  P('M15.5 7.6 L20 8 Q24.5 9 24.5 14 L15.5 14 Q14 11 15.5 7.6 Z', '#7b8490', 1.2) +
  P('M0.5 13 L25 13 Q25.6 15 25 17 L0.5 17 Z', 'url(#s)', 1.4) +
  line('M3 17 L3 15 M7 17 L7 15 M11 17 L11 15 M15 17 L15 15 M19 17 L19 15', '#3c3f48', 1) +
  line('M3 3 L3 11', '#2b3038', 2.2) + line('M3 3 L3 7', '#c8d1dc', 1) +
  rust(11, 10.5, 1.8, 1) + rivet(7, 4) + rivet(7, 10) +
  neon('M17.5 11.5 Q21 10.8 23 12.4', AMBER, '#fff3c4', 0.9));

items.pa_boots_q = svg(32, 22,
  lg('m', PLATE) + lg('s', [[0, '#2a2c33'], [1, '#121216']]) + lg('b', BRASS),
  P('M1 1 L13 1 L14 8 L23 9 Q28 10 28 15 L28 16 L1 16 Z', 'url(#m)') +
  P('M16.5 8.4 L23 9 Q28 10 28 15.5 L16.5 15.5 Q15 12 16.5 8.4 Z', 'url(#b)', 1.1) +
  line('M19 10.5 Q23.5 10.6 26 13', '#fff0b8', 0.7, 'opacity="0.7"') +
  P('M0.5 15 L28.5 15 Q29.2 18 28.5 21 L0.5 21 Z', 'url(#s)', 1.4) +
  line('M4 21 V18 M9 21 V18 M14 21 V18 M19 21 V18 M24 21 V18', '#3c3f48', 1) +
  line('M3 3 L3 12', '#c9d3de', 1.1, 'opacity="0.6"') +
  rivet(7, 5) + rivet(7, 11));

items.mb_skates_q = svg(36, 26,
  lg('p', PEARL) + lg('j', JOINT),
  P('M1 1 L12 1 L13 8 L24 9 Q29 10 29 14 L29 16 L1 16 Z', 'url(#p)') +
  P('M17 8.5 L24 9 Q29 10 29 15 L17 15 Q15.8 12 17 8.5 Z', '#eef1f5', 1.1) +
  P('M1 15 L30 15 L30 18 L1 18 Z', 'url(#j)', 1.2) +
  [5, 12, 19, 26].map((x) => `<ellipse cx="${x}" cy="21.5" rx="3" ry="3.6" fill="#1d2129" stroke="${O}" stroke-width="1"/><ellipse cx="${x + 0.6}" cy="21.5" rx="1" ry="1.4" fill="#9aa3b0"/>`).join('') +
  neon('M14 12 L20 12.3', CRIMSON, '#ffd0d6', 0.8) + neon('M20 12.6 Q24.5 12 27 13.6', CRIMSON, '#ffd0d6', 0.7) +
  line('M3 3 L3 13', '#ffffff', 1, 'opacity="0.9"') + rivet(7, 8));

// ---------- 小臂 ----------
items.bracer_iron_q = svg(28, 18,
  lg('m', GUN),
  P('M3 2.5 L26 2 L26 16 L3 15.5 Z', 'url(#m)') +
  shadeQ('M3 12 L26 12.4 L26 16 L3 15.5 Z') +
  line('M10 2.4 V15.6 M19 2.2 V15.8', O, 1.2) +
  line('M4 3.8 L25 3.3', '#dfe6ee', 0.9, 'opacity="0.7"') +
  rust(14, 11, 3, 1.1) +
  rivet(6.5, 7) + rivet(22.5, 4.6) + rivet(22.5, 10) +
  `<rect x="11.5" y="5" width="6" height="4" rx="0.5" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M12.5 7 L16.5 7', AMBER, '#fff3c4', 0.8));

items.neuro_bracer_q = svg(28, 18,
  lg('m', [[0, '#3a4250'], [0.5, '#232833'], [1, '#14171e']]),
  P('M3 2.5 L26 2 L26 16 L3 15.5 Z', 'url(#m)') +
  shadeQ('M3 12.2 L26 12.6 L26 16 L3 15.5 Z', 0.3) +
  line('M5 4 L10 4 L12 6.5 L17 6.5 M5 11 L9 11 L11 8.6 L15 8.6 M18 11 L23 11', TEAL, 0.6, 'opacity="0.55"') +
  line('M3.5 3.4 L25.5 2.9', '#7a8494', 0.8, 'opacity="0.6"') +
  [8, 14, 20].map((x) => dot(x, 7.3, 0.9, TEAL)).join('') +
  rivet(5, 7.3) + rivet(24, 7.3));

items.bracer_flame_q = svg(28, 26,
  lg('f', FLAME) + lg('m', [[0, '#5a2a26'], [0.5, '#3a1d1c'], [1, '#1e1012']]),
  P('M5 10 Q6 4 8 2 Q10 6 12 6 Q13 2 17 0 Q17 6 20 7 Q22 2 26 3 Q24.5 8 26 10 Z', 'url(#f)', 1.2) +
  P('M3 9 L26 9 L26 23 L3 23 Z', 'url(#m)') +
  shadeQ('M3 19.6 L26 19.6 L26 23 L3 23 Z', 0.3) +
  [6, 10, 14, 18, 22].map((x) => `<rect x="${x - 1.2}" y="11" width="2.4" height="7.4" rx="0.8" fill="#16090a" stroke="${O}" stroke-width="0.6"/>` + line(`M${x} 12.2 L${x} 17.2`, FIRE, 1.4) + line(`M${x} 12.9 L${x} 16.5`, '#ffd27a', 0.5)).join('') +
  line('M3 10.3 L26 10.3', '#8a4a40', 0.9) + rivet(4.8, 21.3, 0.7) + rivet(24.2, 21.3, 0.7));

items.pa_pauldron_q = svg(38, 32,
  lg('m', PLATE) + lg('b', BRASS),
  P('M1 16 Q1 2 16 2 Q34 2 37 14 Q37 26 26 30 L6 30 Q1 27 1 16 Z', 'url(#m)') +
  shadeQ('M1 16 Q1 8 6 4.5 Q4.5 14 6 25 L6 30 Q1 27 1 16 Z', 0.28) +
  P('M3 25 Q20 31 35 23 L35 27 Q22 33 4 29 Z', 'url(#b)', 1.1) +
  line('M9 6.5 Q19 3 31 6.5', '#d6dee8', 1.4, 'opacity="0.75"') +
  `<rect x="17" y="9.5" width="10" height="10" rx="1.5" transform="rotate(45 22 14.5)" fill="#1d2129" stroke="${O}" stroke-width="1"/>` +
  dot(22, 14.5, 1.6, AMBER) +
  rivet(9, 15.5) + rivet(33, 14) + rust(31, 20, 1.8, 1.1));

items.pa_vambrace_q = svg(28, 20,
  lg('m', PLATE) + lg('b', BRASS),
  P('M2 2.5 L26 1.5 L27 18.5 L2 17.5 Z', 'url(#m)') +
  shadeQ('M2 14 L26.8 14.6 L27 18.5 L2 17.5 Z') +
  P('M2 2.5 L8 2.2 L8 17.8 L2 17.5 Z', 'url(#b)', 1) +
  line('M15.5 2 V18', O, 1.1) +
  line('M9 4 L25 3.5', '#d6dee8', 0.9, 'opacity="0.7"') +
  `<rect x="17.5" y="6" width="7" height="4.4" rx="0.6" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M18.5 8.2 L23.5 8.2', AMBER, '#fff3c4', 0.8) + rivet(11.5, 8));

items.mb_blades_q = svg(40, 20,
  lg('p', PEARL) + lg('c', CHROME),
  P('M6 1 L38 5 L40 9 L26 9.5 L6 7.5 Z', 'url(#c)', 1.1) +
  line('M9 2.8 L36 6.4', '#ffffff', 0.7, 'opacity="0.9"') +
  line('M9 5.8 L33 8.2', '#5d6876', 0.6, 'opacity="0.8"') +
  P('M2 6 L27 5.5 L27 17 L2 16 Z', 'url(#p)', 1.4) +
  shadeQ('M2 13.2 L27 13.8 L27 17 L2 16 Z', 0.2) +
  line('M15.5 6 V16.5', O, 0.9) +
  neon('M5 11.3 L24 11.3', CRIMSON, '#ffd0d6', 0.7) + rivet(8, 8.3) + rivet(21, 8.3));

// ---------- 手 ----------
items.gauntlet_iron_q = svg(22, 20,
  lg('m', GUN) + lg('k', GUN_D),
  P('M1 3 L11 2 L11 18 L1 17 Z', 'url(#m)') +
  P('M10 2 L18.5 2.5 Q21 3 21 6 L21 14 Q21 17 18.5 17.5 L10 18 Z', 'url(#k)') +
  line('M11 6.5 L20.5 6.5 M11 10 L20.5 10 M11 13.5 L20.5 13.5', O, 0.9) + line('M15.6 2.4 V17.6', O, 0.7) +
  line('M3 6 L9 6', '#1a1c22', 2.4) + line('M3 6 L6.5 6', '#d6dde6', 1) +
  line('M3.5 4.4 L10 4', '#e3e9f0', 0.8, 'opacity="0.6"') +
  rivet(4, 12) + rivet(8, 12) +
  neon('M3.5 15 L8.5 15', AMBER, '#fff3c4', 0.8));

items.claws_q = svg(44, 22,
  lg('c', CHROME) + lg('h', GUN_D),
  ['M12 3 L41 1.5 L12 7 Z', 'M12 9 L43 11 L12 13 Z', 'M12 15 L41 20.5 L12 19 Z'].map((d) => P(d, 'url(#c)', 1.1)).join('') +
  line('M14 5 L37 2.8 M14 11 L39 11 M14 17 L37 19', BLOOD, 1.8, 'opacity="0.35"') +
  line('M14 5 L37 2.8 M14 11 L39 11 M14 17 L37 19', '#ff8a9a', 0.5) +
  P('M1 4 L15 3 L15 19 L1 18 Z', 'url(#h)') +
  P('M10.5 3.3 L15 3 L15 19 L10.5 18.7 Z', '#3a404a', 1) +
  line('M2 7 L10 7 M2 15 L10 15', O, 0.8) +
  line('M3 11 L9 11', '#1a1c22', 2.2) + line('M3 11 L6 11', '#d6dde6', 0.9) +
  dot(12.7, 5.3, 0.8, BLOOD) + dot(12.7, 11, 0.8, BLOOD) + dot(12.7, 16.7, 0.8, BLOOD));

items.gloves_wind_q = svg(24, 20,
  lg('g', [[0, '#2f3f4a'], [1, '#141b22']]),
  line('M20.5 5 Q24 4 23.3 8 M20.5 11 Q24 11 23.3 15', TEAL, 2.4, 'opacity="0.3"') + line('M20.5 5 Q24 4 23.3 8 M20.5 11 Q24 11 23.3 15', TEAL, 0.9) +
  P('M1 3 L12 2.5 Q20 2.5 20.5 7 L20.5 13 Q20 17.5 12 17.5 L1 17 Z', 'url(#g)') +
  P('M10.5 4 L19.5 5 L19.5 15 L10.5 16 Z', '#4a5866', 1) +
  line('M11 8 L19.5 8.3 M11 12 L19.5 11.7', O, 0.7) + line('M15 4.5 V15.5', O, 0.6) +
  neon('M3 6 Q7 10 3 14', TEAL, '#e9fffb', 0.9) + rivet(8, 5) + rivet(8, 15));

items.pa_gauntlet_q = svg(30, 28,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS),
  P('M1 7 L10 4.5 L10 23.5 L1 21 Z', 'url(#d)', 1.3) +
  P('M8 2 L24 3 Q29 4 29 8 L29 21 Q29 25 24 25 L8 26 Z', 'url(#m)', 1.6) +
  P('M19 3.2 L24 3.4 Q28.6 4.2 28.6 8 L28.6 21 Q28.6 24.6 24 24.8 L19 25.2 Z', 'url(#d)', 1) +
  [7.5, 12.5, 17.5, 22].map((y) => line(`M19.6 ${y} L28.4 ${y}`, '#0b0a10', 0.8)).join('') +
  neon('M14.5 8 L14.5 21', AMBER, '#fff3c4', 0.9) +
  P('M8 2 L11 2 L11 26 L8 26 Z', 'url(#b)', 1) +
  rivet(4.5, 10) + rivet(4.5, 18));

items.mb_knuckles_q = svg(24, 20,
  lg('p', PEARL) + lg('j', JOINT),
  P('M1 4 L7.5 3 L7.5 17 L1 16 Z', 'url(#j)', 1.2) +
  P('M6.5 2 L19 3 Q23 4 23 7 L23 14 Q23 17 19 17 L6.5 18 Z', 'url(#p)', 1.4) +
  line('M14.5 3.2 V17.2', O, 0.8) +
  line('M15.3 6.5 L22.5 6.5 M15.3 10 L22.5 10 M15.3 13.5 L22.5 13.5', '#5a6070', 0.7) +
  dot(10.5, 10, 1.2, CRIMSON));

// ---------- 腿 ----------
items.greaves_iron_q = svg(44, 20,
  lg('m', GUN) + rg('k', [[0, '#a7b0bc'], [0.7, '#5a626d'], [1, '#30353e']]),
  P('M6 2.5 L41 2 Q42.5 2 42.5 4 L42.5 16 Q42.5 18 41 18 L6 17.5 Z', 'url(#m)') +
  shadeQ('M6 14 L42.5 14.4 L42.5 16 Q42.5 18 41 18 L6 17.5 Z') +
  line('M18 2.3 V17.7 M30 2.2 V17.8', O, 1) +
  line('M12 4.2 L40 3.8', '#e3e9f0', 0.9, 'opacity="0.7"') +
  rust(35, 12, 3, 1.2) + rivet(22, 12) + rivet(26, 12) +
  `<ellipse cx="7" cy="8.5" rx="6.4" ry="7.4" fill="url(#k)" stroke="${O}" stroke-width="1.6"/>` +
  `<ellipse cx="7.4" cy="8.5" rx="2.8" ry="3.2" fill="#1a1c22" stroke="${O}" stroke-width="0.8"/>` +
  dot(7.4, 8.5, 1.3, AMBER) +
  neon('M33 7.6 L39 7.6', AMBER, '#fff3c4', 0.8));

items.wraps_wind_q = svg(42, 18,
  lg('w', [[0, '#d9cfb4'], [1, '#9c927a']]),
  P('M3 3 L40 2.5 L40 15.5 L3 15 Z', 'url(#w)') +
  shadeQ('M3 12 L40 12.4 L40 15.5 L3 15 Z', 0.22) +
  line('M6 3 L13 15 M14 3 L21 15 M22 3 L29 15 M30 3 L37 15', '#7a705a', 1.1) +
  `<ellipse cx="20" cy="12" rx="3" ry="1.4" fill="#6d3a22" opacity="0.45"/>` +
  P('M3 5.5 L40 5.1 L40 9.5 L3 9.9 Z', '#1d252c', 1) +
  neon('M5 7.6 L38 7.3', TEAL, '#e9fffb', 0.8) +
  P('M31 4 L36 4 L36 11 L31 11 Z', '#5d6876', 0.9));

items.pa_cuisse_q = svg(40, 22,
  lg('m', PLATE) + lg('b', BRASS),
  P('M2 3 Q20 0 38 3 L37 19 Q20 22 3 19 Z', 'url(#m)') +
  shadeQ('M2.7 15 Q20 18 37.2 15 L37 19 Q20 22 3 19 Z') +
  brassLine('M5 4.5 Q20 2 35 4.5') +
  line('M24 2.2 V20.3', O, 1) + line('M6 7 L22 6', '#d6dee8', 0.9, 'opacity="0.7"') +
  rivet(12, 12.5) + rivet(32, 12) + rust(29, 8, 2, 1.1));

items.pa_greaves_q = svg(44, 22,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS),
  P('M3 3 L42 4 L42 18 L3 19 Z', 'url(#m)') +
  shadeQ('M3 15.2 L42 14.6 L42 18 L3 19 Z') +
  P('M1 0.5 Q10 -1.5 13 3.5 L13 16 Q10 21 1 19.5 Z', 'url(#b)', 1.2) +
  line('M17 5.5 L40 6', '#d6dee8', 0.9, 'opacity="0.7"') +
  line('M28 4 V18.5', O, 1) +
  `<rect x="31" y="8" width="9" height="4" rx="0.6" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M32 10 L39 10', AMBER, '#fff3c4', 0.8) + rivet(7, 9.5, 1.1));

items.pa_jetgreaves_q = svg(44, 28,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS) + rg('j', [[0, '#fff3c4'], [0.4, AMBER, 0.9], [1, AMBER, 0]]),
  P('M16 15 L34 15 Q37 16 37 19 L37 24 Q36 26 33 26 L18 26 Q15 25 15 22 Z', 'url(#d)', 1.3) +
  shadeQ('M16 22 L37 22 L37 24 Q36 26 33 26 L18 26 Q15 25 15 22 Z', 0.3) +
  P('M35 17 L41 18.5 L42.5 25 L36 25.5 Z', 'url(#b)', 1.1) +
  `<ellipse cx="41.5" cy="22" rx="1.4" ry="2.8" fill="url(#j)"/>` +
  line('M19 20.5 L33 20.5', '#3b4250', 1) +
  P('M3 3 L42 4 L42 18 L3 19 Z', 'url(#m)') +
  shadeQ('M3 15.2 L42 14.6 L42 18 L3 19 Z') +
  P('M1 0.5 Q10 -1.5 13 3.5 L13 16 Q10 21 1 19.5 Z', 'url(#b)', 1.2) +
  line('M17 5.5 L40 6', '#d6dee8', 0.9, 'opacity="0.7"') +
  line('M28 4 V18.5', O, 1) +
  `<rect x="31" y="8" width="9" height="4" rx="0.6" fill="#15161c" stroke="${O}" stroke-width="0.8"/>` +
  neon('M32 10 L39 10', AMBER, '#fff3c4', 0.8) + dot(21, 10, 1, AMBER) + rivet(7, 9.5, 1.1));

items.mb_greaves_q = svg(44, 20,
  lg('p', PEARL) + lg('j', JOINT),
  P('M2 4 Q22 1 42 4 L42 16 Q22 19 2 16 Z', 'url(#p)') +
  shadeQ('M2 13 Q22 16 42 13 L42 16 Q22 19 2 16 Z', 0.2) +
  P('M1 1 Q8 -1 11.5 3.5 L11.5 15 Q8 19 1 17 Z', 'url(#j)', 1.1) +
  line('M15 5.4 Q27 3.6 40 5.8', '#ffffff', 1, 'opacity="0.9"') +
  neon('M15 10.4 L38 10.4', CRIMSON, '#ffd0d6', 0.8));

// ---------- 头 ----------
// 铁盔（45 度）：护鼻条转到两眼中间，护颊在左边（远侧的护颊被脸挡住）；左侧压暗
items.helm_iron_q = svg(52, 48,
  lg('m', GUN) + lg('d', GUN_D),
  P('M11 19 L6 32.5 Q9.5 35.5 14 34 L15.5 21 Z', 'url(#d)') +
  line('M9.6 25 L15 26 M8 29.4 L14.4 30.2', O, 0.8) +
  P('M8 20 Q7 4 26 3.5 Q43.5 3.8 44.5 20 Z', 'url(#m)') +
  shadeQ('M8 20 Q7 4 26 3.5 Q13 9 12.5 20 Z', 0.28) +
  line('M31 4 Q33 10 32.8 17', O, 0.9) + line('M14 11 Q21 5.5 29.5 5.6', '#e9eef4', 1.4, 'opacity="0.8"') +
  rust(38, 11, 2, 1.2) +
  // 近侧护颊（盖住耳朵）
  P('M12 20 L21.5 20 L23 30 Q18.5 33.6 13.5 31.6 Z', 'url(#d)', 1.3) +
  line('M13.6 26 L22.2 25.4', O, 0.7) + rivet(16.6, 22.6) +
  P('M5.5 15.5 Q26 13.8 46 15.5 L46 20.5 Q26 19 5.5 20.5 Z', '#262a32', 1.4) +
  neon('M24 18.2 Q34.5 17.6 44.8 18.2', AMBER, '#fff3c4', 1) +
  rivet(9.5, 18.2) + rivet(17, 17.8) +
  // 护鼻条：在两眼中间
  P('M31.8 19.3 L35.4 19.3 L35 28.4 Q33.6 30.2 32.2 28.4 Z', 'url(#d)', 1.2) +
  line('M33.6 21 L33.5 27.6', '#c8d1dc', 0.6, 'opacity="0.7"'));

items.hood_ninja_q = svg(50, 44,
  lg('h', [[0, '#353a4d'], [1, '#14161f']]),
  P('M11 19 Q4 14 1 21 Q6 24 11 23 Z', '#22263a') +
  P('M11 25 Q4 28 2 35 Q9 33 12 28 Z', '#22263a') +
  P('M9 24 A17 17 0 1 1 43 24 A17 17 0 1 1 9 24 Z M22 18 Q33 16.4 44.5 18.5 V25.6 Q33 24 22 25.2 Z', 'url(#h)', 1.6, 'fill-rule="evenodd"') +
  line('M14 12 Q22 6 32 8.5', '#5a6386', 1.6, 'opacity="0.8"') +
  neon('M22 17 Q33 15.4 44.5 17.5', CYAN, '#e6fbff', 0.8) +
  line('M12 30 Q21 39.5 36 37', '#0b0c12', 1) + line('M33 26 Q32 33 34 38', '#0b0c12', 0.8, 'opacity="0.7"') +
  rivet(14, 24) + dot(26, 11.5, 1, CYAN));

items.mask_oni_q = svg(46, 46,
  lg('r', [[0, '#c02436'], [0.6, '#7a1220'], [1, '#3a0810']]) + lg('c', CHROME),
  P('M10 14 L8 4 L17 10 Z M30 9 L42 0 L38.5 14 Z', 'url(#c)', 1.3) +
  P('M6 16 Q22 6 40 16 Q44 28 40 38 Q22 46 6 38 Q3 27 6 16 Z', 'url(#r)') +
  shadeQ('M6 16 Q9 14 12 12.5 Q9 27 12 41 Q8.5 40 6 38 Q3 27 6 16 Z', 0.28) +
  line('M27 8 L26.5 41.5', O, 0.8, 'opacity="0.6"') +
  line('M13 17 Q19 12.5 25 14', '#ff7a88', 1.4, 'opacity="0.8"') +
  P('M15 20.5 L23.5 19.5 L22 24 Z', '#1a0508', 1.1) + neon('M16.4 21.2 L21.8 20.6', BLOOD, '#ffd0d6', 0.8) +
  P('M30 20 L40 18 L38 24 Z', '#1a0508', 1.2) + neon('M31.5 21 L38.5 19.5', BLOOD, '#ffd0d6', 0.9) +
  P('M19 32 Q30 37.5 41 31 L39 35 L36 33 L33 36.5 L30 34 L27 36.8 L24 34 L21.5 35.5 Z', 'url(#c)', 1.1) +
  line('M8 26 L12.5 27 M8 29 L12.5 30 M8 32 L12.5 33', '#1a0508', 1.1) +
  rivet(11.5, 21) + rivet(38, 28));

items.tac_visor_q = svg(44, 44,
  lg('m', GUN) + lg('g', [[0, '#bff8ff'], [0.4, CYAN], [1, '#0a5a70']]),
  P('M4 20 Q3 13 9 12 L9 22 Z', '#262a32', 1.2) +
  line('M6 12 L2 3', '#4a4f5c', 1.4) + dot(2, 3, 1.1, CYAN) +
  P('M5 13 Q14 14.5 22 13 L22 22.5 Q14 23.5 5 22 Z', 'url(#m)', 1.3) +
  line('M7 14.3 Q14 15.4 21 14.2', '#dfe6ee', 0.8, 'opacity="0.7"') +
  P('M19 10.8 Q31 9.4 43 12 L42 22 Q31 24.2 19 23.2 Z', 'url(#g)', 1.4) +
  line('M21 13.4 Q31 12 40 14.5', '#ffffff', 1, 'opacity="0.8"') +
  line('M30 10.4 L30 23.8', '#0a5a70', 0.8, 'opacity="0.7"') +
  neon('M20.5 21.6 Q31 22.6 41 20.5', CYAN, '#e6fbff', 0.8) +
  rivet(9, 17.6) + rivet(15, 18.2));

items.pa_helm_q = svg(46, 46,
  lg('m', PLATE) + lg('d', PLATE_D) + lg('b', BRASS),
  P('M5 36 Q1 14 13 6 Q23 0 33 4 Q41 8 42 18 L42 30 Q38 39 28 41 L12 41 Z', 'url(#m)') +
  line('M10 11 Q18 5 27 6', '#c9d3de', 1.4, 'opacity="0.7"') +
  P('M17 5 Q26 1 35 5.5 L34 8.5 Q26 5 18 8 Z', 'url(#b)', 1) +
  P('M21 15 L44 17 L45 31 L37 39 L24 38 L20.5 30 Z', 'url(#d)', 1.4) +
  line('M29.5 31 V38 M33 30.6 V38 M36.5 30.2 V37.4 M40 29.6 V35.4 M43 29 V33', '#0b0a10', 1.3) +
  line('M28 29.8 L44.5 28', '#9aa6b5', 0.7) +
  `<ellipse cx="27" cy="23" rx="3.4" ry="2.6" fill="#1a0508" stroke="${O}" stroke-width="1"/>` +
  neon('M24.8 23 L29.2 23', BLOOD, '#ffd0d6', 1) +
  `<ellipse cx="38" cy="22.5" rx="5" ry="3" fill="#1a0508" stroke="${O}" stroke-width="1"/>` +
  neon('M34.5 22.5 L41.5 22.5', BLOOD, '#ffd0d6', 1.1) +
  P('M8 37 L32 38.5 L31 43.5 L9 43 Z', 'url(#b)', 1.2) +
  rivet(14, 40.3) + rivet(23, 40.8) + rivet(9, 24) + dot(14.5, 16, 1, AMBER));

items.mb_visor_q = svg(46, 44,
  lg('p', PEARL) + lg('j', JOINT),
  P('M4 30 Q2 12 14 5 Q26 0 35 6 Q40 10 40 16 L22 17.5 L21 31 Q14 35 6 34 Z', 'url(#p)') +
  line('M11 9.5 Q20 4 30 7', '#ffffff', 1.4, 'opacity="0.9"') +
  P('M3 18 L-1 22 L3 26 Z', 'url(#j)', 1) +
  P('M16 15.4 Q32 14 45 17 Q45 23 41 24.6 L16 25 Z', '#1a0508', 1.4) +
  neon('M18 20.2 Q32 19 43 20.6', CRIMSON, '#ffd0d6', 1.2) +
  line('M9 28.5 Q14 31 20 30.4', CRIMSON, 0.8, 'opacity="0.7"') +
  rivet(8, 20) + dot(15, 12, 0.9, CRIMSON));

// ---------- 躯干 ----------
items.chest_iron_q = svg(48, 60,
  lg('m', GUN, 'h') + lg('d', GUN_D),
  P('M3 11 Q24 4 45 11 L41 47 Q24 53 7 47 Z', 'url(#m)') +
  shadeQ('M3 11 Q8 9.2 13 8 L14.5 50 Q10 48.6 7 47 Z') +
  P('M7 29 Q24 34.5 43 29 L41.5 33 Q24 38.5 7.5 33 Z', '#30353e', 1.2) +
  line('M30 8.6 Q31.5 19 30.5 30.5', O, 1) + line('M30.5 35.6 L30 50.6', O, 1) +
  P('M10 7 Q24 2 38 7 L36 13 Q24 10 12 13 Z', 'url(#d)', 1.4) +
  line('M37 15 Q42 20 40.5 27', '#eef2f7', 1.5, 'opacity="0.75"') +
  rust(18, 42.5, 3.2, 2) + rust(39.5, 24, 1.4, 2.4) +
  rivet(16.5, 41) + rivet(40, 39.5) + rivet(16, 20) + rivet(41, 19) +
  `<rect x="23" y="38.5" width="13" height="7" rx="1" fill="#15161c" stroke="${O}" stroke-width="1"/>` +
  neon('M25 42 L34 42', AMBER, '#fff3c4', 1));

items.vest_leather_q = svg(48, 60,
  lg('l', [[0, '#5a3520'], [0.3, '#7a4a2c'], [0.7, '#5a3520'], [1, '#3a2214']], 'h'),
  P('M5 11 Q24 6 43 11 L40 47 Q24 51 8 47 Z', 'url(#l)') +
  shadeQ('M5 11 Q9.5 9.6 14 8.8 L15 49 Q11 48.2 8 47 Z') +
  line('M14.5 9 L15.5 48.6', '#2a180d', 0.9) +
  line('M17 14 Q18 30 19 46', '#a87348', 1.2, 'opacity="0.7"') +
  line('M41 13 L39 46', '#d9b98a', 0.6, 'stroke-dasharray="1.5 1.5" opacity="0.7"') +
  P('M12 11.5 L17 10.5 L42 36 L39.5 40 Z', '#2a2620', 1.2) +
  [18, 24, 30].map((t) => `<rect x="${t + 2}" y="${t - 4}" width="4" height="5" rx="0.6" fill="#4a4a3a" stroke="${O}" stroke-width="0.8" transform="rotate(45 ${t + 4} ${t - 1.5})"/>`).join('') +
  P('M25 22 L35 22 L35 31 L25 31 Z', '#3c3f48', 1.2) +
  P('M27 24 L33 24 L33 29 L27 29 Z', 'none', 0.9) +
  `<rect x="31" y="40" width="7" height="5" fill="#4a5a3a" stroke="${O}" stroke-width="0.8" transform="rotate(-8 34 42)"/>` +
  dot(19.5, 37.5, 0.9, AMBER));

items.robe_blood_q = svg(52, 68,
  lg('r', [[0, '#1c1319'], [0.3, '#2e2028'], [1, '#140c11']], 'h') + lg('h', [[0, '#a3182a'], [1, '#4a0a14']]),
  P('M5 12 Q26 4 47 10 L47 64 Q26 68 5 64 Z', 'url(#r)') +
  shadeQ('M5 12 Q10 9 15 8 L16 65 Q10 65 5 64 Z', 0.3) +
  line('M15.5 9 L16.5 46', '#07040a', 1) +
  P('M5 64 L9 54 L13 63 L18.5 52 L24 64 L30 53 L35.5 64 L41 54 L47 64 Q26 68 5 64 Z', 'url(#h)', 1.3) +
  `<path d="M5 45.5 Q26 48.6 47 45 L47 50 Q26 53.6 5 50.5 Z" fill="#0b070a" stroke="${O}" stroke-width="1"/>` +
  `<rect x="30.5" y="45.4" width="6.5" height="6.4" rx="1" fill="#5d6876" stroke="${O}" stroke-width="0.9"/>` +
  neon('M17 11 L33.5 39 L46 11', BLOOD, '#ffd0d6', 1.1) +
  line('M25 22 Q33 30 40.5 21', '#d24a55', 1.2, 'opacity="0.8"') +
  line('M9 58 L9 51 M43 58 L43 50.5', '#3a2a30', 0.8));

items.pa_chest_q = svg(54, 64,
  lg('m', PLATE, 'h') + lg('d', PLATE_D) + lg('b', BRASS),
  P('M2 13 Q27 2 52 13 L48 51 Q27 60 6 51 Z', 'url(#m)') +
  shadeQ('M2 13 Q8 10 14 8.4 L15.5 55 Q10 53.4 6 51 Z', 0.28) +
  P('M13 6 Q27 -1 41 6 L39 14 Q27 9 15 14 Z', 'url(#d)', 1.3) +
  brassLine('M4 15 Q27 5 50 15') +
  `<circle cx="34" cy="27" r="7.5" fill="url(#b)" stroke="${O}" stroke-width="1.3"/>` +
  `<circle cx="34" cy="27" r="4.6" fill="#1a1206" stroke="${O}" stroke-width="0.9"/>` +
  dot(34, 27, 2.4, AMBER) +
  brassLine('M11 22 L24.5 27 L11 32', 1.4) + brassLine('M50.5 22.5 L43.5 27 L50.5 31.5', 1.4) +
  P('M10 40 Q27 45.4 44 40 L43 46 Q27 51.4 11 46 Z', 'url(#d)', 1.1) +
  P('M12 47 Q27 52.4 42 47 L41 52 Q27 57.4 13 52 Z', 'url(#d)', 1.1) +
  line('M17 19 Q15.5 31 18 44', '#c9d3de', 1, 'opacity="0.5"') +
  rust(46, 36, 2.2, 1.3) +
  rivet(17, 16) + rivet(46.5, 17.5) + rivet(21, 44) + rivet(39.5, 43.6));

items.mb_suit_q = svg(50, 62,
  lg('p', PEARL, 'h') + lg('j', JOINT),
  P('M5 12 Q25 4 45 12 L40 34 Q35 40 34 52 Q25 57 16 52 Q15 40 10 34 Z', 'url(#p)') +
  shadeQ('M5 12 Q9.5 9.8 14 8.6 L15.5 36 Q13 35.6 10 34 Z', 0.22) +
  P('M16 37 Q25 41.4 34 37 L33 51 Q25 55.4 17 51 Z', 'url(#j)', 1.1) +
  line('M17 42 Q25 45.4 33 42 M17 47 Q25 50.4 33 47', '#5a6070', 0.9) + line('M28.5 39.4 L28 53.2', '#0b0a10', 0.7, 'opacity="0.6"') +
  neon('M15 14 Q21 26 27.5 30.5', CRIMSON, '#ffd0d6', 0.9) + neon('M42 15 Q38.5 25 34.5 30.5', CRIMSON, '#ffd0d6', 0.9) +
  line('M17 12.4 Q29 8 40 13.5', '#ffffff', 1.3, 'opacity="0.9"') +
  `<circle cx="31" cy="24" r="3" fill="#1a0508" stroke="${O}" stroke-width="0.9"/>` + dot(31, 24, 1.3, CRIMSON) +
  rivet(16, 18) + rivet(42, 17.6));

// ---------- 背 ----------
// 披风：斜着看更宽，能看到翻出来的一条里子
items.cape_wind_q = svg(54, 84,
  lg('c', [[0, '#25363e'], [0.6, '#1a262d'], [1, '#0f171c']], 'h'),
  P('M34 70 Q38 40 41 8 Q47 13 46.5 30 Q45 56 41 73 L37.5 76 Z', '#31464f', 1.1) +
  P('M26 3 Q38 1 41 8 Q37 40 34 70 L31 74 L32 78 L27 76 L23 81 L20 77 L15 80 L12 76 L7 78 L3 76 Q9 48 26 3 Z', 'url(#c)') +
  line('M23 20 Q15 50 11 74', '#0a1014', 1.2) + line('M30 14 Q24 46 21 76', '#0a1014', 0.9) +
  `<ellipse cx="20" cy="50" rx="2" ry="3" fill="#000" opacity="0.5"/>` +
  neon('M32 8 Q35 32 31 70', TEAL, '#e9fffb', 1) + line('M42.5 14 Q44 36 40.5 66', '#4d6a76', 0.9, 'opacity="0.8"') +
  P('M27 3.5 L38 2.5 L38.5 7 L27.5 7.5 Z', '#4a5866', 1) + rivet(30, 5.2) + rivet(35.5, 5));

// 羽翼：另一侧的翅膀从后面露出来
items.wings_q = svg(80, 80,
  lg('a', CHROME, 'd') + lg('b', GUN, 'd'),
  `<g transform="translate(17 7) scale(0.8)">` +
  P('M60 42 Q40 8 6 4 Q16 13 12 18 Q24 22 18 28 Q30 32 24 38 Q38 40 34 48 Q48 50 60 46 Z', '#39414c', 1.6) +
  line('M18 28 L40 30 M24 38 L46 40', O, 0.9) + '</g>' +
  line('M60 44 Q40 12 8 5', O, 4) + line('M60 44 Q40 12 8 5', '#5d6876', 2.4) +
  P('M60 42 Q40 8 6 4 Q16 13 12 18 Q24 22 18 28 Q30 32 24 38 Q38 40 34 48 Q48 50 60 46 Z', 'url(#b)', 1.4) +
  P('M63 47 Q49 21 23 18 Q31 26 27 30 Q37 34 33 40 Q43 44 41 50 Q53 54 63 51 Z', 'url(#a)', 1.3) +
  line('M27 30 L48 38 M33 40 L52 44 M18 28 L40 30', O, 0.8) +
  [[12, 18], [18, 28], [24, 38], [34, 48]].map(([x, y]) => dot(x + 1.5, y - 0.5, 0.8, CYAN)).join('') +
  `<circle cx="61" cy="46" r="3.6" fill="#262a32" stroke="${O}" stroke-width="1.2"/>` + dot(61, 46, 1.4, CYAN));

// 塔盾（45 度）：露出盾的厚度（左侧一条暗边），正面的纹样往右挪
items.shield_tower_q = svg(46, 80,
  lg('m', GUN) + lg('i', [[0, '#3a414c'], [1, '#1d2128']]),
  P('M2 9 L6 7 L6 61 Q10 71 26 79 L22 79 Q5 71 2 62 Z', 'url(#i)', 1.3) +
  P('M6 7 Q25 0 44 7 L44 61 Q40 71 26 79 Q10 71 6 61 Z', 'url(#m)', 1.9) +
  P('M10.5 12 Q25 7 39.5 12 L39.5 59 Q36.5 67 26 73 Q14 67 10.5 59 Z', 'url(#i)', 1.3) +
  hexes(SHIELD_HEX.map(([x, y]) => [x + 2.6 + (x - 23) * -0.12, y]), 3.8) +
  line('M9 9 Q25 3 41 9', '#e3e9f0', 1.1, 'opacity="0.7"') +
  P('M6 30 L44 30 L44 36 L6 36 Z', 'url(#m)', 1.3) + P('M6 42 L44 42 L44 46 L6 46 Z', 'url(#m)', 1.2) +
  shadeQ('M2 30 L6 30 L6 36 L2 36 Z M2 42 L6 42 L6 46 L2 46 Z', 0.35) +
  [9, 18, 33, 41.5].map((x) => rivet(x, 33) + rivet(x, 44)).join('') +
  `<circle cx="25.5" cy="38.5" r="7" fill="url(#m)" stroke="${O}" stroke-width="1.5"/>` +
  `<circle cx="26.2" cy="38.5" r="3.8" fill="#262a32" stroke="${O}" stroke-width="1"/>` + dot(26.2, 38.5, 1.8, CYAN) +
  neon('M25.5 13 L25.5 26', AMBER, '#fff3c4', 0.9) + neon('M25.5 51 L25.5 66', AMBER, '#fff3c4', 0.9) +
  rust(38, 55, 2, 3.8) + rust(13, 21, 1.6, 1.1) +
  rivet(9.5, 10) + rivet(41, 10) + rivet(9.5, 58) + rivet(41, 58) + rivet(26, 75));

// 大剑：剑身稍微转过来，能看到一条受光的斜面
items.sword_back_q = svg(22, 100,
  lg('b', [[0, '#eef3f8'], [0.34, '#c4cedb'], [0.4, '#7d8896'], [1, '#2e343d']], 'h') + lg('g', GUN),
  P('M6.5 23 L16 23 L16 86 L11.2 97 L6.5 86 Z', 'url(#b)', 1.4) +
  line('M10 24 L10 88', '#f5f8fb', 0.7, 'opacity="0.7"') +
  neon('M15 26 L15 85 L11.2 94', BLOOD, '#ffd0d6', 0.7) +
  line('M7.6 40 L9.6 40 M7.6 60 L9.6 60', O, 0.6) +
  P('M1 18 L21 18 L21 24 L1 24 Z', 'url(#g)', 1.3) + shadeQ('M1 21.6 L21 21.6 L21 24 L1 24 Z', 0.3) + dot(12.5, 20.6, 1.1, BLOOD) +
  P('M8 4 L14 4 L14 19 L8 19 Z', '#1d1f26', 1.2) +
  line('M8 7 L14 9 M8 11 L14 13 M8 15 L14 17', '#4a4f5c', 0.9) +
  `<circle cx="11" cy="4" r="3.5" fill="url(#g)" stroke="${O}" stroke-width="1.3"/>` + rivet(11.6, 3.8, 1.1));

// 动力背包：箱体转过来露出一个侧面（喷口位置不变，火焰照旧从那里喷）
items.pa_jumppack_q = svg(44, 62,
  lg('m', PLATE, 'h') + lg('d', PLATE_D) + lg('b', BRASS) + rg('j', [[0, '#fff3c4'], [0.4, AMBER, 0.9], [1, AMBER, 0]]),
  P('M8 2 L13 2 L13 14 L8 14 Z', 'url(#d)', 1.1) + P('M17 0 L22 0 L22 12 L17 12 Z', 'url(#d)', 1.1) +
  P('M2 12.5 L9 10 L8 40 Q8 44 11 45 L5 43.4 Q2 42.4 2 39 Z', 'url(#d)', 1.2) +
  P('M9 10 L38 8 Q42 9 42 14 L41 40 Q40 44 36 44 L11 45 Q8 44 8 40 Z', 'url(#m)') +
  brassLine('M10 13 L38 11') + brassLine('M9.5 41 L38 40') +
  `<rect x="15" y="19" width="15" height="13" rx="1.5" fill="#1d2129" stroke="${O}" stroke-width="1.1"/>` +
  [22.5, 26, 29.5].map((y) => line(`M17 ${y} L28 ${y}`, '#3b4250', 1)).join('') +
  dot(35, 18, 1.3, AMBER) + line('M4 16 L4.5 37', '#8593a3', 0.8, 'opacity="0.6"') +
  P('M5 44 L15 44 L17 54 L3 54 Z', 'url(#d)', 1.2) + P('M21 44 L31 44 L33 54 L19 54 Z', 'url(#d)', 1.2) +
  P('M3 53 L17 53 L16 57 L4 57 Z', 'url(#b)', 1) + P('M19 53 L33 53 L32 57 L20 57 Z', 'url(#b)', 1) +
  `<ellipse cx="10" cy="59" rx="5" ry="3" fill="url(#j)"/><ellipse cx="26" cy="59" rx="5" ry="3" fill="url(#j)"/>` +
  rivet(11.5, 16) + rivet(11.5, 37) + rivet(37, 37) + rust(34.5, 28, 2.2, 1.4));

// ================= 绯红法师（火系远程法师，cm_*）=================
// 这套是照参考图用 gear-from-art skill 做的，图画在 gear-packs/crimson-mage.cjs 里（侧面图和 45 度图都有），这里直接拿来用
Object.assign(items, require('../gear-packs/crimson-mage.cjs').art);

// ================= 银誓驱魔士（高力高敏的大剑士，ex_*）=================
// 同样是照参考图用 gear-from-art skill 做的，图在 gear-packs/silver-exorcist.cjs
Object.assign(items, require('../gear-packs/silver-exorcist.cjs').art);

// ================= 太极练功服（大师马的 BOSS 装备，tc_*）=================
// 照参考图画的，图在 gear-packs/taichi.cjs
Object.assign(items, require('../gear-packs/taichi.cjs').art);

// 巨像 MK-Ⅸ（巨型机甲 BOSS），原创设计，图在 gear-packs/mech.cjs
Object.assign(items, require('../gear-packs/mech.cjs').art);


// ================= 苍星枪手（二游式的少女枪手：白色短外套 + 藏青 + 天蓝灯线，一点琥珀色点缀）=================
{
  const SKY = '#3ad0ff';
  const CORE = '#e9fbff';
  const defs = lg('w', [[0, '#ffffff'], [0.5, '#e4e9f2'], [1, '#9aa6bb']]) + lg('n', [[0, '#34405e'], [1, '#141a2b']]);
  const sky = (d, w = 0.7) => neon(d, SKY, CORE, w);
  // 信标耳机：罩耳的耳机 + 往后上方翘的一片天线（机械兽耳），一根小话筒。不盖头发
  items.gs_headset = svg(50, 50, defs,
    line('M20 24 Q17 8 28 6.4', O, 4) + line('M20 24 Q17 8 28 6.4', '#e4e9f2', 2) +
    P('M15 22 L10 3 L22 15 Z', 'url(#w)', 1.3) + sky('M14.6 17 L12.2 7.4', 0.6) +
    line('M23 30 Q30 35.6 36 33.6', '#141a2b', 1.4) + dot(36.6, 33.5, 0.8, SKY) +
    `<circle cx="21.5" cy="26" r="5.4" fill="url(#n)" stroke="${O}" stroke-width="1.4"/><circle cx="21.5" cy="26" r="3.4" fill="none" stroke="#e4e9f2" stroke-width="1"/>` + dot(21.5, 26, 1.5, SKY));
  items.gs_headset_q = svg(50, 50, defs,
    P('M39.4 13 L43.4 3 L42 16 Z', 'url(#n)', 1) +
    line('M14 24 Q13 8 26 6', O, 4) + line('M14 24 Q13 8 26 6', '#e4e9f2', 2) +
    P('M9.6 22 L6 3 L17 15 Z', 'url(#w)', 1.3) + sky('M9.8 17 L8 7.4', 0.6) +
    line('M16 30 Q24 37.4 31 35.4', '#141a2b', 1.4) + dot(31.6, 35.2, 0.8, SKY) +
    `<ellipse cx="14.6" cy="26" rx="4.4" ry="5.4" fill="url(#n)" stroke="${O}" stroke-width="1.4"/><ellipse cx="14.6" cy="26" rx="2.6" ry="3.4" fill="none" stroke="#e4e9f2" stroke-width="1"/>` + dot(14.6, 26, 1.4, SKY));

  // 苍星短外套：只到腰上面的白色短外套，藏青的翻领和下摆，胸前一条琥珀色短领带
  const JK = 'M10 17 Q15 8.5 26 8.5 Q39 8.5 46 14.5 Q47.5 26 45.5 36 L45 43 L11 43 L10.4 36 Q8 26 10 17 Z';
  const HEM = P('M10.6 38.6 L45.2 38.6 L45 43 L11 43 Z', 'url(#n)', 1.1) + sky('M12.4 40.8 L43.6 40.8', 0.6);
  items.gs_jacket = svg(52, 68, defs,
    P(JK, 'url(#w)') + shadeQ('M10 17 Q12 12 16 10 Q13.6 26 15 43 L11 43 L10.4 36 Q8 26 10 17 Z', 0.15) + HEM +
    P('M19 8 L34 8 L37 14 L30 18 L22 15 Z', 'url(#n)', 1.2) + line('M22.6 13.6 L30 16.4 L35.4 13.4', SKY, 0.8) +
    line('M41.6 12.6 Q44 26 42.6 38.4', O, 0.9) + line('M39.6 13 Q42 26 40.6 38.4', SKY, 0.9) +
    P('M36 14.4 L40.6 13.4 L42 23 L39.6 26.6 L37 23 Z', AMBER, 1) +
    `<rect x="19" y="20" width="8" height="5.6" rx="0.8" fill="url(#n)" stroke="${O}" stroke-width="0.9"/>` + dot(23, 22.8, 0.9, SKY) +
    line('M21 31.6 L31 32.2', '#9aa6bb', 0.9));
  items.gs_jacket_q = svg(52, 68, defs,
    P(JK, 'url(#w)') + shadeQ('M10 17 Q12 12 16 10 Q14 26 16 43 L11 43 L10.4 36 Q8 26 10 17 Z', 0.22) + HEM +
    P('M18 8 L36 8 L37.6 14 L30.6 19.6 L24 14.6 Z', 'url(#n)', 1.2) + line('M24.6 13.4 L30.6 17.8 L36.2 13.4', SKY, 0.8) +
    line('M30.6 19.6 L30 38.4', O, 0.9) + line('M28.6 20.6 L28 38.4 M32.6 20.6 L32 38.4', SKY, 0.8) +
    P('M28.6 16 L32.6 16 L33.4 26 L30.6 29.6 L27.8 26 Z', AMBER, 1) +
    `<rect x="15" y="20" width="8" height="5.6" rx="0.8" fill="url(#n)" stroke="${O}" stroke-width="0.9"/>` + dot(19, 22.8, 0.9, SKY) +
    line('M16 32 L24 32.6 M36 32.6 L43 32', '#9aa6bb', 0.9));

  // 聚能电池匣：挂在后腰的小匣子，中间一格发光的电池，下面两片稳定翼
  const CELL = (q) =>
    P('M10 3 L22 2 L22 8 L10 9 Z', 'url(#n)', 1.1) +
    P('M4 8 L28 6 Q32 7 32 11 L31 34 Q30 38 26 38 L7 39 Q3 38 3 34 Z', 'url(#w)') +
    (q ? P('M28.6 7 L34.6 10 L33.6 35 L28.6 37.6 Z', 'url(#n)', 1) + shadeQ('M4 8 L8 7.6 L8.6 38.8 L7 39 Q3 38 3 34 Z', 0.2) : '') +
    `<rect x="${q ? 9 : 10}" y="13" width="12" height="18" rx="2" fill="#12304a" stroke="${O}" stroke-width="1.1"/>` + neon(q ? 'M15 16.4 V27.6' : 'M16 16.4 V27.6', SKY, CORE, 1.5) +
    P('M5 38.4 L13 38 L9 49 L4 46 Z', 'url(#n)', 1.1) + P('M17 38 L25 37.6 L24 46 L19 49 Z', 'url(#n)', 1.1) +
    sky('M7 40.6 L7.6 45.6 M21 40.4 L21.4 45.6', 0.5) + dot(27, 11.4, 0.9, AMBER) + rivet(6.6, 11.6) + rivet(6.6, 34.6);
  items.gs_cell = svg(36, 50, defs, CELL(false));
  items.gs_cell_q = svg(36, 50, defs, CELL(true));

  // 腕载终端：白色护臂上嵌一块小屏幕
  const TERM = (q) =>
    P('M3 3 L25 2.5 L25 15.5 L3 15 Z', 'url(#w)') + (q ? shadeQ('M3 12 L25 12.4 L25 15.5 L3 15 Z') : '') +
    P('M2.4 2.6 L6 2.5 L6 15.4 L2.4 15.2 Z', 'url(#n)', 1) + P('M22 2.4 L25.6 2.3 L25.6 15.7 L22 15.6 Z', 'url(#n)', 1) +
    `<rect x="9" y="${q ? 5.6 : 4.4}" width="11" height="6" rx="0.8" fill="#0e2233" stroke="${O}" stroke-width="0.8"/>` +
    sky(q ? 'M10.6 7.8 L18.4 7.8' : 'M10.6 6.6 L18.4 6.6', 0.6) + line(q ? 'M10.6 9.8 L15 9.8' : 'M10.6 8.6 L15 8.6', SKY, 0.6) +
    line(q ? 'M8 3.8 L11.6 3.8' : 'M8 13 L11.6 13', AMBER, 1.2);
  items.gs_terminal = svg(28, 18, defs, TERM(false));
  items.gs_terminal_q = svg(28, 18, defs, TERM(true));

  // 射手手套：藏青的半指手套，手背一块白色护片
  const GLOVE = (q) =>
    P('M1 4.5 L8 4 L8 16 L1 15.5 Z', 'url(#w)', 1.2) +
    P('M7 3 L18 3.2 Q22.6 4 22.6 7 L22.6 13.5 Q22.6 16.4 18 16.8 L7 17 Z', 'url(#n)', 1.4) +
    (q ? P('M12 4.4 L20 5 L20 15 L12 15.6 Z', 'url(#w)', 1) + line('M14.6 5 V15.2 M17.4 5.2 V15', '#9aa6bb', 0.7) + shadeQ('M7 14 L22.4 13.6 Q22.4 16.4 18 16.8 L7 17 Z', 0.22)
      : P('M14 4.6 L19.6 5 L19.6 15 L14 15.4 Z', 'url(#w)', 1) + line('M16.8 5.2 V15', '#9aa6bb', 0.7)) +
    dot(q ? 9.6 : 11, 10, 1, SKY);
  items.gs_gloves = svg(24, 20, defs, GLOVE(false));
  items.gs_gloves_q = svg(24, 20, defs, GLOVE(true));

  // 战术护膝：白色护膝 + 小腿正面一片护板，两根绑带
  const KNEE = (q) =>
    P(q ? 'M12 4.6 Q24 2.6 37 5 L37 12 L12 12 Z' : 'M12 5 Q24 3 37 5.5 L37 10 L12 10 Z', 'url(#w)', 1.2) +
    P('M16 4.4 L19 4.2 L19 16 L16 16.2 Z', 'url(#n)', 0.9) + P('M30 4.6 L33 4.8 L33 15.8 L30 16 Z', 'url(#n)', 0.9) +
    sky(q ? 'M13 9 L36 9.4' : 'M13 7.6 L36 8', 0.6) +
    P(q ? 'M1 2.4 Q8 -0.4 12 4.4 L12 15.6 Q8 20 1 17.4 Z' : 'M1 3 Q7 0.5 11 4.5 L11 15.5 Q7 19.5 1 17 Z', 'url(#w)', 1.2) + dot(6, q ? 11 : 10, 1.1, SKY) +
    (q ? shadeQ('M1 14 Q7 17 12 14 L12 15.6 Q8 20 1 17.4 Z', 0.2) : '');
  items.gs_kneepad = svg(44, 20, defs, KNEE(false));
  items.gs_kneepad_q = svg(44, 20, defs, KNEE(true));

  // 轻跃战靴：白色高帮运动靴，藏青的靴口和鞋头，鞋底一道蓝光
  items.gs_boots = svg(30, 22, defs,
    P('M3.5 3 L14 3 L15 10.5 L24.5 12 Q28.6 13 28 18 L3.5 18 Z', 'url(#w)') +
    P('M20 11.4 L24.5 12 Q28.6 13 28 18 L19 18 Z', 'url(#n)', 1.1) + P('M3 2 L14.6 2 L14.8 5.6 L3 5.6 Z', 'url(#n)', 1.1) +
    P('M3 18 L28.5 18 L28.5 21 L3 21 Z', '#10131c', 1.2) + sky('M5 19.5 L26 19.5', 0.6) +
    line('M15.6 11.4 L13 8.4 M18 12 L15.4 9', '#34405e', 1) + P('M4.6 8 L7.6 8 L7.6 12 L4.6 12 Z', AMBER, 0.8));
  items.gs_boots_q = svg(30, 22, defs,
    P('M3.5 3 L15 3 L16 10 L21 11 Q26.6 12 26 18 L3.5 18 Z', 'url(#w)') +
    P('M17 10.4 L21 11 Q26.6 12 26 18 L17 18 Q15.6 14 17 10.4 Z', 'url(#n)', 1.1) + P('M3 2 L15.6 2 L15.8 5.6 L3 5.6 Z', 'url(#n)', 1.1) +
    P('M3 18 L26.5 18 Q27 20 26 21 L3 21 Z', '#10131c', 1.2) + sky('M5 19.5 L24 19.5', 0.6) +
    line('M13.6 10.6 L11.6 8 M10.4 10.4 L8.6 8', '#34405e', 1) + P('M4.6 8.4 L7 8.4 L7 12 L4.6 12 Z', AMBER, 0.8));
}

// ================= 九套套装的身体外观、发型、表情和立绘（<前缀>_*）=================
// 原创设计，画法和每套的配置在 gear-packs/bodies.cjs。立绘里要叠上每套的头部 / 身体装备，所以放在最后、把已经画好的图传进去
Object.assign(items, require('../gear-packs/bodies.cjs').build(items));

// ================= 变形枪（枪斗术站姿自带，gun_*）=================
// 一把枪三种形态：手枪 / 长狙 / 炮，平时插在大腿枪套里。白色枪身、深蓝部件、青色光条。
// 手持的三张图握把在同一个位置（挂点），枪口朝右；武器转身时样子不变，45 度图和侧面图一样
{
  const SHELL = [[0, '#ffffff'], [0.6, '#dfe5f0'], [1, '#aab4c6']];
  const NAVY = [[0, '#3a4668'], [1, '#1c2338']];
  const GRIP = [[0, '#4a5268'], [1, '#232838']];
  const defs = lg('s', SHELL) + lg('n', NAVY) + lg('g', GRIP);
  const HOT = '#ff8a3a';
  // 枪套：贴在大腿外侧，左端朝胯。带子绕大腿一圈，套口朝胯
  const strap = P('M4 1.5 L10 1.5 L10 20.5 L4 20.5 Z', 'url(#n)', 1.3) + P('M22 3 L27 3 L27 19 L22 19 Z', 'url(#n)', 1.3) + rivet(7, 5) + rivet(24.5, 6);
  const sleeve = P('M8 5 L30 6.5 L31 15 L9 17 Z', 'url(#g)') + line('M11 8 L28 9', '#6a7490', 0.9) + neon('M13 13.5 L27 13', CYAN, '#e9fbff', 0.7);
  const holstered = P('M2 4 L9 5 L9 12 L5 12.5 L2 18 L-1 17 L1 11 Z'.replace('-1', '0'), 'url(#s)', 1.3) + line('M3 6 L8 6.6', '#1c2338', 1.2);
  items.gun_holster = svg(32, 22, defs, strap + holstered + sleeve);
  items.gun_holster_empty = svg(32, 22, defs, strap + sleeve + line('M9 6.5 L9 15.5', O, 2));
  // 手枪：握把顶端在 (8, 8)
  items.gun_pistol = svg(36, 24, defs,
    P('M4 10 L1 21 L9 22 L12 11 Z', 'url(#g)') +
    P('M2 2 L32 2 L34 5 L34 10 L2 11 Z', 'url(#s)') +
    P('M16 2 L28 2 L28 6 L16 6 Z', 'url(#n)', 1.2) +
    line('M12 11 Q15 16 10 16', O, 1.3) +
    neon('M6 7.5 L30 7.5', CYAN, '#e9fbff', 0.8) + rivet(5, 14));
  // 长狙：枪管和枪托展开，上面一个瞄准镜。握把顶端在 (31, 17)
  items.gun_rifle = svg(132, 36, defs,
    P('M27 19 L23 31 L31 32 L35 20 Z', 'url(#g)') +
    P('M1 13 L19 10 L23 20 L3 25 Z', 'url(#s)') + P('M3 15 L9 14 L11 23 L4 24.5 Z', 'url(#n)', 1.2) +
    P('M21 10 L65 10 L67 20 L21 21 Z', 'url(#s)') +
    P('M65 12 L123 13 L123 17 L65 18 Z', 'url(#n)') +
    P('M117 10 L130 10 L130 20 L117 20 Z', 'url(#g)') + line('M121 10 V20 M125 10 V20', O, 1) +
    P('M33 1 L61 1 L63 8 L31 8 Z', 'url(#n)') + P('M40 8 L44 8 L44 10 L40 10 Z M52 8 L56 8 L56 10 L52 10 Z', 'url(#g)', 1) +
    dot(61, 4.5, 1.6, HOT) +
    P('M70 18 L74 18 L72 27 L69 27 Z', 'url(#g)', 1.2) +
    neon('M31 15 L115 15', CYAN, '#e9fbff', 0.9) + rivet(26, 15) + rivet(60, 17.5));
  // 炮：粗短的炮身，中间一颗聚能核，前面上下两片导轨。握把顶端在 (35, 17)
  items.gun_cannon = svg(110, 36, defs + rg('c', [[0, '#ffffff'], [0.35, CYAN, 0.95], [1, CYAN, 0]]),
    P('M31 19 L27 31 L35 32 L39 20 Z', 'url(#g)') +
    P('M1 9 L25 5 L27 23 L5 29 Z', 'url(#s)') + P('M4 12 L12 10.5 L13 25 L6 27 Z', 'url(#n)', 1.2) +
    P('M23 3 L75 1 L79 27 L23 25 Z', 'url(#s)') +
    P('M75 3 L105 5 L105 12 L75 12 Z', 'url(#n)') + P('M75 18 L105 17 L105 25 L75 26 Z', 'url(#n)') +
    line('M83 4 V12 M93 5 V12 M83 18 V26 M93 17.5 V25.5', O, 1) +
    `<circle cx="49" cy="14" r="12" fill="url(#c)"/>` + `<circle cx="49" cy="14" r="7.5" fill="#12304a" stroke="${O}" stroke-width="1.4"/>` + dot(49, 14, 3.2, CYAN) +
    neon('M77 15 L105 15', CYAN, '#e9fbff', 1.4) + neon('M27 22 L71 23', CYAN, '#e9fbff', 0.7) + rivet(28, 7) + rivet(70, 5));
  for (const k of ['gun_holster', 'gun_holster_empty', 'gun_pistol', 'gun_rifle', 'gun_cannon']) items[`${k}_q`] = items[k];
}

let n = 0;
for (const [name, text] of Object.entries(items)) {
  fs.writeFileSync(path.join(OUT_DIR, name + '.svg'), text);
  n++;
}
console.log('wrote', n);
