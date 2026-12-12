// 太极练功服：照一张太极拳练功服的参考图做的四件（身体、手臂、腿、足）。
// 参考图里读出来的东西：白色带淡蓝阴影的丝绸练功服、立领、一排盘扣（对襟）、上衣长过胯、
// 宽大的袖子在手腕收成翻折的袖口、宽松的灯笼裤在脚踝收紧、白色布鞋配厚厚的千层底。
// 只取配色、轮廓和这几样标志性的东西，按游戏的画风重新画（深色描边、少量高光）。
//
// 内置装备 tc_*（src/data/equipment.ts）的图由 scripts/gen-gear.cjs 从这里的 art 导出。
const { svg, lg, P, line, shade, O } = require('../.claude/skills/gear-from-art/pack.cjs');

// 丝绸：白到淡蓝
const SILK = [[0, '#ffffff'], [0.55, '#e7eef9'], [1, '#a9c3e6']];
const SILK_H = [[0, '#a3bfe4'], [0.28, '#dbe6f6'], [0.7, '#ffffff'], [1, '#cddcf1']];
const FOLD = '#8fafda';
const KNOT = '#8a7b67';
const SOLE = '#f7f3ea';
const hi = (d, w = 1, o = 0.85) => line(d, '#ffffff', w, `opacity="${o}"`);
// 盘扣：一道横着的布条，中间一个结
const frog = (x0, x1, y) =>
  line(`M${x0} ${y} L${x1} ${y}`, KNOT, 1.3) + `<circle cx="${(x0 + x1) / 2}" cy="${y}" r="1.05" fill="${KNOT}" stroke="${O}" stroke-width="0.5"/>`;

// ---------------------------------------------------------------- 身体：立领对襟练功服，下摆长过胯
const jacketBody = 'M8 12 Q26 7 45 12 Q47 30 44 45 L46 64 Q27 67.5 7 64 L10 45 Q7 30 8 12 Z';
const jacket = svg(52, 68, lg('w', SILK_H, 'h'),
  P(jacketBody, 'url(#w)') +
  // 衣服的褶子
  line('M14 18 Q16 34 13 50 M22 46 Q21 56 19 64', FOLD, 0.9, 'opacity="0.8"') +
  line('M11 60 Q26 62.5 43 60', FOLD, 0.8, 'opacity="0.6"') +
  hi('M33 15 Q36 26 34 36', 1.1, 0.9) +
  // 前襟（侧面看在身前）和一排盘扣
  line('M40 11.5 Q43 30 41 45 L42.5 64.5', '#7f9ccc', 1) +
  [16, 22, 28, 34, 40, 46].map((y, i) => frog(36.5 + (i > 3 ? 0.5 : 0), 44.5 - (i > 4 ? 1 : 0), y)).join('') +
  // 立领
  P('M18 3.5 Q27 1.5 36 3.5 L37 12 Q27 10 17 12 Z', 'url(#w)', 1.2) +
  line('M18.5 9.5 Q27 7.8 36.5 9.5', FOLD, 0.7) + frog(33.5, 38, 7.5));
const jacketQ = svg(52, 68, lg('w', SILK_H, 'h'),
  P(jacketBody, 'url(#w)') +
  shade('M8 12 Q12 10.6 16 10 L15.5 45 L17 65.6 Q11 65 7 64 L10 45 Q7 30 8 12 Z', 0.12) +
  line('M18 18 Q20 34 17 50 M24 47 Q23 56 21 64', FOLD, 0.9, 'opacity="0.8"') +
  line('M11 60 Q26 62.5 43 60', FOLD, 0.8, 'opacity="0.6"') +
  hi('M39 15 Q42 26 40 36', 1.1, 0.9) +
  // 斜着看：对襟转到身前中间偏右，盘扣整条露出来
  line('M32 11 Q34 30 32.5 45 L33.5 66', '#7f9ccc', 1.1) +
  [16, 22, 28, 34, 40, 46].map((y) => frog(28, 37.5, y)).join('') +
  P('M21 3.5 Q31 1.2 40 3.8 L40.5 12.2 Q31 10 20 12 Z', 'url(#w)', 1.2) +
  shade('M21 3.5 Q24 2.6 26 2.4 L25.5 11.2 Q23 11.4 20 12 Z', 0.12) +
  line('M21.5 9.5 Q31 7.6 40 9.8', FOLD, 0.7) + frog(29, 35, 7.5));

