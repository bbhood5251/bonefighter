---
name: skill-script
description: 给 Bone Fighter 的玩家写「脚本技能」：一个 JS 文件里用 defineSkill({...}) 造完全原创的技能（招式数据不夹范围、钩子函数直接改对局、自带动作片段），玩家在招式编辑器「脚本技能」里上传就能用。不改游戏代码，不需要游戏仓库。用户说「写一个技能文件 / 做一个编辑器做不出来的技能 / 给我一个能上传的技能 js」时使用。要把技能写进内置技能（改 src/data/moves.ts、skills.ts）用 skill-design。
---

# 脚本技能（Bone Fighter）

一个 `.js` 文件 = 一个或几个技能。文件里调用全局函数 `defineSkill({...})`，玩家在 **招式编辑器（moves.html）→ 脚本技能 → 上传技能文件** 装上，去训练场就能用。

和招式编辑器的区别：

| | 招式编辑器 | 脚本技能 |
|---|---|---|
| 招式数据 | 数值夹在固定范围里，只开放一部分字段 | 不夹范围，内置招式能写的字段全都能写 |
| 新机制 | 做不了 | 钩子函数在对局里直接读写状态 |
| 被动 | 做不了 | `kind: 'passive'` |
| 动作 | 只能借现成片段 | 可以自带片段（`clip`） |
| 在哪生效 | 本机、联机、分享都行 | **只在本机对局**（训练场、对战电脑、双人、观战）；联机、爬塔、横板过关不带 |
| 存哪 | 跟账户同步 | 只存在这台设备上，不同步、不进分享码 |

技能文件是在玩家浏览器里直接运行的代码。**不要读写 `localStorage`、不要发网络请求、不要碰 `document`**——只用 `defineSkill` 和钩子收到的 `api`。交付时把文件内容完整给玩家，让他自己看过再装。

模板：`template.js`（和这份文档在同一个目录，招式编辑器里也能下载）。

## 一、文件长什么样

```js
defineSkill({
  id: 'thunder_step',                 // 必填。小写字母开头，小写字母 / 数字 / 下划线，≤ 24 字符。游戏里的 id 是 sk_thunder_step
  name: '雷步',                        // 必填，≤ 24 字符
  desc: '突进掌，打中回血',             // 出招表里的说明，≤ 200 字符
  kind: 'move',                       // 'move'（默认）或 'passive'
  bind: { kind: 'motion', input: '236', button: 'K' },   // 出招方式，见下
  requires: {},                       // 解锁条件，见下。{} = 人人都有
  unbreakable: false,                 // true = 解锁后那个部位被打坏也不丢
  move: { ... },                      // 招式数据（MoveData），见第二节。被动不写
  parts: { 名字: { ...MoveData } },    // 附属招式（可选），见第四节
  clip: { ... },                      // 自带动作片段（可选），见第五节
  notation: '236K',                   // 出招表显示的记法（可选，不写按 bind 生成）
  onStart(api) {}, onFrame(api) {}, onHit(api, info) {}, onBlock(api, info) {}, onEnd(api) {},   // 招式的钩子
  onTick(api) {}, onHurt(api, info) {}, onGuard(api, info) {},                                   // 被动的钩子
});
```

文件以普通脚本（严格模式）运行，能用的全局只有两个：`defineSkill` 和常量 `BF`（见第六节）。一个文件最多 16 个技能，文件 ≤ 200 KB。写错字段时上传会报出是哪个字段，不会装上。

### 出招方式 `bind`

| 写法 | 意思 |
|---|---|
| `{ kind: 'motion', input: '236', button: 'P' }` | 搓招必杀技。`input` 只能是 `236236` `214214` `41236` `63214` `623` `421` `236` `214`；`button` 是 `'P'`（任意拳）或 `'K'`（任意脚） |
| `{ kind: 'command', dir: 6, button: 'HP' }` | 特殊技：方向（小键盘记法，6 前 4 后 2 下 3 前下 1 后下）+ 按键 `LP / HP / LK / HK` |
| `{ kind: 'slot', slot: 'stand.HP' }` | 替换一个按键位置的普通技：`stand / crouch / air` + `.LP / .HP / .LK / .HK` |
| `{ kind: 'followup', after: 'sp_clawrush', button: 'K', on: 'hit' }` | 衍生技：接在 `after` 那一招后面（内置招式 id，或别的脚本技能的 `sk_xxx`）。`on: 'hit'` 要打中，`'contact'` 被防也行 |

