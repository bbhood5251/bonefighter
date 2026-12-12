import fs from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { SLOTS } from '../scripts/gear-assets.mjs';
import { MOVE_REF, exampleFiles, readPack, KIT_DIR } from '../scripts/gear-pack.mjs';
import { MAX_PACK_MOVES, PACK_FORMAT, checkPack, packMoveId, packSetTag, parseMoveInput } from '../scripts/gear-pack-spec.mjs';
import { equipPack, packItems, packMoves, savePackItems } from '../src/assets/pack';
import { sanitizeCustomMove } from '../src/data/customMoves';
import { MOVES } from '../src/data/moves';
import { getCustomMoves, itemsBio, itemsBuild, itemsSkills, loadoutItems, loadLoadouts, sanitizeItem, sanitizeRemoteItems, usedCustomMoves } from '../src/equipment/registry';
import { moveOf } from '../src/logic/build';
import { loadColors } from '../src/render/colors';
import { loadStagePref } from '../src/render/stage';
import { loadVictories } from '../src/render/victory';
import { tagName } from '../src/ui/skillText';

// 方案包自带招式、配色、胜利动作、舞台、简介：检查（规格）→ 变成自定义招式和装备 → 穿上。
// 用 .mjs 写，因为要用 node 的文件接口。

class MemStorage {
  map = new Map();
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}
beforeEach(() => {
  globalThis.localStorage = new MemStorage();
});

const IMG = { 'a.png': [96, 80] };
const sizes = (ref) => (IMG[ref] ? { w: SLOTS.hand_R.canvas[0] * 4, h: SLOTS.hand_R.canvas[1] * 4, alpha: true } : null);
/** 三件装备（手、足、头都借用手的图，只为了过检查）+ 可选的招式等 */
const pack = (extra = {}) => ({
  format: PACK_FORMAT, id: 'hero', name: '测试英雄',
  items: [
    { slot: 'hands', name: '拳套', stats: { str: 5, agi: 0, end: 0, wgt: 2 }, tags: ['fist'], parts: [{ bone: 'hand_R', side: 'a.png' }] },
    { slot: 'arms', name: '护臂', stats: { str: 2, agi: 2, end: 0, wgt: 2 }, tags: [], parts: [{ bone: 'forearm_R', side: 'a.png', size: SLOTS.hand_R.canvas, pivot: SLOTS.hand_R.pivot }] },
    { slot: 'feet', name: '靴', stats: { str: 0, agi: 4, end: 0, wgt: 1 }, tags: [], parts: [{ bone: 'foot_R', side: 'a.png', size: SLOTS.hand_R.canvas, pivot: SLOTS.hand_R.pivot }] },
  ],
  ...extra,
});
const check = (extra) => checkPack(pack(extra), SLOTS, sizes, MOVE_REF);
const MOVE = { id: 'beam', name: '光束', like: 'sp_fireball', input: '236P' };
const asset = (p) => ({ id: p.assetId, name: '', bone: p.bone, side: '/x.png', px: [96, 80], size: p.size, pivot: p.pivot, style: '', tags: [] });

describe('出招方式的写法', () => {
  it('搓招、方向 + 键、换掉一个普通技', () => {
    expect(parseMoveInput('236P')).toEqual({ kind: 'motion', input: '236', button: 'P' });
    expect(parseMoveInput('236236K')).toEqual({ kind: 'motion', input: '236236', button: 'K' });
    expect(parseMoveInput('6HP')).toEqual({ kind: 'command', dir: 6, button: 'HP' });
    expect(parseMoveInput('crouch.LK')).toEqual({ kind: 'slot', slot: 'crouch.LK' });
    for (const bad of ['5P', '2HP', '8LK', '236', '236HP', 'stand.P', '', null, 6]) expect(parseMoveInput(bad), String(bad)).toBeNull();
  });
});

