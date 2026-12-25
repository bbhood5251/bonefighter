# 裁剪躯体：生图提示词模板

给绘图模型用，出「只有身体、不带装备」的原画，裁成躯体皮肤（`skin` 槽，例子见 `src/data/equipment.ts` 的 `gc_body`）。
装备另外出图、盖在躯体上，所以躯体上**不能画任何装备**，否则和装备重复。

**当前用的是下面「三张图」这一套**（固定版式，拆图脚本按行列认部件）。后面的 A~D 是旧版，留着备查。

## 三张图，按换的频率分

| 图 | 内容 | 多久出一次 |
|---|---|---|
| 1 躯体图 | 躯干、胯、头底、四肢、手、脚（侧面 + 45 度） | 一种性别身材出一次，所有角色共用 |
| 2 头图 | 8 个带表情的头（侧面 4 个 + 45 度 4 个） | 每个角色一张 |
| 3 发型图 | 发型（侧面 + 45 度），前发和后面的长发分开 | 每个角色一张 |

## 怎么用

1. 先出 **1 躯体图**，满意为止。
2. 出 2、3 时把躯体图作为**参考图**传给模型（画风、肤色、线条跟它走）。
3. 方括号里的内容按角色改，别的不动：版式（几行、每行几个、顺序）是拆图脚本认部件的依据，改了就要手工认。
4. 尺寸：竖图 3:4，长边尽量 ≥ 2048。
5. 拿到图先核对三件事：每行个数对不对、背景是不是纯平的灰（没有渐变、暗角）、有没有两块粘在一起。不对就重出，比后期修省事。

## 共用段落

**体型（选一行填进 CHARACTER）**

```
女·纤细： an original young adult woman, slim athletic build, narrow shoulders, long legs
女·结实： an original young adult woman, toned sturdy athletic build, defined shoulders and thighs
男·标准： an original young adult man, lean athletic build, medium shoulders, flat chest
男·魁梧： an original adult man, broad heavy muscular build, wide shoulders, thick neck, thick limbs
```

**STYLE（三张图一字不改地用同一段）**

```
STYLE (identical for EVERY piece): flat anime cel shading, exactly two tones per colour
(base + one shadow), thin uniform dark-brown outline of constant thickness, crisp hard edges.
No gradients, no soft shading, no muscle or wrinkle detail lines, no texture, no glow,
no cast shadows, no ground shadows. Flat orthographic drawing, no perspective.
LAYOUT RULES: every piece is SEPARATE with a clear empty gap around it (at least 5% of the
image width); nothing touches or overlaps. Pieces of one row sit on one straight horizontal
line, evenly spaced, in exactly the order listed, left to right. Exactly the listed number
of pieces per row, no extras, no duplicates, no full-body figure.
No text, no labels, no numbers, no arrows, no grid lines, no frames.
BACKGROUND: one perfectly flat solid mid-grey (#808080) across the whole image,
no gradient, no vignette, no darker corners.
```

## 1 躯体图（5 行：3 / 3 / 4 / 6 / 4）