也可以不写 `bind`，直接在 `move` 里写 `motion` / `command` / `followUp`（和内置招式的写法一样，`followUp` 还能写 `dirs`、`window`）。空中的招写 `move.stance: 'air'`。

同一个指令有好几招时，脚本技能排在最前面（先于招式编辑器的招和内置招）；能量或条件不够才落到后面的。

### 解锁条件 `requires`

全部满足才解锁：

```js
requires: {
  tags: { fire: 2 },                 // 全身至少 2 件装备带 fire 标签
  slotTags: { hands: ['claw'] },     // 手部那件带其中一个标签。部位：head torso back arms hands legs feet
  stats: { str: 16 },                // 属性下限。属性：str 力 agi 敏 end 耐 wgt 重 mag 魔 tech 科技（基础都是 10，科技是 0）
  statsMax: { wgt: 34 },             // 属性上限
  stance: ['boxing', 'ninja'],       // 站姿之一：karate boxing sword ninja heavy ironwaltz taichi
}
```

写了 `slotTags` 的技能绑在那个部位上：那件装备被打坏技能就没了（除非 `unbreakable: true`）。

## 二、招式数据 `move`

单位：**位置、大小是像素**（x 朝面朝方向为正，y 从脚底向上）；**速度是子像素 / 帧**（100 子像素 = 1 像素）；时间是帧（60 帧 / 秒）。帧从 0 数，`startup = N` 表示第 N-1 帧出判定，总帧数 = `startup - 1 + active + recovery`（≤ 600）。

必有的字段（不写就用括号里的默认值）：

| 字段 | 意思 |
|---|---|
| `startup` (6) `active` (3) `recovery` (12) | 发生 / 持续 / 收招帧数 |
| `hitboxes` ([]) | 判定框 `[{ x, y, w, h }]`。没有判定框 = 不打人的招（闪避、当身、放飞行道具、纯脚本） |
| `damage` (50) | 伤害（体力 1000；实际再乘力量或魔的倍率） |
| `hitstun` (16) `blockstun` (12) | 对手的受击 / 防御硬直。`hitstun ≥ 28` 对手会重后仰 |
| `hitstop` (8) | 命中停顿：轻 7，重 11，超必杀 14~20 |
| `push` (600) | 击退速度：轻 500，重 800 |
| `level` ('mid') | `'high'` 中段（必须站防）、`'low'` 下段（必须蹲防）、`'mid'` 都能防 |
| `stance` ('stand') | `'stand'` / `'crouch'` / `'air'` |

常用的可选字段：

