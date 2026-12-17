// 内置招式 / 内置技能规则的全服修改（管理员在招式编辑器里改）。
// 存在账户数据库里（db.overrides），每个客户端启动时取一次（见 src/account/builtinSync.ts），
// 所以所有玩家用的是同一份数据；联机时双方再比一次指纹（src/data/builtinOverrides.ts 的 overridesHash）。
//
//   GET    /api/overrides                    → {moves: {id: patch}, rules: {id: patch}, kits: {id: patch}, updated}   谁都能看
//   PUT    /api/overrides/move/:id {patch}   → {updated}                                         管理员
//   PUT    /api/overrides/rule/:id {patch}
//   DELETE /api/overrides/move/:id           → {updated}（= 还原成出厂数据）                        管理员
//   DELETE /api/overrides/rule/:id
//   PUT    /api/overrides/kit/:id {patch}    套装（对手）的舞台：patch = {stage}（见 src/data/kitStages.ts）  管理员
//   DELETE /api/overrides/kit/:id
//
// 服务器只管权限和大小，字段的合法范围由客户端应用时再清洗一遍（和自定义招式一样）。

export const OVERRIDE_LIMITS = {
  /** 一条修改的 JSON 长度 */
  patch: 16 * 1024,
  /** 每类最多改多少条 */
  count: 500,
};

const ID = /^[a-z][a-z0-9_]{0,39}$/;
const KINDS = { move: 'moves', rule: 'rules', kit: 'kits' };

export function createOverrides({ db, save, userOf, fail, isAdmin, now }) {
  db.overrides ??= { moves: {}, rules: {}, kits: {}, updated: 0 };
  const o = db.overrides;
  o.moves ??= {};
  o.rules ??= {};
  o.kits ??= {};

  function admin(req) {
    const u = userOf(req);
    if (!isAdmin(u)) fail(403, '只有管理员能改内置招式、技能和对手设置');
    return u;
  }

  function touch() {
    o.updated = Math.max(now(), (o.updated ?? 0) + 1);
    save();
    return { updated: o.updated };
  }

  const route = /^\/api\/overrides\/(move|rule|kit)\/([^/]{1,40})$/;

  function dispatch(req, path, readBody) {
    if (path === '/api/overrides' && req.method === 'GET') return { moves: o.moves, rules: o.rules, kits: o.kits, updated: o.updated ?? 0 };
    const m = route.exec(path);
    if (!m) return undefined;
    const table = o[KINDS[m[1]]];
    const id = m[2];
    if (req.method === 'PUT') {
      return readBody().then((body) => {
        admin(req);
        if (!ID.test(id)) fail(400, '招式 / 规则 / 套装 id 不对');
        const patch = body?.patch;
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail(400, '修改内容格式不对');
        if (JSON.stringify(patch).length > OVERRIDE_LIMITS.patch) fail(413, '修改内容太大');
        if (!table[id] && Object.keys(table).length >= OVERRIDE_LIMITS.count) fail(400, '改过的条目太多了，先还原一些');
        if (!Object.keys(patch).length) delete table[id];
        else table[id] = patch;
        return touch();
      });
    }
    if (req.method === 'DELETE') {
      admin(req);
      delete table[id];
      return touch();
    }
    return undefined;
  }

  return { dispatch };
}
