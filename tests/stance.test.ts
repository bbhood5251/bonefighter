import { describe, expect, it } from 'vitest';
import { MOVES, hitboxesAt, moveTotal } from '../src/data/moves';
import { BASE_BUILD, BASE_STATS, addStats, computeBuild, moveOf, type FighterBuild } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { createGame } from '../src/logic/sim';
import type { Fighter } from '../src/logic/types';
import { CLIPS, CLIP_META, angleDiff, clipMeta, sampleClip } from '../src/render/animations';
import { moveAnim } from '../src/render/animator';
import { plantedFoot, poseFighter } from '../src/render/fighterPose';
import { JOINT_LIMITS, limbTip, reachTip } from '../src/render/ik';
import { solvePose } from '../src/render/skeleton';
import { STANCES, stanceById, stancePose, walkClip } from '../src/render/stances';

// 站姿系统的自动校验：任何站姿下出招都打在判定框里、站立时双脚着地、走路不滑步。

function fighter(patch: Partial<Fighter>): Fighter {
  return { ...createGame().fighters[0], ...patch };
}

/**
 * 用某个片段出招时的「招式 id + 配装」。片段名就是招式 id 的直接用；
 * 站姿专属 / 装备换的动作（CLIP_META 里有 timing）则像装备修正那样，把它挂到 timing 那一招的 anim 上
 */
function clipCase(clip: string): { id: string; build: FighterBuild } {
  const timing = CLIP_META[clip]?.timing;
  if (!timing) return { id: clip, build: BASE_BUILD };
  return { id: timing, build: { ...BASE_BUILD, moveData: { ...BASE_BUILD.moveData, [timing]: { ...MOVES[timing], anim: clip } } } };
}

/** 出招肢体末端在局部坐标（x 向前、y 离脚底高度） */
function tipLocal(f: Fighter, stanceId: string, limb: NonNullable<(typeof CLIP_META)[string]['strike']>, build = BASE_BUILD) {
  const fp = poseFighter(f, build, stanceById(stanceId));
  const t = limbTip(fp.sk, limb);
  return { x: t.x + fp.px, y: fp.py - t.y };
}

describe('IK', () => {
  it('够得着的目标精确到达，且不反折关节', () => {
    const pose = stancePose(stanceById('karate'), 'idle', 0);
    for (const target of [{ x: 50, y: -40 }, { x: 30, y: -70 }, { x: 45, y: -20 }]) {
      const out = reachTip(pose, 'arm_R', target, 1);
      const tip = limbTip(solvePose(out), 'arm_R');
      expect(Math.hypot(tip.x - target.x, tip.y - target.y)).toBeLessThan(0.5);
      expect(Math.sign(angleDiff(0, out.forearm_R))).toBe(Math.sign(angleDiff(0, pose.forearm_R)));
    }
  });
});

