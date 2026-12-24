// 解说员的台词：每个角色（成套配装，data/kits.ts）一段特性说明 + 若干条「关键连招」。
//
// - 特性：选人时念。没有专门文案的角色（新加的、「我的配装」）用 DEFAULT_TRAIT。
// - 连招：对局里隔一阵随机念一条。文案里用 {技能 id} 引用技能（data/skills.ts 的规则 id）：
//     {bonekick}   → 技能名
//     {bonekick+}  → 技能名 + 出招指令
//   名字和指令都从技能表里现取（跟着语言走），所以文案不会和招式对不上；
//   一条连招引用的技能只要有一个这一局没解锁（配装没凑齐、被替换掉），这条就不念。
// - 场景解说（SCENES）：对局里出了特定的事（某个角色打出 5 连击……）马上喊一句，会打断正在念的连招。
//   加一条新的只要往 SCENES 里加一项；现有的条件不够用就给 SceneWhen 加字段、在 sceneMatches 里判断。
// - 文案都是 [中文, English] 一对，两种语言挨着写。

export type Line = readonly [zh: string, en: string];

export interface KitCommentary {
  /** 选人时的特性说明 */
  trait?: Line;
  /** 对局里的关键连招 */
  combos: readonly Line[];
}

export const DEFAULT_TRAIT: Line = ['这名选手目前还深藏不漏。', 'This fighter is still keeping their secrets.'];

