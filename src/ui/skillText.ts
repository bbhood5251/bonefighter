import { EQUIP_SLOTS } from '../equipment/types';
import type { Stats } from '../logic/build';
import { MOVES, MOVE_TABLE, normalAt, type NormalSlot } from '../data/moves';
import type { SkillRule } from '../data/skills';
import type { Check } from '../logic/skills';
import { STANCES } from '../render/stances';
import { localizeMap, tr } from '../i18n/lang';

export const TAG_NAMES: Record<string, string> = localizeMap<string>(
  {
    metal: '金属', heavy: '重型', wind: '风', cloth: '布', fire: '火', leather: '皮革',
    wings: '羽翼', blade: '利刃', fist: '拳套', claw: '爪', kick: '踢', blood: '血', shield: '盾', tech: '科技', jet: '喷射', cyborg: '义体', wheel: '轮', palm: '掌', gun: '炮', thunder: '雷', hunyuan: '混元', mech: '机甲', barrier: '护盾核心', emp: '脉冲核心', pod: '导弹舱', drone: '浮游炮舱',
  },
  {
    metal: 'Metal', heavy: 'Heavy', wind: 'Wind', cloth: 'Cloth', fire: 'Fire', leather: 'Leather',
    wings: 'Wings', blade: 'Blade', fist: 'Fist', claw: 'Claw', kick: 'Kick', blood: 'Blood', shield: 'Shield', tech: 'Tech', jet: 'Jet', cyborg: 'Cyborg', wheel: 'Wheel', palm: 'Palm', gun: 'Gun', thunder: 'Thunder', hunyuan: 'Hunyuan', mech: 'Mech', barrier: 'Shield Core', emp: 'Pulse Core', pod: 'Missile Pod', drone: 'Drone Bay',
  },
);

const STAT_NAMES: Record<keyof Stats, string> = localizeMap<keyof Stats>(
  { str: '力', agi: '敏', end: '耐', wgt: '重量', mag: '魔', tech: '科技属性' },
  { str: 'STR', agi: 'AGI', end: 'END', wgt: 'Weight', mag: 'MAG', tech: 'TECH' },
);
const ARROWS: Record<string, string> = { '1': '↙', '2': '↓', '3': '↘', '4': '←', '6': '→', '7': '↖', '8': '↑', '9': '↗' };
const BUTTONS: Record<string, string> = localizeMap<string>(
  { P: '拳', K: '脚', LP: '轻拳', HP: '重拳', LK: '轻脚', HK: '重脚' },
  { P: 'P', K: 'K', LP: 'LP', HP: 'HP', LK: 'LK', HK: 'HK' },
);

/** 标签的中文名；方案包的套装标签（set_<包 id>）显示成「本套装备」 */
export const tagName = (t: string) => TAG_NAMES[t] ?? (t.startsWith('set_') ? tr('本套装备', 'this set') : t);

/** 小键盘记法 → 箭头，例如 236P → ↓↘→ + 拳（面朝右时） */
export function formatNotation(n: string | undefined): string {
  if (!n) return '';
  const m = /^(\D*?)\s*(\d+)([A-Z]*)$/.exec(n);
  if (!m) {
    // 衍生技：'一式命中后 K' → 一式命中后 + 脚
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
      return tr(`${tagName(c.tag)}标签 ×${c.need}（${c.have}）`, `${tagName(c.tag)} tag ×${c.need} (${c.have})`);
    case 'slot': {
      const slot = EQUIP_SLOTS.find((s) => s.id === c.slot)?.name ?? c.slot;
      const tags = c.tags.map(tagName).join('/');
      return tr(`${slot}部带${tags}`, `${tags} on ${slot}`);
    }
    case 'stat':
      return tr(`${STAT_NAMES[c.stat]} ≥ ${c.need}（${c.have}）`, `${STAT_NAMES[c.stat]} ≥ ${c.need} (${c.have})`);
    case 'statMax':
      return tr(`${STAT_NAMES[c.stat]} ≤ ${c.max}（${c.have}）`, `${STAT_NAMES[c.stat]} ≤ ${c.max} (${c.have})`);
    case 'stance': {
      const names = c.stances.map((id) => STANCES.find((s) => s.id === id)?.name ?? id).join('/');
      return tr(`站姿：${names}`, `Stance: ${names}`);
    }
    case 'ban':
      return tr('已放弃', 'Abandoned');
  }
}

