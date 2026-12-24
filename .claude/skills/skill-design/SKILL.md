---
name: skill-design
description: 给 Bone Fighter 设计技能：招式帧数据（MoveData）、技能解锁规则（SkillRule）、必杀技/特殊技/衍生技/超必杀/普通技替换/数值修正/被动，以及动画、声音、电脑 AI、测试的接入。新增或修改 src/data/moves.ts、src/data/skills.ts、src/render/animations.ts、被动效果或招式编辑器数据格式时使用。
---

# 技能设计（Bone Fighter）

核心思路：**装备不直接带招式**。`src/data/skills.ts` 里的每条 `SkillRule` 写「需要什么标签/部位/属性」，满足就解锁一个效果。
引擎 `evaluateSkills`（`src/logic/skills.ts`）是纯函数，结果进 `computeBuild`（`src/logic/build.ts`）生成 `FighterBuild`，对局中只读 build。
自定义装备、招式编辑器做的招式走的是同一套规则，所以内置技能和玩家技能一视同仁。

装备那一侧（数值、标签、图片）见 `gear-design` skill。

## 先决定：是哪一种技能

| 想做的 | 规则 kind | 招式数据 | 例子 |
|---|---|---|---|
| 搓招必杀技（236P 等） | `move` | 新 `MoveData` + `motion` + `special: true` | 波动 `sp_fireball` |
| 超必杀（消耗能量） | `move` | 同上 + `super: 1 或 2`，指令用 `236236`/`214214` | 爆裂拳 `su_burst` |
| 闪避（躲开后可取消反击） | `move` | 无判定框 + `evade: { frames, through? }`，一般用 `command` | 闪身 `dg_sidestep`、翻滚 `dg_roll` |
| 当身 / 招架 | `move` | 无判定框 + `parry: [from, to]`，可加 `parryLevels`、`parryCounter` | 铁壁 `sp_parry`、化劲 `pr_deflect` |
| 防反（防御硬直里出招） | `move` | `command` 或 `motion` + `guardCancel: 能量点数` | 防反 `gc_repel` |
| 特殊技（方向 + 键，6HP） | `move` | 新 `MoveData` + `command: { dir, button }` | 重锤 `cmd_overhead` |
| 连携小技（夹在普通技和必杀技中间） | `move` | `command` + `chain: true` + `specialCancel: true` | 顶肘 `cmd_elbow` |
| 衍生技（某招打中后再按键） | `move` | 新 `MoveData` + `followUp` | 追爪 `fu_claw_chase` |
| 替换某个按键位置的普通技 | `normal` + `replaces: 'crouch.LP'` | 新 `MoveData`（无 motion/command） | 低爪撩 `c_lp_claw` |
| 改现有招式的数值/距离/声音 | `modifier` + `modify: MoveMod` | 不需要新招式 | 大剑、炎龙拳 |
| 只换现有招式的动作 | `modifier` + `modify: { targets, anim }` | 不需要新招式，要一个带 `timing` 的片段 | 爪挥 |
| 被动 | `passive` + `grants: PassiveId` | 不需要；在 `sim.ts` 写效果 | 二段跳、霸体、吸血、再生 |

**玩家自己上传 JS 文件造的技能**（不改游戏代码、带钩子函数、只在本机对局生效）是另一套：见 `skill-script` skill；引擎一侧在 `src/data/scriptSkills.ts`（解析 / 存储）、`src/logic/scripts.ts`（注册表）、`src/logic/sim.ts` 末尾的 `scriptTick` / `scriptEvents` / `scriptApi`（钩子和接口）。给 `MoveData` 加了新字段，脚本技能不用改就能写；给钩子加新时机或给 `api` 加函数，要同步改 `skill-script` 的文档（`.claude/skills/skill-script/SKILL.md` 和 `public/skill-script/SKILL.md` 是同一份，`tests/scriptSkills.test.ts` 会检查）。

**能用招式编辑器（`moves.html`）做的就别写代码**：不需要新动画、新被动、新机制时，编辑器能做搓招/特殊技/替换/衍生/超必杀（消耗 0~2 格）。下面讲的是写进代码的内置技能。

## 一、技能规则（`src/data/skills.ts`）

```ts
{
  id: 'claw_chase', name: '追爪', kind: 'move', grants: 'fu_claw_chase',
  notation: '裂爪突命中后 K',            // 出招表显示；小键盘记法会转成箭头
  desc: '衍生技：裂爪突打中后追加一爪，打中后变成有利',
  requires: { slotTags: { hands: ['claw'] }, stats: { agi: 18 } },
}
```

`requires` 三种条件，全部满足才解锁：
- `tags: { fire: 2 }`：全身至少 2 件装备带 fire（每件算一次）。
- `slotTags: { hands: ['claw'] }`：手部那件装备带其中任一标签。
- `stats: { str: 16 }`：总属性下限（装备 + 基础 10；科技 `tech` 基础是 0，只有高科技装备给，科技技能用它做门槛）。
- `requires: {}`：人人都有（爆裂拳就是这样，保证没配装也有超必杀可用）。

