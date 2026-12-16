import { describe, expect, it } from 'vitest';
import { CLIPS, sampleClip } from '../src/render/animations';
import { placeBones } from '../src/render/rig3d/layout';
import { liftBones } from '../src/render/rig3d/lift';
import { BONES, solvePose } from '../src/render/skeleton';

const RAD = Math.PI / 180;
const poseOf = (clip: string, frame: number) => solvePose(sampleClip(CLIPS[clip], frame));
const end = (sk: ReturnType<typeof solvePose>, b: string) => {
  const w = sk[b];
  return [w.x + Math.cos(w.angle * RAD) * w.length, -(w.y + Math.sin(w.angle * RAD) * w.length)];
};

describe('2D 姿势换算成立体的（试验）', () => {
  it('规则全关时和平放的摆法一样', () => {
    const sk = poseOf('s_hp', 8);
    const flat = placeBones(sk);
    const lifted = liftBones(sk, { depth: false, twist: false });
    for (const b of BONES) {
      const f = flat[b.name];
      const l = lifted[b.name];
      expect(l.pos[0]).toBeCloseTo(f.x, 4);
      expect(l.pos[1]).toBeCloseTo(f.y, 4);
      expect(l.pos[2]).toBeCloseTo(f.z, 4);
      expect(l.x[0]).toBeCloseTo(Math.cos(f.rot), 4);
      expect(l.x[1]).toBeCloseTo(Math.sin(f.rot), 4);
      expect(l.x[2]).toBeCloseTo(0, 4);
    }
  });

  it('手腕、脚踝的前后上下照抄 2D（够得着的时候）', () => {
    for (const [clip, frame] of [['idle', 0], ['walk', 10], ['s_lp', 4], ['crouch', 0]] as const) {
      const sk = poseOf(clip, frame);
      const l = liftBones(sk);
      for (const [limb, tip] of [['forearm_R', 'hand_R'], ['forearm_L', 'hand_L'], ['shin_R', 'foot_R'], ['shin_L', 'foot_L']]) {
        const [x, y] = end(sk, limb);
        // 胸口拧过以后肩膀挪了，伸直的手可能差一点够不着
        expect(Math.abs(l[tip].pos[0] - x)).toBeLessThan(4);
        expect(Math.abs(l[tip].pos[1] - y)).toBeLessThan(4);
      }
    }
  });

  it('每根骨骼的三根轴都是正交的单位向量，骨骼长度不变', () => {
    const sk = poseOf('s_hk', 10);
    const l = liftBones(sk);
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const b of BONES) {
      const p = l[b.name];
      for (const v of [p.x, p.y, p.z]) expect(dot(v, v)).toBeCloseTo(1, 5);
      expect(dot(p.x, p.y)).toBeCloseTo(0, 5);
      expect(dot(p.x, p.z)).toBeCloseTo(0, 5);
    }
    for (const [a, c] of [['upper_arm_R', 'forearm_R'], ['thigh_L', 'shin_L']]) {
      const d = Math.hypot(...l[c].pos.map((v, i) => v - l[a].pos[i]));
      expect(d).toBeCloseTo(sk[a].length, 3);
    }
  });
});
