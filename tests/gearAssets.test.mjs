import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MANIFEST, SLOTS, imageSize, manifestText, readAsset, scan, templateSvg } from '../scripts/gear-assets.mjs';

// 素材库的检查脚本（scripts/gear-assets.mjs）。这个文件用 .mjs 写，因为要用 node 的文件接口。

/** 只有文件头的 PNG：够 imageSize 读尺寸和颜色类型 */
function pngHeader(w, h, colorType = 6) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b[24] = 8;
  b[25] = colorType;
  return b;
}
const svg = (w, h, body = '') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-assets-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function make(id, meta, files) {
  const dir = path.join(tmp, id);
  fs.mkdirSync(dir, { recursive: true });
  if (meta) fs.writeFileSync(path.join(dir, 'asset.json'), JSON.stringify(meta));
  for (const [name, buf] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), buf);
  return readAsset(dir, id);
}

describe('读图片尺寸', () => {
  it('PNG：尺寸和有没有透明通道', () => {
    expect(imageSize(pngHeader(96, 80), 'png')).toEqual({ w: 96, h: 80, alpha: true });
    expect(imageSize(pngHeader(96, 80, 2), 'png')).toEqual({ w: 96, h: 80, alpha: false });
    expect(imageSize(Buffer.from('not a png at all, just text......'), 'png')).toBeNull();
  });

  it('SVG：width / height，没写就看 viewBox', () => {
    expect(imageSize(svg(24, 20), 'svg')).toMatchObject({ w: 24, h: 20 });
    expect(imageSize(Buffer.from('<svg viewBox="0 0 50 48"></svg>'), 'svg')).toMatchObject({ w: 50, h: 48 });
  });

  it('WebP（VP8X）', () => {
    const b = Buffer.alloc(30);
    b.write('RIFF', 0, 'ascii');
    b.write('WEBP', 8, 'ascii');
    b.write('VP8X', 12, 'ascii');
    b[20] = 0x10;
    b.writeUIntLE(95, 24, 3);
    b.writeUIntLE(79, 27, 3);
    expect(imageSize(b, 'webp')).toEqual({ w: 96, h: 80, alpha: true });
  });
});

describe('检查一份素材', () => {
  it('4 倍 PNG：画布和挂点默认取插槽的约定，记下图片尺寸', () => {
    const r = make('glove_test', { name: '测试手套', bone: 'hand_R', style: '手绘', author: 'A' }, { 'side.png': pngHeader(96, 80), 'quarter.png': pngHeader(96, 80) });
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.asset).toEqual({
      id: 'glove_test', name: '测试手套', bone: 'hand_R',
      side: '/gear-assets/glove_test/side.png', quarter: '/gear-assets/glove_test/quarter.png',
      px: [96, 80], size: [24, 20], pivot: [4, 10], style: '手绘', author: 'A', tags: [],
    });
  });

  it('SVG 也行；asset.json 可以自己定画布和挂点', () => {
    const r = make('blade_test', { bone: 'hand_R', size: [60, 20], pivot: [6, 10] }, { 'side.svg': svg(60, 20), 'quarter.svg': svg(60, 20) });
    expect(r.problems).toEqual([]);
    expect(r.asset).toMatchObject({ size: [60, 20], pivot: [6, 10], px: [60, 20], style: '未分类' });
  });

  it('必须改的：比例不对、两张图不一样大、插槽写错、缺侧面图、SVG 里有滤镜', () => {
    expect(make('bad_ratio', { bone: 'hand_R' }, { 'side.png': pngHeader(100, 100) }).problems[0]).toContain('比例');
    expect(make('bad_pair', { bone: 'hand_R' }, { 'side.png': pngHeader(96, 80), 'quarter.png': pngHeader(48, 40) }).problems[0]).toContain('不一样大');
    expect(make('bad_bone', { bone: 'tail' }, { 'side.png': pngHeader(96, 80) }).problems[0]).toContain('bone');
    expect(make('bad_none', { bone: 'hand_R' }, {}).problems[0]).toContain('缺侧面图');
    expect(make('bad_filter', { bone: 'hand_R' }, { 'side.svg': svg(24, 20, '<filter id="b"/>') }).problems[0]).toContain('filter');
    expect(make('bad_meta', null, { 'side.png': pngHeader(96, 80) }).problems[0]).toContain('asset.json');
    for (const id of ['bad_ratio', 'bad_pair', 'bad_bone', 'bad_none', 'bad_filter', 'bad_meta']) expect(readAsset(path.join(tmp, id), id).asset).toBeUndefined();
  });

  it('提醒：没有 45 度图、位图倍数太低、没有透明通道', () => {
    const r = make('warn_test', { bone: 'hand_R' }, { 'side.png': pngHeader(24, 20, 2) });
    expect(r.problems).toEqual([]);
    expect(r.asset).toBeDefined();
    expect(r.warnings.join('\n')).toMatch(/45 度图/);
    expect(r.warnings.join('\n')).toMatch(/倍/);
    expect(r.warnings.join('\n')).toMatch(/透明/);
  });

  it('文件夹名不合规', () => {
    expect(make('Bad-Name', { bone: 'hand_R' }, { 'side.png': pngHeader(96, 80) }).problems[0]).toContain('文件夹名');
  });
});

describe('素材库和清单', () => {
  it('public/gear-assets 里的素材都没有问题，清单 src/data/gearAssets.json 是最新的（过期了运行 npm run assets）', () => {
    const { assets, problems } = scan();
    expect(problems).toEqual([]);
    expect(fs.readFileSync(MANIFEST, 'utf8').replace(/\r\n/g, '\n')).toBe(manifestText(assets));
  });

  it('每个插槽都有模板：画布大小对，标了挂点', () => {
    for (const [bone, s] of Object.entries(SLOTS)) {
      const t = templateSvg(bone, 8);
      expect(imageSize(Buffer.from(t), 'svg'), bone).toMatchObject({ w: s.canvas[0] * 8, h: s.canvas[1] * 8 });
      expect(t, bone).toContain(`viewBox="0 0 ${s.canvas[0]} ${s.canvas[1]}"`);
      expect(t, bone).toContain(`挂点 (${s.pivot[0]}, ${s.pivot[1]})`);
      const file = path.join(path.dirname(MANIFEST), '..', '..', 'gear-templates', `${bone}.svg`);
      expect(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), `${bone}：运行 node scripts/gear-assets.mjs templates`).toBe(t);
    }
  });
});