**规则顺序有意义**：
- `normal`：多条规则替换同一位置时，排在前面的生效，后面的显示为被覆盖。
- 同一搓招指令有多招时（如三招都是 `236236P`），排在前面的优先；能量/条件不够就往后落。所以更强、条件更苛刻的放前面。
- `requires.statsMax: { wgt: 34 }`：属性上限（和 `stats` 的下限相反），用来做「轻装才使得动」的招。现在用在剑技上（`sword_chop` / `sword_air` / `sword_low`：背着剑、力敏够高、重量 ≤ 34，依次把蹲重拳、跳重拳、蹲轻拳换成剑）。拿武器的招写 `wield: true`、`weapon`（长度）和 `weaponDir`（砍到位时武器指的方向，0 水平朝前、正的往下）。
- `requires.stance: ['boxing']`：站姿也能当解锁条件（站姿 id 见 `src/render/stances.ts`），和 `tags` / `slotTags` / `stats` 同时满足才解锁。现有的站姿技能：每个站姿（空手道是基准）站立四个键和下重脚各一条 `kind: 'normal'` 的规则，换成这个站姿自己的招（`s_lp_boxing` 等，写 `anim` 借用已有的动作片段）；连携小技的规则也带站姿条件。设计站姿的招要体现它的打法（拳击手快脚弱、剑客远而慢、忍者快而轻、重装慢而疼、铁舞收招短带滑步），有得有失，别让某个站姿成为必选。**铁舞的招（铁舞站姿、铁舞术）突出「转」**：照跳重脚翻身双踢的样子，整个身子翻跟头（骨盆 `pelvis` 转整圈）或旋身（`yaw`），判定用 `boxSteps` 跟着脚的弧线走——例如地旋刃（后空翻、脚刀从身前低处挑过头顶）、空旋刃（缩成球顺着跳的轨迹滚、`passThrough` 穿过对手，三下打满就松开，滚到地上接下重脚）；`tests/stanceSkills.test.ts` 里锁着每个站姿的特色。空手道只换下重脚（后腿扫）和跳重脚（侧身飞踢）；铁舞的站重拳、蹲重拳是腿（直踢、冲天踢）；空中的招忍者三个、重装一个、铁舞三个、拳击一个（扑爪：比斜掌更朝下，`active` 长到落地、`endOnContact` 打中就收）。不传站姿 = 站姿的规则都不中。改了要升 `PROTOCOL_VERSION`。
- `modifier`：在替换之后按顺序叠加；`modify.moves` 可以按招式 id 修正必杀技（例如「需先能用升龙」的炎龙拳）。
- 必杀技之间按 `MOTIONS` 里指令的顺序排优先级（长指令优先）。

设计门槛的经验：用 1~2 个条件把技能锁在一个「主题」上（标签/部位），再用一个属性门槛做成长曲线。衍生技的串联就是用越来越高的门槛实现的：裂爪突 agi 14 → 追爪 18 → 裂空爪 22。

## 二、招式数据（`src/data/moves.ts`）

完整字段注释在 `MoveData` 接口里，重点：

- **魔法招式** `magic: true`：伤害看「魔」（`build.magPct`）不看力。规则里用 `stats: { mag: N }` 设门槛。
- **破体** `hpScale: true`：伤害 × 对手最大血量 / `CHAR.maxHp`（只放大不缩小，`sim.ts` 的 `hpScalePct`），打谁都要差不多的下数，克制血厚的重甲。火系法术都带；出招表自动标「破体」，招式编辑器能勾。
- **击飞高度** `launchVy` / `launchVx`：不写用默认的。往上炸得高、水平推得少（甚至负数 = 往自己这边带）= 落下来之前能追打（炎柱）。
- **陷阱** `projectile: { ..., vx: 0, trap: true, arm: 24, look: 'mine' }`：留在原地的飞行道具，放下 `arm` 帧后才生效；不占「场上只能有一个自己的飞行道具」的名额，但同一时间只有一个。
- **护盾** `shield: { frame, life }`：给自己套一层，期间挨的第一下打击只掉四分之一的血、不进硬直（投技和超必杀不管）。
- **瞬移** `evade` + 很大的 `advance` + `vanish: [from, to]`（这几帧不画人）。
- **投技的抓住阶段** `grab: { range, hold, release }`：`hold` = 抓住后定住多少帧（举起来、烧一会儿），`release` = 投出去那一刻对手相对自己的位置（头顶、身后）。配合 `launchVy` / `launchVx` 决定扔多远。动作在 `CLIP_META` 的 `grabHold`（投方的抓住片段 + 被投方的轨迹）里写，见 docs/DEVELOPMENT.md「指令投各有各的动作」。`grab.beats: { count, gap, damage }` = 抓住期间每 `gap` 帧打一下（血杀）；配 `advance` 就是扑过去抓的延迟投（电脑按前冲距离算够不够得着）。
- **跳起来的招** `leap: { frame, vx, vy, landing? }`：地面招第 `frame` 帧离地进入空中状态（招式保留、用空中受击框、受重力），空中招第 `frame` 帧把速度换成 `vx/vy`（振翅弹一下），写 `hover: true` 就在这之前悬在空中不动（蓄力前摇，扑袭 30 帧，翅膀按 `wingFlap` 往后扇）；落地结束招式，`landing` = 没打中就落地时多加的落地硬直。配 `passThrough` 就能从对手头上越过去（扑袭）。`vault: { frames, gap }` = 空中打中站着的对手后撑着他的头往面朝方向翻过去落到身后（路线和按头的点存在 `MoveInstance.vault`，动作片段 `<招式 id>_vault`，双手按头的 IK 在 `fighterPose.ts`）。
- **空中招的高度限制** `minHeight`（像素）：离地不够高放不出来（`canUseMove` 里判断，电脑也走这里）。打中后自己有大优势、落地马上起跳又能再放的空中招要加，防止接成无限连（扑袭 110：小跳够不着，大跳升到 110 时对手已经缓过来）。
- **防不住的打击** `unblockable: true`（当身、举盾、护盾照常管用）。受击硬直 ≥ 28 帧自动播重后仰 `hit_stagger`，想要「对手踉跄好追击」就把 `hitstun` 写到 28 以上。
- **招式自带吸血** `drain: 50`：打中回复造成伤害的这么多 %，和被动「吸血」的 20% 叠加。
- **同一个指令的两招**都解锁时，`SKILL_RULES` 里排在前面的那条生效。新招要抢指令就排到前面，并在注释里写明。

