# 裁「素体·男」（gm_base）：身体用一张侧面部件图，头 / 表情 / 头发 / 绷脚用另一张，肤色调成身体那张的。
#
#   python scripts/cut-male-base.py <身体图> <头图> [前缀=gm_b]
#
# 输出：public/equipment/<前缀>_<部件>.png（每个游戏像素 4 个图片像素）、<前缀>_meta.json（大小和挂点，照着改 src/data/equipment.ts 的 CUT_MALE）、
#       <前缀>_check.png（对照图，红十字是挂点）。后两个写在当前目录，不用提交。
# 坐标是照这两张原图量的（身体图 1125×2000、头图 1500×2000），换图要重新量。依赖：pillow、numpy、scipy。
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

PX = 4
DST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'equipment')
prefix = sys.argv[3] if len(sys.argv) > 3 else 'gm_b'
src = None


def key(path):
    """抠掉灰底：和左上角颜色接近、又连着图片边缘的算背景；轮廓最外面一圈里偏灰的也去掉"""
    im = Image.open(path).convert('RGB'); a = np.asarray(im).astype(int)
    bgc = np.median(a[:20, :20].reshape(-1, 3), axis=0)
    near = np.abs(a - bgc).sum(axis=2) < 45
    lab, n = ndimage.label(near)
    edge = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1]); edge.discard(0)
    solid = ndimage.binary_opening(~np.isin(lab, list(edge)), iterations=1)
    band = solid & ~ndimage.binary_erosion(solid, iterations=2)
    kill = band & (np.abs(a - bgc).sum(axis=2) < 110) & (a.min(axis=2) > 70)
    alpha = np.clip(ndimage.gaussian_filter(np.where(solid & ~kill, 255, 0).astype(float), 0.6), 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([np.asarray(im), alpha]).astype(np.uint8))


