# 生成 3D 人物模型（分段硬表面，每根骨骼一个网格，不蒙皮）：
#   public/equipment3d/body.glb      基础身体（没有装备模型代替的插槽画它；材质 pal_* 跟着角色配色走）
#   public/equipment3d/exorcist.glb  银誓驱魔士整套（ex_* 装备 + 躯体 + 脸），一个节点一个部件
#
#   "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python scripts/3d/build_models.py
#
# 约定见 docs/fighter-3d-handoff.md 第 4 节。这里的几何全部按「导出后的坐标」（glTF / three.js）写：
#   +X 沿骨骼（原点 = 关节），+Y = 骨骼朝右平放时的上方，+Z 朝镜头（_R 那一侧）。
#   建网格时换成 Blender 的坐标 (x, -z, y)，导出时勾「+Y 向上」再换回来（scripts/3d/test_piece.py 验证过）。
# 各段「+Y」对应身体的哪一面：朝上的段（躯干、脖子、头）是背后；朝下的段（手臂、腿、back 挂点）是身前；脚是脚背；胯是上方。
# 只做 _R（靠镜头）一侧，_L 由游戏沿 Z 镜像。尺寸按标准体型做，游戏里按体型再收细。
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'equipment3d')
PI = math.pi

# ---------------------------------------------------------------- 材质


def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _rgb(hexs):
    n = int(hexs.lstrip('#'), 16)
    return tuple(_lin(((n >> s) & 255) / 255) for s in (16, 8, 0))


_mats = {}


def mat(name, hexs, metal=False, glow=None, soft=False):
    """材质只带颜色：游戏里换成卡通着色。metal = 金属高光带；glow = 自发光颜色；soft = 明暗压得很浅（脸上的皮肤，
    粗糙度写成 1.0 作记号）。名字 pal_<配色名> 的跟着角色配色走，flat_ 开头的不算明暗也不描边（五官）"""
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*_rgb(hexs), 1)
    b.inputs['Metallic'].default_value = 1.0 if metal else 0.0
    b.inputs['Roughness'].default_value = 0.4 if metal else (1.0 if soft else 0.8)
    if glow:
        b.inputs['Emission Color'].default_value = (*_rgb(glow), 1)
        b.inputs['Emission Strength'].default_value = 1.0
    _mats[name] = m
    return m


# ---------------------------------------------------------------- 造型工具

def rx(deg):
    return Matrix.Rotation(math.radians(deg), 4, 'X')


def ry(deg):
    return Matrix.Rotation(math.radians(deg), 4, 'Y')


def rz(deg):
    return Matrix.Rotation(math.radians(deg), 4, 'Z')


def tr(x, y, z):
    return Matrix.Translation((x, y, z))


