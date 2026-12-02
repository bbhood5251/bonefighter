import { type CustomMove, sanitizeCustomMove } from '../data/customMoves';
import { BUILTIN_ITEMS } from '../data/equipment';
import {
  getCustomItems,
  getCustomMoves,
  loadLoadouts,
  loadoutItems,
  sanitizeRemoteItems,
  saveCustomItem,
  saveCustomMove,
  saveLoadouts,
  usedCustomMoves,
} from '../equipment/registry';
import type { EquipItem, Loadout } from '../equipment/types';
import { api } from './api';
import { dataKey, noteLocalChange } from './session';
import { tr } from '../i18n/lang';

// 分享：把一件装备 / 一个招式 / 一整套配装（连同用到的自定义装备和招式）存到服务器，换一个 6 位分享码。
// 别人凭分享码（或分享链接 index.html?share=CODE）导入到自己的库里。导入时和联机一样做安全检查：
// 图片只允许内置路径或内嵌 data URL，招式数值夹在编辑器允许的范围内。

export type ShareKind = 'item' | 'move' | 'kit';

export interface KitPayload {
  loadout: Loadout;
  stance?: string;
  items: EquipItem[];
  moves: CustomMove[];
}

export type SharePayload = { item: EquipItem } | { move: CustomMove } | KitPayload;

export interface Share {
  code: string;
  kind: ShareKind;
  title: string;
  owner: string;
  created: number;
  views: number;
  payload: SharePayload;
}

export type ShareMeta = Omit<Share, 'payload'>;

export const KIND_NAMES: Record<ShareKind, string> = { item: tr('装备', 'Gear'), move: tr('招式', 'Move'), kit: tr('整套配装', 'Loadout') };

export function itemPayload(item: EquipItem): SharePayload {
  const { custom: _c, ...rest } = item;
  return { item: rest as EquipItem };
}

export function movePayload(move: CustomMove): SharePayload {
  return { move };
}

/** 一套配装：只带上用到的自定义装备和真正生效的自定义招式 */
export function kitPayload(loadout: Loadout, stance?: string): KitPayload {
  const items = loadoutItems(loadout);
  return {
    loadout: { ...loadout },
    ...(stance ? { stance } : {}),
    items: items.filter((it) => it.custom).map((it) => itemPayload(it) as { item: EquipItem }).map((p) => p.item),
    moves: usedCustomMoves(items),
  };
}

export async function createShare(kind: ShareKind, title: string, payload: SharePayload): Promise<string> {
  return (await api<{ code: string }>('POST', '/api/shares', { kind, title, payload })).code;
}

