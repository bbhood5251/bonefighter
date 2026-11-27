import { describe, expect, it } from 'vitest';
import { createController } from '../src/ai/controller';
import { CHAR } from '../src/data/character';
import { MOVES, moveTotal } from '../src/data/moves';
import { BASE_BUILD } from '../src/logic/build';
import { SUB } from '../src/logic/fixed';
import { IN } from '../src/logic/input';
import { createGame, step } from '../src/logic/sim';
import type { GameState } from '../src/logic/types';
import { CLIPS, CLIP_META } from '../src/render/animations';
import { animate } from '../src/render/animator';

// 投技：轻拳 + 轻脚，防御挡不住，只能在被抓后的窗口内拆；打空破绽大。

const THROW = IN.LP | IN.LK;
const R = IN.RIGHT;
const L = IN.LEFT;
const DMG = MOVES.throw_f.damage;

/** P1 在左面朝右，P2 在右面朝左，相距 gap 像素 */
function at(gap: number): GameState {
  const s = createGame([BASE_BUILD, BASE_BUILD]);
  s.phase = 'fight';
  s.fighters[0].x = 600 * SUB;
  s.fighters[1].x = (600 + gap) * SUB;
  return s;
}

function run(s: GameState, frames: number, p1: number | ((t: number) => number), p2: number | ((t: number) => number) = 0): void {
  for (let t = 0; t < frames; t++) {
    step(s, [typeof p1 === 'function' ? p1(t) : p1, typeof p2 === 'function' ? p2(t) : p2]);
  }
}

const once = (bits: number) => (t: number) => (t === 0 ? bits : 0);

describe('投技', () => {
  it('防御挡不住：按着后（站防）的对手被投，扣血并倒地', () => {
    // 按着后会往后走，离得太远（> 投技距离）就投不到，所以贴近一些
    const s = at(50);
    run(s, 1, THROW, R);
    expect(s.fighters[0].move?.id).toBe('throw_f');
    run(s, 40, 0, R);
    expect(s.fighters[1].hp).toBe(1000 - DMG);
    expect(['airHit', 'knockdown']).toContain(s.fighters[1].state);
  });

  it('蹲防的对手同样被投', () => {
    const s = at(60);
    run(s, 41, once(THROW), IN.DOWN | R);
    expect(s.fighters[1].hp).toBe(1000 - DMG);
  });

  it('按住后 + 投 = 后投，投完双方交换位置', () => {
    const s = at(60);
    run(s, 1, L | THROW);
    expect(s.fighters[0].move?.id).toBe('throw_b');
    run(s, 40, 0);
    expect(s.fighters[1].hp).toBe(1000 - DMG);
    expect(s.fighters[1].x).toBeLessThan(s.fighters[0].x);
  });

  it('两键不必同一帧：先按轻拳、下一帧再按轻脚也是投', () => {
    const s = at(60);
    run(s, 2, (t) => (t === 0 ? IN.LP : THROW));
    expect(s.fighters[0].move?.id).toBe('throw_f');
  });

  it('拆投：被抓后窗口内按投技，不扣血，双方弹开、硬直相同', () => {
    const s = at(60);
    run(s, 1, THROW);
    // 抓住发生在判定生效的第一帧
    run(s, MOVES.throw_f.startup - 1, 0);
    expect(s.fighters[1].state).toBe('thrown');
    run(s, 3, 0, (t) => (t === 2 ? THROW : 0));
    expect(s.fighters[1].hp).toBe(1000);
    expect(s.fighters[0].state).toBe('blockstun');
    expect(s.fighters[1].state).toBe('blockstun');
    expect(s.fighters[0].stun).toBe(s.fighters[1].stun);
    const gap0 = s.fighters[1].x - s.fighters[0].x;
    run(s, 10, 0);
    expect(s.fighters[1].x - s.fighters[0].x).toBeGreaterThan(gap0);
  });

  it('窗口过了再按就来不及', () => {
    const s = at(60);
    run(s, MOVES.throw_f.startup, once(THROW));
    run(s, 40, 0, (t) => (t === CHAR.throwTech + 1 ? THROW : 0));
    expect(s.fighters[1].hp).toBe(1000 - DMG);
  });

  it('双方同时投 = 拆投', () => {
    const s = at(60);
    run(s, 1, THROW, THROW);
    run(s, 10, 0, 0);
    expect(s.fighters[0].hp).toBe(1000);
    expect(s.fighters[1].hp).toBe(1000);
  });

  it('距离不够：打空，收招很长、站着挨打', () => {
    const s = at(100);
    run(s, 1, THROW);
    run(s, MOVES.throw_f.startup + 3, 0);
    expect(s.fighters[0].state).toBe('attack');
    expect(s.fighters[1].hp).toBe(1000);
    // 收招期间被对手的站重拳打中
    run(s, 1, 0, IN.HP);
    run(s, 20, 0, 0);
    expect(s.fighters[0].hp).toBeLessThan(1000);
    expect(moveTotal(MOVES.throw_f)).toBeGreaterThan(25);
  });

  it('投不到空中、被打中硬直里和后跳无敌中的对手', () => {
    const air = at(60);
    run(air, 6, 0, IN.UP);
    run(air, 12, once(THROW));
    expect(air.fighters[1].hp).toBe(1000);

    const backdash = at(60);
    run(backdash, 3, 0, (t) => (t === 0 ? R : t === 2 ? R : 0));
    expect(backdash.fighters[1].state).toBe('backdash');
    // 后跳起手无敌：此时投出的判定碰不到
    run(backdash, 1, THROW);
    run(backdash, 12, 0);
    expect(backdash.fighters[1].hp).toBe(1000);
  });

  it('投技同样确定性，可回放', () => {
    const play = () => {
      const s = at(60);
      run(s, 60, (t) => (t === 0 ? THROW : t === 30 ? R : 0), R);
      return JSON.stringify(s.fighters.map((f) => [f.x, f.hp, f.state]));
    };
    expect(play()).toBe(play());
  });
});

