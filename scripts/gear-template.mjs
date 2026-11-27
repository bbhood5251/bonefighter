// 画师模板（纯函数，脚本和浏览器里的素材工作台共用）：一个骨骼插槽的画布、挂点和身体轮廓，画成 SVG。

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
    // 武器：握把在挂点，手是一个小圆
    case 'weapon': return `<circle cx="${px}" cy="${py}" r="6"/>`;
    default: return '';
  }
}

/**
 * slot：src/data/gearSlots.json 里的一条；size / pivot 不写就用插槽的约定（武器这类自定画布的才需要传）。
 * res：导出倍数（SVG 的 width / height = 画布 × res，viewBox 还是游戏像素）
 */
export function templateSvg(bone, slot, res = 8, size = slot.canvas, pivot = slot.pivot) {
  const [w, h] = size;
  const [px, py] = pivot;
  const grid = [];
  for (let x = 0; x <= w; x += 2) grid.push(`M${x} 0V${h}`);
  for (let y = 0; y <= h; y += 2) grid.push(`M0 ${y}H${w}`);
  const facing = bone === 'back' ? '← 垂下来的方向' : bone === 'weapon' ? '↓ 刃 / 头朝下' : slot.rotation ? '脸 / 胸口朝右 →' : '→ 远离身体的一端';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * res}" height="${h * res}" viewBox="0 0 ${w} ${h}">
<!-- ${slot.name}（${bone}）模板：画布 ${w}×${h} 游戏像素，按 ${res} 倍导出 = ${w * res}×${h * res}。${slot.note}。
     在这张图上面新建图层画装备；导出时把模板图层隐藏，背景透明，不要裁边。 -->
<rect width="${w}" height="${h}" fill="#f4f4f6"/>
<path d="${grid.join('')}" stroke="#d9dbe3" stroke-width="0.06" fill="none"/>
<g fill="#b9c4d6" fill-opacity="0.75" stroke="#6b7a94" stroke-width="0.25">${bodyGuide(bone, pivot)}</g>
<rect x="0.1" y="0.1" width="${w - 0.2}" height="${h - 0.2}" fill="none" stroke="#e0457b" stroke-width="0.2" stroke-dasharray="1 0.6"/>
<g stroke="#00a8c8" stroke-width="0.25" fill="none"><path d="M${px - 3} ${py}H${px + 3}M${px} ${py - 3}V${py + 3}"/><circle cx="${px}" cy="${py}" r="1.4"/></g>
<text x="0.8" y="${h - 0.8}" font-size="1.9" font-family="sans-serif" fill="#3a4256">${slot.name} ${w}×${h} · 挂点 (${px}, ${py}) · ${facing}</text>
</svg>
`;
}
