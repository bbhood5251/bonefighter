import { describe, expect, it } from 'vitest';
import { sanitizeItem } from '../src/equipment/registry';
import { REF_POSES } from '../src/render/animations';
import { footPointed } from '../src/render/rig';
import { handShapes, OPEN_HAND_MOVES } from '../src/render/shapes';
import { solvePose } from '../src/render/skeleton';
import { MOVES } from '../src/data/moves';

describe('部件造型', () => {
  it('平时两只手都是握拳（不指定造型）', () => {
    expect(handShapes({})).toEqual({});
    expect(handShapes({ mood: 'attack', moveId: 's_hp' })).toEqual({});
  });

  it('挨打、倒地、胜利时两只手张开', () => {
    for (const mood of ['hurt', 'down', 'win'] as const) expect(handShapes({ mood })).toEqual({ hand_R: 'open', hand_L: 'open' });
  });

  it('拿着武器的那只手握持，另一只手照旧', () => {
    expect(handShapes({ mood: 'attack', moveId: 'sp_gun_burst', wieldHand: 'hand_R' })).toEqual({ hand_R: 'grip' });
    // 太极站姿拿剑：拿剑的手握持，另一只手还是掌
    expect(handShapes({ stanceHands: 'open', wieldHand: 'hand_L' })).toEqual({ hand_R: 'open', hand_L: 'grip' });
  });

  it('掌法的招两只手张开，而且列的都是真有的招', () => {
    expect(handShapes({ mood: 'attack', moveId: 'cmd_palm' })).toEqual({ hand_R: 'open', hand_L: 'open' });
    for (const id of OPEN_HAND_MOVES) expect(MOVES[id], id).toBeTruthy();
  });

  it('脚：站着是平踩，脚背往下压过了头才算绷直', () => {
    expect(footPointed(solvePose(REF_POSES.stand), 'R')).toBe(false);
    expect(footPointed(solvePose(REF_POSES.stand), 'L')).toBe(false);
    const kick = solvePose({ ...REF_POSES.stand, foot_R: (REF_POSES.stand.foot_R ?? 0) + 60 });
    expect(footPointed(kick, 'R')).toBe(true);
    expect(footPointed(kick, 'L')).toBe(false);
  });

  it('自制装备的造型图留得住，不认识的造型和空地址去掉', () => {
    const item = sanitizeItem(({
      id: 'custom_x', name: 'x', slot: 'hands', stats: {}, tags: [],
      parts: [{ slot: 'hand_R', image: '/equipment/a.svg', pivot: [0, 0], shapes: { open: { image: '/equipment/b.svg', image45: '/equipment/c.svg' }, grip: { image: '' }, wave: { image: '/equipment/d.svg' } } }],
    }) as never);
    expect(item?.parts[0].shapes).toEqual({ open: { image: '/equipment/b.svg', image45: '/equipment/c.svg' } });
  });
});

describe('内侧图', () => {
  it('自制装备的内侧图留得住（部件本身的和造型里的）', () => {
    const item = sanitizeItem(({
      id: 'custom_y', name: 'y', slot: 'hands', stats: {}, tags: [],
      parts: [{ slot: 'hand_R', image: '/equipment/a.svg', imageIn: '/equipment/a_in.svg', image45In: '', pivot: [0, 0], shapes: { open: { image: '/equipment/b.svg', imageIn: '/equipment/b_in.svg' } } }],
    }) as never);
    expect(item.parts[0].imageIn).toBe('/equipment/a_in.svg');
    expect(item.parts[0].image45In).toBeUndefined();
    expect(item.parts[0].shapes).toEqual({ open: { image: '/equipment/b.svg', imageIn: '/equipment/b_in.svg' } });
  });
});

