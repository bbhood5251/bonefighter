import { describe, expect, it } from 'vitest';
import { MashController, createController, type Controller } from '../src/ai/controller';
import { CpuController } from '../src/ai/cpu';
import { dirBits } from '../src/ai/dirs';
import { PRESETS, describe as describePersonality, makePersonality, type Difficulty } from '../src/ai/personality';
import { Rng } from '../src/ai/rng';
import { KITS } from '../src/data/kits';
import { DEFAULT_LOADOUTS, loadoutBuild } from '../src/equipment/registry';
import { BASE_BUILD, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, hashState, isActionable, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

// 电脑对手：种子 → 性格的确定性、控制器只读局面、难度对防守/对空的影响、能用上配装里的必杀技。

const SEEDS = ['a', 'b', 'c', 'd', 'e', 'f'];

function fight(builds: [FighterBuild, FighterBuild] = [BASE_BUILD, BASE_BUILD]): GameState {
  const s = createGame(builds);
  s.phase = 'fight';
  return s;
}

/** 电脑对电脑打 frames 帧，返回最终状态 */
function cpuVsCpu(a: Controller, b: Controller, frames: number): GameState {
  const s = createGame([loadoutBuild(DEFAULT_LOADOUTS[0]), loadoutBuild(DEFAULT_LOADOUTS[1])]);
  for (let t = 0; t < frames && s.phase !== 'matchEnd'; t++) step(s, [a.decide(s, 0), b.decide(s, 1)]);
  return s;
}

describe('种子与性格', () => {
  it('同一个种子永远得到同一个性格，不同种子不同', () => {
    expect(makePersonality({ seed: '龙1', difficulty: 'normal' })).toEqual(makePersonality({ seed: '龙1', difficulty: 'normal' }));
    expect(makePersonality({ seed: '龙1', difficulty: 'normal' }).style).not.toEqual(
      makePersonality({ seed: '龙2', difficulty: 'normal' }).style,
    );
  });

  it('难度只改水平不改风格；难度越高反应越快、防守对空越好', () => {
    const easy = makePersonality({ seed: 'x', difficulty: 'easy' });
    const master = makePersonality({ seed: 'x', difficulty: 'master' });
    expect(master.style).toEqual(easy.style);
    expect(master.habits).toEqual(easy.habits);
    expect(master.params.reactionFrames).toBeLessThan(easy.params.reactionFrames);
    expect(master.params.blockRate).toBeGreaterThan(easy.params.blockRate);
    expect(master.params.antiAirRate).toBeGreaterThan(easy.params.antiAirRate);
    expect(master.params.motionError).toBeLessThan(easy.params.motionError);
  });

  it('参数都在合理范围内', () => {
    for (const seed of SEEDS) {
      for (const difficulty of ['easy', 'normal', 'hard', 'master'] as Difficulty[]) {
        const { params: p, style, skill } = makePersonality({ seed, difficulty });
        for (const v of [...Object.values(style), ...Object.values(skill)]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        expect(p.reactionFrames).toBeGreaterThanOrEqual(6);
        expect(p.reactionFrames).toBeLessThanOrEqual(26);
        expect(p.preferredGap).toBeGreaterThanOrEqual(85);
        expect(p.preferredGap).toBeLessThanOrEqual(340);
      }
    }
  });

  it('原型固定风格，描述里带原型名；未知原型忽略', () => {
    const p = makePersonality({ seed: 'q', difficulty: 'normal', preset: 'zoner' });
    expect(p.style.range).toBe(PRESETS.zoner.style.range);
    expect(describePersonality(p).title).toContain('放波流');
    expect(makePersonality({ seed: 'q', difficulty: 'normal', preset: 'nope' }).preset).toBeUndefined();
  });

  it('伪随机数可复现', () => {
    const a = new Rng('s');
    const b = new Rng('s');
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(Array.from({ length: 5 }, () => b.next()));
    expect(new Rng('s').weighted([0, 0, 5])).toBe(2);
    expect(new Rng('s').weighted([0, 0])).toBe(-1);
  });
});

describe('控制器', () => {
  it('方向按朝向换算：6 是前，1 是蹲下后退', () => {
    expect(dirBits(6, 1)).toBe(IN.RIGHT);
    expect(dirBits(6, -1)).toBe(IN.LEFT);
    expect(dirBits(1, -1)).toBe(IN.DOWN | IN.RIGHT);
    expect(dirBits(9, 1)).toBe(IN.UP | IN.RIGHT);
    expect(dirBits(5, 1)).toBe(0);
  });

  it('只读局面：decide 不改状态，输出总是合法的按键位', () => {
    const s = fight();
    const cpu = createController('cpu', { seed: 'r', difficulty: 'hard' });
    for (let t = 0; t < 600; t++) {
      const before = hashState(s);
      const out = cpu.decide(s, 1);
      expect(hashState(s)).toBe(before);
      expect(out & ~0xff).toBe(0);
      step(s, [0, out]);
    }
  });

  it('确定性：同样的种子打出完全一样的对局，换种子就不同', () => {
    const run = (sa: string, sb: string) =>
      hashState(
        cpuVsCpu(createController('cpu', { seed: sa, difficulty: 'normal' }), createController('cpu', { seed: sb, difficulty: 'hard' }), 1500),
      );
    expect(run('一', '二')).toBe(run('一', '二'));
    expect(run('一', '二')).not.toBe(run('一', '三'));
  });

  it('乱按控制器同样可复现', () => {
    const run = () => hashState(cpuVsCpu(new MashController('m'), new MashController('n'), 600));
    expect(run()).toBe(run());
  });

  it('电脑会主动进攻：几秒内打掉站着不动的对手的血', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const s = fight();
      const cpu = createController('cpu', { seed, difficulty: 'normal' });
      for (let t = 0; t < 600; t++) step(s, [0, cpu.decide(s, 1)]);
      expect(s.fighters[0].hp, seed).toBeLessThan(BASE_BUILD.maxHp);
    }
  });

  it('电脑对电脑能打完一整场', () => {
    const s = cpuVsCpu(
      createController('cpu', { seed: 'p', difficulty: 'hard' }),
      createController('cpu', { seed: 'q', difficulty: 'hard' }),
      60 * 60 * 8,
    );
    expect(s.phase).toBe('matchEnd');
  });

  it('用得上配装解锁的必杀技：放波流远距离会放波动', () => {
    const s = fight([BASE_BUILD, loadoutBuild(DEFAULT_LOADOUTS[0])]);
    s.fighters[0].x = 200 * SUB;
    s.fighters[1].x = 700 * SUB;
    const cpu = createController('cpu', { seed: 'z', difficulty: 'master', preset: 'zoner' });
    let shot = false;
    for (let t = 0; t < 600 && !shot; t++) {
      step(s, [0, cpu.decide(s, 1)]);
      shot = s.projectiles.some((p) => p.owner === 1);
    }
    expect(shot).toBe(true);
  });
});

