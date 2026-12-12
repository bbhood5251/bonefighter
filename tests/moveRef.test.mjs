import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOVES } from '../src/data/moves';
import { COLOR_IDS, MOTION_INPUTS, MOVE_LIMITS, STAGE_IDS, STANCE_IDS, VICTORY_IDS } from '../scripts/gear-pack-spec.mjs';
import { LIMITS } from '../src/data/customMoves';
import { MOTIONS } from '../src/data/moves';
import { COLOR_KEYS } from '../src/render/colors';
import { STAGES } from '../src/render/stage';
import { STANCES } from '../src/render/stances';
import { VICTORIES } from '../src/render/victory';

// 方案包的规格文件（scripts/gear-pack-spec.mjs）不依赖游戏代码，里面抄了一份游戏里的 id 和范围；
// 内置招式表（scripts/move-ref.json，随资料包发给做方案的人）也是从游戏数据导出来的。这里保证它们没过期。
// 招式数据改了以后运行：UPDATE_MOVE_REF=1 npx vitest run tests/moveRef.test.ts

const FILE = new URL('../scripts/move-ref.json', import.meta.url);

function moveRef() {
  const out = {};
  for (const m of Object.values(MOVES)) {
    const kind = m.super ? 'super' : m.special ? 'special' : m.command ? 'command' : m.followUp ? 'followup' : 'normal';
    const flags = [m.magic && 'magic', m.projectile && 'projectile', m.knockdown && 'knockdown', m.launch && 'launch', m.armor && 'armor', m.grab && 'grab', m.wield && 'weapon', m.evade && 'evade', m.parry && 'parry'].filter(Boolean);
    out[m.id] = {
      name: m.name, stance: m.stance, kind,
      startup: m.startup, active: m.active, recovery: m.recovery, damage: m.damage, level: m.level,
      ...(m.motion ? { input: `${m.motion.input}${m.motion.button}` } : m.command ? { input: `${m.command.dir}${m.command.button}` } : {}),
      ...(flags.length ? { flags } : {}),
    };
  }
  return out;
}

describe('方案包规格里抄的游戏数据', () => {
  it('内置招式表没过期', () => {
    const text = JSON.stringify(moveRef(), null, 1) + '\n';
    if (process.env.UPDATE_MOVE_REF) fs.writeFileSync(FILE, text);
    expect(fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(text);
  });

  it('站姿、胜利动作、舞台、配色、搓招指令、数值范围和游戏里一致', () => {
    expect(STANCE_IDS).toEqual(STANCES.map((s) => s.id));
    expect(VICTORY_IDS).toEqual(VICTORIES.map((v) => v.id));
    expect(STAGE_IDS).toEqual(STAGES.map((s) => s.id));
    expect(COLOR_IDS).toEqual(COLOR_KEYS.map((c) => c.id));
    expect(MOTION_INPUTS).toEqual([...MOTIONS]);
    for (const [k, range] of Object.entries(MOVE_LIMITS)) expect([...LIMITS[k]], k).toEqual(range);
  });
});
