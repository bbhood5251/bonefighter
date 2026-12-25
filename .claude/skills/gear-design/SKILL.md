---
name: gear-design
description: 给 Bone Fighter 设计/新增内置装备（EquipItem）：属性数值、标签、挂点、SVG 图片、声音，以及装备如何进入技能解锁、成套配装和爬塔掉落。新增或修改 src/data/equipment.ts、public/equipment/*.svg、scripts/gen-gear.cjs、src/data/kits.ts 时使用。
---

# 装备设计（Bone Fighter）

装备 = 外观（贴在骨骼上的图片）+ 属性（`Stats`）+ 标签（解锁技能、决定材质声音）。
装备本身不带招式；招式全部由「技能规则」按标签/部位/属性解锁，见 `skill-design` skill。
所以设计一件装备，主要是在决定：**它给哪套技能凑条件，代价是什么**。

## 涉及的文件

| 文件 | 作用 |
|---|---|
| `src/equipment/types.ts` | `EquipItem` / `EquipPart` / `EquipSlot` 类型，插槽与图层说明 |
| `src/data/equipment.ts` | `BUILTIN_ITEMS` 内置装备列表，`head/torso/back/pair/part` 帮助函数 |
| `public/equipment/<id>.svg` | 装备图片（由 `scripts/gen-gear.cjs` 生成） |
| `scripts/gen-gear.cjs` | 赛博废土画风的 SVG 生成脚本：`node scripts/gen-gear.cjs public/equipment` |
| `src/data/kits.ts` | 成套配装（电脑对手挑一套；`blurb` 里的招式名会被测试核对） |
| `src/ui/skillText.ts` | `TAG_NAMES`：标签的中文名（新标签要加） |
| `src/audio/resolve.ts` | `MATERIALS`：标签 → 默认材质声音 |
| `src/tower/run.ts` | 爬塔掉落：直接从 `BUILTIN_ITEMS` 抽，按品级加属性 |
| `src/equipment/registry.ts` | 自定义装备（编辑器做的）的读写与 `sanitizeItem` |

## EquipItem 字段

```ts
{ id: 'claws', name: '钢爪', slot: 'hands',
  stats: { str: 3, agi: 3, end: 0, wgt: 2 },
  tags: ['blade', 'claw'],
  parts: [pair('hand_R', 'claws', [5, 11])],
  sounds?: { swing: 'whoosh_blade' },   // 可选，覆盖标签材质声音
  wield?: [...],                         // 可选，招式带 wield 时画在出招手上
}
```

- `id`：小写+下划线，同时是图片文件名（`/equipment/<id>.svg`）。不能以 `custom_` 开头（自定义/爬塔战利品专用）。
- `slot`：`head | torso | back | arms | hands | legs | feet`，每个部位只能穿一件。
- `parts`：一件装备可以有多张图，每张贴在一个**骨骼插槽**上（`hand_R`、`forearm_R`、`shin_R`、`foot_R`、`head`、`torso`、`back`……见 `SKELETON_SLOT_NAMES`）。四肢装备用 `pair(...)`（`symmetric: true`，自动贴到 `_L` 侧并压暗）。

## 属性数值

角色基础属性 `{ str: 10, agi: 10, end: 10, wgt: 10, mag: 10, tech: 0 }`，全身装备属性相加（`mag`、`tech` 可以不写，不写就是 0）。公式在 `src/logic/build.ts` 的 `computeBuild`（全部整数）：

| 属性 | 影响 |
|---|---|
| 力 str | 伤害倍率 `100 + 1.5×Δ`%（70~170），能量获取 `100 + 4×Δ`%（60~200） |
| 敏 agi | 移动/跑/跳速度、后跳距离与无敌帧、普通技收招减帧（每 8 点 -1，最多 -3） |
| 耐 end | 体力 `1000 + 10×Δ`（最低 600） |
| 重量 wgt | 变慢、跳低落快，但击退/击飞变小；**总重量超过 50 额外大幅减速** |
| 魔 mag | 魔法招式（`MoveData.magic`）的伤害倍率 `100 + 2×Δ`%（70~180）；魔法技能的解锁门槛（炎柱 18、地雷 20、瞬身 / 炎缚 / 陨炎弹 22、护盾 24） |
| 科技 tech | 角色本身是 0，只有高科技装备（动力甲）给。不影响数值，只做科技技能的解锁门槛（受身 5）。动力甲各件 1~2、动力背包 3（全套 10）：科技技能的思路是「背着动力背包 + 凑科技」。描边颜色薄荷绿 |

现有装备的数值区间（做新装备时对齐）：

| 类型 | 典型属性 | 例子 |
|---|---|---|
| 轻装（风/布） | agi +3~5，wgt 1~3 | 疾风靴 `0/5/0/1`，忍者头巾 `0/4/0/1` |
| 均衡 | 两项 +1~3，wgt 2~4 | 钢爪 `3/3/0/2`，皮甲 `1/1/4/4` |
| 进攻 | str +3~6，常带 agi -1~-2 | 铁拳套 `6/-1/1/5`，背负大剑 `6/-2/0/10` |
| 重甲（金属/重型） | end +5~10，agi -1~-2，wgt 6~12 | 铁胸甲 `0/-2/10/12`，铁盔 `0/-1/5/6` |
| 法师 | mag +2~5，力敏 0 或负，wgt 1~3 | 绯红法师·咒文手套 `-1/0/0/1` 魔 5 |

「魔」只给法师路线的装备。近战装备顶多每件 +1（炎拳一套魔 14，够不着任何魔法门槛）——魔是用来把「会放火的格斗家」和「法师」分开的，别到处发。

经验规则：
- 一件装备属性**正值总和约 6~10**，越强的加成越要用重量或负敏捷付代价。
- 技能门槛常见 14~22（如升龙 str 16，追爪 agi 18，再生 end 34）。设计新装备时算一下：它和哪几件搭配能刚好跨过某个门槛，这就是配装的乐趣。不要让单件装备直接跨过高门槛。
- 爬塔会在此基础上按品级加属性（`tierBonus`：主属性每级 +2，极品额外加），基础值不要做得太满。

属性还决定**描边的颜色**（`src/equipment/rim.ts`）：装备轮廓外面泛一圈主属性颜色的光——力红、敏青、耐金、魔紫（正值里最大的一项，并列按 力 > 敏 > 耐 > 魔；没有正值的不描）。成套装备想要统一的光色，就让多数部件的主属性一致。

## 标签

现有标签（`TAG_NAMES`）：`metal 金属, heavy 重型, wind 风, cloth 布, fire 火, leather 皮革, wings 羽翼, blade 利刃, fist 拳套, claw 爪, kick 踢, blood 血, shield 盾, tech 科技`。

`tech` 目前用来开一键技能槽（1 件 +1、2 件再 +1），现有战术目镜（头）、神经臂环（手臂）。
`jet` 是后背的形态标签：解锁「喷射跳」（每次跳跃一次：空中 ↑ 挺身喷火往上冲；→→ / ←← 悬空向前 / 向后冲刺），起跳声音 `jump_jet`。
带喷口的装备在部件上写 `thrusters: [[x, y], ...]`（图片像素坐标），喷射跳时 rig 会从这些点沿图片 +y 方向喷火（见动力背包）。喷口不朝 +y 的写 `thrustDir`（度，从 +y 顺时针转；喷气腿甲的喷口在小腿后面、朝脚踝偏后，写 -60）。带 `jet` 标签的背部、腿部各给一次喷射跳，叠加起来一跳能喷几次。

生产商：装备可写 `maker`（id 见 `src/equipment/makers.ts`），只用来分类和筛选，不影响属性和技能。不写 = 卡卡智能；裁剪风格（位图部件）的苍星裁剪系列是小大厂 `xiaodachang`。

助力：装备可写 `carry: 30`（%），穿着它时全身其他装备的正重量合计减这么多（`registry.ts` 的 `carryRelief`，最多 50，多件取最大）。动力背包靠它：本身重 8，只有其他装备够重（约 27 以上）才划算，所以重甲背它变轻、轻装背它变重。

全罩头盔：`head(name, pivot, true)`（部件带 `hidesHair: true`），角色的莫西干就不画了，免得从头盔里戳出来。

`cyborg`（义体）是铁舞竞速义体的主题标签（6 件）；`wheel`（轮，足部）和 `palm`（掌，手部）是形态标签，分别解锁疾轮突系列和见势掌。

一件装备可以贴好几张图：例如动力甲·肩甲 = 上臂的肩甲 `pair('upper_arm_R', ...)` + 前臂的护臂 `pair('forearm_R', ...)`。成套装备参考「钢誓动力甲」（`pa_*`）。

标签有两种用途，要分清：
1. **主题标签**（按件数计）：`fire / wind / heavy / blood / metal`，规则写 `tags: { fire: 2 }` = 全身至少 2 件带 fire。一个主题至少要有 3~4 件装备分布在**不同部位**，否则凑不齐。
2. **形态标签**（按部位判断）：`fist / claw / kick / shield / wings / blade`，规则写 `slotTags: { hands: ['claw'] }` = 手部那件必须带 claw。

先在 `src/data/skills.ts` 里搜一下这个标签被哪些规则用到（`grep -n "fire" src/data/skills.ts`），确认新装备会解锁/凑出什么。

新增标签时：
- 在 `TAG_NAMES` 加中文名（配装面板、出招表显示用）。
- 想要默认声音，在 `src/audio/resolve.ts` 的 `MATERIALS` 加一行（排在前面的优先）。
- 一个没有任何规则使用的标签只影响声音，记得同时去设计规则（`skill-design`）。

## 图片与挂点

**外部画师 / 绘图模型做的图走素材库**（`public/gear-assets/`，见 `docs/gear-assets.md`）：放一份和部件同名的素材就会顶掉下面说的生成图，支持 4 倍 PNG；`part()` 里的名字就是素材名。下面是用代码画原版图的做法。

画风：**赛博废土**。深色描边 `#0b0a10`，枪铁/镀铬渐变，锈斑和铆钉，一两道霓虹灯条（宽而半透明的光晕 + 细亮芯）。主题色：fire `#ff5a1f`，wind/青 `#28f0b4`/`#1fe4ff`，blood `#ff2a4a`，琥珀 `#ffb21f`。

做法：在 `scripts/gen-gear.cjs` 里按部位分组加一个 `items.<id> = svg(w, h, defs, body)`，用现成的 `P / line / neon / dot / rivet / rust / lg / rg` 帮助函数，然后运行
```bash
node scripts/gen-gear.cjs public/equipment
```
（会覆盖全部内置图片，改完用 `git diff --stat public/equipment` 确认只变了预期文件。）

图片朝向和尺寸约定（单位 = 世界像素）：
- **四肢**（手/前臂/小腿/脚）：横向画，**左端是关节**，向右沿骨骼方向延伸。参考尺寸：手 22~26×20~26，钢爪 44×22，前臂 28×18~26，小腿 42~44×18~20，脚 28~30×18~22。
- **头 / 身体**：竖直画、面朝右，用 `head(...)` / `torso(...)`（自动 rotation 90）。头 44~50×44~48，身体 48~52×60~68。
- **后背**：用 `back(name, pivot, rotation = -90, offset)`，图层 `behind`；offset 的 y 可把它挪离脊柱。披风 54×84，羽翼 80×80，大剑 22×100。
- `pivot` 是图片上对准关节的像素点（例如手套的手腕处）。和同部位已有装备对齐最省事。
- 图层：`behind` 整个角色后面，`under` 本部位身体下面，`over`（默认）盖住本部位，`front` 整个角色最前面。
- 武器类可以加 `wield`：slot 写 `'hand'`，在招式带 `wield: true`（通常来自 modifier 规则）时画在出招的手上，见 `sword_back`。

**性能约定**：SVG 里不要用 `filter`（模糊/阴影），发光一律用叠描边。渲染端也不允许 per-stroke `ctx.filter` / `shadowBlur`。

画完要在游戏里看：`npm run dev`，打开 `editor.html` 载入这件装备逐帧检查各动画，或在 `play.html` 按 `6` 配装看实战效果。

## 会动的小零件

部件可以带**动图**（`frames: ['/equipment/<名字>_a1.svg', ...]`，`fps`）：接在 `image` 后面循环播的几帧，画布、挂点和原图一样，只画会动的那一小块不一样。在 `gen-gear.cjs` 里加 `items.<名字>_a1`、`_a2`，在 `equipment.ts` 里写 `{ ...head('crown_flame', [22, 40]), frames: [...], fps: 9 }`（现成的例子：炎冠的火苗）。只在侧面播，斜对镜头时停在 45 度图上。部件也可以带**状态图**（`faces: { attack, hurt, down, win }`，头上的就是表情）。都是纯表现，不进模拟、不用升协议版本。

**装备耐久与部位破坏**（`src/logic/gear.ts`）：每件装备的耐久 = `300 + 重量 × 30 + 耐 × 25`（手臂、腿 ×1.5），挨打和防御都扣；打坏了属性不变，但这个部位按 `slotTags` 绑定的技能失效，整场不恢复。设计带形态标签的装备（翅膀、喷射背包、剑、拳套、爪、踢、轮）时要想它多耐打：重量和耐就是它的命，太轻的招牌装备很快会被拆掉。画面上内置装备不用做任何事——游戏自己在图上生成裂纹。想要专门的样子就给部件写 `damaged` / `broken`（破损图 / 崩坏图，`/equipment/<名字>_d1.svg`、`_d2.svg`，画布和原图一样）。

## 声音（可选）

优先级：装备 `sounds` 指定 > 装备标签材质（`MATERIALS`）> 招式自带 `sound` > 默认。
时机 `SoundCue`：`swing / hit / projectile`（看出招的手脚），`block / hurt`（看防守方护甲），`jump / land`（看背/腿/脚）。
可用音效 id 在 `src/audio/presets.ts` 的 `SOUND_PRESETS`；新音效要在 `src/audio/synth.ts` 写合成配方。

## 接入其他系统

- **成套配装**（`src/data/kits.ts`）：新主题装备凑齐后可以加一套 `Kit`。`blurb` 用「、」「·」分隔写这套能用的招式名，`tests/kits.test.ts` 会核对每个名字确实解锁了。
- **爬塔**：`BUILTIN_ITEMS` 里的装备自动进入掉落池，不需要额外登记；路线上显示 `tierLabel` 名字（`铁拳套+1`、`极·铁拳套`）。
- **联机**：装备随配装一起同步（builds 在 GameState 里）。只改装备数据不需要升协议版本；改了 `computeBuild` 公式或模拟逻辑要升 `src/net/protocol.ts` 的 `PROTOCOL_VERSION`。

## 检查清单

1. `BUILTIN_ITEMS` 加条目；id 与 svg 文件名一致。
2. `gen-gear.cjs` 加图并生成；SVG 无 `filter`。
3. 新标签 → `TAG_NAMES`（和需要的 `MATERIALS`）。
4. 确认它参与了哪些规则；必要时配合 `skill-design` 加规则。
5. 跑测试和类型检查：
   ```bash
   npm test
   ```
   ```bash
   npm run build
   ```
   有些测试按装备组合断言解锁结果（`tests/m3.test.ts`、`skills2.test.ts`、`kits.test.ts`），失败时先判断是测试写死了旧列表还是装备真的破坏了某套配装。
6. 浏览器里看外观：`editor.html` 逐帧、`play.html` 实战。
7. docs/DEVELOPMENT.md 的「装备」一节如有新机制要补充。

## 45 度图（转身时用，内置装备必须有）

角色转身、斜对镜头时，部件会从侧面图换成 45 度图。**每张内置装备图都要配一张**：`src/data/equipment.ts` 的 `part()` 给所有部件自动挂上 `<名字>_q.svg`，`tests/yaw.test.ts` 会检查文件存在、画布和侧面图一样大。自制装备在装备编辑器里可以给每个部件另传一张（「45 度图」一行，预览用「转身」滑块看），没传的转身时用侧面图。

- 在 `scripts/gen-gear.cjs` 末尾加 `items.<名字>_q = svg(...)`：画布尺寸、朝向（面朝右）、挂点都和侧面图一样，所以不用另写 `pivot45`。渐变 id、配色沿用侧面图的。
- 画法要点（照着同类的现成例子改）：
  - **头 / 身体**：正面的东西（目镜、宝石、衣襟、胸口的核）从右边缘挪到中间偏右，并且变宽或变成两个（两只眼、两片衣襟）；远侧（左边）用 `shadeQ(...)` 压暗一条。
  - **手**：指节那一面变宽，能看到完整的指节板；手背缩短。
  - **足**：鞋头变短变圆，加一块正对镜头的鞋头护片。
  - **手臂 / 腿上的筒状护甲**：轮廓不变，表面的细节整体往一侧挪 1~2 像素，另一侧用 `shadeQ` 压暗一条；护膝这类凸起的部分放大一点。
  - **后背**：露出一点另一侧或侧面（另一只翅膀、披风的里子、背包的侧板）。带 `thrusters` 的喷口位置不能动。
- 改完运行 `node scripts/gen-gear.cjs public/equipment`，再 `npm test`。
- 背面没有单独的图：背朝镜头时复用 45 度图，所以面具、目镜这类只有正面才有的东西在背面也会看到，这是已知的简化。