```
A body PART SHEET for a 2D cutout (paper-doll) skeletal animation rig, like the separated
limb sprites used by Spine / DragonBones. Portrait 3:4 image, exactly 5 rows.

CHARACTER: [体型那一行], [fair light] skin.
Every piece is a BARE BASE BODY: the head is completely BALD with a BLANK face (no eyes,
no eyebrows, no mouth; only the nose bump and the ear). The body wears ONLY a plain
skin-tight [dark charcoal] [sleeveless crop top and short shorts / short shorts only (bare
chest)], flat colour, no logos, no seams. Bare arms, legs, hands and feet.
No armour, jacket, gloves, shoes, socks, belt, jewellery, headset or weapons.
The body is drawn SLIM AND CLOSE-FITTING, like a mannequin that clothes will be layered on.

HOW THE PIECES JOIN (most important): the pieces overlap at round joints like a jointed
doll. NO piece shows a flat cut or a cross-section: no visible "sliced" oval faces, no
hollow openings. Every end that meets another piece is a smooth closed ROUNDED end in
plain skin colour (or clothing colour), as if the limb simply continued and was rounded off.

POSTURE of the torso pieces: standing perfectly UPRIGHT like a soldier at attention, spine
vertical, NOT leaning, chest NOT pushed forward, shoulders NOT pulled back. Seen from the
side, the centre of the shoulder joint, the neck and the hip joint are on ONE vertical line.

ROW 1 — 3 pieces, strict SIDE VIEW facing RIGHT, upright:
(1) bald blank HEAD with a short neck that ends in a rounded bottom.
(2) TORSO with NO arms and NO head: from the base of the neck down to BELOW the navel
    (it includes the whole belly), bottom end rounded. Where the arm attaches there is a
    smooth round SHOULDER BALL in skin colour, directly below the neck, not behind it.
(3) PELVIS with NO legs: from the waistband of the shorts down to the bottom of the shorts,
    only a thin strip of skin above the waistband, rounded top.

ROW 2 — the same 3 pieces in the same order, turned ONLY SLIGHTLY toward the viewer:
about 25 degrees away from the side view. It is still almost a side view: the character
still faces RIGHT, the near shoulder is still close to the middle of the torso, and only a
narrow sliver of the far side (far eye socket area, far shoulder, far hip) becomes visible.
NOT a front view, NOT a classic three-quarter portrait. Same size, same height as row 1.

ROW 3 — 4 limbs, SIDE VIEW, each perfectly straight and lying HORIZONTAL with the body-side
joint on the LEFT, BOTH ends smoothly rounded like a capsule, even width:
UPPER ARM (shoulder left) · FOREARM (elbow left) · THIGH (hip left; the first third is
covered by the shorts leg) · SHIN (knee left).
The THIGH and the SHIN are LONG: each one is almost as long as the torso piece is tall.
The UPPER ARM and FOREARM are each about 60% of that length.

ROW 4 — 6 HANDS, bare, each horizontal with a short rounded WRIST on the LEFT and the
fingers pointing RIGHT, all the same size:
closed fist, back of the hand · closed fist, palm side · open flat hand, back of the hand ·
open flat hand, palm side · grip hand curled around an invisible vertical handle with a
clear hole through it · closed fist turned slightly toward the viewer.

ROW 5 — 4 FEET, bare, each horizontal with a short rounded ANKLE at the top-LEFT and the
toes pointing RIGHT, all the same size:
flat foot, outer side · flat foot, inner arch side · pointed foot with the toes stretched
in line with the shin (kick pose) · flat foot turned slightly toward the viewer.

PROPORTIONS — rows 1 to 3 are drawn at ONE scale, as if cut from a single standing figure
about 7 heads tall with long legs: the head (without neck) is about 60% as tall as the
torso piece; shoulder-to-hip 46, upper arm 27, forearm 25, thigh 40, shin 40.
No chibi, no oversized head.
Rows 4 and 5 are drawn larger for clarity: a hand about two thirds as long as the head
is tall, a foot about as long as the head is tall.

[STYLE block]
```

## 2 头图（2 行：4 / 4）

把躯体图作为参考图。脸直接画在光头上（整颗头一张图，游戏里按表情整张换），不带头发。

```
Using the reference image as the exact art style, skin tone and outline, draw a HEAD
EXPRESSION SHEET for the same 2D cutout rig. Portrait 3:4 image, exactly 2 rows of 4 heads.

CHARACTER: [an original young adult woman], [fair light] skin.
Every head is completely BALD (no hair at all, hair is a separate asset), with a short neck
stump, upright. All 8 heads are EXACTLY the same size and the same skull shape; only the
facial expression changes. [Large bright blue] eyes, [thin white] eyebrows.
[Optional: a small scar across the left eyebrow / freckles / ...]

ROW 1 — strict SIDE VIEW facing RIGHT (one eye visible, nose on the silhouette edge):
neutral calm · attacking: mouth open shouting, brow lowered · hurt: eye squeezed shut,
teeth clenched · winning: relaxed confident smile.

ROW 2 — the same 4 expressions in the same order, at an angle halfway between front view
and right-side view: BOTH eyes visible (the far eye narrower), the nose inside the face
outline, the far cheek visible, one ear visible.

Expressions must read clearly at small size: change the eyebrows, eyelids and mouth shape
strongly, keep the head outline identical.

[STYLE block]
```

