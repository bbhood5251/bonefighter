# Bone Fighter · 骨斗

[![CI](https://github.com/bbhood5251/bonefighter/actions/workflows/ci.yml/badge.svg)](https://github.com/bbhood5251/bonefighter/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

[English](README.md) · **简体中文**

骨骼动画格斗游戏。角色的头、身体、后背、手臂、手、腿、足都可以换装备，**装备就是角色**：每件装备带属性和标签，凑出不同的组合就能解锁不同的必杀技、超必杀、被动和音效；再选站姿和体型，同样的招打出来手感也不一样。浏览器里直接玩，TypeScript + Canvas，不依赖游戏引擎。

**▶ 在线试玩：[demo.oldai.vip](https://demo.oldai.vip/)**

### 项目初衷

这是一个纯娱乐项目。初衷很简单：让喜欢格斗游戏的老朋友们，亲手捏出自己心目中的那个格斗家，拉进场里真刀真枪地打一场。至于那些争了多年的「谁更强」，说不定哪天可以交给 AI 操控的角色上台打一场，让战绩来说话（笑）。

![对战画面](docs/images/fight.png)

**BOSS 战：大师马。** 对战电脑连胜 3 场，他就乱入了。

| 开打前乱入 | 倒计时前放话 |
| --- | --- |
| ![大师马乱入：年轻人，要讲武德！](docs/images/boss_cutin.png) | ![电影黑边里：好自为之。](docs/images/boss_intro.png) |
| **被打败：我大意了** | **主角走向远方：通关** |
| ![大师马倒地：我大意了……](docs/images/boss_defeat.png) | ![通关](docs/images/boss_clear.png) |

- **装备决定角色**：力 / 敏 / 耐 / 重 / 魔 / 科属性改变速度、伤害和防御；标签组合 + 属性门槛由规则引擎解锁技能
- **正经的格斗底座**：帧数据、判定框、搓招（236、623……）、取消和连段、投技、招架和闪避、能量条与超必杀、站姿专属普通技
- **BOSS 战和剧情演出**：对战电脑连胜 3 场，BOSS 乱入；开打前、被打败后在电影黑边里对话，通关时主角走向远方。输给电脑时，对手会在败北界面挑衅一句。演出都是数据，加新 BOSS 不用改代码
- **模式**：对战电脑、本地双人（键盘 / 两个手柄 / 触屏）、**回滚联机**（输入延迟 + 预测 + 回滚重算、状态哈希校验）、电脑对电脑观战（可以接自己的大模型接口）、爬塔 Roguelike、横板过关
- **创作工具**：装备编辑器、招式编辑器、素材工作台（上传图片对位到骨骼）、横板地图编辑器、捏脸和体型，以及可以一次导入的**装备方案包**和**脚本技能**
- **2D / 3D 人物并存（试验中）**：人物默认是 2D 骨骼贴图；整套装备都带 3D 模型的角色（目前是银誓驱魔士）用 three.js 画成分段的卡通 3D 模型，跟着同一套动作动，其余角色和低配设备照旧 2D。见 [docs/fighter-3d-handoff.md](docs/fighter-3d-handoff.md)
- **确定性整数模拟**：同样的输入一定打出同样的对局，回滚联机和录像都靠它
- 中文 / 英文界面

### 快速开始

需要 Node.js 18+。

```bash
npm install
npm run dev      # http://localhost:5173 —— 主菜单
npm test         # 确定性、回滚、帧数据、属性、指令解析……
npm run build    # 类型检查 + 打包
npm run server   # 账户、分享和联机中继（端口 8787），也提供打包后的游戏
```

操作：P1 用 `WASD` 移动，`U I J K` 轻拳 / 重拳 / 轻脚 / 重脚，`L` 投，`O` 技能；P2 用方向键和小键盘。也支持手柄和触屏。

### 参与开发

欢迎提 Issue 和 Pull Request，请先看 [CONTRIBUTING.md](CONTRIBUTING.md)（确定性规则、测试、怎么加招式和装备）。安全问题见 [SECURITY.md](SECURITY.md)。

各个系统的设计说明见 **[开发文档](docs/DEVELOPMENT.md)**。

### 许可证

[GPL-3.0-or-later](LICENSE)。代码和自带的美术（`public/`）都适用，单个文件另有说明的除外。
