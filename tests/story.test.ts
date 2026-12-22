import { describe, expect, it } from 'vitest';
import { BOSS_KITS, KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import { SUB } from '../src/logic/fixed';
import { createGame } from '../src/logic/sim';
import { Director } from '../src/story/director';
import { ARCADE_ROUTE, DEFAULT_ENDING, DEFAULT_TAUNTS, STORIES, TAUNTS, arcadeBossAt, isFinalBoss, routeAfterMatch, storyOf, tauntOf, winsToNextBoss, type Cutscene } from '../src/story/scenes';

// 剧情演出：BOSS 的剧本挂在对战流程的几个时刻上，播放器按步骤一拍一拍走，能跳过。

function game() {
  const b = (k: (typeof KITS)[number]) => {
    const l = kitLook(k);
    return loadoutBuild(l.loadout, [], l.stance, l.body);
  };
  return createGame([b(KITS[0]), b(BOSS_KITS[0])]);
}
const opts = { roles: { player: 0, boss: 1 } as const, names: { player: '你', boss: '大师马' } };
function run(d: Director, s = game(), max = 5000): number {
  let n = 0;
  while (!d.done && n < max) {
    d.tick(s);
    n++;
  }
  return n;
}

describe('剧本数据', () => {
  it('路线上的 BOSS 和剧本都对得上现有的 BOSS 套装', () => {
    for (const r of ARCADE_ROUTE) expect(BOSS_KITS.some((k) => k.id === r.kit), r.kit).toBe(true);
    for (const s of STORIES) expect(BOSS_KITS.some((k) => k.id === s.kit), s.kit).toBe(true);
  });

  it('每打赢 4 个对手遇到一个 BOSS：先巨像，再大师马（最后一个）', () => {
    for (const n of [0, 1, 2, 3]) expect(arcadeBossAt(n, 0), String(n)).toBeUndefined();
    expect(arcadeBossAt(4, 0)).toBe('colossus');
    // 连胜够了但还没打赢巨像（中间选了再战一次 / 刷新了页面）：还是巨像，不会跳过
    expect(arcadeBossAt(6, 0)).toBe('colossus');
    expect(arcadeBossAt(11, 0)).toBe('colossus');
    // 打赢了巨像：再赢到 9 场是大师马
    for (const n of [5, 6, 7, 8]) expect(arcadeBossAt(n, 1), String(n)).toBeUndefined();
    expect(arcadeBossAt(9, 1)).toBe('ma_dashuai');
    expect(arcadeBossAt(12, 1)).toBe('ma_dashuai');
    expect(arcadeBossAt(20, 2)).toBeUndefined();
    expect(isFinalBoss('ma_dashuai')).toBe(true);
    expect(isFinalBoss('colossus')).toBe(false);
  });

  it('输了不清零：胜场和打赢的 BOSS 都留着；通关才从头算', () => {
    let p = { wins: 0, beaten: 0 };
    for (let i = 0; i < 3; i++) p = routeAfterMatch(p, true);
    p = routeAfterMatch(p, false);
    expect(p).toEqual({ wins: 3, beaten: 0, cleared: false });
    expect(winsToNextBoss(p)).toEqual({ kit: 'colossus', left: 1 });
    p = routeAfterMatch(p, true);
    expect(arcadeBossAt(p.wins, p.beaten)).toBe('colossus');
    expect(winsToNextBoss(p)).toEqual({ kit: 'colossus', left: 0 });
    // 输给巨像：还是它
    p = routeAfterMatch(p, false, 'colossus');
    expect(arcadeBossAt(p.wins, p.beaten)).toBe('colossus');
    p = routeAfterMatch(p, true, 'colossus');
    expect(p).toEqual({ wins: 5, beaten: 1, cleared: false });
    expect(winsToNextBoss(p)).toEqual({ kit: 'ma_dashuai', left: 4 });
    for (let i = 0; i < 4; i++) p = routeAfterMatch(p, true);
    expect(arcadeBossAt(p.wins, p.beaten)).toBe('ma_dashuai');
    p = routeAfterMatch(p, false, 'ma_dashuai');
    expect(arcadeBossAt(p.wins, p.beaten)).toBe('ma_dashuai');
    expect(routeAfterMatch(p, true, 'ma_dashuai')).toEqual({ wins: 0, beaten: 0, cleared: true });
  });

  it('巨像：乱入「你必须被终结」，被打败「我还会回来」', () => {
    const c = storyOf('colossus')!;
    const lines = (s?: Cutscene) => (s ?? []).flatMap((st) => ('text' in st ? [st.text[0]] : []));
    expect(lines(c.challenge).join()).toContain('你必须被终结');
    expect(lines(c.defeat).join()).toContain('我还会回来');
    expect(c.defeat?.[0]).toEqual({ do: 'bars', on: true });
  });

  it('大师马：乱入「年轻人要讲武德」，开场「好自为之」，被打败「我大意了」', () => {
    const ma = storyOf('ma_dashuai')!;
    const lines = (c?: Cutscene) => (c ?? []).flatMap((st) => ('text' in st ? [st.text[0]] : []));
    expect(lines(ma.challenge).join()).toContain('年轻人，要讲武德');
    expect(lines(ma.intro).join()).toContain('好自为之');
    expect(lines(ma.defeat).join()).toContain('我大意了');
    // 开场和被打败都在电影黑边里
    expect(ma.intro?.[0]).toEqual({ do: 'bars', on: true });
    expect(ma.defeat?.[0]).toEqual({ do: 'bars', on: true });
  });
});

describe('播放器', () => {
  it('按各步的帧数播完；开场演完黑边收回去、不再挡画面', () => {
    const d = new Director(storyOf('ma_dashuai')!.intro!, opts);
    expect(d.active).toBe(true);
    const n = run(d);
    expect(n).toBe(24 + 20 + 110 + 24);
    expect(d.done).toBe(true);
    expect(d.active).toBe(false);
  });

  it('每一拍都推一次对局，镜头对准说话的人', () => {
    const s = game();
    let steps = 0;
    const d = new Director(storyOf('ma_dashuai')!.intro!, { ...opts, stepSim: () => steps++ });
    for (let i = 0; i < 30; i++) d.tick(s);
    expect(steps).toBe(30);
    expect(d.view(s).cam).toEqual({ x: s.fighters[1].x / SUB, zoom: 1.55 });
  });

  it('跳过：正在打字的先打完，再按一次到下一步', () => {
    const d = new Director([{ do: 'say', who: 'boss', text: ['我大意了', 'x'], frames: 100 }, { do: 'wait', frames: 10 }], opts);
    const s = game();
    d.tick(s);
    d.skip(s);
    expect(d.done).toBe(false);
    d.skip(s);
    expect(run(d, s)).toBe(10);
  });

  it('走向远方：背对倒地的对手走开，越走越小越淡，之后不再推对局', () => {
    const s = game();
    s.fighters[0].x = 600 * SUB;
    s.fighters[1].x = 900 * SUB;
    let steps = 0;
    const d = new Director(DEFAULT_ENDING, { ...opts, stepSim: () => steps++ });
    run(d, s);
    const f = s.fighters[0];
    expect(f.x).toBeLessThan(600 * SUB);
    // 走的时候镜头退到整个舞台
    expect(d.view(s).cam).toEqual({ x: 640, zoom: 1 });
    expect(f.facing).toBe(-1);
    const far = d.view(s).depth![0]!;
    expect(far.k).toBeLessThan(0.5);
    expect(far.alpha).toBe(0);
    // 最后淡到全黑：演完了画面也还盖着（结算框出在黑底上）
    expect(d.done).toBe(true);
    expect(d.active).toBe(true);
    expect(steps).toBe(30);
  });

  it('背后没地方就往另一边走', () => {
    const s = game();
    s.fighters[0].x = 300 * SUB;
    s.fighters[1].x = 600 * SUB;
    const d = new Director([{ do: 'walkAway', who: 'player', frames: 240 }], opts);
    run(d, s);
    expect(s.fighters[0].facing).toBe(1);
    expect(s.fighters[0].x).toBeGreaterThan(300 * SUB);
  });
});

describe('败北界面的挑衅', () => {
  it('大师马从自己的两句里随机抽', () => {
    const got = new Set([0, 0.3, 0.6, 0.99].map((r) => tauntOf('ma_dashuai', r)[0]));
    expect([...got].sort()).toEqual(['来学习马家内功吧。', '这个年轻人，还算有武德。'].sort());
  });

  it('没指定的人物从默认的几句里抽，r 到边上也不越界', () => {
    expect(DEFAULT_TAUNTS.length).toBeGreaterThan(2);
    for (const r of [0, 0.5, 0.999999]) expect(DEFAULT_TAUNTS).toContain(tauntOf(KITS[0].id, r));
    expect(DEFAULT_TAUNTS).toContain(tauntOf(undefined, 0.2));
  });

  it('指定台词的人物都是现有的套装', () => {
    for (const id of Object.keys(TAUNTS)) expect([...KITS, ...BOSS_KITS].some((k) => k.id === id), id).toBe(true);
  });
});

describe('BOSS 的头像', () => {
  it('外观借来的脸带的立绘不算 BOSS 的：大师马没有立绘（头像用骨骼画）', async () => {
    const { itemsArt, loadoutItems } = await import('../src/equipment/registry');
    const ma = BOSS_KITS.find((k) => k.id === 'ma_dashuai')!;
    const lender = KITS.find((k) => k.loadout.face === ma.loadout.face)!;
    expect(itemsArt(loadoutItems(lender.loadout))).toBeTruthy();
    expect(itemsArt(loadoutItems(ma.loadout))).toBeUndefined();
  });
});
