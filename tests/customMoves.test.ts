import { describe, expect, it } from 'vitest';
import { customFrom, customRule, sanitizeCustomMove, sanitizeRemoteMoves, type CustomMove } from '../src/data/customMoves';
import { MOVES } from '../src/data/moves';
import { getAllItems, itemsBuild, itemsSkills, usedCustomMoves } from '../src/equipment/registry';
import { moveOf, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, hashState, step } from '../src/logic/sim';
import { brokenBuild } from '../src/logic/gear';
import type { GameState } from '../src/logic/types';
import { moveAnim } from '../src/render/animator';

// 自定义招式：规范化与夹值、作为技能规则解锁、在对局里替换普通技 / 搓招 / 特殊技 / 飞行道具。

const custom = (over: Partial<Omit<CustomMove, 'move'>> & { move?: Partial<CustomMove['move']> }): CustomMove =>
  sanitizeCustomMove({
    id: 'cm_test',
    bind: { kind: 'slot', slot: 'stand.HP' },
    requires: {},
    desc: '',
    ...over,
    move: { ...MOVES.s_hp, id: 'cm_test', name: '测试', ...over.move },
  })!;

const NO_ITEMS: never[] = [];
const build = (...cs: CustomMove[]): FighterBuild => itemsBuild(NO_ITEMS, cs);

function fightAt(gapPx: number, b: FighterBuild): GameState {
  const s = createGame([b, itemsBuild(NO_ITEMS, [])]);
  s.phase = 'fight';
  s.fighters[0].x = 400 * SUB;
  s.fighters[1].x = (400 + gapPx) * SUB;
  return s;
}

const play = (s: GameState, seq: number[]) => seq.forEach((i) => step(s, [i, 0]));
const idle = (s: GameState, n: number) => play(s, Array<number>(n).fill(0));

describe('规范化', () => {
  it('数值夹到范围内，非法 id 直接丢弃，结果幂等', () => {
    const c = custom({ move: { startup: 0, damage: 99999, recovery: -5, level: 'nope' as never } });
    expect([c.move.startup, c.move.damage, c.move.recovery, c.move.level]).toEqual([1, 300, 2, 'mid']);
    expect(sanitizeCustomMove(c)).toEqual(c);
    expect(sanitizeCustomMove({ ...c, id: 's_hp' })).toBeNull();
    expect(sanitizeCustomMove({ ...c, id: 'cm_<script>' })).toBeNull();
  });

  it('出招方式决定站姿与必杀技标记；必杀技不能再取消', () => {
    const air = custom({ bind: { kind: 'slot', slot: 'air.HK' } });
    expect(air.move.stance).toBe('air');
    const sp = custom({ bind: { kind: 'motion', input: '236', button: 'K' }, move: { cancelInto: ['stand.LP'], specialCancel: true } });
    expect(sp.move.special).toBe(true);
    expect(sp.move.motion).toEqual({ input: '236', button: 'K', window: 15 });
    expect(sp.move.cancelInto).toBeUndefined();
    expect(sp.move.specialCancel).toBeUndefined();
    expect(custom({ bind: { kind: 'motion', input: '2147', button: 'P' } }).bind).toEqual({ kind: 'slot', slot: 'stand.HP' });
  });

  it('联机收到的列表：去重、限量、丢掉不合法的', () => {
    const c = custom({});
    const list = sanitizeRemoteMoves([c, c, { id: 'bad' }, ...Array.from({ length: 20 }, (_, i) => ({ ...c, id: `cm_${i}` }))]);
    expect(list).toHaveLength(8);
    expect(new Set(list.map((x) => x.id)).size).toBe(8);
    expect(sanitizeRemoteMoves('x')).toEqual([]);
  });

  it('以内置招式为模板新建：借用它的动画，去掉它原来的指令', () => {
    const c = customFrom(MOVES.sp_fireball, 'cm_fb', { kind: 'command', dir: 6, button: 'LP' });
    expect(c.move.anim).toBe('sp_fireball');
    expect(c.move.motion).toBeUndefined();
    expect(c.move.command).toEqual({ dir: 6, button: 'LP' });
    expect(c.move.projectile).toEqual(MOVES.sp_fireball.projectile);
  });
});