class Part:
    """一个部件 = 若干个封闭的小形体（各自的材质、平滑 / 平直着色）"""

    def __init__(self, name):
        self.name = name
        self.prims = []
        self.children = []
        # 子节点相对父节点的位置（披风的转轴用）
        self.at = (0, 0, 0)
        # 整个部件（连同子节点）最后再转一下：头朝镜头偏一点用
        self.xf = None

    def add(self, verts, faces, m, smooth=True, xf=None):
        if xf is not None:
            verts = [tuple(xf @ Vector(v)) for v in verts]
        self.prims.append((verts, faces, m, smooth))
        return self

    def merge(self, other, xf=None):
        for verts, faces, m, smooth in other.prims:
            self.add(verts, faces, m, smooth, xf)
        return self

    # 沿 X 放样：secs = [(x, ry, rz[, cy[, cz]])]，截面是（超）椭圆；两头收成圆顶（cap = 圆顶多长，0 = 平的）
    def loft(self, secs, m, n=16, cap0=0.0, cap1=0.0, power=2.0, smooth=True, xf=None):
        def ring(x, r_y, r_z, cy=0.0, cz=0.0):
            out = []
            for k in range(n):
                t = 2 * PI * k / n
                c, s = math.cos(t), math.sin(t)
                e = 2.0 / power
                out.append((x, cy + r_y * math.copysign(abs(c) ** e, c), cz + r_z * math.copysign(abs(s) ** e, s)))
            return out

        def full(sec):
            return (*sec, 0.0, 0.0)[:5]

        secs = [full(s) for s in secs]
        rings = []
        if cap0 > 0:
            x, a, b, cy, cz = secs[0]
            rings.append(ring(x - cap0 * 0.62, a * 0.66, b * 0.66, cy, cz))
        rings += [ring(*s) for s in secs]
        if cap1 > 0:
            x, a, b, cy, cz = secs[-1]
            rings.append(ring(x + cap1 * 0.62, a * 0.66, b * 0.66, cy, cz))
        verts = [v for r in rings for v in r]
        faces = []
        for i in range(len(rings) - 1):
            for k in range(n):
                a, b = i * n + k, i * n + (k + 1) % n
                faces.append((a, b, b + n, a + n))
        x0, _, _, cy0, cz0 = secs[0]
        x1, _, _, cy1, cz1 = secs[-1]
        tip0, tip1 = len(verts), len(verts) + 1
        verts += [(x0 - cap0, cy0, cz0), (x1 + cap1, cy1, cz1)]
        last = (len(rings) - 1) * n
        for k in range(n):
            faces.append((tip0, (k + 1) % n, k))
            faces.append((tip1, last + k, last + (k + 1) % n))
        return self.add(verts, faces, m, smooth, xf)

    def ball(self, c, r, m, n=14, rings=7, smooth=True, xf=None):
        """椭球：c = 中心，r = 三个方向的半径（或一个数）"""
        r = (r, r, r) if isinstance(r, (int, float)) else r
        secs = []
        for i in range(1, rings):
            p = PI * i / rings
            secs.append((c[0] - r[0] * math.cos(p), r[1] * math.sin(p), r[2] * math.sin(p), c[1], c[2]))
        d = r[0] * (1 - math.cos(PI / rings))
        verts, faces = Part('_').loft(secs, m, n).prims[0][:2]
        # 放样的两个顶点改到椭球的两极
        verts[-2] = (c[0] - r[0], c[1], c[2])
        verts[-1] = (c[0] + r[0], c[1], c[2])
        _ = d
        return self.add(verts, faces, m, smooth, xf)

    def box(self, lo, hi, m, xf=None):
        xs, ys, zs = zip(lo, hi)
        v = [(x, y, z) for x in xs for y in ys for z in zs]
        f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        return self.add(v, f, m, False, xf)

    def plate(self, outline, t, m, xf=None):
        """平板：outline = XY 平面上的一圈点（凸的），沿 Z 厚 t"""
        n = len(outline)
        v = [(x, y, -t / 2) for x, y in outline] + [(x, y, t / 2) for x, y in outline]
        f = [tuple(range(n)), tuple(range(n, 2 * n))]
        for k in range(n):
            f.append((k, (k + 1) % n, n + (k + 1) % n, n + k))
        return self.add(v, f, m, False, xf)

    def child(self, name, at=(0, 0, 0)):
        c = Part(name)
        c.at = at
        self.children.append(c)
        return c


def emit(part, parent=None, xf=None):
    """部件 → Blender 物体。每个小形体单独算一遍朝外的法线"""
    bm = bmesh.new()
    used = []
    xf = part.xf if part.xf is not None else xf
    for verts, faces, m, smooth in part.prims:
        if m not in used:
            used.append(m)
        if xf is not None:
            verts = [tuple(xf @ Vector(v)) for v in verts]
        vs = [bm.verts.new((x, -z, y)) for x, y, z in verts]
        fs = []
        for f in faces:
            try:
                face = bm.faces.new([vs[i] for i in f])
            except ValueError:
                continue
            face.material_index = used.index(m)
            face.smooth = smooth
            fs.append(face)
        bmesh.ops.recalc_face_normals(bm, faces=fs)
    me = bpy.data.meshes.new(part.name)
    bm.to_mesh(me)
    bm.free()
    for m in used:
        me.materials.append(m)
    ob = bpy.data.objects.new(part.name, me)
    bpy.context.collection.objects.link(ob)
    x, y, z = part.at
    ob.location = (x, -z, y)
    if parent:
        ob.parent = parent
    for c in part.children:
        emit(c, ob, xf)
    return ob


