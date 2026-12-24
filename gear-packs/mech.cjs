// 巨像 MK-Ⅸ：巨型机甲 BOSS 的一套装备（原创设计）。
// 深枪铁色的厚装甲板、黄黑警示条、青色的护盾核心和红色的单眼。每个部位上都画着它的周期技能用到的东西：
// 头 = 指挥舱 + 肩上的激光炮，背 = 导弹舱，身体 = 护盾核心，手臂 = 肘后的喷气口，腿 = 小腿后面的喷火口，足 = 踩地的重靴。
//
// 每张图都有侧面图和 45 度图（_q），45 度图的画布、挂点和侧面图一样。
// 内置装备 mk_*（src/data/equipment.ts）的图由 scripts/gen-gear.cjs 从这里的 art 导出。
const { svg, lg, rg, P, line, neon, dot, shade, O } = require('../.claude/skills/gear-from-art/pack.cjs');

const PLATE = [[0, '#9aa5b4'], [0.45, '#5b6676'], [1, '#272d37']];
const PLATE_H = [[0, '#2b313b'], [0.4, '#6a7585'], [0.75, '#97a2b1'], [1, '#4d5766']];
const DARK = [[0, '#4a5260'], [1, '#191d24']];
const HAZ = '#ffb21f';
const CORE = '#1fe4ff';
const EYE = '#ff2a4a';
const FLAME = [[0, '#fff3c4'], [0.4, '#ffb21f', 0.9], [1, '#ff5a1f', 0]];
const hi = (d, w = 1, o = 0.7) => line(d, '#dfe7f0', w, `opacity="${o}"`);
const rivet = (x, y, r = 0.9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#1d2129"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.3}" r="${r * 0.4}" fill="#aab3c0"/>`;
// 黄黑警示条：在 (x, y) 起画 n 道斜条，每道宽 w、高 h
const hazard = (x, y, n, w, h) => {
  let s = `<rect x="${x}" y="${y}" width="${n * w * 2}" height="${h}" fill="#15161b" stroke="${O}" stroke-width="0.8"/>`;
  for (let i = 0; i < n; i++) {
    const x0 = x + i * w * 2;
    s += `<path d="M${x0} ${y + h} L${x0 + w} ${y} L${x0 + w * 2} ${y} L${x0 + w} ${y + h} Z" fill="${HAZ}"/>`;
  }
  return s;
};
const grille = (x, y, w, n, gap) => Array.from({ length: n }, (_, i) => line(`M${x} ${y + i * gap} L${x + w} ${y + i * gap}`, '#0b0a10', 1)).join('');

// ---------------------------------------------------------------- 头：低矮的指挥舱，一条横着的单眼缝，头顶一根天线
function helm(q) {
  const dx = q ? -6 : 0; // 斜着看：眼缝往中间挪
  return svg(50, 48, lg('m', PLATE) + lg('d', DARK),
    P('M4 40 Q1 18 12 10 Q24 4 36 7 Q46 11 47 22 L47 36 Q44 43 32 44 L10 44 Z', 'url(#m)') +
    (q ? shade('M4 40 Q1 18 12 10 Q15 8.5 18 7.6 L16 44 L10 44 Z', 0.28) : '') +
    hi('M11 14 Q22 7 34 9', 1.4) +
    // 天线
    line('M15 9 L11 0.8', '#3b4250', 1.6) + dot(11, 1.5, 0.9, EYE) +
    // 面罩和单眼缝
    P(`M${30 + dx} 16 L${48 + dx * 0.3} 19 L${48 + dx * 0.3} 33 L${38 + dx} 39 L${29 + dx} 36 Z`, 'url(#d)', 1.4) +
    `<rect x="${32 + dx}" y="21" width="${14 + (q ? 2 : 0)}" height="4.5" rx="1" fill="#1a0508" stroke="${O}" stroke-width="0.9"/>` +
    neon(`M${33.5 + dx} 23.2 L${44.5 + dx + (q ? 2 : 0)} 23.2`, EYE, '#ffd0d6', 1) +
    grille(33 + dx, 29, 11, 3, 2.6) +
    // 颈圈和警示条
    P('M7 38 L33 39 L32 46 L8 46 Z', 'url(#d)', 1.2) + hazard(10, 40.5, 4, 2.5, 3.5) +
    rivet(9, 24) + rivet(9, 32) + rivet(24, 12));
}

// ---------------------------------------------------------------- 肩炮：贴在身体上、扛在后肩上面的一门长炮，炮口朝前（右）
// 画布和身体一样立着画（贴身体的插槽，rotation 90），只是更宽：炮管伸出身体前面
function cannon(q) {
  return svg(86, 72, lg('m', PLATE) + lg('d', DARK) + rg('g', [[0, '#ffe0e4'], [0.45, EYE, 0.85], [1, EYE, 0]]),
    // 炮座（在后肩上）
    P('M8 14 L30 12 L32 26 L10 28 Z', 'url(#d)', 1.3) +
    // 炮身
    P('M14 2 L58 3 Q62 4 62 8 L62 16 Q62 19 58 19 L14 20 Q10 19 10 15 L10 6 Q10 2 14 2 Z', 'url(#m)') +
    (q ? shade('M14 13 L58 12 L58 19 L14 20 Q10 19 10 15 Z', 0.25) : '') +
    hi('M14 5 L57 5.5', 1.2) +
    // 散热片
    line('M20 3 V19 M25 3 V19 M30 3 V19', '#0b0a10', 0.9) +
    // 炮管 + 炮口
    P('M62 7 L82 7.5 L82 14.5 L62 15 Z', 'url(#d)', 1.2) +
    P('M80 5.5 L85 5.5 L85 16.5 L80 16.5 Z', '#3a404c', 1.1) +
    `<circle cx="84" cy="11" r="3.4" fill="url(#g)"/>` +
    neon('M36 11 L56 11', EYE, '#ffd0d6', 0.9) + hazard(38, 15.5, 4, 2, 2.5) +
    rivet(14, 18) + rivet(28, 24));
}

// ---------------------------------------------------------------- 身体：桶形胸甲，胸口一颗青色护盾核心，腹部分段
function chest(q) {
  const cx = q ? 32 : 38; // 核心：侧面在前胸偏右，斜着看挪到中间
  return svg(58, 70, lg('m', PLATE_H, 'h') + lg('d', DARK),
    P('M2 14 Q29 1 56 14 L52 56 Q29 66 6 56 Z', 'url(#m)') +
    (q ? shade('M2 14 Q8 10.5 14 8.4 L14 61.5 Q9 59 6 56 Z', 0.28) : '') +
    // 护颈
    P('M14 6 Q29 -1 44 6 L42 15 Q29 10 16 15 Z', 'url(#d)', 1.3) +
    // 护盾核心：一圈厚框 + 发光的芯 + 三道导能槽
    `<circle cx="${cx}" cy="29" r="9.5" fill="#2a303a" stroke="${O}" stroke-width="1.4"/>` +
    `<circle cx="${cx}" cy="29" r="6" fill="#06161c" stroke="${O}" stroke-width="0.9"/>` +
    dot(cx, 29, 3.4, CORE) +
    neon(`M${cx - 15} 22 L${cx - 10} 26`, CORE, '#e6fdff', 0.8) + neon(`M${cx - 15} 36 L${cx - 10} 32`, CORE, '#e6fdff', 0.8) +
    // 腹甲分段 + 警示条
    P('M10 43 Q29 48 48 43 L47 49 Q29 54 11 49 Z', 'url(#d)', 1.1) +
    P('M12 50 Q29 55 46 50 L45 55 Q29 60 13 55 Z', 'url(#d)', 1.1) +
    hazard(7, 16, 3, 2.5, 3.5) +
    hi('M7 20 Q5 34 8 46', 1, 0.45) +
    rivet(10, 26) + rivet(10, 38) + rivet(50, 20) + rivet(48, 40));
}

// ---------------------------------------------------------------- 背：导弹舱。顶上两排六个红头的导弹管，底下散热口
function pod(q) {
  return svg(50, 62, lg('m', PLATE, 'h') + lg('d', DARK),
    // 导弹（从管口露出来的红色弹头）
    [6, 16, 26].map((x) => P(`M${x} 9 Q${x + 4} 0.5 ${x + 8} 9 Z`, EYE, 1)).join('') +
    // 舱体
    P('M3 9 L44 8 Q48 9 48 14 L47 50 Q46 54 42 54 L6 55 Q2 54 2 50 Z', 'url(#m)') +
    (q ? P('M44 9.5 L49.5 12 L49 50 L46 53 Z', '#3d4552', 1) : '') +
    // 发射管口
    P('M4 9 L36 8.5 L36 22 L4 22.5 Z', 'url(#d)', 1.2) +
    [8, 18, 28].map((x) => `<rect x="${x - 2.5}" y="10.5" width="7" height="4.5" rx="1" fill="#120608" stroke="${O}" stroke-width="0.7"/><rect x="${x - 2.5}" y="16" width="7" height="4.5" rx="1" fill="#120608" stroke="${O}" stroke-width="0.7"/>`).join('') +
    hazard(6, 25, 5, 3, 3.5) +
    // 散热口
    `<rect x="9" y="33" width="26" height="14" rx="1.5" fill="#1d2129" stroke="${O}" stroke-width="1.1"/>` +
    grille(11, 36.5, 22, 4, 3) +
    dot(41, 30, 1.3, EYE) + rivet(6, 30) + rivet(6, 50) + rivet(42, 50));
}

// ---------------------------------------------------------------- 身体（替换件）：脉冲核心。胸口一圈琥珀色的放电环，四根放电柱朝外
function empCore(q) {
  const cx = q ? 31 : 37;
  const AMB = '#ffb21f';
  return svg(58, 70, lg('m', PLATE_H, 'h') + lg('d', DARK),
    P('M2 14 Q29 1 56 14 L52 56 Q29 66 6 56 Z', 'url(#m)') +
    (q ? shade('M2 14 Q8 10.5 14 8.4 L14 61.5 Q9 59 6 56 Z', 0.28) : '') +
    P('M14 6 Q29 -1 44 6 L42 15 Q29 10 16 15 Z', 'url(#d)', 1.3) +
    // 放电柱：四根短柱从核心朝四角伸出去
    [[-11, -10], [11, -10], [-11, 10], [11, 10]].map(([ax, ay]) => line(`M${cx + ax * 0.55} ${29 + ay * 0.55} L${cx + ax} ${29 + ay}`, '#2b313b', 3.2) + dot(cx + ax, 29 + ay, 1.5, AMB)).join('') +
    // 放电环：厚框 + 两圈线圈 + 发光的芯
    `<circle cx="${cx}" cy="29" r="10" fill="#2a303a" stroke="${O}" stroke-width="1.4"/>` +
    `<circle cx="${cx}" cy="29" r="7.6" fill="none" stroke="${AMB}" stroke-width="1.6" stroke-dasharray="3 2"/>` +
    `<circle cx="${cx}" cy="29" r="5" fill="#1c1204" stroke="${O}" stroke-width="0.9"/>` +
    neon(`M${cx - 2.6} 26.4 L${cx + 0.8} 29 L${cx - 1.2} 29.6 L${cx + 2.6} 32`, AMB, '#fff3c4', 0.8) +
    // 腹部：一排电容
    P('M10 43 Q29 48 48 43 L47 55 Q29 60 12 55 Z', 'url(#d)', 1.1) +
    [16, 23, 30, 37].map((x) => `<rect x="${x + (q ? -1 : 0)}" y="46.5" width="4.5" height="7.5" rx="1" fill="#39414d" stroke="${O}" stroke-width="0.8"/>` + line(`M${x + (q ? -1 : 0) + 1} 49 h2.5`, AMB, 0.9)).join('') +
    hazard(7, 16, 3, 2.5, 3.5) +
    hi('M7 20 Q5 34 8 46', 1, 0.45) +
    rivet(10, 26) + rivet(10, 38) + rivet(50, 20) + rivet(48, 40));
}

// ---------------------------------------------------------------- 背（替换件）：浮游炮舱。一个敞口的机库，里面停着一架无人机，顶上一根指挥天线
function droneBay(q) {
  return svg(50, 62, lg('m', PLATE, 'h') + lg('d', DARK),
    // 天线
    line('M10 9 L7 1', '#3b4250', 1.6) + dot(7, 1.6, 1, CORE) +
    // 舱体
    P('M3 9 L44 8 Q48 9 48 14 L47 50 Q46 54 42 54 L6 55 Q2 54 2 50 Z', 'url(#m)') +
    (q ? P('M44 9.5 L49.5 12 L49 50 L46 53 Z', '#3d4552', 1) : '') +
    // 机库口：黑洞洞的开口 + 上下两道导轨
    `<rect x="6" y="12" width="32" height="20" rx="2" fill="#0d1116" stroke="${O}" stroke-width="1.2"/>` +
    line('M7 14.5 H37 M7 29.5 H37', '#3b4250', 1.1) +
    // 停在里面的无人机：扁机身、红眼、炮管
    `<ellipse cx="${q ? 21 : 22}" cy="22" rx="10" ry="4.6" fill="#6a7585" stroke="${O}" stroke-width="1.1"/>` +
    `<rect x="${q ? 23 : 25}" y="24" width="9" height="2.6" fill="#272d37" stroke="${O}" stroke-width="0.7"/>` +
    dot(q ? 25 : 27, 21, 1.5, EYE) +
    neon('M8 34.5 H36', CORE, '#e6fdff', 0.8) +
    hazard(6, 37, 5, 3, 3.5) +
    // 散热口
    `<rect x="9" y="43" width="26" height="8" rx="1.5" fill="#1d2129" stroke="${O}" stroke-width="1.1"/>` +
    grille(11, 45.5, 22, 2, 3) +
    dot(41, 30, 1.3, CORE) + rivet(6, 40) + rivet(42, 50) + rivet(42, 12));
}

// ---------------------------------------------------------------- 手臂：上臂一块厚肩甲；前臂一节炮筒似的护臂，肘后（左端下方）一个喷气口
function pauldron(q) {
  return svg(44, 36, lg('m', PLATE) + lg('d', DARK),
    P('M1 18 Q1 2 18 2 Q39 2 43 16 Q43 29 30 34 L6 34 Q1 30 1 18 Z', 'url(#m)') +
    (q ? shade('M1 25 Q15 30 30 29 L30 34 L6 34 Q1 30 1 25 Z', 0.28) : '') +
    hi('M7 8 Q18 4 32 6', 1.4) +
    hazard(q ? 12 : 10, 22, 4, 3, 4) +
    P('M30 6 L38 9 L36 15 L29 13 Z', 'url(#d)', 1) +
    rivet(7, 16) + rivet(37, 22));
}
function vambrace(q) {
  return svg(34, 26, lg('m', PLATE) + lg('d', DARK) + rg('j', FLAME),
    // 喷气口：在肘后，朝下（图片 +y）
    P('M2 18 L10 18 L11 25 L1 25 Z', 'url(#d)', 1.1) +
    P('M2 2.5 L32 1.5 L33 21 L2 20 Z', 'url(#m)') +
    (q ? shade('M2 15 L33 15.5 L33 21 L2 20 Z', 0.3) : '') +
    line('M12 2 V20.5 M22 1.8 V20.8', O, 1) +
    hi('M4 5 L31 4.2', 0.9) +
    `<rect x="${q ? 23 : 24}" y="9" width="7" height="5" rx="0.6" fill="#06161c" stroke="${O}" stroke-width="0.8"/>` +
    neon(`M${q ? 24 : 25} 11.5 L${q ? 29 : 30} 11.5`, CORE, '#e6fdff', 0.8) +
    rivet(7, 10) + rivet(17, 10));
}

// ---------------------------------------------------------------- 手：比手大两圈的方头铁拳，指节四道
function fist(q) {
  return svg(34, 32, lg('m', PLATE) + lg('d', DARK),
    P('M1 8 L13 5 L13 27 L1 24 Z', 'url(#d)', 1.3) +
    P('M11 2 L29 3 Q33 4 33 9 L33 24 Q33 29 28 29 L11 30 Z', 'url(#m)') +
    (q ? P('M27 3.5 L33.5 6 L33.5 26 L27 29 Z', '#7d8898', 1.1) : '') +
    line(`M${q ? 27 : 27.5} 4 V29`, O, 1) +
    [8, 13.5, 19, 24.5].map((y) => line(`M${q ? 28 : 28.5} ${y} L32.5 ${y}`, '#0b0a10', 0.9)).join('') +
    hazard(14, 12, 3, 2, 8) +
    rivet(5, 11) + rivet(5, 21) + rivet(23, 25));
}

// ---------------------------------------------------------------- 腿：粗大腿甲；小腿一节大液压筒，后面一个朝下的喷火口
function cuisse(q) {
  return svg(44, 26, lg('m', PLATE) + lg('d', DARK),
    P('M2 3 Q22 0 42 3 L41 23 Q22 26 3 23 Z', 'url(#m)') +
    (q ? shade('M3 18 Q22 21 41 18 L41 23 Q22 26 3 23 Z', 0.3) : '') +
    line('M22 2 V24.5', O, 1) + hi('M6 7 L19 6', 1) +
    // 液压杆
    line('M26 8 L39 8', '#2b313b', 3) + line('M26 8 L39 8', '#c8d1dc', 1.1) +
    rivet(10, 17) + rivet(34, 17));
}
function shin(q) {
  return svg(48, 32, lg('m', PLATE) + lg('d', DARK) + rg('j', FLAME),
    // 喷火舱（在小腿后面）
    P('M16 19 L38 19 Q41 20 41 23 L41 29 Q40 31 37 31 L18 31 Q15 30 15 27 Z', 'url(#d)', 1.3) +
    P('M39 21 L46 23 L47 30 L40 30.5 Z', '#3a404c', 1.1) +
    `<ellipse cx="45.5" cy="27" rx="1.8" ry="3.2" fill="url(#j)"/>` +
    line('M19 25 L37 25', '#3b4250', 1) +
    // 小腿装甲
    P('M3 3 L46 4 L46 21 L3 22 Z', 'url(#m)') +
    (q ? shade('M3 17 L46 17 L46 21 L3 22 Z', 0.3) : '') +
    P('M1 1 Q10 -1 14 4 L14 20 Q10 25 1 23 Z', '#6a7585', 1.2) +
    hazard(q ? 19 : 18, 8, 4, 2.5, 4) +
    hi('M17 5.5 L44 6', 0.9) + rivet(7, 12, 1.1) + rivet(42, 15));
}

// ---------------------------------------------------------------- 足：宽厚平底的重靴，前面一道踩地用的铁唇，脚跟一个散热口
function stomper(q) {
  return svg(38, 24, lg('m', PLATE) + lg('s', [[0, '#2a2c33'], [1, '#121216']]),
    P('M1 1 L15 1 L16 8 L31 9 Q36 10 36 15 L36 17 L1 17 Z', 'url(#m)') +
    (q ? P('M24 9 L31 9 Q36 10 36 15 L36 17 L24 17 Q22 13 24 9 Z', '#7d8898', 1.1) : '') +
    P('M0.5 16 L37.5 16 L37.5 23 L0.5 23 Z', 'url(#s)', 1.4) +
    P('M33 14 L37.5 14 L37.5 23 L33 23 Z', '#3a404c', 1) +
    line('M4 23 V20 M9 23 V20 M14 23 V20 M19 23 V20 M24 23 V20 M29 23 V20', '#3c3f48', 1) +
    hazard(17, 11, 3, 2, 3.5) +
    grille(3, 6, 8, 3, 2.6) + rivet(13, 4));
}

const art = {};
const add = (name, fn) => { art[name] = fn(false); art[`${name}_q`] = fn(true); };
add('mk_helm', helm);
add('mk_cannon', cannon);
add('mk_chest', chest);
add('mk_pod', pod);
add('mk_emp', empCore);
add('mk_bay', droneBay);
add('mk_pauldron', pauldron);
add('mk_vambrace', vambrace);
add('mk_fist', fist);
add('mk_cuisse', cuisse);
add('mk_shin', shin);
add('mk_stomper', stomper);

module.exports.art = art;