## 3 发型图（2 行：2 / 2）

把躯体图（最好再加头图）作为参考图。没有长发 / 马尾 / 辫子的发型，把每行第二块删掉，行数不变（2 行：1 / 1）。

```
Using the reference image as the exact art style and outline, draw a HAIR SHEET for the
same 2D cutout rig. Portrait 3:4 image, exactly 2 rows.

HAIRSTYLE: [long pure white hair with pale ice-blue tips, side-swept fringe, one high
ponytail reaching the waist].
The hair is drawn as a HOLLOW WIG: NO head, NO face, NO skin, NO neck inside or under it.
Sized to fit the bald head of the reference image exactly.
The hair is split into TWO separate pieces with a clear gap between them:
(a) the CAP: everything that sits on the skull, including the fringe and side locks;
(b) the TAIL: the long hanging part ([ponytail]) on its own, hanging straight DOWN,
    with its attachment end at the TOP.

ROW 1 — strict SIDE VIEW facing RIGHT: CAP · TAIL.
ROW 2 — the same two pieces at an angle halfway between front view and right-side view
(the fringe spreads across the forehead, both side locks visible): CAP · TAIL.

[STYLE block]
```

## 旧版（A~D，备查）

下面是最早的两张图 / 一张图全出的写法，新图不要再用。

出两张图：A 身体部件，B 手和脚。两张用同一段「角色设定」和「画风」，保证是同一个人。

### 旧版的用法

1. 改「角色设定」里方括号的内容（肤色、体型、性别、底衣颜色）。
2. 先出 A，满意后把 A 作为参考图再出 B（保证肤色、线条一致）。
3. 出图尺寸越大越好（长边 ≥ 2048）。游戏里 1 像素对应原图约 4 像素。

### 角色设定（两张图共用，按需改）

```
CHARACTER: an original [young adult woman / man], [slim athletic] build, [light warm] skin tone.
Completely bald head with no hair, no eyebrows drawn as hair tufts, no face details at all
(blank face: no eyes, no mouth, only the nose bump and ear shape).
Wearing ONLY a plain skin-tight base layer: a [dark charcoal] sleeveless crop top and
[dark charcoal] short shorts, flat colour, no logos, no seams, no patterns.
Bare arms, bare legs, bare hands, bare feet.
NO armour, NO jacket, NO gloves, NO boots, NO socks, NO belt, NO jewellery, NO headset,
NO weapons, NO accessories of any kind.
```

### 画风（两张图共用）

```
STYLE: 2D game sprite sheet, clean anime cel shading with two tones per colour (base + one shadow),
uniform dark outline of constant thickness around every shape, crisp hard edges, no gradients,
no texture, no glow, no cast shadow, no ground shadow, no motion blur.
Flat orthographic view, no perspective, no foreshortening.
BACKGROUND: one solid flat mid-grey (#808080), nothing else, no grid, no labels, no text, no borders.
```

## A：身体部件图