describe('跟着大腿摆的部件', () => {
  it('前片跟抬得最高的腿，后片跟摆得最远的腿，站着不动', async () => {
    const { followAngle } = await import('../src/render/rig');
    const front = { side: 'front' as const, k: 0.5 };
    const back = { side: 'back' as const, k: 0.5 };
    expect(followAngle(front, [90, 90])).toBeCloseTo(0);
    // 一条腿往前抬到水平（角度 0），另一条往后 30 度
    expect(followAngle(front, [0, 120])).toBeCloseTo(-45);
    expect(followAngle(back, [0, 120])).toBeCloseTo(15);
    // 两条腿都在后面：前片不动
    expect(followAngle(front, [110, 120])).toBeCloseTo(0);
    // 转过身：前后在屏幕上对调
    expect(followAngle(front, [0, 120], true)).toBeCloseTo(15);
    // k 夹在 0 ~ 1
    expect(followAngle({ side: 'front', k: 5 }, [0, 90])).toBeCloseTo(-90);
  });

  it('自制装备的跟随设置留得住，k 夹在 0 ~ 1', () => {
    const item = sanitizeItem(({
      id: 'custom_z', name: 'z', slot: 'legs', stats: {}, tags: [],
      parts: [{ slot: 'pelvis', image: '/equipment/a.svg', pivot: [0, 0], follow: { side: 'back', k: 3 } }],
    }) as never);
    expect(item.parts[0].follow).toEqual({ side: 'back', k: 1 });
  });
});

describe('躯体的绑定套装', () => {
  it('穿上原配：套装里的部位换掉，别的不动；穿不了的跳过', async () => {
    const { wearSet, wearingSet, cleanSet } = await import('../src/equipment/registry');
    const skin = { id: 's', name: 's', slot: 'skin', stats: { str: 0, agi: 0, end: 0, wgt: 0 }, tags: [], parts: [], set: { face: 'f', hair: 'h', arms: 'a' } } as never;
    const l = { skin: 's', face: 'other', torso: 't' };
    expect(wearSet(l, skin)).toEqual({ skin: 's', face: 'f', hair: 'h', arms: 'a', torso: 't' });
    expect(wearSet(l, skin, (slot) => slot !== 'arms')).toEqual({ skin: 's', face: 'f', hair: 'h', torso: 't' });
    expect(wearSet(l, undefined)).toEqual(l);
    expect(wearingSet(l, skin)).toBe(false);
    expect(wearingSet(wearSet(l, skin), skin)).toBe(true);
    expect(wearingSet(l, undefined)).toBe(true);
    // 清洗：不认识的部位、躯体自己、空 id 都去掉
    expect(cleanSet({ face: 'f', skin: 'x', nose: 'n', hair: '' })).toEqual({ face: 'f' });
    expect(cleanSet({ nose: 'n' })).toBeUndefined();
  });

  it('只有躯体留得住绑定套装；素体的原配都是真有的装备', async () => {
    const { findItem } = await import('../src/equipment/registry');
    const keep = sanitizeItem(({ id: 'custom_s', name: 's', slot: 'skin', stats: {}, tags: [], parts: [], set: { face: 'f' } }) as never);
    expect(keep.set).toEqual({ face: 'f' });
    const drop = sanitizeItem(({ id: 'custom_t', name: 't', slot: 'torso', stats: {}, tags: [], parts: [], set: { face: 'f' } }) as never);
    expect(drop.set).toBeUndefined();
    for (const skin of ['gc_base', 'gm_base']) for (const [slot, id] of Object.entries(findItem(skin)!.set!)) expect(findItem(id)?.slot, id).toBe(slot);
  });
});