// ---------------------------------------------------------------- 胯：上衣的下摆（盖住躯体自带的腰带和裤腰），两边开衩
const hemBody = 'M1 0.5 L39 0.5 Q40.5 10 40 20 Q20 23.5 0 20 Q-0.5 10 1 0.5 Z';
const hem = svg(40, 26, lg('w', SILK_H, 'h'),
  P(hemBody, 'url(#w)') +
  line('M35 0.5 L36 21', '#7f9ccc', 1) + frog(31, 39, 5) +
  line('M20 9 L20 21.5', '#7f9ccc', 0.9) + line('M9 3 Q10 12 8 20', FOLD, 0.8, 'opacity="0.7"'));
const hemQ = svg(40, 26, lg('w', SILK_H, 'h'),
  P(hemBody, 'url(#w)') +
  shade('M1 0.5 L8 0.5 L8 21.4 Q4 21 0 20 Q-0.5 10 1 0.5 Z', 0.12) +
  line('M28 0.5 L28.5 22', '#7f9ccc', 1.1) + frog(23, 33, 5) +
  line('M14 9 L14 21.8', '#7f9ccc', 0.9));

// ---------------------------------------------------------------- 手臂：宽大的袖子（上臂）+ 往手腕张开、收成翻折袖口（前臂）
const sleeveBody = 'M7 6 L30 7 Q38 8 38 16 Q38 25 30 26 L7 27 Q0 26 0 16.5 Q0 6.5 7 6 Z';
const sleeve = svg(38, 32, lg('w', SILK),
  P(sleeveBody, 'url(#w)') +
  line('M14 8 Q19 16 14 25 M25 8.5 Q29 16 25 25', FOLD, 0.9, 'opacity="0.75"') +
  hi('M8 9 L30 9.6', 1, 0.85));
const sleeveQ = svg(38, 32, lg('w', SILK),
  P(sleeveBody, 'url(#w)') +
  shade('M1 21 Q3 26.4 7 27 L30 26 Q36.5 25 37.6 21 Z', 0.13) +
  line('M15.5 8 Q20.5 16 15.5 25 M26.5 8.5 Q30.5 16 26.5 25', FOLD, 0.9, 'opacity="0.75"') +
  hi('M9 8.6 L31 9.2', 1, 0.85));
const cuffSleeve = 'M0 6 Q11 4 21 2 L21 24 Q11 22 0 20 Z';
const cuff = svg(30, 26, lg('w', SILK),
  P(cuffSleeve, 'url(#w)') +
  line('M8 6 Q12 13 8 20 M15 4.5 Q19 13 15 21.5', FOLD, 0.9, 'opacity="0.75"') +
  // 翻折的袖口
  P('M20.5 5 L27.5 6.5 L27.5 19.5 L20.5 21 Z', '#ffffff', 1.2) + line('M23.5 5.8 L23.5 20.2', FOLD, 0.7) +
  hi('M3 7.5 Q11 5.8 19 4.5', 1, 0.85));
const cuffQ = svg(30, 26, lg('w', SILK),
  P(cuffSleeve, 'url(#w)') +
  shade('M0 17 Q11 19 21 21 L21 24 Q11 22 0 20 Z', 0.14) +
  line('M9.5 6 Q13.5 13 9.5 20 M16.5 4.5 Q20.5 13 16.5 21.5', FOLD, 0.9, 'opacity="0.75"') +
  P('M20 4.5 L28 6.2 L28 19.8 L20 21.5 Z', '#ffffff', 1.2) + line('M24 5.5 L24 20.6', FOLD, 0.7) +
  shade('M20 18 L28 17 L28 19.8 L20 21.5 Z', 0.12) +
  hi('M3 7.5 Q11 5.8 19 4.5', 1, 0.85));

// ---------------------------------------------------------------- 腿：宽松的裤腿（大腿）+ 灯笼裤腿在脚踝收紧（小腿）
const pantsBody = 'M4 3 Q22 1 40 3.5 Q46 5 46 14 Q46 23 40 24.5 Q22 27 4 25 Q-1 14 4 3 Z';
const pants = svg(46, 28, lg('w', SILK),
  P(pantsBody, 'url(#w)') +
  line('M15 4 Q19 13 14 24 M30 4 Q34 14 29 25', FOLD, 0.9, 'opacity="0.75"') +
  hi('M7 6 Q22 4 38 6.5', 1.1, 0.9));
const pantsQ = svg(46, 28, lg('w', SILK),
  P(pantsBody, 'url(#w)') +
  shade('M2 20 Q4 25.5 22 26 Q35 25.6 45 20 Q46 23 40 24.5 Q22 27 4 25 Z', 0.13) +
  line('M17 4 Q21 13 16 24 M32 4 Q36 14 31 25', FOLD, 0.9, 'opacity="0.75"') +
  hi('M8 5.5 Q23 3.5 39 6', 1.1, 0.9));