- **帧数**：帧从 0 开始；`startup = N` 表示第 N 帧出判定。总帧数 = `startup - 1 + active + recovery`。
- **判定框** `Box { x, y, w, h }`：像素，x 朝面朝方向为正，y 从脚底向上。参考受击框：站立身体 `x -24..24, y 0..118`，头 `y 118..156`；蹲 `y 0..104`。
- `hurtExtend`：出招伸出去的肢体受击框，做「打空会被抓」的风险。
- `level`：`high` 中段（必须站防）、`low` 下段（必须蹲防）、`mid` 都能防。
- 命中效果：`hitstun`（击退硬直）、`knockdown`（击倒）、`launch`（击飞）、`push`（击退速度，子像素/帧；轻 500，重 800，`SUB = 100`）。
- `hitstop`：命中停顿，轻 7，重 11，超必杀 14~20。用 `...LIGHT` / `...HEAVY` 展开默认值。
- `cancelInto: NormalSlot[]`：命中/被防后可取消接的**按键位置**（不是招式 id，这样被替换后连段关系仍成立）。`specialCancel: true`：可取消接必杀技/超必杀。
- `motion: { input: '236', button: 'P', window }`：`input` 必须在 `MOTIONS` 里；`window` 用 `motionWindow(input)` 的值（3 位 12，4~5 位 18，6 位 28）。新增指令要加进 `MOTIONS`（顺序 = 优先级）并检查 `logic/input.ts` 的输入历史长度。
- `command: { dir: 6, button: 'HP' }`：特殊技。
- 一键连招（连按重拳，`sim.ts` 的 `autoNext` / `autoEnder`）会自动挑招：中间用发生最快的连携小技，收尾从 `build.specials` 里挑（超必杀优先，其次够得着、发生 ≤ 小技命中硬直、伤害高）。新的必杀技不用做任何事就会被考虑；空中技、当身、闪避、投技不会被选。
- `cancelTo: ['<招式 id>']`：必杀技接必杀技，碰到对手后只能取消接点名的这几招（大师马的四鞭 → 五鞭）；一键连招收尾后再按重拳也接它，挑收尾招时能再接一招的优先。
- `chain: true`：连携小技。能取消的普通技（有 `cancelInto` 或 `specialCancel`）碰到对手后可以取消接它；它自己写 `specialCancel: true` 才能再接必杀技。小技、必杀技、别的特殊技后面不能接小技。现有三个（顶肘 6LP 已停用、垫步踢 6LK、崩掌 6LP）按站姿分（重装没有，拳击、空手道只有崩掌，剑客、忍者只有垫步踢，铁舞垫步踢 + 崩掌）、规则排在最后——指令和装备解锁的特殊技撞了就让给后者。设计新的要保证：发生帧 ≤ 前一招的命中硬直（接得上）、被防是负的、前冲距离追得上被推开的对手；`tests/chain.test.ts` 里照样子加一条连段测试。不进一键技能槽。
- `followUp: { after: ['sp_clawrush'], button: 'K', dir?, on?: 'hit' | 'contact' | 'miss' }`（miss = 前一招没打中才能接，前一招判定结束后的收招里随时能按，例如疾轮突后的回旋掌 `fu_spinpalm`；电脑和一键连招不替玩家接这种）：衍生技声明写在衍生技自己身上，所以可以挂在任何招式（包括自定义招式）后面，衍生技后面还能再挂。`dirs: [1, 2, 3]` = 方向是其中之一就行；`window: [from, to]` = 前一招那几帧里随时能接，不用碰到对手（盾牌冲锋的滑铲 / 跃击）。
- 穿刺：`impale: { hold, release, back }`，打中（没被防）后走投技的抓住 / 放出流程（被挑的人跟着 `CLIP_META.grabHold` 的轨迹走，拆不掉），放出去时按招式的伤害 / 击飞结算；读抓住参数一律用 `holdSpec(m)`。参考问天 `sp_wentian`。
- 落地接招：`landInto: '<招式 id>'`，空中招没走完就落地时接着出这一招（不用解锁，`fx_` 开头不进编辑器）。参考压制 `sp_suppress` → `fx_suppress_quake`。也可以写普通技的位置 `landInto: 'crouch.HK'`：出这个构成在那里的普通技（跟着站姿替换），参考空旋刃 `sp_spinball`。落地时对手在身后（滚过去了）就先转身，转完 `CHAR.turnFrames` 帧再出（`Fighter.landNext`），渲染的转身过场也按这个帧数。
- 打满就收：`multi: { ..., end: true }`，打满 `count` 段（打中、被防都算）就收招，空中的招变回普通跳跃往下落、不再接 `landInto`（空旋刃）。
- 倒地追击：`otg: true`（只打 knockdown 状态、躺在地上的人；打中后对手接着躺，自己的收招对齐到对手起身的那一帧，见 `MoveInstance.until`），常配 `faceFoe: true`（出招先转向对手）。参考碾压 `fu_crush`（接在投技后面的衍生技）。
- 举盾冲锋：`frontGuard: [from, to]`（正面的飞行道具和轻攻击弹开，不掉血不硬直）+ `endOnContact: true`（撞上就停，跳到收招）。参考 `sp_shield_charge`。
- `multi: { count, gap, damage, hitstop? }`：多段命中。一共打 `count` 下、每隔 `gap` 帧一下，`active` 要 ≥ `(count-1)*gap+1`。前面每段伤害 `multi.damage`、不击退不击倒，最后一段用招式本身的 `damage` / `hitstop` / 击倒击飞；总伤害 = `(count-1)*multi.damage + damage`（`tests/supers.test.ts` 会检查持续帧数够不够、总伤害在范围里）。连击修正整招只算一次。两只手轮流打的动画别写 `strike`（参考 `su_burst`：`override: ARMS`）。
- 穿身不闪避：`passThrough: [from, to]`，这几帧不和对手推挤（地上、空中都行），打中、被防、打空都能穿过去，但照样挨打（空旋刃 `sp_spinball`）。
- 打背后：`reverse: true`（判定框写在身后、击退往身后，回身踢）；`turnFoe: true`（打中后自己转过来、对手背对自己）；`slipBehind: { vx, gap }`（打中后穿过推挤滑到对手身后再转身，穿影投：投技也能用，松手后才穿）。对手背对着、在硬直里不会转回来，所以收招后能接着打背后。
- 转身招：`turnAround: true`（一出手朝向就反过来，判定框按转过去以后写，片段从 yaw 180 转回 360，背刺）。贴近：`closeIn: { vx, gap }`（打中后往对手那边靠到 gap 像素）。空中特殊技：`stance: 'air'` + `command`，空中按键按拳 / 脚分组、方向只看左右。
- 替身 / 分身：`decoy: { kind: 'sub' | 'clone', frame }`，放出来的东西在 `GameState.decoys`，模拟在 `sim.ts` 的 `updateDecoys`，画在 `renderer.ts` 的 `drawDecoy`（照主人的样子画）。替身被打中炸开用 `fx_sub_blast`，分身的拳用 `fx_clone_punch`（`fx_` 开头的招不是能出的招，编辑器里不列）。`freeFrom: N`：第 N 帧起可以取消出任何招。
- 停用一条内置规则：`disabled: true`（留着规则和招式，管理员在编辑器里能重新启用，`RulePatch.disabled`）。
- 反射：`reflect: [from, to]`，这几帧对手的飞行道具碰到身体或这一招的判定框就调头飞回去、归自己所有（`Projectile.src` 记原主人，读招式数据一律用 `projMove(s, p)`）。参考刃反 `sp_blade_reflect`。
- BOSS 的强度：不靠堆装备数值（属性有上限，堆多了白堆），靠被动 `boss_aura`（宗师气场，穿满 4 件 boss 装备，`build.ts` 的 `BOSS_HP_PCT` / `BOSS_DMG_BONUS`）。BOSS 专属招的门槛写 `tags: { boss: 4 }`。玩家能用的弱化版（混元太极的化劲推手 / 单鞭 / 云手）用站姿 + 属性门槛，排在 BOSS 规则后面。
- 长硬直一轮只给一次：`repeatKnockdown: true`，同一连段里这一招第二次打中改成击倒（`Fighter.longStun` 记着，连段从头算时清掉）。硬直长到能接自己的招（四鞭 45 帧，收招只要 17 帧）用它防无限连，又不影响第一下取消接别的必杀技。
- 吸收：`absorb: { frames, max, bonus, release? }`，这几帧打击和飞行道具被吸掉（打的一方算打空），最多 `max` 下；写了 `release` 吸到一下就跳到那一帧马上出手，没写就吸满才跳到 `frames[1]`；这一招放出的飞行道具每吸一下伤害 +`bonus`%（`Projectile.boost`）。参考回受 `sp_mawashi`。没有飞行道具的吸收招，加成加在这一招自己的打击上（五鞭 `sp_wubian`）；`walk: true` = 吸收帧内按前 / 后能照走路的速度挪步（接化发 `sp_jiehuafa`）；`keep: true` = 吸到了也不跳帧、招式照常走完（五鞭边转边往前）。`projectile.always` = 不看「只能一发」的名额；`projectile.unstoppable` = 不会被别的飞行道具抵消。
- 硬吃：`tough: { frames, stun }`，这几帧挨打不倒地不被打飞，只吃 `stun` 帧站立硬直，空中照常落下（受击硬直在空中会受重力）。参考骨头踢 `sp_bonekick`。
- 附加飞行道具：`extraShot: { move, frame? }`，在第 `frame` 帧（默认发生帧后 2 帧）从这一招判定框前端放出 `move`（一般是 `fx_` 开头的招）的飞行道具，伤害 / 硬直 / 样子都看那一招。修正规则也能挂：`modify: { targets, extraShot }`（`MoveMod.extraShot`）。腕炮 `wrist_cannon` 是普通技替换：站重拳换成自带 `extraShot: fx_wrist_blast` 的 `s_hp_wrist`（拳击后手直拳的帧数据，片段 `s_hp_wrist` 整身取值、不受站姿影响），拳风从判定框中间往前放，贴身打中被推开后也接得上。那一招的飞行道具写 `free: true`：不占「只能一发」的名额、不和别的飞行道具相撞，打中后接着飞完（画得出来）但不再打第二下。
- 过载：`overload: { frame, life, pct }`，第 `frame` 帧起 `life` 帧内移动速度（走、跑、后跳、跳跃的水平速度）按 `pct`% 的重量重算（`build.ts` 的 `withOverload`，`Fighter.overload` / `overloadPct`），所以越重提速越多；重量本身、跳跃高度、重力、被推多远照旧。可选 `repair`：时间到自然结束时每个部位回复满耐久的 `repair`%（`sim.ts` 的 `repairGear`，打坏的修回来、构成换回带技能的那一份，发 `repair` 事件）。配 `cost` 花能量。部位被打坏换构成（按新构成的重量再算）、换回合时都会处理好。
- 连投：`projectile.volley: { count, gap, damage, hitstun, dy? }`，前几枚用 volley 的伤害 / 硬直、不击倒，最后一枚用招式本身的（风魔手里剑）。
- `boxSteps: [{ from, boxes }]`：判定框按招式帧切换（从第 `from` 帧起换成 `boxes`），例如忍者双段扫的「先近再远」。模拟、IK、电脑的距离估计、站姿测试都通过 `hitboxesAt(m, frame)` 读判定框，新代码也要这样读。
- 喷气加成：`jetBonus: 20`，一跳能喷射的次数（`jetCharges`）每多一次伤害 +20%（天地摔 `su_skyfall`，投技超必杀）。
- 投起来飞上天的投技：抓住片段（`grabHold.clip`）里用负的 `rootY` 把投方整个抬起来（`rootY` 正 = 往下沉），`pelvis` 180 = 头朝下；`yaw` 一路写到 1440 就是原地转四圈往上冲；`grabHold.jets: [from, to]` 这几帧推进器喷火；`carry` 的 y 要把抬起的高度算进去，最后一帧对上 `grab.release`（在高处松手就写高的 `release.y`）。投完人不在地上的，`CLIP_META` 写 `afterGrab: '<片段>'`：抓到人以后的收招改播这个片段（帧号和招式一样，从高处落下来），没抓到照旧。参考天地摔。
- 投技超必杀 = `grab` + `super`（参考 `su_grave`，`noTech`）；空中超必杀 = `stance: 'air'` + `super`，一般配 `dive`（参考 `su_meteor`）。空中普通技碰到对手后可以取消接空中必杀技，不用另外声明。
- `super: 1 | 2`：超必杀消耗几格能量。出招时全场定格 `CHAR.superFreeze` 帧，起手要给 `invuln`，超必杀命中不攒能量。
- `evade: { frames: [from, to], through? }`：闪避帧内打击和飞行道具打不到，但**会被投**。期间本来会被打中 = 闪避成功（`evade` 事件，`MoveInstance.evaded`）：攒 `CHAR.evadeMeter` 能量，剩下的帧可以取消出任何非闪避招；被躲开的打击（`move.dodged`）和飞行道具（`projectile.dodged`）不会再打中。`through` = 闪避帧内不推挤，可以穿身。收招要给够，否则闪避没有风险。
- `parry: [from, to]`：当身。`parryLevels` 只接某些段位（`['low']` = 截下段）；`parryCounter: '<招式 id>'` 接住后直接开始这招（不需要解锁，不能是当身/超必杀）。对手吃 `CHAR.parryStun`(26) 帧硬直，反击发生 + 顿帧要在这之内。
- `guardCancel: 500`：防反，只能在防御硬直里用，扣这么多能量（500 = 半格）。`guardLevels: ['high', 'mid']` 限定能化解的段位（防住的攻击段位记在 `Fighter.blockedLevel`），内置防反 `gc_repel` 就这样：要背着盾（`slotTags: { back: ['shield'] }`），防住下段时用不出来。进 `build.guards`，不进 `specials` / `commands`，所以和平时的同输入招式不冲突。打中不攒能量。
- 其他机制：`projectile`（飞行道具，同时只能一发）、`invuln: [from, to]`、`advance`（前冲）、`armor`（配合霸体被动）、`grab`（投技）、`dive`（空中下冲）、`parry`（当身）、`wield`/`weapon`（手持武器）。
- 变形枪（枪斗术站姿 `gunner`）：站姿自带一把没有属性的枪（`MORPH_GUN`，`registry.ts` 的 `stanceLook` 总给挂上），平时在大腿枪套里；枪技写 `wield: true` 才拔到手上，`wieldForm: 'rifle' | 'cannon'` 选形态（装备的 `EquipItem.forms`，不写 = 手枪）。子弹用 `projectile.look: 'bullet' | 'slug'`，往上斜着打写正的 `vy`；青色光束写 `beam: 'cyan'`。枪技的片段整身直接取值（`override: WHOLE`），用 `yaw`、`_len`、`_dep` 做转身、伸缩、纵深；改了姿势后 `tests/gunner.test.ts` 会检查开火那一帧枪口和子弹出生点、弹道方向对得上。
- `anim`：借用现有动画片段（按帧数据自动拉伸），不写就用与招式同名的片段。
- `sound: { swing, hit, projectile }`：招式自带声音，优先级低于装备。