export const COMMENTARY: Readonly<Record<string, KitCommentary>> = {
  flame: {
    trait: ['拳脚刚猛，骨头踢后进行追击。', 'Fierce fists and feet; follow up after a Bone Kick.'],
    combos: [
      ['{bonekick+} 打中把人踢上天，落地马上用 {uppercut+} 追击。', 'Land {bonekick+} to launch them, then chase with {uppercut+} the moment you touch down.'],
      ['站重拳 → {palm+} → {uppercut}，拳脚连成一串。', 'Standing HP → {palm+} → {uppercut}: one string of fists.'],
      ['对手爱放飞行道具？{mawashi+} 吸下来，还他一团更大的。', 'Projectile spam? Absorb it with {mawashi+} and send back a bigger one.'],
    ],
  },
  ninja: {
    trait: ['空中可以连续攻击，也善于空中偷袭背部。', 'Chains attacks in mid-air, and loves an aerial strike to the back.'],
    combos: [
      ['{air_dance}：一次跳跃里 跳轻拳 → 跳轻脚 → 跳重拳 → {shuriken_air+}，一口气打完。', '{air_dance}: in one jump, jumping LP → LK → HP → {shuriken_air+}.'],
      ['跳过对手头顶，{backstab+} 回身偷袭背后，落地接着打。', 'Jump over their head, turn with {backstab+} and keep the pressure on as you land.'],
      ['{st_ninja_lk} 能直接接 {st_ninja_hk}，踢腿都比别人快一帧。', '{st_ninja_lk} links straight into {st_ninja_hk}; every kick is a frame faster.'],
      ['空中 {divekick+} 急坠，打乱对手的对空时机。', 'Drop in with {divekick+} to throw off their anti-air timing.'],
    ],
  },
  juggernaut: {
    trait: ['攻击大开大合，善用压制技能。', 'Big, sweeping attacks; make good use of Suppression.'],
    combos: [
      ['跳起来 {suppress+} 往下劈，落地的冲击波把人崩起来，再追一套。', 'Jump and bring {suppress+} down: the shockwave pops them up for a follow-up.'],
      ['{overhead+} 把人挑上天，落下来之前追打。', '{overhead+} launches them; hit again before they land.'],
      ['对手防得严？{suplex+} 抓过去，防御挡不住。', "Turtling opponent? {suplex+} can't be blocked."],
      ['{wentian+} 对空，刺中直接把人甩到身后。', 'Anti-air with {wentian+}: a clean hit flings them behind you.'],
    ],
  },
  bulwark: {
    trait: ['盾牌冲锋多变灵活，投技可追加攻击。', 'Shield Charge keeps them guessing; throws lead into a follow-up.'],
    combos: [
      ['{shield_charge+} 冲起来半秒后：↓ + 脚 出 {shield_slide}（下段），↑ + 拳 出 {shield_leap}（中段），让对手猜。', 'Half a second into {shield_charge+}: ↓ + K for {shield_slide} (low) or ↑ + P for {shield_leap} (overhead). Make them guess.'],
      ['投技或 {suplex+} 把人摔倒后，马上 ↓ + 拳 追加 {crush}。', 'After a throw or {suplex+} knocks them down, press ↓ + P right away for {crush}.'],
      ['被压着打？用盾防住后 → + 重拳 放 {guard_cancel}，把对手撞开（半格能量）。', 'Under pressure? Block with the shield, then → + HP for {guard_cancel} to knock them away (half a bar).'],
    ],
  },
  power: {
    trait: ['搭配技能丰富，兼顾大部分场景，但小心装备被破坏。', 'A rich toolkit that covers most situations, but watch out for Gear Break.'],
    combos: [
      ['{jet_jump}：空中 →→ 向前冲刺，冲刺途中直接出空中攻击压上去。', '{jet_jump}: tap →→ in the air to dash forward and attack mid-dash.'],
      ['{overhead+} 挑空后追打；离得远就用 {shoulder_cannon+} 压过去。', 'Launch with {overhead+} and follow up; from range, lean on {shoulder_cannon+}.'],
      ['装备快被打坏了？{overload+} 全开 20 秒，结束时每个部位修回 20% 耐久（1 格能量）。', 'Gear about to break? {overload+} runs for 20 seconds and repairs 20% Durability on every part when it ends (1 bar).'],
      ['{wrist_cannon}：站重拳带一截拳风，一拳打两段。', '{wrist_cannon}: standing HP fires a blast of wind, two hits in one punch.'],
    ],
  },
  waltz: {
    trait: ['攻击灵活多变，空旋刃追击，地旋刃兼顾回避。', 'Flexible, shifting offense: chase with Air Blade Spin, and Ground Blade Flip doubles as an evade.'],
    combos: [
      ['{wheelrush+} 打中后再按脚接 {wheelspin}，把人挑上天，跳起来 {spinball+} 追击。', 'Hit with {wheelrush+}, press K again for {wheelspin} to launch, then jump and chase with {spinball+}.'],
      ['{flipblade+} 后翻带短暂无敌：对空、回避一招搞定。', '{flipblade+} backflips with brief invincibility: anti-air and evade in one move.'],
      ['{afterimage+} 从对手身边滑过去，绕到背后再打。', 'Slip past with {afterimage+} and attack from behind.'],
      ['{readpalm+} 读招：架势里被打中就卸开，还一记震掌击倒。', 'Read them with {readpalm+}: get hit during the stance and you counter with a knockdown.'],
    ],
  },
  blood: {
    trait: ['攻击不但恢复体力，空中的扑袭更让人防不胜防。', 'Attacks restore Health, and the aerial pounce is all but impossible to guard against.'],
    combos: [
      ['{clawrush+} 打中后按脚接 {claw_chase}，再按拳接 {claw_rend}，三段收尾。', 'Hit with {clawrush+}, press K for {claw_chase}, then P for {claw_rend}: a three-part finish.'],
      ['跳到高处 {pounce+}，打中会落到对手背后，正好接着打。', 'From a full jump, {pounce+} lands you behind them, ready to keep going.'],
    ],
  },
  exorcist: {
    trait: ['攻击距离优势，觉醒后轻攻击音速剑搭配降低能量消耗，让对手无处可逃。', 'Wins on reach; once awakened, sonic-sword jabs and cheaper Meter costs leave no escape.'],
    combos: [
      ['{oath+} 觉醒 20 秒：站轻拳变成能连点的高速剑，{wave_sword}、{sword_thrust} 都不花能量。', '{oath+} awakens for 20 seconds: standing LP becomes a rapid sword jab, and {wave_sword} and {sword_thrust} cost no Meter.'],
      ['{wave_sword+} 打中把人挑起来、还往自己这边带，冲上去追打。', '{wave_sword+} pops them up and pulls them toward you: run in and follow up.'],
      ['{sword_thrust+} 命中挑空，收招后对手还在空中，接着追。按住拳蓄满 2 秒，这一突防不住。', '{sword_thrust+} launches, and they are still airborne when you recover. Hold P for 2 seconds and it becomes unblockable.'],
    ],
  },
  crimson: {
    trait: ['鬼魅灵动，各种远程攻击，近战也有脱身之法。', 'Ghostly and nimble, with ranged attacks of every kind and a way out when things get close.'],
    combos: [
      ['{fireball+} 还在场上时也能放 {flamepillar+}，两路火力一起压。', '{flamepillar+} works even while {fireball+} is still on screen: pressure from two angles.'],
      ['被贴身了？{blink_back+} 往后闪三个身位（半格能量）。', 'Cornered up close? {blink_back+} teleports three body lengths back (half a bar).'],
      ['{firemine+} 埋在身前，对手踩上去就被炸上天。', 'Plant {firemine+} in front of you: step on it and they get blown sky-high.'],
      ['{flamegrab+} 隔着一段距离掐住对手，防御挡不住。', "{flamegrab+} grabs from a distance and can't be blocked."],
    ],
  },
  hunyuan: {
    combos: [
      ['{danbian+} 打中后直接取消接 {yunshou+}，击倒。', 'Cancel a landed {danbian+} straight into {yunshou+} for a knockdown.'],
      ['{huajin+} 画圈吸掉一下攻击，立刻推出气浪反击。', '{huajin+} absorbs one attack, then answers at once with a blast of force.'],
      ['{st_taichi_lk} 贴身顶出去，能接重拳、重脚。', '{st_taichi_lk} hits up close and links into HP or HK.'],
    ],
  },
  azure: {
    trait: ['中远距离用变形枪压制，近身只有几下体术，血也薄。', 'Controls mid and long range with a morphing gun; up close she has only a few strikes, and little Health.'],
    combos: [
      ['{st_gunner_hp} 打中后取消接 {gun_burst+}，三发子弹把人推回中距离。', 'Cancel a landed {st_gunner_hp} into {gun_burst+}: three rounds push them back to mid range.'],
      ['对手爱防御？{gun_snipe+} 按住蓄满，枪口压平那一发防不住，开火后自己往后滑开。', 'Opponent turtling? Hold {gun_snipe+} to full charge: the level shot cannot be blocked, and the recoil slides you back out.'],
      ['跳起来 {gun_air+}，斜向下三发，压住想冲过来的对手。', 'Jump and fire {gun_air+}: three rounds angled down to pin a rushing opponent.'],
      ['攒满一格就 {gun_laser+}：全屏光束，打完要散热，别在近处乱放。', 'With one bar, {gun_laser+}: a full-screen beam. It vents afterwards, so do not fire it up close.'],
      ['被贴身了先用 {st_gunner_hk} 把人蹬开，再开枪。', 'Crowded? Shove them off with {st_gunner_hk} first, then shoot.'],
    ],
  },
  ma_dashuai: {
    combos: [
      ['{sibian+} 打中后直接取消接 {wubian+}。', 'Cancel a landed {sibian+} straight into {wubian+}.'],
      ['普通技后面接 {sanbian+}（中段），再接 {sibian}。', 'Chain {sanbian+} (overhead) after a normal, then go into {sibian}.'],
    ],
  },
};

