import { describe, expect, it } from 'vitest';
import { REF_POSES, sampleClip } from '../render/animations';
import { clipCode, keysClip, type PoseKey } from './poseMode';

// 摆姿势里的「动作序列」：关键帧 → 片段、整段复制成 animations.ts 的写法

const G = REF_POSES.stand;
const KEYS: PoseKey[] = [
  { f: 0, pose: { torso: -80, upper_arm_R: 135 } },
  { f: 6, pose: { torso: -90, upper_arm_R: 170, torso_len: 0.92 }, ease: 'out' },
  { f: 8, pose: { torso: -60, upper_arm_R: 60, forearm_R_len: 1.2, upper_arm_R_dep: -20 }, ease: 'in' },
];

describe('摆姿势的动作序列', () => {
  it('当成片段：长度是最后一个关键帧，走法照关键帧写的来', () => {
    const c = keysClip(KEYS);
    expect(c.length).toBe(8);
    // out：一半时间已经走了大半；in：一半时间才走了一点
    expect(sampleClip(c, 3).torso).toBeLessThan(-88);
    expect(sampleClip(c, 7).torso).toBeLessThan(-85);
    expect(sampleClip(c, 8).torso).toBe(-60);
    expect(sampleClip(c, 7).forearm_R_len).toBeCloseTo(1 + 0.2 * 0.125);
  });

  it('复制成片段代码：帧号、姿势、走法；伸缩和纵深角跟在姿势后面', () => {
    expect(clipCode(KEYS)).toBe(
      [
        'clip(8, false, [',
        '  [0, { torso: -80, upper_arm_R: 135 }],',
        "  [6, { torso: -90, upper_arm_R: 170, torso_len: 0.92 }, 'out'],",
        "  [8, { torso: -60, upper_arm_R: 60, upper_arm_R_dep: -20, forearm_R_len: 1.2 }, 'in'],",
        ']),',
      ].join('\n'),
    );
    expect(clipCode([{ f: 0, pose: G }], () => ({ torso: 1 }))).toContain('[0, { torso: 1 }]');
  });
});
