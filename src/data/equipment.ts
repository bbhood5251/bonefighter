import { assetPart, boneKey, libraryAsset } from '../equipment/assets';
import type { EquipItem, EquipPart } from '../equipment/types';
import { localize, tr } from '../i18n/lang';
import { EN_EQUIPMENT } from '../i18n/en/equipment';

// 内置装备。图片在 public/equipment/，尺寸以世界像素为单位绘制。
// 绘制约定：肢体类图片横向（左端 = 关节）；头/身体/后背类图片竖直、面朝右，
// 因骨骼方向不同，头和身体用 rotation 90，后背用 -90。

const img = (name: string) => `/equipment/${name}.svg`;

// 每张图都有对应的 45 度图 public/equipment/<名字>_q.svg（scripts/gen-gear.cjs 末尾），角色斜对镜头时用
// 素材库（public/gear-assets/）里有同名素材时用素材库的：图、挂点、缩放都跟素材走，这里写的 pivot 只对原版图有效。
// 换一件装备的图 = 往素材库放一份同名素材，这个文件不用改
function part(slot: string, name: string, pivot: [number, number], extra: Partial<EquipPart> = {}): EquipPart {
  const asset = libraryAsset(name);
  // 握在手上的武器（slot 'hand'）用哪个部位的素材都行：背上背的和手里拿的常常是同一张图
  if (asset && (asset.bone === boneKey(slot) || slot === 'hand')) {
    // 喷口位置是照原版图标的，换了图就用素材自己的（asset.json 的 thrusters）
    const { thrusters: _old, scale = 1, ...rest } = extra;
    const base = assetPart(asset);
    // 这里写的 scale 是「在原大小上再放大 / 缩小多少」，和高清图缩回去的倍数相乘
    return { ...base, slot, ...rest, scale: base.scale * scale };
  }
  return { slot, image: img(name), image45: img(`${name}_q`), pivot, offset: [0, 0], rotation: 0, scale: 1, layer: 'over', ...extra };
}

// helmet = 整个罩住头（不画头发）
const head = (name: string, pivot: [number, number], helmet = false) =>
  part('head', name, pivot, { rotation: 90, ...(helmet ? { hidesHair: true } : {}) });
const torso = (name: string, pivot: [number, number]) => part('torso', name, pivot, { rotation: 90 });
// back 骨骼局部 +y 指向身体后方，offset 的 y 分量可把装备挪离脊柱
const back = (name: string, pivot: [number, number], rotation = -90, offset: [number, number] = [0, 0]) =>
  part('back', name, pivot, { rotation, offset, layer: 'behind' });
/** 披风：背在身后的布，会跟着动作飘 */
const cape = (name: string, pivot: [number, number]): EquipPart => ({ ...back(name, pivot), sway: 1 });
const pair = (slot: string, name: string, pivot: [number, number]) => part(slot, name, pivot, { symmetric: true });

/** 外观的一段身体：代替这一段用代码画的身体（图层 body） */
const skin = (slot: string, name: string, pivot: [number, number], extra: Partial<EquipPart> = {}) =>
  part(slot, name, pivot, { layer: 'body', ...(slot.endsWith('_R') ? { symmetric: true } : {}), ...extra });
const NO_STATS = { str: 0, agi: 0, end: 0, wgt: 0 };

/**
 * 给一件装备的部件挂上 3D 模型（render/fighterView.ts，说明见 docs/fighter-3d-handoff.md）：nodes 按部件的顺序写，
 * 每个是模型文件里的节点名；前面加 '+' = 加挂在骨骼上（attach，身体照画），不加 = 代替这一段身体（replace）。
 * wield（武器拿在手上）的部件接着 parts 往后排
 */
function modeled(item: EquipItem, url: string, nodes: readonly string[]): EquipItem {
  let i = 0;
  const put = (p: EquipPart): EquipPart => {
    const n = nodes[i++];
    if (!n) return p;
    const attach = n.startsWith('+');
    return { ...p, model: { url, node: attach ? n.slice(1) : n, ...(attach ? { mode: 'attach' as const } : {}) } };
  };
  return { ...item, parts: item.parts.map(put), ...(item.wield ? { wield: item.wield.map(put) } : {}) };
}
/** 银誓驱魔士整套的模型（scripts/3d/build_models.py 生成）：这一套的每个部件都有，所以穿整套的角色用 3D 画 */
const EX_3D = '/equipment3d/exorcist.glb';

/** 一套躯体：脖子以下的八段身体都是图。图由 gear-packs/bodies.cjs 生成，名字是「前缀_部位」，按标准身材画（游戏里跟着体型收细） */
function bodySkin(k: string, name: string): EquipItem {
  return {
    id: `${k}_body`, name, slot: 'skin', stats: NO_STATS, tags: [],
    parts: [
      skin('torso', `${k}_torso`, [26, 56], { rotation: 90 }),
      skin('pelvis', `${k}_pelvis`, [20, 13]),
      skin('upper_arm_R', `${k}_upper_arm`, [9, 16]),
      skin('forearm_R', `${k}_forearm`, [1, 9]),
      skin('hand_R', `${k}_hand`, [4, 10]),
      skin('thigh_R', `${k}_thigh`, [6, 12]),
      skin('shin_R', `${k}_shin`, [5, 10]),
      skin('foot_R', `${k}_foot`, [8, 15]),
    ],
  };
}
/** 一张脸：头本身的图，带四张表情图，挂着这个角色的立绘 */
function faceOf(k: string, name: string): EquipItem {
  return {
    id: `${k}_face`, name, slot: 'face', stats: NO_STATS, tags: [], art: img(`${k}_art`),
    parts: [
      skin('head', `${k}_head`, [25, 38], {
        rotation: 90,
        faces: { attack: img(`${k}_head_attack`), hurt: img(`${k}_head_hurt`), down: img(`${k}_head_down`), win: img(`${k}_head_win`) },
      }),
    ],
  };
}
/** 一个发型：挂点是脖子根，sway > 0 的会飘 */
function hairStyle(k: string, name: string, pivot: [number, number], sway = 0): EquipItem {
  return { id: `${k}_hair`, name, slot: 'hair', stats: NO_STATS, tags: [], parts: [part('head', `${k}_hair`, pivot, { rotation: 90, ...(sway ? { sway } : {}) })] };
}

/**
 * 外观部位（只改样子，不带属性和标签）：各套玩家套装有自己的脸，有的还有发型；躯体只有三类——炎拳的（矢量）、素体·女、素体·男（位图，见 CUT_BASE / CUT_MALE）
 * （驱魔士、法师的头发是她们的头部装备；动力甲的驾驶员剃了光头）
 */