describe('电脑与投技', () => {
  it('对手一直防御，电脑会走上来投他', () => {
    for (const seed of ['a', 'b', 'c']) {
      const s = createGame([BASE_BUILD, BASE_BUILD]);
      s.phase = 'fight';
      const cpu = createController('cpu', { seed, difficulty: 'normal' });
      let grabs = 0;
      // P1 永远按着后（蹲防），从来不出手
      for (let t = 0; t < 60 * 30; t++) {
        step(s, [IN.DOWN | L, cpu.decide(s, 1)]);
        grabs += s.events.filter((e) => e.kind === 'grab' && e.attacker === 1).length;
        s.fighters[0].hp = 1000;
        s.timer = 99 * 60;
      }
      expect(grabs, seed).toBeGreaterThan(2);
    }
  });

  it('被投时会拆投，难度越高拆得越多', () => {
    const techs = (difficulty: 'easy' | 'master') => {
      let tech = 0;
      let grabbed = 0;
      for (const seed of ['a', 'b', 'c', 'd']) {
        const cpu = createController('cpu', { seed, difficulty });
        const s = createGame([BASE_BUILD, BASE_BUILD]);
        s.phase = 'fight';
        for (let t = 0; t < 3000; t++) {
          // P1 贴身反复投
          s.fighters[0].x = Math.max(s.fighters[0].x, s.fighters[1].x - 60 * SUB);
          step(s, [t % 50 === 0 ? THROW : 0, cpu.decide(s, 1)]);
          for (const e of s.events) {
            if (e.kind === 'grab' && e.attacker === 0) grabbed++;
            if (e.kind === 'tech') tech++;
          }
          s.fighters[0].hp = s.fighters[1].hp = 1000;
          s.timer = 99 * 60;
          if (s.fighters[1].x > 1100 * SUB) s.fighters[1].x = 700 * SUB;
        }
      }
      return tech / Math.max(1, grabbed);
    };
    expect(techs('master')).toBeGreaterThan(techs('easy') + 0.3);
  });
});

describe('后投的动作', () => {
  const rates = { fwd: 1, back: 1, run: 1, backdash: 1 };

  /** 每一帧 P1 播的是哪个片段；到 P1 能动为止 */
  function clipsOf(s: GameState, p1: (t: number) => number): { clips: string[]; s: GameState } {
    const clips: string[] = [];
    for (let t = 0; t < 80; t++) {
      step(s, [p1(t), 0]);
      const f = s.fighters[0];
      if (f.move) clips.push(animate(f, rates, s.builds[0]).clip);
    }
    return { clips, s };
  }

  it('抓到了：投出去之后换成转身甩出去的片段，转过去就不再转回来', () => {
    const { clips, s } = clipsOf(at(60), (t) => (t === 0 ? L | THROW : 0));
    // 先是伸手、抓住（和前投一样），投出去之后才转身
    expect(clips[0]).toBe('throw_f');
    expect(clips).toContain('throw_b');
    const first = clips.indexOf('throw_b');
    expect(clips.slice(0, first).every((c) => c === 'throw_f')).toBe(true);
    expect(clips.slice(first).every((c) => c === 'throw_b')).toBe(true);
    // 对手被扔到了身后，招式结束后 P1 翻面朝着他
    expect(s.fighters[1].x).toBeLessThan(s.fighters[0].x);
    expect(s.fighters[0].facing).toBe(-1);
    // 片段：帧数和前投一样，抓住之前的姿势一样；之后一路转过去，最后停在转过身的角度
    expect(CLIPS.throw_b.length).toBe(CLIPS.throw_f.length);
    expect(CLIPS.throw_b.keys[1].pose).toEqual(CLIPS.throw_f.keys[1].pose);
    const yaws = CLIPS.throw_b.keys.map((k) => k.pose.yaw ?? 0);
    for (let i = 1; i < yaws.length; i++) expect(yaws[i]).toBeGreaterThanOrEqual(yaws[i - 1]);
    expect(yaws[yaws.length - 1]).toBeGreaterThan(120);
    expect(CLIP_META.throw_b).toMatchObject({ turned: true, timing: 'throw_f' });
    expect(CLIP_META.throw_f.backThrow).toBe('throw_b');
  });

  it('没抓到：照旧播前投的片段，不转身', () => {
    const { clips, s } = clipsOf(at(300), (t) => (t === 0 ? L | THROW : 0));
    expect(clips.length).toBeGreaterThan(10);
    expect(clips.every((c) => c === 'throw_f')).toBe(true);
    expect(s.fighters[0].facing).toBe(1);
  });

  it('前投不受影响', () => {
    const { clips } = clipsOf(at(60), (t) => (t === 0 ? THROW : 0));
    expect(clips.length).toBeGreaterThan(10);
    expect(clips.every((c) => c === 'throw_f')).toBe(true);
  });
});