| 字段 | 意思 |
|---|---|
| `knockdown: true` / `launch: true` | 击倒 / 击飞。`launchVy`、`launchVx` 改击飞的速度 |
| `hurtExtend: { x, y, w, h }` | 出招时伸出去的肢体受击框（打空会被打） |
| `invuln: [from, to]` | 无敌帧 |
| `armor: true` | 配合被动「霸体」能硬吃一下 |
| `advance: { from, to, vx }` | 这几帧往前冲（vx 负数往后） |
| `cancelInto: ['stand.HP']` / `specialCancel: true` | 命中或被防后能取消接的按键位置 / 必杀技 |
| `chain: true` | 连携小技（只有 `command` 的招）：普通技碰到人后能取消接它 |
| `super: 1 或 2` | 超必杀，消耗几格能量（配 `236236` / `214214`），出招全场定格，起手要给 `invuln` |
| `cost: 500` | 花能量（1000 = 一格） |
| `magic: true` | 伤害看「魔」不看力 |
| `unblockable: true` | 防不住 |
| `multi: { count, gap, damage, hitstop? }` | 多段：一共 `count` 下、隔 `gap` 帧一下，前几段伤害 `multi.damage`，最后一段用招式本身的。`active ≥ (count-1)*gap+1` |
| `boxSteps: [{ from, boxes }]` | 判定框按帧切换 |
| `projectile: { frame, x, y, w, h, vx, life, look?, vy?, free?, trap?, arm?, pierce?, stop?, hits?, volley? }` | 飞行道具：第 `frame` 帧在 (x, y) 放出，大小 w×h，速度 `vx`，活 `life` 帧。`look`：`orb blade mine star jet missile wave dragon`。同时只能有一发，`free: true` 不占名额；`trap: true` 留在原地的陷阱（`arm` 帧后生效） |
| `grab: { range, hold?, release?, back?, beats? }` | 投技（防不住，能被拆）。`hold` 抓住定多少帧，`release: { x, y }` 投出去时对手的位置 |
| `evade: { frames: [from, to], through? }` | 闪避帧：打击和飞行道具打不到（会被投），躲开后能取消出任何招 |
| `parry: [from, to]` + `parryLevels` + `parryCounter` | 当身：这几帧接住打击，接住后对手硬直；`parryCounter` 是接住后直接放的**内置**招式 id |
| `guardCancel: 500` | 防反：只能在防御硬直里放，扣这么多能量 |
| `leap: { frame, vx, vy, landing? }` | 第 `frame` 帧跳起来（地面招进空中） |
| `dive: { vx, vy }` | 空中招：发生后往斜下冲 |
| `passThrough: [from, to]` | 这几帧不和对手推挤（能穿过去） |
| `reverse` `turnFoe` `turnAround` `slipBehind` `closeIn` | 打背后那一套：判定在身后 / 打中后对手背对自己 / 一出手先转身 / 打中后滑到身后 / 打中后贴近 |
| `otg: true` + `faceFoe: true` | 倒地追击 |
| `reflect: [from, to]` | 这几帧把对手的飞行道具弹回去 |
| `shield: { frame, life }` | 给自己套一层护盾（挨的第一下只掉四分之一血、不硬直） |
| `drain: 50` | 打中回复造成伤害的这么多 % |
| `vanish: [from, to]` | 这几帧不画人（瞬移） |
| `freeFrom: N` | 第 N 帧起能取消出任何招 |
| `endOnContact: true` | 碰到人就直接进收招 |
| `minHeight: 110` | 空中招：离地不够高放不出来 |
| `wield: true` + `weapon: 长度` + `weaponDir` | 手持武器的招 |
| `anim: '片段名'` | 借一个现成的动作片段（按帧数自动拉伸）。常用：`s_lp s_hp s_lk s_hk c_lp c_hp c_lk c_hk j_lk j_hp cmd_overhead cmd_shoulder sp_fireball sp_uppercut sp_spinkick sp_clawrush sp_parry sp_dropkick sp_heeldrop sp_handspin su_burst su_quake su_thousand dg_sidestep dg_roll throw_f` |
| `sound: { swing, hit, projectile }` | 声音预设名，例：`whoosh_light` `whoosh_heavy` `whoosh_blade` `hit_light` `hit_heavy` `hit_slash` `hit_fire` |

数值参考（内置招式）：

| 招式 | 发生 | 持续 | 收招 | 伤害 | 击中 / 防御硬直 |
|---|---|---|---|---|---|
| 站轻拳 | 4 | 3 | 7 | 30 | 13 / 11 |
| 站重拳 | 8 | 4 | 16 | 90 | 22 / 18 |
| 扫堂腿（下段击倒） | 9 | 4 | 22 | 90 | — / 14 |
| 波动（飞行道具） | 12 | 1 | 30 | 60 | 18 / 14 |
| 升龙（无敌、击飞） | 4 | 10 | 26 | 120 | — / 14 |
| 抱摔（指令投） | 6 | 3 | 36 | 190 | — |
| 爆裂拳（超必杀 1 格） | 5 | 6 | 30 | 220 | 击倒 / 20 |
| 灭杀·极（超必杀 2 格） | 3 | 10 | 40 | 420 | 击飞 / 26 |

命中 / 被防后的有利帧 ≈ `hitstun（或 blockstun）- (剩余 active + recovery)`。脚本技能不强制平衡（数值不夹），但想让它打起来像样：强的效果配慢的发生或长的收招，必杀技打空要能被惩罚，电脑对手是按帧数据判断怎么用这一招的，数据写得离谱它也会用得离谱。

受击框参考：站着身体 `x -24..24, y 0..118`，头 `y 118..156`；蹲着 `y 0..104`。舞台宽 1280 像素。

## 三、钩子和 `api`