```
A character part sheet for a 2D cutout (paper-doll) skeletal animation rig.
Every body part is drawn SEPARATELY, laid out in a tidy grid with a clear empty gap
(at least 8% of the image width) between any two parts. No part touches or overlaps another.

[CHARACTER block]

Draw each of these parts as its own isolated piece, all in strict SIDE VIEW facing RIGHT:
1. HEAD — bald, blank face, with the neck stump below it. Upright.
2. TORSO — from shoulders to waist, wearing the crop top, upright. No arms attached:
   show a clean round shoulder socket.
3. PELVIS — waist to top of thighs, wearing the shorts, upright. No legs attached.
4. UPPER ARM — shoulder to elbow, perfectly straight, lying HORIZONTAL with the shoulder
   end on the LEFT. Both ends finished as full round caps.
5. FOREARM — elbow to wrist, straight, horizontal, elbow on the LEFT. Round caps on both ends.
6. THIGH — hip to knee, straight, horizontal, hip on the LEFT. The top third is covered by
   the shorts leg. Round caps on both ends.
7. SHIN — knee to ankle, straight, horizontal, knee on the LEFT. Round caps on both ends.

[可选，想同一张图里把头发和脸也出了就加上；它们是独立部位，头本身仍然是光头]
Then a third row, drawn as separate pieces at the same scale as the head, NOT placed on the head:
- HAIR — [hair description], as a hollow wig seen from the side facing right, and again in
  three-quarter view. Any long tail or ponytail hangs straight DOWN.
- FACE — just the facial features ([eye colour] eyes, eyebrows, small mouth) on a skin-coloured
  face patch, side view facing right and three-quarter view, plus three more expressions
  in three-quarter view: attacking (shouting), hurt (eyes shut), winning (smiling).

Proportions (all parts drawn at one consistent scale): head height 24, neck 8, torso 46,
upper arm 27, forearm 25, thigh 40, shin 40. Limbs are even-width tubes, not tapering to a point.
Natural proportions, about 6.5 heads tall, no chibi, no exaggeration.

[STYLE block]
```

## B：手和脚

```
A hand-and-foot part sheet for the same character as the reference image, for a 2D cutout
skeletal animation rig. Same skin tone, same outline thickness, same shading.
Every piece is drawn SEPARATELY in a tidy grid with clear empty gaps; nothing overlaps.
Bare skin only: no gloves, no rings, no shoes, no socks.

HANDS — each one horizontal with the WRIST on the LEFT and fingers pointing RIGHT,
ending in a short round wrist stump. Draw each pose TWICE: once showing the BACK of the hand,
once showing the PALM side:
1. closed fist
2. open flat hand, fingers together, thumb visible
3. grip hand, fingers curled around an invisible vertical handle, with a clear hole
   where the handle passes through
Plus one closed fist in three-quarter view.

FEET — bare, each one horizontal with the ANKLE on the LEFT (ankle stump as a round cap
on top-left) and toes pointing RIGHT. Draw each pose TWICE: outer side and inner (arch) side:
1. flat foot standing on the ground, side view
2. pointed foot, toes stretched in line with the shin (kick pose), side view
Plus one flat foot in three-quarter view, toes toward the viewer and slightly tapered.

Proportions at the same scale as the body sheet: hand length 9 against a forearm of 25
(draw hands about 1.4x that for readability), foot length 16 against a shin of 40.

[STYLE block]
```

## C：45 度视角（转身时用）

单独出一张，把 A 当参考图传进去。不要写「45 度、面朝右、一样大」——模型会直接把侧面图复制一遍；要逐个写出转过来以后能看到什么。

```
Using the reference image as the exact character and style, draw a NEW sheet of the same
parts seen from a different angle: halfway between a front view and a right-side view
(the character's body is rotated so we see the front AND the right side at once).
Do NOT copy the side-view drawings. Every piece must clearly show the rotation.

Each piece is drawn SEPARATELY with clear empty gaps, upright, same scale and same
height as in the reference:

1. HEAD (bald, blank face) — the nose is INSIDE the face outline, not on the silhouette edge.
   The far cheek and far side of the jaw are visible. One ear fully visible, the back of the
   skull shorter than in side view. Neck stump below.
2. HEAD WITH FACE, four copies — same angle, BOTH eyes visible (the far eye narrower),
   both eyebrows, mouth off-centre toward the right. Expressions: neutral, attacking
   (shouting), hurt (eyes shut), winning (smiling).
3. TORSO in the crop top — BOTH shoulder sockets visible (near one large, far one a narrow
   sliver), the chest wider than in side view, part of the flat front of the stomach visible.
   The bottom edge is a closed flat cut, not an open hole.
4. PELVIS in the short shorts (with short legs, NOT briefs) — both leg openings visible,
   the front of the hips visible, the far hip partly hidden. The waist is a closed flat top,
   not an open hole showing the inside; the leg openings are filled, not hollow.
5. HAIR ([hair description]) as a separate hollow wig at the same angle, with NO face and
   NO head inside it — the fringe covers the forehead across both sides, the ponytail hangs
   straight down behind.
6. One closed FIST showing the BACK of the hand, and one flat bare FOOT seen from the
   front-right with the toes pointing right and toward the viewer.

Same skin tone, same [dark charcoal] base layer, same thin uniform dark outline, same flat
two-tone cel shading as the reference (no extra muscle lines, no soft shading).

[STYLE block]
```

