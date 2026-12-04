import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { IN } from '../src/logic/input';
import { SUB } from '../src/logic/fixed';
import { mapLength, newLayer, newMap, newObstacle, sanitizeMap, spriteFrame, type BrawlMap, type MapObstacle, type WaveDef } from '../src/brawl/map';
import { blockX, createWorld, enemies, step, type World } from '../src/brawl/world';

// 横板过关的自制地图：数据检查、障碍挡路 / 跳过去 / 打坏掉东西、按地图里的波次打完过关。

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const item = (id: string) => BUILTIN_ITEMS.find((it) => it.id === id)!;
const play = (map: BrawlMap, seed = 'm1'): World =>
  createWorld({ seed, stance: 'karate', starter: item('gauntlet_flame'), cosmetics: [], body: 'standard', colors: '', map });
const run = (w: World, n: number, bits: number | ((f: number) => number) = 0) => {
  for (let i = 0; i < n; i++) step(w, typeof bits === 'function' ? bits(i) : bits);
};
const ob = (over: Partial<MapObstacle>): MapObstacle => ({ ...newObstacle('箱子', 500, 65), ...over });
const mapWith = (obstacles: MapObstacle[], waves: WaveDef[] = [{ at: 2000, n: 1 }]): BrawlMap => ({ ...newMap('测试'), waves, obstacles });

describe('brawl map', () => {
  it('整理导入的地图：不认识的丢掉，数值夹回范围，波次排好', () => {
    const m = sanitizeMap({
      name: '  街  ', theme: 'neon', engage: 99, gruntAi: 'nope',
      waves: [{ at: 900, n: 2 }, { at: 100, n: 0 }, { at: 300, n: 50, boss: 'boss' }, { at: 300, n: 1, boss: 'x' }],
      layers: [{ name: 'a', sprite: { frames: [PNG, 'javascript:alert(1)', 7], fps: 999 }, parallax: -4, alpha: 3 }],
      obstacles: [{ x: -50, z: 9999, w: 1, hp: 12.6, drop: 'gold', parts: [{ sprite: { frames: [PNG] }, dx: 9999 }] }],
    })!;
    expect(m.name).toBe('街');
    expect(m.engage).toBe(4);
    expect(m.gruntAi).toBe('easy');
    expect(m.waves.map((w) => w.at)).toEqual([300, 340, 900]);
    expect(m.waves[0]).toEqual({ at: 300, n: 12, boss: 'boss' });
    expect(m.waves[1].boss).toBeUndefined();
    expect(m.layers[0].sprite).toEqual({ frames: [PNG], fps: 30 });
    expect(m.layers[0].parallax).toBe(0);
    expect(m.layers[0].alpha).toBe(1);
    const o = m.obstacles[0];
    expect([o.x, o.z, o.w, o.hp, o.drop, o.parts[0].dx]).toEqual([0, 130, 10, 13, 'none', 600]);
    expect(mapLength(m)).toBe(900 + 1280);
    expect(sanitizeMap('x')).toBeNull();
    expect(sanitizeMap({ name: '不是地图' })).toBeNull();
    // 存了再读出来还是同一张
    expect(sanitizeMap(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('动图按速度轮着放', () => {
    const s = { frames: ['a', 'b', 'c'], fps: 6 };
    expect([0, 9, 10, 20, 30].map((f) => spriteFrame(s, f))).toEqual(['a', 'a', 'b', 'c', 'a']);
    expect(spriteFrame(newLayer('x').sprite, 5)).toBeUndefined();
  });

  it('障碍挡路：走不过去，换一条线就绕得过去', () => {
    const w = play(mapWith([ob({ x: 500, z: 65, w: 70, d: 36, h: 80 })]));
    run(w, 110);
    const p = w.actors[0];
    run(w, 200, IN.RIGHT);
    const face = blockX(w, w.blocks[0]) - (35 + p.build.pushHalf) * SUB;
    expect(p.f.x).toBe(face);
    // 往外走出它占的那条线，再往右就过去了
    run(w, 40, IN.DOWN);
    run(w, 120, IN.RIGHT);
    expect(p.f.x).toBeGreaterThan(blockX(w, w.blocks[0]) + 35 * SUB);
  });

  it('跳得比障碍高就过得去；不挡路的直接走过去', () => {
    const low = play(mapWith([ob({ x: 420, w: 40, d: 130, h: 30 })]));
    run(low, 110);
    const p = low.actors[0];
    run(low, 200, IN.RIGHT);
    expect(p.f.x).toBeLessThan(blockX(low, low.blocks[0]));
    // 整条路都堵着：只能跳
    run(low, 60, IN.LEFT);
    run(low, 200, (f) => IN.RIGHT | (f % 40 < 4 ? IN.HK : 0));
    expect(p.f.x).toBeGreaterThan(blockX(low, low.blocks[0]));

    const soft = play(mapWith([ob({ x: 420, solid: false })]));
    run(soft, 110);
    run(soft, 200, IN.RIGHT);
    expect(soft.actors[0].f.x).toBeGreaterThan(blockX(soft, soft.blocks[0]));
  });

  it('打得坏的障碍：挨够了就碎，掉回血', () => {
    const w = play(mapWith([ob({ x: 330, hp: 60, drop: 'heal' }), ob({ x: 900, hp: 0 })]));
    run(w, 110);
    const p = w.actors[0];
    p.f.hp = 10;
    // 走到贴着它
    run(w, 60, IN.RIGHT);
    let hits = 0;
    for (let i = 0; i < 400 && w.blocks.length === 2; i++) {
      step(w, i % 12 < 3 ? IN.LP : 0);
      hits += w.events.filter((e) => e.kind === 'hit').length;
    }
    expect(hits).toBeGreaterThan(1);
    expect(w.blocks.map((b) => b.hp)).toEqual([Infinity]);
    expect(w.score).toBe(50);
    expect(w.pickups.map((k) => k.kind)).toEqual(['heal']);
    // 走上去吃掉
    run(w, 200, IN.RIGHT);
    expect(p.f.hp).toBeGreaterThan(10);
  });

  it('敌人被障碍挡住会绕开，不会卡死在后面', () => {
    const w = play(mapWith([ob({ x: 700, z: 65, w: 80, d: 50, h: 90 })], [{ at: 0, n: 2 }]), 'detour');
    const p = w.actors[0];
    let reached = false;
    for (let i = 0; i < 1500 && !reached; i++) {
      step(w, 0);
      p.f.hp = p.hpMax;
      reached = enemies(w).some((a) => a.f.x < 600 * SUB && Math.abs(a.f.x - p.f.x) < 200 * SUB);
    }
    expect(reached).toBe(true);
  });

  it('自制地图只有一关：按地图里的波次打完就通关', () => {
    const w = play(mapWith([ob({ x: 800, z: 12, d: 20 })], [{ at: 200, n: 2 }, { at: 700, n: 1, boss: 'elite' }]));
    expect(w.stages).toHaveLength(1);
    expect(w.stages[0].name).toBe('测试');
    for (let i = 0; i < 12000 && w.phase !== 'won'; i++) {
      step(w, IN.RIGHT);
      w.actors[0].f.hp = w.actors[0].hpMax;
      // 敌人一进场就倒
      for (const a of enemies(w)) if (a.entered && a.f.hp > 0) a.f.hp = 0;
    }
    expect(w.phase).toBe('won');
    expect(w.kos).toBe(4);
    expect(w.scroll).toBe(700);
  });
});
