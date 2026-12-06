import { describe, expect, it } from 'vitest';
import { MOVES, MOVE_TABLE } from '../src/data/moves';
import { getAllItems, itemsBuild, itemsSkills, itemsStats, loadoutItems, DEFAULT_LOADOUTS } from '../src/equipment/registry';
import type { EquipItem } from '../src/equipment/types';
import { computeBuild, quickCandidates, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';

// 连携小技（前 + 按键）：普通技 → 小技 → 必杀技；以及空中四个键各有各的招。

const R = IN.RIGHT;
const D = IN.DOWN;
const L = IN.LEFT;
const item = (id: string) => getAllItems().find((it) => it.id === id)!;

/**
 * 这一身装备 + 默认那套普通技 + 三个连携小技：小技的规则带站姿条件（铁舞三个都会），
 * 这里只测小技本身怎么接，所以借铁舞的解锁结果、把它换掉的普通技还原成默认的，
 * 铁舞站姿自带的必杀技（地旋刃）也拿掉。
 * 升龙、旋风腿、飞身蹬这些必杀技现在各跟各的站姿走，一个站姿凑不齐，要用的由 specials 直接给
 */
function withChains(items: readonly EquipItem[], specials: readonly string[] = []): FighterBuild {
  const sk = itemsSkills(items, [], 'ironwaltz').skills;
  const normals = Object.fromEntries(Object.entries(sk.normals).filter(([, id]) => !id.endsWith('_waltz')));
  const moves = [...specials, ...sk.moves.filter((id) => id !== 'sp_flipblade')];
  return computeBuild(itemsStats(items), { ...sk, moves, normals });
}

/** 火焰那套默认配装，外加升龙、旋风腿、飞身蹬（站姿给的必杀技，这里直接带上） */
const fireBuild = () => withChains(loadoutItems(DEFAULT_LOADOUTS[0]), ['sp_uppercut', 'sp_spinkick', 'sp_dropkick']);

function fight(b0: FighterBuild, gap = 80): GameState {
  const s = createGame([b0, itemsBuild([], [])]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 500 * SUB;
  s.fighters[1].x = (500 + gap) * SUB;
  return s;
}

/**
 * 按脚本出招：每一项是「等到上一招打中（contact）后按下的一串输入」。
 * 返回依次打中对手的招式 id，以及对手期间有没有恢复过行动（恢复过 = 连不上）
 */
function combo(s: GameState, script: number[][]): { hits: string[]; dropped: boolean } {
  const hits: string[] = [];
  let dropped = false;
  let queue: number[] = [...script[0]];
  let next = 1;
  for (let t = 0; t < 240; t++) {
    const f = s.fighters[0];
    if (!queue.length && next < script.length && f.move?.contact && f.hitstop > 0) queue = [...script[next++]];
    step(s, [queue.shift() ?? 0, 0]);
    for (const e of s.events) if (e.kind === 'hit' && e.attacker === 0) hits.push(e.move!);
    const o = s.fighters[1];
    if (hits.length && hits.length < script.length && (o.state === 'idle' || o.state === 'walkB' || o.state === 'crouch')) dropped = true;
  }
  return { hits, dropped };
}

describe('连携小技', () => {
  const fire = fireBuild;

  it('不传站姿没有小技；有的时候也不进一键技能槽', () => {
    expect(itemsBuild([], []).commands).toEqual([]);
    const b = withChains([]);
    expect(b.commands).toEqual(expect.arrayContaining(['cmd_elbow', 'cmd_stepkick', 'cmd_palm']));
    expect(b.normals.stand).toEqual(MOVE_TABLE.stand);
    expect(quickCandidates(b)).not.toContain('cmd_elbow');
    expect(quickCandidates(fire())).toContain('sp_spinkick');
  });

  it('站重拳 → 顶肘 → 旋风腿：三下连上', () => {
    const { hits, dropped } = combo(fight(fire()), [[IN.HP], [R | IN.LP], [D, D | L, L | IN.HK]]);
    expect(hits).toEqual(['s_hp', 'cmd_elbow', 'sp_spinkick']);
    expect(dropped).toBe(false);
  });

  it('站重拳 → 垫步踢 → 升龙', () => {
    const { hits, dropped } = combo(fight(fire()), [[IN.HP], [R | IN.LK], [R, D, D | R | IN.HP]]);
    expect(hits).toEqual(['s_hp', 'cmd_stepkick', 'sp_uppercut']);
    expect(dropped).toBe(false);
  });

  it('站重拳 → 崩掌 → 旋风腿', () => {
    const { hits, dropped } = combo(fight(fire()), [[IN.HP], [R | IN.HP], [D, D | L, L | IN.HK]]);
    expect(hits).toEqual(['s_hp', 'cmd_palm', 'sp_spinkick']);
    expect(dropped).toBe(false);
  });

  it('轻攻击也能起手：站轻拳 → 顶肘 → 旋风腿', () => {
    const { hits, dropped } = combo(fight(fire(), 70), [[IN.LP], [R | IN.LP], [D, D | L, L | IN.HK]]);
    expect(hits).toEqual(['s_lp', 'cmd_elbow', 'sp_spinkick']);
    expect(dropped).toBe(false);
  });

  it('小技后面不能再接小技；不能取消的站重脚后面也接不了', () => {
    const a = fight(fire());
    combo(a, [[R | IN.LP], [R | IN.LK]]);
    const twice = combo(fight(fire()), [[R | IN.LP], [R | IN.LK]]);
    expect(twice.hits).toEqual(['cmd_elbow']);
    const hk = combo(fight(fire()), [[IN.HK], [R | IN.LP]]);
    expect(hk.hits).toEqual(['s_hk']);
  });

  it('没打中（挥空）不能取消', () => {
    const s = fight(fire(), 400);
    const out: string[] = [];
    for (let t = 0; t < 40; t++) {
      step(s, [t === 0 ? IN.HP : t === 9 ? R | IN.LP : 0, 0]);
      if (s.fighters[0].move && out.at(-1) !== s.fighters[0].move.id) out.push(s.fighters[0].move.id);
    }
    expect(out).toEqual(['s_hp']);
  });

  it('装备解锁的同指令招式优先：重装的 → + 重拳还是重锤', () => {
    const heavy = withChains(loadoutItems(DEFAULT_LOADOUTS[1]));
    expect(heavy.commands.indexOf('cmd_overhead')).toBeLessThan(heavy.commands.indexOf('cmd_palm'));
    const s = fight(heavy, 300);
    step(s, [R | IN.HP, 0]);
    step(s, [0, 0]);
    expect(s.fighters[0].move?.id).toBe('cmd_overhead');
  });

  it('被防住也能接（和普通取消一样），但小技本身被防是不利的', () => {
    for (const id of ['cmd_elbow', 'cmd_stepkick', 'cmd_palm']) {
      const m = MOVES[id];
      expect(m.chain && m.specialCancel, id).toBe(true);
      // 被防后的帧差 = 防御硬直 - （剩余持续 + 收招），应该是负的
      expect(m.blockstun - (m.active - 1 + m.recovery), id).toBeLessThan(0);
    }
  });
});

describe('一键连招接衍生技', () => {
  const claw = (moves: string[]) => computeBuild(itemsStats([]), { moves, passives: [], normals: {}, mods: [] });
  const rush = [D, D | R, R | IN.HK];

  /** 搓出组合拳一式，之后每 6 帧按一下 btn */
  function after(b: FighterBuild, btn: number): string[] {
    const s = fight(b, 120);
    const hits: string[] = [];
    for (let t = 0; t < 200; t++) {
      step(s, [t < 3 ? rush[t] : t % 6 === 0 ? btn : 0, 0]);
      for (const e of s.events) if (e.kind === 'hit' && e.attacker === 0) hits.push(e.move!);
    }
    return hits;
  }

  it('组合拳一式打中后连按重拳：组合拳二式（本来要按脚）→ 裂空爪，三段都接上', () => {
    expect(after(claw(['sp_clawrush', 'fu_claw_chase', 'fu_claw_rend']), IN.HP)).toEqual(['sp_clawrush', 'fu_claw_chase', 'fu_claw_rend']);
  });

  it('别的键不会乱接：按轻拳接不出要按脚的组合拳二式；没解锁的衍生技也接不出来', () => {
    expect(after(claw(['sp_clawrush', 'fu_claw_chase']), IN.LP)[1]).not.toBe('fu_claw_chase');
    expect(after(claw(['sp_clawrush']), IN.HP).filter((id) => id.startsWith('fu_'))).toEqual([]);
  });
});

describe('一键连招（连按重拳）', () => {
  const fire = fireBuild;
  const BAR = 1000;

  /** 每 6 帧按一下重拳，返回依次打中的招式和造成的总伤害 */
  function mash(s: GameState, frames = 260): { hits: string[]; damage: number; dropped: boolean } {
    const hits: string[] = [];
    let dropped = false;
    const hp0 = s.fighters[1].hp;
    for (let t = 0; t < frames; t++) {
      step(s, [t % 6 === 0 && hits.length < 3 ? IN.HP : 0, 0]);
      for (const e of s.events) if (e.kind === 'hit' && e.attacker === 0) hits.push(e.move!);
      const o = s.fighters[1];
      if (hits.length && hits.length < 3 && o.state === 'idle') dropped = true;
    }
    return { hits, damage: hp0 - s.fighters[1].hp, dropped };
  }

  it('没能量：站重拳 → 顶肘 → 普通必杀技，三下连上', () => {
    const s = fight(fire());
    const { hits, dropped } = mash(s);
    expect(hits.slice(0, 2)).toEqual(['s_hp', 'cmd_elbow']);
    expect(['sp_uppercut', 'sp_spinkick', 'sp_fireball', 'sp_dropkick']).toContain(hits[2]);
    expect(dropped).toBe(false);
    expect(s.fighters[0].meter).toBeLessThan(BAR);
  });

  it('有一格能量：收尾放超必杀，扣一格', () => {
    const s = fight(fire());
    s.fighters[0].meter = BAR;
    const { hits, dropped } = mash(s);
    expect(hits.slice(0, 2)).toEqual(['s_hp', 'cmd_elbow']);
    expect(MOVES[hits[2]].super).toBe(1);
    expect(dropped).toBe(false);
    // 打中攒的那点能量不到一格：说明确实扣过一格
    expect(s.fighters[0].meter).toBeLessThan(BAR);
  });

  it('收尾伤害打八折，比手动搓出来的低', () => {
    const auto = mash(fight(fire())).damage;
    const s = fight(fire());
    const last = MOVES[mash(fight(fire())).hits[2]];
    const motion = [...last.motion!.input].map((d) => ({ '2': D, '3': D | R, '6': R, '1': D | L, '4': L }[d] ?? 0));
    motion[motion.length - 1] |= last.motion!.button === 'P' ? IN.HP : IN.HK;
    const manual = combo(s, [[IN.HP], [R | IN.LP], motion]);
    expect(manual.hits).toEqual(['s_hp', 'cmd_elbow', last.id]);
    expect(auto).toBeLessThan(1000 - s.fighters[1].hp);
  });

  it('一招必杀技都没有、也没能量：用另一个小技收尾，之后不再接', () => {
    const { hits } = mash(fight(withChains([])));
    expect(hits).toEqual(['s_hp', 'cmd_elbow', 'cmd_palm']);
  });

  it('手动接的小技后面也能按重拳收尾', () => {
    const { hits } = combo(fight(fire()), [[IN.HP], [R | IN.LK], [IN.HP]]);
    expect(hits.slice(0, 2)).toEqual(['s_hp', 'cmd_stepkick']);
    expect(MOVES[hits[2]].special).toBe(true);
  });

  it('挥空时连按重拳只是一拳一拳地打，不会自动出招', () => {
    const s = fight(fire(), 400);
    const seen = new Set<string>();
    for (let t = 0; t < 120; t++) {
      step(s, [t % 6 === 0 ? IN.HP : 0, 0]);
      if (s.fighters[0].move) seen.add(s.fighters[0].move.id);
    }
    expect([...seen]).toEqual(['s_hp']);
  });

  it('别的键不触发：重拳打中后连按轻脚不会自动接小技', () => {
    const s = fight(fire());
    const hits: string[] = [];
    for (let t = 0; t < 60; t++) {
      step(s, [t === 0 ? IN.HP : t > 6 && t % 5 === 0 ? IN.HK : 0, 0]);
      for (const e of s.events) if (e.kind === 'hit' && e.attacker === 0) hits.push(e.move!);
    }
    expect(hits[0]).toBe('s_hp');
    expect(hits).not.toContain('cmd_elbow');
  });
});

describe('空中普通技', () => {
  it('四个键各有各的招', () => {
    expect(MOVE_TABLE.air).toEqual({ LP: 'j_lp', HP: 'j_hp', LK: 'j_lk', HK: 'j_hk' });
    expect(new Set(Object.values(MOVE_TABLE.air)).size).toBe(4);
  });

  it('跳起来按不同的键出不同的招', () => {
    const b = itemsBuild([item('claws')], []);
    for (const [btn, id] of [[IN.LP, 'j_lp'], [IN.HP, 'j_hp'], [IN.LK, 'j_lk'], [IN.HK, 'j_hk']] as const) {
      const s = fight(b, 300);
      let got = '';
      for (let t = 0; t < 40 && !got; t++) {
        step(s, [t < 3 ? IN.UP : t === 14 ? btn : 0, 0]);
        got = s.fighters[0].move?.id ?? '';
      }
      expect(got).toBe(id);
    }
  });

  it('轻的快、重的疼', () => {
    expect(MOVES.j_lp.startup).toBeLessThan(MOVES.j_lk.startup);
    expect(MOVES.j_hk.damage).toBeGreaterThan(MOVES.j_hp.damage);
    expect(MOVES.j_lp.damage).toBeLessThan(MOVES.j_lk.damage);
  });
});
