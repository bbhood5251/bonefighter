import { describe, expect, it } from 'vitest';
import { getAllItems, itemsBuild } from '../src/equipment/registry';
import { moveOf } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { HitEvent } from '../src/logic/types';
import { formatNotation, ruleHow } from '../src/ui/skillText';
import { SKILL_RULES } from '../src/data/skills';

// 第二批技能：风刃、鹰落踢（空中必杀技）、铁壁（当身）、抱摔（指令投）、滑铲、铁山靠、
// 炎龙拳/爆炎波（修正必杀技）、疾风脚、吸血、再生。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;
const build = (...ids: string[]) => itemsBuild(ids.map(item), []);

function setup(p1: string[], p2: string[] = [], gap = 80) {
  const s = createGame([build(...p1), build(...p2)]);
  s.phase = 'fight';
  s.phaseFrame = 100;
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gap) * SUB;
  const events: HitEvent[] = [];
  const run = (frames: number, p1in: (t: number) => number = () => 0, p2in: (t: number) => number = () => 0) => {
    for (let t = 0; t < frames; t++) {
      step(s, [p1in(t), p2in(t)]);
      events.push(...s.events);
    }
  };
  return { s, run, events };
}

/** 按顺序每帧按一个输入（面朝右） */
const seq = (...xs: number[]) => (t: number) => xs[t] ?? 0;
const D = IN.DOWN;
const L = IN.LEFT;
const R = IN.RIGHT;

describe('解锁', () => {
  it('各技能在对应配装下解锁', () => {
    expect(build('gloves_wind', 'hood_ninja', 'wraps_wind').specials).toContain('sp_windblade');
    expect(build('boots_wind', 'hood_ninja').specials).toContain('sp_divekick');
    expect(build('shield_arm').specials).toContain('sp_parry');
    expect(build('gauntlet_iron', 'chest_iron', 'helm_iron', 'sword_back').specials).toContain('sp_suplex');
    expect(build('wraps_wind', 'boots_wind').commands).toContain('cmd_slide');
    expect(build('chest_iron', 'gauntlet_iron').commands).toContain('cmd_shoulder');
    expect(build('mask_oni', 'robe_blood').passives).toContain('vampire');
    expect(build('chest_iron', 'helm_iron', 'greaves_iron', 'shield_arm').passives).toContain('regen');
    expect(build().specials).toEqual(['su_burst']);
  });

  it('修正可以作用在必杀技上：炎龙拳、爆炎波', () => {
    const b = build('gauntlet_flame', 'crown_flame', 'robe_flame');
    expect(moveOf(b, 'sp_uppercut').damage).toBe(160);
    expect(moveOf(b, 'sp_uppercut').sound?.hit).toBe('hit_fire');
    const b4 = build('gauntlet_flame', 'crown_flame', 'robe_flame', 'bracer_flame');
    expect(moveOf(b4, 'sp_fireball').damage).toBe(90);
    expect(moveOf(b4, 'sp_fireball').startup).toBe(10);
  });

  it('疾风脚：踢腿快 1 帧', () => {
    expect(moveOf(build('hood_ninja', 'wraps_wind', 'boots_wind'), 's_lk').startup).toBe(4);
  });

  it('出招表的写法', () => {
    expect(formatNotation('空中 236K')).toBe('空中 ↓↘→ + 脚');
    expect(ruleHow(SKILL_RULES.find((r) => r.id === 'flame_dragon')!)).toContain('升龙');
  });
});

