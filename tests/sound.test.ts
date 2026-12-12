import { describe, expect, it } from 'vitest';
import { SoundDirector } from '../src/audio/director';
import { SOUND_PRESETS, sanitizeSounds, type SoundId } from '../src/audio/presets';
import { resolveSound, type SoundItem } from '../src/audio/resolve';
import { sanitizeCustomMove } from '../src/data/customMoves';
import { MOVES } from '../src/data/moves';
import { getAllItems, itemsBuild, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { moveOf } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';

// 音效：装备优先的选择规则、数据清洗、以及对局事件 → 声音。

const item = (id: string) => getAllItems().find((it) => it.id === id)!;

describe('选声音：装备 > 标签 > 招式 > 默认', () => {
  const fist: SoundItem = { name: '拳套', slot: 'hands', tags: ['metal'] };

  it('出招部位装备的标签决定材质', () => {
    expect(resolveSound('hit', [fist], { limb: 'arm' }).id).toBe('hit_metal');
    // 踢腿看脚，不看手
    expect(resolveSound('hit', [fist], { limb: 'leg' }).id).toBe('hit_light');
    expect(resolveSound('hit', [fist], { limb: 'leg', heavy: true }).id).toBe('hit_heavy');
  });

  it('装备里明确指定的声音优先于标签', () => {
    expect(resolveSound('hit', [{ ...fist, sounds: { hit: 'hit_fire' } }], { limb: 'arm' }).id).toBe('hit_fire');
  });

  it('装备优先于招式自带的声音；没装备时才用招式的', () => {
    const move = { ...MOVES.s_lp, sound: { hit: 'hit_claw' } };
    expect(resolveSound('hit', [fist], { limb: 'arm', move }).id).toBe('hit_metal');
    expect(resolveSound('hit', [], { limb: 'arm', move }).id).toBe('hit_claw');
    expect(resolveSound('hit', [], { limb: 'arm', move }).source).toContain('招式');
  });

  it('手持武器出招先看背上的武器', () => {
    const items = [{ name: '大剑', slot: 'back', tags: ['metal', 'blade'] }, fist];
    expect(resolveSound('hit', items, { limb: 'arm', move: { ...MOVES.s_hp, wield: true } }).id).toBe('hit_slash');
    expect(resolveSound('hit', items, { limb: 'arm', move: MOVES.s_hp }).id).toBe('hit_metal');
  });

  it('防住/挨打看防守方的护甲；没护甲时挨打没有额外声音', () => {
    const chest: SoundItem = { slot: 'torso', tags: ['metal', 'heavy'] };
    expect(resolveSound('block', [chest]).id).toBe('block_metal');
    expect(resolveSound('hurt', [chest]).id).toBe('hurt_metal');
    expect(resolveSound('hurt', []).id).toBeNull();
    expect(resolveSound('block', []).id).toBe('block');
  });

  it('翅膀起跳、铁靴落地', () => {
    expect(resolveSound('jump', [item('wings')]).id).toBe('jump_wings');
    expect(resolveSound('land', [item('boots_iron')]).id).toBe('land_metal');
    expect(resolveSound('land', [item('greaves_iron')]).id).toBe('land_metal');
  });
});

describe('数据清洗', () => {
  it('只保留合法的时机和音效', () => {
    expect(sanitizeSounds({ hit: 'hit_metal', swing: 'boom', nope: 'hit_light' })).toEqual({ hit: 'hit_metal' });
    expect(sanitizeSounds({ hit: '__proto__' })).toBeUndefined();
    expect(sanitizeSounds('x')).toBeUndefined();
  });

  it('装备的声音随存储和联机保存', () => {
    const it0 = sanitizeItem({ ...item('claws'), sounds: { hit: 'hit_fire', swing: 'bad' } } as never);
    expect(it0.sounds).toEqual({ hit: 'hit_fire' });
    const [remote] = sanitizeRemoteItems([it0]);
    expect(remote.sounds).toEqual({ hit: 'hit_fire' });
  });

  it('自定义招式的声音只允许出招/打中/飞行道具', () => {
    const c = sanitizeCustomMove({ id: 'cm_s', bind: { kind: 'slot', slot: 'stand.HP' }, requires: {}, desc: '', move: { ...MOVES.s_hp, sound: { hit: 'hit_claw', block: 'block_metal' } } })!;
    expect(c.move.sound).toEqual({ hit: 'hit_claw' });
  });

  it('技能修正可以给招式换声音（大剑的站重拳是刀刃声）', () => {
    const b = itemsBuild([item('sword_back')], []);
    expect(moveOf(b, 's_hp').sound).toEqual({ swing: 'whoosh_blade', hit: 'hit_slash' });
  });

  it('所有音效都有中文名', () => {
    for (const name of Object.values(SOUND_PRESETS)) expect(name.length).toBeGreaterThan(0);
  });
});

describe('对局 → 声音', () => {
  function setup(p1: string[], p2: string[]) {
    const i1 = p1.map(item);
    const i2 = p2.map(item);
    const s = createGame([itemsBuild(i1, []), itemsBuild(i2, [])]);
    s.phase = 'fight';
    s.phaseFrame = 100;
    s.fighters[0].x = 600 * SUB;
    s.fighters[1].x = 680 * SUB;
    const heard: SoundId[] = [];
    const d = new SoundDirector({ play: (id) => heard.push(id) });
    d.setItems([i1, i2]);
    const run = (frames: number, p1in: (t: number) => number, p2in: (t: number) => number = () => 0) => {
      for (let t = 0; t < frames; t++) {
        step(s, [p1in(t), p2in(t)]);
        d.ingest(s.frame, s.events, s);
        d.observe(s);
      }
    };
    return { s, d, heard, run };
  }

  it('铁拳套打穿铁胸甲：出招挥动 + 金属撞击 + 盔甲铿锵', () => {
    const { heard, run } = setup(['gauntlet_iron'], ['chest_iron']);
    run(30, (t) => (t === 0 ? IN.LP : 0));
    expect(heard).toContain('whoosh_light');
    expect(heard).toContain('hit_metal');
    expect(heard).toContain('hurt_metal');
  });

  it('铁胸甲防住：金属格挡声', () => {
    const { heard, run } = setup([], ['chest_iron']);
    run(30, (t) => (t === 0 ? IN.LP : 0), () => IN.RIGHT);
    expect(heard).toContain('block_metal');
    expect(heard).not.toContain('hit_light');
  });

  it('钢爪是爪击，炎拳套放火球', () => {
    const claw = setup(['claws'], []);
    claw.run(30, (t) => (t === 0 ? IN.LP : 0));
    expect(claw.heard).toContain('hit_claw');

    const fire = setup(['gauntlet_flame', 'crown_flame'], []);
    fire.s.fighters[1].x = 1000 * SUB;
    fire.run(20, (t) => [IN.DOWN, IN.DOWN | IN.RIGHT, IN.RIGHT | IN.LP][t] ?? 0);
    expect(fire.heard).toContain('projectile_fire');
  });

  it('翅膀起跳、落地，投技、倒地', () => {
    const { heard, run } = setup([], ['wings']);
    run(60, () => 0, (t) => (t === 0 ? IN.UP : 0));
    expect(heard).toContain('jump_wings');
    expect(heard).toContain('land');
    const t2 = setup([], []);
    t2.s.fighters[1].x = 650 * SUB;
    t2.run(60, (t) => (t === 0 ? IN.LP | IN.LK : 0));
    expect(t2.heard).toContain('grab');
    expect(t2.heard).toContain('knockdown');
  });

  it('同一帧重复送来（联机回滚重算）不会重复发声', () => {
    const { s, d, heard, run } = setup(['gauntlet_iron'], []);
    run(30, (t) => (t === 0 ? IN.LP : 0));
    const n = heard.length;
    const events = [{ kind: 'hit' as const, attacker: 0 as const, x: 640, y: 100, heavy: false, combo: 1, damage: 30, move: 's_lp' }];
    d.ingest(5, events, s);
    d.ingest(5, events, s);
    d.observe(s);
    expect(heard.length).toBe(n + 1);
  });
});
