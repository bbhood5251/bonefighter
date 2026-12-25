# 按固定版式拆部件图（docs/cutout-body-prompt.md 里的「三张图」）：抠掉灰底 → 按行列认出每一块 → 摆正、统一缩放、估挂点 → 导出。
#
#   python scripts/cut-sheet.py <图片> <版式> <前缀> [修正.json]
#   例：python scripts/cut-sheet.py sheet.webp body bf_slim
#
# 输出：public/equipment/<前缀>_<部件>.png（每个游戏像素 4 个图片像素）、src/data/cut/<前缀>.json（每张图的大小和挂点）、
#       <前缀>_check.png（对照图：每块标了挂点，放在当前目录）。
# 修正文件（可选）：{ "<部件>": { "pivot": [dx, dy], "ka": 倍率, "kw": 倍率, "up": [x, y] } }，只写要改的；dx/dy 是游戏像素。
# 依赖：pillow、numpy、scipy。
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

PX = 4  # 每个游戏像素出几个图片像素（装备的 scale = 1 / PX）

LAYOUTS = {
    # 躯体图：5 行 3 / 3 / 4 / 6 / 4
    'body': [
        ['head', 'torso', 'pelvis'],
        ['head_q', 'torso_q', 'pelvis_q'],
        ['upper_arm', 'forearm', 'thigh', 'shin'],
        ['hand', 'hand_in', 'hand_open', 'hand_open_in', 'hand_grip', 'hand_q'],
        ['foot', 'foot_in', 'foot_point', 'foot_q'],
    ],
    # 头图：2 行 4 / 4（侧面四个表情，45 度四个表情）
    'head': [
        ['face', 'face_attack', 'face_hurt', 'face_win'],
        ['face_q', 'face_attack_q', 'face_hurt_q', 'face_win_q'],
    ],
    # 发型图：2 行 2 / 2（头顶、长发；没有长发的是 1 / 1）
    'hair': [['hair_top', 'hair_tail'], ['hair_top_q', 'hair_tail_q']],
    'hair1': [['hair_top'], ['hair_top_q']],
}

# 骨骼长度（游戏像素）
BONE = {'upper_arm': 27, 'forearm': 25, 'thigh': 40, 'shin': 40}
# 躯干骨骼的长度（髋到肩）
TORSO_LEN = 46
# 躯干那一块的底端比髋关节低多少（游戏像素）；髋关节在短裤从上往下多少的位置
TORSO_BELOW, HIP_AT = 2, 0.45
# 目标大小（游戏像素）：拳头的长、平脚的长（手脚在图上是放大画的，单独定）
FIST_LEN, FOOT_LEN = 14, 23
# 头：原画的头偏大（二次元比例），骨骼的腿又比原画长，按这个倍率缩一点才不显得头重脚轻
HEAD_FIT = 0.9
# 标准身材下各部位的宽度（游戏像素，和骨骼自带的画法一样粗：见 src/render/skeleton.ts 的 SLOTS）。
# 原画不管画的是胖是瘦，一律裁成这个粗细；纤细 / 标准 / 魁梧由游戏里的体型参数（四肢粗细、胖瘦）去收放，
# 穿在上面的装备也是按这个粗细画的，所以两边一起变
LIMB_W = {'upper_arm': 13, 'forearm': 11, 'thigh': 17, 'shin': 14}
# 躯干最宽处（胸）的宽度；胯和躯干用同一个横向比例，腰才接得上
TORSO_W = 34


def key(path):
    """抠掉灰底：和四角颜色接近、又连着图片边缘的算背景；轮廓最外面一圈里偏灰的也去掉"""
    im = Image.open(path).convert('RGB')
    a = np.asarray(im).astype(int)
    bgc = np.median(np.concatenate([a[:20, :20].reshape(-1, 3), a[:20, -20:].reshape(-1, 3)]), axis=0)
    near = np.abs(a - bgc).sum(axis=2) < 45
    lab, _ = ndimage.label(near)
    edge = set(lab[0, :]) | set(lab[-1, :]) | set(lab[:, 0]) | set(lab[:, -1])
    edge.discard(0)
    solid = ndimage.binary_opening(~np.isin(lab, list(edge)), iterations=1)
    band = solid & ~ndimage.binary_erosion(solid, iterations=2)
    kill = band & (np.abs(a - bgc).sum(axis=2) < 110) & (a.min(axis=2) > 70)
    alpha = np.clip(ndimage.gaussian_filter(np.where(solid & ~kill, 255.0, 0.0), 0.6), 0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([np.asarray(im), alpha]).astype(np.uint8))


