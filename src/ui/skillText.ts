import { EQUIP_SLOTS } from '../equipment/types';
import type { Stats } from '../logic/build';
import { MOVES, MOVE_TABLE, normalAt, type NormalSlot } from '../data/moves';
import type { SkillRule } from '../data/skills';
import type { Check } from '../logic/skills';
import { STANCES } from '../render/stances';

export const TAG_NAMES: Record<string, string> = {
  metal: '金属', heavy: '重型', wind: '风', cloth: '布', fire: '火', leather: '皮革',
  wings: '羽翼', blade: '利刃', fist: '拳套', claw: '爪', kick: '踢', blood: '血', shield: '盾', tech: '科技', jet: '喷射', cyborg: '义体', wheel: '轮', palm: '掌',
};

const STAT_NAMES: Record<keyof Stats, string> = { str: '力', agi: '敏', end: '耐', wgt: '重量', mag: '魔' };
const ARROWS: Record<string, string> = { '1': '↙', '2': '↓', '3': '↘', '4': '←', '6': '→', '7': '↖', '8': '↑', '9': '↗' };
const BUTTONS: Record<string, string> = { P: '拳', K: '脚', LP: '轻拳', HP: '重拳', LK: '轻脚', HK: '重脚' };

/** 标签的中文名；方案包的套装标签（set_<包 id>）显示成「本套装备」 */
export const tagName = (t: string) => TAG_NAMES[t] ?? (t.startsWith('set_') ? '本套装备' : t);

/** 小键盘记法 → 箭头，例如 236P → ↓↘→ + 拳（面朝右时） */
export function formatNotation(n: string | undefined): string {
  if (!n) return '';
  const m = /^(\D*?)\s*(\d+)([A-Z]*)$/.exec(n);
  if (!m) {
    // 衍生技：'裂爪突命中后 K' → 裂爪突命中后 + 脚
    const f = /^(.*?)\s+([A-Z]+)$/.exec(n);
    return f && BUTTONS[f[2]] ? `${f[1]} + ${BUTTONS[f[2]]}` : n;
  }
  const dirs = [...m[2]].map((d) => ARROWS[d] ?? d).join('');
  const pre = m[1] ? `${m[1]} ` : '';
  return m[3] ? `${pre}${dirs} + ${BUTTONS[m[3]] ?? m[3]}` : pre + dirs;
}

export function formatCheck(c: Check): string {
  switch (c.kind) {
    case 'tag':
      return `${tagName(c.tag)}标签 ×${c.need}（${c.have}）`;
    case 'slot': {
      const slot = EQUIP_SLOTS.find((s) => s.id === c.slot)?.name ?? c.slot;
      return `${slot}部带${c.tags.map(tagName).join('/')}`;
    }
    case 'stat':
      return `${STAT_NAMES[c.stat]} ≥ ${c.need}（${c.have}）`;
    case 'statMax':
      return `${STAT_NAMES[c.stat]} ≤ ${c.max}（${c.have}）`;
    case 'stance':
      return `站姿：${c.stances.map((id) => STANCES.find((s) => s.id === id)?.name ?? id).join('/')}`;
  }
}

const STANCE_NAMES: Record<string, string> = { stand: '站', crouch: '蹲', air: '空中' };

/** 'crouch.LP' → 蹲 + 轻拳 */
export function formatSlot(slot: NormalSlot): string {
  const [st, b] = slot.split('.');
  return `${STANCE_NAMES[st]} + ${BUTTONS[b]}`;
}

/** 技能的出招方式，用于配装面板和出招表 */
export function ruleHow(rule: SkillRule): string {
  if (rule.kind === 'normal' && rule.replaces) {
    return `${formatSlot(rule.replaces)}（替换${MOVES[normalAt(MOVE_TABLE, rule.replaces)].name}）`;
  }
  if (rule.kind === 'modifier' && rule.modify) {
    const m = rule.modify;
    const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
    const parts = [
      m.reach ? `距离${sign(m.reach)}` : '',
      m.startup ? `发生${sign(m.startup)}帧` : '',
      m.recovery ? `收招${sign(m.recovery)}帧` : '',
      m.damage ? `伤害${sign(m.damage)}` : '',
    ].filter(Boolean);
    const what = [...m.targets.map(formatSlot), ...(m.moves ?? []).map((id) => MOVES[id]?.name ?? id)];
    return `${what.join('、')}：${parts.join(' ')}`;
  }
  if (rule.kind === 'passive') return rule.notation ? `被动 · ${formatNotation(rule.notation)}` : '被动';
  const m = rule.move ?? (rule.grants ? MOVES[rule.grants] : undefined);
  if (m?.super) return `${formatNotation(rule.notation)} · ${m.super} 格能量`;
  if (m?.cost) return `${formatNotation(rule.notation)} · ${m.cost >= 1000 ? `${m.cost / 1000} 格` : '半格'}能量${m.charge ? ' · 可蓄力' : ''}`;
  if (m?.guardCancel) return `${formatNotation(rule.notation)} · ${m.guardCancel >= 1000 ? `${m.guardCancel / 1000} 格` : '半格'}能量`;
  return formatNotation(rule.notation);
}