export async function fetchShare(code: string): Promise<Share> {
  return api<Share>('GET', `/api/shares/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export async function myShares(): Promise<ShareMeta[]> {
  return (await api<{ shares: ShareMeta[] }>('GET', '/api/shares')).shares;
}

export async function deleteShare(code: string): Promise<void> {
  await api('DELETE', `/api/shares/${encodeURIComponent(code)}`);
}

/** 分享链接：打开主菜单并弹出导入框 */
export function shareUrl(code: string): string {
  return new URL(`./index.html?share=${code}`, location.href).href;
}

const rand = () => Math.random().toString(36).slice(2, 8);

/** 去掉 id 后比较内容（同一份分享导入两次不重复存） */
const body = (x: object) => {
  const { id: _id, custom: _c, ...rest } = x as { id: string; custom?: boolean };
  return JSON.stringify(rest);
};

/** 存一件导入的装备，返回它在本机的版本（已有内容一样的就直接用；id 撞了换新的） */
function importItem(raw: unknown): EquipItem | null {
  const it = sanitizeRemoteItems([raw])[0];
  if (!it || !it.parts.length) return null;
  const mine = getCustomItems();
  const dup = mine.find((x) => body(x) === body(it));
  if (dup) return dup;
  const taken = mine.some((x) => x.id === it.id);
  const id = it.id.startsWith('custom_') && !taken ? it.id : `custom_${Date.now().toString(36)}_${rand()}`;
  const saved = { ...it, id, custom: true };
  saveCustomItem(saved);
  return saved;
}

function importMove(raw: unknown): CustomMove | null {
  const c = sanitizeCustomMove(raw);
  if (!c) return null;
  const mine = getCustomMoves();
  // 招式里 move.id 跟着外层 id 走，比较时一起去掉
  const key = (m: CustomMove) => body({ ...m, move: { ...m.move, id: '' } });
  const dup = mine.find((x) => key(x) === key(c));
  if (dup) return dup;
  const out = mine.some((x) => x.id === c.id) ? (sanitizeCustomMove({ ...c, id: `cm_${Date.now().toString(36)}_${rand()}` }) ?? c) : c;
  saveCustomMove(out);
  return out;
}

export interface ImportResult {
  items: EquipItem[];
  moves: CustomMove[];
  /** 整套配装：已设为 P1 的配装 */
  loadout?: Loadout;
}

export function importShare(share: Share): ImportResult {
  const p = share.payload as Partial<KitPayload & { item: unknown; move: unknown }>;
  if (share.kind === 'item') {
    const it = importItem(p.item);
    if (!it) throw new Error(tr('这件装备的数据无效', 'This gear data is invalid'));
    return { items: [it], moves: [] };
  }
  if (share.kind === 'move') {
    const m = importMove(p.move);
    if (!m) throw new Error(tr('这个招式的数据无效', 'This move data is invalid'));
    return { items: [], moves: [m] };
  }
  // 整套：先存自定义装备，按新 id 改写配装；内置装备原样引用
  const idMap = new Map<string, string>();
  const items: EquipItem[] = [];
  for (const raw of Array.isArray(p.items) ? p.items.slice(0, 8) : []) {
    const it = importItem(raw);
    if (!it) continue;
    idMap.set(String((raw as EquipItem).id), it.id);
    items.push(it);
  }
  const moves = (Array.isArray(p.moves) ? p.moves.slice(0, 16) : []).map(importMove).filter((m): m is CustomMove => !!m);
  const loadout: Loadout = {};
  const valid = new Set([...BUILTIN_ITEMS.map((b) => b.id), ...items.map((i) => i.id)]);
  for (const [slot, id] of Object.entries(p.loadout ?? {})) {
    const mapped = idMap.get(String(id)) ?? String(id);
    if (valid.has(mapped)) loadout[slot as keyof Loadout] = mapped;
  }
  const lo = loadLoadouts();
  saveLoadouts([loadout, lo[1]]);
  if (typeof p.stance === 'string') {
    try {
      const key = dataKey('bf.stances');
      const st = JSON.parse(localStorage.getItem(key) ?? 'null');
      const pair = Array.isArray(st) && st.length === 2 ? st : [p.stance, p.stance];
      pair[0] = p.stance.slice(0, 32);
      localStorage.setItem(key, JSON.stringify(pair));
      noteLocalChange();
    } catch {
      /* 站姿存不了就算了，配装本身已经导入 */
    }
  }
  return { items, moves, loadout };
}

/** 分享内容的一句话摘要（导入前预览） */
export function describeShare(s: Share): string {
  const p = s.payload as Partial<KitPayload & { item: EquipItem; move: CustomMove }>;
  if (s.kind === 'item' && p.item) {
    const st = p.item.stats ?? { str: 0, agi: 0, end: 0, wgt: 0 };
    return tr(
      `部位 ${p.item.slot} · 力 ${st.str} 敏 ${st.agi} 耐 ${st.end} 重 ${st.wgt}${st.mag ? ` 魔 ${st.mag}` : ''}${st.tech ? ` 科 ${st.tech}` : ''} · 标签 ${(p.item.tags ?? []).join(' ') || '无'}`,
      `Slot ${p.item.slot} · STR ${st.str} AGI ${st.agi} END ${st.end} WT ${st.wgt}${st.mag ? ` MAG ${st.mag}` : ''}${st.tech ? ` TECH ${st.tech}` : ''} · Tags ${(p.item.tags ?? []).join(' ') || 'none'}`,
    );
  }
  if (s.kind === 'move' && p.move) return tr(`招式「${p.move.move?.name ?? ''}」`, `Move "${p.move.move?.name ?? ''}"`);
  const n = Object.keys(p.loadout ?? {}).length;
  return tr(
    `${n} 件装备（其中自定义装备 ${p.items?.length ?? 0} 件，自定义招式 ${p.moves?.length ?? 0} 个）；导入后设为 P1 的配装`,
    `${n} gear (${p.items?.length ?? 0} custom gear, ${p.moves?.length ?? 0} custom moves); becomes P1's loadout once imported`,
  );
}
