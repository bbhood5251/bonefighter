---
name: bonefighter-script-skill
description: Write a "script skill" for the browser fighting game Bone Fighter: one JS file that calls defineSkill({...}) to create fully original moves or passives (unclamped move data, hook functions that change the match directly, optional own animation clip). The player uploads it in Move Editor → Script skills and can use it right away. No game code changes, no game repository needed.
---

# Bone Fighter script skills

This is an instruction file for you (an AI agent) or for a human creator. Give it to an agent together with the skill idea and ask for a `.js` file. It is the English version of the game's own `skill-script` agent skill, and it describes what the game's loader (`src/data/scriptSkills.ts`) and the hook API (`src/logic/sim.ts`) actually accept.

One `.js` file = one or several skills. The file calls the global function `defineSkill({...})`. The player installs it in **Move Editor (moves.html) → Script skills → "Upload skill file (.js)"** and can use it in Training straight away.

Compared with the Move Editor:

| | Move Editor | Script skill |
|---|---|---|
| Move data | Values clamped to fixed ranges, only some fields exposed | Not clamped; every field built-in moves can use |
| New mechanics | Not possible | Hook functions read and write the match state directly |
| Passives | Not possible | `kind: 'passive'` |
| Animation | Borrow existing clips only | Can bring its own clip (`clip`) |
| Where it works | Local, online, shared | **Local matches only** (Training, vs CPU, Versus, Watch); not Online, Tower or Brawl |
| Where it is stored | Synced with the account | Only on this device; not synced, not in share codes |

A skill file is code that runs directly in the player's browser. **Don't read or write `localStorage`, don't make network requests, don't touch `document`**; use only `defineSkill` and the `api` your hooks receive. Hand the player the complete file content so they can read it before installing.

A ready-to-upload example is in the Appendix at the end of this file; the game also serves it at `/templates/bonefighter-script-skill-example.js`.

## 1. What a file looks like

```js
defineSkill({
  id: 'thunder_step',                 // required. Starts with a lowercase letter; lowercase letters / digits / underscores, ≤ 24 chars. In-game id: sk_thunder_step
  name: 'Thunder Step',               // required, ≤ 24 chars
  desc: 'Dashing palm, heals on hit', // description in the move list, ≤ 200 chars
  kind: 'move',                       // 'move' (default) or 'passive'
  bind: { kind: 'motion', input: '236', button: 'K' },   // how it is performed, see below
  requires: {},                       // unlock conditions, see below. {} = everyone has it
  unbreakable: false,                 // true = once unlocked, it isn't lost when that gear slot breaks
  move: { ... },                      // move data (MoveData), see section 2. Not for passives
  parts: { name: { ...MoveData } },   // part moves (optional), see section 4
  clip: { ... },                      // own animation clip (optional), see section 5
  notation: '236K',                   // notation shown in the move list (optional; generated from bind if omitted)
  onStart(api) {}, onFrame(api) {}, onHit(api, info) {}, onBlock(api, info) {}, onEnd(api) {},   // move hooks
  onTick(api) {}, onHurt(api, info) {}, onGuard(api, info) {},                                   // passive hooks
});
```

The file runs as a plain script (strict mode). The only globals are `defineSkill` and the constant `BF` (section 6). At most 16 skills per file, file ≤ 200 KB. If a field is wrong the upload reports which field, and nothing is installed.

### How it is performed: `bind`