### 数值参考（未计力量加成，dmgPct 100%）

| 招式 | 发生 | 持续 | 收招 | 总帧 | 伤害 | 击中硬直/防御硬直 |
|---|---|---|---|---|---|---|
| 站轻拳 s_lp | 4 | 3 | 7 | 13 | 30 | 13 / 11 |
| 站重拳 s_hp | 8 | 4 | 16 | 27 | 90 | 22 / 18 |
| 扫堂腿 c_hk（下段击倒） | 9 | 4 | 22 | 34 | 90 | — / 14 |
| 重锤 cmd_overhead（中段） | 20 | 3 | 14 | 36 | 70 | 18 / 14 |
| 波动 sp_fireball | 12 | 1 | 30 | 42 | 60 | 18 / 14 |
| 升龙 sp_uppercut（无敌） | 4 | 10 | 26 | 39 | 120 | 击飞 / 14 |
| 裂爪突 sp_clawrush | 9 | 6 | 20 | 34 | 75 | 18 / 12 |
| 追爪 fu_claw_chase | 6 | 3 | 15 | 23 | 50 | 22 / 10 |
| 抱摔 sp_suplex（指令投） | 6 | 3 | 36 | 44 | 190 | — |
| 闪身 dg_sidestep（闪避 1~12） | 1 | 14 | 8 | 22 | — | — |
| 翻滚 dg_roll（闪避 1~16，穿身） | 1 | 18 | 10 | 28 | — | — |
| 化劲 pr_deflect（当身 1~12，上/中段） | 2 | 12 | 20 | 33 | — | — |
| 卸力掌 pr_deflect_hit（化劲的反击） | 4 | 3 | 16 | 22 | 110 | 击倒 |
| 防反 gc_repel（半格，无敌 0~8） | 4 | 4 | 24 | 31 | 60 | 击倒 / 14 |
| 爆裂拳 su_burst（1 格） | 5 | 6 | 30 | 40 | 220 | 击倒 / 20 |
| 铁山崩 su_quake（1 格） | 6 | 6 | 34 | 45 | 290 | 击倒 / 24 |
| 灭杀·极 su_ultimate（2 格） | 3 | 10 | 40 | 52 | 420 | 击飞 / 26 |