describe('检查包里的招式', () => {
  it('没问题的招式：整理出游戏里的 id、出招方式、要穿几件、改了的数值', () => {
    const r = check({ moves: [{ ...MOVE, desc: '一道光', pieces: 2, stats: { mag: 16 }, damage: 100, startup: 14, level: 'high' }] });
    expect(r.problems).toEqual([]);
    expect(r.pack.moves).toEqual([
      { id: 'cm_hero_beam', key: 'beam', name: '光束', desc: '一道光', like: 'sp_fireball', bind: { kind: 'motion', input: '236', button: 'P' }, pieces: 2, stats: { mag: 16 }, over: { startup: 14, damage: 100, level: 'high' } },
    ]);
    expect(packMoveId('hero', 'beam')).toBe('cm_hero_beam');
  });

  it('不写 pieces = 3 件（装备不够 3 件就是全部）', () => {
    expect(check({ moves: [MOVE] }).pack.moves[0].pieces).toBe(3);
    const two = checkPack({ ...pack({ moves: [MOVE] }), items: pack().items.slice(0, 2) }, SLOTS, sizes, MOVE_REF);
    expect(two.problems).toEqual([]);
    expect(two.pack.moves[0].pieces).toBe(2);
  });

  it('各种写错的都说得出问题', () => {
    const bad = (mv) => check({ moves: [{ ...MOVE, ...mv }] }).problems.join('\n');
    expect(bad({ id: 'Beam!' })).toMatch(/id 要是小写字母开头/);
    expect(bad({ name: '' })).toMatch(/缺 name/);
    expect(bad({ like: undefined })).toMatch(/缺 like/);
    expect(bad({ like: 'sp_nothing' })).toMatch(/不是内置招式/);
    expect(bad({ input: '5P' })).toMatch(/input/);
    expect(bad({ pieces: 4 })).toMatch(/只有 3 件装备/);
    expect(bad({ pieces: 0 })).toMatch(/1~7/);
    expect(bad({ stats: { luck: 3 } })).toMatch(/不认识/);
    expect(bad({ stats: { str: 120 } })).toMatch(/0~99/);
    expect(bad({ damage: 999 })).toMatch(/damage 要是 1~300/);
    expect(bad({ startup: 0 })).toMatch(/startup/);
    expect(bad({ level: 'top' })).toMatch(/level/);
    expect(bad({ super: 3 })).toMatch(/super/);
    expect(bad({ input: '6HP', super: 1 })).toMatch(/只有搓招/);
    expect(bad({ hitboxes: [{ x: 1 }] })).toMatch(/hitboxes/);
    expect(bad({ like: 'sp_divekick' })).toMatch(/不能照着空中的招/);
    expect(check({ moves: {} }).problems.join()).toMatch(/moves 要写成数组/);
  });

  it('id 和出招方式不能重复；最多 6 个；包 id 太长时招式 id 放不下', () => {
    expect(check({ moves: [MOVE, { ...MOVE, input: '214P' }] }).problems.join()).toMatch(/重复/);
    expect(check({ moves: [MOVE, { ...MOVE, id: 'b2' }] }).problems.join()).toMatch(/和前面的招式重复/);
    const many = Array.from({ length: MAX_PACK_MOVES + 1 }, (_, i) => ({ ...MOVE, id: `m${i}`, input: ['236P', '214P', '623P', '236K', '214K', '623K', '421P'][i] }));
    expect(check({ moves: many }).problems.join()).toMatch(/最多 6 个/);
    const long = checkPack({ ...pack({ moves: [{ ...MOVE, id: 'longname' }] }), id: 'a'.repeat(20) }, SLOTS, sizes, MOVE_REF);
    expect(long.problems.join()).toMatch(/太长/);
  });

  it('普通技的位置和照着改的招式姿态不一样只是提醒；伤害太高也提醒', () => {
    const r = check({ moves: [{ ...MOVE, like: 'c_hp', input: 'stand.HP' }] });
    expect(r.problems).toEqual([]);
    expect(r.warnings.join()).toMatch(/动作可能对不上/);
    expect(check({ moves: [{ ...MOVE, damage: 200 }] }).warnings.join()).toMatch(/伤害 200 很高/);
  });

  it('不给内置招式表（moveRef）就不检查 like 认不认识', () => {
    expect(checkPack(pack({ moves: [{ ...MOVE, like: 'whatever' }] }), SLOTS, sizes).problems).toEqual([]);
  });
});

