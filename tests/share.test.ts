import { beforeEach, describe, expect, it } from 'vitest';
import { setSession } from '../src/account/session';
import { type Share, importShare, kitPayload } from '../src/account/share';
import { getCustomItems, getCustomMoves, loadLoadouts, saveCustomItem } from '../src/equipment/registry';
import { STARTER_LOADOUT } from '../src/equipment/inventory';
import type { EquipItem } from '../src/equipment/types';

// 分享的导入：在 Node 里用一个内存版 localStorage。

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const myItem = (id: string, name = '霓虹拳套'): EquipItem => ({
  id,
  name,
  slot: 'hands',
  stats: { str: 4, agi: 1, end: 0, wgt: 2 },
  tags: ['fire', 'fist'],
  parts: [{ slot: 'hand_R', image: PNG, pivot: [4, 4], offset: [0, 0], rotation: 0, scale: 1, layer: 'over', symmetric: true }],
  custom: true,
});

const share = (kind: Share['kind'], payload: unknown): Share =>
  ({ code: 'ABC234', kind, title: 't', owner: 'x', created: 0, views: 0, payload }) as Share;

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
  setSession(null);
});

describe('导入分享', () => {
  it('整套配装：自定义装备带过来，设为 P1，内置装备照常引用', () => {
    saveCustomItem(myItem('custom_a'));
    const payload = kitPayload({ hands: 'custom_a', head: 'helm_iron' }, 'karate');
    expect(payload.items.map((i) => i.id)).toEqual(['custom_a']);

    // 换一个空的设备导入
    (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
    const r = importShare(share('kit', payload));
    expect(r.items).toHaveLength(1);
    expect(getCustomItems().map((i) => i.name)).toEqual(['霓虹拳套']);
    // 存下来的是分享来的那套；没拥有的内置装备（铁头盔）穿的时候换回初始装备（equipment/inventory.ts）
    expect(loadLoadouts(true)[0]).toEqual({ hands: r.items[0].id, head: 'helm_iron' });
    expect(loadLoadouts()[0]).toEqual({ hands: r.items[0].id, head: STARTER_LOADOUT.head });
  });

  it('同 id 但内容不同的装备不会被覆盖，而是另存一份', () => {
    saveCustomItem(myItem('custom_a', '我自己的'));
    const r = importShare(share('item', { item: myItem('custom_a', '别人的') }));
    expect(r.items[0].id).not.toBe('custom_a');
    expect(getCustomItems().map((i) => i.name).sort()).toEqual(['别人的', '我自己的']);
    // 再导入一次一模一样的：不重复存
    importShare(share('item', { item: myItem('custom_a', '别人的') }));
    expect(getCustomItems()).toHaveLength(2);
  });

  it('外部图片地址被过滤掉；没有可用部件的装备拒绝导入', () => {
    const bad = myItem('custom_b');
    bad.parts[0].image = 'https://evil.example/x.png';
    expect(() => importShare(share('item', { item: bad }))).toThrow();
    expect(getCustomItems()).toHaveLength(0);
  });

  it('招式：数据无效时报错，有效时存进招式库', () => {
    expect(() => importShare(share('move', { move: { id: 'nope' } }))).toThrow();
    const r = importShare(share('move', { move: { id: 'cm_test', move: { name: '测试招' }, bind: { kind: 'slot', slot: 'stand.HP' } } }));
    expect(r.moves).toHaveLength(1);
    expect(getCustomMoves().map((c) => c.move.name)).toEqual(['测试招']);
  });

  it('登录后存到这个账户自己的键下，游客数据不受影响', () => {
    setSession({ name: 'Alice', token: 't' });
    importShare(share('item', { item: myItem('custom_z') }));
    expect(getCustomItems()).toHaveLength(1);
    expect(localStorage.getItem('bf.u.alice.customItems')).not.toBeNull();
    expect(localStorage.getItem('bf.customItems')).toBeNull();
    setSession(null);
    expect(getCustomItems()).toHaveLength(0);
  });
});
