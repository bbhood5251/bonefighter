import { describe, expect, it } from 'vitest';
import { getAllItems, sanitizeItem, sanitizeRemoteItems } from '../src/equipment/registry';
import { projectSkeleton, solvePose, yawView } from '../src/render/skeleton';
import { stanceById, stancePose } from '../src/render/stances';

// 转身的立体投影：侧面的骨架转过一个角度后在屏幕上的样子；以及装备的 45 度图。

const sk = solvePose(stancePose(stanceById('karate'), 'idle', 0));
const at = (yaw: number) => projectSkeleton(sk, yawView(yaw));

describe('骨架投影', () => {
  it('没转身（0° / 360° / 720°）和原来完全一样', () => {
    for (const yaw of [0, 360, 720]) {
      const p = at(yaw);
      for (const [name, b] of Object.entries(sk)) {
        expect(p[name].x, name).toBeCloseTo(b.x, 3);
        expect(p[name].y, name).toBeCloseTo(b.y, 6);
        expect(p[name].length, name).toBeCloseTo(b.length, 3);
        expect(p[name].lateral, name).toBeCloseTo(1, 6);
      }
    }
    expect(yawView(0).flat).toBe(true);
    expect(yawView(0).quarter).toBe(false);
  });

  it('转过去 180°：整个人左右镜像，长度不变，每根骨骼翻面', () => {
    const p = at(180);
    for (const [name, b] of Object.entries(sk)) {
      expect(p[name].x, name).toBeCloseTo(-b.x, 6);
      expect(p[name].length, name).toBeCloseTo(b.length, 6);
      expect(p[name].lateral, name).toBe(-1);
      // 骨骼末端也是镜像的
      const rad = (d: number) => (d * Math.PI) / 180;
      expect(p[name].x + Math.cos(rad(p[name].angle)) * p[name].length, name).toBeCloseTo(-(b.x + Math.cos(rad(b.angle)) * b.length), 6);
    }
    expect(yawView(180).turned).toBe(true);
    expect(yawView(180).quarter).toBe(false);
  });

  it('正对镜头（90°）：两边的肩、胯左右分开，靠镜头那一侧转到身后那边', () => {
    const p = at(90);
    expect(p.upper_arm_L.x - p.upper_arm_R.x).toBeGreaterThan(24);
    expect(p.thigh_L.x - p.thigh_R.x).toBeGreaterThan(14);
    // 中线上的部位不动
    expect(p.torso.x).toBeCloseTo(0, 6);
    // 背对镜头时两边反过来
    const q = at(270);
    expect(q.upper_arm_R.x - q.upper_arm_L.x).toBeGreaterThan(24);
  });

  it('朝镜头伸的肢体变短，竖着的不变；粗细交给 lateral，肢体永远是 ±1', () => {
    const kick = solvePose({ ...stancePose(stanceById('karate'), 'idle', 0), thigh_R: 0, shin_R: 0 });
    const p = projectSkeleton(kick, yawView(60));
    expect(p.thigh_R.length).toBeCloseTo(kick.thigh_R.length * 0.5, 3);
    const up = solvePose({ ...stancePose(stanceById('karate'), 'idle', 0), thigh_R: 90, shin_R: 0 });
    expect(projectSkeleton(up, yawView(60)).thigh_R.length).toBeCloseTo(up.thigh_R.length, 3);
    for (const yaw of [30, 90, 200, 300]) expect(Math.abs(at(yaw).forearm_R.lateral)).toBe(1);
  });

  it('有厚度的部位转到哪个角度都不会变薄', () => {
    for (let yaw = 0; yaw < 360; yaw += 15) {
      const v = yawView(yaw);
      expect(v.wide, `yaw ${yaw}`).toBeGreaterThan(0.7);
      expect(Math.abs(at(yaw).torso.lateral), `yaw ${yaw}`).toBeGreaterThan(0.7);
      expect(at(yaw).pelvis.along, `yaw ${yaw}`).toBeGreaterThan(0.7);
    }
  });

  it('偏离侧面超过约 9° 就换 45 度画法；背朝镜头的半圈标成 back', () => {
    expect(yawView(6).quarter).toBe(false);
    expect(yawView(15).quarter).toBe(true);
    expect(yawView(45).quarter).toBe(true);
    expect(yawView(45).back).toBe(false);
    expect(yawView(135).back).toBe(false);
    expect(yawView(225).back).toBe(true);
    expect(yawView(315).back).toBe(true);
    expect(yawView(175).quarter).toBe(false);
  });
});

describe('装备的 45 度图', () => {
  // public/equipment 下所有 SVG 的源码（文件名 → 内容）
  const svgs = Object.fromEntries(
    Object.entries(import.meta.glob<string>('../public/equipment/*.svg', { query: '?raw', import: 'default', eager: true })).map(([k, v]) => [k.split('/').pop()!, v]),
  );

  it('每件内置装备的每个部件都有 45 度图，图片文件也真的存在', () => {
    expect(Object.keys(svgs).length).toBeGreaterThan(70);
    for (const it of getAllItems()) {
      // gc_ / gm_ 开头的是位图裁剪的素体：用的是 PNG，45 度图只有头、手、脚有
      if (it.id.startsWith('gc_') || it.id.startsWith('gm_')) continue;
      for (const p of [...it.parts, ...(it.wield ?? [])]) {
        // 素材库里的图（/gear-assets/）由 tests/gearAssets.test.ts 检查，这里只管原版图
        if (!p.image.startsWith('/equipment/')) continue;
        expect(p.image45, it.id).toBe(p.image.replace('.svg', '_q.svg'));
        expect(svgs[p.image.split('/').pop()!], p.image).toBeTruthy();
        expect(svgs[p.image45!.split('/').pop()!], p.image45).toBeTruthy();
      }
    }
  });

  it('45 度图的画布和侧面图一样大（挂点通用）', () => {
    const size = (f: string) => /width="(\d+)" height="(\d+)"/.exec(svgs[f])!.slice(1, 3).join('x');
    for (const f of Object.keys(svgs).filter((x) => x.endsWith('_q.svg'))) expect(size(f), f).toBe(size(f.replace('_q.svg', '.svg')));
  });

  it('清洗装备数据时保留 45 度图；对方发来的不安全地址会被去掉，装备本身留下', () => {
    const crown = getAllItems().find((x) => x.id === 'crown_flame')!;
    expect(sanitizeItem(crown).parts[0].image45).toBe(crown.parts[0].image45);
    const evil = { ...crown, parts: [{ ...crown.parts[0], image45: 'https://example.com/x.svg', pivot45: [1, 2] as [number, number] }] };
    const [clean] = sanitizeRemoteItems([evil]);
    expect(clean.parts).toHaveLength(1);
    expect(clean.parts[0].image45).toBeUndefined();
    expect(clean.parts[0].pivot45).toBeUndefined();
    const [ok] = sanitizeRemoteItems([crown]);
    expect(ok.parts[0].image45).toBe(crown.parts[0].image45);
  });
});