describe('配色、胜利动作、舞台、简介', () => {
  it('写对了的整理进 pack；配色变成游戏里的写法（固定顺序，不带 #）', () => {
    const r = check({ colors: { neon: '#FF4FD8', hair: '3ad0ff' }, victory: 'spin', stage: 'neon', tagline: ' 光之剑士 ', blurb: '来自远方。' });
    expect(r.problems).toEqual([]);
    expect(r.pack).toMatchObject({ colors: 'hair:3ad0ff,neon:ff4fd8', victory: 'spin', stage: 'neon', tagline: '光之剑士', blurb: '来自远方。' });
  });

  it('不认识的都报问题；太长的截掉并提醒', () => {
    expect(check({ colors: { eyes: '#fff' } }).problems.join()).toMatch(/不认识/);
    expect(check({ colors: { hair: 'red' } }).problems.join()).toMatch(/6 位十六进制/);
    expect(check({ colors: 'hair:fff' }).problems.join()).toMatch(/colors/);
    expect(check({ victory: 'dance' }).problems.join()).toMatch(/victory/);
    expect(check({ stage: 'moon' }).problems.join()).toMatch(/stage/);
    expect(check({ blurb: 5 }).problems.join()).toMatch(/blurb/);
    const long = check({ tagline: '长'.repeat(40) });
    expect(long.warnings.join()).toMatch(/tagline/);
    expect(long.pack.tagline).toHaveLength(30);
  });

  it('都没写：pack 里没有这些字段', () => {
    const p = check().pack;
    for (const k of ['moves', 'colors', 'victory', 'stage', 'tagline', 'blurb']) expect(p[k], k).toBeUndefined();
  });
});

describe('变成游戏里的招式和装备', () => {
  const made = (extra) => {
    const p = check(extra).pack;
    return { p, items: packItems(p, asset), moves: packMoves(p) };
  };

  it('招式：拿内置招式当底，盖上改的数值，出招方式用包里写的；解锁靠「本套装备」的件数', () => {
    const { moves } = made({ moves: [{ ...MOVE, pieces: 2, stats: { mag: 12 }, damage: 100 }] });
    expect(moves).toHaveLength(1);
    const c = moves[0];
    expect(c.id).toBe('cm_hero_beam');
    expect(c.move.name).toBe('光束');
    expect(c.move.damage).toBe(100);
    // 没写的用内置招式的
    expect(c.move.startup).toBe(MOVES.sp_fireball.startup);
    expect(c.move.projectile).toBeTruthy();
    expect(c.move.magic).toBe(true);
    expect(c.move.anim).toBe('sp_fireball');
    expect(c.move.motion).toMatchObject({ input: '236', button: 'P' });
    expect(c.requires).toEqual({ tags: { [packSetTag('hero')]: 2 }, stats: { mag: 12 } });
    // 和招式编辑器的一样，已经规范化过
    expect(sanitizeCustomMove(c)).toEqual(c);
  });

  it('换成别的出招方式：搓招变方向 + 键，不再是必杀技；超必杀要自己写 super', () => {
    const { moves } = made({ moves: [{ ...MOVE, input: '6HP' }, { ...MOVE, id: 'big', like: 'su_burst', input: '236236P' }, { ...MOVE, id: 'huge', like: 'su_burst', input: '214214P', super: 1 }] });
    expect(moves[0].move.command).toEqual({ dir: 6, button: 'HP' });
    expect(moves[0].move.special).toBeUndefined();
    expect(moves[0].move.motion).toBeUndefined();
    expect(moves[1].move.super).toBeUndefined();
    expect(moves[2].move.super).toBe(1);
  });

  it('装备：带了招式的包，每件装备多一个本套的标签（外观没有）；没带招式的包不加', () => {
    const { items } = made({ moves: [MOVE] });
    for (const it of items) expect(it.tags).toContain('set_hero');
    expect(items[0].tags).toContain('fist');
    for (const it of made().items) expect(it.tags).not.toContain('set_hero');
    expect(tagName('set_hero')).toBe('本套装备');
    // 过一遍清洗（存盘、联机）标签还在
    expect(sanitizeRemoteItems(items.map(sanitizeItem))[0].tags).toContain('set_hero');
  });

  it('穿够件数、属性够了才会这招；少穿一件就没有', () => {
    const { items, moves } = made({ moves: [{ ...MOVE, pieces: 3, stats: { str: 16 } }] });
    const has = (its) => itemsSkills(its, moves).skills.moves.includes('cm_hero_beam');
    expect(has(items)).toBe(true);
    expect(has(items.slice(0, 2))).toBe(false);
    // 力不够（去掉 +5 的拳套换一件没属性的同套装备）
    const weak = items.map((it) => (it.slot === 'hands' ? { ...it, stats: { str: 0, agi: 0, end: 0, wgt: 1 } } : it));
    expect(has(weak)).toBe(false);
    const b = itemsBuild(items, moves);
    expect(b.specials).toContain('cm_hero_beam');
    expect(moveOf(b, 'cm_hero_beam').name).toBe('光束');
    // 联机时只发用得上的
    expect(usedCustomMoves(items, moves).map((c) => c.id)).toEqual(['cm_hero_beam']);
    expect(usedCustomMoves(items.slice(0, 2), moves)).toEqual([]);
  });

  it('简介和立绘一样挂在一件上；清洗后还在', () => {
    const { items } = made({ tagline: '光之剑士', blurb: '来自远方。' });
    expect(items.filter((it) => it.bio)).toHaveLength(1);
    expect(itemsBio(items)).toEqual({ name: '测试英雄', tagline: '光之剑士', blurb: '来自远方。' });
    expect(itemsBio(items.map(sanitizeItem))).toEqual({ name: '测试英雄', tagline: '光之剑士', blurb: '来自远方。' });
    expect(itemsBio(made().items)).toBeUndefined();
    // 乱写的简介被清掉
    expect(sanitizeItem({ ...items[0], bio: { name: '', blurb: 'x' } }).bio).toBeUndefined();
    expect(sanitizeItem({ ...items[0], bio: { name: 'n'.repeat(99) } }).bio.name).toHaveLength(32);
  });
});

