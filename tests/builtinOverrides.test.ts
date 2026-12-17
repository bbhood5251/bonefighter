import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error 服务器是纯 JS 模块
import { createApi, listenApi } from '../server/api.mjs';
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

  it('不怕部位破坏也能改：打开；和出厂一样就不存', () => {
    // 出厂没有哪条规则不怕破坏：关着的再写一遍「关」不存
    const o = cleanOverrides({ rules: { divekick: { unbreakable: true }, slide: { unbreakable: false } } });
    expect(o.rules).toEqual({ divekick: { unbreakable: true } });
    const feetBroken = () => {
      const b = itemsBuild([item('boots_wind'), item('hood_ninja'), item('wraps_wind')], []);
      return brokenBuild(b.gear!, 1 << b.gear!.bound.indexOf('feet'))!;
    };
    // 疾风靴打坏：鹰落踢本来会丢
    expect(feetBroken().specials).not.toContain('sp_divekick');
    applyBuiltinOverrides({ moves: {}, rules: { divekick: { unbreakable: true } } });
    expect(SKILL_RULES.find((r) => r.id === 'divekick')!.unbreakable).toBe(true);
    expect(feetBroken().specials).toContain('sp_divekick');
    applyBuiltinOverrides(null);
    expect(SKILL_RULES.find((r) => r.id === 'divekick')!.unbreakable).toBeUndefined();
    expect(feetBroken().specials).not.toContain('sp_divekick');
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
  it('名单不在仓库里：客户端只看服务器在登录信息里给的 admin，/api/me 变了跟着改', async () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> }).localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, String(v)),
      removeItem: (k) => void store.delete(k),
    };
    const { isAdmin } = await import('../src/account/admin');
    const { noteAdmin, setSession } = await import('../src/account/session');
    expect(isAdmin()).toBe(false);
    setSession({ name: 'someone', token: 't' });
    expect(isAdmin()).toBe(false);
    noteAdmin('someone', true);
    expect(isAdmin()).toBe(true);
    noteAdmin('other', false);
    expect(isAdmin()).toBe(true);
    noteAdmin('someone', false);
    expect(isAdmin()).toBe(false);
    setSession(null);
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

  it('对手的舞台：管理员定、谁都能读、删掉就还原', async () => {
    const boss = (await call('POST', '/api/login', { name: 'Boss', password: 'secret1' })).json.token;
    const pleb = (await call('POST', '/api/login', { name: 'pleb', password: 'secret1' })).json.token;
    expect((await call('PUT', '/api/overrides/kit/colossus', { patch: { stage: 'neon' } }, pleb)).status).toBe(403);
    expect((await call('PUT', '/api/overrides/kit/colossus', { patch: { stage: 'neon' } }, boss)).status).toBe(200);
    expect((await call('GET', '/api/overrides')).json.kits).toEqual({ colossus: { stage: 'neon' } });
    expect((await call('DELETE', '/api/overrides/kit/colossus', undefined, boss)).status).toBe(200);
    expect((await call('GET', '/api/overrides')).json.kits).toEqual({});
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