体力 1000。判断强弱的公式：命中/被防后的有利帧 ≈ `hitstun(或 blockstun) - (剩余 active + recovery)`。被防后负很多的招就要有代价之外的好处（无敌、击倒、距离）。
平衡原则：越强的效果门槛越高；超必杀伤害 200~300（1 格）/ ~420（2 格）；必杀技打空要能被惩罚。

## 三、动画（`src/render/animations.ts`）

- 优先用 `anim: '<现有片段>'` 借动画：`s_lp s_hp s_lk s_hk c_lp c_hp c_lk c_hk j_lk j_hp cmd_overhead sp_fireball sp_uppercut sp_spinkick fu_wheelspin su_thousand sp_clawrush sp_parry throw_f` 等；还有肩撞 `cmd_shoulder`（大幅度版 `su_quake`）、防御中前冲的前臂撞 `gc_repel`、贴地长侧踹 `sp_wheelrush`、空中下劈 `sp_heeldrop`、低身滑步 `dg_afterimage`。
- 借动画前先想想动作像不像：肩撞别借爪刺、闪避滑步别借扫腿。不像就写新片段，别凑合。
- 要新动画：在 `CLIPS` 加与招式同名的 `clip(length, loop, keys)`，并在 `CLIP_META` 写 `ref`（stand/crouch）和出招肢体 `strike`（`arm_R`/`arm_L`/`leg_R`），或 `override` 让站姿不影响某些肢体。
- **转身（`yaw`）**：姿势里和 `rootX`/`rootY` 并列的特殊键，单位度，0 = 侧身朝前，180 = 转过去朝后，360 = 转回来。90 = 正对镜头，270 = 背对镜头。只写 `yaw`，肢体姿势不用跟着变——`drawRig` 先把骨架按它做立体投影（肩胯左右分开、朝镜头的肢体缩短、转过去的翻面并对调前后层），偏离侧面较多时躯干、头和带 `image45` 的装备换成 45 度 / 背面的画法。所以需要「正对镜头」的动作（双脚蹬踹、手撑地）可以直接把 `yaw` 停在 90 附近写姿势。
  - 插值是线性的、**不取最短路径**：转两圈就写 0 → 720，中间不用拆成 120° 一段。转完之后的关键帧要一直带着终值（`yaw: 720`），否则会倒着转回去。没写 `yaw` 的关键帧当 0。
  - `yaw` 不叠加站姿；带 `strike` 的片段，IK 权重会乘 `max(0, cos(yaw))`，所以**判定生效帧要转回正面**（`yaw` 是 360 的整数倍），否则站姿测试里手脚对不上判定框。全程在转的片段（旋风腿、千刃舞）不写 `strike`。
  - 参考：`spinKeys()`（腾空横转两圈）、`fu_wheelspin`（发生帧里转一圈再踢）、`thousandKeys()`（转三圈）、`sp_dropkick`（身体半转向镜头停住，双脚蹬）、`sp_handspin`（单手撑地、贴地转两圈）。
  - 身体转着出判定的招（后两个）不写 `strike`：用 `override: WHOLE` + `overrideIn` 让整身姿势和站姿无关，再照 `tests/facing.test.ts` 写一条测试，直接检查判定帧手脚的位置在判定框里。
