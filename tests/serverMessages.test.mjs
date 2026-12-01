import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { localizeError } from '../server/messages.mjs';

// 服务器错误信息的英文版（server/messages.mjs）：新加了错误信息要在那里加一条

const CJK = /[一-鿿]/;
const EN = { headers: { 'x-bf-lang': 'en' } };

describe('server messages', () => {
  it('every fixed error message has an English version', () => {
    const msgs = ['服务器出错了'];
    for (const f of ['server/api.mjs', 'server/assets.mjs', 'server/overrides.mjs']) {
      const src = readFileSync(f, 'utf8');
      // 抛出的固定文案：HttpError(400, '…') / fail(400, '…')
      for (const m of src.matchAll(/(?:HttpError|fail)\(\d+, '([^']+)'\)/g)) msgs.push(m[1]);
    }
    expect(msgs.length).toBeGreaterThan(20);
    expect(msgs.filter((m) => CJK.test(localizeError(EN, m)))).toEqual([]);
  });

  it('fills in numbers and names', () => {
    expect(localizeError(EN, '最多保留 20 个分享，先删掉一些旧的')).toBe('You can keep at most 20 shares. Delete some old ones first.');
    expect(localizeError(EN, '「abc」是 bob 的素材，换一个名字')).toBe('"abc" belongs to bob. Pick another name.');
  });

  it('stays Chinese without the header', () => {
    expect(localizeError({ headers: {} }, '请先登录')).toBe('请先登录');
  });
});