def cut(poly, A, B, ka, kw, mode):
    """把 poly 圈出来的那块摆正：A = 关节（挂点），A→B = 骨骼方向。返回 (图, 挂点像素)"""
    m = Image.new('L', src.size, 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    m = m.filter(ImageFilter.GaussianBlur(0.8))
    part = src.copy()
    part.putalpha(Image.fromarray((np.asarray(src)[:, :, 3].astype(int) * np.asarray(m) // 255).astype(np.uint8)))
    dx, dy = B[0] - A[0], B[1] - A[1]
    L = math.hypot(dx, dy); d = (dx / L, dy / L); n = (-d[1], d[0])
    def to_g(p):
        al = ((p[0] - A[0]) * d[0] + (p[1] - A[1]) * d[1]) / ka
        ac = ((p[0] - A[0]) * n[0] + (p[1] - A[1]) * n[1]) / kw
        return (ac, -al) if mode == 'up' else (al, ac)
    gs = [to_g(p) for p in poly]
    x0 = math.floor(min(g[0] for g in gs)) - 1; y0 = math.floor(min(g[1] for g in gs)) - 1
    x1 = math.ceil(max(g[0] for g in gs)) + 1; y1 = math.ceil(max(g[1] for g in gs)) + 1
    W, H = (x1 - x0) * PX, (y1 - y0) * PX
    # 输出像素 (u, v) → 游戏像素 g = (u/PX + x0, v/PX + y0) → 原图
    if mode == 'up':   # al = -gy, ac = gx
        ax, ay = (n[0] * kw, n[1] * kw), (-d[0] * ka, -d[1] * ka)
    else:              # al = gx, ac = gy
        ax, ay = (d[0] * ka, d[1] * ka), (n[0] * kw, n[1] * kw)
    co = (ax[0] / PX, ay[0] / PX, A[0] + ax[0] * x0 + ay[0] * y0,
          ax[1] / PX, ay[1] / PX, A[1] + ax[1] * x0 + ay[1] * y0)
    img = part.transform((W, H), Image.AFFINE, co, resample=Image.BICUBIC)
    return img, (-x0 * PX, -y0 * PX)

def mirror(item, x, n):
    """关节那头的图不够长：以 gx = x 为轴，把右边 n 个游戏像素的内容翻到左边去（接着用圆头修掉多余的）"""
    if x is None: return item
    im, piv = item
    pad = int(n * PX); c = Image.new('RGBA', (im.width + pad, im.height), (0, 0, 0, 0)); c.alpha_composite(im, (pad, 0))
    a = np.array(c); ax = int(round(piv[0] + pad + x * PX))
    for k in range(int(n * PX)):
        if ax - 1 - k < 0 or ax + k >= a.shape[1]: break
        a[:, ax - 1 - k] = a[:, ax + k]
    return Image.fromarray(a), (piv[0] + pad, piv[1])

def smear(item, x, n):
    """关节那头的图不够宽：把 gx = x 那一列往右抹 n 个游戏像素（纯色的袜子 / 裤腿适用），再用圆头修"""
    if x is None: return item
    im, piv = item
    pad = int(n * PX); ax = int(round(piv[0] + x * PX))
    c = Image.new('RGBA', (max(im.width, ax + pad), im.height), (0, 0, 0, 0)); c.alpha_composite(im, (0, 0))
    a = np.array(c); a[:, ax:ax + pad] = a[:, ax - 1:ax]
    return Image.fromarray(a), piv

def cap(item, caps):
    """关节处修成圆头：caps = [(cx, cy, r, side)]（游戏像素，挂点为原点）。side=-1：cx 左边只留圆内的；side=1：cx 右边只留圆内的"""
    im, piv = item
    a = np.array(im).astype(float)
    v, u = np.mgrid[0:im.height, 0:im.width]
    gx = (u - piv[0]) / PX; gy = (v - piv[1]) / PX
    for cx, cy, r, side, *ax in caps:
        d = np.hypot(gx - cx, gy - cy)
        keep = np.clip((r - d) * PX / 1.5 + 0.5, 0, 1)
        beyond = ((gy - cy) if ax else (gx - cx)) * side > 0
        a[:, :, 3] = np.where(beyond, a[:, :, 3] * keep, a[:, :, 3])
    return Image.fromarray(a.astype(np.uint8)), piv

def trim(items):
    """几张图共用一个画布：按挂点对齐后裁到内容的并集"""
    l = max(p[0] for _, p in items); t = max(p[1] for _, p in items)
    r = max(i.width - p[0] for i, p in items); b = max(i.height - p[1] for i, p in items)
    outs = []
    for i, p in items:
        c = Image.new('RGBA', (l + r, t + b), (0, 0, 0, 0)); c.alpha_composite(i, (l - p[0], t - p[1])); outs.append(c)
    box = None
    for c in outs:
        bb = c.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
        box = bb if box is None else (min(box[0], bb[0]), min(box[1], bb[1]), max(box[2], bb[2]), max(box[3], bb[3]))
    return [c.crop(box) for c in outs], (l - box[0], t - box[1])


b8, b9 = key(sys.argv[1]), key(sys.argv[2])
def tones(im, box):
    a = np.asarray(im.crop(box)).astype(int); r, g, b, al = (a[..., i] for i in range(4))
    px = a[(al > 250) & (r > 170) & (r - b > 25)][:, :3]; lum = px.sum(axis=1)
    return np.median(px[lum > np.percentile(lum, 55)], axis=0), np.median(px[lum < np.percentile(lum, 12)], axis=0)
base8, sh8 = tones(b8, (30, 550, 1095, 650)); base9, sh9 = tones(b9, (60, 1220, 1440, 1460))
print('skin 8', base8, sh8, '9', base9, sh9)
a = np.asarray(b9).astype(float); rgb = a[..., :3]
w = np.clip((rgb[..., 0] - rgb[..., 2] - 12) / 20, 0, 1) * np.clip((rgb[..., 0] - 110) / 40, 0, 1)
# 按亮度在「阴影色 → 底色」之间插值换色，比整体乘一个倍率准
lum = rgb.sum(axis=2); t = np.clip((lum - sh9.sum()) / (base9.sum() - sh9.sum()), -0.5, 1.3)[..., None]
shift = (sh8 - sh9) * (1 - np.clip(t, 0, 1)) + (base8 - base9) * np.clip(t, 0, 1)
a[..., :3] = np.clip(rgb + shift * w[..., None], 0, 255)
b9 = Image.fromarray(a.astype(np.uint8))

box = lambda x0, x1, y0, y1, m=5: [(x0 - m, y0 - m), (x1 + m, y0 - m), (x1 + m, y1 + m), (x0 - m, y1 + m)]
UP = lambda A: (A[0], A[1] - 100)
def one(spec, sheet):
    global src
    src = sheet
    s = {k: v for k, v in spec.items() if k not in ('caps', 'mirror')}
    return cap(mirror(cut(**s), *spec.get('mirror', (None, 0))), spec.get('caps', []))

K = 5.4                      # 身体：原图多少像素 = 1 个游戏像素
# 和女性素体对齐到同一个标准（换头才对得上）：手臂接在躯干骨骼的 92% 处 = 肩头圆球的上半（原图 y≈235），领口在骨骼顶端上面约 2，
# 头的挂点（脖子骨骼的顶端）在下巴的高度附近（见下面 SY / QY）。原画的肩比骨骼厚，所以躯干竖着压扁一点（KT 比 K 大）
KT = 6.0
HIP, SH = (514, 235 + 46 * 0.92 * KT), (506, 235)
# 胯：只留短裤（下面露出来的两截大腿去掉）
a8 = np.array(b8); r, g, b, al = (a8[..., i].astype(int) for i in range(4))
reg = np.zeros(al.shape, bool); reg[255:500, 755:985] = True
dark = reg & (al > 128) & (r + g + b < 330) & (r - b < 30)
dark = ndimage.binary_opening(dark, iterations=4); lab, n = ndimage.label(dark)
dark = lab == (np.argmax(ndimage.sum(dark, lab, range(1, n + 1))) + 1)
keep = ndimage.binary_dilation(ndimage.binary_fill_holes(ndimage.binary_closing(dark, iterations=3)), iterations=5) & ~((r > 170) & (r - b > 25))
p8 = a8.copy(); soft = np.clip(ndimage.gaussian_filter(ndimage.binary_opening(keep, iterations=3).astype(float), 1.2) * 2 - 0.5, 0, 1)
p8[..., 3] = np.where(reg, a8[..., 3] * soft, a8[..., 3]).astype(np.uint8); pel_sheet = Image.fromarray(p8)
ys, xs = np.where(dark); PH = ((xs.min() + xs.max()) / 2, ys.min() + (ys.max() - ys.min()) * 0.48); print('pelvis hip', PH, ys.min(), ys.max())
parts = {
  'torso': (dict(poly=[(425, 188), (474, 168), (556, 184), (615, 205), (615, 480), (425, 480)], A=HIP, B=SH, ka=KT, kw=4.7, mode='up', caps=[((514 - HIP[0]) / 4.7, -(HIP[1] - 190) / KT, 7.0, -1, 'y')]), b8),
  'pelvis': (dict(poly=box(760, 980, 260, 495), A=PH, B=UP(PH), ka=K * 1.28, kw=K * 1.28, mode='up'), pel_sheet),
  'upper_arm': (dict(poly=box(33, 260, 558, 628), A=(67, 593), B=(232, 593), ka=165 / 27, kw=5.3, mode='right'), b8),
  'forearm': (dict(poly=box(289, 501, 563, 623), A=(318, 593), B=(477, 593), ka=159 / 25, kw=5.2, mode='right', caps=[(25, 0, 5.2, 1)]), b8),
  'thigh': (dict(poly=box(551, 828, 551, 643), A=(597, 597), B=(794, 597), ka=197 / 40, kw=5.25, mode='right', caps=[(0, 0, 8.9, -1)]), b8),
  'shin': (dict(poly=box(857, 1090, 561, 626), A=(888, 594), B=(1068, 594), ka=180 / 40, kw=4.8, mode='right'), b8),
}
# 头：第 9 张。侧面四张、斜面四张；光头按鼻尖对到平时那张脸上
KH9 = 6.2
SIDE = {'face': 67, 'face_attack': 241, 'face_hurt': 416, 'face_win': 586}
QUAR = {'face_q': 775, 'face_attack_q': 948, 'face_hurt_q': 1121, 'face_win_q': 1294}
# 侧面 / 斜面那几张脸的挂点高度：比下巴尖（1405 / 1410）高 3 个游戏像素。这张脸下颌往后上方斜得多，挂在下巴尖上脖子显得太长
SY, QY = 1405 - 18, 1410 - 18
NECKCAP = [(0, 3.5, 6.6, 1, 'y')]
for n, x0 in SIDE.items():
    A = (x0 + 45, SY); parts[n] = (dict(poly=box(x0, x0 + 152, 1224, 1457, 2), A=A, B=UP(A), ka=KH9, kw=KH9, mode='up', caps=NECKCAP), b9)
for n, x0 in QUAR.items():
    A = (x0 + 57, QY); parts[n] = (dict(poly=box(x0, x0 + 141, 1224, 1457, 2), A=A, B=UP(A), ka=KH9, kw=KH9, mode='up', caps=NECKCAP), b9)
a9 = np.asarray(b9).astype(int)
def nose(x0, x1, y0, y1):
    m = np.zeros(a9.shape[:2], bool); m[y0:y1, x0:x1] = True
    ys, xs = np.where(m & (a9[..., 3] > 128)); return (int(xs.max()), int(np.median(ys[xs >= xs.max() - 2])))
nf, nb = nose(67, 219, 1224, 1457), nose(362, 527, 152, 388); sc = 163 / 150
HB = (nb[0] - (nf[0] - (67 + 45)) * sc, nb[1] - (nf[1] - SY) * sc); print('nose', nf, nb, 'bald neck', HB)
parts['head'] = (dict(poly=box(362, 525, 152, 386, 2), A=HB, B=UP(HB), ka=KH9 * sc, kw=KH9 * sc, mode='up', caps=NECKCAP), b9)
# 头发：没有头在里面，按「头发的外框比头的外框往后、往上多出一点」对位
HO = (20, 20)   # 头发外框左上角比头的外框左上角靠左 / 靠上多少（原图像素）
HN = (537 + (67 + 45) - (67 - HO[0]), 1507 + SY - (1226 - HO[1]))
HQ = (779 + (775 + 57) - (775 - 26), 1505 + QY - (1226 - 22))
parts['hair'] = (dict(poly=box(537, 719, 1507, 1688, 3), A=HN, B=UP(HN), ka=KH9, kw=KH9, mode='up'), b9)
parts['hair_q'] = (dict(poly=box(779, 965, 1505, 1698, 3), A=HQ, B=UP(HQ), ka=KH9, kw=KH9, mode='up'), b9)
# 手：第 8 张，都是竖着画的（手腕在下）
KHD = 7.0
vh = lambda cx, x0, x1, y0: (dict(poly=box(x0, x1, y0, 1848, 1), A=(cx, 1834), B=(cx, 1734), ka=KHD, kw=KHD, mode='right'), b8)
hands = {'hand': vh(68, 24, 112, 1707), 'hand_in': vh(172, 135, 226, 1708), 'hand_open': vh(296, 256, 353, 1681), 'hand_open_in': vh(416, 377, 481, 1680), 'hand_grip': vh(527, 502, 569, 1711)}
KF, KF9 = 6.2, 6.9
ANKLE = [(-0.3, 0, 4.0, -1, 'y')]
ft = lambda A, x0, x1, k=KF, sheet=b8, y0=1720, y1=1848: (dict(poly=box(x0, x1, y0, y1, 1), A=A, B=UP(A), ka=k, kw=k, mode='up', caps=ANKLE), sheet)
feet = {'foot': ft((634, 1762), 598, 747), 'foot_in': ft((772, 1762), 748, 868), 'foot_q': ft((1064, 1752), 1019, 1108),
        # 绷脚：脚这根骨头始终指向脚尖，所以图要转成「脚尖朝前（+x）、脚踝往后上方歪」，和平脚一个朝向；原画是脚尖朝下踮着的
        'foot_point': (dict(poly=box(1139, 1273, 1768, 1931, 1), A=(1207, 1800), B=(1207 + 83.9, 1800 - 54.5), ka=KF9, kw=KF9, mode='up', caps=[(0, 0, 4.6, -1, 'y')]), b9)}
meta = {}; sheet_items = []
def emit(group, names, items):
    imgs, piv = trim(items)
    for n, im in zip(names, imgs):
        sheet_items.append((im, piv))
        # 斜着画的脚、正对镜头的脚游戏里不用（放进去像踮着脚），只参与定画布，不导出；光头也不用（头整颗归「脸」）
        if n not in ('foot_in', 'foot_q', 'head'): im.save(f'{DST}/{prefix}_{n}.png', optimize=True)
    meta[group] = dict(size=imgs[0].size, pivot=piv); print(group, imgs[0].size, piv)
for n in ['torso', 'pelvis', 'upper_arm', 'forearm', 'thigh', 'shin', 'head', 'hair', 'hair_q']: emit(n, [n], [one(*parts[n])])
fn = list(SIDE) + list(QUAR); emit('face', fn, [one(*parts[n]) for n in fn])
emit('hand', list(hands), [one(*s) for s in hands.values()])
emit('foot', list(feet), [one(*s) for s in feet.values()])
# 脖子：垫在躯干后面的肤色圆柱（和女性素体一样）
S4 = 4; W, H = 20 * 4 * S4, 11 * 4 * S4
line = np.median(np.asarray(b8)[..., :3][(np.asarray(b8)[..., 3] > 250) & (np.asarray(b8)[..., :3].sum(axis=2) < 200)], axis=0).astype(int)
im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); ImageDraw.Draw(im).rounded_rectangle([0, 0, W - 1, H - 1], radius=H // 2, fill=tuple(int(v) for v in sh8) + (255,), outline=tuple(int(v) for v in line) + (255,), width=3 * S4)
im.resize((W // S4, H // S4), Image.LANCZOS).save(f'{DST}/{prefix}_neck.png'); meta['neck'] = dict(size=(W // S4, H // S4), pivot=(20, 22))
json.dump(meta, open(f'{prefix}_meta.json', 'w'), indent=1)
rows = [sheet_items[:9], sheet_items[9:17], sheet_items[17:]]
Wd = max(sum(i.width + 10 for i, _ in r) for r in rows); Hs = [max(i.height for i, _ in r) for r in rows]
sh = Image.new('RGBA', (Wd, sum(Hs) + 30), (255, 0, 255, 255)); y = 0
for rw, hh in zip(rows, Hs):
    x = 0
    for im, piv in rw:
        sh.alpha_composite(im, (x, y)); d = ImageDraw.Draw(sh)
        d.line([(x + piv[0] - 6, y + piv[1]), (x + piv[0] + 6, y + piv[1])], fill=(255, 0, 0, 255)); d.line([(x + piv[0], y + piv[1] - 6), (x + piv[0], y + piv[1] + 6)], fill=(255, 0, 0, 255))
        x += im.width + 10
    y += hh + 10
sh.convert('RGB').save(f'{prefix}_check.png'); print(sh.size)
