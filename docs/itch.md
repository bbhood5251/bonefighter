# 发布到 itch.io

itch.io 上放的是一个外壳页（`itch/index.html`），它把我们服务器上的游戏（现在是 https://demo.oldai.vip/ ）整页嵌进来。
游戏本体、账户、分享、在线素材、联机都还在我们自己的服务器上，所以服务器更新了，itch.io 上玩到的也跟着更新，**不用重新上传**。
只有换了游戏地址（换服务器、换域名）才要重新打包上传。

## 打包

```
npm run itch                         # 用 itch/index.html 里写的地址
npm run itch -- https://别的地址/     # 临时换地址打一个包（例如测试服）
```

生成 `dist-itch/bone-fighter-itch.zip`，里面只有一个 `index.html`。

## itch.io 上怎么设置

1. 新建项目（Create new project）。
2. **Kind of project**：选 `HTML`。
3. **Uploads**：上传 `bone-fighter-itch.zip`，勾上 `This file will be played in the browser`。
4. **Embed options**：
   - Viewport dimensions：`1280 × 720`（游戏按 16:9 画面设计）
   - 勾 `Mobile friendly`，Orientation 选 `Landscape`
   - 勾 `Fullscreen button`
   - 勾 `Automatically start on page load` 或者留着「Run game」按钮都行；留按钮的话，玩家点一下就顺带把键盘焦点给了游戏
5. **Description**：写几句介绍，再放一个直达链接 https://demo.oldai.vip/ （游戏在外壳里加载不出来时，玩家可以从这里进）。
   英文玩家：游戏按浏览器语言自动显示英文，右上角也能切换。
6. **Genre** 选 Fighting，加上 tags（fighting、2d、browser、multiplayer……），配几张截图和封面（630×500）。
7. 先存成 Draft 自己试玩，没问题再改成 Public。

## 要知道的

- **服务器就是游戏**：服务器停了，itch.io 上也玩不了（外壳会显示「加载中……在新标签页打开」）。
- **存档**：游戏嵌在 itch.io 里时，浏览器把它的本地存档和直接打开网站时的分开存（第三方存储分区）。登录账户的话存档会同步，两边一样；游客存档两边各是各的。Safari 对嵌入页面的本地存储清得更勤，建议玩家登录。
- **联机**：跨电脑联机走 `wss://demo.oldai.vip`。EdgeOne 要在控制台打开 WebSocket，不然连不上（2026-12-12 测过：还没打开）。
- **itch.io 的规定**：只放外链、不能在页面里直接玩的项目，可能会被移出站内浏览和搜索；嵌入式的可以直接玩，算网页游戏。