## D：一张图全出（画风最统一，优先用这个）

分开出图容易画风对不上，换模型时先试这一段。出图尺寸尽量大（长边 4096 最好），方图或 4:3。
模型画漏了哪一行，再用 A / B / C 单独补那一行，并把这张当参考图。

```
A complete character PART SHEET for a 2D cutout (paper-doll) skeletal animation rig,
all drawn by one artist in ONE consistent style. 6 rows on a single image.
Every piece is SEPARATE: clear empty gap around each one, nothing touches or overlaps.
No full-body figure anywhere. No text, no labels, no numbers, no arrows, no grid lines.

CHARACTER: an original [young adult woman], [slim athletic] build, [fair light] skin.
Body pieces are BALD with a BLANK face (only nose bump and ear). The body wears ONLY a
plain skin-tight [dark charcoal] sleeveless crop top and [dark charcoal] short shorts
(shorts with short legs, not briefs). Bare arms, legs, hands, feet.
No armour, jacket, gloves, shoes, socks, belt, jewellery, headset or weapons.

ROW 1 — SIDE VIEW facing right, upright:
bald blank HEAD with neck stump · TORSO (shoulders to waist, no arms, closed flat bottom) ·
PELVIS (waist to top of thighs, no legs, closed flat top).

ROW 2 — SIDE VIEW limbs, each perfectly straight and lying HORIZONTAL, joint end on the
LEFT, both ends rounded like a capsule, even width:
UPPER ARM · FOREARM · THIGH (top third covered by the shorts leg) · SHIN.

ROW 3 — the same three pieces as row 1, redrawn from a different angle: halfway between
front view and right-side view. NOT a copy of row 1. On the head the nose sits inside the
face outline and the far cheek is visible; on the torso both shoulders are visible and the
chest is wider; on the pelvis both leg openings are visible and filled, not hollow.

ROW 4 — FACES, each on its own bald head, same head size as row 1:
side view neutral · side view shouting · side view eyes shut in pain · side view smiling ·
then the same four expressions at the row-3 angle with BOTH eyes visible.
[Large bright blue] eyes, [thin white] eyebrows.

ROW 5 — HAIR as a hollow wig with NO head and NO face inside it:
[long pure white hair with pale ice-blue tips, side-swept fringe, one high ponytail to the
waist hanging straight down] — once in side view facing right, once at the row-3 angle.

ROW 6 — HANDS and FEET, bare, each horizontal with the wrist / ankle on the LEFT:
closed fist (back of hand) · closed fist (palm side) · open flat hand (back) ·
open flat hand (palm) · grip hand curled around an invisible vertical handle ·
flat foot side view (outer side) · flat foot (inner arch side) ·
pointed foot with toes stretched (kick) · flat foot at the row-3 angle, toes toward viewer.

PROPORTIONS, one consistent scale for rows 1-3: head 24, neck 8, torso 46, upper arm 27,
forearm 25, thigh 40, shin 40, foot 16, hand 9. Natural, about 6.5 heads tall, no chibi.
Hands and feet in row 6 may be drawn 1.5x larger for clarity.

STYLE (identical for EVERY piece on the sheet): flat anime cel shading, exactly two tones
per colour (base + one shadow), thin uniform dark outline of constant thickness, crisp hard
edges. No gradients, no soft shading, no muscle or wrinkle detail lines, no texture,
no glow, no cast shadows. Flat orthographic drawing, no perspective.
BACKGROUND: one solid flat mid-grey (#808080) and nothing else.
```

