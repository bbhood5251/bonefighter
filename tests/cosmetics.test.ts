import { beforeEach, describe, expect, it, vi } from 'vitest';

// 图片在测试里加载不了：换成一张「已经加载好」的假图，记下画了哪些地址
vi.mock('../src/render/images', () => {
  const img = (src: string) => ({ src, naturalWidth: 40, naturalHeight: 40, complete: true });
  return {
    getImage: (src: string) => img(src),
    getShadedImage: (src: string) => img(src),
    preloadImages: () => Promise.resolve(),
  };
});

import { BODIES, bodyById } from '../src/data/bodies';
import { buildEquipView, cosmeticItems, getAllItems, itemsBuild, itemsStats, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { COSMETIC_SLOTS, EQUIP_SLOTS, GEAR_SLOT_LIST, type EquipItem, type EquipPart } from '../src/equipment/types';
import type { Fighter } from '../src/logic/types';
import { PALETTES, drawRig, gearFit, hangAxis, skinFit, swayAngle } from '../src/render/rig';
import { moodOf } from '../src/render/renderer';
import { solvePose } from '../src/render/skeleton';
import { stanceById, stancePose } from '../src/render/stances';

// 外观部位：发型（hair）和身体外观（skin）。只改样子，不带属性；外观的部件用图层 body 代替用代码画的身体。

const part = (slot: string, image: string, extra: Partial<EquipPart> = {}): EquipPart => ({
  slot, image, pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer: 'over', ...extra,
});
const item = (id: string, slot: EquipItem['slot'], parts: EquipPart[], extra: Partial<EquipItem> = {}): EquipItem => ({
  id, name: id, slot, stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [], parts, custom: true, ...extra,
});

const SKIN_BONES = ['head', 'torso', 'pelvis', 'upper_arm_R', 'forearm_R', 'hand_R', 'thigh_R', 'shin_R', 'foot_R'];
const fullSkin = item('custom_skin', 'skin', SKIN_BONES.map((b) => part(b, '/equipment/skin_' + b + '.svg', {
  layer: 'body', symmetric: b.endsWith('_R'),
  ...(b === 'head' ? { faces: { hurt: '/equipment/face_hurt.svg', win: '/equipment/face_win.svg' } } : {}),
})));
const hair = item('custom_hair', 'hair', [part('head', '/equipment/hair.svg')]);
const helmet = item('custom_helm', 'head', [part('head', '/equipment/helm.svg', { hidesHair: true })], { stats: { str: 0, agi: 0, end: 5, wgt: 6 } });
const cap = item('custom_cap', 'head', [part('head', '/equipment/cap.svg')]);

/** 记录画了什么的假画布：drawImage 的图片地址、fill 的次数 */
function fakeCtx() {
  const images: string[] = [];
  let fills = 0;
  let paths = 0;
  const grad = { addColorStop() {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(t, k: string) {
      if (k in t) return t[k];
      if (k === 'drawImage') return (img: { src: string }) => images.push(img.src);
      if (k === 'fill') return () => fills++;
      if (k === 'lineTo') return () => paths++;
      if (k.startsWith('create')) return () => grad;
      return () => undefined;
    },
    set(t, k: string, v) {
      t[k] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, images, fills: () => fills, paths: () => paths };
}

const sk = solvePose(stancePose(stanceById('karate'), 'idle', 0));
function draw(items: EquipItem[], opts: Parameters<typeof drawRig>[4] = {}) {
  const c = fakeCtx();
  drawRig(c.ctx, sk, PALETTES[0], items.length ? buildEquipView(items) : null, opts);
  return c;
}

/** 测试环境没有浏览器存储：用一个内存里的代替 */
class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
beforeEach(() => {
  (globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();
});

describe('外观部位的数据', () => {
  it('脸、发型和躯体是另外三个部位，不算在 7 个装备部位里', () => {
    expect(EQUIP_SLOTS.map((s) => s.id)).toEqual(['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet', 'face', 'hair', 'skin']);
    expect(GEAR_SLOT_LIST.map((s) => s.id)).toEqual(['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet']);
    expect([...COSMETIC_SLOTS].sort()).toEqual(['face', 'hair', 'skin']);
  });

  it('只改样子：属性、标签、手持形态、声音一律清掉；图层 body 和表情图留着', () => {
    const cheat = { ...fullSkin, stats: { str: 9, agi: 9, end: 9, wgt: -5, mag: 9 }, tags: ['fire', 'heavy'], wield: [part('hand', '/equipment/x.svg')], sounds: { hit: 'hit_metal' } } as EquipItem;
    const clean = sanitizeItem(cheat);
    expect(clean.stats).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
    expect(clean.tags).toEqual([]);
    expect(clean.wield).toBeUndefined();
    expect(clean.sounds).toBeUndefined();
    expect(clean.parts.every((p) => p.layer === 'body')).toBe(true);
    expect(clean.parts[0].faces).toEqual({ hurt: '/equipment/face_hurt.svg', win: '/equipment/face_win.svg' });
    // 穿不穿外观，属性和构成都一样
    expect(itemsStats([cheat, hair])).toEqual(itemsStats([]));
    expect(itemsBuild([clean, hair], [])).toEqual(itemsBuild([], []));
    // 幂等
    expect(sanitizeItem(clean)).toEqual(clean);
  });

  it('表情图：不认识的表情、不是字符串的去掉；对方发来的地址不合格的那张去掉', () => {
    const p = part('head', '/equipment/a.svg', { faces: { hurt: '/equipment/h.svg', nope: 'x', win: 5 } as never });
    expect(sanitizeItem(item('custom_a', 'head', [p])).parts[0].faces).toEqual({ hurt: '/equipment/h.svg' });
    expect(sanitizeItem(item('custom_a', 'head', [part('head', '/equipment/a.svg', { faces: {} })])).parts[0].faces).toBeUndefined();
    const remote = sanitizeRemoteItems([item('custom_a', 'skin', [part('head', '/equipment/a.svg', { layer: 'body', faces: { hurt: '/equipment/h.svg', win: 'https://evil.example/x.png' } })])]);
    expect(remote[0].parts[0].faces).toEqual({ hurt: '/equipment/h.svg' });
    expect(remote[0].parts[0].layer).toBe('body');
    const allBad = sanitizeRemoteItems([item('custom_b', 'hair', [part('head', '/equipment/a.svg', { faces: { hurt: 'javascript:alert(1)' } })])]);
    expect(allBad[0].parts[0].faces).toBeUndefined();
  });

  it('联机：发型、外观和 7 件装备一起发得过去，一整套外观的 9 个部件都在', () => {
    const got = sanitizeRemoteItems([helmet, hair, fullSkin]);
    expect(got.map((i) => i.slot)).toEqual(['head', 'hair', 'skin']);
    expect(got[2].parts.length).toBe(9);
    expect(got[2].stats).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
  });

  it('整理绘制数据：外观进 body 图层（对称的贴到另一侧），发型的部件标上 hair', () => {
    const view = buildEquipView([fullSkin, hair, cap]);
    expect(view.torso.body.map((p) => p.image)).toEqual(['/equipment/skin_torso.svg']);
    expect(view.thigh_L.body.length).toBe(1);
    expect(view.head.body.length).toBe(1);
    expect(view.head.over.map((p) => [p.image, !!p.hair])).toEqual([['/equipment/hair.svg', true], ['/equipment/cap.svg', false]]);
  });

  it('cosmeticItems：只挑配装里的发型和外观（爬塔时带进去）', () => {
    localStorage.setItem('bf.customItems', JSON.stringify([fullSkin, hair, helmet]));
    expect(cosmeticItems({ head: 'custom_helm', hair: 'custom_hair', skin: 'custom_skin' }).map((i) => i.id).sort()).toEqual(['custom_hair', 'custom_skin']);
    expect(cosmeticItems({ head: 'custom_helm' })).toEqual([]);
  });
});

describe('画外观', () => {
  it('不穿外观：身体全用代码画，一张图都不画', () => {
    const c = draw([]);
    expect(c.images).toEqual([]);
    expect(c.fills()).toBeGreaterThan(10);
  });

  it('一整套外观：每段身体画图（左右两侧各一张），代码一笔都不画（脖子也不画）', () => {
    const c = draw([fullSkin]);
    expect(c.fills()).toBe(0);
    expect(c.images.length).toBe(3 + 6 * 2);
    expect(new Set(c.images).size).toBe(9);
  });

  it('只给了头的外观：头画图，其余照旧用代码画', () => {
    const headOnly = item('custom_skin', 'skin', [fullSkin.parts[0]]);
    const c = draw([headOnly]);
    expect(c.images).toEqual(['/equipment/skin_head.svg']);
    expect(c.fills()).toBeGreaterThan(5);
    expect(c.fills()).toBeLessThan(draw([]).fills());
  });

  it('装备照常盖在外观上面', () => {
    const c = draw([fullSkin, cap]);
    expect(c.images.indexOf('/equipment/cap.svg')).toBeGreaterThan(c.images.indexOf('/equipment/skin_head.svg'));
  });

  it('发型：平时画；戴了罩住整个头的头盔就不画，普通帽子不影响', () => {
    expect(draw([hair]).images).toEqual(['/equipment/hair.svg']);
    expect(draw([hair, cap]).images.sort()).toEqual(['/equipment/cap.svg', '/equipment/hair.svg']);
    expect(draw([hair, helmet]).images).toEqual(['/equipment/helm.svg']);
    // 穿了发型就不画角色自带的头发：代码画的笔数比不穿少
    expect(draw([hair]).paths()).toBeLessThan(draw([]).paths());
  });

  it('表情：有这个表情的图就换上，没有的用平时的图', () => {
    expect(draw([fullSkin], { mood: 'hurt' }).images).toContain('/equipment/face_hurt.svg');
    expect(draw([fullSkin], { mood: 'hurt' }).images).not.toContain('/equipment/skin_head.svg');
    expect(draw([fullSkin], { mood: 'win' }).images).toContain('/equipment/face_win.svg');
    expect(draw([fullSkin], { mood: 'attack' }).images).toContain('/equipment/skin_head.svg');
    expect(draw([fullSkin]).images).toContain('/equipment/skin_head.svg');
    // 斜对镜头时表情图也照用（代替 45 度图）
    const withQ = item('custom_skin', 'skin', [{ ...fullSkin.parts[0], image45: '/equipment/skin_head_q.svg' }]);
    expect(draw([withQ], { yaw: 45 }).images).toEqual(['/equipment/skin_head_q.svg']);
    expect(draw([withQ], { yaw: 45, mood: 'hurt' }).images).toEqual(['/equipment/face_hurt.svg']);
  });

  it('躯体和装备一样跟着体型收细、跟着体格变宽（图按标准身材画，配哪种体型都对得上）', () => {
    const lithe = bodyById('lithe').shape;
    for (const slot of ['thigh_R', 'forearm_L', 'hand_R', 'torso', 'pelvis', 'head']) {
      expect(skinFit(slot, lithe), slot).toEqual(gearFit(slot, lithe));
      expect(skinFit(slot, bodyById('lithe:100:120').shape), slot).toEqual(gearFit(slot, bodyById('lithe:100:120').shape));
    }
    expect(skinFit('thigh_R', lithe).across).toBe(lithe.limb);
    expect(skinFit('torso', lithe).waist).toBe(true);
    expect(skinFit('thigh_R', bodyById('standard:100:120').shape)).toMatchObject({ along: 1, across: 1.2 });
    expect(skinFit('head', lithe)).toEqual({ along: 1, across: 1 });
    expect(skinFit('torso', BODIES[0].shape)).toEqual({ along: 1, across: 1 });
  });

  it('另外选了脸：躯体自带的头不画，用脸的；没选脸时躯体自带的头照用', () => {
    const face = item('custom_face', 'face', [part('head', '/equipment/other_face.svg', { layer: 'body' })]);
    expect(buildEquipView([fullSkin]).head.body.map((p) => p.image)).toEqual(['/equipment/skin_head.svg']);
    expect(buildEquipView([fullSkin, face]).head.body.map((p) => p.image)).toEqual(['/equipment/other_face.svg']);
    expect(buildEquipView([face, fullSkin]).head.body.map((p) => p.image)).toEqual(['/equipment/other_face.svg']);
    expect(buildEquipView([fullSkin, face]).torso.body.length).toBe(1);
    // 只选脸不选躯体：头画图，身体照旧用代码画
    const c = draw([face]);
    expect(c.images).toEqual(['/equipment/other_face.svg']);
    expect(c.fills()).toBeGreaterThan(5);
  });

  it('表情看角色的状态', () => {
    const f = (state: string) => ({ state }) as unknown as Fighter;
    expect(moodOf(f('idle'))).toBeUndefined();
    expect(moodOf(f('blockstun'))).toBeUndefined();
    expect(moodOf(f('attack'))).toBe('attack');
    expect(moodOf(f('hitstun'))).toBe('hurt');
    expect(moodOf(f('airHit'))).toBe('hurt');
    expect(moodOf(f('thrown'))).toBe('hurt');
    expect(moodOf(f('knockdown'))).toBe('down');
    expect(moodOf(f('ko'))).toBe('down');
    expect(moodOf(f('idle'), true)).toBe('win');
  });
});

describe('飘动（软的部件）', () => {
  it('往哪边垂：挂点往外伸得最远的那一边', () => {
    expect(hangAxis(54, 84, [40, 22])).toBe(3);
    expect(hangAxis(50, 50, [25, 45])).toBe(2);
    expect(hangAxis(80, 20, [4, 10])).toBe(1);
    expect(hangAxis(80, 20, [76, 10])).toBe(0);
  });

  it('朝下垂的披风：往前跑往后飘，往后退往前飘，风顺着垂的方向不弯；弯不过上限', () => {
    // 垂的方向朝下（骨架坐标 +y），面朝 +x。往前跑 = 风往 -x 吹
    const down = (wind: [number, number], sway = 1) => swayAngle(3, 0, 1, 1, 0, wind, sway);
    expect(down([-1, 0])).toBeGreaterThan(30);
    expect(down([1, 0])).toBeLessThan(-30);
    expect(down([0, 1])).toBeCloseTo(0);
    expect(down([0, 0])).toBeCloseTo(0);
    expect(Math.abs(down([-9, 0]))).toBeLessThanOrEqual(62);
    expect(Math.abs(down([-9, 0], 0.5))).toBeLessThanOrEqual(31);
    expect(Math.abs(down([-0.5, 0], 0.5))).toBeLessThan(Math.abs(down([-0.5, 0], 1)));
    // 正的角度 = 画布顺时针：朝下的东西往 -x 摆
    const a = (down([-1, 0]) * Math.PI) / 180;
    expect(-Math.sin(a)).toBeLessThan(0);
  });

  it('图怎么转、骨骼怎么转都按骨架坐标系算；骨骼翻了面，本地的转向反过来', () => {
    // 图上是朝右伸的（轴 1），部件转了 90° 之后在骨架里朝下：和直接朝下的一样
    expect(swayAngle(1, 90, 1, 1, 0, [-1, 0], 1)).toBeCloseTo(swayAngle(3, 0, 1, 1, 0, [-1, 0], 1));
    // 骨骼转 90°：图上朝右的在骨架里朝下
    expect(swayAngle(1, 0, 1, 1, 90, [-1, 0], 1)).toBeCloseTo(swayAngle(3, 0, 1, 1, 0, [-1, 0], 1));
    // 朝上竖着的头发：往前跑时发梢往后倒，转向和朝下垂的相反
    expect(Math.sign(swayAngle(2, 0, 1, 1, 0, [-1, 0], 1))).toBe(-Math.sign(swayAngle(3, 0, 1, 1, 0, [-1, 0], 1)));
    // 翻面（lateral = -1）：朝下垂的方向没变，世界里还是往后飘，本地角度取反
    expect(swayAngle(1, 0, 1, -1, 90, [-1, 0], 1)).toBeCloseTo(-swayAngle(1, 0, 1, 1, 90, [-1, 0], 1));
  });

  it('画的时候：有风就切成几条逐段弯，没风 / 不飘的照常画一整张', () => {
    const cape = item('custom_cape', 'back', [part('back', '/equipment/cape.svg', { layer: 'behind', rotation: -90, pivot: [40, 22], sway: 1 })]);
    const stiff = item('custom_pack', 'back', [part('back', '/equipment/pack.svg', { layer: 'behind', rotation: -90, pivot: [40, 22] })]);
    expect(draw([cape]).images.length).toBe(1);
    expect(draw([cape], { wind: [0, 0] }).images.length).toBe(1);
    expect(draw([cape], { wind: [-1, 0] }).images.length).toBe(7);
    expect(draw([stiff], { wind: [-1, 0] }).images.length).toBe(1);
  });

  it('数据：sway 夹到 0~1，0 和乱写的去掉；内置的披风会飘', () => {
    const s = (v: unknown) => sanitizeItem(item('custom_c', 'back', [part('back', '/equipment/c.svg', { sway: v as number })])).parts[0].sway;
    expect(s(0.6)).toBe(0.6);
    expect(s(5)).toBe(1);
    expect(s(0)).toBeUndefined();
    expect(s(-1)).toBeUndefined();
    expect(s('x')).toBeUndefined();
    for (const id of ['cape_wind', 'cm_cape']) expect(getAllItems().find((i) => i.id === id)!.parts[0].sway, id).toBe(1);
    expect(getAllItems().find((i) => i.id === 'sword_back')!.parts[0].sway).toBeUndefined();
    expect(sanitizeRemoteItems([getAllItems().find((i) => i.id === 'cape_wind')!])[0].parts[0].sway).toBe(1);
  });
});

describe('装备卡片', () => {
  it('没穿东西没有卡片；装备列出属性、标签和它带来的招式；外观只说明只改样子', async () => {
    const { itemCard } = await import('../src/ui/loadoutPanel');
    const l = { hands: 'gauntlet_flame', head: 'crown_flame', feet: 'boots_wind' };
    expect(itemCard(l, 'torso', 'karate', 'standard')).toBe('');
    const card = itemCard(l, 'hands', 'karate', 'standard');
    expect(card).toContain('炎拳套');
    expect(card).toContain('lp-card-art');
    expect(card).toMatch(/这件带来的招式：.+/);
    localStorage.setItem('bf.customItems', JSON.stringify([{ ...fullSkin, art: '/equipment/art.svg' }]));
    const skin = itemCard({ skin: 'custom_skin' }, 'skin', 'karate', 'standard');
    expect(skin).toContain('只改样子');
    expect(skin).toContain('带立绘');
    expect(skin).not.toContain('这件带来的招式');
  });
});

const BODY_BONES = SKIN_BONES.filter((b) => b !== 'head');

describe('九套套装都重做过', () => {
  // 躯体只有三类：炎拳的矢量躯体、素体·女、素体·男（位图）。各套按性别穿素体，脸还是各自的
  it('每套都穿着三类躯体之一，有自己的脸（四张表情、立绘）；体型规格写法规范；外观不改属性', async () => {
    const { KITS, kitLook } = await import('../src/data/kits');
    const { itemsArt, loadoutItems, loadoutStats } = await import('../src/equipment/registry');
    const { bodySpec } = await import('../src/data/bodies');
    const seen = new Set<string>();
    // 'azure_cut' 是位图裁剪的试验角色（只有躯体 / 脸 / 头发的位图，没有立绘、表情、45 度矢量图和成套装备），不按内置套装的标准查
    const kits = KITS.filter((k) => k.id !== 'azure_cut');
    for (const kit of kits) {
      const items = loadoutItems(kit.loadout);
      const skinItem = items.find((i) => i.slot === 'skin')!;
      const face = items.find((i) => i.slot === 'face')!;
      expect(skinItem && face, kit.id).toBeTruthy();
      seen.add(face.id);
      expect(['fl_body', 'gc_base', 'gm_base'], kit.id).toContain(skinItem.id);
      expect(skinItem.id === 'fl_body', kit.id).toBe(kit.id === 'flame');
      // 八段都有图（位图素体的躯干多一张垫在后面的脖子）
      expect([...new Set(skinItem.parts.map((p) => p.slot))], kit.id).toEqual(BODY_BONES);
      expect(skinItem.parts.every((p) => p.layer === 'body'), kit.id).toBe(true);
      expect(skinItem.parts.filter((p) => p.symmetric).map((p) => p.slot), kit.id).toEqual(BODY_BONES.filter((b) => b.endsWith('_R')));
      expect(face.parts.map((p) => [p.slot, p.layer]), kit.id).toEqual([['head', 'body']]);
      expect(Object.keys(face.parts[0].faces!).sort(), kit.id).toEqual(['attack', 'down', 'hurt', 'win']);
      expect(itemsArt(items), kit.id).toBe(face.art);
      expect(face.art, kit.id).toMatch(/^\/equipment\/\w+_art\.svg$/);
      const body = bodyById(kitLook(kit).body);
      expect(bodySpec(body.base, body.size, body.girth), kit.id).toBe(kitLook(kit).body);
      // 脱掉躯体、脸和发型，属性一点不变
      const gearOnly = Object.fromEntries(Object.entries(kit.loadout).filter(([slot]) => !COSMETIC_SLOTS.has(slot)));
      expect(loadoutStats(kit.loadout, kitLook(kit).body), kit.id).toEqual(loadoutStats(gearOnly, kitLook(kit).body));
      // 联机发得过去
      const sent = sanitizeRemoteItems(items);
      expect(sent.find((i) => i.slot === 'skin')!.parts.length, kit.id).toBe(skinItem.parts.length);
      expect(sent.find((i) => i.slot === 'face')!.parts[0].faces, kit.id).toEqual(face.parts[0].faces);
      expect(sent.find((i) => i.slot === 'face')!.art, kit.id).toBe(face.art);
    }
    expect(seen.size).toBe(kits.length);
  });

  it('炎拳：头发会飘，头冠画在头发上面（不管配装里写的先后）', async () => {
    const { KITS } = await import('../src/data/kits');
    const { loadoutItems } = await import('../src/equipment/registry');
    const items = loadoutItems(KITS.find((k) => k.id === 'flame')!.loadout);
    expect(items.find((i) => i.slot === 'hair')!.parts[0].sway).toBeGreaterThan(0);
    for (const list of [items, [...items].reverse()]) {
      const over = buildEquipView(list).head.over.map((p) => p.image);
      expect(over.indexOf('/equipment/fl_hair.svg')).toBeLessThan(over.findIndex((u) => u.includes('crown_flame')));
    }
  });

  it('爬塔：照着套装穿的对手样子也是那一套的，外观不算装备件数、不强化', async () => {
    const { enemyOf } = await import('../src/tower/run');
    const run = { seed: 'looks' } as never;
    let themed = 0;
    for (let i = 0; i < 40; i++) {
      const e = enemyOf(run, { id: `n${i}`, floor: 1 + (i % 15), kind: i % 5 === 0 ? 'elite' : 'fight' } as never);
      expect(e.items.every((it) => !COSMETIC_SLOTS.has(it.slot))).toBe(true);
      expect(e.looks.every((it) => COSMETIC_SLOTS.has(it.slot))).toBe(true);
      expect(e.looks.every((it) => !it.id.startsWith('en_'))).toBe(true);
      if (e.looks.length) themed++;
    }
    expect(themed).toBeGreaterThan(5);
  });
});