describe('难度的效果（多个种子的统计）', () => {
  /** 对手一直从 220px 外跳入并出跳重脚；数电脑对空成功和被跳入打中的次数 */
  function jumpIns(difficulty: Difficulty): { aa: number; landed: number } {
    let aa = 0;
    let landed = 0;
    for (const seed of SEEDS) {
      const s = fight();
      const cpu = new CpuController(makePersonality({ seed, difficulty }));
      let k = 0;
      let jumpAt = -99;
      for (let t = 0; t < 2400; t++) {
        const f = s.fighters[0];
        let p1 = 0;
        if (isActionable(f) && t % 80 === 0) {
          f.x = s.fighters[1].x - 220 * SUB;
          jumpAt = t;
          k = 0;
        }
        // 按住上撑过起跳准备（轻点是小跳）
        if (t - jumpAt <= 4) p1 = IN.UP | IN.RIGHT;
        if (f.state === 'air' && ++k === 26) p1 = IN.HK;
        step(s, [p1, cpu.decide(s, 1)]);
        for (const e of s.events) {
          if (e.kind === 'hit' && e.attacker === 1 && s.fighters[0].state === 'airHit') aa++;
          if (e.kind === 'hit' && e.attacker === 0) landed++;
        }
        s.fighters[0].hp = s.fighters[1].hp = 1000;
        s.timer = 99 * 60;
        if (s.fighters[1].x > 1000 * SUB || s.fighters[1].x < 400 * SUB) s.fighters[1].x = 700 * SUB;
      }
    }
    return { aa, landed };
  }

  it('难度越高对空越多、被跳入打中越少', () => {
    const easy = jumpIns('easy');
    const master = jumpIns('master');
    expect(master.aa).toBeGreaterThan(easy.aa * 2);
    expect(master.landed * 4).toBeLessThan(easy.landed);
  });

  /** 对手站在 90px 处轮流出站重脚 / 扫腿 / 站重拳；电脑关掉立回进攻与反打，只看防守（预先防御 + 反应防御） */
  function pokes(difficulty: Difficulty): { hit: number; block: number } {
    let hit = 0;
    let block = 0;
    for (const seed of SEEDS) {
      const p = makePersonality({ seed, difficulty });
      p.params.punishRate = 0;
      const cpu = new CpuController(p);
      Object.assign(cpu, { neutral: () => [] });
      const s = fight();
      for (let t = 0; t < 3000; t++) {
        let p1 = 0;
        if (t % 45 === 10 && isActionable(s.fighters[0])) p1 = [IN.HK, IN.DOWN | IN.HK, IN.HP][Math.trunc(t / 45) % 3];
        s.fighters[0].x = 600 * SUB;
        s.fighters[1].x = 690 * SUB;
        step(s, [p1, cpu.decide(s, 1)]);
        for (const e of s.events) {
          if (e.attacker !== 0) continue;
          if (e.kind === 'hit') hit++;
          if (e.kind === 'block') block++;
        }
        s.fighters[0].hp = s.fighters[1].hp = 1000;
        s.timer = 99 * 60;
      }
    }
    return { hit, block };
  }

  it('难度越高防住的比例越高', () => {
    const rate = (r: { hit: number; block: number }) => r.block / Math.max(1, r.hit + r.block);
    const [easy, hard, master] = (['easy', 'hard', 'master'] as const).map((d) => rate(pokes(d)));
    expect(hard).toBeGreaterThan(easy + 0.1);
    expect(master).toBeGreaterThan(hard + 0.1);
  });
});

