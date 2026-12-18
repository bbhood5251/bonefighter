import { describe, expect, it } from 'vitest';
import { CLIPS, REF_POSES, sampleClip, type Clip } from './animations';
import { placeBones, screenOf } from './rig3d/layout';
import { BONES, projectSkeleton, solvePose, yawView } from './skeleton';
import { stanceById, stancePose } from './stances';

// 伸缩（骨骼名_len）和纵深角（骨骼名_dep）：只影响画面的两个姿势值

const G = REF_POSES.stand;
const tipX = (b: { x: number; angle: number; length: number }): number => b.x + Math.cos((b.angle * Math.PI) / 180) * b.length;

describe('伸缩和纵深角', () => {
  it('不写这两样：骨架和原来一样，不多出字段', () => {
    const sk = solvePose(G);
    for (const b of BONES) {
      expect(sk[b.name].length).toBe(b.length);
      expect(sk[b.name].z).toBeUndefined();
      expect(sk[b.name].dz).toBeUndefined();
    }
    const flat = projectSkeleton(sk, yawView(0));
    for (const b of BONES) expect(flat[b.name].along).toBe(1);
  });

  it('伸缩：骨骼变长，子骨骼跟着挪，图沿骨骼方向拉长', () => {
    const sk = solvePose({ ...G, upper_arm_R: 90, forearm_R: 0, forearm_R_len: 1.2 });
    expect(sk.forearm_R.length).toBeCloseTo(25 * 1.2);
    const plain = solvePose({ ...G, upper_arm_R: 90, forearm_R: 0 });
    expect(Math.hypot(sk.hand_R.x - plain.hand_R.x, sk.hand_R.y - plain.hand_R.y)).toBeCloseTo(5);
    expect(projectSkeleton(sk, yawView(0)).forearm_R.along).toBeCloseTo(1.2);
  });

  it('纵深角：侧面看按 cos 缩短，子骨骼离开纸面', () => {
    const sk = solvePose({ ...G, forearm_R_dep: 60 });
    expect(sk.forearm_R.length).toBeCloseTo(12.5);
    expect(sk.forearm_R.dz).toBeCloseTo(25 * Math.sin(Math.PI / 3));
    expect(sk.hand_R.z).toBeCloseTo(25 * Math.sin(Math.PI / 3));
    expect(projectSkeleton(sk, yawView(0)).forearm_R.along).toBeCloseTo(0.5);
  });

  it('纵深角：转到正面时，朝镜头伸的骨骼在屏幕上显出来，而且和 3D 的摆法对得上', () => {
    // 上臂垂着，小臂水平朝前再朝镜头倾 90° 以内
    const sk = solvePose({ ...G, torso: -90, upper_arm_R: 180, forearm_R: -90, forearm_R_dep: 50, hand_R: 0 });
    for (const yaw of [0, 30, 90, 200]) {
      const view = projectSkeleton(sk, yawView(yaw));
      const place = placeBones(sk);
      const at = screenOf(place.hand_R, yaw);
      expect(view.hand_R.x).toBeCloseTo(at.x);
      expect(view.hand_R.y).toBeCloseTo(at.y);
      // 小臂的末端 = 手的起点
      expect(tipX(view.forearm_R)).toBeCloseTo(view.hand_R.x);
    }
    expect(placeBones(sk).forearm_R.tilt).toBeCloseTo((50 * Math.PI) / 180);
  });

  it('关键帧之间直接插值，没写的那一头是「没有」；叠到别的站姿上照样带着', () => {
    const c: Clip = { length: 10, loop: false, keys: [{ f: 0, pose: G }, { f: 10, pose: { ...G, shin_R_len: 1.2, thigh_R_dep: 40 } }] };
    const mid = sampleClip(c, 5);
    expect(mid.shin_R_len).toBeCloseTo(1.1);
    expect(mid.thigh_R_dep).toBeCloseTo(20);
    CLIPS.__shape_test = c;
    try {
      const p = stancePose(stanceById('boxing'), '__shape_test', 10);
      expect(p.shin_R_len).toBeCloseTo(1.2);
      expect(p.thigh_R_dep).toBeCloseTo(40);
    } finally {
      delete CLIPS.__shape_test;
    }
  });
});
