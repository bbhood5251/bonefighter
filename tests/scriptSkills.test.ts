import { beforeEach, describe, expect, it } from 'vitest';
import { addScriptFile, compileSource, getScriptFiles, loadScripts, removeScriptFile, scriptStatus, setScriptFileDisabled } from '../src/data/scriptSkills';
import { CLIPS } from '../src/render/animations';
import { itemsBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { scriptErrors } from '../src/logic/scripts';
import { cloneState, createGame, hashState, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import doc from '../public/skill-script/SKILL.md?raw';
import agentDoc from '../.claude/skills/skill-script/SKILL.md?raw';
import template from '../public/skill-script/template.js?raw';

// 脚本技能：上传的 JS 文件 → 技能规则 + 钩子，在本机对局里生效。

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

const BOLT = `
defineSkill({
  id: 'bolt',
  name: '雷击',
  desc: '测试用',
  bind: { kind: 'motion', input: '236', button: 'P' },
  move: {
    startup: 6, active: 3, recovery: 10, damage: 80, hitstun: 20, blockstun: 12, hitstop: 8, push: 600,
    hitboxes: [{ x: 20, y: 70, w: 90, h: 40 }], anim: 'sp_fireball',
  },
  parts: {
    spark: { startup: 1, active: 1, recovery: 1, damage: 30, hitstun: 12, hitboxes: [],
      projectile: { frame: 0, x: 60, y: 90, w: 30, h: 30, vx: 900, life: 60, free: true } },
  },
  onStart(api) { api.vars.started = (api.vars.started || 0) + 1; },
  onFrame(api) { api.vars.frames = (api.vars.frames || 0) + 1; if (api.frame === 12) api.shoot({ move: 'spark' }); },
  onHit(api, info) { api.vars.hits = (api.vars.hits || 0) + 1; api.vars.dmg = info.damage; api.heal(40); },
  onEnd(api) { api.vars.ended = (api.vars.ended || 0) + 1; },
});
`;

const AURA = `
defineSkill({
  id: 'aura', name: '聚气', kind: 'passive', desc: '每帧攒一点能量，挨打反伤',
  onTick(api) { if (api.state.phase === 'fight') api.addMeter(2); },
  onHurt(api, info) { api.damage(5); api.vars.hurt = (api.vars.hurt || 0) + 1; },
});
`;

function fight(gap = 90): GameState {
  const s = createGame([itemsBuild([]), itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

function fireball(s: GameState, frames: number): void {
  const seq = [IN.DOWN, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.LP];
  for (let t = 0; t < frames; t++) step(s, [seq[t] ?? 0, 0]);
}

beforeEach(() => {
  mem.clear();
  loadScripts();
});

describe('脚本技能', () => {
  it('编译：id 加 sk_ 前缀，出招方式和附属招式都在规则里', () => {
    const [sk] = compileSource(BOLT);
    expect(sk.id).toBe('sk_bolt');
    expect(sk.rule.kind).toBe('move');
    expect(sk.rule.notation).toBe('236P');
    expect(sk.rule.move?.motion).toEqual({ input: '236', button: 'P', window: 15 });
    expect(sk.rule.move?.special).toBe(true);
    expect(sk.parts).toEqual(['sk_bolt_spark']);
    expect(sk.rule.parts?.[0].motion).toBeUndefined();
  });

  it('写错了给出看得懂的错误，不保存', () => {
    expect(() => compileSource('var x = 1;')).toThrow(/defineSkill/);
    expect(() => compileSource(`defineSkill({ id: 'Bad Id', name: 'x', move: {} })`)).toThrow(/id/);
    expect(() => compileSource(`defineSkill({ id: 'a', name: 'x', move: { startup: 5 } })`)).toThrow(/出招方式/);
    expect(() => compileSource(`defineSkill({ id: 'a', name: 'x', bind: { kind: 'motion', input: '999', button: 'P' }, move: {} })`)).toThrow(/motion/);
    expect(() => addScriptFile('bad.js', 'this is not js')).toThrow();
    expect(getScriptFiles()).toEqual([]);
  });

  it('装上以后本机的构成里有这一招；明确传招式列表的（联机 / 爬塔）没有', () => {
    addScriptFile('bolt.js', BOLT);
    expect(itemsBuild([]).specials).toContain('sk_bolt');
    expect(itemsBuild([]).moveData.sk_bolt_spark?.projectile).toBeTruthy();
    expect(itemsBuild([], []).specials).not.toContain('sk_bolt');
    setScriptFileDisabled('bolt.js', true);
    expect(itemsBuild([]).specials).not.toContain('sk_bolt');
    setScriptFileDisabled('bolt.js', false);
    expect(itemsBuild([]).specials).toContain('sk_bolt');
    removeScriptFile('bolt.js');
    expect(itemsBuild([]).specials).not.toContain('sk_bolt');
  });

  it('钩子：开始 / 每帧 / 打中 / 结束各回调一次，打中回血，第 12 帧放出附属飞行道具', () => {
    addScriptFile('bolt.js', BOLT);
    const s = fight();
    s.fighters[0].hp = 500;
    let shot = false;
    const seq = [IN.DOWN, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.LP];
    for (let t = 0; t < 60; t++) {
      step(s, [seq[t] ?? 0, 0]);
      if (s.projectiles.some((p) => p.moveId === 'sk_bolt_spark' && p.owner === 0)) shot = true;
    }
    const v = s.fighters[0].vars!;
    expect(v.started).toBe(1);
    // 招式本身一下 + 附属飞行道具一下（附属招式打中也回调同一个 onHit，info.move 分得出来）
    expect(v.hits).toBe(2);
    expect(v.dmg).toBeGreaterThan(0);
    expect(v.ended).toBe(1);
    expect(v.frames).toBeGreaterThan(10);
    expect(s.fighters[0].hp).toBe(580);
    expect(shot).toBe(true);
    expect(s.fighters[1].hp).toBeLessThan(s.builds[1].maxHp);
    expect(s.fighters[0].sk).toBeUndefined();
  });

  it('状态照样能整份复制、算哈希（钩子不在状态里）', () => {
    addScriptFile('bolt.js', BOLT);
    const s = fight();
    fireball(s, 8);
    const c = cloneState(s);
    expect(hashState(c)).toBe(hashState(s));
    fireball(s, 0);
    for (let t = 0; t < 30; t++) {
      step(s, [0, 0]);
      step(c, [0, 0]);
    }
    expect(hashState(c)).toBe(hashState(s));
  });

  it('被动：每帧攒能量，挨打反伤', () => {
    addScriptFile('aura.js', AURA);
    const b = itemsBuild([]);
    expect(b.passives).toContain('sk_aura');
    const s = createGame([b, b]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[0].x = 500 * SUB;
    s.fighters[1].x = 560 * SUB;
    for (let t = 0; t < 10; t++) step(s, [0, 0]);
    expect(s.fighters[0].meter).toBe(20);
    // P1 出站轻拳打中 P2：P2 的被动反伤 5
    const hp0 = s.fighters[0].hp;
    step(s, [IN.LP, 0]);
    for (let t = 0; t < 20; t++) step(s, [0, 0]);
    expect(s.fighters[1].vars?.hurt).toBe(1);
    expect(s.fighters[0].hp).toBe(hp0 - 5);
  });

  it('钩子抛错：停掉这个技能的钩子，对局照常，界面能看到错误', () => {
    addScriptFile('boom.js', BOLT.replace("api.vars.started = (api.vars.started || 0) + 1;", 'throw new Error("boom");'));
    const s = fight();
    fireball(s, 60);
    expect(scriptErrors().get('sk_bolt')).toMatch(/onStart: boom/);
    expect(s.fighters[0].vars?.hits).toBeUndefined();
    expect(s.fighters[1].hp).toBeLessThan(s.builds[1].maxHp);
  });

  it('自带动作片段：登记成和技能同名的片段，卸掉文件就摘掉', () => {
    addScriptFile('clip.js', BOLT.replace("anim: 'sp_fireball',", '').replace("desc: '测试用',", "desc: '', clip: { length: 18, loop: false, keys: [[0, BF.POSES.stand], [6, { ...BF.POSES.stand, upper_arm_R: 10 }], [18, BF.POSES.stand]] },"));
    expect(scriptStatus()[0].error).toBeUndefined();
    expect(CLIPS.sk_bolt?.length).toBe(18);
    removeScriptFile('clip.js');
    expect(CLIPS.sk_bolt).toBeUndefined();
  });
});

describe('对局规则：伤害增幅', () => {
  it('rules.dmgPct = 200 时同一下打两倍，重开比赛后还在', async () => {
    const { resetMatch } = await import('../src/logic/sim');
    const hit = (pct?: number) => {
      const s = fight(60);
      if (pct) s.rules = { dmgPct: pct };
      step(s, [IN.HP, 0]);
      for (let t = 0; t < 20; t++) step(s, [0, 0]);
      return s.builds[1].maxHp - s.fighters[1].hp;
    };
    const base = hit();
    expect(base).toBeGreaterThan(0);
    expect(hit(200)).toBe(base * 2);
    const s = fight();
    s.rules = { dmgPct: 300 };
    resetMatch(s);
    expect(s.rules).toEqual({ dmgPct: 300 });
  });
});

describe('脚本技能的文档和模板', () => {
  it('给 agent 的 skill 和随站点发布的那份是同一份', () => {
    expect(agentDoc).toBe(doc);
  });

  it('模板和文档里的完整例子都能装上、能打一局不出错', () => {
    // 第七节的例子：```js 后面紧跟 defineSkill({、下一行就是 id 和 name 的那几段
    const examples = [...doc.matchAll(/```js\r?\n(defineSkill\(\{\r?\n {2}id: '[a-z_]+', name[\s\S]*?)```/g)].map((m) => m[1]);
    expect(examples.length).toBe(3);
    const sources = [template, ...examples];
    // 扇形弹要魔 14，测试里没穿装备：去掉门槛好让它出得来
    sources.forEach((src, k) => addScriptFile(`doc${k}.js`, src.replace('requires: { stats: { mag: 14 } },', '')));
    expect(scriptStatus().filter((st) => st.error)).toEqual([]);
    const b = itemsBuild([]);
    expect(b.specials).toContain('sk_thunder_step');
    expect(b.commands).toContain('sk_charge_cut');
    // 把会的招挨个放一遍
    const s = fight(120);
    s.training.fullMeter = true;
    const R = IN.RIGHT;
    const L = IN.LEFT;
    const D = IN.DOWN;
    const seqs: number[][] = [
      [D, D | R, R | IN.LK],
      [D, D | L, L | IN.LP],
      [L | IN.HP, L | IN.HP, L | IN.HP, L | IN.HP, L | IN.HP, L | IN.HP, L | IN.HP, L | IN.HP],
    ];
    const seen = new Set<string>();
    for (const seq of seqs) {
      for (let t = 0; t < 120; t++) {
        step(s, [seq[t] ?? 0, 0]);
        if (s.fighters[0].move) seen.add(s.fighters[0].move.id);
      }
      s.fighters[1].hp = s.builds[1].maxHp;
      s.fighters[0].x = 400 * SUB;
      s.fighters[1].x = 520 * SUB;
    }
    expect([...seen]).toEqual(expect.arrayContaining(['sk_thunder_step', 'sk_fan_shot', 'sk_charge_cut']));
    expect([...scriptErrors().entries()]).toEqual([]);
  });
});
