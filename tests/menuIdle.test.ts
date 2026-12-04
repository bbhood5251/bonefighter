import { describe, expect, it } from 'vitest';
import { CLIPS, clipMeta } from '../src/render/animations';
import { MENU_BREATHS, MENU_IDLES, breathFrames, menuIdleAt, nextMenuIdle } from '../src/render/menuIdle';
import { STANCES, stancePose } from '../src/render/stances';

// 主界面的待机：呼吸几个来回 → 一段小动作 → 呼吸 → 下一段，循环。小动作首尾都是站姿，接得上。

describe('主界面的待机小动作', () => {
  it('每段小动作都有片段，不循环，中间整身直接取值、首尾接回站姿', () => {
    expect(MENU_IDLES.length).toBeGreaterThanOrEqual(2);
    expect(new Set(MENU_IDLES.map((m) => m.id)).size).toBe(MENU_IDLES.length);
    for (const m of MENU_IDLES) {
      const c = CLIPS[m.clip];
      expect(c, m.id).toBeTruthy();
      expect(c.loop, m.id).toBe(false);
      const meta = clipMeta(m.clip);
      expect(meta.ref, m.id).toBe('stand');
      expect(meta.overrideIn?.[3], m.id).toBe(c.length);
    }
  });

  it('每个站姿下，小动作的第一帧和最后一帧就是这个站姿呼吸的第一帧', () => {
    for (const st of STANCES) {
      const rest = stancePose(st, 'idle', 0);
      for (const m of MENU_IDLES) {
        const len = CLIPS[m.clip].length;
        for (const f of [0, len]) {
          const p = stancePose(st, m.clip, f);
          for (const [bone, v] of Object.entries(rest)) {
            if (bone === 'yaw') continue;
            expect(p[bone] ?? 0, `${st.id} ${m.id} ${f} ${bone}`).toBeCloseTo(v ?? 0, 5);
          }
        }
      }
    }
  });

  it('先呼吸整数个来回，再播小动作，轮着来，播完一轮从头开始', () => {
    for (const st of STANCES) {
      const rest = breathFrames(st) * MENU_BREATHS;
      let at = 0;
      for (const m of MENU_IDLES) {
        expect(menuIdleAt(Math.floor(at + rest - 1), st)).toMatchObject({ clip: 'idle', idle: null });
        const start = Math.ceil(at + rest);
        const a = menuIdleAt(start, st);
        expect(a.idle?.id, st.id).toBe(m.id);
        expect(a.frame).toBeLessThan(1);
        at += rest + CLIPS[m.clip].length;
        expect(menuIdleAt(Math.ceil(at) - 2, st).idle?.id).toBe(m.id);
      }
      expect(menuIdleAt(Math.ceil(at) + 1, st)).toMatchObject({ clip: 'idle', idle: null });
    }
  });

  it('点一下：跳到下一段小动作的开头', () => {
    const st = STANCES[0];
    const rest = breathFrames(st) * MENU_BREATHS;
    const first = nextMenuIdle(5, st);
    expect(first).toBe(Math.ceil(rest));
    expect(menuIdleAt(first, st).idle?.id).toBe(MENU_IDLES[0].id);
    // 第一段播完以后再点，是第二段
    const after = first + CLIPS[MENU_IDLES[0].clip].length + 3;
    expect(menuIdleAt(nextMenuIdle(after, st), st).idle?.id).toBe(MENU_IDLES[1].id);
    // 最后一段播完以后再点，回到第一段
    const end = nextMenuIdle(after, st) + CLIPS[MENU_IDLES[1].clip].length + 3;
    expect(menuIdleAt(nextMenuIdle(end, st), st).idle?.id).toBe(MENU_IDLES[0].id);
  });
});
