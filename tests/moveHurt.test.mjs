import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOVES, moveTotal } from '../src/data/moves';
import { moveAnim } from '../src/render/animator';
import { clipMeta } from '../src/render/animations';
import { AIR_HIP } from '../src/render/fighterPose';
import { SLOTS, lowestPoint, solvePose, thickness } from '../src/render/skeleton';
import { stanceById, stancePose } from '../src/render/stances';

// 出招时的受击框轨迹（src/data/moveHurt.json）是从动画里量出来的：每一招每一帧，身体（骨盆 + 躯干 + 脖子）和头
// 相对「平时的姿势」挪了多少。这里生成它并保证没过期。
// 招式的帧数、动画改了以后运行：UPDATE_MOVE_HURT=1 npx vitest run tests/moveHurt.test.mjs

const FILE = new URL('../src/data/moveHurt.json', import.meta.url);
const KARATE = stanceById('karate');
const RAD = Math.PI / 180;
/** 小于这么多的偏移当没动（像素） */
const DEAD = 4;
/** 偏移取整到几的倍数 */
const STEP = 2;

/** 一个姿势里身体和头占的范围（相对脚底中心：x 往前、y 往上） */
function measure(pose, grounded) {
  const sk = solvePose(pose);
  const px = pose.rootX ?? 0;
  const py = (grounded ? lowestPoint(sk) : AIR_HIP) - (pose.rootY ?? 0);
  const box = (test) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const s of SLOTS) {
      if (!s.attachment || !test(s.name)) continue;
      const b = sk[s.bone];
      const pad = thickness(s.attachment);
      const ex = b.x + Math.cos(b.angle * RAD) * b.length;
      const ey = b.y + Math.sin(b.angle * RAD) * b.length;
      for (const [x, y] of [[b.x, b.y], [ex, ey]]) {
        x0 = Math.min(x0, x + px - pad);
        x1 = Math.max(x1, x + px + pad);
        y0 = Math.min(y0, py - y - pad);
        y1 = Math.max(y1, py - y + pad);
      }
    }
    return { x0, x1, y0, y1 };
  };
  const body = box((n) => n === 'pelvis' || n === 'torso' || n === 'neck');
  const head = box((n) => n === 'head');
  const all = box(() => true);
  return { body, head, bottom: Math.max(0, all.y0) };
}

const q = (v) => (Math.abs(v) < DEAD ? 0 : Math.round(v / STEP) * STEP);

function buildTracks() {
  const refs = {
    stand: measure(stancePose(KARATE, 'idle', 0), true),
    crouch: measure(stancePose(KARATE, 'crouch', 4), true),
    air: measure(stancePose(KARATE, 'jump', 0), false),
  };
  const out = {};
  for (const m of Object.values(MOVES)) {
    const air = m.stance === 'air';
    const ref = refs[m.stance];
    const total = moveTotal(m);
    const segs = [];
    let abs = false;
    for (let f = 0; f < total; f++) {
      const a = moveAnim(m, f);
      if (clipMeta(a.clip).ref === 'absolute') abs = true;
      const cur = measure(stancePose(KARATE, a.clip, a.frame), !air);
      const row = air
        ? [
            q(Math.min(cur.body.x0, cur.head.x0) - Math.min(ref.body.x0, ref.head.x0)),
            q(Math.max(cur.body.x1, cur.head.x1) - Math.max(ref.body.x1, ref.head.x1)),
            q(Math.min(cur.body.y0, cur.head.y0) - Math.min(ref.body.y0, ref.head.y0)),
            q(Math.max(cur.body.y1, cur.head.y1) - Math.max(ref.body.y1, ref.head.y1)),
          ]
        : [
            q(cur.body.x0 - ref.body.x0),
            q(cur.body.x1 - ref.body.x1),
            q(cur.bottom - ref.bottom),
            q(cur.body.y1 - ref.body.y1),
            q((cur.head.x0 + cur.head.x1) / 2 - (ref.head.x0 + ref.head.x1) / 2),
            q((cur.head.y0 + cur.head.y1) / 2 - (ref.head.y0 + ref.head.y1) / 2),
          ];
      const last = segs[segs.length - 1];
      if (last && last.slice(1).every((v, i) => v === row[i])) continue;
      if (!last && row.every((v) => v === 0)) continue;
      segs.push([f, ...row]);
    }
    // 从头到尾都没挪过的招不记
    if (segs.some((s) => s.slice(1).some((v) => v !== 0))) out[m.id] = { k: air ? 'a' : 'g', ...(abs && !air ? { abs: 1 } : {}), s: segs };
  }
  return out;
}

describe('出招时的受击框轨迹', () => {
  const tracks = buildTracks();

  it('数据表没过期', () => {
    const text = '{\n' + Object.entries(tracks).map(([id, t]) => `  ${JSON.stringify(id)}: ${JSON.stringify(t)}`).join(',\n') + '\n}\n';
    if (process.env.UPDATE_MOVE_HURT) fs.writeFileSync(FILE, text);
    expect(fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(text);
  });

  it('全是整数；段按帧号从小到大；地面的招 6 个偏移、空中的 4 个', () => {
    for (const [id, t] of Object.entries(tracks)) {
      let prev = -1;
      for (const seg of t.s) {
        expect(seg.length, id).toBe(t.k === 'a' ? 5 : 7);
        for (const v of seg) expect(Number.isInteger(v), id).toBe(true);
        expect(seg[0], id).toBeGreaterThan(prev);
        prev = seg[0];
      }
      expect(MOVES[id].stance === 'air', id).toBe(t.k === 'a');
    }
  });

  it('大部分招都有轨迹', () => {
    expect(Object.keys(tracks).length).toBeGreaterThan(Object.keys(MOVES).length / 2);
  });
});