const COSMETICS: EquipItem[] = [
  bodySkin('fl', '炎拳·武者之躯'),
  faceOf('fl', '炎拳·火纹脸'),
  hairStyle('fl', '炎拳·烈焰发', [32, 52], 0.3),
  faceOf('nj', '忍者·蒙面'),
  hairStyle('nj', '忍者·短刺头', [32, 52], 0.15),
  faceOf('jg', '重装·络腮胡'),
  hairStyle('jg', '重装·寸头', [32, 52]),
  faceOf('bw', '盾卫·白胡子'),
  hairStyle('bw', '盾卫·花白短发', [32, 52]),
  faceOf('pa', '动力甲·条码纹'),
  faceOf('mb', '铁舞·少女'),
  hairStyle('mb', '铁舞·品红短发', [32, 52], 0.25),
  faceOf('bl', '血爪·血痕'),
  hairStyle('bl', '血爪·白色长发', [44, 36], 0.5),
  modeled(faceOf('ex', '驱魔士·蓝瞳'), EX_3D, ['ex_head']),
  faceOf('cm', '法师·琥珀瞳'),
  faceOf('hy', '混元·清眉'),
  hairStyle('hy', '混元·发髻', [32, 52]),
  faceOf('gs', '苍星·碧瞳'),
  hairStyle('gs', '苍星·银蓝马尾', [44, 44], 0.5),
];

















/**
 * 裁剪测试（试验角色）：苍星枪手的设定图直接裁成位图部件，衣服都画在身体上，外观是躯体、脸、头发三件，能拆下来的（终端、裙子）单独成件。
 * 图由 scratchpad 里的 cut.py 从设定图裁出来（每个游戏像素 4 个像素），挂点是图片像素
 */
const CUT_TEST: EquipItem[] = [
  // 占位裙子（可选的一件，验证「跟着大腿摆」）：前后两片挂在骨盆上，各跟一条大腿
  { id: 'gc_skirt', name: '苍星·占位裙', slot: 'legs', stats: NO_STATS, tags: [], parts: [
    { slot: 'pelvis', image: '/equipment/gc_skirt_back.png', pivot: [80, 20], offset: [0, 0], rotation: 0, scale: 0.25, layer: 'over', follow: { side: 'back', k: 0.55 } },
    { slot: 'pelvis', image: '/equipment/gc_skirt_front.png', pivot: [80, 20], offset: [0, 0], rotation: 0, scale: 0.25, layer: 'over', follow: { side: 'front', k: 0.6 } },
  ] },
  // 从设定图上拆下来的衣服（scratchpad 的 gear.py：去掉肤色、小腿拆成护膝段和靴筒段、头上只留耳机），盖在素体上；电池匣还画在外套里，没有图。属性和标签照 CUT_LIKE 抄苍星枪手同部位的那件
  { id: 'gc_headset', name: '苍星·裁剪耳机', slot: 'head', stats: NO_STATS, tags: [], parts: [{ slot: 'head', image: '/equipment/gc_e_headset.png', image45: '/equipment/gc_e_headset.png', pivot: [77,113], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 90 }] },
  { id: 'gc_jacket', name: '苍星·裁剪外套', slot: 'torso', stats: NO_STATS, tags: [], parts: [{ slot: 'torso', image: '/equipment/gc_e_torso.png', image45: '/equipment/gc_e_torso.png', cover: '/equipment/gc_torso.png', pivot: [61,199], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 90 }, { slot: 'upper_arm_R', image: '/equipment/gc_e_upper_arm.png', image45: '/equipment/gc_e_upper_arm.png', cover: '/equipment/gc_upper_arm.png', pivot: [66,47], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true }] },
  { id: 'gc_cell', name: '苍星·裁剪电池匣', slot: 'back', stats: NO_STATS, tags: [], parts: [] },
  { id: 'gc_gloves', name: '苍星·裁剪手套', slot: 'hands', stats: NO_STATS, tags: [], parts: [{ slot: 'forearm_R', image: '/equipment/gc_e_forearm.png', image45: '/equipment/gc_e_forearm.png', cover: '/equipment/gc_forearm.png', pivot: [17,26], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true }, { slot: 'hand_R', image: '/equipment/gc_e_hand.png', image45: '/equipment/gc_e_hand_q.png', pivot: [13,27], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true, imageIn: '/equipment/gc_e_hand_grip.png', shapes: { open: { image: '/equipment/gc_e_hand_open.png', imageIn: '/equipment/gc_e_hand_open_in.png' }, grip: { image: '/equipment/gc_e_hand_grip.png' } } }] },
  { id: 'gc_kneepad', name: '苍星·裁剪护膝', slot: 'legs', stats: NO_STATS, tags: [], parts: [{ slot: 'pelvis', image: '/equipment/gc_e_pelvis.png', image45: '/equipment/gc_e_pelvis.png', cover: '/equipment/gc_pelvis.png', coverAll: true, pivot: [69,40], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0 }, { slot: 'thigh_R', image: '/equipment/gc_e_thigh.png', image45: '/equipment/gc_e_thigh.png', cover: '/equipment/gc_thigh.png', pivot: [17,35], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true }, { slot: 'shin_R', image: '/equipment/gc_e_shin_pad.png', image45: '/equipment/gc_e_shin_pad.png', cover: '/equipment/gc_m_shin_pad.png', pivot: [35,33], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true }] },
  { id: 'gc_boots', name: '苍星·裁剪战靴', slot: 'feet', stats: NO_STATS, tags: [], parts: [{ slot: 'shin_R', image: '/equipment/gc_e_shin_boot.png', image45: '/equipment/gc_e_shin_boot.png', cover: '/equipment/gc_m_shin_boot.png', pivot: [35,33], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true }, { slot: 'foot_R', image: '/equipment/gc_e_foot.png', image45: '/equipment/gc_e_foot_q.png', pivot: [30,34], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 0, symmetric: true, shapes: { point: { image: '/equipment/gc_e_foot_point.png' } } }] },
  // 从躯体上拆下来的终端：只戴在靠镜头那条前臂上
  { id: 'gc_terminal', name: '苍星·裁剪终端', slot: 'arms', stats: NO_STATS, tags: [], parts: [{ slot: 'forearm_R', image: '/equipment/gc_terminal.png', image45: '/equipment/gc_terminal.png', pivot: [16,23], offset: [0, 0], rotation: 0, scale: 0.25, layer: 'over', rim: '#3ad0ff' }] },
  { id: 'gc_face', name: '苍星·裁剪头', slot: 'face', stats: NO_STATS, tags: [], parts: [{ slot: 'head', image: '/equipment/gc_head.png', image45: '/equipment/gc_head_q.png', pivot: [77,113], offset: [0, 0], scale: 0.25, layer: 'body', rim: '#3ad0ff', rotation: 90 }] },
  { id: 'gc_hair', name: '苍星·裁剪马尾', slot: 'hair', stats: NO_STATS, tags: [], parts: [{ slot: 'head', image: '/equipment/gc_hair.png', image45: '/equipment/gc_hair.png', pivot: [322,98], offset: [0, 0], scale: 0.25, layer: 'behind', rim: '#3ad0ff', rotation: 90, sway: 0.5 }] },
];

