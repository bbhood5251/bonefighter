import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanModel, sanitizeItem } from '../src/equipment/registry';
import type { EquipItem, EquipPart, EquipView } from '../src/equipment/types';
import { backendFor, drawFighter, fullyModeled, modelCoverage, prepareFighter, registerFighterBackend, setFighterMode, type FighterBackend } from '../src/render/fighterView';
import { PALETTES } from '../src/render/rig';
import { solvePose } from '../src/render/skeleton';

// 人物绘制的入口：没有 3D 画法时就是 2D；登记了 3D 画法后，逐个角色按「这一身全都有模型」挑，挑不上、出错、玩家关掉都退回 2D。
// 给做 3D 的人看的说明在 docs/fighter-3d-handoff.md。

/** 什么都不干的画布，记下调过哪些方法 */
function fakeCtx(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({}, { get: (_t, k) => (...a: unknown[]) => (calls.push(String(k)), a.length ? undefined : undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const part = (slot: string, model?: string): EquipPart => ({ slot, image: 'x.svg', pivot: [0, 0], offset: [0, 0], rotation: 0, scale: 1, layer: 'over', ...(model ? { model: { url: model } } : {}) });
const view = (...parts: EquipPart[]): EquipView => {
  const v: EquipView = {};
  for (const p of parts) (v[p.slot] ??= { behind: [], under: [], body: [], over: [], front: [] })[p.layer].push(p);
  return v;
};
const sk = solvePose({});
const fake = (over: Partial<FighterBackend> = {}): FighterBackend & { drawn: number; prepared: number } => {
  const b = {
    id: 'test3d',
    drawn: 0,
    prepared: 0,
    ready: () => true,
    draw() {
      b.drawn++;
    },
    prepare() {
      b.prepared++;
    },
    ...over,
  };
  return b;
};

afterEach(() => {
  registerFighterBackend(null);
  setFighterMode('auto');
  vi.restoreAllMocks();
});

describe('这一身能不能用 3D 画', () => {
  it('每个部件都带模型才算；什么都没穿也算（就是基础身体）', () => {
    expect(fullyModeled(null)).toBe(true);
    expect(fullyModeled(view(part('hand_R', 'a.glb'), part('torso', 'b.glb')))).toBe(true);
    expect(fullyModeled(view(part('hand_R', 'a.glb'), part('torso')))).toBe(false);
    expect(modelCoverage(view(part('hand_R', 'a.glb'), part('torso')))).toEqual({ parts: 2, modeled: 1 });
  });

  it('左右对称的部件（两个插槽里是同一个对象）只数一次', () => {
    const p = part('hand_R', 'a.glb');
    const v = view(p);
    v.hand_L = { behind: [], under: [], body: [], over: [p], front: [] };
    expect(modelCoverage(v)).toEqual({ parts: 1, modeled: 1 });
  });
});

describe('挑画法', () => {
  const all3d = view(part('torso', 'b.glb'));
  const mixed = view(part('torso', 'b.glb'), part('head'));

  it('没登记 3D 画法：一律 2D', () => {
    const { ctx, calls } = fakeCtx();
    expect(backendFor(all3d)).toBe('2d');
    drawFighter(ctx, sk, PALETTES[0], null);
    expect(calls.length).toBeGreaterThan(10);
  });

  it('登记了：全都有模型的用 3D，缺一件的整个用 2D', () => {
    const b = fake();
    registerFighterBackend(b);
    const { ctx } = fakeCtx();
    expect(backendFor(all3d)).toBe('test3d');
    drawFighter(ctx, sk, PALETTES[0], all3d);
    expect(b.drawn).toBe(1);
    // 缺一件：走 2D（2D 画法要加载图片，这里不真画）
    expect(backendFor(mixed)).toBe('2d');
  });

  it('还没准备好（模型在加载）：这一帧用 2D，好了再换', () => {
    let ok = false;
    const b = fake({ ready: () => ok });
    registerFighterBackend(b);
    expect(backendFor(all3d)).toBe('2d');
    ok = true;
    expect(backendFor(all3d)).toBe('test3d');
  });

  it('玩家选了「全部 2D」：不用 3D，也不去加载模型', () => {
    const b = fake();
    registerFighterBackend(b);
    setFighterMode('2d');
    expect(backendFor(all3d)).toBe('2d');
    prepareFighter(all3d);
    expect(b.prepared).toBe(0);
    setFighterMode('auto');
    prepareFighter(all3d);
    prepareFighter(mixed);
    expect(b.prepared).toBe(1);
  });

  it('编辑器的高亮 / 只画装备：只有 2D 画法有', () => {
    registerFighterBackend(fake());
    expect(backendFor(all3d, { highlight: 'torso' })).toBe('2d');
    expect(backendFor(all3d, { hideBody: true })).toBe('2d');
  });

  it('3D 画法画的时候抛错：这一帧照样画出来（2D），之后一直用 2D', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = fake({
      draw() {
        throw new Error('context lost');
      },
    });
    registerFighterBackend(b);
    const { ctx, calls } = fakeCtx();
    expect(() => drawFighter(ctx, sk, PALETTES[0], null)).not.toThrow();
    // 画布状态还原了，而且 2D 画法接着画了
    expect(calls.filter((c) => c === 'restore').length).toBeGreaterThan(0);
    expect(calls.length).toBeGreaterThan(10);
    expect(backendFor(null)).toBe('2d');
  });
});

describe('装备数据里的 3D 模型', () => {
  it('只留认识的字段；没有地址就当没有', () => {
    expect(cleanModel({ url: '/equipment3d/a.glb', node: 'Hand', mode: 'attach', junk: 1 })).toEqual({ url: '/equipment3d/a.glb', node: 'Hand', mode: 'attach' });
    expect(cleanModel({ url: 'a.glb', mode: 'replace' })).toEqual({ url: 'a.glb' });
    expect(cleanModel({ node: 'x' })).toBeUndefined();
    expect(cleanModel('a.glb')).toBeUndefined();
  });

  it('整理装备时模型留着（自制装备、导入、联机发来的都走这里）', () => {
    const raw = { id: 'custom_x', name: 'x', slot: 'hands', stats: { str: 1, agi: 0, end: 0, wgt: 1 }, tags: [], parts: [part('hand_R', 'a.glb'), part('forearm_R')] } as EquipItem;
    const it2 = sanitizeItem(raw);
    expect(it2.parts[0].model).toEqual({ url: 'a.glb' });
    expect(it2.parts[1].model).toBeUndefined();
  });
});
