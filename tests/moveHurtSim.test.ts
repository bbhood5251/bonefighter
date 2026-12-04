import { describe, expect, it } from 'vitest';
import { STANCE_FRAMES, type Box } from '../src/data/character';
import { MOVES } from '../src/data/moves';
import { itemsBuild } from '../src/equipment/registry';
import { MOVE_HURT, moveHurtBoxes, shiftBoxes, trackSegment } from '../src/logic/moveHurt';
import { createGame, hurtboxes } from '../src/logic/sim';

// 出招时受击框跟着动作走：前倾的招身体框往前、压低的招变矮、腾空的招离地。挪多少在 data/moveHurt.json。

const build = (stance = 'karate', body = 'standard') => itemsBuild([], [], [], stance, body);
const front = (b: Box) => b.x + b.w;
const top = (b: Box) => b.y + b.h;

/** 让 P1 处在某一招的第几帧，取受击框 */
function boxesAt(id: string, frame: number, stance = 'karate', body = 'standard'): Box[] {
  const b = build(stance, body);
  const s = createGame([b, b]);
  const f = s.fighters[0];
  const m = MOVES[id];
  if (m.stance === 'air') {
    f.state = 'air';
    f.y = 8000;
  } else f.state = 'attack';
  f.move = { id, frame } as never;
  return hurtboxes(f, s.builds[0]);
}

describe('轨迹怎么用', () => {
  it('第一段之前没有偏移；之后用最近的一段', () => {
    const t = { k: 'g' as const, s: [[3, 0, 6, 0, 0, 6, 0], [7, 0, 0, 0, 0, 0, 0]] };
    expect(trackSegment(t, 2)).toBeNull();
    expect(trackSegment(t, 3)).toEqual(t.s[0]);
    expect(trackSegment(t, 6)).toEqual(t.s[0]);
    expect(trackSegment(t, 99)).toEqual(t.s[1]);
  });

  it('身体框挪四条边，头框整个平移；框不会被挤没，也不会钻到地下', () => {
    const base = STANCE_FRAMES.karate.stand;
    const [body, head] = shiftBoxes(base, [0, 4, 20, 0, -10, 18, -8], 'g', 100);
    expect(body.x).toBe(base[0].x + 4);
    expect(front(body)).toBe(front(base[0]) + 20);
    expect(top(body)).toBe(top(base[0]) - 10);
    expect(head).toEqual({ ...base[1], x: base[1].x + 18, y: base[1].y - 8 });
    const squashed = shiftBoxes(base, [0, 100, -100, 0, -500, 0, -500], 'g', 100);
    expect(squashed[0].w).toBeGreaterThanOrEqual(16);
    expect(squashed[0].h).toBeGreaterThanOrEqual(16);
    expect(squashed[1].y).toBe(0);
    // 空中的招只有一个框
    expect(shiftBoxes([{ x: -22, y: 28, w: 44, h: 134 }], [0, -8, -6, 10, 0], 'a', 100)).toEqual([{ x: -30, y: 38, w: 46, h: 124 }]);
  });

  it('偏移跟着体格的大小缩放', () => {
    const base = STANCE_FRAMES.karate.stand;
    expect(front(shiftBoxes(base, [0, 0, 20, 0, 0, 0, 0], 'g', 120)[0]) - front(base[0])).toBe(24);
  });

  it('没有轨迹的招、姿态对不上的（地面的招人在空中）原样用自己的框', () => {
    const own = STANCE_FRAMES.sword.stand;
    expect(moveHurtBoxes('no_such_move', undefined, 5, 'stand', own, 100)).toBe(own);
    expect(moveHurtBoxes('s_hp', undefined, 8, 'air', own, 100)).toBe(own);
    // 自定义招式：自己没有轨迹就用它借的动作的
    expect(moveHurtBoxes('cm_custom', 's_hp', 8, 'stand', own, 100)).toEqual(moveHurtBoxes('s_hp', undefined, 8, 'stand', own, 100));
  });
});

describe('对局里', () => {
  it('没出招时就是站姿自己的框', () => {
    const b = build('boxing');
    const s = createGame([b, b]);
    expect(hurtboxes(s.fighters[0], s.builds[0])).toEqual(STANCE_FRAMES.boxing.stand);
  });

  it('站重拳：出手时身体和头都往前探，收招后回到原位', () => {
    const m = MOVES.s_hp;
    const base = STANCE_FRAMES.karate.stand;
    const hit = boxesAt('s_hp', m.startup - 1);
    expect(front(hit[0])).toBeGreaterThan(front(base[0]) + 15);
    expect(hit[1].x).toBeGreaterThan(base[1].x + 15);
    const done = boxesAt('s_hp', m.startup - 1 + m.active + m.recovery - 1);
    expect(done[0]).toEqual(base[0]);
    expect(done[1]).toEqual(base[1]);
  });

  it('下重脚：扫出去时人压得更低', () => {
    const m = MOVES.c_hk;
    const base = STANCE_FRAMES.karate.crouch;
    const hit = boxesAt('c_hk', m.startup - 1);
    expect(top(hit[0])).toBeLessThan(top(base[0]) - 10);
    expect(top(hit[1])).toBeLessThan(top(base[1]) - 10);
  });

  it('同一招、不同站姿：各自从自己的框挪同样多', () => {
    const f = MOVES.s_hp.startup - 1;
    const seg = trackSegment(MOVE_HURT.s_hp, f)!;
    for (const st of ['boxing', 'sword', 'heavy']) {
      const own = STANCE_FRAMES[st].stand;
      const got = boxesAt('s_hp', f, st);
      expect(front(got[0]) - front(own[0]), st).toBe(seg[2]);
      expect(got[1].x - own[1].x, st).toBe(seg[5]);
    }
  });

  it('招式自己的受击延伸框（伸出去的手脚）照旧加在后面', () => {
    const id = Object.values(MOVES).find((m) => m.hurtExtend && m.stance === 'stand' && !m.invuln && !m.evade && MOVE_HURT[m.id])!.id;
    const m = MOVES[id];
    const boxes = boxesAt(id, m.startup - 1);
    expect(boxes).toHaveLength(3);
    expect(boxes[2]).toEqual(m.hurtExtend);
  });

  it('空中的招：一个框，跟着动作挪', () => {
    const id = Object.keys(MOVE_HURT).find((k) => MOVE_HURT[k].k === 'a')!;
    const t = MOVE_HURT[id];
    const seg = t.s.find((x) => x.slice(1).some((v) => v !== 0))!;
    const got = boxesAt(id, seg[0]);
    const air = build().hurt.air;
    expect(got).toHaveLength(MOVES[id].hurtExtend && seg[0] >= MOVES[id].startup - 1 ? 2 : 1);
    expect(got[0]).toEqual(shiftBoxes(air, seg, 'a', 100)[0]);
    expect(got[0]).not.toEqual(air[0]);
  });
});
