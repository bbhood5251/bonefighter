import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 服务器是纯 JS 模块
import { createApi, listenApi } from '../server/api.mjs';
import { isAdminName } from '../src/account/admin';
import {
  activeOverrides,
  applyBuiltinOverrides,
  cleanOverrides,
  diffMove,
  overridesHash,
  previewMove,
} from '../src/data/builtinOverrides';
import { LIMITS } from '../src/data/customMoves';
import { BUILTIN_ITEMS } from '../src/data/equipment';
import { MOVES } from '../src/data/moves';
import { SKILL_RULES } from '../src/data/skills';
import { itemsBuild } from '../src/equipment/registry';
import { brokenBuild } from '../src/logic/gear';
import { Netplay } from '../src/net/netplay';
import type { Transport } from '../src/net/transport';

// 内置招式 / 技能规则的全服修改：管理员在招式编辑器里改，服务器存，客户端启动时套到 MOVES / SKILL_RULES 上。

const item = (id: string) => BUILTIN_ITEMS.find((it) => it.id === id)!;

afterEach(() => {
  applyBuiltinOverrides(null);
});

describe('套用修改', () => {
  it('改招式的数值：MOVES 原地改写，还原后回到出厂数据', () => {
    const before = structuredClone(MOVES.sp_fireball);
    const ref = MOVES.sp_fireball;
    applyBuiltinOverrides({ moves: { sp_fireball: { damage: 99, startup: 10 } }, rules: {} });
    expect(MOVES.sp_fireball).toBe(ref);
    expect(MOVES.sp_fireball.damage).toBe(99);
    expect(MOVES.sp_fireball.startup).toBe(10);
    // 没改的字段原样保留
    expect(MOVES.sp_fireball.projectile).toEqual(before.projectile);
    expect(MOVES.sp_fireball.motion).toEqual(before.motion);
    applyBuiltinOverrides(null);
    expect(MOVES.sp_fireball).toEqual(before);
  });

  it('数值夹到编辑器的范围，不能改的字段（出招指令、投技）丢掉，不认识的 id 丢掉', () => {
    const o = cleanOverrides({
      moves: { sp_fireball: { damage: 99999, motion: { input: '623', button: 'P' }, grab: { range: 999 } }, nope: { damage: 1 } },
      rules: { fireball: { requires: { tags: { fire: 99 } }, grants: 'su_ultimate' }, nope: { desc: 'x' } },
    });
    expect(o.moves).toEqual({ sp_fireball: { damage: 300 } });
    expect(o.rules).toEqual({ fireball: { requires: { tags: { fire: 8 } } } });
  });

  it('和出厂一样的修改等于没改', () => {
    expect(cleanOverrides({ moves: { s_hp: { damage: MOVES.s_hp.damage } }, rules: { fireball: { desc: SKILL_RULES.find((r) => r.id === 'fireball')!.desc } } })).toEqual({ moves: {}, rules: {} });
    expect(overridesHash()).toBe('');
  });

  it('编辑器管不到或超出范围的出厂数值，没动就保持原样（只存改了的字段）', () => {
    const lim = LIMITS as Record<string, readonly [number, number]>;
    const keys = ['damage', 'recovery', 'push', 'hitstop', 'startup', 'active'] as const;
    const odd = Object.values(MOVES).find((m) => keys.some((k) => m[k] > lim[k][1])) ?? MOVES.su_ultimate;
    const edited = { ...structuredClone(odd), name: `${odd.name}改` };
    expect(diffMove(odd.id, edited)).toEqual({ name: `${odd.name}改` });
    expect({ ...previewMove(odd.id, edited), name: odd.name }).toEqual(odd);
  });

  it('嵌套字段只改编辑器管得到的子字段（陷阱的 trap / arm 保留）', () => {
    const trap = Object.values(MOVES).find((m) => m.projectile?.trap)!;
    expect(trap).toBeDefined();
    const edited = structuredClone(trap);
    edited.projectile!.w += 4;
    applyBuiltinOverrides({ moves: { [trap.id]: diffMove(trap.id, edited) }, rules: {} });
    expect(MOVES[trap.id].projectile!.trap).toBe(true);
    expect(MOVES[trap.id].projectile!.w).toBe(edited.projectile!.w);
  });

  it('改规则的解锁条件：配装立刻按新条件解锁；属性上限也能改', () => {
    expect(itemsBuild([item('shield_back')], []).guards).toEqual(['gc_repel']);
    applyBuiltinOverrides({ moves: {}, rules: { guard_cancel: { requires: { slotTags: { arms: ['metal'] } }, desc: '新说明' } } });
    expect(SKILL_RULES.find((r) => r.id === 'guard_cancel')!.desc).toBe('新说明');
    expect(itemsBuild([item('bracer_iron')], []).guards).toEqual(['gc_repel']);
    const o = cleanOverrides({ rules: { sword_chop: { requires: { ...SKILL_RULES.find((r) => r.id === 'sword_chop')!.requires, statsMax: { wgt: 50 } } } } });
    expect(o.rules.sword_chop.requires!.statsMax).toEqual({ wgt: 50 });
  });

  it('不怕部位破坏也能改：打开、关掉；和出厂一样就不存', () => {
    const o = cleanOverrides({ rules: { divekick: { unbreakable: true }, spinkick: { unbreakable: true } } });
    expect(o.rules).toEqual({ divekick: { unbreakable: true } });
    applyBuiltinOverrides({ moves: {}, rules: { divekick: { unbreakable: true }, spinkick: { unbreakable: false } } });
    expect(SKILL_RULES.find((r) => r.id === 'divekick')!.unbreakable).toBe(true);
    expect(SKILL_RULES.find((r) => r.id === 'spinkick')!.unbreakable).toBe(false);
    // 疾风靴打坏：鹰落踢留着、旋风腿丢了
    const b = itemsBuild([item('boots_wind'), item('hood_ninja'), item('wraps_wind')], []);
    const broken = brokenBuild(b.gear!, 1 << b.gear!.bound.indexOf('feet'))!;
    expect(broken.specials).toContain('sp_divekick');
    expect(broken.specials).not.toContain('sp_spinkick');
    applyBuiltinOverrides(null);
    expect(SKILL_RULES.find((r) => r.id === 'divekick')!.unbreakable).toBeUndefined();
    expect(SKILL_RULES.find((r) => r.id === 'spinkick')!.unbreakable).toBe(true);
  });

  it('停用的规则（回身踢）管理员可以重新启用；和出厂一样就不存', () => {
    expect(cleanOverrides({ rules: { backkick: { disabled: true } } }).rules).toEqual({});
    applyBuiltinOverrides({ moves: {}, rules: { backkick: { disabled: false } } });
    const wind = itemsBuild([item('hood_ninja'), item('cape_wind')], []);
    expect(wind.specials).toContain('sp_backkick');
    applyBuiltinOverrides(null);
    expect(itemsBuild([item('hood_ninja'), item('cape_wind')], []).specials).not.toContain('sp_backkick');
  });

  it('指纹：没有修改是空字符串，修改不同指纹不同', () => {
    expect(overridesHash()).toBe('');
    applyBuiltinOverrides({ moves: { s_hp: { damage: 91 } }, rules: {} });
    const a = overridesHash();
    applyBuiltinOverrides({ moves: { s_hp: { damage: 92 } }, rules: {} });
    expect(a).not.toBe('');
    expect(overridesHash()).not.toBe(a);
    expect(activeOverrides()).toEqual({ moves: { s_hp: { damage: 92 } }, rules: {} });
  });
});