钩子是 `defineSkill` 里和 `move` 并列的函数（也可以包在 `hooks: { ... }` 里）。都可以不写。

| 钩子 | 什么时候 |
|---|---|
| `onStart(api)` | 这一招开始（第一帧之前），每次出招一次 |
| `onFrame(api)` | 这一招每前进一帧（命中停顿期间不调）。`api.frame` 是到第几帧 |
| `onHit(api, info)` | 这一招（或它的附属招式、它放的飞行道具）打中了 |
| `onBlock(api, info)` | 被防住了 |
| `onEnd(api)` | 这一招结束：正常收招、被打断、被取消都算 |
| `onTick(api)` | **被动**：每帧一次（包括回合开场、倒地时，自己判断 `api.state.phase === 'fight'`） |
| `onHurt(api, info)` | **被动**：自己挨了一下 |
| `onGuard(api, info)` | **被动**：自己防住了一下 |

被动也能写 `onHit` / `onBlock`：自己的**任何**招打中 / 被防时调。

`info`：`{ damage, combo, x, y, move, kind }`——这一下的伤害（被防是 0）、对手身上的连击数、打中的位置（像素）、造成这一下的招式 id、`'hit' | 'block' | 'justguard'`。

钩子里抛了错：这个技能的钩子从此停用（招式数据还在，对局照常），错误显示在「脚本技能」面板里。

### `api` 的属性

| 属性 | 意思 |
|---|---|
| `api.self` / `api.foe` | 自己 / 对手的角色对象，**可以直接改**。字段见下 |
| `api.build` / `api.foeBuild` | 双方的构成（属性、倍率、会的招）：`stats`、`maxHp`、`dmgPct`、`magPct`、`specials`、`passives`、`moveData` … |
| `api.state` | 整个对局状态：`phase`（`'intro' 'fight' 'roundEnd' 'matchEnd'`）、`frame`、`timer`、`round`、`fighters`、`builds`、`projectiles`、`events` |
| `api.index` | 自己是 0（P1）还是 1（P2） |
| `api.move` | 这一招的数据（被动是 `null`） |
| `api.frame` | 这一招到第几帧 |
| `api.vars` | 自己的变量，**只放数字**（`api.vars.count = 3`）。一回合内留着，换回合清空 |
| `api.SUB` | 100：1 像素 = 100 子像素 |

角色对象（`api.self` / `api.foe`）常用字段：`x` `y`（**子像素**，x 是脚底中心，y 是离地高度）、`vx` `vy`（子像素 / 帧，**世界方向**）、`facing`（1 朝右 / -1 朝左）、`hp`、`meter`（0~2000，1000 一格）、`state`（`idle walkF walkB run crouch jumpSquat air land attack hitstun blockstun airHit knockdown getup ko thrown`）、`stun`（剩余硬直帧）、`move`（`{ id, frame, contact, hit }` 或 `null`）、`combo`（身上的连击数）、`hitstop`、`shield`（护盾剩余帧）、`inputs`（最近的按键位掩码，下标 0 是这一帧，配 `BF.IN` 用）。

状态每帧会被整份复制，**不要往状态里塞函数、对象引用或 `undefined` 以外存不进 JSON 的东西**；自己的数据放 `api.vars`。

### `api` 的函数

`who` 是 `'self'` 或 `'foe'`；不写时回血、攒能量是自己，扣血、硬直、击飞是对手。