- `overrideIn: [a, b, c, d]`：让 `override` 的骨骼在 a~b 帧从「站姿增量」淡入到「直接取值」、c~d 帧再淡出。腾空/旋转这类和站姿无关的姿势用它，首尾还能接回各自的站姿。
- `trail: true`：出招时在身后画两道残影（千刃舞）。
- `whipWind: true`：判定生效时在出招的手前面甩出月牙形的鞭风（连鞭 `s_hp_lianbian`；判定框比手多够到 `WHIP_REACH` 像素）。飞行道具 `look: 'qi'` 是白色气浪（接化发）。
- 大师马的必杀技用 `tk({...})` 写关键帧：pose 编辑器给的空手道基准关键帧换算成太极站姿下的取值，配 `override: WHOLE`。
- **只换动画的片段**（片段名不是招式 id）：两个用处——
  - 装备换动作：`modify: { targets: ['stand.LP'], anim: 's_lp_claw' }`。注意 `anim` 会套到 `targets` / `moves` 命中的每一招上，别把蹲和站的位置写在同一条里。
  - 站姿专属动作：`src/render/stances.ts` 里 `clips: { s_hp: 's_hp_hook' }`（默认片段名 → 替换片段名）。装备的 `anim` 优先于站姿替换。
  - 这类片段照着原招式的帧数据写（帧数、判定帧位置一致），并在 `CLIP_META` 里写 `timing: '<原招式 id>'` 和 `strike`。判定框是原招式的，动作要能让出招肢体够到它（例如站重脚的判定框在胸口高度，就不能做成往下跺）。
  - 出招肢体最好和原招式一样（声音、拔武器都按片段的 `strike` 选手）。