## 为什么这样写（改模板时对照）

| 要求 | 原因 |
|---|---|
| 光头、空白脸 | 脸（`face`）、头发（`hair`）是独立部位，另外出图 |
| 只穿深色紧身底衣 | 装备盖在上面；底衣露出来也不抢装备的颜色 |
| 每个部件分开、四肢水平、关节在左 | 游戏里四肢贴图约定「左端是关节，向右沿骨骼」；分开画才不用手工补被遮住的部分 |
| 两头画成圆头 | 关节弯曲时不露缝（现在是裁剪脚本里补的圆头） |
| 大腿上段带短裤腿 | 抬腿时短裤跟着大腿走，胯部不露皮 |
| 手：拳 / 掌 / 握，各有手背、手心两面 | 部件形状 `shapes`（`open` / `grip`）和里侧图 `imageIn`（远侧的手用） |
| 脚：平 / 绷，各有外侧、内侧 | `shapes.point` 和里侧图；脚踝以上归小腿 |
| 头、躯干、胯、拳、脚的 45 度图 | 转身时换 `image45` |
| 比例数字 | 骨骼长度固定（躯干 46、颈 8、头 24、上臂 27、前臂 25、手 9、大腿 40、小腿 40、脚 16） |
| 中灰纯色背景、深色等宽描边 | 白底抠图会留白边；灰底配深描边残边最不显眼。白头发不能用绿幕（会染绿边） |
| 固定行数、每行个数和顺序 | 拆图脚本按行列认部件，不用每张图手工量坐标 |
| 一行里一样大、同一条线上 | 表情头大小不一就得逐个换算；对齐了挂点能自动估 |
| 躯体画瘦、贴身 | 衣服盖在上面，躯体比衣服胖就会从边上露出来（引擎有轮廓裁剪兜底，见 `EquipPart.cover`） |
| 脸直接画在光头上、头发做成空心假发 | 换角色主要换头和发型；整颗头按表情换，不用对脸贴片的位置 |
| 发型分头顶和长发两块 | 长发要单独飘（`sway`），整块画就得手工切 |
| 两个色阶、无渐变无发光 | 和游戏里其他部件的画风一致，泛光由游戏加（`rim`） |

## 更新记录

- 2026-12-25 躯体图按第一次拼接的结果改：部件不许画断面（平切的椭圆面、空洞），接头一律圆头；躯干要站直、肩在脖子正下方（不然手臂和头总有一个接不上）；45 度改成「只转约 25 度、仍然接近侧面」（游戏里站姿只转 14~34 度，转太正肩和胯都对不上）；躯干画到肚脐以下、胯从裤腰开始（两块不重复画肚子）；腿要长、头别太大。
- 2026-12-25 改成三张图（躯体 / 头 / 发型）固定版式：躯体按性别身材出一次共用，头和发型每个角色各一张；表情整颗头换；背景要求纯平无暗角；躯体要求画瘦。旧的 A~D 移到「旧版」。
- 2026-12-25 加 D：一张图全出（分开出图画风容易对不上，换模型时优先试它）。
- 2026-12-25 45 度视角拆成单独的 C（A 里那一行模型只会复制侧面图，删了）；按第一次出图的结果补了几条：胯要短裤不要三角裤、腰口和裤腿口不要画成空洞、假发里不要带脸、拳头要手背、脚尖朝右、阴影别比 A 重。
- 2026-12-25 加可选的头发、脸一行（独立部件，不画在头上；长发垂直向下，游戏里自己飘）。
- 2026-12-25 初版：从「苍星枪手·裁剪」的经验整理（那一版原画把装备画在了身上，和装备重复）。
