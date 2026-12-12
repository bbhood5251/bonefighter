import { describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { BOSS_KITS, KITS, kitLook, selectableKits } from '../src/data/kits';
import { MOVES } from '../src/data/moves';
import { findItem, loadoutBuild, loadoutItems, loadoutSkills, loadoutStats, sanitizeItem, slotItems, withoutBossGear } from '../src/equipment/registry';
import { BOSS_TAG, COSMETIC_SLOTS, EQUIP_SLOTS, GEAR_SLOT_LIST, isBossItem } from '../src/equipment/types';
import { BOSS_DMG_BONUS, BOSS_HP_PCT, computeBuild, moveOf } from '../src/logic/build';
import { nodeLoot } from '../src/tower/run';
import { STANCES } from '../src/render/stances';

// BOSS：带 boss 标签的装备只给 BOSS 角色穿，玩家哪里都选不到；BOSS 大师马用太极站姿。
// BOSS 的强度来自穿满 4 件 boss 装备给的被动「宗师气场」（体力 ×1.5、伤害 +30%），装备数值只比玩家的高一截

const boss = BOSS_KITS.find((k) => k.id === 'ma_dashuai')!;
const bossGear = BUILTIN_ITEMS.filter(isBossItem);

describe('BOSS 装备', () => {
  it('大师马一身七个部位都是 BOSS 装备，外观借用现成的', () => {
    expect(boss.boss).toBe(true);
    for (const [slot, id] of Object.entries(boss.loadout)) expect(findItem(id)?.slot, id).toBe(slot);
    const gear = loadoutItems(boss.loadout).filter((it) => !COSMETIC_SLOTS.has(it.slot));
    expect(gear.map((it) => it.slot).sort()).toEqual(GEAR_SLOT_LIST.map((s) => s.id).sort());
    for (const it of gear) expect(isBossItem(it), it.id).toBe(true);
  });

  it('身体、手臂、腿、足穿太极练功服：每件力 2 敏 6，有图（侧面和 45 度），玩家选不到', () => {
    const ids = { torso: 'tc_jacket', arms: 'tc_sleeves', legs: 'tc_pants', feet: 'tc_shoes' } as const;
    for (const [slot, id] of Object.entries(ids)) {
      expect(boss.loadout[slot as keyof typeof ids], slot).toBe(id);
      const it = findItem(id)!;
      expect(it.stats.str, id).toBe(2);
      expect(it.stats.agi, id).toBe(6);
      expect(isBossItem(it), id).toBe(true);
      expect(it.parts.length, id).toBeGreaterThan(0);
      expect(slotItems(it.slot, false).some((x) => x.id === id), id).toBe(false);
    }
  });

  it('装备数值只比玩家套装高一截；强度来自宗师气场（体力 ×1.5、伤害 +30%）', () => {
    const total = (l: typeof boss.loadout) => {
      const s = loadoutStats(l);
      return s.str + s.agi + s.end;
    };
    const best = Math.max(...KITS.map((k) => total(k.loadout)));
    expect(total(boss.loadout)).toBeGreaterThan(best);
    expect(total(boss.loadout)).toBeLessThan(best * 1.5);
    const b = loadoutBuild(boss.loadout, undefined, 'taichi');
    expect(b.passives).toContain('boss_aura');
    const plain = computeBuild(b.stats);
    expect(b.maxHp).toBe(Math.trunc((plain.maxHp * BOSS_HP_PCT) / 100));
    expect(b.dmgPct).toBe(plain.dmgPct + BOSS_DMG_BONUS);
    // 只穿三件 boss 装备不够
    const three = loadoutBuild({ torso: 'tc_jacket', arms: 'tc_sleeves', legs: 'tc_pants' }, undefined, 'taichi');
    expect(three.passives).not.toContain('boss_aura');
    expect(three.specials).not.toContain('sp_sibian');
    for (const k of KITS) expect(loadoutBuild(k.loadout, undefined, k.stance).passives, k.id).not.toContain('boss_aura');
  });

  it('玩家选不到：配装面板 / 外观面板的列表、玩家套装、随机对手都没有', () => {
    for (const slot of EQUIP_SLOTS) for (const it of slotItems(slot.id)) expect(isBossItem(it), it.id).toBe(false);
    for (const k of KITS) {
      expect(k.boss, k.id).toBeFalsy();
      for (const id of Object.values(k.loadout)) expect(isBossItem(findItem(id)!), `${k.id} ${id}`).toBe(false);
    }
    expect(KITS.some((k) => k.id === boss.id)).toBe(false);
  });

  it('管理员（调试用）能选：部位列表里有 BOSS 装备，套装里有 BOSS', () => {
    expect(slotItems('hands', true).map((it) => it.id)).toContain('mds_hands');
    expect(slotItems('hands', false).map((it) => it.id)).not.toContain('mds_hands');
    expect(selectableKits(true).map((k) => k.id)).toContain(boss.id);
    expect(selectableKits(false)).toBe(KITS);
  });

  it('爬塔不掉 BOSS 装备', () => {
    const ids = new Set(bossGear.map((it) => it.id));
    for (let i = 0; i < 60; i++) {
      for (const d of nodeLoot(`seed${i}`, null)) expect(ids.has(d.base)).toBe(false);
      const node = { id: `5-${i % 3}`, floor: 5, kind: i % 2 ? 'lord' : 'fight', next: [] } as unknown as Parameters<typeof nodeLoot>[1];
      for (const d of nodeLoot(`seed${i}`, node)) expect(ids.has(d.base)).toBe(false);
    }
  });

  it('自定义 / 导入 / 联机发来的装备带不上 boss 标签；玩家配装里的 BOSS 装备会被去掉', () => {
    const fake = sanitizeItem({ id: 'x', name: 'x', slot: 'hands', stats: { str: 99, agi: 0, end: 0, wgt: 0 }, tags: ['palm', BOSS_TAG], parts: [] });
    expect(fake.tags).toEqual(['palm']);
    expect(withoutBossGear({ hands: 'mds_hands', feet: 'boots_wind', face: 'bw_face' })).toEqual({ feet: 'boots_wind', face: 'bw_face' });
  });
});

describe('太极站姿（大师马）', () => {
  it('站姿存在；站立四键、下重拳、下重脚、跳重脚都换成太极自己的招', () => {
    expect(STANCES.map((s) => s.id)).toContain('taichi');
    const look = kitLook(boss);
    expect(look.stance).toBe('taichi');
    const b = loadoutBuild(boss.loadout, undefined, look.stance, look.body);
    // 站重拳被大师马的连鞭换掉（双按掌留给别的太极站姿配装）
    expect(b.normals.stand).toEqual({ LP: 's_lp_taichi', HP: 's_hp_lianbian', LK: 's_lk_taichi', HK: 's_hk_taichi' });
    expect(b.normals.crouch.HK).toBe('c_hk_taichi');
    expect(b.normals.crouch.HP).toBe('c_hp_taichi');
    // 托天掌：头顶上方一个判定（对空）、身前一个判定（中段）
    const [up, front] = MOVES.c_hp_taichi.hitboxes;
    expect(up.y).toBeGreaterThanOrEqual(150);
    expect(front.y + front.h).toBeLessThanOrEqual(up.y + 4);
    expect(front.x + front.w).toBeGreaterThan(up.x + up.w);
    expect(b.normals.air.HK).toBe('j_hk_taichi');
    // → + 轻拳是三鞭（排在崩掌前面）
    expect(b.commands[0]).toBe('sp_sanbian');
  });

  it('借力打力：双按掌推得最远；仆步下势是下段击倒', () => {
    const b = loadoutBuild(boss.loadout, undefined, 'taichi');
    const hp = moveOf(b, 's_hp_taichi');
    for (const id of Object.keys(MOVES).filter((k) => /^s_hp(_|$)/.test(k) && k !== 's_hp_taichi')) {
      expect(hp.push, id).toBeGreaterThanOrEqual(MOVES[id].push ?? 0);
    }
    expect(MOVES.c_hk_taichi.level).toBe('low');
    expect(MOVES.c_hk_taichi.knockdown).toBe(true);
  });

  it('介绍里写的技能都解锁了', () => {
    const look = kitLook(boss);
    const got = loadoutSkills(boss.loadout, look.stance, look.body).report.filter((r) => r.ok && !r.shadowedBy).map((r) => r.rule.name);
    for (const name of boss.blurb.split(/[、·]/)) expect(got).toContain(name);
  });

  it('玩家配装里有 BOSS 装备时去掉后不影响其他部位', () => {
    expect(withoutBossGear(boss.loadout)).toEqual({ skin: 'bw_body', face: 'bw_face', hair: 'bw_hair' });
  });
});