| 函数 | 意思 |
|---|---|
| `api.dist()` | 和对手的水平距离（像素）。对手在面前是正的，在身后是负的 |
| `api.height(who?)` | 离地高度（像素），不写是自己 |
| `api.heal(n, who?)` | 回血，不超过体力上限 |
| `api.damage(n, who?)` | 直接扣血：不看防御、不算连击修正；扣到 0 就 KO |
| `api.addMeter(n, who?)` | 加能量（可以是负的），0~2000 |
| `api.useMeter(n)` | 自己的能量够 `n` 就扣掉并返回 `true`，不够返回 `false` |
| `api.setVel(vx, vy, who?)` | 设速度（子像素 / 帧）：`vx` 朝**自己面朝方向**为正，`vy` 向上为正；不想改的传 `null`。速度只在空中起作用（跳起来的招、击飞）；地面上的招想移动用 `move.advance` 或每帧 `moveBy` |
| `api.moveBy(dx, who?)` | 挪位置（像素，朝自己面朝方向为正），不会出场地 |
| `api.stun(frames, who?)` | 让地上的对手进受击硬直 |
| `api.launch(vy?, vx?, who?)` | 击飞（不写用默认速度；`vx` 往自己面朝的方向推） |
| `api.shoot({ move?, x?, y?, vx?, vy?, life? })` | 放一个飞行道具。样子、大小、伤害、硬直看 `move` 那一招的 `projectile`（不写 = 这一招自己；附属招式写名字）；位置（像素，相对自己）、速度、寿命不写就用那一招里写的。不占「只能一发」的名额，每人场上最多 16 个。返回放没放出来 |
| `api.startMove(id)` | 马上改出另一招：内置招式 id、附属招式的名字，不看指令和能量 |
| `api.endMove()` | 这一招到此为止，马上能动 |
| `api.fx(kind?, x?, y?, heavy?)` | 画一个特效（纯表现）：`'hit' 'block' 'clash' 'parry' 'evade' 'super'`；x 相对自己（像素，朝前为正），y 离地 |
| `api.rand(n)` | 0 ~ n-1 的整数。**要随机就用它，不要用 `Math.random()`** |

## 四、附属招式 `parts`

`parts: { 名字: { ...MoveData } }`——自己出不了手、只给脚本用的招式数据：

- 当飞行道具的数据：`api.shoot({ move: '名字' })`。附属招式里写 `projectile`，伤害 / 硬直 / 段位用附属招式自己的。一般配 `free: true`。
- 当改出的招：`api.startMove('名字')`（比如蓄满后换成强化版）。

游戏里的 id 是 `sk_<技能 id>_<名字>`。附属招式打中 / 被防也回调这个技能的 `onHit` / `onBlock`，用 `info.move` 区分是哪一个（`info.move === api.move.id` 是招式本身）。最多 8 个，名字是小写字母 / 数字 / 下划线。

## 五、自带动作 `clip`

不想借现成片段时自己写一段。写了 `clip` 就不用写 `move.anim`。

```js
clip: {
  length: 30,              // 片段帧数，和招式总帧数对上（对不上会按比例拉伸）
  loop: false,
  keys: [                  // [第几帧, 姿势]，中间线性插值
    [0,  BF.POSES.stand],
    [8,  { ...BF.POSES.stand, torso: -95, upper_arm_R: 200, forearm_R: -40 }],
    [12, { ...BF.POSES.stand, torso: -70, upper_arm_R: 85, forearm_R: 0, rootX: 30 }],
    [30, BF.POSES.stand],
  ],
  meta: { ref: 'stand', strike: 'arm_R' },
},
```

- 姿势是「骨骼名 → 角度（度）」。骨骼：`pelvis torso neck head`、`upper_arm_R forearm_R hand_R`、`upper_arm_L forearm_L hand_L`、`thigh_R shin_R foot_R`、`thigh_L shin_L foot_L`。特殊键：`rootX` / `rootY`（整个人挪多少像素）、`yaw`（转身，0 侧身朝前、180 朝后、360 转回来）。
- 从 `BF.POSES.stand`（站）或 `BF.POSES.crouch`（蹲）展开再改，别从空对象写起。没写的骨骼会回到默认角度。
- 肢体角度是相对上一节骨骼的：`torso: -80` 是基本直立，数字更负 = 往后仰；`upper_arm_R: 135` 是架在身前。拿不准就先借现成片段（`anim`），在训练场看着调。
- `meta.ref`：`'stand'` / `'crouch'` = 片段是相对基准站姿的增量，会叠到角色自己的站姿上；`'absolute'` = 整身绝对姿势。
- `meta.strike`：出招的肢体 `'arm_R' | 'arm_L' | 'leg_R' | 'leg_L'`，判定帧会把它的末端拉进判定框（所以大致对就行）。全程在转身的动作不要写 `strike`。
- `meta.override: [骨骼…]`：这些骨骼直接用片段里的值，不随站姿变。`meta.trail: true`：出招时身后画残影。

## 六、常量 `BF`