/** 裁剪角色的装备 → 苍星枪手同部位的那件：属性、标签、声音都照抄（在 ITEMS 后面填上），两套打起来一样 */
const CUT_LIKE: Record<string, string> = {
  gc_headset: 'gs_headset', gc_jacket: 'gs_jacket', gc_cell: 'gs_cell', gc_terminal: 'gs_terminal',
  gc_gloves: 'gs_gloves', gc_kneepad: 'gs_kneepad', gc_skirt: 'gs_kneepad', gc_boots: 'gs_boots',
};








/**
 * 裁剪素体（试验）：只有身体、不带装备的位图躯体，装备照常盖在上面。脸（带表情）和头发是绑定的两件，可以换。
 * 原画照 docs/cutout-body-prompt.md 的提示词出，部件是分开画的，裁剪脚本只抠底、摆正、缩放（每个游戏像素 4 个像素）
 */
const CUT_BASE: EquipItem[] = [
  { id: 'gc_base', name: '素体·女', slot: 'skin', stats: NO_STATS, tags: [], set: { face: 'gc_base_face', hair: 'gc_base_hair' }, parts: [
    // 脖子：躯干的图领口很高、头只带一小截脖子，头一歪中间就空了——补一根肤色的圆柱，挂在躯干顶上、垫在躯干图的后面（先画）。不挂在 neck 上：那不是能放装备图的插槽
    { slot: 'torso', image: '/equipment/gc_b_neck.png', image45: '/equipment/gc_b_neck.png', pivot: [16,18], offset: [44, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: false },
    { slot: 'torso', image: '/equipment/gc_b_torso.png', image45: '/equipment/gc_b_torso.png', pivot: [60,195], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 90 },
    { slot: 'pelvis', image: '/equipment/gc_b_pelvis.png', image45: '/equipment/gc_b_pelvis.png', pivot: [59,68], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0 },
    { slot: 'upper_arm_R', image: '/equipment/gc_b_upper_arm.png', image45: '/equipment/gc_b_upper_arm.png', pivot: [12,23], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'forearm_R', image: '/equipment/gc_b_forearm.png', image45: '/equipment/gc_b_forearm.png', pivot: [12,22], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'hand_R', image: '/equipment/gc_b_hand.png', image45: '/equipment/gc_b_hand.png', pivot: [6,31], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true, imageIn: '/equipment/gc_b_hand_in.png', shapes: { open: { image: '/equipment/gc_b_hand_open.png', imageIn: '/equipment/gc_b_hand_open_in.png' }, grip: { image: '/equipment/gc_b_hand_grip.png' } } },
    { slot: 'thigh_R', image: '/equipment/gc_b_thigh.png', image45: '/equipment/gc_b_thigh.png', pivot: [26,39], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'shin_R', image: '/equipment/gc_b_shin.png', image45: '/equipment/gc_b_shin.png', pivot: [23,26], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'foot_R', image: '/equipment/gc_b_foot.png', image45: '/equipment/gc_b_foot_q.png', pivot: [17,26], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true, imageIn: '/equipment/gc_b_foot_in.png', shapes: { point: { image: '/equipment/gc_b_foot_point.png' } } },
  ] },
  { id: 'gc_base_face', name: '蓝瞳少女', slot: 'face', stats: NO_STATS, tags: [], parts: [
    // 整颗头（带脸）：图层 body = 代替用代码画的头。头不放在躯体里——换一张脸时，躯体自带的头会从后面露出来
    { slot: 'head', image: '/equipment/gc_b_face.png', image45: '/equipment/gc_b_face_q.png', pivot: [61,115], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 90, faces: { attack: '/equipment/gc_b_face_attack.png', hurt: '/equipment/gc_b_face_hurt.png', down: '/equipment/gc_b_face_hurt.png', win: '/equipment/gc_b_face_win.png' }, faces45: { win: '/equipment/gc_b_face_win_q.png' } },
  ] },
  // 马尾在整个人后面（会飘），头顶和刘海盖在头上
  { id: 'gc_base_hair', name: '白色高马尾', slot: 'hair', stats: NO_STATS, tags: [], parts: [
    { slot: 'head', image: '/equipment/gc_b_hair_tail.png', image45: '/equipment/gc_b_hair_tail.png', pivot: [112,102], offset: [0, 0], scale: 0.25, layer: 'behind', rotation: 90, sway: 0.5 },
    { slot: 'head', image: '/equipment/gc_b_hair_top.png', image45: '/equipment/gc_b_hair_top.png', pivot: [64,126], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 90 },
  ] },
];







// 素体·男：身体裁自一张侧面部件图，头、表情、头发裁自另一张（肤色调成一样的）。生成脚本不在仓库里，挂点是量出来的
const CUT_MALE: EquipItem[] = [
  { id: 'gm_base', name: '素体·男', slot: 'skin', stats: NO_STATS, tags: [], set: { face: 'gm_base_face', hair: 'gm_base_hair' }, parts: [
    { slot: 'torso', image: '/equipment/gm_b_neck.png', image45: '/equipment/gm_b_neck.png', pivot: [20,22], offset: [44, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: false },
    { slot: 'torso', image: '/equipment/gm_b_torso.png', image45: '/equipment/gm_b_torso.png', pivot: [57,214], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 90 },
    { slot: 'pelvis', image: '/equipment/gm_b_pelvis.png', image45: '/equipment/gm_b_pelvis.png', pivot: [59,44], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0 },
    { slot: 'upper_arm_R', image: '/equipment/gm_b_upper_arm.png', image45: '/equipment/gm_b_upper_arm.png', pivot: [23,27], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'forearm_R', image: '/equipment/gm_b_forearm.png', image45: '/equipment/gm_b_forearm.png', pivot: [19,24], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'hand_R', image: '/equipment/gm_b_hand.png', image45: '/equipment/gm_b_hand.png', pivot: [8,24], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true, imageIn: '/equipment/gm_b_hand_in.png', shapes: { open: { image: '/equipment/gm_b_hand_open.png', imageIn: '/equipment/gm_b_hand_open_in.png' }, grip: { image: '/equipment/gm_b_hand_grip.png' } } },
    { slot: 'thigh_R', image: '/equipment/gm_b_thigh.png', image45: '/equipment/gm_b_thigh.png', pivot: [36,36], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'shin_R', image: '/equipment/gm_b_shin.png', image45: '/equipment/gm_b_shin.png', pivot: [28,28], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true },
    { slot: 'foot_R', image: '/equipment/gm_b_foot.png', image45: '/equipment/gm_b_foot.png', pivot: [28,19], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 0, symmetric: true, shapes: { point: { image: '/equipment/gm_b_foot_point.png' } } },
  ] },
  { id: 'gm_base_face', name: '灰瞳青年', slot: 'face', stats: NO_STATS, tags: [], parts: [
    // 整颗头（带脸）：图层 body = 代替用代码画的头。头不放在躯体里——换一张脸时，躯体自带的头会从后面露出来
    { slot: 'head', image: '/equipment/gm_b_face.png', image45: '/equipment/gm_b_face_q.png', pivot: [37,109], offset: [0, 0], scale: 0.25, layer: 'body', rotation: 90, faces: { attack: '/equipment/gm_b_face_attack.png', hurt: '/equipment/gm_b_face_hurt.png', down: '/equipment/gm_b_face_hurt.png', win: '/equipment/gm_b_face_win.png' }, faces45: { attack: '/equipment/gm_b_face_attack_q.png', hurt: '/equipment/gm_b_face_hurt_q.png', down: '/equipment/gm_b_face_hurt_q.png', win: '/equipment/gm_b_face_win_q.png' } },
  ] },
  { id: 'gm_base_hair', name: '黑色短碎发', slot: 'hair', stats: NO_STATS, tags: [], parts: [
    { slot: 'head', image: '/equipment/gm_b_hair.png', image45: '/equipment/gm_b_hair_q.png', pivot: [42,117], pivot45: [54,122], offset: [0, 0], scale: 0.25, layer: 'over', rotation: 90 },
  ] },
];

/**
 * BOSS 装备（标签 boss，见 equipment/types.ts 的 BOSS_TAG）：只给 BOSS 角色穿，玩家选不到、爬塔不掉。
 * 数值只比混元太极那套（hy_*）高一截；BOSS 的强度主要来自穿满 4 件 boss 装备给的被动「宗师气场」（体力 ×1.5、伤害 +30%，见 skills.ts）。
 * 大师马（太极）一套：身体、手臂、腿、足是太极练功服（每件力 2、敏 6、耐 2），头、背、手还没有图（parts 空着）。
 * 全套力 23、敏 35、耐 12、重 7、魔 4（加上角色本身的 10）。每件带 1 个雷标签（thunder），7 件凑够 5 个解锁超必杀「雷附」
 */
const BOSS_GEAR: EquipItem[] = [
  // 太极练功服（tc_*）：照参考图画的白色丝绸练功服，图在 gear-packs/taichi.cjs。每件力 2、敏 6、耐 2
  { id: 'tc_jacket', name: '太极·练功服', slot: 'torso', stats: { str: 2, agi: 6, end: 2, wgt: 1 }, tags: ['boss', 'cloth', 'thunder'], parts: [torso('tc_jacket', [26, 56]), part('pelvis', 'tc_hem', [20, 3])] },
  {
    id: 'tc_sleeves', name: '太极·宽袖', slot: 'arms', stats: { str: 2, agi: 6, end: 2, wgt: 1 }, tags: ['boss', 'cloth', 'thunder'],
    parts: [pair('upper_arm_R', 'tc_sleeve', [9, 16]), pair('forearm_R', 'tc_cuff', [1, 13])],
  },
  {
    id: 'tc_pants', name: '太极·灯笼裤', slot: 'legs', stats: { str: 2, agi: 6, end: 2, wgt: 1 }, tags: ['boss', 'cloth', 'thunder'],
    parts: [pair('thigh_R', 'tc_pants', [4, 14]), pair('shin_R', 'tc_lantern', [4, 13])],
  },
  { id: 'tc_shoes', name: '太极·千层底布鞋', slot: 'feet', stats: { str: 2, agi: 6, end: 2, wgt: 1 }, tags: ['boss', 'cloth', 'thunder'], parts: [pair('foot_R', 'tc_shoes', [8, 15])] },
  { id: 'mds_head', name: '大师马·混元巾', slot: 'head', stats: { str: 2, agi: 4, end: 2, wgt: 1 }, tags: ['boss', 'thunder'], parts: [] },
  { id: 'mds_back', name: '大师马·阴阳图', slot: 'back', stats: { str: 3, agi: 3, end: 2, wgt: 1, mag: 4 }, tags: ['boss', 'thunder'], parts: [] },
  { id: 'mds_hands', name: '大师马·推手', slot: 'hands', stats: { str: 10, agi: 4, end: 0, wgt: 1 }, tags: ['boss', 'thunder'], parts: [] },
  // 巨像 MK-Ⅸ（巨型机甲，图在 gear-packs/mech.cjs）：一身重甲。每个部位对应一个周期技能（头 = 肩炮、背 = 导弹、身体 = 护盾、手臂 = 喷气冲拳、腿 = 喷火），
  // 部位打坏那个技能就没了。数值是草稿，技能接进来时再调
  {
    id: 'mk_head', name: '巨像·指挥舱', slot: 'head', stats: { str: 2, agi: -1, end: 6, wgt: 8 }, tags: ['boss', 'mech', 'metal', 'heavy'],
    parts: [head('mk_helm', [22, 42], true), part('torso', 'mk_cannon', [24, 63], { rotation: 90, layer: 'behind' })],
  },
  { id: 'mk_chest', name: '巨像·护盾核心', slot: 'torso', stats: { str: 1, agi: -2, end: 12, wgt: 14 }, tags: ['boss', 'mech', 'metal', 'heavy', 'barrier'], parts: [torso('mk_chest', [29, 62])] },
  // 替换件：换掉护盾核心 / 导弹舱，周期技能跟着换（电磁脉冲 / 浮游炮）
  { id: 'mk_core_emp', name: '巨像·脉冲核心', slot: 'torso', stats: { str: 3, agi: -2, end: 10, wgt: 14 }, tags: ['boss', 'mech', 'metal', 'heavy', 'emp'], parts: [torso('mk_emp', [29, 62])] },
  { id: 'mk_back', name: '巨像·导弹舱', slot: 'back', stats: { str: 3, agi: -1, end: 3, wgt: 10 }, tags: ['boss', 'mech', 'metal', 'heavy', 'pod'], parts: [back('mk_pod', [44, 20])] },
  { id: 'mk_drone_bay', name: '巨像·浮游炮舱', slot: 'back', stats: { str: 2, agi: 0, end: 3, wgt: 9 }, tags: ['boss', 'mech', 'metal', 'heavy', 'drone'], parts: [back('mk_bay', [44, 20])] },
  {
    id: 'mk_arms', name: '巨像·推进臂', slot: 'arms', stats: { str: 3, agi: 0, end: 5, wgt: 9 }, tags: ['boss', 'mech', 'metal', 'heavy'],
    parts: [pair('upper_arm_R', 'mk_pauldron', [10, 18]), { ...pair('forearm_R', 'mk_vambrace', [1, 11]), thrusters: [[6, 25]] }],
  },
  { id: 'mk_hands', name: '巨像·铁拳', slot: 'hands', stats: { str: 9, agi: -1, end: 1, wgt: 7 }, tags: ['boss', 'mech', 'metal', 'fist'], parts: [pair('hand_R', 'mk_fist', [5, 16])] },
  {
    id: 'mk_legs', name: '巨像·喷火腿', slot: 'legs', stats: { str: 1, agi: -1, end: 6, wgt: 10 }, tags: ['boss', 'mech', 'metal'],
    parts: [pair('thigh_R', 'mk_cuisse', [3, 13]), { ...pair('shin_R', 'mk_shin', [5, 12]), thrusters: [[45, 27]], thrustDir: -60 }],
  },
  { id: 'mk_feet', name: '巨像·踏地靴', slot: 'feet', stats: { str: 3, agi: -1, end: 3, wgt: 9 }, tags: ['boss', 'mech', 'metal', 'kick'], parts: [pair('foot_R', 'mk_stomper', [6, 13])] },
];

/**
 * 混元太极（玩家能选的太极套装）：和大师马的练功服同一套图，上衣、袖子、布鞋换成黑色（hy_*，gear-packs/taichi.cjs），裤子还是白的。
 * 走「高敏 + 高耐、轻、力弱」的路子：每件力 1、敏 4、耐 5、重 1，全套加上角色本身是力 14、敏 26、耐 30、重 14。
 * 现有套装里耐力高的都很重，这一套又快又耐打，但一下打不疼。标签 hunyuan：太极必杀技（化劲推手 / 单鞭 / 云手）看敏、耐门槛
 */
const HUNYUAN_GEAR: EquipItem[] = [
  { id: 'hy_jacket', name: '混元·练功服', slot: 'torso', stats: { str: 1, agi: 4, end: 5, wgt: 1 }, tags: ['hunyuan', 'cloth'], parts: [torso('hy_jacket', [26, 56]), part('pelvis', 'hy_hem', [20, 3])] },
  {
    id: 'hy_sleeves', name: '混元·宽袖', slot: 'arms', stats: { str: 1, agi: 4, end: 5, wgt: 1 }, tags: ['hunyuan', 'cloth'],
    parts: [pair('upper_arm_R', 'hy_sleeve', [9, 16]), pair('forearm_R', 'hy_cuff', [1, 13])],
  },
  {
    id: 'hy_pants', name: '混元·灯笼裤', slot: 'legs', stats: { str: 1, agi: 4, end: 5, wgt: 1 }, tags: ['hunyuan', 'cloth'],
    parts: [pair('thigh_R', 'tc_pants', [4, 14]), pair('shin_R', 'tc_lantern', [4, 13])],
  },
  { id: 'hy_shoes', name: '混元·布鞋', slot: 'feet', stats: { str: 1, agi: 4, end: 5, wgt: 1 }, tags: ['hunyuan', 'cloth'], parts: [pair('foot_R', 'hy_shoes', [8, 15])] },
];

const ITEMS: EquipItem[] = [
  ...COSMETICS,
  { id: 'helm_iron', name: '铁盔', slot: 'head', stats: { str: 0, agi: -1, end: 5, wgt: 6 }, tags: ['metal', 'heavy'], parts: [head('helm_iron', [26, 38], true)] },
  { id: 'hood_ninja', name: '忍者头巾', slot: 'head', stats: { str: 0, agi: 4, end: 0, wgt: 1 }, tags: ['wind', 'cloth'], parts: [head('hood_ninja', [26, 36], true)] },
  { id: 'mask_oni', name: '鬼面', slot: 'head', stats: { str: 3, agi: 0, end: 1, wgt: 2 }, tags: ['blood'], parts: [head('mask_oni', [22, 36])] },
  { id: 'tac_visor', name: '战术目镜', slot: 'head', stats: { str: 0, agi: 2, end: 1, wgt: 1 }, tags: ['tech'], parts: [head('tac_visor', [20, 36])] },
  { id: 'crown_flame', name: '炎冠', slot: 'head', stats: { str: 3, agi: 0, end: 0, wgt: 2, mag: 1 }, tags: ['fire'], parts: [{ ...head('crown_flame', [22, 40]), frames: ['/equipment/crown_flame_a1.svg', '/equipment/crown_flame_a2.svg'], fps: 9 }] },

  { id: 'chest_iron', name: '铁胸甲', slot: 'torso', stats: { str: 0, agi: -2, end: 10, wgt: 12 }, tags: ['metal', 'heavy'], parts: [torso('chest_iron', [24, 56])] },
  { id: 'vest_leather', name: '皮甲', slot: 'torso', stats: { str: 1, agi: 1, end: 4, wgt: 4 }, tags: ['leather'], parts: [torso('vest_leather', [24, 56])] },
  { id: 'robe_blood', name: '血纹战衣', slot: 'torso', stats: { str: 2, agi: 1, end: 3, wgt: 3 }, tags: ['blood', 'cloth'], parts: [torso('robe_blood', [26, 56])] },
  { id: 'robe_flame', name: '火纹战袍', slot: 'torso', stats: { str: 3, agi: 1, end: 2, wgt: 3, mag: 1 }, tags: ['fire', 'cloth'], parts: [torso('robe_flame', [26, 56])] },

  { id: 'cape_wind', name: '疾风披风', slot: 'back', stats: { str: 0, agi: 3, end: 1, wgt: 2 }, tags: ['wind', 'cloth'], parts: [cape('cape_wind', [40, 22])] },
  { id: 'wings', name: '羽翼', slot: 'back', stats: { str: 0, agi: 5, end: 0, wgt: 3 }, tags: ['wind', 'wings'], parts: [{ ...back('wings', [62, 44]), flap: 1 }] },
  {
    // 盾卫的塔盾：平时背在背上；防御（被动「格挡」）和用盾的招（铁壁、防反、盾牌冲锋）时挂到前面那只手的小臂上
    id: 'shield_back', name: '背负塔盾', slot: 'back', stats: { str: 0, agi: -1, end: 7, wgt: 8 }, tags: ['metal', 'heavy', 'shield'],
    parts: [back('shield_tower', [23, 40], -90, [0, 14])],
    wield: [part('forearm_R', 'shield_tower', [23, 40], { rotation: 90, offset: [6, 6], scale: 0.9, layer: 'front' })],
  },
  {
    id: 'sword_back', name: '背负大剑', slot: 'back', stats: { str: 6, agi: -2, end: 0, wgt: 10 }, tags: ['metal', 'heavy', 'blade'],
    parts: [back('sword_back', [11, 50], -118, [-4, 16])],
    // 「大剑」修正的站重拳拔剑横斩：握柄在拳心，剑身沿手的方向伸出
    wield: [part('hand', 'sword_back', [11, 12], { rotation: -90, offset: [4, 0], scale: 0.85, layer: 'front' })],
  },

  { id: 'bracer_iron', name: '铁护腕', slot: 'arms', stats: { str: 1, agi: 0, end: 4, wgt: 4 }, tags: ['metal'], parts: [pair('forearm_R', 'bracer_iron', [1, 9])] },
  { id: 'neuro_bracer', name: '神经臂环', slot: 'arms', stats: { str: 1, agi: 2, end: 0, wgt: 1, tech: 2 }, tags: ['tech'], parts: [pair('forearm_R', 'neuro_bracer', [1, 9])] },
  { id: 'bracer_flame', name: '火焰护臂', slot: 'arms', stats: { str: 3, agi: 0, end: 1, wgt: 2, mag: 1 }, tags: ['fire'], parts: [pair('forearm_R', 'bracer_flame', [1, 16])] },

  { id: 'gauntlet_iron', name: '铁拳套', slot: 'hands', stats: { str: 6, agi: -1, end: 1, wgt: 5 }, tags: ['metal', 'fist'], parts: [pair('hand_R', 'gauntlet_iron', [4, 10])] },
  { id: 'claws', name: '钢爪', slot: 'hands', stats: { str: 3, agi: 3, end: 0, wgt: 2 }, tags: ['blade', 'claw', 'blood'], parts: [pair('hand_R', 'claws', [5, 11])] },
  { id: 'gloves_wind', name: '疾风手甲', slot: 'hands', stats: { str: 2, agi: 3, end: 0, wgt: 1 }, tags: ['wind', 'fist'], parts: [pair('hand_R', 'gloves_wind', [4, 10])] },
  { id: 'gauntlet_flame', name: '炎拳套', slot: 'hands', stats: { str: 4, agi: 0, end: 0, wgt: 3, mag: 1 }, tags: ['fire', 'fist'], parts: [pair('hand_R', 'gauntlet_flame', [6, 15])] },

  { id: 'greaves_iron', name: '铁护胫', slot: 'legs', stats: { str: 0, agi: -1, end: 5, wgt: 6 }, tags: ['metal', 'heavy'], parts: [pair('shin_R', 'greaves_iron', [4, 10])] },
  { id: 'wraps_wind', name: '疾风绑腿', slot: 'legs', stats: { str: 0, agi: 4, end: 1, wgt: 1 }, tags: ['wind', 'cloth'], parts: [pair('shin_R', 'wraps_wind', [2, 9])] },

  { id: 'boots_iron', name: '铁靴', slot: 'feet', stats: { str: 3, agi: -1, end: 2, wgt: 6 }, tags: ['metal', 'kick'], parts: [pair('foot_R', 'boots_iron', [5, 11])] },
  { id: 'boots_wind', name: '疾风靴', slot: 'feet', stats: { str: 0, agi: 5, end: 0, wgt: 1 }, tags: ['wind', 'kick'], parts: [pair('foot_R', 'boots_wind', [8, 15])] },
  // ---------------- 钢誓动力甲：一整套重甲。背包带 jet 标签（喷射跳）和助力 30%：其余六件重 45，减 13，
  // 加背包 8、本身 10 正好到超重线 50；不背背包是 55（超重）。轻装背它只会更重（其他装备重量约 27 以上才划算）
  { id: 'pa_helm', name: '动力甲·头盔', slot: 'head', stats: { str: 0, agi: 0, end: 5, wgt: 6, tech: 1 }, tags: ['metal', 'heavy'], parts: [head('pa_helm', [20, 39], true)] },
  { id: 'pa_chest', name: '动力甲·胸甲', slot: 'torso', stats: { str: 1, agi: -1, end: 10, wgt: 12, tech: 2 }, tags: ['metal', 'heavy'], parts: [torso('pa_chest', [27, 58])] },
  {
    id: 'pa_pauldron', name: '动力甲·肩甲', slot: 'arms', stats: { str: 1, agi: 0, end: 4, wgt: 7, tech: 1 }, tags: ['metal', 'heavy', 'tech', 'gun'],
    parts: [pair('upper_arm_R', 'pa_pauldron', [9, 16]), pair('forearm_R', 'pa_vambrace', [1, 10])],
  },
  { id: 'pa_gauntlet', name: '动力拳套', slot: 'hands', stats: { str: 6, agi: -1, end: 1, wgt: 6, tech: 1 }, tags: ['metal', 'fist', 'tech', 'gun'], parts: [pair('hand_R', 'pa_gauntlet', [5, 14])] },
  {
    id: 'pa_greaves', name: '动力甲·腿甲', slot: 'legs', stats: { str: 0, agi: 0, end: 5, wgt: 7, tech: 1 }, tags: ['metal', 'heavy'],
    parts: [pair('thigh_R', 'pa_cuisse', [3, 11]), pair('shin_R', 'pa_greaves', [5, 11])],
  },
  {
    // 喷气腿甲：小腿后面带推进舱，也能喷射跳。和动力背包一起穿，一跳能喷两次（喷射的次数 = 带喷气的部位数）
    id: 'pa_jetgreaves', name: '喷气腿甲', slot: 'legs', stats: { str: 0, agi: 1, end: 4, wgt: 9, tech: 2 }, tags: ['metal', 'heavy', 'jet'],
    parts: [pair('thigh_R', 'pa_cuisse', [3, 11]), { ...pair('shin_R', 'pa_jetgreaves', [5, 11]), thrusters: [[41, 23]], thrustDir: -60 }],
  },
  { id: 'pa_boots', name: '动力甲·战靴', slot: 'feet', stats: { str: 2, agi: 0, end: 2, wgt: 7, tech: 1 }, tags: ['metal', 'kick', 'tech'], parts: [pair('foot_R', 'pa_boots', [6, 12])] },
  {
    id: 'pa_jumppack', name: '动力背包', slot: 'back', stats: { str: 1, agi: 1, end: 1, wgt: 8, tech: 3 }, tags: ['metal', 'jet'], carry: 30,
    parts: [{ ...back('pa_jumppack', [38, 18]), thrusters: [[10, 57], [26, 57]] }],
  },
  // ---------------- 铁舞竞速义体：高速轮滑格斗用的轻型义体（义体 ×6，敏捷很高）。配合「铁舞术」系列技能
  { id: 'mb_visor', name: '竞速护目盔', slot: 'head', stats: { str: 0, agi: 3, end: 1, wgt: 1 }, tags: ['cyborg'], parts: [head('mb_visor', [20, 36], true)] },
  { id: 'mb_suit', name: '竞速义体', slot: 'torso', stats: { str: 1, agi: 3, end: 3, wgt: 3 }, tags: ['cyborg'], parts: [torso('mb_suit', [25, 58])] },
  { id: 'mb_blades', name: '腕刃', slot: 'arms', stats: { str: 2, agi: 2, end: 0, wgt: 2 }, tags: ['cyborg', 'blade'], parts: [pair('forearm_R', 'mb_blades', [1, 11])] },
  { id: 'mb_knuckles', name: '铁舞掌甲', slot: 'hands', stats: { str: 3, agi: 2, end: 0, wgt: 1 }, tags: ['cyborg', 'palm'], parts: [pair('hand_R', 'mb_knuckles', [4, 10])] },
  { id: 'mb_greaves', name: '轮滑护胫', slot: 'legs', stats: { str: 0, agi: 3, end: 2, wgt: 2 }, tags: ['cyborg'], parts: [pair('shin_R', 'mb_greaves', [4, 10])] },
  {
    id: 'mb_skates', name: '高速轮刃靴', slot: 'feet', stats: { str: 1, agi: 5, end: 0, wgt: 2 }, tags: ['cyborg', 'wheel', 'kick'],
    parts: [pair('foot_R', 'mb_skates', [6, 12])],
  },
  // ---------------- 绯红法师：火系远程法师（火 ×5、布 ×3）。全套力 8、敏 11、耐 18、重 23、魔 30。
  // 高魔高火、低力低敏：魔法招式（波动、炎柱、地雷、炎缚、炎弹、炎龙波）的伤害看魔，拳脚很软、跑得也不快。
  // 和炎拳（魔 14、力 23）的区别就在这：炎拳凑得齐火的件数但魔不够，拿不到炎柱、地雷、护盾、瞬身、炎缚
  // 苍星枪手（枪斗术的配套）：轻、敏高、带科技，几乎不加力和耐。全套敏 15、科技 5，够开重狙和聚能激光炮
  { id: 'gs_headset', name: '信标耳机', slot: 'head', stats: { str: 0, agi: 2, end: 0, wgt: 1, tech: 1 }, tags: ['tech'], parts: [head('gs_headset', [25, 38])] },
  { id: 'gs_jacket', name: '苍星短外套', slot: 'torso', stats: { str: 0, agi: 2, end: 3, wgt: 3 }, tags: ['cloth'], parts: [torso('gs_jacket', [26, 56])] },
  { id: 'gs_cell', name: '聚能电池匣', slot: 'back', stats: { str: 0, agi: 1, end: 0, wgt: 3, tech: 2 }, tags: [], parts: [back('gs_cell', [32, 14])] },
  { id: 'gs_terminal', name: '腕载终端', slot: 'arms', stats: { str: 0, agi: 2, end: 0, wgt: 1, tech: 1 }, tags: ['tech'], parts: [pair('forearm_R', 'gs_terminal', [1, 9])] },
  { id: 'gs_gloves', name: '射手手套', slot: 'hands', stats: { str: 1, agi: 2, end: 0, wgt: 1 }, tags: [], parts: [pair('hand_R', 'gs_gloves', [4, 10])] },
  { id: 'gs_kneepad', name: '战术护膝', slot: 'legs', stats: { str: 0, agi: 3, end: 1, wgt: 2, tech: 1 }, tags: [], parts: [pair('shin_R', 'gs_kneepad', [4, 10])] },
  { id: 'gs_boots', name: '轻跃战靴', slot: 'feet', stats: { str: 0, agi: 3, end: 0, wgt: 2 }, tags: [], parts: [pair('foot_R', 'gs_boots', [8, 15])] },
  { id: 'cm_hair', name: '绯红法师·炎发', slot: 'head', stats: { str: 0, agi: 0, end: 0, wgt: 1, mag: 4 }, tags: ['fire'], parts: [head('cm_hair', [25, 38], true)] },
  {
    id: 'cm_tunic', name: '绯红法师·短衣', slot: 'torso', stats: { str: -1, agi: 0, end: 3, wgt: 3, mag: 3 }, tags: ['fire', 'cloth'],
    // 下摆单独一张贴在胯上，盖住默认的裤腰
    parts: [torso('cm_tunic', [26, 56]), part('pelvis', 'cm_hips', [20, 13])],
  },
  { id: 'cm_cape', name: '绯红法师·夜幕披风', slot: 'back', stats: { str: 0, agi: 1, end: 2, wgt: 2, mag: 3 }, tags: ['fire', 'cloth'], parts: [cape('cm_cape', [40, 22])] },
  { id: 'cm_pauldron', name: '绯红法师·黑曜肩甲', slot: 'arms', stats: { str: 0, agi: -1, end: 2, wgt: 3, mag: 2 }, tags: ['fire'], parts: [pair('upper_arm_R', 'cm_pauldron', [9, 16])] },
  { id: 'cm_gloves', name: '绯红法师·咒文手套', slot: 'hands', stats: { str: -1, agi: 0, end: 0, wgt: 1, mag: 5 }, tags: ['fire', 'palm'], parts: [pair('hand_R', 'cm_gloves', [4, 10])] },
  {
    id: 'cm_legs', name: '绯红法师·长靴筒', slot: 'legs', stats: { str: 0, agi: 1, end: 1, wgt: 1, mag: 2 }, tags: ['cloth'],
    parts: [pair('thigh_R', 'cm_thigh', [3, 11]), pair('shin_R', 'cm_boottop', [4, 10])],
  },
  { id: 'cm_boots', name: '绯红法师·白靴', slot: 'feet', stats: { str: 0, agi: 0, end: 0, wgt: 2, mag: 1 }, tags: ['kick'], parts: [pair('foot_R', 'cm_boots', [8, 15])] },
  // ---------------- 银誓驱魔士：高力高敏的大剑士（重型 ×3、金属 ×7）。全套力 12、敏 12、耐 9、重 22、魔 7（每件都刻着圣印）。
  // 躯干、肩甲、大剑带「重型」，拿得到重装那一套（霸体、抱摔、铁山靠、铁山崩、碎岳投），但每件都轻，敏捷不掉。
  // 手不是拳套：623P 是大剑的升龙斩。图在 gear-packs/silver-exorcist.cjs
  modeled({ id: 'ex_hair', name: '驱魔士·淡金短发', slot: 'head', stats: { str: 1, agi: 2, end: 0, wgt: 1, mag: 1 }, tags: [], parts: [head('ex_hair', [25, 38], true)] }, EX_3D, ['+ex_hair']),
  modeled({
    id: 'ex_suit', name: '驱魔士·白战衣', slot: 'torso', stats: { str: 2, agi: 1, end: 5, wgt: 5, mag: 1 }, tags: ['metal', 'heavy'],
    // 叶片裙甲单独一张贴在胯上
    parts: [torso('ex_suit', [26, 56]), part('pelvis', 'ex_tasset', [20, 13])],
  }, EX_3D, ['ex_suit', '+ex_tasset']),
  modeled({
    id: 'ex_sword', name: '驱魔大剑', slot: 'back', stats: { str: 5, agi: 0, end: 0, wgt: 7, mag: 1 }, tags: ['metal', 'heavy', 'blade'],
    // 白披风和大剑都挂在背上；剑的挂点和背负大剑一样
    parts: [cape('ex_cape', [40, 22]), back('ex_sword', [11, 50], -118, [-4, 16])],
    // 拔剑的招式：剑到手上，披风留在背上
    wield: [cape('ex_cape', [40, 22]), part('hand', 'ex_sword', [11, 12], { rotation: -90, offset: [4, 0], scale: 0.85, layer: 'front' })],
  }, EX_3D, ['+ex_cape', '+ex_sword_back', '+ex_cape', '+ex_sword_hand']),
  modeled({ id: 'ex_pauldron', name: '驱魔士·银肩甲', slot: 'arms', stats: { str: 1, agi: 1, end: 3, wgt: 4, mag: 1 }, tags: ['metal', 'heavy'], parts: [pair('upper_arm_R', 'ex_pauldron', [9, 16])] }, EX_3D, ['+ex_pauldron']),
  modeled({ id: 'ex_gloves', name: '驱魔士·银腕手套', slot: 'hands', stats: { str: 2, agi: 2, end: 0, wgt: 1, mag: 1 }, tags: ['metal'], parts: [pair('hand_R', 'ex_gloves', [4, 10])] }, EX_3D, ['ex_gloves']),
  modeled({
    id: 'ex_legs', name: '驱魔士·银靴筒', slot: 'legs', stats: { str: 0, agi: 3, end: 1, wgt: 2, mag: 1 }, tags: ['metal'],
    parts: [pair('thigh_R', 'ex_thigh', [3, 11]), pair('shin_R', 'ex_greave', [4, 10])],
  }, EX_3D, ['ex_thigh', 'ex_greave']),
  modeled({ id: 'ex_boots', name: '驱魔士·银战靴', slot: 'feet', stats: { str: 1, agi: 3, end: 0, wgt: 2, mag: 1 }, tags: ['metal', 'kick'], parts: [pair('foot_R', 'ex_boots', [8, 15])] }, EX_3D, ['ex_boots']),
  ...HUNYUAN_GEAR,
  ...BOSS_GEAR,
  // 位图裁剪的试验角色放在最后
  ...CUT_TEST,
  ...CUT_BASE,
  ...CUT_MALE,
];

/**
 * 剑客低架背上什么都没穿时背着的剑：没有属性、没有标签（解锁不了任何技能），纯外观，不进构成。
 * 拔剑的招（wield）照样拿得出来，居合斩之类的动作才不是空着手比划。见 equipment/registry.ts 的 stanceLook
 */
export const PLAIN_SWORD: EquipItem = {
  id: 'sword_plain', name: tr('无名剑', 'Plain Sword'), slot: 'back', stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [],
  parts: [back('sword_back', [11, 50], -118, [-4, 16])],
  wield: [part('hand', 'sword_back', [11, 12], { rotation: -90, offset: [4, 0], scale: 0.85, layer: 'front' })],
};

/**
 * 枪斗术站姿自带的变形枪：没有属性、没有标签，纯外观，不进构成（equipment/registry.ts 的 stanceLook 总给这个站姿挂上）。
 * 平时插在近侧大腿的枪套里；放枪技（招式带 wield）时拔到手上，招式的 wieldForm 决定是手枪、长狙还是炮
 */
const HOLSTER: [number, number] = [-6, 11];
const gunHeld = (name: string, pivot: [number, number]): EquipPart[] => [
  part('thigh_R', 'gun_holster_empty', HOLSTER),
  part('hand', name, pivot, { offset: [5, 0], layer: 'front', ...(name === 'gun_pistol' ? { scale: 1.3 } : {}) }),
];
export const MORPH_GUN: EquipItem = {
  id: 'gun_morph', name: tr('变形枪', 'Morph Gun'), slot: 'legs', stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [],
  parts: [part('thigh_R', 'gun_holster', HOLSTER)],
  wield: gunHeld('gun_pistol', [8, 8]),
  forms: { rifle: gunHeld('gun_rifle', [31, 17]), cannon: gunHeld('gun_cannon', [35, 17]) },
};

// 裁剪角色的装备照抄苍星枪手同部位那件的属性、标签、声音；这一系列的生产商是小大厂（equipment/makers.ts）
for (const [id, from] of Object.entries(CUT_LIKE)) {
  const it = ITEMS.find((x) => x.id === id)!;
  const src = ITEMS.find((x) => x.id === from)!;
  it.stats = { ...src.stats };
  it.tags = [...src.tags];
  it.maker = 'xiaodachang';
  if (src.sounds) it.sounds = { ...src.sounds };
}
/** 英文模式下名字换成英文（src/i18n/en/equipment.ts），id 不变 */
export const BUILTIN_ITEMS: EquipItem[] = localize(ITEMS, EN_EQUIPMENT);