- 每个站姿平时就朝镜头转开一个角度（`Stance.yaw`），片段里的 `yaw` 是在它上面再叠加的，所以写 0 就是「保持站姿平时的角度」。想让出拳有拧身，在蓄力帧写正的、打出去的帧写负的小角度（±8~14）即可；小幅拧身不会转回纯侧面（至少保持 10°）。
- 命中特效按招式的 `sound.hit` 自动选（`hit_slash` / `hit_claw` 斩痕、`hit_fire` 火苗），贴地滑行的招要带尘土就把 id 加进 `render/fx.ts` 的 `DUSTY`。
- 翻面过场（对手跳过头顶后的转身）是渲染器自动做的（`renderer.ts` 的 `turnFlip`），不用在片段里写。
- `tests/stance.test.ts` 会对所有带 `strike` 的片段，检查每种站姿下生效帧手/脚尖都落在 `hitboxes[0]` 里。判定框和动画对不上时这里会报错，调整判定框或关键帧。

**多段招式中途换手 / 脚**：`CLIP_META` 里写 `strike: 'leg_L', strikeSteps: [{ from: 12, limb: 'leg_R' }]`，从片段的第 12 帧起 IK 改拉右脚（忍者的双段扫）。读当前肢体用 `strikeLimb(meta, frame)`。

**姿势别让手垂到脚下面**：角色离地多高是按整个骨架最低的那一点算的（`lowestPoint`），手比脚低人就悬空了。腿从身后摆到身前时中间加一个把腿收起来的关键帧，不然经过竖直方向时会把人顶高一下。

## 四、被动（只有新被动需要）

1. `src/data/skills.ts` 的 `PassiveId` 加 id。
2. `src/logic/sim.ts` 里用 `s.builds[i].passives.includes('<id>')` 实现效果（参考 regen / double_jump / armor / vampire / mikiri（见切，`evading()`）/ just_guard（精准格挡，`justGuard()`）/ jet_jump（喷射跳，`tryDoubleJump()` 里的冲刺分支，`Fighter.jetDash`；可以由多条规则给，一跳能喷几次 = 构成里 jet_jump 的个数 `jetCharges()`，背包和喷气腿甲各一个，`Fighter.jetsUsed` 计数）/ air_tech（受身，`airHit` 状态落地时进 `getup` 并带 `Fighter.techRoll`，动画 `tech_roll_f` / `tech_roll_b`））。
   起身无敌：`getup` 结束（倒地起身、受身翻滚）给 `Fighter.wakeInv = CHAR.wakeInvuln` 帧，期间 `hurtboxes` 为空（打击、飞行道具、投都不中）；出投技以外的招（`startMove`）就清零，所以起身投不会被压制的轻拳打断，但起身乱按别的招没有无敌。