describe('空中必杀技与当身', () => {
  // 套装用它自己绑的站姿（连携小技、普通技都跟着站姿走）
  const kit = (id: string) => {
    const k = KITS.find((x) => x.id === id)!;
    return loadoutBuild(k.loadout, undefined, k.stance);
  };

  it('疾风忍者会跳起来用鹰落踢，并且能踢中', () => {
    let used = 0;
    let hits = 0;
    for (const seed of SEEDS) {
      const cpu = createController('cpu', { seed, difficulty: 'hard' });
      const s = fight([BASE_BUILD, kit('ninja')]);
      s.fighters[0].x = 400 * SUB;
      s.fighters[1].x = 760 * SUB;
      let last = -1;
      for (let t = 0; t < 1200 && s.phase === 'fight'; t++) {
        step(s, [0, cpu.decide(s, 1)]);
        const mv = s.fighters[1].move;
        if (mv?.id === 'sp_divekick' && mv.frame === 0 && s.frame !== last) {
          used++;
          last = s.frame;
        }
        hits += s.events.filter((e) => e.kind === 'hit' && e.move === 'sp_divekick').length;
        s.fighters[0].hp = 1000;
      }
    }
    // 忍者站姿空中的招多了（三个空中普通技、二段跳），鹰落踢用得比以前少一点
    expect(used).toBeGreaterThanOrEqual(3);
    expect(hits / used).toBeGreaterThan(0.5);
  });

  it('血爪打中组合拳一式后会接衍生技，连到裂空爪', () => {
    const used = { fu_claw_chase: 0, fu_claw_rend: 0, sp_clawrush: 0 } as Record<string, number>;
    for (const seed of SEEDS) {
      const cpu = createController('cpu', { seed, difficulty: 'hard' });
      const s = fight([BASE_BUILD, kit('blood')]);
      for (let t = 0; t < 2400 && s.phase === 'fight'; t++) {
        step(s, [0, cpu.decide(s, 1)]);
        for (const e of s.events) if (e.kind === 'hit' && e.attacker === 1 && e.move && e.move in used) used[e.move]++;
        s.fighters[0].hp = 1000;
      }
    }
    // 血爪的电脑大多出飞身蹬和超必杀，组合拳一式打中的次数本来就少（只有个位数），这里只要求接得上衍生技
    expect(used.sp_clawrush).toBeGreaterThan(0);
    expect(used.fu_claw_chase).toBeGreaterThan(0);
    expect(used.fu_claw_rend).toBeGreaterThan(0);
  });

  /** 对手站在旁边每隔一阵出一招重拳（或在远处放波），电脑穿盾卫套装 */
  function parries(difficulty: Difficulty, fireballs: boolean) {
    let parry = 0;
    let used = 0;
    const p1 = fireballs ? kit('flame') : BASE_BUILD;
    for (const seed of SEEDS) {
      const cpu = createController('cpu', { seed, difficulty });
      Object.assign(cpu, { neutral: () => [] });
      const s = fight([p1, kit('bulwark')]);
      for (let t = 0; t < 3000; t++) {
        let in0 = 0;
        const k = t % 60;
        if (isActionable(s.fighters[0])) {
          if (fireballs) in0 = [IN.DOWN, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.LP][k - 10] ?? 0;
          else if (k === 10) in0 = IN.HP;
        }
        s.fighters[0].x = 400 * SUB;
        s.fighters[1].x = (fireballs ? 760 : 490) * SUB;
        step(s, [in0, cpu.decide(s, 1)]);
        parry += s.events.filter((e) => e.kind === 'parry').length;
        const mv = s.fighters[1].move;
        if (mv?.id === 'sp_parry' && mv.frame === 0) used++;
        s.fighters[0].hp = s.fighters[1].hp = 1000;
        s.timer = 99 * 60;
      }
    }
    return { parry, used };
  }

  it('盾卫会用铁壁当身打击，难度越高用得越多', () => {
    const easy = parries('easy', false);
    const master = parries('master', false);
    expect(master.parry).toBeGreaterThan(10);
    expect(master.parry).toBeGreaterThan(easy.parry);
    // 快招只能猜着架，会有架空的，但多数要架中
    expect(master.parry / master.used).toBeGreaterThan(0.4);
  });

  it('对手从不出招时不乱用铁壁', () => {
    let used = 0;
    for (const seed of SEEDS) {
      const cpu = createController('cpu', { seed, difficulty: 'master' });
      const s = fight([BASE_BUILD, kit('bulwark')]);
      for (let t = 0; t < 1500; t++) {
        step(s, [0, cpu.decide(s, 1)]);
        if (s.fighters[1].move?.id === 'sp_parry' && s.fighters[1].move.frame === 0) used++;
        s.fighters[0].hp = 1000;
      }
    }
    expect(used).toBe(0);
  });

  it('铁壁也会弹飞行道具', () => {
    expect(parries('hard', true).parry).toBeGreaterThan(5);
  });
});