const lanternBody = 'M3 3 Q20 0 32 3 Q38 5 40 8 L40 18 Q38 21 32 23 Q20 26 3 23 Q-1 13 3 3 Z';
const lantern = svg(46, 26, lg('w', SILK),
  P(lanternBody, 'url(#w)') +
  // 往脚踝收的褶子
  line('M14 2.5 Q26 9 38 9.5 M14 23.5 Q26 17 38 16.5 M20 12.8 L38 13', FOLD, 0.85, 'opacity="0.8"') +
  // 裤脚的收口
  P('M38 7.5 L43 8.5 L43 17.5 L38 18.5 Z', '#ffffff', 1.1) +
  hi('M6 5.5 Q18 3 28 4.5', 1.1, 0.9));
const lanternQ = svg(46, 26, lg('w', SILK),
  P(lanternBody, 'url(#w)') +
  shade('M2 18 Q10 23.5 20 24 Q30 24 40 16 L40 18 Q38 21 32 23 Q20 26 3 23 Z', 0.13) +
  line('M15.5 2.5 Q27 9 38 9.5 M15.5 23.5 Q27 17 38 16.5 M21.5 12.8 L38 13', FOLD, 0.85, 'opacity="0.8"') +
  P('M37.5 7 L43.5 8.2 L43.5 17.8 L37.5 19 Z', '#ffffff', 1.1) +
  hi('M7 5 Q19 2.6 29 4', 1.1, 0.9));

// ---------------------------------------------------------------- 足：白色布鞋，厚厚的千层底（底边一圈针脚）
const shoe = svg(30, 22, lg('w', SILK),
  P('M5 8 L14 8.5 Q19 9.5 24 11 Q28.5 12 28 16.5 L4 16.5 Z', 'url(#w)') +
  line('M14 9 Q17 12.5 22 11', FOLD, 0.8) + hi('M7 10.5 L13 10.8', 1, 0.85) +
  P('M3.5 16.5 L28.5 16.5 Q29.3 18.5 28.3 20.5 L3.5 20.5 Z', SOLE, 1.2) +
  line('M5.5 18.5 L27 18.5', '#b9a98c', 0.7, 'stroke-dasharray="1.2 1"'));
const shoeQ = svg(30, 22, lg('w', SILK),
  P('M5 8 L14 8.5 Q18 9.5 21 10.6 Q26.5 12 26 16.5 L4 16.5 Z', 'url(#w)') +
  // 鞋头转过来，变短变圆
  P('M16.5 10.2 L21 10.6 Q26.5 12 26 16.5 L16.5 16.5 Q15 13.5 16.5 10.2 Z', '#f4f7fc', 1) +
  hi('M7 10.5 L13 10.8', 1, 0.85) +
  P('M3.5 16.5 L26.5 16.5 Q27.3 18.5 26.3 20.5 L3.5 20.5 Z', SOLE, 1.2) +
  line('M5.5 18.5 L25 18.5', '#b9a98c', 0.7, 'stroke-dasharray="1.2 1"'));

// 混元太极（玩家版，hy_*）：同一套图换成黑色的上衣、袖子和布鞋，白色盘扣；裤子还是白的（tc_pants / tc_lantern），
// 一眼能和大师马的一身白分开。一次替换所有颜色，免得前一个换出来的颜色又被后一个换掉
const DARK = {
  '#ffffff': '#4a4d57', '#e7eef9': '#33363e', '#a9c3e6': '#1c1e24', '#a3bfe4': '#1c1e24', '#dbe6f6': '#2e3139',
  '#cddcf1': '#25282f', '#8fafda': '#5d6270', '#7f9ccc': '#6b7080', '#f4f7fc': '#3a3d46', '#8a7b67': '#e8e2d4',
};
const dark = (text) => text.replace(/#[0-9a-fA-F]{6}\b/g, (c) => DARK[c.toLowerCase()] ?? c);

module.exports.art = {
  hy_jacket: dark(jacket), hy_jacket_q: dark(jacketQ),
  hy_hem: dark(hem), hy_hem_q: dark(hemQ),
  hy_sleeve: dark(sleeve), hy_sleeve_q: dark(sleeveQ),
  hy_cuff: dark(cuff), hy_cuff_q: dark(cuffQ),
  hy_shoes: dark(shoe), hy_shoes_q: dark(shoeQ),
  tc_jacket: jacket, tc_jacket_q: jacketQ,
  tc_hem: hem, tc_hem_q: hemQ,
  tc_sleeve: sleeve, tc_sleeve_q: sleeveQ,
  tc_cuff: cuff, tc_cuff_q: cuffQ,
  tc_pants: pants, tc_pants_q: pantsQ,
  tc_lantern: lantern, tc_lantern_q: lanternQ,
  tc_shoes: shoe, tc_shoes_q: shoeQ,
};