describe('解锁', () => {
  it('不怕部位破坏：规范化保留、进规则；绑定的部位坏了也不丢，不勾就丢', () => {
    const helm = getAllItems().filter((it) => it.id === 'helm_iron');
    const need = { slotTags: { head: ['metal'] } };
    const tough = custom({ requires: need, unbreakable: true });
    expect(tough.unbreakable).toBe(true);
    expect(customRule(tough).unbreakable).toBe(true);
    expect(sanitizeCustomMove({ ...tough, unbreakable: 'yes' })!.unbreakable).toBeUndefined();
    // 头上只有这一招绑着：不怕破坏 = 头不算绑定部位，坏了构成不变
    const t = itemsBuild(helm, [tough]);
    expect(t.normals.stand.HP).toBe('cm_test');
    expect(t.gear!.bound).not.toContain('head');
    // 不勾：头是绑定部位，坏了换回站重拳
    const w = itemsBuild(helm, [custom({ requires: need })]);
    expect(w.normals.stand.HP).toBe('cm_test');
    expect(brokenBuild(w.gear!, 1 << w.gear!.bound.indexOf('head'))!.normals.stand.HP).toBe('s_hp');
  });

  it('满足条件才进入构成；没条件的招式总是可用', () => {
    const needFire = custom({ requires: { tags: { fire: 2 } } });
    expect(build(needFire).moveData.cm_test).toBeUndefined();
    expect(build(needFire).normals.stand.HP).toBe('s_hp');
    const free = custom({});
    expect(build(free).normals.stand.HP).toBe('cm_test');
    expect(moveOf(build(free), 'cm_test').name).toBe('测试');
  });

  it('自定义规则排在内置规则前：替换同一位置时自定义的生效', () => {
    const claws = getAllItems().filter((it) => it.id === 'claws');
    const c = custom({ bind: { kind: 'slot', slot: 'crouch.LP' } });
    // 低爪撩现在跟拳击站姿走（不看爪子），所以这里传站姿
    expect(itemsBuild(claws, [], undefined, 'boxing').normals.crouch.LP).toBe('c_lp_claw');
    expect(itemsBuild(claws, [c], undefined, 'boxing').normals.crouch.LP).toBe('cm_test');
    const claw = itemsSkills(claws, [c], 'boxing').report.find((r) => r.rule.id === 'claw_low')!;
    expect(claw.shadowedBy?.id).toBe('cm_test');
  });

  it('装备的数值修正同样作用在替换进来的自定义招式上', () => {
    const claws = getAllItems().filter((it) => it.id === 'claws');
    const c = custom({ bind: { kind: 'slot', slot: 'crouch.LP' } });
    // 爪锋：轻拳判定 +12
    expect(moveOf(itemsBuild(claws, [c]), 'cm_test').hitboxes[0].w).toBe(c.move.hitboxes[0].w + 12);
  });

  it('联机只发送这套配装真正用上的招式', () => {
    const used = custom({});
    const locked = custom({ requires: { stats: { str: 99 } } });
    const other = { ...custom({}), id: 'cm_other', move: { ...custom({}).move, id: 'cm_other' } };
    // other 也替换站重拳，被排在前面的 used 覆盖
    expect(usedCustomMoves(NO_ITEMS, [used, { ...locked, id: 'cm_locked' }, other]).map((c) => c.id)).toEqual(['cm_test']);
  });

  it('自定义招式数据随构成进入状态哈希', () => {
    const a = fightAt(100, build(custom({})));
    const b = fightAt(100, build(custom({ move: { damage: 91 } })));
    expect(hashState(a)).not.toBe(hashState(b));
  });

  it('转成的规则：替换类为 normal，指令类为 move 并带记法', () => {
    expect(customRule(custom({})).kind).toBe('normal');
    const r = customRule(custom({ bind: { kind: 'command', dir: 3, button: 'HK' } }));
    expect([r.kind, r.notation, r.grants]).toEqual(['move', '3HK', 'cm_test']);
  });
});