/** 谁都用得上的几条：这一边一条专门的连招都念不了时（自己配的装备很少）才念 */
export const COMMON_COMBOS: readonly Line[] = [
  ['连按重拳：站重拳 → 顶肘 → 收尾，有能量时收尾自动放超必杀。', 'Mash HP: standing HP → elbow → finisher. With Meter, the finisher becomes a Super.'],
  ['贴身 轻拳 + 轻脚 是投技，防御挡不住；被抓的瞬间按投可以拆。', "Up close, LP + LK is a Throw that blocking can't stop; press Throw the moment you're grabbed to tech it."],
  ['前前 奔跑，后后 后跳——后跳起手无敌。', 'Forward ×2 to Run, back ×2 to Backdash: the Backdash starts Invincible.'],
];

// ---------------------------------------------------------------- 场景解说

/** 逻辑层的一个事件里，场景解说关心的那几样（logic/types.ts 的 HitEvent 的一部分） */
export interface SceneEvent {
  kind: string;
  attacker: 0 | 1;
  combo: number;
  move?: string;
}

/** 什么时候喊：列出来的条件全都满足才算 */
export interface SceneWhen {
  /** 事件种类：'hit' 打中、'parry' 弹反、'break' 打坏装备、'super' 放超必杀……（HitEvent.kind） */
  kind: string;
  /** 做这件事的人（事件的 attacker）用的是哪一套；不写 = 谁都算 */
  kit?: string;
  /** 这一下正好是连击的第几下（只在连到这个数的那一下喊一次） */
  combo?: number;
  /** 造成事件的招式（data/moves.ts 的招式 id） */
  move?: string;
}