describe('招式', () => {
  it('风刃：飞得快的月牙飞行道具', () => {
    const { s, run, events } = setup(['gloves_wind', 'hood_ninja', 'wraps_wind'], [], 500);
    run(4, seq(D, D | L, L | IN.LP));
    expect(s.fighters[0].move?.id).toBe('sp_windblade');
    run(10);
    expect(s.projectiles).toHaveLength(1);
    expect(Math.abs(s.projectiles[0].vx)).toBe(1000);
    run(40);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_windblade')).toBe(true);
  });

  it('鹰落踢：只能在空中出，斜着往下冲，打站着的对手', () => {
    const ground = setup(['boots_wind', 'hood_ninja']);
    ground.run(4, seq(D, D | R, R | IN.LK));
    expect(ground.s.fighters[0].move?.id).not.toBe('sp_divekick');

    const { s, run, events } = setup(['boots_wind', 'hood_ninja'], [], 260);
    run(14, (t) => (t === 0 ? IN.UP | R : 0));
    expect(s.fighters[0].state).toBe('air');
    run(3, seq(D, D | R, R | IN.LK));
    expect(s.fighters[0].move?.id).toBe('sp_divekick');
    run(10);
    // 每帧速度固定（之后才减重力），比普通下落快得多
    expect(s.fighters[0].vy).toBe(-1100 - s.builds[0].gravity);
    run(40);
    expect(events.some((e) => e.kind === 'hit' && e.move === 'sp_divekick')).toBe(true);
  });

  it('铁壁：架势中被打 → 对手硬直、自己不掉血', () => {
    const { s, run, events } = setup(['shield_arm']);
    run(30, seq(L, D, D | L | IN.LP), (t) => (t === 1 ? IN.HP : 0));
    expect(events.some((e) => e.kind === 'parry')).toBe(true);
    expect(s.fighters[0].hp).toBe(s.builds[0].maxHp);
    expect(events.some((e) => e.kind === 'hit')).toBe(false);
  });

  it('铁壁：弹掉飞行道具；架空了能被打', () => {
    const { s, run, events } = setup(['shield_arm'], ['gauntlet_flame', 'crown_flame'], 400);
    run(14, () => 0, seq(D, D | L, L | IN.LP));
    // 波快到身前再架
    for (let t = 0; t < 120 && Math.abs(s.projectiles[0]?.x - s.fighters[0].x) > 90 * SUB; t++) run(1);
    run(30, seq(L, D, D | L | IN.LP));
    expect(events.some((e) => e.kind === 'parry')).toBe(true);
    expect(s.fighters[0].hp).toBe(s.builds[0].maxHp);

    const miss = setup(['shield_arm']);
    miss.run(22, seq(L, D, D | L | IN.LP), (t) => (t === 18 ? IN.LP : 0));
    expect(miss.events.some((e) => e.kind === 'hit' && e.attacker === 1)).toBe(true);
  });

  it('抱摔：抓得比普通投远，拆不掉', () => {
    const heavy = ['gauntlet_iron', 'chest_iron', 'helm_iron', 'sword_back'];
    const { s, run, events } = setup(heavy, [], 84);
    run(5, seq(R, D | R, D, D | L, L | IN.LP));
    expect(s.fighters[0].move?.id).toBe('sp_suplex');
    // 被抓后狂按投技也拆不掉
    run(60, () => 0, (t) => (t % 2 ? IN.LP | IN.LK : 0));
    expect(events.some((e) => e.kind === 'grab')).toBe(true);
    expect(events.some((e) => e.kind === 'tech')).toBe(false);
    expect(s.builds[1].maxHp - s.fighters[1].hp).toBeGreaterThan(190);
  });

  it('滑铲是下段，站防挡不住；铁山靠把人推远', () => {
    const sl = setup(['wraps_wind', 'boots_wind'], [], 140);
    sl.run(30, seq(D | R | IN.HK), () => R);
    expect(sl.events.some((e) => e.kind === 'hit' && e.move === 'cmd_slide')).toBe(true);
    expect(sl.s.fighters[1].state).not.toBe('blockstun');

    const sh = setup(['chest_iron', 'gauntlet_iron'], [], 120);
    sh.run(2, seq(R | IN.HK));
    expect(sh.s.fighters[0].move?.id).toBe('cmd_shoulder');
    sh.run(30);
    expect(sh.events.some((e) => e.kind === 'hit' && e.move === 'cmd_shoulder')).toBe(true);
  });
});

describe('被动', () => {
  it('吸血：打中回复伤害的 20%', () => {
    const { s, run, events } = setup(['mask_oni', 'robe_blood']);
    s.fighters[0].hp = 500;
    run(20, seq(IN.HP));
    const hit = events.find((e) => e.kind === 'hit')!;
    expect(s.fighters[0].hp).toBe(500 + Math.trunc(hit.damage / 5));
  });

  it('再生：3 秒没受伤才开始回血，不超过上限', () => {
    const { s, run } = setup(['chest_iron', 'helm_iron', 'greaves_iron', 'shield_arm']);
    s.fighters[0].hp = s.builds[0].maxHp - 30;
    run(170);
    expect(s.fighters[0].hp).toBe(s.builds[0].maxHp - 30);
    run(60);
    expect(s.fighters[0].hp).toBeGreaterThan(s.builds[0].maxHp - 30);
    run(300);
    expect(s.fighters[0].hp).toBe(s.builds[0].maxHp);
  });

  it('没有被动的人不回血', () => {
    const { s, run } = setup([]);
    s.fighters[0].hp = 500;
    run(400);
    expect(s.fighters[0].hp).toBe(500);
  });
});