3. 模拟必须确定性：只用整数和子像素（`SUB = 100`），不用 `Math.random`、时间、浮点累积。
4. 改了模拟逻辑要升 `src/net/protocol.ts` 的 `PROTOCOL_VERSION`。
   - 出招时的受击框是从动画里量出来的（`src/data/moveHurt.json`）：**加了招、改了招的帧数或动作片段之后**运行 `UPDATE_MOVE_HURT=1 npx vitest run tests/moveHurt.test.mjs` 重新生成（不生成 `tests/moveHurt.test.mjs` 会报过期）。伸出去的手脚不在里面，还是靠招式的 `hurtExtend` 写。
5. 规则里写了 `slotTags` 的技能是「绑在那个部位上」的：那件装备被打坏（`logic/gear.ts`，耐久归零）技能就失效。只写 `tags`（按件数）和 `stats` 的不受影响。想让一个技能可以被针对、拆掉，就用 `slotTags`。想要「要穿着那件才能解锁，但打坏了不丢」，规则上加 `unbreakable: true`（旋风腿就是这样；出招表会标「不怕部位破坏」）。招式编辑器能勾（`CustomMove.unbreakable`；内置规则的全服修改是 `RulePatch.unbreakable`）。

## 一键技能槽（技能键）

- 槽数 = 解锁的 `grants: 'quick_slot'` 被动规则条数（`QUICK_MAX` = 4），所以「怎样多开一个槽」就是写一条规则，例如 `requires: { tags: { tech: 1 } }`。
- 新招不需要做任何事就能放进槽：`quickCandidates(build)` 收录所有已解锁的必杀技和特殊技（衍生技 `followUp`、防反 `guardCancel`、连携小技 `chain` 除外）。槽的内容在配装面板和暂停菜单里都能改（暂停菜单直接改 `state.builds[p].quick`，只限本地对局）。
- 一键使出时 `MoveInstance.quick = true`，伤害 ×`QUICK_DMG_PCT`%（飞行道具带 `Projectile.quick`）。别的规则（能量、飞行道具限一发、取消条件）和搓招完全一样。
- 测试见 `tests/quick.test.ts`：`itemsBuild(items, [], ['招式 id', ...])` 第三个参数是槽的指定，`IN.SP` 是技能键。

## 五、自动接入、不用另外改的部分

- 出招表、配装面板的技能列表、「还差什么」提示：读 `SKILL_RULES` 自动生成（`src/ui/skillText.ts`，超必杀自动标「N 格能量」）。
- 电脑 AI（`src/ai/cpu.ts`）：从 build 的 `specials / commands / followUps / guards` 取招，按帧数据判断用途；超必杀只在能量够时、在反打和连段收尾里用；当身按威胁的段位挑（`parries()`），闪避招（`dodges()`）在反应层用，闪避成功后反打，防御硬直里能量够会防反（`guards()`）。新招表现奇怪时再看 `cpu.ts`。
- 爬塔敌人用 `KITS` 和随机装备，自动带上新技能。
- 招式编辑器现在能编辑：`chain`（只有 `command` 绑定、且不带闪避 / 当身）、`anim` 借任意招式片段或带 `timing` 的片段、`requires.stance`。清洗都在 `sanitizeCustomMove` / `sanitizeRequires`。
- 新机制字段（MoveData 加新属性）如果要让招式编辑器可编辑，需同时改 `src/data/customMoves.ts` 的 `sanitizeCustomMove`（所有外部数据都过这里，要夹取范围）和 `src/editor/moveEditor.ts`。

## 六、测试与验证

新技能至少写一个测试（参考 `tests/followup.test.ts`、`tests/super.test.ts`、`tests/skills2.test.ts`）：
- 用 `itemsBuild([...])` 或 `loadoutBuild(KITS...)` 造配装，断言 `build.specials / commands / followUps / passives / normals` 包含新招。
- 用 `createGame` + `step(s, [p1Input, p2Input])` 跑帧，输入用 `IN.DOWN | IN.RIGHT | IN.HP` 等（面朝右），检查 `s.events` 里的 `hit` / `block` 事件和伤害。
- 门槛不满足时不解锁。

已有测试会断言部分「某配装解锁了哪些招」的完整列表（`m3.test.ts`、`skills2.test.ts`、`customMoves.test.ts`、`kits.test.ts`）。加了人人都有或宽条件的规则时，这些列表要一起更新，先确认是预期变化。

```bash
npm test
```
```bash
npm run build
```

最后在浏览器里看：`npm run dev`，`play.html` 训练模式（`6` 配装，`0` 能量全满），或 `moves.html` 招式编辑器预览。docs/DEVELOPMENT.md 的「技能解锁」一节有新机制时补充说明。

## 检查清单

1. `moves.ts`：MoveData（必要时更新 `MOTIONS`）。
2. `skills.ts`：SkillRule，放在合适的顺序位置。
3. 动画：`anim` 借用，或新 `CLIPS` + `CLIP_META`。
4. 被动 / 新机制：`sim.ts` 实现 + 升 `PROTOCOL_VERSION`。
5. 编辑器可编辑？→ `customMoves.ts` sanitize + `moveEditor.ts`。
6. 需要新装备来凑条件？→ `gear-design`。可选：在 `kits.ts` 加一套配装。
7. 测试 + 构建通过，浏览器里实际打一遍。
