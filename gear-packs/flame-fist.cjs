// 炎拳：套装「炎拳」的身体外观、发型、表情和立绘（fl_*）。原创设计：晒黑的武者，赤膊缠腰布，
// 暗红练功裤配火纹裤脚，手脚缠绷带，一头往后烧的火焰色头发，脸颊上一道火纹。
// 装备（炎冠、火纹战袍、火焰护臂、炎拳套、疾风靴）照旧盖在上面。
//
// 画布和挂点跟同一个骨骼的装备一致（头 50×50 挂点 25,38；躯干 52×68 挂点 26,56 ……），
// 大腿、小腿要盖住整根骨骼（40 像素），所以画布比装备的长：大腿 50×24 挂点 6,12，小腿 50×20 挂点 5,10。
// 发型的画布也大：64×64，挂点（脖子根）32,52。四肢的图上面那一边是身体的正面。
// 内置外观 fl_body / 发型 fl_hair（src/data/equipment.ts）的图由 scripts/gen-gear.cjs 从这里的 art 导出。
const { lg, P, line, shade, O } = require('../.claude/skills/gear-from-art/pack.cjs');

const svg = (w, h, defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>\n`;

const SKIN = '#c98a5e';
const SKIN_D = '#a2683f';
const SKIN_L = '#e2a878';
const MUSCLE = '#8a5330';
const PANTS = '#6a1d16';
const PANTS_D = '#3f100c';
const WRAP = '#eadfc4';
const WRAP_D = '#b3a584';
const BELT = '#2a1a16';
const GOLD = '#f2c14e';
const EMBER = '#e2491c';
const BROW = '#5a240c';
const MOUTH = '#5a1410';
const FLAME = [[0, '#fff3a8'], [0.35, '#ffb347'], [0.7, '#ff5a1f'], [1, '#b3180f']];
const DEFS_SKIN = lg('sk', [[0, SKIN_L], [0.55, SKIN], [1, SKIN_D]], 'h');
const DEFS_HAIR = lg('fh', FLAME);

const wrapLines = (list) => list.map((d) => line(d, WRAP_D, 0.8)).join('');

// ---------------------------------------------------------------- 头（带一截脖子）
const NECK = P('M20.5 33 L30.5 34.5 L31 45.5 L20 45.5 Z', SKIN_D, 1.4);
const SKULL = 'M11 23 Q10 9 25 8.5 Q38 8.5 39 20 L39.5 24 L41.6 27.6 L39.3 28.6 L39.4 31 Q39.5 36 33 38.5 L24 38.5 Q12 36 11 23 Z';
const SKULL_Q = 'M11 23 Q10 9 25 8.5 Q38.5 8.5 39.6 21 L39.8 29 Q39 36.5 32 38.6 L23 38.6 Q12 36 11 23 Z';
const EAR = `<ellipse cx="21.5" cy="26" rx="2.6" ry="3.7" fill="${SKIN_D}" stroke="${O}" stroke-width="1"/>`;
const TATTOO = P('M27 29.5 Q29.2 26 28.6 31 Q30.4 29.8 29.6 33.8 Q26.8 33.2 27 29.5 Z', EMBER, 0.6);
const headBase = NECK + P(SKULL, 'url(#sk)') + shade('M11 23 Q10 12 18 9.6 Q14.5 20 16.5 31.5 Q13 29 11 23 Z', 0.18) + EAR + TATTOO;
const eye = (x, y, rx = 2.6, ry = 1.9) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${O}" stroke-width="0.8"/>` +
  `<circle cx="${x + rx * 0.3}" cy="${y}" r="${Math.min(ry, 1.3)}" fill="#ff8a1f"/><circle cx="${x + rx * 0.3}" cy="${y}" r="0.6" fill="${O}"/>`;
const brow = (d) => line(d, BROW, 1.9);
const FACES = {
  // 平时：沉着
  idle: eye(34, 23.6) + brow('M30.5 20.2 L37.6 19.4') + line('M34.6 32.4 L38.8 32', O, 1.1),
  // 出招：皱眉大喝
  attack: eye(34, 23.8, 2.6, 1.4) + brow('M30.4 18.6 L37.8 21') +
    P('M34 30.8 L39.2 30 L38.8 34.8 Q36 35.8 34.4 34 Z', MOUTH, 0.9) + line('M35 31.3 L38.5 30.8', '#fff', 1),
  // 挨打：闭眼咬牙
  hurt: line('M32 21.8 L35.6 23.8 L32 25.6', O, 1.2) + brow('M30.5 20.6 L37 18.2') +
    P('M34 31.1 L39 30.7 L38.8 33.5 L34.2 33.9 Z', '#fff', 0.8) + line('M36.5 31 V33.7', O, 0.7),
  // 倒地：晕过去
  down: line('M32 21.8 L36 25.4 M36 21.8 L32 25.4', O, 1.2) + brow('M30.5 19.6 L37.4 19.6') +
    `<ellipse cx="37" cy="32.6" rx="1.6" ry="2.1" fill="${MOUTH}" stroke="${O}" stroke-width="0.8"/>`,
  // 胜利：咧嘴笑
  win: line('M31.4 24.4 Q34 21 36.6 24.4', O, 1.3) + brow('M30.5 19 Q34 17.4 37.6 18.8') +
    P('M33.4 30.8 Q37 31.6 39.3 30.1 Q39.6 34.8 36 35.2 Q33.9 34.8 33.4 30.8 Z', '#fff', 0.9),
};
const headBody = (mood) => headBase + FACES[mood];
// 45 度：两只眼睛、鼻梁、整张嘴
const headQBody =
  NECK + P(SKULL_Q, 'url(#sk)') + shade('M11 23 Q10 12 17 9.8 Q14 20 15.5 31 Q12.5 28.5 11 23 Z', 0.2) +
  `<ellipse cx="14.6" cy="26" rx="2" ry="3.4" fill="${SKIN_D}" stroke="${O}" stroke-width="1"/>` +
  P('M21.5 29.5 Q23.7 26 23.1 31 Q24.9 29.8 24.1 33.8 Q21.3 33.2 21.5 29.5 Z', EMBER, 0.6) +
  eye(28.6, 23.6, 2.5, 1.9) + eye(36.4, 23.6, 2, 1.8) + brow('M25.6 20.2 L31.4 19.6') + brow('M34.2 19.6 L38.8 20.2') +
  line('M33.6 24.6 L34.8 29 L33 29.6', MUSCLE, 1) + line('M29.4 32.8 Q33.4 33.8 37 32.4', O, 1.1);
const head = (mood) => svg(50, 50, DEFS_SKIN, headBody(mood));

// ---------------------------------------------------------------- 躯干：赤膊、胸口一道疤、腰上缠布
const TORSO = 'M12 56 L11 40 Q8 26 8 16 Q14 9 26 9 Q38 9 45 15 Q46 26 43 38 L41 56 Z';
const NECK_STUB = P('M21 2 L31 2 L32 12 L20 12 Z', SKIN_D, 1.4);
const SASH = P('M11.4 46 L42 44 L41 56 L12 56 Z', WRAP, 1.3) + wrapLines(['M11.8 49.6 L41.7 47.6', 'M12 53 L41.3 51.6']);
const torsoBody =
  NECK_STUB + P(TORSO, 'url(#sk)') +
  shade('M12 56 L11 40 Q8 26 8 16 Q11 12 15 10.4 Q13 28 16 42 L17 56 Z', 0.2) +
  line('M27 24.5 Q36 28 44.4 23', MUSCLE, 1.1) + line('M38.6 28.5 L37.6 44', MUSCLE, 0.9) +
  line('M35.6 33 L41.8 32 M35.2 38.6 L41.2 37.8', MUSCLE, 0.9) +
  line('M30 14.5 L37 20.5', '#f0c9a4', 1.3) + line('M32 14.2 L31.2 16.4 M35 16.8 L34.2 19', '#f0c9a4', 0.8) +
  SASH;
const torsoQBody =
  NECK_STUB + P(TORSO, 'url(#sk)') +
  shade('M12 56 L11 40 Q8 26 8 16 Q10 12.5 13 11 Q11.5 28 14 42 L14.5 56 Z', 0.22) +
  line('M15 24 Q23 28.5 30 24.5 Q37 28.5 44.4 23', MUSCLE, 1.1) + line('M30 13.5 L29.6 44', MUSCLE, 0.9) +
  line('M23.6 33.4 L29.6 32.6 M30 32.6 L36.4 33 M23.4 38.8 L29.6 38.2 M30 38.2 L36 38.6', MUSCLE, 0.9) +
  line('M22 14.5 L28 20', '#f0c9a4', 1.3) +
  SASH;

// ---------------------------------------------------------------- 胯：腰带、金扣、垂下来的一截红布
const hips = (bx) =>
  P('M3 4 L37 4 L37 21.5 Q20 25 3 21.5 Z', PANTS, 1.5) + shade('M3 4 L10 4 L10 23 Q6 22.6 3 21.5 Z', 0.25) +
  P('M2.4 3 L37.6 3 L37.6 9.4 L2.4 9.4 Z', BELT, 1.3) +
  P(`M${bx + 0.6} 9.4 L${bx + 5} 9.4 L${bx + 6} 20.5 L${bx + 3.2} 17.6 L${bx + 1.4} 21.6 Z`, EMBER, 1) +
  `<rect x="${bx}" y="3.6" width="5.6" height="5.2" rx="1" fill="${GOLD}" stroke="${O}" stroke-width="0.9"/>`;

// ---------------------------------------------------------------- 手臂
const UPPER = 'M9 9 Q2 9 2 16 Q2 23 9 23 L33 22 Q37.5 21.5 37.5 16 Q37.5 10.5 33 10 Z';
const upperBody = (dx) =>
  P(UPPER, 'url(#sk)') + shade('M3 19 Q5 23 9 23 L33 22 Q36.4 21.6 37.2 19 Z', 0.2) +
  line(`M${13 + dx} 10 Q${19 + dx} 15.5 ${15 + dx} 22.4`, MUSCLE, 1) +
  P(`M${23 + dx} 9.7 L${27.5 + dx} 9.9 L${27.5 + dx} 22.1 L${23 + dx} 22.3 Z`, EMBER, 1) + line(`M${25.2 + dx} 10 V22`, GOLD, 0.8);
const FORE = 'M3 3.5 L23 4 Q27.5 4.5 27.5 9 Q27.5 13.5 23 14 L3 14.5 Q0.5 13 0.5 9 Q0.5 5 3 3.5 Z';
const foreBody = (dy) =>
  P(FORE, 'url(#sk)') + shade('M1.4 12 Q2 14 3 14.5 L23 14 Q26.4 13.6 27.2 12 Z', 0.2) +
  line(`M5 ${6 + dy} Q11 ${4.6 + dy} 15 ${6.4 + dy}`, MUSCLE, 0.9) +
  P('M17 3.9 L24 4.1 Q27.4 4.8 27.4 9 Q27.4 13.2 24 13.9 L17 14.1 Z', WRAP, 1) + wrapLines(['M19.4 4 L18.6 14', 'M22 4.1 L21.2 14', 'M24.6 4.6 L24 13.6']);
const FIST = 'M3 5 Q3 3.5 6 3.5 L13 3.5 Q17.5 4 17.5 10 Q17.5 16 13 16.5 L6 16.5 Q3 16.5 3 15 Z';
const handBody = P(FIST, 'url(#sk)') + P('M3 5.6 L9 5.6 L9 14.4 L3 14.4 Z', WRAP, 0.9) + wrapLines(['M5 5.6 V14.4', 'M7 5.6 V14.4']) + line('M13.6 6 V14 M11 4.6 V7', MUSCLE, 0.9);
const handQBody = P(FIST, 'url(#sk)') + P('M3 5.6 L8 5.6 L8 14.4 L3 14.4 Z', WRAP, 0.9) + wrapLines(['M5.4 5.6 V14.4']) +
  line('M12 5.4 V14.6 M14.8 6.4 V13.6 M10 4.4 V6.6', MUSCLE, 0.9) + shade('M4 13.4 H15.6 Q14.6 16.2 13 16.5 L6 16.5 Q4 16.4 4 13.4 Z', 0.2);

// ---------------------------------------------------------------- 腿：暗红练功裤，裤脚一圈火纹，脚踝缠绷带
const THIGH = 'M7 2.5 L40 4 Q48.5 5 48.5 12 Q48.5 19 40 20 L7 21.5 Q1 20 1 12 Q1 4 7 2.5 Z';
const thighBody = (dy) =>
  P(THIGH, PANTS) + shade('M2 16 Q4 20.6 7 21.5 L40 20 Q46.6 19.4 48 16 Z', 0.28) +
  line(`M14 ${5 + dy} Q18.4 12 13.6 ${19 + dy} M28 ${5.6 + dy} Q31 12 27.6 ${19.4 + dy}`, PANTS_D, 1) +
  line(`M8 ${5.6 + dy} L41 ${6.8 + dy}`, EMBER, 1.2);
const SHIN = 'M5 2.5 L38 3.5 Q46 4.5 46 10 Q46 15.5 38 16.5 L5 17.5 Q0.5 16 0.5 10 Q0.5 4 5 2.5 Z';
const shinBody = (dy) =>
  P(SHIN, PANTS) + shade('M1.4 14 Q3 17 5 17.5 L38 16.5 Q44.4 15.8 45.6 13 Z', 0.28) +
  line(`M11 ${4.4 + dy} Q14 10 10.6 ${16 + dy}`, PANTS_D, 1) +
  P('M21 3 L25.4 6.4 L22.6 10 L25.4 13.6 L21 17 L30 16.8 L30 3.3 Z', EMBER, 0.8) +
  P('M30 3.3 L41 4.4 Q45.6 5.6 45.6 10 Q45.6 14.4 41 15.6 L30 16.8 Z', WRAP, 1) + wrapLines(['M33 3.6 L32.4 16.4', 'M36.4 4 L35.8 16', 'M39.8 4.4 L39.2 15.6', 'M43 5.6 L42.6 14.4']);
const FOOT = 'M4 8 L13 8 L24.5 13.5 Q28.5 16.5 27.5 20.5 L4 20.5 Z';
const footBody = P(FOOT, 'url(#sk)') + P('M4 8 L13 8 L15.4 13.2 L4 14.2 Z', WRAP, 0.9) + wrapLines(['M4.4 10.4 L14 9.8', 'M4.4 12.4 L15 11.8']) + line('M23 17 V20.2 M25.4 17.6 V20.2', MUSCLE, 0.8);
const footQBody = P(FOOT, 'url(#sk)') + P('M4 8 L13 8 L15.4 13.2 L4 14.2 Z', WRAP, 0.9) + wrapLines(['M4.4 10.4 L14 9.8', 'M4.4 12.4 L15 11.8']) +
  line('M19.6 16.4 V20.2 M22 16.6 V20.2 M24.4 17.2 V20.2', MUSCLE, 0.8) + shade('M5 18 H27.6 L27.5 20.5 L5 20.5 Z', 0.2);

// ---------------------------------------------------------------- 发型：往后上方烧的火焰
const HAIR = 'M45 34 Q47 26 42 22 L46 12 L38 18 L37 5 L30 16 L25 3 L22 17 L14 8 L15 22 L6 20 L12 30 L5 36 L14 38 Q15 44 19 47 L21 40 Q22 33 28 30 Q36 28 41 31 Z';
const hairBody =
  P(HAIR, 'url(#fh)', 1.5) +
  `<path d="M37 22 L36 12 L30.6 21 L26 10.6 L24.4 22 L17.6 15.6 L19.6 27 Q27 23 37 25 Z" fill="#fff3a8" opacity="0.7"/>` +
  line('M13 33 Q16 39 18.6 43', '#b3180f', 0.9, 'opacity="0.7"');
const hairQBody =
  P(HAIR, 'url(#fh)', 1.5) +
  `<path d="M37 22 L36 12 L30.6 21 L26 10.6 L24.4 22 L17.6 15.6 L19.6 27 Q27 23 37 25 Z" fill="#fff3a8" opacity="0.7"/>` +
  // 斜着看：额前多一撮
  P('M36 30 L44 24 L48 30 L44.6 30.6 L46 37 L41 32.6 Z', '#ff8a2a', 1.1) +
  shade('M5 36 L12 30 L6 20 L15 22 L14.4 14 Q11 28 16 44 Q14.4 41 14 38 Z', 0.18);

// ---------------------------------------------------------------- 立绘：把 45 度的头、头发和躯干放大，后面一片火
const portrait =
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400" viewBox="0 0 300 400"><defs>${DEFS_SKIN}${DEFS_HAIR}` +
  lg('bg', [[0, '#1a0806'], [0.6, '#4a120a'], [1, '#a8300c']]) + lg('bf', [[0, '#ffb347'], [1, '#b3180f']]) + `</defs>` +
  `<rect width="300" height="400" fill="url(#bg)"/>` +
  `<path d="M0 400 L0 250 L30 290 L46 200 L78 280 L96 150 L130 250 L150 120 L176 240 L206 140 L226 270 L256 190 L270 290 L300 230 L300 400 Z" fill="url(#bf)" opacity="0.55"/>` +
  `<path d="M0 400 L0 320 L40 340 L70 280 L110 330 L150 250 L190 330 L230 280 L262 340 L300 310 L300 400 Z" fill="#ffd27a" opacity="0.35"/>` +
  `<g transform="translate(9 214) scale(6)">${torsoQBody}</g>` +
  `<g transform="translate(40 60) scale(5)">${headQBody}</g>` +
  `<g transform="translate(5 -10) scale(5)">${hairQBody}</g>` +
  `</svg>\n`;

// 内置外观 / 发型（src/data/equipment.ts 的 fl_body、fl_hair）：scripts/gen-gear.cjs 直接从这里拿图
module.exports.art = {
  fl_head: head('idle'), fl_head_q: svg(50, 50, DEFS_SKIN, headQBody),
  fl_head_attack: head('attack'), fl_head_hurt: head('hurt'), fl_head_down: head('down'), fl_head_win: head('win'),
  fl_torso: svg(52, 68, DEFS_SKIN, torsoBody), fl_torso_q: svg(52, 68, DEFS_SKIN, torsoQBody),
  fl_pelvis: svg(40, 26, '', hips(30)), fl_pelvis_q: svg(40, 26, '', hips(22)),
  fl_upper_arm: svg(38, 32, DEFS_SKIN, upperBody(0)), fl_upper_arm_q: svg(38, 32, DEFS_SKIN, upperBody(-1.5)),
  fl_forearm: svg(28, 18, DEFS_SKIN, foreBody(0)), fl_forearm_q: svg(28, 18, DEFS_SKIN, foreBody(1.2)),
  fl_hand: svg(24, 20, DEFS_SKIN, handBody), fl_hand_q: svg(24, 20, DEFS_SKIN, handQBody),
  fl_thigh: svg(50, 24, '', thighBody(0)), fl_thigh_q: svg(50, 24, '', thighBody(1.2)),
  fl_shin: svg(50, 20, '', shinBody(0)), fl_shin_q: svg(50, 20, '', shinBody(1)),
  fl_foot: svg(30, 22, DEFS_SKIN, footBody), fl_foot_q: svg(30, 22, DEFS_SKIN, footQBody),
  fl_hair: svg(64, 64, DEFS_HAIR, hairBody), fl_hair_q: svg(64, 64, DEFS_HAIR, hairQBody),
  fl_art: portrait,
};