describe('裁剪角色和苍星枪手打起来一样', () => {
  it('同部位的装备属性、标签一样；两套的属性和解锁的技能一样', async () => {
    const { KITS, kitLook } = await import('../src/data/kits');
    const { findItem, loadoutSkills, loadoutStats } = await import('../src/equipment/registry');
    const a = KITS.find((k) => k.id === 'azure')!;
    const c = KITS.find((k) => k.id === 'azure_cut')!;
    for (const slot of ['head', 'torso', 'back', 'arms', 'hands', 'legs', 'feet'] as const) {
      const x = findItem(a.loadout[slot]!)!;
      const y = findItem(c.loadout[slot]!)!;
      expect(y.stats, slot).toEqual(x.stats);
      expect(y.tags, slot).toEqual(x.tags);
    }
    expect(kitLook(c).body).toBe(kitLook(a).body);
    expect(loadoutStats(c.loadout, kitLook(c).body)).toEqual(loadoutStats(a.loadout, kitLook(a).body));
    const ids = (k: typeof a) => loadoutSkills(k.loadout, kitLook(k).stance, kitLook(k).body).report.filter((r) => r.ok).map((r) => r.rule.id).sort();
    expect(ids(c)).toEqual(ids(a));
    expect(ids(c).length).toBeGreaterThan(3);
    // 这套穿的是素体（脸、头发是素体的原配），衣服是从旧裁剪躯体上拆下来的那几件
    const base = findItem(c.loadout.skin!)!.set!;
    for (const [slot, id] of Object.entries(base)) expect(c.loadout[slot as 'head'], slot).toBe(id);
    // 拆下来的衣服都有自己的图（电池匣还画在外套里）
    for (const slot of ['head', 'torso', 'hands', 'legs', 'feet'] as const) expect(findItem(c.loadout[slot]!)!.parts.length, slot).toBeGreaterThan(0);
  });
});

describe('衣服的轮廓图裁躯体', () => {
  it('轮廓图摆到躯体图上的变换：挂点对挂点，和两张图各自的缩放、旋转无关', async () => {
    const { clipMask } = await import('../src/render/rig');
    const base = { slot: 'thigh_R', image: 'b', pivot: [26, 34] as [number, number], offset: [0, 0] as [number, number], rotation: 0, scale: 0.25, layer: 'body' as const, symmetric: true };
    const gear = { ...base, image: 'g', cover: 'm', pivot: [17, 35] as [number, number], layer: 'over' as const };
    // 同样的缩放、不旋转：只差两个挂点的位置
    expect(clipMask(base, base.pivot, gear)).toEqual({ image: 'm', m: [1, 0, 0, 1, 9, -1], rows: false, all: false });
    // 衣服图是 2 倍大的（scale 0.5）：轮廓图放大 2 倍，挂点还是对着挂点
    const big = clipMask(base, base.pivot, { ...gear, scale: 0.5, coverAll: true });
    expect(big.m).toEqual([2, 0, 0, 2, 26 - 34, 34 - 70]);
    expect(big.all).toBe(true);
    // 竖着画的躯干（旋转 90）：骨头在图上是竖的，按行看
    expect(clipMask({ ...base, rotation: 90 }, base.pivot, { ...gear, rotation: 90 }).rows).toBe(true);
  });
  it('拆下来的衣服都带轮廓图，画布和衣服图是同一张（挂点通用）', async () => {
    const { findItem } = await import('../src/equipment/registry');
    for (const id of ['gc_jacket', 'gc_gloves', 'gc_kneepad', 'gc_boots']) {
      const covered = findItem(id)!.parts.filter((p) => p.cover);
      expect(covered.length, id).toBeGreaterThan(0);
    }
    expect(findItem('gc_kneepad')!.parts.find((p) => p.slot === 'pelvis')!.coverAll).toBe(true);
  });
});

describe('脚踝弯过头时收回来', () => {
  it('范围以内不动；超出的部分只转一小点，而且越弯越多（不会倒回去）', async () => {
    const { ankleEase } = await import('../src/render/rig');
    for (const d of [-28, -10, 0, 38, 80]) expect(ankleEase(d)).toBe(d);
    expect(ankleEase(125)).toBeGreaterThan(80);
    expect(ankleEase(125)).toBeLessThan(90);
    expect(ankleEase(-70)).toBeGreaterThan(-40);
    expect(ankleEase(-70)).toBeLessThan(-28);
    for (let d = -170; d < 170; d += 5) expect(ankleEase(d + 5)).toBeGreaterThanOrEqual(ankleEase(d));
  });
});
