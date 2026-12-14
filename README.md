# Bone Fighter · 骨斗

[![CI](https://github.com/bbhood5251/bonefighter/actions/workflows/ci.yml/badge.svg)](https://github.com/bbhood5251/bonefighter/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

**English** · [简体中文](README.zh-CN.md)

A 2D fighting game built on skeletal animation, where **your gear is your character**. Every piece of equipment (head, body, back, arms, hands, legs, feet) carries stats and tags. Combine them to unlock special moves, supers, passives and sound effects. Pick a stance and a body type, and the same moves play out differently. Runs in the browser with TypeScript + Canvas; no game engine.

**▶ Play it in your browser: [demo.oldai.vip](https://demo.oldai.vip/)**

### Why this exists

Bone Fighter is a just-for-fun project. It started from a simple wish: let old friends who grew up on fighting games build the fighter they always had in mind and take them into a real match. And for those endless "who would win?" debates, maybe one day we can let AI-controlled fighters settle it in the ring (only half joking).

![A combo in a CPU vs CPU match](docs/images/combo.png)

| Character select | Gear editor |
| --- | --- |
| ![Character select](docs/images/select.png) | ![Gear editor](docs/images/editor.png) |

**Boss fight: Master Ma.** Win three in a row against the CPU and he cuts in.

| He cuts in before the fight | A word before the countdown |
| --- | --- |
| ![Master Ma cuts in: "Young man, mind your martial virtue!"](docs/images/boss_cutin.png) | ![Letterboxed intro: "Take care of yourself."](docs/images/boss_intro.png) |
| **Beaten: "I was careless..."** | **You walk off: all clear** |
| ![Master Ma lies KO'd: "I was careless..."](docs/images/boss_defeat.png) | ![All clear](docs/images/boss_clear.png) |

### Features

- **Gear builds the fighter**: equipment stats (STR / AGI / END / weight / magic / tech) change speed, damage and defense; tag combinations plus stat thresholds unlock moves through a rule engine.
- **Real fighting-game core**: frame data, hit/hurt boxes, motion inputs (236, 623, …), cancels and chains, throws, parries and dodges, meter and supers, stance-specific normals.
- **Boss fights with cutscenes**: three straight wins against the CPU bring in a boss with a cut-in banner, letterboxed dialogue before the fight and after the KO, and an ending where your fighter walks off into the distance. When the CPU beats you, it leaves a taunt on the defeat screen. Scenes are plain data, so new bosses need no new code.
- **Modes**: vs CPU, local 2-player (keyboard / two gamepads / touch), **online play with rollback netcode** (input delay + prediction + resimulation, desync checks), CPU vs CPU watch mode (optionally driven by your own LLM endpoint), a roguelike tower climb, and a side-scrolling brawler.
- **Creation tools**: gear editor, move editor, asset studio (upload art and align it to the bones), brawler map editor, face and body customization, plus importable **gear packs** and **script skills** (`defineSkill({...})` in a JS file).
- **2D and 3D fighters side by side (experimental)**: fighters are 2D skeletal sprites by default; a character whose whole outfit ships 3D models (currently the Silver Exorcist) is drawn as a segmented toon-shaded three.js model driven by the same animation data, while everyone else and low-end devices stay 2D. See [docs/fighter-3d-handoff.md](docs/fighter-3d-handoff.md) (Chinese).
- **Deterministic integer simulation**: same inputs, same match; which is what makes rollback and replays work.
- Chinese and English UI.

### Quick start

Requires Node.js 18+.

```bash
npm install
npm run dev      # http://localhost:5173 — main menu
npm test         # determinism, rollback, frame data, stats, input parsing…
npm run build    # type-check + production bundle
npm run server   # accounts, sharing and the online relay (port 8787); also serves the built game
```

Controls: P1 moves with `WASD` and attacks with `U I J K` (light/heavy punch, light/heavy kick), `L` throw, `O` skill. P2 uses the arrow keys and the numpad. Gamepads and touch work too.

### Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it covers the determinism rules, tests and how to add moves and gear. Security issues: see [SECURITY.md](SECURITY.md).

Developer documentation (design notes for every system, in Chinese): [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

### License

[GPL-3.0-or-later](LICENSE). This covers the code and the bundled art (`public/`), unless a file says otherwise.
