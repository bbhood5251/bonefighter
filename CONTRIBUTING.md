# Contributing / 参与开发

Thanks for helping out! Issues and pull requests are welcome in English or Chinese.
欢迎提问题和合并请求，中文英文都可以。

## Getting started / 跑起来

```bash
npm install
npm run dev        # game at http://localhost:5173
npm run server     # optional: accounts, sharing, online relay on :8787 (dev server proxies /api to it)
npm test
```

Node.js 18 or newer. 需要 Node.js 18 以上。

## Before you open a pull request / 提交前

- `npm run typecheck` and `npm test` must pass. CI runs both plus a production build.
  类型检查和测试必须通过，CI 会跑这两项和打包。
- Keep one topic per pull request, and describe how you checked it. For anything visual, attach a screenshot or GIF.
  一个合并请求只做一件事，写清楚怎么验证的；画面改动附截图或动图。
- Add or update tests for gameplay changes (`tests/`). 改玩法要加或改测试。

## Ground rules of the code / 代码里的规矩

**The simulation is deterministic.** Everything under `src/logic/` (and the data it reads in `src/data/`) must give the same result on every machine, because rollback netcode and replays re-run it:

- Integers only; positions use `SUB` sub-pixels (`src/logic/fixed.ts`). No floats that can drift.
- No `Math.random`, `Date`, `performance.now`, DOM or other global state. The simulation itself has no randomness; anything random (CPU opponents, tower rewards) is decided outside it from a seed.
- Rendering-only work goes in `src/render/`, and must not change the simulation.

**模拟层是确定性的。** `src/logic/` 和它读的 `src/data/` 在任何机器上都要算出一样的结果（回滚联机和录像靠重算）：只用整数（位置用 `SUB` 子像素），不用 `Math.random`、`Date`、DOM 等（模拟本身没有随机，电脑对手、爬塔奖励这类随机由种子在模拟外面决定）；纯画面的改动放 `src/render/`，不能影响模拟。

**Bump `PROTOCOL_VERSION`** in `src/net/protocol.ts` whenever the simulation or move / gear / skill data changes, so mismatched clients refuse to play each other instead of desyncing.
改了模拟或招式、装备、技能数据时，把 `src/net/protocol.ts` 的 `PROTOCOL_VERSION` 加一，版本不同的客户端就不会连在一起打到不同步。

**UI text is bilingual.** Write `tr('中文', 'English')` side by side; see [docs/i18n.md](docs/i18n.md).
界面文字两种语言挨着写，见 [docs/i18n.md](docs/i18n.md)。

## Adding content / 加内容

- **Moves and skills** (frame data, unlock rules, animation, AI): see "加一个新技能" in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [.claude/skills/skill-design/SKILL.md](.claude/skills/skill-design/SKILL.md).
  招式和技能：开发文档 docs/DEVELOPMENT.md 的「加一个新技能」和 skill-design 说明。
- **Built-in gear** (stats, tags, SVG art, kits): [.claude/skills/gear-design/SKILL.md](.claude/skills/gear-design/SKILL.md).
  内置装备：gear-design 说明。
- **Gear art without touching code**: gear packs and the asset studio, see [docs/gear-assets.md](docs/gear-assets.md) and [.claude/skills/gear-pack/SKILL.md](.claude/skills/gear-pack/SKILL.md).
  不改代码做装备图：装备方案包和素材工作台。
- **Script skills** players can upload: [.claude/skills/skill-script/SKILL.md](.claude/skills/skill-script/SKILL.md).
  玩家可上传的脚本技能。

The files under `.claude/skills/` are written as instructions for AI coding agents, but they are also the most complete design notes for each area.
`.claude/skills/` 下的文件是写给 AI 编程助手的说明，同时也是各部分最完整的设计文档。

## Art and originality / 美术和原创

Only contribute art, sounds and characters you made yourself or that are under a GPL-compatible license, and say where they came from. Gear inspired by a franchise is fine as an original design, but do not use its names, logos or copied artwork.
只提交自己做的或许可证与 GPL 兼容的图和声音，并注明来源。可以受某部作品启发做原创设计，但不要用它的名字、标志或照搬的图。

## License / 许可证

By contributing you agree that your work is licensed under [GPL-3.0-or-later](LICENSE), like the rest of the project.
提交的内容和项目其他部分一样以 GPL-3.0-or-later 授权。