describe('站姿叠加', () => {
  it('空手道站姿与原始动画完全一致（向后兼容）', () => {
    const karate = stanceById('karate');
    for (const name of Object.keys(CLIPS)) {
      if (name === 'idle') continue;
      for (const t of [0, 3, 7, 12]) {
        const a = stancePose(karate, name, t);
        const b = sampleClip(CLIPS[name], t);
        for (const k of Object.keys(b)) {
          if (k === 'rootX' || k === 'rootY') expect(a[k], `${name}@${t} ${k}`).toBeCloseTo(b[k], 6);
          else expect(Math.abs(angleDiff(a[k], b[k])), `${name}@${t} ${k}`).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('所有站姿站立时双脚都贴地（高度差 ≤ 6 像素）', () => {
    for (const st of STANCES) {
      const sk = solvePose(stancePose(st, 'idle', 0));
      const bottom = (n: string) => {
        const b = sk[n];
        return Math.max(b.y, b.y + Math.sin((b.angle * Math.PI) / 180) * b.length);
      };
      expect(Math.abs(bottom('foot_R') - bottom('foot_L')), st.id).toBeLessThanOrEqual(6);
    }
  });
});

describe('站姿专属动作', () => {
  it('替换表里的片段都存在，并且注明了照着哪一招的帧数据写的', () => {
    for (const st of STANCES) {
      for (const [from, to] of Object.entries(st.clips ?? {})) {
        expect(CLIPS[from], `${st.id} ${from}`).toBeDefined();
        expect(CLIPS[to!], `${st.id} ${to}`).toBeDefined();
        expect(CLIP_META[to!]?.timing, `${st.id} ${to}`).toBe(from);
        expect(CLIPS[to!].length, `${st.id} ${to}`).toBe(moveTotal(MOVES[from]));
      }
    }
  });

  it('只在自己的站姿下换动作；装备换的动作（anim）优先于站姿', () => {
    // 现在各站姿的普通技是独立的招式（自己写 anim），替换表这个机制还在，拿一张现成的表来验
    const swaps = { s_hp: 's_hp_hook' };
    expect(moveAnim(MOVES.s_hp, 0, swaps).clip).toBe('s_hp_hook');
    expect(moveAnim(MOVES.s_hp, 0, stanceById('karate').clips).clip).toBe('s_hp');
    expect(moveAnim({ ...MOVES.s_hp, anim: 's_lp_claw' }, 0, swaps).clip).toBe('s_lp_claw');
    // 拳击的摆拳自己带着动作
    expect(moveAnim(MOVES.s_hp_boxing, 0, stanceById('boxing').clips).clip).toBe('s_hp_hook');
  });

  it('招式帧数被修正后，专属动作照样对齐到判定帧', () => {
    // 大剑：站重拳发生 +3。勾拳片段的出拳姿势在第 7 帧，应该落在新的第一个判定帧上
    const slow = { ...MOVES.s_hp, startup: MOVES.s_hp.startup + 3 };
    expect(moveAnim(slow, slow.startup - 1, { s_hp: 's_hp_hook' })).toEqual({ clip: 's_hp_hook', frame: MOVES.s_hp.startup - 1 });
    // 独立的招式借用片段也一样：摆拳发生 6 帧，片段是照 8 帧的站重拳写的
    expect(moveAnim(MOVES.s_hp_boxing, MOVES.s_hp_boxing.startup - 1)).toEqual({ clip: 's_hp_hook', frame: MOVES.s_hp.startup - 1 });
  });
});

describe('出招对准判定框', () => {
  const strikes = Object.entries(CLIP_META).filter(([, m]) => m.strike);

  for (const st of STANCES) {
    it(`${st.name}：每个招式在生效帧时手/脚都在判定框内`, () => {
      for (const [clip] of strikes) {
        // 这个站姿下实际播的片段：站姿有专属动作的话检查的就是专属动作，出招肢体也以它为准
        const { id, build } = clipCase(clip);
        const m = moveOf(build, id);
        const played = moveAnim(m, 0, st.clips).clip;
        const limb = clipMeta(played).strike;
        expect(limb, `${st.id} ${clip} → ${played}`).toBeDefined();
        const air = m.stance === 'air';
        for (const frame of [m.startup - 1, m.startup - 1 + Math.floor((m.active - 1) / 2)]) {
          const box = hitboxesAt(m, frame)[0];
          const f = fighter({
            state: air ? 'air' : 'attack',
            y: air ? 100 * SUB : 0,
            move: { id, frame, contact: false, hit: false, armored: false },
          });
          const hand = tipLocal(f, st.id, limb!, build);
          // 拿着武器的招：落在判定框里的是武器尖端（手沿 weaponDir 延伸 weapon 像素），手本身在框外
          const dir = ((m.weaponDir ?? 0) * Math.PI) / 180;
          const tip = { x: hand.x + (m.weapon ?? 0) * Math.cos(dir), y: hand.y - (m.weapon ?? 0) * Math.sin(dir) };
          const label = `${st.id} ${played} f${frame} tip=(${tip.x.toFixed(1)},${tip.y.toFixed(1)})`;
          expect(tip.x, label).toBeGreaterThanOrEqual(box.x - 1);
          expect(tip.x, label).toBeLessThanOrEqual(box.x + box.w + 1);
          expect(tip.y, label).toBeGreaterThanOrEqual(box.y - 1);
          expect(tip.y, label).toBeLessThanOrEqual(box.y + box.h + 1);
        }
      }
    });
  }
});

describe('走路两只脚轮流着地', () => {
  // 曾经：太极站姿的前后腿和空手道差很多，通用走路叠上去近侧的脚一直着地、远侧的脚只是来回晃，后退时看着一只脚不动
  for (const st of STANCES) {
    it(`${st.name}：一个走路循环里每只脚着地的时间在 30%~70%`, () => {
      const clip = walkClip(st);
      let r = 0;
      const n = CLIPS[clip].length;
      for (let t = 0; t < n; t++) if (plantedFoot(solvePose(stancePose(st, clip, t))).foot === 'foot_R') r++;
      expect(r / n, st.id).toBeGreaterThanOrEqual(0.3);
      expect(r / n, st.id).toBeLessThanOrEqual(0.7);
    });
  }
});

describe('走路不滑步', () => {
  const heavy = computeBuild(addStats(BASE_STATS, { str: 0, agi: -2, end: 10, wgt: 30 }));
  const light = computeBuild(addStats(BASE_STATS, { str: 0, agi: 20, end: 0, wgt: 0 }));

  for (const st of STANCES) {
    it(`${st.name}：着地脚在世界坐标中基本不动`, () => {
      for (const build of [BASE_BUILD, heavy, light]) {
        const drift: number[] = [];
        let prev: { foot: string; x: number } | null = null;
        for (let i = 0; i < 96; i++) {
          const f = fighter({ state: 'walkF', stateFrame: i });
          const fp = poseFighter(f, build, st);
          const p = plantedFoot(fp.sk);
          const worldX = (i * build.walkFwd) / SUB + fp.px + p.x;
          if (prev && prev.foot === p.foot) drift.push(Math.abs(worldX - prev.x));
          prev = { foot: p.foot, x: worldX };
        }
        drift.sort((a, b) => a - b);
        const median = drift[Math.floor(drift.length / 2)];
        expect(median, `${st.id} walk=${build.walkFwd}`).toBeLessThan(1);
      }
    });
  }
});

describe('关节不反折', () => {
  // 站姿基准 + 动作增量 + IK 之后，膝盖只往前弯、手肘只往一个方向弯（曾经：重装/拳击站姿下踢腿膝盖反折）
  for (const st of STANCES) {
    it(`${st.name}：所有招式每一帧的膝、肘都在活动范围内`, () => {
      // 所有招式（站姿专属动作随站姿自动换上），再加上每个 timing 片段在这个站姿下单独播一遍
      const cases = [
        ...Object.keys(MOVES).map((id) => ({ id, build: BASE_BUILD })),
        ...Object.keys(CLIP_META).filter((c) => CLIP_META[c].timing).map(clipCase),
      ];
      for (const { id, build } of cases) {
        const m = moveOf(build, id);
        const air = m.stance === 'air';
        for (let frame = 0; frame < moveTotal(m); frame++) {
          const f = fighter({ state: air ? 'air' : 'attack', y: air ? 100 * SUB : 0, move: { id: m.id, frame, contact: false, hit: false, armored: false } });
          const pose = poseFighter(f, build, st).pose;
          for (const [bone, [lo, hi]] of Object.entries(JOINT_LIMITS)) {
            const v = angleDiff(0, pose[bone] ?? 0);
            expect(v, `${st.id} ${m.id} f${frame} ${bone}`).toBeGreaterThanOrEqual(lo - 0.5);
            expect(v, `${st.id} ${m.id} f${frame} ${bone}`).toBeLessThanOrEqual(hi + 0.5);
          }
        }
      }
    });
  }
});