describe('对局中', () => {
  it('替换普通技：加长的站重拳在远距离打中，伤害按自定义数据', () => {
    const long = custom({ move: { hitboxes: [{ x: 54, y: 96, w: 160, h: 28 }], damage: 77 } });
    const s = fightAt(180, build(long));
    play(s, [IN.HP]);
    idle(s, 40);
    expect(s.fighters[1].hp).toBe(1000 - 77);
  });

  it('搓招必杀技：623K 出自定义招式', () => {
    const dp = custom({ bind: { kind: 'motion', input: '623', button: 'K' } });
    const s = fightAt(300, build(dp));
    play(s, [IN.RIGHT, IN.DOWN, IN.DOWN | IN.RIGHT | IN.LK]);
    expect(s.fighters[0].move?.id).toBe('cm_test');
  });

  it('指令优先级：同时解锁自定义 236P 与 41236P，完整输入 41236 时出长指令', () => {
    const qcf = custom({ bind: { kind: 'motion', input: '236', button: 'P' } });
    const hcf = { ...custom({ bind: { kind: 'motion', input: '41236', button: 'P' } }), id: 'cm_hcf' };
    hcf.move = { ...hcf.move, id: 'cm_hcf' };
    const b = build(qcf, hcf);
    // 爆裂拳（人人都有的超必杀，指令最长）排最前
    expect(b.specials).toEqual(['su_burst', 'cm_hcf', 'cm_test']);
    const s = fightAt(300, b);
    play(s, [IN.LEFT, IN.LEFT | IN.DOWN, IN.DOWN, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.LP]);
    expect(s.fighters[0].move?.id).toBe('cm_hcf');
  });

  it('特殊技：3 + 重脚出自定义招式，蹲姿', () => {
    const sweep = custom({ bind: { kind: 'command', dir: 3, button: 'HK' }, move: { stance: 'crouch' } });
    const s = fightAt(300, build(sweep));
    play(s, [IN.DOWN | IN.RIGHT | IN.HK]);
    expect(s.fighters[0].move?.id).toBe('cm_test');
    expect(s.fighters[0].crouching).toBe(true);
  });

  it('飞行道具：用自定义招式的参数生成和判定', () => {
    const fb = customFrom(MOVES.sp_fireball, 'cm_fb', { kind: 'command', dir: 6, button: 'LP' });
    fb.move.damage = 42;
    const s = fightAt(400, build(sanitizeCustomMove(fb)!));
    play(s, [IN.RIGHT | IN.LP]);
    expect(s.fighters[0].move?.id).toBe('cm_fb');
    idle(s, 80);
    expect(s.fighters[1].hp).toBe(1000 - 42);
  });

  it('空中普通技也能替换', () => {
    const air = custom({ bind: { kind: 'slot', slot: 'air.HP' }, move: { ...MOVES.j_hp, id: 'cm_test' } });
    const s = fightAt(300, build(air));
    play(s, [IN.UP]);
    idle(s, 8);
    play(s, [IN.HP]);
    expect(s.fighters[0].move?.id).toBe('cm_test');
  });
});

describe('动画借用', () => {
  it('借用的动画按三段拉伸，出招姿势对准实际的判定帧', () => {
    const slow = custom({ move: { anim: 's_hp', startup: 16, active: 2, recovery: 30 } }).move;
    const ref = MOVES.s_hp;
    expect(moveAnim(slow, 0)).toEqual({ clip: 's_hp', frame: 0 });
    expect(moveAnim(slow, slow.startup - 1).frame).toBe(ref.startup - 1);
    expect(moveAnim(slow, slow.startup - 1 + slow.active).frame).toBe(ref.startup - 1 + ref.active);
    // 原样的内置招式不受影响
    expect(moveAnim(ref, 5)).toEqual({ clip: 's_hp', frame: 5 });
  });

  it('不存在的动画回退到同站姿的默认动画', () => {
    expect(moveAnim(custom({ move: { anim: 'zzz' } }).move, 0).clip).toBe('s_lp');
    expect(moveAnim(custom({ bind: { kind: 'slot', slot: 'crouch.HK' }, move: { anim: 'zzz' } }).move, 0).clip).toBe('c_lp');
  });
});