def export(name, parts):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        emit(p)
    for o in bpy.context.collection.objects:
        o.select_set(True)
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
        export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
    )
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


# ---------------------------------------------------------------- 身体各段的基本形（标准体型）
# 骨骼长度：躯干 46、脖子 8、头 24、上臂 27、前臂 25、手 9、大腿 40、小腿 40、脚 16。肩 ±16、胯 ±10 由游戏摆。

TORSO = [(-3, 10.5, 13.5), (4, 10, 12.8), (13, 9.6, 12.4), (25, 11.6, 14.2, -0.8), (38, 11, 15.2, -0.4), (45, 7.5, 12)]
HEAD = [(0.5, 6, 6, -0.5), (3, 9.4, 8.8, -1.3), (8.5, 12.8, 12.2, -1.1), (14, 14.2, 13.8, -0.3), (20, 14, 13.6, 0.3), (25.5, 10.5, 10.5, 0.5)]


def grow(secs, d, dx0=0.0, dx1=0.0):
    """同一个形状外扩 d（装备套在身体外面）"""
    out = [(s[0], s[1] + d, s[2] + d, *s[3:]) for s in secs]
    out[0] = (out[0][0] - dx0, *out[0][1:])
    out[-1] = (out[-1][0] + dx1, *out[-1][1:])
    return out


def torso(p, m, d=0.0):
    return p.loft(grow(TORSO, d), m, n=20, cap0=3, cap1=3, power=2.3)


def pelvis(p, m, d=0.0):
    return p.ball((0, -2, 0), (10.5 + d, 9.5 + d, 15 + d), m, n=18, rings=8)


def neck(p, m):
    return p.loft([(-3, 4.6, 4.6), (11, 4.4, 4.4)], m, n=12)


def head(p, m):
    return p.loft(HEAD, m, n=20, cap0=1.5, cap1=3.5)


def upper_arm(p, m, d=0.0):
    p.ball((0, 0, 0), 6.9 + d, m)
    return p.loft([(0, 6.4 + d, 6.4 + d), (14, 6.2 + d, 6.2 + d), (27, 5.4 + d, 5.4 + d)], m, n=14)


def forearm(p, m, d=0.0):
    p.ball((0, 0, 0), 5.7 + d, m)
    return p.loft([(0, 5.4 + d, 5.4 + d), (9, 5.6 + d, 5.6 + d), (25, 4.3 + d, 4.3 + d)], m, n=14)


def hand(p, m, d=0.0):
    # 半握的手：手掌一块，拇指一小块（朝身前）
    p.ball((5.5, 0.2, 0), (6.6 + d, 4.7 + d, 3.9 + d), m)
    return p.ball((4.2, 3.6, 1.2), (3.3 + d, 2.4 + d, 2.2 + d), m, n=10, rings=5)


def thigh(p, m, d=0.0):
    p.ball((0, 0, 0), 8.6 + d, m)
    return p.loft([(0, 8.5 + d, 8.5 + d), (18, 8.2 + d, 8.2 + d), (40, 6.6 + d, 6.6 + d)], m, n=16)


def shin(p, m, d=0.0):
    p.ball((0, 0, 0), 6.9 + d, m)
    return p.loft([(0, 6.6 + d, 6.6 + d), (12, 7 + d, 6.8 + d, -0.6), (30, 5.2 + d, 5.2 + d), (40, 4.6 + d, 4.6 + d)], m, n=16)


FOOT = [(-5.5, 3.6, 4.2, -0.9), (0, 4.5, 4.8), (9, 3.9, 5.4, -0.6), (16.5, 2.6, 4.6, -1.9)]


def foot(p, m, d=0.0):
    p.ball((0, 0.5, 0), 4.9 + d, m)
    return p.loft(grow(FOOT, d), m, n=14, cap0=1.5, cap1=2.5, power=2.6)