def pieces(src, rows):
    """连通块 → 按行（竖直方向的间隔）分组、行内从左到右。个数和版式对不上就报错"""
    al = np.asarray(src)[:, :, 3] > 128
    lab, n = ndimage.label(al)
    sz = ndimage.sum(al, lab, range(1, n + 1))
    objs = [(i + 1, sl) for i, sl in enumerate(ndimage.find_objects(lab)) if sz[i] > al.size * 0.0008]
    # 分行：按上边排序，和这一行已有的块在竖直方向上有重叠就算同一行（同一行的块不一定一样高、也不一定对齐）
    objs.sort(key=lambda o: o[1][0].start)
    out, cur, bottom = [], [], None
    for o in objs:
        if bottom is not None and o[1][0].start > bottom - (o[1][0].stop - o[1][0].start) * 0.15:
            out.append(cur); cur = []; bottom = None
        cur.append(o); bottom = o[1][0].stop if bottom is None else max(bottom, o[1][0].stop)
    out.append(cur)
    got = [len(r) for r in out]
    want = [len(r) for r in rows]
    if got != want:
        raise SystemExit(f'每行的块数对不上：图上是 {got}，版式要 {want}。检查有没有两块粘在一起、多画或漏画的')
    res = {}
    for names, r in zip(rows, out):
        r.sort(key=lambda o: o[1][1].start)
        for name, (i, sl) in zip(names, r):
            res[name] = (lab == i, (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop))
    return res


