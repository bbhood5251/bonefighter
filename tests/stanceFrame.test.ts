import { describe, expect, it } from 'vitest';
import { HURT, STANCE_FRAMES } from '../src/data/character';
import { itemsBuild } from '../src/equipment/registry';
import { BASE_STATS, computeBuild, frameGeometry } from '../src/logic/build';
import { lowestPoint, solvePose, SLOTS } from '../src/render/skeleton';
import { STANCES, stancePose } from '../src/render/stances';

// 每个站姿有自己的受击框和推挤盒：照着实际站 / 蹲的样子定的，攻击打没打中才和画面对得上。

const top = (boxes: { y: number; h: number }[]) => Math.max(...boxes.map((b) => b.y + b.h));
const build = (stance?: string) => itemsBuild([], [], [], stance, 'standard');

/** 这个站姿这个片段里，头的骨骼在哪儿（相对脚底中心：x 往前、y 往上） */
function headAt(id: string, clip: string, frame: number): { x: number; y: number } {
  const st = STANCES.find((s) => s.id === id)!;
  const pose = stancePose(st, clip, frame);
  const sk = solvePose(pose);
  const b = sk[SLOTS.find((s) => s.name === 'head')!.bone];
  const ex = b.x + Math.cos((b.angle * Math.PI) / 180) * b.length;
  const ey = b.y + Math.sin((b.angle * Math.PI) / 180) * b.length;
  return { x: (b.x + ex) / 2 + (pose.rootX ?? 0), y: lowestPoint(sk) - (pose.rootY ?? 0) - (b.y + ey) / 2 };
}

describe('站姿自己的判定框', () => {
  it('六个站姿都有，各不相同；全是整数', () => {
    expect(Object.keys(STANCE_FRAMES).sort()).toEqual(STANCES.map((s) => s.id).sort());
    const seen = new Set(STANCES.map((s) => JSON.stringify(STANCE_FRAMES[s.id])));
    expect(seen.size).toBe(STANCES.length);
    for (const f of Object.values(STANCE_FRAMES)) {
      for (const b of [...f.stand, ...f.crouch]) for (const v of Object.values(b)) expect(Number.isInteger(v)).toBe(true);
      expect(Number.isInteger(f.pushHalfWidth) && Number.isInteger(f.pushHeight)).toBe(true);
    }
  });

  it('构成里用的是这个站姿的框；不给站姿、不认识的站姿用通用的', () => {
    for (const st of STANCES) {
      const b = build(st.id);
      expect(b.hurt.stand, st.id).toEqual(STANCE_FRAMES[st.id].stand);
      expect(b.hurt.crouch, st.id).toEqual(STANCE_FRAMES[st.id].crouch);
      expect(b.pushHalf, st.id).toBe(STANCE_FRAMES[st.id].pushHalfWidth);
      expect(b.pushHeight, st.id).toBe(STANCE_FRAMES[st.id].pushHeight);
      // 空中的大家一样
      expect(b.hurt.air, st.id).toEqual(HURT.air);
    }
    expect(build().hurt).toEqual(HURT);
    expect(build('nope').hurt).toEqual(HURT);
    expect(computeBuild(BASE_STATS).hurt).toEqual(HURT);
  });

  it('头框罩得住头：站着、蹲到底时，头骨骼的中点都在某个受击框里', () => {
    for (const st of STANCES) {
      for (const [clip, frame, key] of [['idle', 0, 'stand'], ['crouch', 4, 'crouch']] as const) {
        const h = headAt(st.id, clip, frame);
        const inside = STANCE_FRAMES[st.id][key].some((b) => h.x >= b.x && h.x <= b.x + b.w && h.y >= b.y && h.y <= b.y + b.h);
        expect(inside, `${st.id} ${key} 头在 (${Math.round(h.x)}, ${Math.round(h.y)})`).toBe(true);
      }
    }
  });

  it('各有各的样子：拳击最高最窄，重装最宽，剑客、忍者、铁舞压得低而且头往前探', () => {
    const F = STANCE_FRAMES;
    const stand = (id: string) => top(F[id].stand);
    for (const id of ['karate', 'heavy', 'ironwaltz', 'ninja', 'sword']) expect(stand('boxing'), id).toBeGreaterThan(stand(id));
    for (const id of ['ironwaltz', 'ninja', 'sword']) expect(stand(id), id).toBeLessThan(stand('karate'));
    for (const id of STANCES.map((s) => s.id).filter((x) => x !== 'heavy')) {
      expect(F.heavy.stand[0].w, id).toBeGreaterThan(F[id].stand[0].w);
      expect(F.heavy.pushHalfWidth, id).toBeGreaterThan(F[id].pushHalfWidth);
    }
    for (const id of STANCES.map((s) => s.id).filter((x) => x !== 'boxing')) expect(F.boxing.stand[0].w, id).toBeLessThan(F[id].stand[0].w);
    // 头框的位置：前探的站姿更靠前
    for (const id of ['ironwaltz', 'ninja', 'sword']) expect(F[id].stand[1].x, id).toBeGreaterThan(F.karate.stand[1].x);
    expect(F.boxing.stand[1].x).toBeLessThan(F.karate.stand[1].x);
  });

  it('蹲着比站着矮；蹲着也是身体 + 头两个框，头框比身体窄得多', () => {
    for (const st of STANCES) {
      const f = STANCE_FRAMES[st.id];
      expect(top(f.crouch), st.id).toBeLessThan(top(f.stand) - 25);
      expect(f.crouch).toHaveLength(2);
      expect(f.crouch[1].w, st.id).toBeLessThan(f.crouch[0].w / 2);
      expect(f.crouch[1].y, st.id).toBe(f.crouch[0].h);
      expect(f.stand[1].y, st.id).toBe(f.stand[0].h);
    }
  });

  it('体格照样叠在上面：放大的拳击手还是比放大的剑客高', () => {
    const big = (stance: string) => frameGeometry({ size: 120, girth: 110, stance });
    expect(top(big('boxing').hurt.stand)).toBeGreaterThan(top(big('sword').hurt.stand));
    expect(top(big('boxing').hurt.stand)).toBeGreaterThan(top(STANCE_FRAMES.boxing.stand));
    expect(big('heavy').pushHalf).toBeGreaterThan(STANCE_FRAMES.heavy.pushHalfWidth);
  });
});
