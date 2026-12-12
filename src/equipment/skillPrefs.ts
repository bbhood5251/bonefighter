import { dataKey, noteLocalChange } from '../account/session';
import { cleanPrefs, type SkillPrefs } from '../logic/skills';

// 技能取舍（喜好 / 放弃，logic/skills.ts 的 SkillPrefs）：每位玩家一份，和站姿一样存浏览器、跟着账户同步，联机时交换。
// 只管玩家自己的角色：选了成套的预设角色、电脑和爬塔的敌人都不带。

const KEY = 'bf.skillprefs' as const;

export function loadPrefs(): [SkillPrefs, SkillPrefs] {
  try {
    const v = JSON.parse(localStorage.getItem(dataKey(KEY)) ?? 'null');
    if (Array.isArray(v) && v.length === 2) return [cleanPrefs(v[0]), cleanPrefs(v[1])];
  } catch {
    /* 用默认值 */
  }
  return [{}, {}];
}

export function savePrefs(p: readonly [SkillPrefs, SkillPrefs]): void {
  try {
    localStorage.setItem(dataKey(KEY), JSON.stringify([cleanPrefs(p[0]), cleanPrefs(p[1])]));
    noteLocalChange();
  } catch {
    /* 存不了就算了 */
  }
}

/** 把一条规则设成喜好 / 放弃 / 都不是（返回新的一份）。新设的喜好排最前面：同一个位置上几条都喜好时，最后点的那条赢 */
export function setPref(p: SkillPrefs, id: string, as: 'prefer' | 'ban' | null): SkillPrefs {
  const prefer = (p.prefer ?? []).filter((x) => x !== id);
  const ban = (p.ban ?? []).filter((x) => x !== id);
  if (as === 'prefer') prefer.unshift(id);
  if (as === 'ban') ban.push(id);
  return cleanPrefs({ prefer, ban });
}
