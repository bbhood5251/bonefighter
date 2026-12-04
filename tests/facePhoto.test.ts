import { describe, expect, it } from 'vitest';
import { buildEquipViews, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { PHOTO_FACE_ID, PHOTO_HEAD_R, PHOTO_PX, PHOTO_SIZE, paintPhoto, photoFaceItem } from '../src/ui/facePhoto';

// 图片脸：玩家传的图包成一件「脸」外观装备（头的图），走装备原来的存盘 / 联机那条路。

const IMG = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

describe('图片脸', () => {
  it('是一件「脸」外观：没有属性和标签，id 以 custom_ 开头', () => {
    const it = photoFaceItem(IMG, 1, false);
    expect(it.slot).toBe('face');
    expect(it.id).toBe(PHOTO_FACE_ID);
    expect(it.id.startsWith('custom_')).toBe(true);
    expect(it.stats).toEqual({ str: 0, agi: 0, end: 0, wgt: 0 });
    expect(it.tags).toEqual([]);
    // 只代替头本身：一个 body 层的部件，图里半径 PHOTO_HEAD_R 的圆对上半径 15 的头骨
    expect(it.parts).toHaveLength(1);
    expect(it.parts[0]).toMatchObject({ slot: 'head', layer: 'body', rotation: 90, image: IMG });
    expect(it.parts[0].scale * PHOTO_HEAD_R).toBeCloseTo(15, 1);
    // 挂点在头心正下方（脖子关节）
    expect(it.parts[0].pivot[0]).toBe(PHOTO_PX / 2);
    expect(it.parts[0].pivot[1]).toBeGreaterThan(PHOTO_PX / 2);
  });

  it('盖在头饰上面：头本身换成空图（不画代码头），图片画在最前面一层', () => {
    const it = photoFaceItem(IMG, 1.5);
    expect(it.parts.map((p) => p.layer)).toEqual(['body', 'front']);
    expect(it.parts[1].image).toBe(IMG);
    expect(it.parts[1].scale * PHOTO_HEAD_R).toBeCloseTo(15 * 1.5, 1);
    expect(it.parts[0].image).not.toBe(IMG);
  });

  it('头的大小夹在允许的范围里', () => {
    expect(photoFaceItem(IMG, 99, false).parts[0].scale * PHOTO_HEAD_R).toBeCloseTo(15 * PHOTO_SIZE[1], 1);
    expect(photoFaceItem(IMG, 0, false).parts[0].scale * PHOTO_HEAD_R).toBeCloseTo(15 * PHOTO_SIZE[0], 1);
    expect(photoFaceItem(IMG, NaN, false).parts[0].scale * PHOTO_HEAD_R).toBeCloseTo(15, 1);
  });

  it('存盘整理、联机清洗之后还是原样，画的时候两个部件都在', () => {
    const it = photoFaceItem(IMG, 1.3);
    expect(sanitizeItem(it).parts).toMatchObject(it.parts);
    const remote = sanitizeRemoteItems([it]);
    expect(remote).toHaveLength(1);
    expect(remote[0].parts).toMatchObject(it.parts);
    const view = buildEquipViews([it]).equip;
    expect(JSON.stringify(view)).toContain(IMG);
  });

  it('裁剪：圆头会裁、原样不裁，没尺寸的图不画', () => {
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (..._a: unknown[]) => void calls.push(String(k)), set: () => true }) as unknown as CanvasRenderingContext2D;
    const img = {} as CanvasImageSource;
    paintPhoto(ctx, img, 300, 200, { zoom: 1, x: 0, y: 0, flip: false, shape: 'circle' });
    expect(calls).toContain('clip');
    expect(calls).toContain('drawImage');
    calls.length = 0;
    paintPhoto(ctx, img, 300, 200, { zoom: 2, x: 5, y: -5, flip: true, shape: 'free' });
    expect(calls).not.toContain('clip');
    expect(calls).toContain('drawImage');
    calls.length = 0;
    paintPhoto(ctx, img, 0, 0, { zoom: 1, x: 0, y: 0, flip: false, shape: 'circle' });
    expect(calls).not.toContain('drawImage');
  });
});
