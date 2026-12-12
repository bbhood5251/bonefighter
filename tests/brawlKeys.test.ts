import { describe, expect, it } from 'vitest';
import { IN } from '../src/logic/input';
import { KITS } from '../src/data/kits';
import { loadoutItems } from '../src/equipment/registry';
import { moveOf, quickCandidates, type FighterBuild } from '../src/logic/build';
import { STARTERS, createWorld, playerBuild, quickAt, runMove, step, type World } from '../src/brawl/world';

// 横板过关的按键：脚键是第二个技能键（第二组槽），「前 + 轻拳」的招改成跑起来按拳。

const make = (seed: string, stance = 'karate'): World => {
  const w = createWorld({ seed, stance, cosmetics: [], body: 'standard', colors: '' });
  for (let i = 0; i < 600 && w.phase === 'intro'; i++) step(w, 0); // 开场
  for (const e of w.actors.slice(1)) e.ai = { decide: () => 0 };
  return w;
};
const builds = KITS.map((k) => ({ k, b: playerBuild(loadoutItems(k.loadout), k.stance ?? 'karate', 'standard') }));
const group = (b: FighterBuild, g: number) => [0, 1, 2, 3].map((k) => quickAt(b, k, g));
const DIRS = [0, IN.RIGHT, IN.DOWN, IN.UP];
/** 换上这套构成，站着不动 */
const withBuild = (seed: string, b: FighterBuild): World => {
  const w = make(seed);
  w.actors[0].build = b;
  w.actors[0].f.meter = 99999;
  return w;
};
/** 按一下（一帧）之后空跑几帧，返回这段时间里出过的招 */
const press = (w: World, bits: number, hold = 0, n = 12): string[] => {
  const seen: string[] = [];
  for (let i = 0; i < n; i++) {
    step(w, i === 0 ? bits : hold);
    const id = w.actors[0].f.move?.id;
    if (id && !seen.includes(id)) seen.push(id);
  }
  return seen;
};

describe('brawl keys', () => {
  it('两组技能槽：会的招一边一个轮着放（技能键、脚键、技能键…），两组不重复', () => {
    const many = builds.filter(({ b }) => quickCandidates(b).length > 2);
    expect(many.length).toBeGreaterThan(0);
    for (const { k, b } of many) {
      const c = quickCandidates(b);
      expect(group(b, 0).filter(Boolean), k.id).toEqual(c.filter((_, i) => i % 2 === 0).slice(0, 4));
      expect(group(b, 1).filter(Boolean), k.id).toEqual(c.filter((_, i) => i % 2 === 1).slice(0, 4));
      expect(b.quick, k.id).toEqual(group(b, 0));
    }
    // 只会一招：脚键那组是空的
    const one = builds.find(({ b }) => quickCandidates(b).length === 1);
    if (one) expect(group(one.b, 1).filter(Boolean)).toEqual([]);
  });

  it('脚键放第二组的招（按方向选槽），技能键还是第一组；连着换键也各出各的', () => {
    const { b } = builds.find(({ b }) => [0, 1].every((g) => group(b, g).some((id) => id && moveOf(b, id).stance !== 'air')))!;
    for (const g of [1, 0, 1]) {
      const k = [0, 1, 2, 3].find((i) => group(b, g)[i] && moveOf(b, group(b, g)[i]).stance !== 'air')!;
      const w = withBuild(`g${g}${k}`, b);
      if (g === 1) press(w, DIRS[0] | IN.SP, 0, 1); // 先按过技能键也不串
      const w2 = g === 1 ? withBuild(`h${g}${k}`, b) : w;
      expect(press(w2, DIRS[k] | (g ? IN.LK : IN.SP)), `${g}/${k}`).toContain(group(b, g)[k]);
    }
  });

  it('脚键上一招都没有：脚键还是踢', () => {
    const w = make('kick');
    const b = w.actors[0].build;
    (b as FighterBuild & { quickGroups: string[][] }).quickGroups[1] = ['', '', '', ''];
    expect(press(w, IN.LK)).toEqual([b.normals.stand.LK]);
  });

  it('每个站姿都有跑动攻击：有前 + 轻拳的用它，没有用前 + 脚的，都没有的补一招；跑起来按拳放出来', () => {
    const want: Record<string, string> = { karate: 'cmd_palm', boxing: 'cmd_palm', taichi: 'cmd_palm', ironwaltz: 'cmd_palm', sword: 'cmd_stepkick', ninja: 'cmd_stepkick', heavy: 'cmd_shoulder' };
    for (const stance of Object.keys(STARTERS)) {
      const w = make(`run${stance}`, stance);
      const p = w.actors[0];
      const id = runMove(p.build);
      expect(id, stance).toBeTruthy();
      if (want[stance]) expect(id, stance).toBe(want[stance]);
      // 走着按拳：只是轻拳
      for (let i = 0; i < 10; i++) step(w, IN.RIGHT);
      expect(press(w, IN.RIGHT | IN.LP, IN.RIGHT, 6)[0], stance).toBe(p.build.normals.stand.LP);
      const r = make(`dash${stance}`, stance);
      step(r, IN.RIGHT); step(r, 0); step(r, 0);
      for (let i = 0; i < 10; i++) step(r, IN.RIGHT);
      expect(r.actors[0].f.state, stance).toBe('run');
      expect(press(r, IN.RIGHT | IN.LP, IN.RIGHT, 8)[0], stance).toBe(id);
    }
    // 放弃了自带的那招也还有一招
    const b = playerBuild([], 'karate', 'standard', { ban: ['palm'] });
    expect(runMove(b)).toBeTruthy();
  });

  it('前 + 轻拳的招：走着按拳只出轻拳，跑起来按拳才放', () => {
    const fwd = (b: FighterBuild) => b.commands.find((id) => { const c = moveOf(b, id).command!; return c.dir === 6 && c.button === 'LP'; });
    const found = builds.filter(({ b }) => fwd(b));
    expect(found.length).toBeGreaterThan(0);
    for (const { k, b } of found) {
      const cmd = fwd(b)!;
      const walk = withBuild(`w${k.id}`, b);
      for (let i = 0; i < 10; i++) step(walk, IN.RIGHT);
      expect(walk.actors[0].f.state, k.id).toBe('walkF');
      expect(press(walk, IN.RIGHT | IN.LP, IN.RIGHT, 8), k.id).toEqual([b.normals.stand.LP]);

      const run = withBuild(`r${k.id}`, b);
      step(run, IN.RIGHT); step(run, 0); step(run, 0);
      for (let i = 0; i < 10; i++) step(run, IN.RIGHT);
      expect(run.actors[0].f.state, k.id).toBe('run');
      expect(press(run, IN.RIGHT | IN.LP, IN.RIGHT, 8)[0], k.id).toBe(cmd);
    }
  });
});