export interface Scene {
  id: string;
  when: SceneWhen;
  /** 有好几句就随机挑一句 */
  lines: readonly Line[];
}

export const SCENES: readonly Scene[] = [
  {
    id: 'ma_five_whips',
    when: { kind: 'hit', kit: 'ma_dashuai', combo: 5 },
    lines: [['大师马打出了一套连五鞭！', "Master Ma lands a full Five-Whip Chain!"]],
  },
];

export function sceneMatches(when: SceneWhen, ev: SceneEvent, kitId: string | null | undefined): boolean {
  if (when.kind !== ev.kind) return false;
  if (when.kit !== undefined && when.kit !== kitId) return false;
  if (when.combo !== undefined && when.combo !== ev.combo) return false;
  if (when.move !== undefined && when.move !== ev.move) return false;
  return true;
}

/** 这个事件该喊哪一条场景解说（kits = 两边各用的哪一套，null = 自己配的）；没有就是 undefined */
export function sceneFor(ev: SceneEvent, kits: readonly (string | null | undefined)[]): Scene | undefined {
  return SCENES.find((sc) => sceneMatches(sc.when, ev, kits[ev.attacker]));
}

/** 选人时的特性说明：没有专门文案的（包括 null =「我的配装」）用默认那句 */
export function traitOf(kitId: string | null | undefined): Line {
  return (kitId ? COMMENTARY[kitId]?.trait : undefined) ?? DEFAULT_TRAIT;
}

/** 一条文案里引用的技能 id */
export function lineSkills(line: Line): string[] {
  const ids = new Set<string>();
  for (const text of line) for (const m of text.matchAll(/\{(\w+)\+?\}/g)) ids.add(m[1]);
  return [...ids];
}

/**
 * 这一边这一局能念的连招：只留引用的技能全都解锁了的。
 * 选了套装的念那一套的；自己配的装备（kitId 为空或没有专门文案）从所有套装的连招里挑凑得齐的。
 * 一条都没有就念通用的那几条。
 */
export function combosFor(kitId: string | null | undefined, unlocked: ReadonlySet<string>): readonly Line[] {
  const own = kitId ? COMMENTARY[kitId]?.combos : undefined;
  const pool = own ?? Object.values(COMMENTARY).flatMap((c) => c.combos);
  const ok = pool.filter((l) => lineSkills(l).every((id) => unlocked.has(id)));
  return ok.length ? ok : COMMON_COMBOS;
}