def cut(src, mask, box, A, B, ka, kw, mode):
    """把一块摆正：A = 挂点，A→B = 骨骼方向，ka / kw = 沿骨骼 / 垂直骨骼每个游戏像素占原图多少像素。
    mode 'right'：骨骼朝右；'up'：骨骼朝上。返回 (图, 挂点像素)"""
    m = Image.fromarray((ndimage.binary_dilation(mask, iterations=2) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    part = src.copy()
    part.putalpha(Image.fromarray((np.asarray(src)[:, :, 3].astype(int) * np.asarray(m) // 255).astype(np.uint8)))
    dx, dy = B[0] - A[0], B[1] - A[1]
    L = math.hypot(dx, dy); d = (dx / L, dy / L); n = (-d[1], d[0])
    def to_g(p):
        al = ((p[0] - A[0]) * d[0] + (p[1] - A[1]) * d[1]) / ka
        ac = ((p[0] - A[0]) * n[0] + (p[1] - A[1]) * n[1]) / kw
        return (ac, -al) if mode == 'up' else (al, ac)
    x0, y0, x1, y1 = box
    gs = [to_g(p) for p in [(x0 - 4, y0 - 4), (x1 + 4, y0 - 4), (x1 + 4, y1 + 4), (x0 - 4, y1 + 4)]]
    gx0 = math.floor(min(g[0] for g in gs)) - 1; gy0 = math.floor(min(g[1] for g in gs)) - 1
    gx1 = math.ceil(max(g[0] for g in gs)) + 1; gy1 = math.ceil(max(g[1] for g in gs)) + 1
    if mode == 'up':
        ax, ay = (n[0] * kw, n[1] * kw), (-d[0] * ka, -d[1] * ka)
    else:
        ax, ay = (d[0] * ka, d[1] * ka), (n[0] * kw, n[1] * kw)
    co = (ax[0] / PX, ay[0] / PX, A[0] + ax[0] * gx0 + ay[0] * gy0, ax[1] / PX, ay[1] / PX, A[1] + ax[1] * gx0 + ay[1] * gy0)
    img = part.transform(((gx1 - gx0) * PX, (gy1 - gy0) * PX), Image.AFFINE, co, resample=Image.BICUBIC)
    return img, (-gx0 * PX, -gy0 * PX)


def round_end(item, cx, r):
    """平切的那一头修成圆头：gx > cx 的部分只留以 (cx, 0) 为圆心、半径 r 的圆内（游戏像素，挂点为原点）"""
    im, piv = item
    a = np.array(im).astype(float)
    v, u = np.mgrid[0:im.height, 0:im.width]
    gx = (u - piv[0]) / PX; gy = (v - piv[1]) / PX
    keep = np.clip((r - np.hypot(gx - cx, gy)) * PX / 1.5 + 0.5, 0, 1)
    a[:, :, 3] = np.where(gx > cx, a[:, :, 3] * keep, a[:, :, 3])
    return Image.fromarray(a.astype(np.uint8)), piv


def crop(item):
    im, piv = item
    bb = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    return im.crop(bb), (piv[0] - bb[0], piv[1] - bb[1])


def span(mask, lo, hi, axis):
    """axis 0：第 lo~hi 列里内容在竖直方向的中点（y）；axis 1：第 lo~hi 行里内容在水平方向的中点（x）"""
    sub = mask[:, lo:hi] if axis == 0 else mask[lo:hi, :]
    idx = np.where(sub.any(axis=1 - axis))[0]
    return (idx.min() + idx.max()) / 2 if len(idx) else None


def main():
    path, layout, prefix = sys.argv[1], sys.argv[2], sys.argv[3]
    fix = json.load(open(sys.argv[4], encoding='utf8')) if len(sys.argv) > 4 else {}
    src = key(path)
    got = pieces(src, LAYOUTS[layout])
    rgb = np.asarray(src)[:, :, :3].astype(int)
    # 底衣：深色、不偏色（描边是深棕，不算）
    dark = (rgb.sum(axis=2) < 300) & (rgb.max(axis=2) - rgb.min(axis=2) < 22)
    # 横向的基准：上臂多粗。没有上臂的版式（头图、发型图）不需要
    # 躯干、胯上的关节位置（原图像素），和全身统一的比例 K（原图多少像素 = 1 个游戏像素）：肩窝到髋关节 = 躯干骨骼的长度
    lm = {}
    for name in ('torso', 'torso_q', 'pelvis', 'pelvis_q'):
        if name not in got: continue
        m, (x0, y0, x1, y1) = got[name]; w, h = x1 - x0, y1 - y0
        skin = m & (rgb[:, :, 0] > 170) & (rgb[:, :, 0] - rgb[:, :, 2] > 25)
        if name.startswith('torso'):
            # 肩头：上半截里那块被底衣围着的肤色圆头（连着顶边的那块是脖子，不算）
            up = skin.copy(); up[y0 + int(h * 0.45):, :] = False
            lab, n = ndimage.label(ndimage.binary_opening(up, iterations=2))
            neck = set(lab[y0:y0 + max(3, h // 20), :].ravel()); neck.discard(0)
            sz = [(ndimage.sum(up, lab, i), i) for i in range(1, n + 1) if i not in neck]
            neck_x = span(m, y0, y0 + max(3, h // 12), 1)
            if sz:
                cy, cx = ndimage.center_of_mass(lab == max(sz)[1])
            else:
                cx, cy = neck_x, y0 + h * 0.2
            lm[name] = dict(sock=(cx, cy), neck_x=neck_x, waist_x=span(m, y1 - max(3, h // 8), y1, 1), bottom=y1)
        else:
            d = dark & m
            ys = np.where(d.any(axis=1))[0]; xs = np.where(d.any(axis=0))[0]
            lm[name] = dict(hip=((xs.min() + xs.max()) / 2, ys.min() + (ys.max() - ys.min()) * HIP_AT), hip_drop=(ys.max() - ys.min()) * HIP_AT,
                            waist_x=span(m, int(ys.min()), int(ys.min()) + max(3, h // 10), 1))
    K = None
    if 'torso' in lm:
        t, pl = lm['torso'], lm['pelvis']
        K = (t['bottom'] - t['sock'][1]) / (TORSO_LEN + TORSO_BELOW)
        m_, (tx0, ty0, tx1, ty1) = got['torso']
        TW = float(m_[ty0:ty0 + (ty1 - ty0) // 2, :].sum(axis=1).max()) / TORSO_W
        print('K', round(K, 2))
    out = {}
    for name, (m, (x0, y0, x1, y1)) in got.items():
        f = fix.get(name, {})
        w, h = x1 - x0, y1 - y0
        base = name[:-2] if name.endswith('_q') else name
        caps = None; start = None
        if base in BONE:
            # 四肢：左端是关节（圆头的圆心），右端平切
            r0 = m[:, x0:x0 + max(3, w // 12)].sum(axis=0).max() / 2
            thick = float(np.median(m[:, x0 + w // 3:x1 - w // 3].sum(axis=0)))
            A = (x0 + min(r0, thick * 0.55), span(m, x0, x0 + max(4, w // 10), 0))
            # 右端是圆头：骨骼末端 = 圆头的圆心
            ex = x1 - thick * 0.5
            ka, kw = (ex - A[0]) / BONE[base], thick / LIMB_W[base]
            B, mode = (ex, span(m, x1 - max(4, w // 10), x1, 0)), 'right'
            caps = (BONE[base], thick / kw / 2)
            start = thick / kw / 2
        elif base in ('head',) or base.startswith('face'):
            k = K / HEAD_FIT if K else h / 38
            A = (span(m, y1 - max(3, h // 10), y1, 1), y1 - 5.5 * k)
            # 脖子底下外翻的那一圈去掉（躯干自己带着脖子，头的脖子插在里面）
            m = m.copy(); m[int(y1 - 3.2 * k):, :] = False
            B, ka, kw, mode = (A[0], A[1] - 100), k, k, 'up'
        elif base == 'torso':
            t = lm[name]; pl = lm['pelvis_q' if name.endswith('_q') else 'pelvis']
            ka, kw = K, TW
            # 挂点 = 髋关节：躯干一直画到肚脐以下，底端比髋关节低 TORSO_BELOW；腰的中线对着胯的裤腰中线
            # 对中线用的是躯干在「裤腰那么高」的那一截，不是最底下的圆头
            wy = int(t['bottom'] - TORSO_BELOW * K - pl['hip_drop'])
            wx = span(m, wy - 3, wy + 3, 1)
            # 裤腰以下的那截肚子（原画画成一个比胯还宽的圆头）去掉：胯画在躯干上面，裤腰上那条肚皮正好盖住切口
            m = m.copy(); m[int(wy + 1.5 * K):, :] = False
            A = (wx + pl['hip'][0] - pl['waist_x'], t['bottom'] - TORSO_BELOW * K)
            # 骨骼顶端（肩）= 肩头的高度；左右落在肩头和脖子之间（手臂接肩头，头接脖子）
            B, mode = (t['sock'][0] * 0.5 + t['neck_x'] * 0.5, t['sock'][1]), 'up'
        elif base == 'pelvis':
            pl = lm[name]
            ka, kw = K, TW
            A = pl['hip']; B, mode = (A[0], A[1] - 100), 'up'
            # 短裤下面露出来的腿根去掉（大腿自己有），只留短裤和裤腰上面那一条肚子
            cutoff = np.zeros_like(m); cutoff[int(A[1]):, :] = True
            m = m & ~(cutoff & ~ndimage.binary_dilation(ndimage.binary_opening(dark & m, iterations=2), iterations=3))
            lab, n = ndimage.label(m)
            if n > 1: m = lab == 1 + int(np.argmax(ndimage.sum(m, lab, range(1, n + 1))))
        elif base.startswith('hand'):
            fm, fb = got['hand']
            k = (fb[2] - fb[0]) / FIST_LEN
            A = (x0 + 0.5 * k, span(m, x0, x0 + max(3, w // 12), 0))
            B, ka, kw, mode = (A[0] + 100, A[1]), k, k, 'right'
        elif base.startswith('foot'):
            fm, fb = got['foot']
            k = (fb[2] - fb[0]) / FOOT_LEN
            top = span(m, y0, y0 + max(3, h // 12), 1)
            A = (top, y0 + 6.5 * k)
            up = (0.0, -1.0)
            if base == 'foot_point':
                # 绷直的脚：脚踝那一截朝哪边斜，就把那个方向摆成朝上（和小腿对齐）
                lo = span(m, y0 + int(h * 0.3), y0 + int(h * 0.4), 1)
                vx, vy = top - lo, -(h * 0.3)
                L = math.hypot(vx, vy); up = (vx / L, vy / L)
                A = (top - up[0] * 6.5 * k, y0 - up[1] * 6.5 * k)
            if 'up' in f: up = tuple(f['up'])
            B, ka, kw, mode = (A[0] + up[0] * 100, A[1] + up[1] * 100), k, k, 'up'
            ankle = float(m[y0 + max(2, h // 10), :].sum()) / k / 2
        else:
            # 发型：和头一个比例，要靠修正文件给挂点（先按底边中点）
            k = K if K else h / 38
            A = ((x0 + x1) / 2, y1)
            B, ka, kw, mode = (A[0], A[1] - 100), k, k, 'up'
        ka *= f.get('ka', 1); kw *= f.get('kw', 1)
        piece = src
        item = cut(piece, m, (x0, y0, x1, y1), A, B, ka, kw, mode)
        if caps: item = round_end(item, *caps)
        if start:
            # 关节那一头也修成圆头（大腿根的裤腿是平切的）
            im, piv = item
            a = np.array(im).astype(float)
            v, u = np.mgrid[0:im.height, 0:im.width]
            gx = (u - piv[0]) / PX; gy = (v - piv[1]) / PX
            a[:, :, 3] = np.where(gx < 0, a[:, :, 3] * np.clip((start - np.hypot(gx, gy)) * PX / 1.5 + 0.5, 0, 1), a[:, :, 3])
            item = (Image.fromarray(a.astype(np.uint8)), piv)
        if base.startswith('foot'):
            # 脚踝上面的断面去掉：挂点以上只留圆头
            im, piv = item
            a = np.array(im).astype(float)
            v, u = np.mgrid[0:im.height, 0:im.width]
            gx = (u - piv[0]) / PX; gy = (v - piv[1]) / PX
            a[:, :, 3] = np.where(gy < 0, a[:, :, 3] * np.clip((ankle - np.hypot(gx, gy)) * PX / 1.5 + 0.5, 0, 1), a[:, :, 3])
            item = (Image.fromarray(a.astype(np.uint8)), piv)
        im, piv = crop(item)
        dx, dy = f.get('pivot', (0, 0))
        out[name] = (im, (round(piv[0] + dx * PX), round(piv[1] + dy * PX)))
    # 手、脚、脸各自共用一个画布和挂点（游戏里换造型 / 表情不换挂点）
    for g in ('hand', 'foot', 'face'):
        names = [n for n in out if n == g or n.startswith(g + '_')]
        if len(names) < 2: continue
        l = max(out[n][1][0] for n in names); t = max(out[n][1][1] for n in names)
        r = max(out[n][0].width - out[n][1][0] for n in names); b = max(out[n][0].height - out[n][1][1] for n in names)
        for n in names:
            im, piv = out[n]
            c = Image.new('RGBA', (l + r, t + b), (0, 0, 0, 0)); c.alpha_composite(im, (l - piv[0], t - piv[1]))
            out[n] = (c, (l, t))
    os.makedirs('src/data/cut', exist_ok=True)
    meta = {}
    for name, (im, piv) in out.items():
        im.save(f'public/equipment/{prefix}_{name}.png', optimize=True)
        meta[name] = {'size': list(im.size), 'pivot': list(piv)}
    json.dump(meta, open(f'src/data/cut/{prefix}.json', 'w', encoding='utf8'), indent=1)
    # 对照图
    items = list(out.items()); per = 7
    rows = [items[i:i + per] for i in range(0, len(items), per)]
    W = max(sum(im.width + 12 for _, (im, _) in r) for r in rows)
    Hs = [max(im.height for _, (im, _) in r) + 16 for r in rows]
    sh = Image.new('RGBA', (W, sum(Hs)), (255, 0, 255, 255)); d = ImageDraw.Draw(sh); y = 0
    for r, hh in zip(rows, Hs):
        x = 0
        for name, (im, piv) in r:
            sh.alpha_composite(im, (x, y + 14)); d.text((x + 2, y + 1), name, fill=(0, 0, 0, 255))
            px, py = x + piv[0], y + 14 + piv[1]
            d.line([(px - 6, py), (px + 6, py)], fill=(255, 0, 0, 255)); d.line([(px, py - 6), (px, py + 6)], fill=(255, 0, 0, 255))
            x += im.width + 12
        y += hh
    sh.convert('RGB').save(f'{prefix}_check.png')
    for name, v in meta.items(): print(name, v['size'], v['pivot'])


main()
