import { afterEach, describe, expect, it } from 'vitest';
import { BOSS_KITS, KITS } from '../src/data/kits';
import { applyKitPatches, cleanKitPatches, kitStage, kitStageOverride } from '../src/data/kitStages';
import { STAGES } from '../src/render/stage';

// 每个对手的舞台：出厂写在套装的 stage 上，管理员的全服修改盖过它。

const colossus = BOSS_KITS.find((k) => k.id === 'colossus')!;

describe('对手的舞台', () => {
  afterEach(() => applyKitPatches(null));

  it('套装里写的舞台都是存在的舞台', () => {
    for (const k of [...KITS, ...BOSS_KITS]) if (k.stage) expect(STAGES.some((s) => s.id === k.stage), `${k.id}: ${k.stage}`).toBe(true);
  });

  it('两个 BOSS 有自己的舞台；没写的对手照玩家自己的设置', () => {
    expect(kitStage(colossus)).toBe('px_factory');
    expect(kitStage(BOSS_KITS.find((k) => k.id === 'ma_dashuai'))).toBe('gl_hall');
    expect(kitStage(KITS[0])).toBeUndefined();
    expect(kitStage(null)).toBeUndefined();
  });

  it('全服修改盖过出厂配置，清掉就还原', () => {
    applyKitPatches({ colossus: { stage: 'neon' }, [KITS[0].id]: { stage: 'snow' } });
    expect(kitStage(colossus)).toBe('neon');
    expect(kitStage(KITS[0])).toBe('snow');
    expect(kitStageOverride('colossus')).toBe('neon');
    applyKitPatches(null);
    expect(kitStage(colossus)).toBe('px_factory');
  });

  it('清洗：格式不对的条目丢掉', () => {
    expect(cleanKitPatches({ ok: { stage: 'neon' }, 'Bad Id': { stage: 'neon' }, x: { stage: 3 }, y: 'z', z: { stage: '<b>' } })).toEqual({ ok: { stage: 'neon' } });
    expect(cleanKitPatches('nope')).toEqual({});
  });
});
