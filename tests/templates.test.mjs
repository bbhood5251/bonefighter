import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { SLOTS, imageSize } from '../scripts/gear-assets.mjs';
import { MOVE_REF } from '../scripts/gear-pack.mjs';
import { checkPack } from '../scripts/gear-pack-spec.mjs';
import { localAsset, packFile, packItems, packMoves, readPackSource } from '../src/assets/pack';
import { addScriptFile, compileSource, scriptStatus } from '../src/data/scriptSkills';
import { MOVES } from '../src/data/moves';
import { itemsBuild, itemsSkills } from '../src/equipment/registry';
import { TEMPLATES } from '../src/ui/templates';

// 编辑器里「下载模板」给的英文说明和示例（public/templates/）：示例要能被真正的导入 / 加载代码收下，
// 说明里内嵌的示例和单独的示例文件是同一份，说明里列的内置招式都存在。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => fs.readFileSync(path.join(ROOT, 'public', 'templates', name), 'utf8');

class MemStorage {
  map = new Map();
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}
beforeEach(() => {
  globalThis.localStorage = new MemStorage();
});

/** 说明文件里「Appendix」后面的那段代码 */
function appendixBlock(doc, lang) {
  const at = doc.indexOf('## Appendix');
  expect(at).toBeGreaterThan(0);
  const m = new RegExp('```' + lang + '\\r?\\n([\\s\\S]*?)```').exec(doc.slice(at));
  expect(m).toBeTruthy();
  return m[1];
}

/** 网页导入时怎么量图，这里就怎么量：data URL 解出来读尺寸 */
function sizeOfIn(src) {
  return (ref) => {
    const f = packFile(src, ref);
    if (typeof f !== 'string') return null;
    const m = /^data:image\/(png|webp|svg\+xml);base64,(.+)$/.exec(f);
    if (!m) return null;
    const ext = m[1] === 'svg+xml' ? 'svg' : m[1];
    const d = imageSize(Buffer.from(m[2], 'base64'), ext);
    return d ? { ...d, vector: ext === 'svg' } : null;
  };
}

describe('装备方案包的模板', () => {
  const doc = read(TEMPLATES.gear.file);
  const exampleText = read(TEMPLATES.gear.example);

  it('示例包走网页导入的读文件 + 检查：没有问题、没有提醒，招式能解锁', async () => {
    const src = await readPackSource([{ name: TEMPLATES.gear.example, blob: new Blob([exampleText]) }]);
    // 和网页上一样，拿游戏里的招式表检查 like
    const r = checkPack(src.raw, SLOTS, sizeOfIn(src), MOVES);
    expect(r.problems).toEqual([]);
    expect(r.warnings).toEqual([]);
    expect(r.pack.items.map((i) => i.slot)).toEqual(['head', 'hands', 'feet']);
    // 名字、说明都没被截短（截短了是示例写超了长度）
    expect(r.pack.items.map((i) => i.name)).toEqual(src.raw.items.map((i) => i.name));
    expect(r.pack.moves.map((m) => [m.name, m.desc])).toEqual(src.raw.moves.map((m) => [m.name, m.desc]));
    for (const k of ['name', 'note', 'tagline', 'blurb']) expect(r.pack[k], k).toBe(src.raw[k]);
    const items = packItems(r.pack, (p) => localAsset(p, 'data:image/png;base64,', 'data:image/png;base64,', p.px));
    const moves = packMoves(r.pack);
    expect(moves.map((m) => m.id)).toEqual(['cm_example_rookie_kick']);
    expect(itemsSkills(items, moves).skills.moves).toContain('cm_example_rookie_kick');
    expect(itemsBuild(items, moves).specials).toContain('cm_example_rookie_kick');
  });

  it('说明里内嵌的示例和单独的示例文件是同一份', () => {
    expect(JSON.parse(appendixBlock(doc, 'json'))).toEqual(JSON.parse(exampleText));
  });

  it('说明里列的 like（内置招式）都存在，空中的招标成 air', () => {
    const rows = [...doc.matchAll(/^\| `([a-z0-9_]+)` \| [^|]+ \| [a-z]+ \| (stand|crouch|air) \|/gm)];
    expect(rows.length).toBeGreaterThan(40);
    for (const [, id, stance] of rows) {
      expect(MOVE_REF[id], id).toBeTruthy();
      expect(MOVE_REF[id].stance, id).toBe(stance);
    }
  });
});

describe('脚本技能的模板', () => {
  const doc = read(TEMPLATES.script.file);
  const example = read(TEMPLATES.script.example);

  it('示例文件能上传，没有错', () => {
    const skills = compileSource(example);
    expect(skills.map((s) => s.id)).toEqual(['sk_thunder_step']);
    addScriptFile(TEMPLATES.script.example, example);
    expect(scriptStatus().map((st) => st.error ?? null)).toEqual([null]);
    expect(itemsBuild([]).specials).toContain('sk_thunder_step');
  });

  it('说明里内嵌的示例和单独的示例文件是同一份', () => {
    const lf = (s) => s.replace(/\r\n/g, '\n');
    expect(lf(appendixBlock(doc, 'js'))).toBe(lf(example));
  });

  it('第七节的例子也都能装上', () => {
    const examples = [...doc.matchAll(/```js\r?\n(defineSkill\(\{\r?\n {2}id: '[a-z_]+', name[\s\S]*?)```/g)].map((m) => m[1]);
    expect(examples.length).toBe(3);
    examples.forEach((src, k) => addScriptFile(`doc${k}.js`, src));
    expect(scriptStatus().filter((st) => st.error)).toEqual([]);
  });
});