describe('导入并穿上', () => {
  it('装备进装备库、招式进招式库；配装、配色、胜利动作、舞台换成包里的', () => {
    const p = check({ moves: [MOVE], colors: { neon: '#ff4fd8' }, victory: 'spin', stage: 'neon', tagline: '光之剑士' }).pack;
    savePackItems(packItems(p, asset), packMoves(p));
    equipPack(p);
    expect(getCustomMoves().map((c) => c.id)).toEqual(['cm_hero_beam']);
    const worn = loadoutItems(loadLoadouts()[0]);
    expect(worn.map((it) => it.slot).sort()).toEqual(['arms', 'feet', 'hands']);
    expect(itemsBio(worn)?.tagline).toBe('光之剑士');
    expect(itemsSkills(worn).skills.moves).toContain('cm_hero_beam');
    expect(loadColors()[0]).toBe('neon:ff4fd8');
    expect(loadVictories()[0]).toBe('spin');
    expect(loadStagePref()).toBe('neon');
  });

  it('再导入一次（改了数值）：招式库里是新的，不会多出一条', () => {
    const p1 = check({ moves: [MOVE] }).pack;
    savePackItems(packItems(p1, asset), packMoves(p1));
    const p2 = check({ moves: [{ ...MOVE, damage: 120 }] }).pack;
    savePackItems(packItems(p2, asset), packMoves(p2));
    expect(getCustomMoves()).toHaveLength(1);
    expect(getCustomMoves()[0].move.damage).toBe(120);
  });

  it('没写配色 / 胜利动作 / 舞台的包不动玩家原来的', () => {
    localStorage.setItem('bf.colors', JSON.stringify(['hair:112233', '']));
    equipPack(check().pack);
    expect(loadColors()[0]).toBe('hair:112233');
    expect(loadStagePref()).toBe('auto');
  });
});

describe('示例方案包和资料', () => {
  it('示例包带一个招式、配色、胜利动作、舞台和简介，检查通过，穿上就会那一招', () => {
    const files = exampleFiles();
    const raw = JSON.parse(files['pack.json']);
    expect(raw.moves).toHaveLength(1);
    const r = readPack(`${KIT_DIR}/example`);
    expect(r.problems).toEqual([]);
    expect(r.pack).toMatchObject({ victory: 'bow', stage: 'dawn', colors: 'neon:9d7bff' });
    const items = packItems(r.pack, asset);
    const moves = packMoves(r.pack);
    expect(itemsSkills(items, moves, r.pack.stance).skills.moves).toContain(moves[0].id);
  });

  it('资料包里有内置招式表 moves.json，和脚本里的一样', () => {
    expect(JSON.parse(fs.readFileSync(`${KIT_DIR}/moves.json`, 'utf8'))).toEqual(MOVE_REF);
    expect(MOVE_REF.sp_fireball).toMatchObject({ name: '波动', stance: 'stand', kind: 'special', input: '236P' });
  });
});