| Form | Meaning |
|---|---|
| `{ kind: 'motion', input: '236', button: 'P' }` | Motion special. `input` must be one of `236236` `214214` `41236` `63214` `623` `421` `236` `214`; `button` is `'P'` (any punch) or `'K'` (any kick) |
| `{ kind: 'command', dir: 6, button: 'HP' }` | Command move: a direction (numpad notation: 6 forward, 4 back, 2 down, 3 down-forward, 1 down-back) + button `LP / HP / LK / HK` |
| `{ kind: 'slot', slot: 'stand.HP' }` | Replaces the normal on one button position: `stand / crouch / air` + `.LP / .HP / .LK / .HK` |
| `{ kind: 'followup', after: 'sp_clawrush', button: 'K', on: 'hit' }` | Follow-up: performed after the move `after` (a built-in move id, or another script skill's `sk_xxx`). `on: 'hit'` needs a hit, `'contact'` also works on block. `button` may be `P / K / LP / HP / LK / HK` |

You can also skip `bind` and write `motion` / `command` / `followUp` inside `move` (the same way built-in moves do; `followUp` can also take `dirs` and `window`). For an air move write `move.stance: 'air'`.

When several moves share an input, script skills come first (before Move Editor moves and built-in moves); only if meter or conditions aren't met does it fall through to the next.

### Unlock conditions: `requires`

All must be met:

```js
requires: {
  tags: { fire: 2 },                 // at least 2 pieces of gear tagged fire
  slotTags: { hands: ['claw'] },     // the hands piece has one of these tags. Slots: head torso back arms hands legs feet
  stats: { str: 16 },                // stat minimums. Stats: str agi end wgt mag tech (all start at 10, tech at 0)
  statsMax: { wgt: 34 },             // stat maximums
  stance: ['boxing', 'ninja'],       // one of these stances: karate boxing sword ninja heavy ironwaltz
}
```

A skill with `slotTags` is tied to that slot: when that piece of gear breaks the skill is lost (unless `unbreakable: true`).

## 2. Move data: `move`

Units: **positions and sizes are pixels** (x positive toward where you face, y up from the feet); **velocities are subpixels per frame** (100 subpixels = 1 pixel); time is frames (60 per second). Frames count from 0: `startup = N` means the hitbox comes out on frame N-1; total frames = `startup - 1 + active + recovery` (≤ 600).

Fields every move has (defaults in brackets):

| Field | Meaning |
|---|---|
| `startup` (6) `active` (3) `recovery` (12) | Startup / active / recovery frames |
| `hitboxes` ([]) | Hitboxes `[{ x, y, w, h }]`. No hitboxes = a move that doesn't strike (evade, parry, projectile launch, pure script) |
| `damage` (50) | Damage (health is 1000; scaled by the strength or magic multiplier) |
| `hitstun` (16) `blockstun` (12) | Opponent's hitstun / blockstun. `hitstun ≥ 28` makes them reel back heavily |
| `hitstop` (8) | Hit freeze: light 7, heavy 11, supers 14–20 |
| `push` (600) | Pushback speed: light 500, heavy 800 |
| `level` ('mid') | `'high'` overhead (must block standing), `'low'` (must block crouching), `'mid'` blockable either way |
| `stance` ('stand') | `'stand'` / `'crouch'` / `'air'` |

Common optional fields:

| Field | Meaning |
|---|---|
| `knockdown: true` / `launch: true` | Knock down / launch. `launchVy`, `launchVx` change the launch speed |
| `hurtExtend: { x, y, w, h }` | Extended hurtbox of the limb while attacking (can be hit on a whiff) |
| `invuln: [from, to]` | Invincible frames |
| `armor: true` | With the "Super Armor" passive, absorbs one hit |
| `advance: { from, to, vx }` | Move forward on these frames (negative vx = backward) |
| `cancelInto: ['stand.HP']` / `specialCancel: true` | Button positions / specials it can cancel into on hit or block |
| `chain: true` | Chain move (`command` moves only): normals that make contact can cancel into it |
| `super: 1 or 2` | Super, costs that many meter bars (use with `236236` / `214214`); freezes the screen on startup; give it `invuln` at the start |
| `cost: 500` | Costs meter (1000 = one bar) |
| `magic: true` | Damage scales with magic instead of strength |
| `unblockable: true` | Can't be blocked |
| `multi: { count, gap, damage, hitstop? }` | Multi-hit: `count` hits, one every `gap` frames; the earlier hits deal `multi.damage`, the last one the move's own damage. Needs `active ≥ (count-1)*gap+1` |
| `boxSteps: [{ from, boxes }]` | Hitboxes that change by frame |
| `projectile: { frame, x, y, w, h, vx, life, look?, vy?, free?, trap?, arm?, pierce?, stop?, hits?, volley? }` | Projectile: released on frame `frame` at (x, y), size w×h, speed `vx`, lives `life` frames. `look`: `orb blade mine star jet missile wave dragon`. Only one at a time unless `free: true`; `trap: true` stays in place as a trap (live after `arm` frames) |
| `grab: { range, hold?, release?, back?, beats? }` | Throw (unblockable, can be teched). `hold` frames held; `release: { x, y }` where the opponent ends up when thrown |
| `evade: { frames: [from, to], through? }` | Evade frames: strikes and projectiles miss (throws still connect); after a successful evade any move can be cancelled out |
| `parry: [from, to]` + `parryLevels` + `parryCounter` | Parry: catch strikes on these frames and stun the attacker; `parryCounter` is a **built-in** move id performed right after a catch |
| `guardCancel: 500` | Guard cancel: only usable during blockstun, costs this much meter |
| `leap: { frame, vx, vy, landing? }` | Jump on frame `frame` (a ground move going airborne) |
| `dive: { vx, vy }` | Air move: dives diagonally down after startup |
| `passThrough: [from, to]` | No push collision with the opponent on these frames (can pass through) |
| `reverse` `turnFoe` `turnAround` `slipBehind` `closeIn` | The back-attack family: hitbox behind you / on hit the opponent faces away / turn around first / slip behind on hit / close in on hit |
| `otg: true` + `faceFoe: true` | Hits a downed opponent |
| `reflect: [from, to]` | Reflects the opponent's projectiles on these frames |
| `shield: { frame, life }` | Puts a shield on yourself (the first hit taken deals a quarter damage and no stun) |
| `drain: 50` | On hit, heal this % of the damage dealt |
| `vanish: [from, to]` | The fighter isn't drawn on these frames (teleport) |
| `freeFrom: N` | From frame N any move can be cancelled out |
| `endOnContact: true` | Goes straight to recovery on contact |
| `minHeight: 110` | Air move: can't be performed below this height |
| `wield: true` + `weapon: length` + `weaponDir` | Move with a handheld weapon |
| `anim: 'clipName'` | Borrow an existing animation clip (stretched to the move's frame count). Common: `s_lp s_hp s_lk s_hk c_lp c_hp c_lk c_hk j_lk j_hp cmd_overhead cmd_shoulder sp_fireball sp_uppercut sp_spinkick sp_clawrush sp_parry sp_dropkick sp_heeldrop sp_handspin su_burst su_quake su_thousand dg_sidestep dg_roll throw_f` |
| `sound: { swing, hit, projectile }` | Sound preset names, e.g. `whoosh_light` `whoosh_heavy` `whoosh_blade` `hit_light` `hit_heavy` `hit_slash` `hit_fire` |

Reference values (built-in moves):

| Move | Startup | Active | Recovery | Damage | Hit / block stun |
|---|---|---|---|---|---|
| Standing light punch | 4 | 3 | 7 | 30 | 13 / 11 |
| Standing heavy punch | 8 | 4 | 16 | 90 | 22 / 18 |
| Sweep (low, knockdown) | 9 | 4 | 22 | 90 | — / 14 |
| Hadou Wave (projectile) | 12 | 1 | 30 | 60 | 18 / 14 |
| Rising Dragon (invincible, launch) | 4 | 10 | 26 | 120 | — / 14 |
| Suplex (command throw) | 6 | 3 | 36 | 190 | — |
| Burst Fist (1-bar super, 5 hits) | 5 | 14 | 26 | 220 total | knockdown / 20 |
| Annihilation: Zenith (2-bar super, 6 hits) | 3 | 16 | 36 | 420 total | launch / 26 |

Frame advantage on hit / block ≈ `hitstun (or blockstun) - (remaining active + recovery)`. Script skills aren't forced to be balanced (values aren't clamped), but to make it play well: pair strong effects with slow startup or long recovery, make whiffed specials punishable. The CPU opponent decides how to use a move from its frame data, so absurd data makes it use the move absurdly.

Hurtbox reference: standing body `x -24..24, y 0..118`, head `y 118..156`; crouching `y 0..104`. The stage is 1280 px wide.

## 3. Hooks and `api`

Hooks are functions in `defineSkill` next to `move` (or wrapped in `hooks: { ... }`). All are optional.

| Hook | When |
|---|---|
| `onStart(api)` | The move starts (before its first frame), once per use |
| `onFrame(api)` | Every frame the move advances (not during hitstop). `api.frame` is the current frame |
| `onHit(api, info)` | This move (or its part moves, or projectiles it fired) hit |
| `onBlock(api, info)` | It was blocked |
| `onEnd(api)` | The move ended: normal recovery, interrupted or cancelled |
| `onTick(api)` | **Passive**: once per frame (including round intros and while knocked down; check `api.state.phase === 'fight'` yourself) |
| `onHurt(api, info)` | **Passive**: you took a hit |
| `onGuard(api, info)` | **Passive**: you blocked a hit |

Passives can also have `onHit` / `onBlock`: called when **any** of your moves hits / is blocked.

`info`: `{ damage, combo, x, y, move, kind }`: the damage of this hit (0 on block), the combo count on the opponent, where it hit (pixels), the id of the move that did it, and `'hit' | 'block' | 'justguard'`.

If a hook throws: that skill's hooks are disabled from then on (its move data stays, the match continues), and the error is shown in the Script skills panel.

### `api` properties

| Property | Meaning |
|---|---|
| `api.self` / `api.foe` | Your / the opponent's fighter object, **can be modified directly**. Fields below |
| `api.build` / `api.foeBuild` | Both builds (stats, multipliers, known moves): `stats`, `maxHp`, `dmgPct`, `magPct`, `specials`, `passives`, `moveData` … |
| `api.state` | The whole match state: `phase` (`'intro' 'fight' 'roundEnd' 'matchEnd'`), `frame`, `timer`, `round`, `fighters`, `builds`, `projectiles`, `events` |
| `api.index` | 0 (P1) or 1 (P2) |
| `api.move` | This move's data (`null` for passives) |
| `api.frame` | Current frame of this move |
| `api.vars` | Your own variables, **numbers only** (`api.vars.count = 3`). Kept for the round, cleared each round |
| `api.SUB` | 100: 1 pixel = 100 subpixels |

Common fighter fields (`api.self` / `api.foe`): `x` `y` (**subpixels**; x is the center of the feet, y the height above ground), `vx` `vy` (subpixels per frame, **world direction**), `facing` (1 right / -1 left), `hp`, `meter` (0–2000, 1000 per bar), `state` (`idle walkF walkB run crouch jumpSquat air land attack hitstun blockstun airHit knockdown getup ko thrown`), `stun` (remaining stun frames), `move` (`{ id, frame, contact, hit }` or `null`), `combo` (combo count on them), `hitstop`, `shield` (remaining shield frames), `inputs` (recent button bitmasks, index 0 is this frame; use with `BF.IN`).

The state is copied wholesale every frame: **don't put functions, object references or anything that can't go into JSON into it**; keep your own data in `api.vars`.

### `api` functions

`who` is `'self'` or `'foe'`. If omitted, healing and meter go to you; damage, stun and launch go to the opponent.

| Function | Meaning |
|---|---|
| `api.dist()` | Horizontal distance to the opponent (pixels). Positive if they're in front, negative if behind |
| `api.height(who?)` | Height above ground (pixels), default yourself |
| `api.heal(n, who?)` | Heal, up to max health |
| `api.damage(n, who?)` | Deal damage directly: ignores blocking and combo scaling; reaching 0 is a KO |
| `api.addMeter(n, who?)` | Add meter (may be negative), 0–2000 |
| `api.useMeter(n)` | If you have `n` meter, spend it and return `true`; otherwise return `false` |
| `api.setVel(vx, vy, who?)` | Set velocity (subpixels per frame): `vx` positive toward **your facing**, `vy` positive up; pass `null` to leave one unchanged. Velocity only matters in the air (jumping moves, launches); for ground movement use `move.advance` or `moveBy` each frame |
| `api.moveBy(dx, who?)` | Move (pixels, positive toward your facing); stays inside the stage |
| `api.stun(frames, who?)` | Put a grounded opponent into hitstun |
| `api.launch(vy?, vx?, who?)` | Launch (default speed if omitted; `vx` pushes in your facing direction) |
| `api.shoot({ move?, x?, y?, vx?, vy?, life? })` | Fire a projectile. Look, size, damage and stun come from the `projectile` of move `move` (default: this move; for a part move give its name); position (pixels, relative to you), speed and life default to what that move says. Doesn't use the one-at-a-time slot; up to 16 per fighter on screen. Returns whether it was fired |
| `api.startMove(id)` | Switch to another move right away: a built-in move id or a part move name, ignoring input and meter |
| `api.endMove()` | End this move now; you can act immediately |
| `api.fx(kind?, x?, y?, heavy?)` | Draw an effect (visual only): `'hit' 'block' 'clash' 'parry' 'evade' 'super'`; x relative to you (pixels, forward positive), y above ground |
| `api.rand(n)` | An integer from 0 to n-1. **Use this for randomness, not `Math.random()`** |

## 4. Part moves: `parts`

`parts: { name: { ...MoveData } }`: move data that can't be performed directly and is only used by the script:

- As projectile data: `api.shoot({ move: 'name' })`. Put `projectile` in the part move; damage / stun / level come from the part move. Usually with `free: true`.
- As a move to switch into: `api.startMove('name')` (e.g. an enhanced version after charging up).

In-game id: `sk_<skill id>_<name>`. When a part move hits or is blocked it also calls this skill's `onHit` / `onBlock`; tell them apart with `info.move` (`info.move === api.move.id` is the move itself). At most 8 per skill; names start with a lowercase letter and use lowercase letters / digits / underscores (≤ 16 chars).

## 5. Own animation: `clip`

Write your own clip instead of borrowing one. With `clip` you don't need `move.anim`.

```js
clip: {
  length: 30,              // clip length in frames; match the move's total frames (otherwise it's stretched)
  loop: false,
  keys: [                  // [frame, pose], linearly interpolated in between
    [0,  BF.POSES.stand],
    [8,  { ...BF.POSES.stand, torso: -95, upper_arm_R: 200, forearm_R: -40 }],
    [12, { ...BF.POSES.stand, torso: -70, upper_arm_R: 85, forearm_R: 0, rootX: 30 }],
    [30, BF.POSES.stand],
  ],
  meta: { ref: 'stand', strike: 'arm_R' },
},
```

- A pose maps bone names → angles (degrees). Bones: `pelvis torso neck head`, `upper_arm_R forearm_R hand_R`, `upper_arm_L forearm_L hand_L`, `thigh_R shin_R foot_R`, `thigh_L shin_L foot_L`. Special keys: `rootX` / `rootY` (shift the whole fighter, pixels), `yaw` (turn: 0 side-on facing forward, 180 facing back, 360 back around).
- Start from `BF.POSES.stand` (standing) or `BF.POSES.crouch` (crouching) and change things; don't start from an empty object. Bones you leave out return to their default angle.
- Limb angles are relative to the parent bone: `torso: -80` is roughly upright, more negative = leaning back; `upper_arm_R: 135` holds the arm in front. If unsure, borrow an existing clip (`anim`) first and tune it in Training.
- `meta.ref`: `'stand'` / `'crouch'` = the clip is a delta from the reference stance and is layered on the fighter's own stance; `'absolute'` = absolute full-body poses.
- `meta.strike`: the striking limb `'arm_R' | 'arm_L' | 'leg_R' | 'leg_L'`; on hitbox frames its tip is pulled into the hitbox (so roughly right is enough). Don't set `strike` on moves that turn the whole time.
- `meta.override: [bones…]`: these bones use the clip's values directly regardless of stance. `meta.trail: true`: draws afterimages while attacking.

## 6. The `BF` constant

| | |
|---|---|
| `BF.SUB` | 100 |
| `BF.FPS` | 60 |
| `BF.IN` | Button bitmasks: `UP DOWN LEFT RIGHT LP HP LK HK SP`, e.g. `api.self.inputs[0] & BF.IN.HP` |
| `BF.CHAR` | Fighter constants: `maxHp` 1000, `meterBar` 1000, `gravity`, `jumpVy`, `airHitVy` (default launch speed)… |
| `BF.MOTIONS` | The allowed motion inputs |
| `BF.MOVES` | Data of every built-in move (`BF.MOVES.sp_fireball`); use as a base: `{ ...BF.MOVES.sp_fireball, damage: 100 }` |
| `BF.POSES` | `{ stand, crouch }` reference poses |

All read-only; don't modify anything in them.

## 7. Examples

### Charge Cut: the longer you hold, the harder it hits (frame hook + variable)

```js
defineSkill({
  id: 'charge_cut', name: 'Charge Cut', desc: 'Hold heavy punch to charge, release to slash; longer charge, more damage',
  bind: { kind: 'command', dir: 4, button: 'HP' },
  move: { startup: 14, active: 4, recovery: 22, damage: 60, hitstun: 24, blockstun: 16, hitstop: 11, push: 800,
          hitboxes: [{ x: 20, y: 60, w: 110, h: 60 }], anim: 's_hp' },
  onStart(api) { api.vars.power = 0; },
  onFrame(api) {
    // Before the hitbox comes out, holding heavy punch charges in place (up to 60 frames)
    if (api.frame < 10 && (api.self.inputs[0] & BF.IN.HP) && api.vars.power < 60) {
      api.vars.power++;
      api.self.move.frame--;          // the frame doesn't advance = charging
    }
  },
  onHit(api, info) { api.damage(api.vars.power * 2); if (api.vars.power >= 60) api.launch(); },
});
```

### Passive: Last Stand (more meter at low health, recoil on getting hit)

```js
defineSkill({
  id: 'last_stand', name: 'Last Stand', kind: 'passive',
  desc: 'Below 30% health gain 60 meter per second; attackers lose 8 health when they hit you',
  requires: { stats: { end: 14 } },
  onTick(api) {
    if (api.state.phase !== 'fight') return;
    if (api.self.hp * 10 < api.build.maxHp * 3) api.addMeter(1);
  },
  onHurt(api, info) { if (info.damage > 0) api.damage(8); },
});
```

### Fan Shot: three spreading projectiles from one move (part moves)

```js
defineSkill({
  id: 'fan_shot', name: 'Fan Shot', desc: 'Spend half a bar to fire three spreading pellets',
  bind: { kind: 'motion', input: '214', button: 'P' },
  requires: { stats: { mag: 14 } },
  move: { startup: 14, active: 1, recovery: 28, damage: 0, hitboxes: [], cost: 500, magic: true, anim: 'sp_fireball' },
  parts: {
    pellet: { startup: 1, active: 1, recovery: 1, hitboxes: [], damage: 35, hitstun: 14, blockstun: 9, hitstop: 5, push: 300, magic: true,
              projectile: { frame: 0, x: 70, y: 95, w: 26, h: 26, vx: 800, life: 70, look: 'star', free: true } },
  },
  onFrame(api) {
    if (api.frame !== 14) return;
    for (const vy of [220, 0, -220]) api.shoot({ move: 'pellet', vy });
  },
});
```

## 8. Checklist before hand-off

1. Every `defineSkill` has `id` and `name`; moves have a way to perform them (`bind`, or `motion / command / followUp` in `move`); passives have no `move`.
2. `motion.input` is one of the 8 allowed; supers use `236236` / `214214`.
3. Hitboxes point forward (positive x) at a reachable height; striking moves have `active ≥ 1`, multi-hits a long enough `active`.
4. Hooks use only `api` and `BF`; randomness via `api.rand`; variables are numbers in `api.vars`.
5. Think about KO and round end before changing the other fighter's state: deal damage with `api.damage` (it handles KO); don't set `hp` to 0 directly.
6. Firing a projectile or calling `startMove` on every frame in `onFrame` floods the screen or locks the fighter; add a condition (a specific frame, a variable).
7. Have the player upload it and fight with it in Training (`play.html?mode=training`; `0` fills meter, `1` shows hitboxes), and check the Script skills panel for errors.

## Appendix: a minimal skill that uploads as is

Save this as `thunder_step.js` and upload it in Move Editor → Script skills → "Upload skill file (.js)". Everyone has it (`requires: {}`): in Training, press ↓↘→ + any kick.

```js
// Bone Fighter script skill example. When you're done editing, install it in
// Move Editor → Script skills → "Upload skill file (.js)" and try it in Training.
// Every field and api function is described in bonefighter-script-skill-template.md.
// One file may call defineSkill several times.
//
// This example: Thunder Step (236K): a forward-dashing palm strike. On hit it heals a little
// and fires a small spark forward.

defineSkill({
  id: 'thunder_step', // lowercase letters / digits / underscores; the in-game move id is sk_thunder_step
  name: 'Thunder Step',
  desc: 'Dashing palm. On hit: heal 30 HP and fire a small spark',

  // How it is performed: 236 + any kick
  bind: { kind: 'motion', input: '236', button: 'K' },

  // Unlock conditions: {} = everyone has it. Example: { tags: { wind: 1 }, stats: { agi: 14 } }
  requires: {},

  // Move data (MoveData). Frames count from 0; total frames = startup - 1 + active + recovery
  move: {
    startup: 9,
    active: 4,
    recovery: 20,
    damage: 70,
    hitstun: 20,
    blockstun: 12,
    hitstop: 9,
    push: 700,
    level: 'mid',
    hitboxes: [{ x: 20, y: 70, w: 80, h: 40 }], // x toward where you face, y up from the feet, pixels
    advance: { from: 3, to: 10, vx: 900 }, // dash forward on frames 3-10 (subpixels per frame, 100 = 1 pixel)
    anim: 'sp_clawrush', // borrow an existing animation clip; to make your own see "clip" in the template
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },

  // Part moves: can't be performed on their own, only used by the script (here: the spark's data)
  parts: {
    spark: {
      startup: 1, active: 1, recovery: 1, hitboxes: [],
      damage: 25, hitstun: 14, blockstun: 8, hitstop: 5, push: 300,
      projectile: { frame: 0, x: 60, y: 90, w: 30, h: 30, vx: 900, life: 50, look: 'orb', free: true },
    },
  },

  // Hooks: all optional
  onStart(api) {
    api.vars.sparked = 0; // api.vars: your own number variables, kept for the round
  },
  onFrame(api) {
    // api.frame = current frame of this move; api.dist() = horizontal distance to the opponent (pixels)
  },
  onHit(api, info) {
    // info.move is the id of the move that hit: the move itself or a part move (sk_thunder_step_spark)
    if (info.move !== api.move.id) return;
    api.heal(30);
    if (!api.vars.sparked) {
      api.vars.sparked = 1;
      api.shoot({ move: 'spark' });
    }
  },
  onBlock(api, info) {},
  onEnd(api) {},
});
```
