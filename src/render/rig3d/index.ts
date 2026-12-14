import type { EquipView } from '../../equipment/types';
import { fighterBackend, registerFighterBackend, type FighterBackend } from '../fighterView';
import { headModeled } from './layout';

// 3D 人物画法的入口：页面启动时调一次 installFighter3d()。
// 这里只登记一个很小的「占位」画法；真正的实现（./backend.ts，连同 three.js）等到第一次遇到能用 3D 画的角色才下载，
// 所以没有 3D 角色的玩家不会多下载任何东西。下载完之前、下载失败，这个角色都照常用 2D 画。

let real: FighterBackend | null = null;
let loading = false;
let failed = false;

function fetchBackend(): void {
  if (loading || real || failed) return;
  loading = true;
  import('./backend')
    .then((m) => {
      real = m.createBackend();
    })
    .catch((e) => {
      // 下载不到、设备不支持 WebGL：一直用 2D
      failed = true;
      console.warn('[rig3d] 3D backend unavailable, staying 2D', e);
    });
}

const stub: FighterBackend = {
  id: 'three',
  ready(equip, opts) {
    if (real) return real.ready(equip, opts);
    // 进来的 equip 已经保证每个部件都带模型；头不是模型的（含什么都没穿的）第一版不用 3D，不用为它下载
    if (headModeled(equip)) fetchBackend();
    return false;
  },
  draw(ctx, sk, pal, equip, opts) {
    if (!real) throw new Error('rig3d: backend not loaded');
    real.draw(ctx, sk, pal, equip, opts);
  },
  prepare(equip: EquipView | null, opts) {
    if (real) real.prepare?.(equip, opts);
    else if (headModeled(equip)) fetchBackend();
  },
};

/** 登记 3D 人物画法（重复调没关系） */
export function installFighter3d(): void {
  if (fighterBackend() !== stub) registerFighterBackend(stub);
}

/** 调试 / 量耗时用：真正的 3D 画法（还没下载完 = null） */
export function loadedBackend(): FighterBackend | null {
  return real;
}