describe('编辑器新支持的字段', () => {
  /** 一个自制的连携小技：→ + 重脚，照着顶肘的数据 */
  const chainMove = (over: Partial<CustomMove['move']> = {}) =>
    custom({
      bind: { kind: 'command', dir: 6, button: 'HK' },
      move: { ...MOVES.cmd_elbow, id: 'cm_test', name: '自制小技', chain: true, specialCancel: true, ...over },
    });

  it('连携小技：只有「方向 + 按键」的特殊技能勾，结果幂等', () => {
    const c = chainMove();
    expect(c.move.chain).toBe(true);
    expect(sanitizeCustomMove(c)).toEqual(c);
    // 替换普通技、搓招、带闪避或当身的都不行
    expect(custom({ move: { chain: true } }).move.chain).toBeUndefined();
    expect(custom({ bind: { kind: 'motion', input: '236', button: 'P' }, move: { chain: true } }).move.chain).toBeUndefined();
    expect(chainMove({ evade: { frames: [1, 5] } }).move.chain).toBeUndefined();
    expect(chainMove({ parry: [1, 5] }).move.chain).toBeUndefined();
  });

  it('自制的连携小技在对局里真的接得上：站重拳 → 自制小技', () => {
    const s = fightAt(80, build(chainMove()));
    const hits: string[] = [];
    for (let t = 0; t < 60; t++) {
      const f = s.fighters[0];
      const press = t === 0 ? IN.HP : f.move?.id === 's_hp' && f.move.contact && f.hitstop > 0 && !hits.includes('cm_test') ? IN.RIGHT | IN.HK : 0;
      step(s, [press, 0]);
      for (const e of s.events) if (e.kind === 'hit' && e.attacker === 0) hits.push(e.move!);
    }
    expect(hits).toEqual(['s_hp', 'cm_test']);
    // 没勾的话同样的输入接不上
    const plain = fightAt(80, build(chainMove({ chain: undefined })));
    const got: string[] = [];
    for (let t = 0; t < 60; t++) {
      const f = plain.fighters[0];
      step(plain, [t === 0 ? IN.HP : f.move?.id === 's_hp' && f.move.contact && f.hitstop > 0 ? IN.RIGHT | IN.HK : 0, 0]);
      for (const e of plain.events) if (e.kind === 'hit' && e.attacker === 0) got.push(e.move!);
    }
    expect(got).toEqual(['s_hp']);
  });

  it('站姿当解锁条件：清洗后保留，只在那个站姿下解锁', () => {
    const c = custom({ requires: { stance: ['boxing', 'ninja', 'boxing', 'BAD ID', 42 as never] } });
    expect(c.requires.stance).toEqual(['boxing', 'ninja']);
    expect(sanitizeCustomMove(c)).toEqual(c);
    expect(itemsBuild(NO_ITEMS, [c]).normals.stand.HP).toBe('s_hp');
    expect(itemsBuild(NO_ITEMS, [c], undefined, 'karate').normals.stand.HP).toBe('s_hp');
    expect(itemsBuild(NO_ITEMS, [c], undefined, 'boxing').normals.stand.HP).toBe('cm_test');
    expect(itemsBuild(NO_ITEMS, [c], undefined, 'ninja').normals.stand.HP).toBe('cm_test');
    // 空数组 = 不限站姿
    expect(custom({ requires: { stance: [] } }).requires.stance).toBeUndefined();
  });

  it('可以借站姿专属的动作片段，帧数不同时照样对齐到判定帧', () => {
    const c = custom({ move: { anim: 's_hp_hook', startup: MOVES.s_hp.startup + 4 } });
    expect(c.move.anim).toBe('s_hp_hook');
    expect(moveAnim(c.move, c.move.startup - 1)).toEqual({ clip: 's_hp_hook', frame: MOVES.s_hp.startup - 1 });
  });
});