def head_front(x, z, secs=None):
    """头的正面（-Y）在高度 x、偏中线 z 处的表面：返回 (y, 这一点表面朝外偏离正前方多少度)"""
    secs = secs or HEAD
    for a, b in zip(secs, secs[1:]):
        if a[0] <= x <= b[0]:
            k = (x - a[0]) / (b[0] - a[0])
            r_y, r_z, cy = (a[i] + (b[i] - a[i]) * k for i in (1, 2, 3))
            u = max(-0.95, min(0.95, z / r_z))
            return cy - r_y * math.sqrt(1 - u * u), math.degrees(math.asin(u))
    raise ValueError(x)


def decal(p, x, z, size, m, lift=0.0, tilt=0.0, secs=None, thick=0.55):
    """贴在脸上的一小片（眼睛、眉毛、嘴）：size = (高, 宽)，稍微鼓出表面。tilt = 在脸上转多少度"""
    y, a = head_front(x, z, secs)
    xf = tr(x, y - lift, z) @ rx(-a) @ ry(tilt)
    return p.ball((0, 0, 0), (size[0], thick, size[1]), m, n=14, rings=7, xf=xf)


# ---------------------------------------------------------------- 基础身体（跟着配色走）

def build_body():
    gi, pants, skin = mat('pal_gi', '#8a4a2b'), mat('pal_pants', '#4d5238'), mat('pal_skin', '#c48c68')
    glove, shoe, belt, hair = mat('pal_glove', '#26242a'), mat('pal_shoe', '#3b2f27'), mat('pal_belt', '#241e1b'), mat('pal_hair', '#e5432c')
    dark = mat('ink', '#0b0a10')
    h = head(Part('head'), skin)
    h.ball((19.8, 2.8, 0), (11.4, 15.8, 15.3), hair)
    for s in (1, -1):
        decal(h, 13.6, 5.6 * s, (1.9, 1.5), dark, 0.25)
    return [
        torso(Part('torso'), gi), pelvis(Part('pelvis'), belt), neck(Part('neck'), skin), h,
        upper_arm(Part('upper_arm_R'), gi), forearm(Part('forearm_R'), skin), hand(Part('hand_R'), glove),
        thigh(Part('thigh_R'), pants), shin(Part('shin_R'), pants), foot(Part('foot_R'), shoe),
    ]


# ---------------------------------------------------------------- 银誓驱魔士

def sword():
    """驱魔大剑，自己的坐标：+X 从剑首到剑尖（全长 100，握把中心在 x = 12，剑身中点 x = 50），宽度沿 Y，厚度沿 Z"""
    steel, edge = mat('ex_steel', '#b4bfcc', metal=True), mat('ex_steel_dark', '#4d5663', metal=True)
    gold, grip = mat('ex_gold', '#d8a945', metal=True), mat('ex_grip', '#24232c')
    rune, sigil, white = mat('ex_rune', '#9fd8ff', glow='#9fd8ff'), mat('ex_sigil', '#d2283c'), mat('ex_enamel', '#f2f4f8')
    p = Part('sword')
    p.ball((4.5, 0, 0), 3.5, gold)
    p.loft([(6, 2.5, 2.3), (18.5, 2.3, 2.1)], grip, n=10)
    # 护手：一侧带往剑首弯的钩
    p.box((18.5, -10.5, -2.3), (24, 10.5, 2.3), gold)
    p.box((11.5, 8.2, -1.6), (19, 10.4, 1.6), gold, xf=tr(0, 0.6, 0) @ rz(-8))
    # 剑身：菱形截面
    p.loft([(24, 6.6, 1.8), (88, 6.6, 1.8), (98.6, 0.25, 0.25)], steel, n=4, cap1=0.5, power=1.0, smooth=False)
    # 血槽、符文光、剑根的红印
    p.box((27, -1.0, -1.72), (86, 1.0, 1.72), edge)
    p.box((34, -0.42, -1.9), (80, 0.42, 1.9), rune)
    p.loft([(-2.0, 2.4, 2.4), (2.0, 2.4, 2.4)], sigil, n=12, xf=tr(30.5, 0, 0) @ ry(90))
    p.loft([(-2.15, 1.4, 1.4), (2.15, 1.4, 1.4)], white, n=10, xf=tr(30.5, 0, 0) @ ry(90))
    return p