const STANCE_NAMES: Record<string, string> = localizeMap<string>(
  { stand: '站', crouch: '蹲', air: '空中' },
  { stand: 'Standing', crouch: 'Crouching', air: 'Air' },
);

/** 'crouch.LP' → 蹲 + 轻拳（英文：Crouching LP） */
export function formatSlot(slot: NormalSlot): string {
  const [st, b] = slot.split('.');
  return tr(`${STANCE_NAMES[st]} + ${BUTTONS[b]}`, `${STANCE_NAMES[st]} ${BUTTONS[b]}`);
}

/** 能量：1000 = 一格。英文：half a bar / 1 bar / 2 bars */
const meter = (v: number) =>
  tr(v >= 1000 ? `${v / 1000} 格能量` : '半格能量', v >= 1000 ? `${v / 1000} bar${v > 1000 ? 's' : ''} of Meter` : 'half a bar of Meter');

/** 出招表里的技能分类：必杀（含衍生技）、超必杀、特殊技（方向 + 按键，含替换的普通技）、被动（含数值修正） */
export type SkillCategory = 'special' | 'super' | 'command' | 'passive';

export const SKILL_CATEGORIES: readonly { id: SkillCategory; name: string }[] = [
  { id: 'special', name: tr('必杀', 'Specials') },
  { id: 'super', name: tr('超必杀', 'Supers') },
  { id: 'command', name: tr('特殊技', 'Command Normals') },
  { id: 'passive', name: tr('被动', 'Passives') },
];

export function skillCategory(rule: SkillRule): SkillCategory {
  if (rule.kind === 'passive' || rule.kind === 'modifier') return 'passive';
  if (rule.kind === 'normal') return 'command';
  const m = rule.move ?? (rule.grants ? MOVES[rule.grants] : undefined);
  if (m?.super) return 'super';
  return m?.command ? 'command' : 'special';
}

/** 技能的出招方式，用于配装面板和出招表 */
export function ruleHow(rule: SkillRule): string {
  let how = ruleHowBase(rule);
  // 破体：伤害按对手最大血量放大（法术克制重甲）
  const m = rule.kind === 'move' ? (rule.move ?? (rule.grants ? MOVES[rule.grants] : undefined)) : undefined;
  if (m?.hpScale) how = `${how} · ${tr('破体', 'Sunder')}`;
  return rule.unbreakable && rule.requires.slotTags ? `${how} · ${tr('不怕部位破坏', 'Survives Gear Break')}` : how;
}

function ruleHowBase(rule: SkillRule): string {
  if (rule.kind === 'normal' && rule.replaces) {
    const old = MOVES[normalAt(MOVE_TABLE, rule.replaces)].name;
    return tr(`${formatSlot(rule.replaces)}（替换${old}）`, `${formatSlot(rule.replaces)} (replaces ${old})`);
  }
  if (rule.kind === 'modifier' && rule.modify) {
    const m = rule.modify;
    const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
    const parts = [
      m.reach ? tr(`距离${sign(m.reach)}`, `Range ${sign(m.reach)}`) : '',
      m.startup ? tr(`发生${sign(m.startup)}帧`, `Startup ${sign(m.startup)}f`) : '',
      m.recovery ? tr(`收招${sign(m.recovery)}帧`, `Recovery ${sign(m.recovery)}f`) : '',
      m.damage ? tr(`伤害${sign(m.damage)}`, `Damage ${sign(m.damage)}`) : '',
    ].filter(Boolean);
    const what = [...m.targets.map(formatSlot), ...(m.moves ?? []).map((id) => MOVES[id]?.name ?? id)];
    return tr(`${what.join('、')}：${parts.join(' ')}`, `${what.join(', ')}: ${parts.join(' ')}`);
  }
  if (rule.kind === 'passive') return rule.notation ? `${tr('被动', 'Passive')} · ${formatNotation(rule.notation)}` : tr('被动', 'Passive');
  const m = rule.move ?? (rule.grants ? MOVES[rule.grants] : undefined);
  if (m?.super) return tr(`${formatNotation(rule.notation)} · ${m.super} 格能量`, `${formatNotation(rule.notation)} · ${m.super} bar${m.super > 1 ? 's' : ''} of Meter`);
  if (m?.cost) return `${formatNotation(rule.notation)} · ${meter(m.cost)}${m.charge ? tr(' · 可蓄力', ' · Chargeable') : ''}`;
  if (m?.guardCancel) return `${formatNotation(rule.notation)} · ${meter(m.guardCancel)}`;
  return formatNotation(rule.notation);
}