| | |
|---|---|
| `BF.SUB` | 100 |
| `BF.FPS` | 60 |
| `BF.IN` | 按键位掩码：`UP DOWN LEFT RIGHT LP HP LK HK SP`，例：`api.self.inputs[0] & BF.IN.HP` |
| `BF.CHAR` | 角色常量：`maxHp` 1000、`meterBar` 1000、`gravity`、`jumpVy`、`airHitVy`（默认击飞速度）… |
| `BF.MOTIONS` | 能用的搓招指令 |
| `BF.MOVES` | 全部内置招式的数据（`BF.MOVES.sp_fireball`），可以 `{ ...BF.MOVES.sp_fireball, damage: 100 }` 拿来当底 |
| `BF.POSES` | `{ stand, crouch }` 基准姿势 |

都是只读着用的，别改里面的东西。

## 七、例子

### 蓄力斩：按住越久越疼（每帧钩子 + 变量）

```js
defineSkill({
  id: 'charge_cut', name: '蓄力斩', desc: '按住重拳蓄力，松开斩出去；蓄得越久伤害越高',
  bind: { kind: 'command', dir: 4, button: 'HP' },
  move: { startup: 14, active: 4, recovery: 22, damage: 60, hitstun: 24, blockstun: 16, hitstop: 11, push: 800,
          hitboxes: [{ x: 20, y: 60, w: 110, h: 60 }], anim: 's_hp' },
  onStart(api) { api.vars.power = 0; },
  onFrame(api) {
    // 发生前的那几帧按着重拳就停在原地蓄（最多 60 帧）
    if (api.frame < 10 && (api.self.inputs[0] & BF.IN.HP) && api.vars.power < 60) {
      api.vars.power++;
      api.self.move.frame--;          // 帧不往前走 = 蓄力
    }
  },
  onHit(api, info) { api.damage(api.vars.power * 2); if (api.vars.power >= 60) api.launch(); },
});
```

### 被动：背水（血越少攒能量越快，挨打反震）

```js
defineSkill({
  id: 'last_stand', name: '背水', kind: 'passive',
  desc: '体力低于三成时每秒攒 60 能量；挨打时对手掉 8 点体力',
  requires: { stats: { end: 14 } },
  onTick(api) {
    if (api.state.phase !== 'fight') return;
    if (api.self.hp * 10 < api.build.maxHp * 3) api.addMeter(1);
  },
  onHurt(api, info) { if (info.damage > 0) api.damage(8); },
});
```

### 弹幕：一招放三发散开的飞行道具（附属招式）

```js
defineSkill({
  id: 'fan_shot', name: '扇形弹', desc: '花半格能量，放三发散开的小弹',
  bind: { kind: 'motion', input: '214', button: 'P' },
  requires: { stats: { mag: 14 } },
  move: { startup: 14, active: 1, recovery: 28, damage: 0, hitboxes: [], cost: 500, magic: true, anim: 'sp_fireball' },
  parts: {
    pellet: { startup: 1, active: 1, recovery: 1, hitboxes: [], damage: 35, hitstun: 14, blockstun: 9, hitstop: 5, push: 300, magic: true,
              projectile: { frame: 0, x: 70, y: 95, w: 26, h: 26, vx: 800, life: 70, look: 'star', free: true } },
  },
  onFrame(api) {
    if (api.frame !== 14) return;
    for (const vy of [220, 0, -220]) api.shoot({ move: 'pellet', vy });
  },
});
```

## 八、交付前检查

1. 每个 `defineSkill` 有 `id`、`name`，招式有出招方式（`bind` 或 `move` 里的 `motion / command / followUp`），被动没有 `move`。
2. `motion.input` 在允许的 8 个里；超必杀配 `236236` / `214214`。
3. 判定框朝前（x 为正）、在人够得着的高度；有判定的招 `active ≥ 1`，多段的 `active` 够长。
4. 钩子里只用 `api` 和 `BF`；随机用 `api.rand`；变量只放数字、放在 `api.vars`。
5. 改别人状态前想清楚 KO 和回合结束：扣血用 `api.damage`（它会处理 KO），别直接把 `hp` 写成 0。
6. `onFrame` 里每帧都放飞行道具、每帧都 `startMove` 这类写法会刷屏或卡住角色，要有条件（某一帧、某个变量）。
7. 让玩家上传后去训练场（`play.html?mode=training`，按 `0` 能量全满、`1` 看判定框）实际打一遍；面板里有没有报错。