def build_exorcist():
    white, white2 = mat('ex_white', '#eef0f5'), mat('ex_white_shade', '#cdd3de')
    silver, silver_d = mat('ex_silver', '#a9b3c0', metal=True), mat('ex_silver_dark', '#687281', metal=True)
    black, suit, seam = mat('ex_black', '#22222a'), mat('ex_undersuit', '#2a2a34'), mat('ex_seam', '#c8d1dc')
    gold, rune = mat('ex_gold', '#d8a945', metal=True), mat('ex_rune', '#9fd8ff', glow='#9fd8ff')
    skin, skin_d = mat('ex_skin', '#f8dac8', soft=True), mat('ex_skin_shade', '#e2b7a2', soft=True)
    hair, hair_l, hair_d = mat('ex_hair_main', '#efe6a6'), mat('ex_hair_light', '#f6efc2'), mat('ex_hair_shade', '#dccf86')
    eye_w, iris, ink, brow = mat('ex_eye_white', '#ffffff'), mat('ex_iris', '#6fb7ff'), mat('ink', '#0b0a10'), mat('ex_brow', '#b3a35a')
    pants, sole = mat('ex_pants', '#3a3f52'), mat('ex_sole', '#4a525e')
    parts = []

    # ---- 躯体（内衬，图层 body）：深色紧身衣。穿着装备时被装备的模型代替，装备被打飞（超级破坏）后露出来
    p = torso(Part('ex_torso'), suit)
    p.loft([(43, 6.2, 6.4), (51, 5.6, 5.6)], black, n=14)
    p.loft([(12.5, 10.1, 12.9), (13.6, 10.1, 12.9)], seam, n=20, power=2.3)
    parts.append(p)
    p = pelvis(Part('ex_pelvis'), pants)
    p.loft([(4, 10.4, 15.2), (8.5, 10.6, 15), ], mat('ex_belt', '#1c1c24'), n=18, xf=rz(90))
    p.ball((10.6, 6.2, 0), (1.2, 2, 2.4), gold)
    parts.append(p)
    parts.append(upper_arm(Part('ex_upper_arm'), suit))
    parts.append(forearm(Part('ex_forearm'), suit))
    parts.append(hand(Part('ex_hand'), white))
    parts.append(thigh(Part('ex_thigh_skin'), pants))
    parts.append(shin(Part('ex_shin'), pants))
    parts.append(foot(Part('ex_foot'), suit))

    # ---- 脸（头本身）：五官是贴在脸上的薄片，按表情分成几组子节点（mood_<状态>，游戏里只显示当前那一组）
    # 五官的材质名都是 flat_*：游戏里不描边、不算明暗（描边有 1.35 粗，套在两三个单位大的眼睛上就是一圈黑框）。
    # 下巴比基础身体的头收得尖；整个头朝镜头偏 HEAD_TURN 度，纯侧面时也能看到大半张脸。
    HS = [(0.5, 4.4, 4.2, -0.9), (3, 8.0, 7.4, -1.5), (8.5, 12.3, 11.7, -1.1), *HEAD[3:]]
    HEAD_TURN = rx(-28)
    p = Part('ex_head').loft(HS, skin, n=20, cap0=1.5, cap1=3.5)
    p.xf = HEAD_TURN
    for s in (1, -1):
        p.ball((12, 2.5, 13.3 * s), (3.2, 1.9, 1.5), skin_d)
    f_white, f_iris, f_iris_l = mat('flat_eye_white', '#ffffff'), mat('flat_iris', '#3f86d8'), mat('flat_iris_light', '#8fd0ff')
    f_pupil, f_lash, f_brow = mat('flat_pupil', '#16203a'), mat('flat_lash', '#2a2333'), mat('flat_brow', '#c2ae5e')
    f_nose, f_blush, f_lip, f_mouth = mat('flat_nose', '#dba58e'), mat('flat_blush', '#f8b9ad'), mat('flat_lip', '#b5625a'), mat('flat_mouth', '#c2545a')
    EX, EZ = 12.0, 5.5

    def feat(c, x, z, size, m, layer, tilt=0.0):
        return decal(c, x, z, size, m, 0.05 + 0.14 * layer, tilt, secs=HS, thick=0.3)

    def base(c, brow_tilt=0.0, brow_x=17.4):
        feat(c, 8.7, 0, (0.45, 0.4), f_nose, 0)
        for s in (1, -1):
            feat(c, 9.0, 8.8 * s, (1.0, 1.9), f_blush, 0)
            feat(c, brow_x, 5.6 * s, (0.3, 2.3), f_brow, 0, tilt=brow_tilt * s)

    def eyes_open(c, tall=1.0, lash_tilt=-5.0):
        for s in (1, -1):
            feat(c, EX, EZ * s, (2.7 * tall, 2.5), f_white, 0)
            feat(c, EX - 0.1, (EZ + 0.1) * s, (2.6 * tall, 1.95), f_iris, 1)
            feat(c, EX - 1.3 * tall, (EZ + 0.1) * s, (1.2 * tall, 1.45), f_iris_l, 2)
            feat(c, EX + 0.2, (EZ + 0.1) * s, (1.3 * tall, 0.95), f_pupil, 3)
            feat(c, EX + 1.4 * tall, (EZ + 0.9) * s, (0.8, 0.7), f_white, 4)
            feat(c, EX - 1.2 * tall, (EZ - 0.7) * s, (0.4, 0.4), f_white, 4)
            # 上眼线：盖住眼睛顶上那一条，外眼角略往下垂
            feat(c, EX + 2.6 * tall, EZ * s, (0.75, 3.0), f_lash, 5, tilt=lash_tilt * s)
            feat(c, EX + 1.7 * tall, (EZ + 2.8) * s, (0.9, 0.55), f_lash, 5, tilt=-20 * s)

    # tilt > 0 = 外眼角高、内眼角低
    def eyes_shut(c, tilt=0.0, x=EX):
        for s in (1, -1):
            feat(c, x, EZ * s, (0.5, 2.8), f_lash, 1, tilt=tilt * s)

    def eyes_smile(c, x=EX + 0.4):
        # 笑眯的眼：两小段拼成 ^
        for s in (1, -1):
            feat(c, x, (EZ - 1.25) * s, (0.5, 1.6), f_lash, 1, tilt=24 * s)
            feat(c, x, (EZ + 1.25) * s, (0.5, 1.6), f_lash, 1, tilt=-24 * s)

    def mouth(c, h, w, m=f_lip, x=5.6):
        feat(c, x, 0, (h, w), m, 0)

    c = p.child('mood_default'); base(c); eyes_open(c); mouth(c, 0.3, 1.5)
    c = p.child('mood_attack'); base(c, brow_tilt=18, brow_x=16.3); eyes_open(c, tall=0.95, lash_tilt=11); mouth(c, 0.95, 1.3, f_mouth)
    c = p.child('mood_hurt'); base(c, brow_tilt=-14); eyes_shut(c, tilt=15); mouth(c, 1.0, 1.2, f_mouth)
    c = p.child('mood_down'); base(c); eyes_shut(c, tilt=-6, x=EX - 0.6); mouth(c, 0.3, 1.2)
    c = p.child('mood_win'); base(c, brow_tilt=-5); eyes_smile(c); mouth(c, 0.9, 1.9, f_mouth)
    parts.append(p)

    # ---- 头部装备：淡金色齐耳短发（几个大块拼出来：头顶、后脑、两鬓、一排刘海）
    p = Part('ex_hair')
    p.xf = HEAD_TURN
    p.ball((19.8, 2.8, 0), (11.4, 15.9, 15.4), hair, n=18, rings=8)
    p.ball((9, 5.8, 0), (12.8, 12.4, 15.2), hair, n=18, rings=8)
    for s in (1, -1):
        p.ball((8, -5, 12.8 * s), (9, 3.6, 2.6), hair_d)
    for i, z in enumerate((-10.4, -5.4, 0, 5.4, 10.4)):
        x = 20.6 + (0.8 if i % 2 else 0)
        y, a = head_front(x, z)
        p.loft([(-3.6, 0.5, 0.5), (-1.2, 1.7, 2.9), (2.2, 2.0, 3.3), (4.4, 1.6, 2.8)], hair_l, n=10, cap0=0.6, cap1=1.5, xf=tr(x, y - 0.9, z) @ rx(-a))
    parts.append(p)

    # ---- 身体装备：白战衣（代替躯干）。黑色高领、银链和菱形徽记、胸甲、腹部两道护片线、银腰带和淡蓝符文
    p = torso(Part('ex_suit'), white, d=1.0)
    p.loft([(43, 7, 7.2), (52.5, 6, 6)], black, n=14)
    p.loft([(43.2, 7.9, 8.4), (44.8, 7.7, 8.1)], silver, n=14)
    p.loft([(-2.2, 0.3, 0.3), (0, 1.9, 1.9), (2.2, 0.3, 0.3)], silver, n=4, power=1, smooth=False, xf=tr(46.5, -7.6, 0))
    # 胸甲：前面鼓出来的一片
    p.loft([(21, 5, 11.5, -8.6), (27, 6.4, 13.4, -8.4), (36, 6, 13.8, -7.6), (41, 3.6, 10.5, -6.6)], white, n=16, cap0=1.5, cap1=1.5, power=2.6)
    p.loft([(20.2, 5.4, 12, -8.4), (21.6, 5.7, 12.4, -8.4)], white2, n=16, power=2.6)
    for x in (9, 15.5):
        p.loft([(x, 11.3, 14.1), (x + 1.1, 11.3, 14.1)], white2, n=20, power=2.3)
    p.loft([(-3.6, 12.3, 15.3), (1.8, 12.1, 15)], silver, n=20, power=2.3)
    p.ball((-0.9, -12.5, 0), (1.5, 0.9, 1.5), rune)
    parts.append(p)

    # ---- 裙甲（挂在胯上）：一圈叶片状的银甲片，向外张开
    p = Part('ex_tasset')
    leaf = Part('_')
    leaf.plate([(-4.6, 0), (4.6, 0), (4.6, -15), (0, -20.5), (-4.6, -15)], 1.5, silver)
    leaf.box((-0.55, -17, 0.5), (0.55, -1.5, 1.15), silver_d)
    n_leaf = 11
    for i in range(n_leaf):
        a = 2 * PI * (i + 0.5) / n_leaf
        # 叶片自己的坐标：宽沿 X、往下是 -Y、外面是 +Z → 转到胯的坐标：外面朝 (cos a, 0, sin a)
        xf = tr(12.6 * math.cos(a), 7.5, 17.2 * math.sin(a)) @ ry(90 - math.degrees(a)) @ rx(-17)
        p.merge(leaf, xf)
    parts.append(p)

    # ---- 后背：白披风（单独一个节点，会飘）+ 背着的大剑；拔剑的招式用「握在手上」的那一个节点
    cape = Part('ex_cape')
    sway = cape.child('sway', at=(-17, -12.5, 0))
    nu, nv = 9, 9
    verts, faces = [], []
    for side in (0, 1):
        for i in range(nu):
            u = i / (nu - 1)
            x = u * 74
            half = 13.5 + 9.5 * u
            for j in range(nv):
                v = j / (nv - 1) * 2 - 1
                bulge = (1 - v * v) * (2.5 + 5 * u) + math.sin(v * 5 + 1) * 1.6 * u
                y = -1.2 - 5 * u * u - bulge - (1.3 if side else 0)
                hem = math.sin(v * 7) * 2.2 if i == nu - 1 else 0
                verts.append((x + hem, y, v * half))
    for side in (0, 1):
        o = side * nu * nv
        for i in range(nu - 1):
            for j in range(nv - 1):
                a = o + i * nv + j
                faces.append((a, a + 1, a + nv + 1, a + nv))
    o = nu * nv
    for i in range(nu - 1):
        for j in (0, nv - 1):
            a = i * nv + j
            faces.append((a, a + nv, o + a + nv, o + a))
    for j in range(nv - 1):
        for i in (0, nu - 1):
            a = i * nv + j
            faces.append((a, a + 1, o + a + 1, o + a))
    sway.add(verts, faces, white, True)
    sway.box((-1.5, -3.2, -11), (3, -0.4, 11), silver)
    parts.append(cape)

    sw = sword()
    # 背上：贴着后背斜挎，剑柄从靠镜头一侧的肩膀上方露出来，剑身再绕自己的轴拧一点（侧面看不至于只剩一条线）
    p = Part('ex_sword_back')
    p.merge(sw, tr(-8, -25, 0) @ ry(20) @ rz(5) @ tr(-50, 0, 0) @ rx(48))
    parts.append(p)
    # 手上：握把在手心，剑身沿着手的方向伸出去，宽面朝镜头（和 2D 的拿法一样），比背着时小一点
    p = Part('ex_sword_hand')
    p.merge(sw, tr(4, 0, 0) @ Matrix.Scale(0.85, 4) @ tr(-12, 0, 0))
    parts.append(p)

    # ---- 手臂：两层圆鼓鼓的大银肩甲（盖在肩头，上臂照画）
    p = Part('ex_pauldron')
    p.ball((0.5, 0, 3.4), (12.6, 12.4, 11.6), silver, n=18, rings=8)
    p.ball((11, 0, 5), (8.4, 10.6, 9.2), silver_d, n=16, rings=7)
    p.loft([(5.2, 12.6, 12), (6.6, 12.6, 12)], silver_d, n=18, xf=tr(0, 0, 3.6))
    parts.append(p)

    # ---- 手：白手套 + 银护腕
    p = hand(Part('ex_gloves'), white, d=0.3)
    p.loft([(-4, 5.4, 5.4), (0, 5.9, 5.9), (2.2, 5.6, 5.6)], silver, n=14)
    p.loft([(-1.2, 6.2, 6.2), (-0.2, 6.2, 6.2)], silver_d, n=14)
    parts.append(p)

    # ---- 腿：白色紧身裤（大腿）+ 银色长靴筒（膝盖到脚踝，带护膝）
    # 游戏里 2D 的大腿实际是深色的（ex_thigh 这张图和躯体的大腿同名，用的是躯体那张），3D 跟着游戏里看到的样子做：深色紧身裤，膝上一道银边
    p = thigh(Part('ex_thigh'), pants, d=0.3)
    p.loft([(33, 7.6, 7.6), (35, 7.5, 7.5)], seam, n=16)
    parts.append(p)
    p = Part('ex_greave')
    p.ball((0, 0, 0), 7.2, silver)
    p.loft([(1, 7.6, 7.6), (4, 7.9, 7.7), (12, 7.6, 7.3, -0.6), (30, 5.9, 5.9), (41, 5.3, 5.3)], silver, n=16)
    p.loft([(2.6, 8.5, 8.3), (4.6, 8.5, 8.3)], silver_d, n=16)
    p.ball((0.5, 5.4, 0), (5.4, 3.6, 5.2), silver, n=14, rings=6)
    parts.append(p)

    # ---- 足：银战靴（深色鞋底、矮跟）
    p = foot(Part('ex_boots'), silver, d=0.7)
    p.loft([(-6.5, 1.1, 4.9, -4.9), (9, 1.1, 6, -4.9), (18.5, 1.0, 5, -4.9)], sole, n=12, cap0=0.6, cap1=1.0, power=3)
    p.box((-6.3, -7.4, -4), (-1, -4.6, 4), sole)
    p.loft([(4, 4.9, 6.3, -0.4), (5.2, 4.9, 6.3, -0.4)], silver_d, n=14, power=2.6)
    parts.append(p)
    return parts


bpy.ops.wm.read_factory_settings(use_empty=True)
export('body.glb', build_body())
export('exorcist.glb', build_exorcist())
print('models written to', OUT)