describe('管理员', () => {
  it('名单在 admins.json：现在只有 taotao（不分大小写）', () => {
    expect(isAdminName('taotao')).toBe(true);
    expect(isAdminName('TaoTao')).toBe(true);
    expect(isAdminName('someone')).toBe(false);
    expect(isAdminName(null)).toBe(false);
  });
});

describe('服务器', () => {
  let base = '';
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ url: base, close } = await listenApi(createApi({ file: null, admins: ['Boss'] })));
  });
  afterAll(() => close());

  async function call(method: string, path: string, body?: unknown, token?: string) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  }

  it('只有管理员能改和还原，谁都能读', async () => {
    const boss = (await call('POST', '/api/register', { name: 'Boss', password: 'secret1' })).json.token;
    const pleb = (await call('POST', '/api/register', { name: 'pleb', password: 'secret1' })).json.token;
    expect((await call('PUT', '/api/overrides/move/s_hp', { patch: { damage: 95 } })).status).toBe(401);
    expect((await call('PUT', '/api/overrides/move/s_hp', { patch: { damage: 95 } }, pleb)).status).toBe(403);
    expect((await call('PUT', '/api/overrides/move/s_hp', { patch: { damage: 95 } }, boss)).status).toBe(200);
    expect((await call('PUT', '/api/overrides/rule/fireball', { patch: { desc: '改' } }, boss)).status).toBe(200);
    const got = await call('GET', '/api/overrides');
    expect(got.json.moves).toEqual({ s_hp: { damage: 95 } });
    expect(got.json.rules).toEqual({ fireball: { desc: '改' } });
    expect((await call('DELETE', '/api/overrides/move/s_hp', undefined, pleb)).status).toBe(403);
    expect((await call('DELETE', '/api/overrides/move/s_hp', undefined, boss)).status).toBe(200);
    expect((await call('GET', '/api/overrides')).json.moves).toEqual({});
    expect((await call('PUT', '/api/overrides/move/s_hp', { patch: 'x' }, boss)).status).toBe(400);
  });
});

describe('联机', () => {
  it('双方的全服修改不一样时不开打', async () => {
    const mk = (): Transport & { peer?: Transport } => ({
      onPeer: () => {},
      onMessage: () => {},
      onClose: () => {},
      send(m) {
        const p = this.peer!;
        queueMicrotask(() => p.onMessage(structuredClone(m)));
      },
      close() {},
    });
    const ta = mk();
    const tb = mk();
    ta.peer = tb;
    tb.peer = ta;
    const ends: string[] = [];
    const starts: unknown[] = [];
    const ev = { onStatus() {}, onStart: (s: unknown) => starts.push(s), onEnd: (r: string) => ends.push(r) };
    new Netplay(ta, [item('crown_flame')], 2, ev);
    applyBuiltinOverrides({ moves: { s_hp: { damage: 91 } }, rules: {} });
    tb.onPeer = () => {};
    ta.onPeer('host');
    // 对方带着另一份修改的指纹
    tb.send({ t: 'hello', v: (await import('../src/net/protocol')).PROTOCOL_VERSION, items: [], ov: '' });
    await new Promise((r) => setTimeout(r, 0));
    expect(starts).toHaveLength(0);
    expect(ends[0]).toContain('内置招式数据不一致');
  });
});
