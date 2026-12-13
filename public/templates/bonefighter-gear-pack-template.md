---
name: bonefighter-gear-pack
description: Make a whole set of gear for the browser fighting game Bone Fighter and package it as an importable "gear pack": draw each body part to the rig spec (bitmap or SVG, with a 45-degree view), set stats, tags, build and stance, write pack.json, bundle it into one file, and the player imports it in one go via Asset Workbench → "Import Gear Pack…". No game code changes, no game repository needed.
---

# Bone Fighter gear pack: make a full set of gear and import it

This is an instruction file for you (an AI agent) or for a human creator. Give it to an agent together with the player's idea or a reference image, and ask for a gear pack. It is the English version of the game's own agent skills (`gear-pack` and `gear-from-art`). The formats below are checked against the game's importer (`scripts/gear-pack-spec.mjs`), so anything not listed here does not exist.

Bone Fighter is a skeletal-animation 2D fighting game. The gear a fighter wears is **a set of small images pinned to bones**. A set has up to 7 pieces (head, torso, back, arms, hands, legs, feet). Each piece carries stats and tags, and the tags and stats decide which moves the fighter knows.

Your output is a **gear pack**: `pack.json` plus a few images. The player opens `assets.html` (the Asset Workbench) on the game site → "Import Gear Pack…", picks your file, checks the preview and clicks "Import". The set goes into their gear library and onto their fighter.

A complete, ready-to-import example is at the end of this file (Appendix). The same file is served by the game at `/templates/bonefighter-example.gearpack.json`. The game site also serves drawing aids under `/gear-pack/`:

| File | What it is |
|---|---|
| `/gear-pack/templates/<bone>.svg` | A template for each bone: canvas, body outline (grey-blue), pivot (cyan cross). Drawn 8× |
| `/gear-pack/slots.json` | Canvas size and pivot of every bone (same as the table in step 2, for programs) |
| `/gear-pack/moves.json` | Every built-in move (id → name, stance, kind, frame data, damage, input, flags). The names in it are Chinese; the English names of the useful ones are in the table in "Moves" below |

## Say what can't be done first

Tell the user before you start:

1. **It has to be separate parts, not one illustration.** One image per bone, in a fixed orientation (see the table). A full character picture cannot be pinned on.
2. **The body and face can be replaced, but they have to be drawn separately.** Gear is only an overlay on the body. To replace the fighter's own look (robot, beast-man, chibi, paper doll…), add a `face`, `skin` (body) and `hair` to the pack; see "Face, hair, body and expressions" below. Without them the fighter uses one of the three built-in builds (`standard`: a man with goggles and a mechanical arm; `lithe` and `agile`: two female builds). Limb proportions cannot change (the animations are made for a fixed skeleton); overall size and girth can, with `size` / `girth`.
3. **A weapon held in the hand is not part of a pack.** A weapon worn on the back can be drawn on the back piece; the image held in the hand during attacks has to be uploaded separately in the Asset Workbench (slot "Weapon").
4. **Everything is small.** The whole fighter is about 150 game pixels tall; a glove is 24×20. Fine detail disappears; silhouette and colors are what matter.

**Characters from existing works**: take only the color scheme, the silhouette and a few signature items, and invent and draw the names and details yourself. Don't use the original character's name, the title of the work, or its emblems. Characters the user created, or has rights to, are exempt.

## Steps

### 1. Plan the set

Write this down first (and put it in `note` in `pack.json`):

- Who this fighter is and how they fight (close-range strikes / kicks / mage / heavy armor…). This decides tags and stats (step 5).
- 5–8 colors: main, shadow, highlight, metal or accent, glow. **Use only these across the whole set**, with one outline thickness and one shading style, so it reads as a set.
- What each slot gets. Skip slots that don't need anything (bare arms → no arms piece); don't pad.

| Slot `slot` | What to draw | Bones `bone` |
|---|---|---|
| `head` | Hairstyle, hat, helmet, mask | `head` |
| `torso` | Shirt, breastplate; hem / belt / waistband | `torso`, optionally `pelvis` |
| `back` | Cape, backpack, wings, a weapon worn on the back | `back` |
| `arms` | Pauldrons, sleeves, bracers | `upper_arm_R`, optionally `forearm_R` |
| `hands` | Gloves, gauntlets, claws | `hand_R` |
| `legs` | Trousers, greaves, boot shafts | `thigh_R`, optionally `shin_R` |
| `feet` | Shoes, the foot part of boots | `foot_R` |

One piece of gear = one slot, made of images on 1–2 bones. Draw limbs on one side only (`_R`); the game mirrors them onto the other side and darkens them.

### 2. Draw each part on its canvas

Units are **game pixels**. Export bitmaps at **4×** (right-hand column); at least 3×, longest side at most 2048.

| Bone | Canvas | 4× | Pivot | How it sits, where the body is |
|---|---|---|---|---|
| `head` | 50×50 | 200×200 | (25, 38) | Upright, **facing right**. The skull is a circle centered (25, 26), radius 15. Hair / helmets cover the top and back of the head and leave the face (lower right) open |
| `torso` | 52×68 | 208×272 | (26, 56) | Upright, **chest facing right**. Shoulder line at y≈10 (40 wide), waist at y=56 (30 wide), then 12 px of hem below |
| `pelvis` | 40×26 | 160×104 | (20, 13) | Horizontal, front to the right. The body's hips are a block at x 3–37, y 0–18; a belt / hem covers it |
| `back` | 54×84 | 216×336 | (40, 22) | Pivot at the top right (nape of the neck); the spine runs 26 px down from it. Capes / packs hang **down and to the left**. Drawn behind the whole fighter |
| `upper_arm_R` | 38×32 | 152×128 | (9, 16) | Horizontal: left end is the shoulder, right end the elbow. The arm runs 27 px right from the pivot, 13 thick |
| `forearm_R` | 28×18 | 112×72 | (1, 9) | Left end is the elbow, right end the wrist. 25 long, 11 thick |
| `hand_R` | 24×20 | 96×80 | (4, 10) | Left end is the wrist, right end the knuckles. The fist is a circle centered (9, 10), radius 7 |
| `thigh_R` | 40×22 | 160×88 | (3, 11) | Left end is the hip, right end the knee. 40 long, 17 thick |
| `shin_R` | 44×20 | 176×80 | (4, 10) | Left end is the knee, right end the ankle. 40 long, 14 thick |
| `foot_R` | 30×22 | 120×88 | (8, 15) | Ankle at the top left, **toe pointing right**, sole in the bottom 4 px |

The **pivot** is the point of the image that sits on the joint. If you draw on the canvas and cover the body outline, the pivot is right; you don't have to compute it.

Rules:

- **Transparent background**, PNG or WebP (SVG works too; it is converted to a bitmap on import). JPG has no transparency; don't use it.
- **Export the whole canvas, don't crop.** The canvas size is how the part is positioned. The image's aspect ratio must match the canvas (within 2%) or the import is rejected.
- Gear must **cover** the grey-blue body outline; limb pieces may be 2–4 px thicker than the body. Don't draw outside the canvas.
- Use a dark outline (built-in gear uses near-black `#0b0a10`, about 6 px thick on a 4× image), or it blurs into the game's backgrounds.
- Signature details (chest emblem, gem, belt buckle) need at least 5×5 game pixels.
- Don't draw a person: no face, skin, or body parts other than fingers. No shadows or ground either.

**Drawing with an image model**: it won't hit the canvas exactly, so do it in two passes.

1. Generate one part per image. In the prompt say: a single item, no person, the orientation (the "How it sits" column), a flat background (removed later) or transparent background, outline thickness, shading style, and the colors from step 1. Reuse the same style paragraph word for word for every part; giving it the matching template image as a reference helps.
2. Cut the background out, scale, and paste onto the canvas. This scales a transparent image to cover a given body area and pastes it on a 4× canvas:

```python
from PIL import Image

def place(src, out, canvas, box, res=4):
    """canvas=(w, h) in game pixels; box=(x0, y0, x1, y1) the area this part should cover (game pixels)"""
    img = Image.open(src).convert("RGBA")
    img = img.crop(img.getbbox())                       # trim transparent edges
    w, h = (box[2] - box[0]) * res, (box[3] - box[1]) * res
    k = min(w / img.width, h / img.height)              # scale uniformly to fit the box
    img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
    page = Image.new("RGBA", (canvas[0] * res, canvas[1] * res), (0, 0, 0, 0))
    page.paste(img, (box[0] * res + (w - img.width) // 2, box[1] * res + (h - img.height) // 2), img)
    page.save(out)

place("glove_raw.png", "hand.png", (24, 20), (2, 1, 20, 19))   # glove: one size bigger than the fist (center 9,10 radius 7)
```

Reference `box` per bone: `hand_R` (2, 1, 20, 19); `forearm_R` (2, 2, 26, 16); `upper_arm_R` (4, 6, 36, 26); `thigh_R` (2, 1, 40, 21); `shin_R` (4, 2, 44, 18); `foot_R` (2, 7, 30, 21); a helmet on `head` (8, 8, 44, 40); `torso` (4, 8, 48, 66); `pelvis` (2, 0, 38, 20); a cape on `back` (4, 18, 44, 82). After pasting, overlay it on the template; if it is off, adjust `box`.

**Drawing SVG by code** (for agents that write vector art, e.g. from a reference image): set `width`, `height` and `viewBox` to the canvas size in game pixels (the importer reads the size from them and bakes vectors at 4×), for example:

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="20" viewBox="0 0 24 20"><rect x="2" y="2" width="17" height="16" rx="6" fill="#2f6fb5" stroke="#0b0a10" stroke-width="1.6"/><path d="M15 6 V14" fill="none" stroke="#ffd166" stroke-width="1.6" stroke-linecap="round"/></svg>
```

- Solid shapes with a dark outline (the outline is the game's style; don't skip it), `linearGradient` / `radialGradient` for shading, thin lines for trims and highlights, small bright circles for gems and lights.
- 3–8 shapes per image is enough: one main silhouette, one or two color blocks, a highlight, one or two accents. The canvas is tiny; more detail just blurs.
- Don't reuse a gradient id inside one SVG (different SVGs may share ids).
- No external images, fonts, `filter` or `foreignObject`.

### 3. Draw a 45-degree view of every part

The fighter normally stands **turned three-quarters toward the camera**, so the 45-degree image is the one seen most; the side view only shows while turning during attacks. A part without a 45-degree view still imports, but always uses the side view and looks flat.

- It is the same object seen from the front-side. **Canvas, pixel size and orientation are exactly the same as the side view** (both share one pivot; different sizes are rejected).
- Head / torso: things on the front (a mask, chest emblem, belt buckle) move from the right edge toward the middle-right and get wider; darken a strip on the far left.
- Hands: the knuckle side gets wider. Feet: the toe gets shorter and rounder.
- Tubular things on limbs: same outline; shift highlights and detail to one side and darken the other.
- Back: show a little of the lining or the side.

File names are free; `<bone>.png` and `<bone>_q.png` are suggested (e.g. `hand.png`, `hand_q.png`).

### 4. Write pack.json

```json
{
  "format": "bone-fighter-gear-pack",
  "id": "crimson_mage",
  "name": "Crimson Mage",
  "author": "Your name",
  "style": "Hand-drawn",
  "note": "A ranged fire mage: waves, pillars, fire mines.",
  "body": "lithe",
  "stance": "karate",
  "items": [
    {
      "slot": "hands",
      "name": "Crimson Mage Gloves",
      "stats": { "str": 0, "agi": 1, "end": 0, "wgt": 1, "mag": 4 },
      "tags": ["fire"],
      "parts": [{ "bone": "hand_R", "side": "hand.png", "quarter": "hand_q.png" }]
    },
    {
      "slot": "arms",
      "name": "Crimson Mage Pauldrons",
      "stats": { "str": 0, "agi": 0, "end": 2, "wgt": 2, "mag": 2 },
      "tags": ["cloth"],
      "parts": [
        { "bone": "upper_arm_R", "side": "upper_arm.png", "quarter": "upper_arm_q.png" },
        { "bone": "forearm_R", "side": "forearm.png", "quarter": "forearm_q.png" }
      ]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `format` | Always `bone-fighter-gear-pack` |
| `id` | Starts with a lowercase letter; lowercase letters, digits and underscores only; 2–24 characters. **Importing the same id again overwrites**; an id someone else already uploaded fails, so make it distinctive |
| `name` | Name of the set (up to 32 characters) |
| `author` `style` `note` | Optional. `style` is the style group in the asset library; `note` up to 400 characters |
| `body` | Optional suggested build: `standard` / `lithe` / `agile` |
| `size` `girth` | Optional frame, integer percentages (default 100). `size` 80–125 scales the whole fighter, **hitboxes included**: big fighters reach and throw farther but are bigger targets; small ones are hard to hit but short on reach. `girth` 80–130 changes only body width: wider fighters are easier to hit and take more space. Draw on the standard canvases as usual; the game scales / widens them |
| `portrait` | Optional file name of a **portrait**: a 3:4 upright image (900×1200 suggested) of the character, half or full body, facing right. Not tied to bones; draw it any way you like, backgrounds allowed. Character select and the victory screen use it instead of the small drawn head. On the stage the fighter is only 150 px tall, so this is where players see the detail |
| `stance` | Optional suggested stance: `karate` / `boxing` / `sword` (low swordsman guard) / `ninja` / `heavy` / `ironwaltz`. Stance changes how moves look and is part of some unlock rules |
| `items[].slot` | Slot; at most one piece per slot |
| `items[].name` | Piece name (up to 32 characters), "Set name + piece name" suggested |
| `items[].stats` | Stats, integers from -5 to 14: `str` strength, `agi` agility, `end` endurance, `wgt` weight, `mag` magic, `tech` tech (only for high-tech gear; the fighter's own is 0) |
| `items[].tags` | Tags, see step 5 (up to 12) |
| `items[].parts[].bone` | Bone; must belong to the slot (table in step 1). One part per bone |
| `parts[].side` / `quarter` | File names of the side view / 45-degree view (relative to pack.json) |

Optional part fields:

- `"sway": 0.8` (0–1): **soft things sway with the motion when you set this**: capes, long hair, ponytails, tails, scarves, ribbons. The direction the image reaches farthest from the pivot is the direction it hangs; the 20% nearest the pivot stays still and the rest bends more the farther out it is, so draw the fixed end next to the pivot. Don't set it on rigid things.
- `"hidesHair": true` (head): a hairstyle / helmet that covers the whole head; the fighter's own hair is not drawn. **Required for hairstyles and full helmets.**
- `"layer"`: `behind` (behind the whole fighter) / `under` (under the body) / `over` (on top of the body, the default) / `front` (in front of the whole fighter).
- `"offset": [x, y]`: nudge the position.
- `"size": [w, h]` and `"pivot": [x, y]`: for a non-standard canvas (4–400 game pixels), e.g. very large wings: `"size": [80, 80], "pivot": [60, 22]`.
- `"thrusters": [[x, y], ...]`: nozzle positions on a jetpack (up to 4).

### Small moving details (optional)

The camera is close and small details read. Two ways to bring them to life, both written on a part; their images use the same canvas, pivot and pixel size as the side view:

- **Animation** `"frames": ["flame2.png", "flame3.png"], "fps": 10`: frames looped after the side view (up to 7, not counting the side view itself; `fps` 1–30, default 8). Good for flames, breathing lights, turning gears, smoke, fluttering talismans, a blinking cyber-eye. **Change only the small moving bit**; keep everything else pixel-identical to the side view or the whole piece jitters. 2–3 frames are enough, with visible differences. Plays only in side view; the three-quarter view holds on the 45-degree image.
- **State images** `"faces": { "attack": "claw_open.png", "hurt": "wing_fold.png" }`: swapped in while the fighter attacks (`attack`), gets hit (`hurt`), is down (`down`) or wins (`win`). On the head this is the facial expression; other parts can use it too: claws opening on attack, a core lighting up, a blade springing out, wings folding when hit, a light going out.

Both can be combined: a state image wins; with no matching state, the animation plays. Don't put them on every part; pick the one or two most dramatic details in a set.

**Gear breaking**: gear gets broken in a fight. Head hits break the helmet; body hits break the breastplate / bracers / back / gloves; leg hits break greaves and boots. Blocking wears gear too (standing guard wears bracers, crouching guard wears greaves). Each piece's durability = `300 + weight × 30 + endurance × 25`; bracers and greaves × 1.5. **A broken piece keeps its stats, but the skills tied to that slot stop working for the rest of the match**: broken wings mean no double jump, a broken jetpack no jet jump, a broken back sword no sword skills, broken gauntlets / claws / boots lose the moves they unlock. So **don't make the piece that carries a signature skill too light**: wings with 1 weight are gone in a few hits; give weight or endurance to make it tough, at the cost of speed. The loadout panel on the import page shows each slot's durability; ★ marks slots tied to skills. **It breaks even if you write nothing**: the game chews cracks and chips into your image. For a nicer result, give a gear part two more images (same canvas, pivot and size as the side view; not allowed on face / hair / body):

- `"damaged": "chest_d1.png"`: damaged look: cracks, dents, a missing corner, flickering lights;
- `"broken": "chest_d2.png"`: broken look: smashed down to the frame, wiring / lining / skin showing. **Draw missing areas transparent** so the body shows through.

Do the most visible pieces first (breastplate, helmet) and let the game handle the rest.

### Moves, colors and bio for this character (optional)

Gear only "meets the requirements"; what makes the character feel like itself is **moves only this set has**. At the top level of pack.json:

```json
{
  "tagline": "Ranged fire mage",
  "blurb": "An academy-trained pyromancer who prefers to solve problems from half a screen away.",
  "colors": { "hair": "#c0392b", "neon": "#ff5a1f" },
  "victory": "cross",
  "stage": "forge",
  "moves": [
    { "id": "nova", "name": "Crimson Nova", "desc": "A slower, harder-hitting fireball",
      "like": "sp_fireball", "input": "214P", "pieces": 4, "stats": { "mag": 22 },
      "startup": 18, "damage": 130 }
  ]
}
```

| Field | Meaning |
|---|---|
| `tagline` / `blurb` | One-line role (30 characters) and bio (120 characters). While wearing this set, character select shows the pack name and these two |
| `colors` | Body colors: `hair`, `skin`, `gi` (top), `pants`, `neon` (lights; **attack arcs and afterimages use this color too**). 6-digit hex. With a full body (`skin`) drawn, only `neon` still shows |
| `victory` | Victory pose: `fist` raised fist / `cross` arms crossed / `bow` fist-in-palm bow / `flex` arm pump / `spin` spin and point at the sky |
| `stage` | Home stage: `wasteland` wasteland dusk / `neon` neon rain night / `snow` snowfield outpost / `forge` forge / `dawn` street at dawn |
| `moves` | Moves that come with this set, up to 6 |

**Moves aren't written from scratch; each is a modified built-in move.** `like` is the id of a built-in move; its animation, hitboxes, projectile and every value you don't write come from it. You write only what you change. Pick the move whose motion is closest (table below, or `/gear-pack/moves.json` for the full list).

| Move field | Meaning |
|---|---|
| `id` | Short name inside the pack: starts with a lowercase letter, lowercase letters and digits only, up to 8 characters. Pack id + move id must be at most 23 characters |
| `name` / `desc` | Move name (16 characters) / one-line description (60 characters) |
| `like` | Id of the built-in move it is based on |
| `input` | How it is performed, three forms: **motion** `"236P"` (↓↘→ + punch), `"214K"`, `"623P"`, `"421K"`, `"41236P"`, `"63214K"`, `"236236P"`, `"214214K"` (P = punch, K = kick; these are special moves); **direction + one button** `"6HP"`, `"3LK"`, `"4HK"`, `"1LP"` (6 forward, 3 down-forward, 4 back, 1 down-back; buttons LP / HP / LK / HK); **replace a normal** `"stand.HP"`, `"crouch.LK"`, `"air.HK"`. No duplicates in a pack, and avoid clashing with moves the set already unlocks (the import page lists them all) |
| `pieces` | How many pieces of this set must be worn to get the move (face / hair / body don't count), default 3, at most the number of gear pieces in the pack. **This is the set bonus**: small moves 2–3 pieces, signature moves 5–7; players who mix in other gear lose the later moves |
| `stats` | Optional stat thresholds on the whole build, e.g. `{ "str": 18 }`, `{ "mag": 22 }` (integers 0–99) |
| `startup` `active` `recovery` | Startup / active / recovery frames (1–40 / 1–30 / 2–60). 60 frames = 1 second |
| `damage` | Damage 1–300. Built-in light attacks 30–45, heavy 80–100, specials 80–140, supers around 250 |
| `hitstun` `blockstun` `hitstop` `push` | Hitstun / blockstun (0–60) / hitstop (0–20) / pushback (0–2000) |
| `level` | Where it hits: `high` (can't be blocked crouching; air moves are usually this) / `mid` (blockable standing or crouching) / `low` (can't be blocked standing) |
| `hitboxes` | 1–3 boxes `{ "x": 40, "y": 60, "w": 70, "h": 40 }` (integers, pixels, at least 4×4): x forward from the body center, y up from the feet. Usually leave it alone |
| `knockdown` / `launch` | Knock down / launch on hit (true / false) |
| `super` | 1 or 2: the move is a **super** costing that many meter bars. Motion inputs only. Required when basing on a super (`su_*`), otherwise it becomes a normal special |

Rules: a motion or direction + button move can't be based on an air move; a `stand.` / `crouch.` / `air.` replacement should use a base of the same stance (otherwise you get a warning that the animation may not match).

Balance: **every gain has a cost.** Hitting harder than the base means slower (add a few frames of startup / recovery) or a higher bar (`pieces`, `stats`); faster means lighter. Non-super specials above 160 damage get a warning. Moves add to the power score (special 40, super 70 per bar, direction-button move 20), and a character with 6 moves won't fit low-power rooms. Magic moves (flag `magic` below) scale with magic, not strength.

Built-in moves you can base on (`like`). Frames are startup/active/recovery. `air` moves can only be used for `air.*` replacements. Normals for replacements: `s_lp s_hp s_lk s_hk` (standing), `c_lp c_hp c_lk c_hk` (crouching), `j_lp j_hp j_lk j_hk` (air), plus stance variants such as `s_hp_boxing`, `c_hk_ninja`, `j_hk_heavy` (see moves.json).

| `like` | English name | Kind | Stance | Frames | Damage | Built-in input | Flags |
|---|---|---|---|---|---|---|---|
| `cmd_elbow` | Elbow | command | stand | 6/3/13 | 40 | 6LP |  |
| `cmd_stepkick` | Step Kick | command | stand | 9/3/16 | 55 | 6LK |  |
| `cmd_palm` | Burst Palm | command | stand | 11/3/18 | 65 | 6HP |  |
| `cmd_overhead` | Hammer (Overhead) | command | stand | 20/3/14 | 70 | 6HP | armor |
| `cmd_shoulder` | Iron Shoulder | command | stand | 14/5/16 | 95 | 6HK | armor |
| `cmd_slide` | Slide | command | crouch | 8/10/18 | 70 | 3HK | knockdown |
| `dg_sidestep` | Sway | command | stand | 1/14/8 | 0 | 4LK | evade |
| `dg_roll` | Roll | command | crouch | 1/18/10 | 0 | 6LK | evade |
| `dg_afterimage` | Afterimage Step | command | crouch | 1/14/8 | 0 | 3LK | evade |
| `dg_blink` | Blink | command | stand | 1/12/12 | 0 | 3LK | evade |
| `dg_blink_back` | Blink: Retreat | command | stand | 1/12/14 | 0 | 1LK | evade |
| `sp_fireball` | Hadou Wave | special | stand | 12/1/30 | 60 | 236P | magic, projectile |
| `sp_uppercut` | Rising Dragon | special | stand | 4/10/26 | 120 | 623P | launch |
| `sp_spinkick` | Whirlwind Kick | special | stand | 8/14/14 | 90 | 214K | knockdown |
| `sp_dropkick` | Flying Dropkick | special | stand | 13/6/26 | 130 | 623K | knockdown |
| `sp_handspin` | Handstand Spin | special | crouch | 9/10/20 | 80 | 236K | knockdown |
| `sp_clawrush` | Combo Punch I | special | stand | 9/6/20 | 75 | 236K |  |
| `sp_wheelrush` | Wheel Rush | special | stand | 7/8/18 | 70 | 41236K |  |
| `sp_flipblade` | Ground Blade Flip | special | stand | 6/8/24 | 105 | 623K | launch |
| `sp_flamepillar` | Flame Pillar | special | stand | 19/7/19 | 80 | 214P | magic, launch |
| `sp_firemine` | Fire Mine | special | stand | 14/1/20 | 70 | 214K | magic, projectile, launch |
| `sp_flamegrab` | Flame Bind | special | stand | 13/3/30 | 140 | 63214P | magic, launch, grab |
| `sp_shield` | Magic Shield | special | stand | 10/1/16 | 0 | 421P |  |
| `sp_shuriken` | Shuriken | special | stand | 8/1/20 | 40 | 214P | projectile |
| `sp_substitute` | Substitution | special | stand | 2/1/59 | 0 | 421K | evade |
| `sp_shoulder_cannon` | Shoulder Cannon | special | stand | 14/1/26 | 45 | 236P | projectile |
| `sp_overload` | Overload | special | stand | 12/1/14 | 0 | 214P |  |
| `sp_suplex` | Suplex | special | stand | 6/3/36 | 190 | 63214P | knockdown, grab |
| `pr_deflect` | Deflect | special | stand | 2/12/20 | 0 | 421K | parry |
| `pr_readpalm` | Reading Palm | special | stand | 2/10/18 | 0 | 4HP | parry |
| `gc_repel` | Parry | special | stand | 4/4/24 | 60 | 6HP | knockdown, weapon |
| `sp_parry` | Iron Wall | special | stand | 2/16/18 | 0 | 421P | weapon, parry |
| `sp_sword_rise` | Demonbane Ascension | special | stand | 7/10/34 | 130 | 623P | launch, weapon |
| `sp_wave_sword` | Wave Sword | special | stand | 20/1/30 | 110 | 236P | projectile, knockdown, weapon |
| `sp_sword_thrust` | Stigmata Thrust | special | stand | 14/6/24 | 120 | 214P | knockdown, weapon |
| `sp_blade_reflect` | Blade Reflect | special | stand | 8/52/26 | 60 | 41236P | knockdown, weapon |
| `sp_shield_charge` | Shield Charge | special | stand | 8/50/20 | 90 | 41236K | launch, weapon |
| `sp_wentian` | Heaven Piercer | special | stand | 7/5/28 | 130 | 623P | launch, weapon |
| `sp_heeldrop` | Thunder Heel | special | air | 5/40/4 | 80 | 214K | knockdown |
| `sp_spinball` | Air Blade Spin | special | air | 6/60/4 | 52 | 623K | knockdown |
| `sp_suppress` | Suppression | special | air | 6/40/4 | 80 | 214P | weapon |
| `sp_shuriken_air` | Air Shuriken | special | air | 6/1/14 | 35 | 214P | projectile |
| `sp_flamebullet` | Flame Bullet | special | air | 7/1/16 | 70 | 236P | magic, projectile |
| `sp_backkick` | Turnback Kick | special | air | 6/8/8 | 70 | 421K |  |
| `sp_backstab` | Backstab | command | air | 6/6/8 | 60 | 4LP |  |
| `sp_divekick` | Hawk Dive Kick | special | air | 6/40/4 | 70 | 236K |  |
| `sp_pounce` | Pounce Strike | special | air | 7/40/6 | 30 | 63214K |  |
| `su_burst` | Burst Fist | super | stand | 5/14/26 | 110 | 236236P | knockdown |
| `su_inferno` | Flame Dragon: Worldender | super | stand | 4/12/34 | 170 | 236236P | launch |
| `su_ultimate` | Annihilation: Zenith | super | stand | 3/16/36 | 195 | 236236P | launch |
| `su_thousand` | Thousand Blade Dance | super | stand | 4/14/30 | 125 | 236236K | launch |
| `su_clawstorm` | Thousand Blade Skyrend | super | stand | 5/10/30 | 150 | 236236K | knockdown |
| `su_shuriken` | Fuma Shuriken | super | stand | 10/1/32 | 110 | 214214P | projectile, knockdown |
| `su_clone` | Shadow Clone | super | stand | 8/1/18 | 0 | 236236P |  |
| `su_phase` | Phase Throw | super | stand | 4/4/30 | 150 | 214214K | grab |
| `su_bloodkill` | Blood Kill | super | stand | 10/14/34 | 120 | 214214K | knockdown, grab |
| `su_grave` | Mountain Breaker | super | stand | 4/4/40 | 330 | 214214P | knockdown, grab |
| `su_flare` | Flame Dragon Wave | super | stand | 9/1/28 | 112 | 214214K | magic, projectile, knockdown |
| `su_quake` | Iron Avalanche | super | stand | 6/6/34 | 290 | 214214K | knockdown |
| `su_skyfall` | Skyfall Slam | super | stand | 8/3/40 | 320 | 63214K | knockdown, grab |
| `su_oath` | Oath Awakening | super | stand | 16/1/16 | 0 | 236236K | weapon |
| `su_meteor` | Meteor Fall | super | air | 6/40/6 | 230 | 236236K | knockdown |

### Face, hair, body and expressions (optional)

Besides the 7 gear slots, `items` can hold three **cosmetic-only** pieces (no stats or tags; if written they are ignored with a warning). Players can mix them with other characters' pieces and with any build:

| `slot` | What it is | Bones |
|---|---|---|
| `face` | The head itself (with a bit of neck), optionally with expression images. Differences of gender and age go here | `head` |
| `skin` (body) | The body below the neck. Every bone you give an image for is drawn with that image instead of the built-in body; the rest stays as is | `head` `torso` `pelvis` `upper_arm_R` `forearm_R` `hand_R` `thigh_R` `shin_R` `foot_R` |
| `hair` | Hair pinned to the head, replacing the fighter's own hair. Not drawn when the player wears a full helmet (`hidesHair`) | `head` |

- Canvas, orientation and pivot are **exactly the same** as gear on the same bone (table in step 2), so gear still sits on top. Draw "that bare body section": the head includes the face and a bit of neck; the top of the torso includes a bit of neck (with a torso image, the built-in neck isn't drawn).
- **Always draw the body at standard proportions** (follow the template's body outline; don't make it thinner or thicker). In game, the body is slimmed for the chosen build (female builds have thinner limbs and a narrower waist) and widened by girth, just like gear, so one body works for every build; drawing it thin yourself gets it slimmed twice.
- Thigh and shin bones are 40 px long, longer than the gear canvases: for a body thigh write `"size": [50, 24], "pivot": [6, 12]`, for a shin `"size": [50, 20], "pivot": [5, 10]`; fill the whole length with rounded ends so joints don't gap when they bend.
- Draw limbs on the front side only (`_R`); the far side reuses the image darkened.
- Replace the whole look when you can: a face without a body puts a new head on the built-in body, and the styles rarely match.
- For hair bigger than the head canvas (long hair, ponytail, animal ears) give the part `"size": [w, h]` and `"pivot": [x, y]`: the pivot is the base of the neck, which is (25, 38) on the standard head canvas. One part per bone, so front and back hair go in one image; long hair that hangs behind and should be hidden by the body is better made as a "back" gear piece (its layer defaults to behind the whole fighter).
- **Expression images**: a head part (a face, or a mask on head gear) can carry extra images that swap in automatically in that state:

```json
{ "bone": "head", "side": "skin_head.png", "quarter": "skin_head_q.png",
  "faces": { "attack": "skin_head_attack.png", "hurt": "skin_head_hurt.png", "down": "skin_head_down.png", "win": "skin_head_win.png" } }
```

  `attack` while attacking, `hurt` when hit / grabbed, `down` when knocked down / defeated, `win` in the victory pose. Each is **the same size** and orientation as the side view, the whole head redrawn (not just the features). Give any subset; missing states use the normal image. Expression images are used for both side and 45-degree views.

```json
{ "slot": "hair", "name": "Spiky Hair", "parts": [{ "bone": "head", "side": "hair.png", "quarter": "hair_q.png" }] },
{ "slot": "face", "name": "Wooden Face", "parts": [
  { "bone": "head", "side": "skin_head.png", "quarter": "skin_head_q.png", "faces": { "hurt": "skin_head_hurt.png" } }
] },
{ "slot": "skin", "name": "Wooden Mannequin", "parts": [
  { "bone": "torso", "side": "skin_torso.png", "quarter": "skin_torso_q.png" },
  { "bone": "upper_arm_R", "side": "skin_upper_arm.png", "quarter": "skin_upper_arm_q.png" }
] }
```

A larger sample with a face (four expressions), hair, a full body (a wooden mannequin) and a portrait is served at `/gear-pack/example.gearpack.json` (its texts are Chinese; the structure is the same). The portrait goes with the face.

### 5. Stats and tags

The fighter starts with 10 each in strength, agility, endurance, weight and magic. All gear stats are added, plus the build modifier (`lithe`: str -4, agi +5, end -1, weight -2; `agile`: str -2, agi +3, weight -1) and the frame modifier (`size` per +10%: str +1, agi -1, and per +5%: weight +1; `girth` per +5%: end +1, weight +1, and per +10%: agi -1; going smaller / thinner reverses it). A giant could be `"size": 120, "girth": 115`; a small assassin `"size": 85, "girth": 90`.

| Stat | Effect |
|---|---|
| Strength `str` | Damage, meter gain |
| Agility `agi` | Movement, jumping, recovery speed |
| Endurance `end` | Health |
| Magic `mag` | Damage of magic moves; many magic moves have a magic threshold |
| Tech `tech` | No numeric effect; a threshold for tech skills (Tech Roll needs 5 plus shoes tagged `tech`) |
| Weight `wgt` | Heavier is slower and jumps lower but is harder to launch. **A total above 50 slows a lot**; keep it under 40 usually |

**Per piece, positive str + agi + end + mag should total 6 or less, 10 at most**; the stronger it is, the more it should cost in weight or negative agility; every piece has at least 1 weight.

**Stats also color the outline**: in game each gear piece gets a glow around its outline, colored by its main stat: strength red, agility cyan, endurance gold, magic purple (the largest positive stat; ties go str > agi > end > mag; no positive stat, no glow). To tint the whole fighter one color, make that the main stat of most pieces; for alternating colors, vary the main stats. Cosmetics (face / hair / body) get no outline.

| Archetype | How to assign |
|---|---|
| Nimble / assassin | agi +2–5, weight 1–3 |
| Mage | mag +2–5 (a total of 28+ unlocks all the magic moves), str / agi 0 or negative, weight 1–3 |
| Power | str +3–6, often agi -1 |
| Heavy armor / tank | end +5–10, agi -1 to -2, weight 6–12 |

**Tags decide the moves.** Only these do anything (anything else is just a label):

- Theme tags counted by number of pieces: `fire` (2 pieces: Hadou Wave; with gauntlets and strength the Flame Dragon line; with magic Flame Pillar, Fire Mine, Flame Bind, Flame Bullet), `wind` (Sway, Backstab, Substitution, Shadow Clone…), `cloth` (2 pieces + agi 15: Roll), `heavy` (Suplex, Iron Shoulder, Super Armor, Mountain Breaker), `metal`, `blood` (Lifesteal), `tech` (an extra one-button skill slot), `thunder` (5 pieces: the Thunder Mantle super, faster movement and thunder damage on hits), `cyborg`, `leather`, `hunyuan` (the Hunyuan Tai Chi set's name; unlocks nothing by itself).
- Form tags that depend on the slot: on hands `fist` gauntlets (Rising Dragon, Deflect), `claw` (the Combo Punch line), `palm`; on feet `kick` (Whirlwind Kick, Flying Dropkick, Hawk Dive Kick), `wheel`; on the back `wings` (Double Jump), `jet` (Jet Jump); `blade`; `shield`; on arms / hands `gun` (Shoulder Cannon, Wrist Cannon; needs `heavy`).

Decide what the character should be able to do, then pick: a fire user gets `fire` on 2+ pieces; a kicker gets `kick` on the feet and agility of 15+; a mage stacks magic. **The import page lists the moves the set actually unlocks**; trust it and come back to adjust.

**Power score**: the import page also computes a power score for the set (health + attack + speed + moves; a bare standard fighter is 1000, the nine built-in sets are 1600–2050). Online rooms can cap power (1500 / 1700 / 1900 / 2100), so don't just stack: to be playable everywhere stay under 1900; when making characters from a story, use the score to show who is stronger, but keep everyone under 2100. The score comes mostly from unlocked moves (special 40, super 70, passive 30…) and the health, damage and speed derived from stats.

### 6. Check

With the game repository: `node scripts/gear-pack.mjs check <pack folder>` (`✗` must be fixed, `!` is a warning). Without it, go through this list:

1. `pack.json` is valid JSON with `format`, `id`, `name`; at most one piece per slot; each `bone` belongs to its slot.
2. Every image exists, has a transparent background, has the canvas's aspect ratio, and bitmaps are at least 3×; a part's side and 45-degree images have exactly the same pixel size (and so do its `faces`, `frames`, `damaged`, `broken`).
3. Orientation: head and torso face right, limbs have the body-side joint at the left end, toes point right, things on the back hang down-left.
4. Hairstyles / full helmets have `hidesHair`.
5. Stats are integers from -5 to 14, total weight at most 50, tags are from the list in step 5.
6. No names or emblems from existing works.

### 7. Bundle into one file

The player can import any of these:

- **zip**: `pack.json` and the images in one zip (inside one folder is fine).
- **A single JSON**: images embedded under `"files"` as base64 data URLs (`data:image/png;base64,…`, `image/webp`, `image/svg+xml`). Name it `<id>.gearpack.json`. With the repository: `node scripts/gear-pack.mjs bundle <folder>`. Without it:

```python
import base64, json, pathlib
d = pathlib.Path("crimson_mage")
pack = json.loads((d / "pack.json").read_text(encoding="utf-8"))
mime = {".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml"}
pack["files"] = {f.name: f"data:{mime[f.suffix]};base64,{base64.b64encode(f.read_bytes()).decode()}"
                 for f in d.iterdir() if f.suffix in mime}
pathlib.Path("crimson_mage.gearpack.json").write_text(json.dumps(pack, ensure_ascii=False), encoding="utf-8")
```

- **The folder as is**: the player picks "Choose folder…" when importing.

### 8. Import and review

The player (or you, if you can drive a browser):

1. Open `assets.html` on the game site, click "Import Gear Pack…" at the top right (or open `assets.html#import` directly) and pick the file. (The Gear Editor's "Import JSON" recognizes a gear pack and sends you here.)
2. The page **puts the set on a fighter**: drag "Turn" to see side, 45-degree and back views, and switch animations to look for misplaced parts. On the right it lists each piece, the total stats, **the unlocked moves**, problems (`✗`; any of them blocks the import) and warnings (`!`).
3. If everything is fine, click "Import". Signed in: images go to the online asset library and the gear to the account, so online opponents see it too. Not signed in: stored in this browser. By default it is also put on 1P.
4. Go to Training (`play.html?mode=training`) and actually fight with it.

If a position is slightly off: fix the image, or add `"offset": [x, y]` to the part; **re-importing the same id overwrites**. Or open the asset in the Asset Workbench after importing (named `pk_<pack id>_<bone>`) and drag it into place.

## Hand-off

Tell the user:

- Where the file is and how to import it (`assets.html` → "Import Gear Pack…").
- The idea behind the set: how it fights, suggested build and stance, total stats, which moves it should unlock.
- What was left out and why (handheld weapon not in packs; which slots are empty; which details were too small).
- Any `!` warnings left after checking.

## Appendix: a minimal pack that imports as is

Three pieces of gear (head, hands, feet) drawn as a few colored blocks in SVG, plus one pack move. Save the JSON below as `example_rookie.gearpack.json` and import it with "Import Gear Pack…" (the import page notes the four slots it leaves empty; that is expected). It is also served at `/templates/bonefighter-example.gearpack.json`. The images are base64 SVGs; decode one to see the drawing style (the `hand.svg` example in step 2 is the decoded `hand.svg`).

```json
{
  "format": "bone-fighter-gear-pack",
  "id": "example_rookie",
  "name": "Example Rookie",
  "author": "Bone Fighter",
  "style": "Example",
  "note": "A minimal sample that shows the format: three pieces of gear (head, hands, feet), each just a few blocks of color, plus one pack move. Replace the art and numbers with your own.",
  "body": "standard",
  "stance": "karate",
  "tagline": "Fresh out of the dojo",
  "blurb": "A rookie in training gear. Knows one home-made move, the Rookie Dropkick; everything else is fundamentals.",
  "colors": {
    "neon": "#9d7bff"
  },
  "victory": "bow",
  "stage": "dawn",
  "moves": [
    {
      "id": "kick",
      "name": "Rookie Dropkick",
      "desc": "A lighter, faster Flying Dropkick",
      "like": "sp_dropkick",
      "input": "41236K",
      "pieces": 3,
      "stats": {
        "agi": 12
      },
      "startup": 11,
      "damage": 100
    }
  ],
  "items": [
    {
      "slot": "head",
      "name": "Rookie Headband Cap",
      "stats": {
        "str": 0,
        "agi": 2,
        "end": 1,
        "wgt": 1
      },
      "tags": [
        "cloth"
      ],
      "parts": [
        {
          "bone": "head",
          "side": "head.svg",
          "quarter": "head_q.svg",
          "hidesHair": true
        }
      ]
    },
    {
      "slot": "hands",
      "name": "Rookie Gloves",
      "stats": {
        "str": 2,
        "agi": 1,
        "end": 0,
        "wgt": 1
      },
      "tags": [
        "fist"
      ],
      "parts": [
        {
          "bone": "hand_R",
          "side": "hand.svg",
          "quarter": "hand_q.svg"
        }
      ]
    },
    {
      "slot": "feet",
      "name": "Rookie Shoes",
      "stats": {
        "str": 0,
        "agi": 2,
        "end": 0,
        "wgt": 1
      },
      "tags": [
        "kick"
      ],
      "parts": [
        {
          "bone": "foot_R",
          "side": "foot.svg",
          "quarter": "foot_q.svg"
        }
      ]
    }
  ],
  "files": {
    "head.svg": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MCIgaGVpZ2h0PSI1MCIgdmlld0JveD0iMCAwIDUwIDUwIj48cGF0aCBkPSJNOSAyNyBBMTYgMTYgMCAwIDEgNDEgMjcgWiIgZmlsbD0iIzJmNmZiNSIgc3Ryb2tlPSIjMGIwYTEwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik0zOCAyMyBMNDggMjcgTDM4IDI4IFoiIGZpbGw9IiMxZDQ1NzMiIHN0cm9rZT0iIzBiMGExMCIgc3Ryb2tlLXdpZHRoPSIxLjYiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48L3N2Zz4K",
    "head_q.svg": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MCIgaGVpZ2h0PSI1MCIgdmlld0JveD0iMCAwIDUwIDUwIj48cGF0aCBkPSJNOSAyNyBBMTYgMTYgMCAwIDEgNDEgMjcgWiIgZmlsbD0iIzJmNmZiNSIgc3Ryb2tlPSIjMGIwYTEwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik0zMCAyMyBMNDYgMjYgTDQ2IDI5IEwzMCAyOCBaIiBmaWxsPSIjMWQ0NTczIiBzdHJva2U9IiMwYjBhMTAiIHN0cm9rZS13aWR0aD0iMS42IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+PHBhdGggZD0iTTkgMjcgQTE2IDE2IDAgMCAxIDE2IDE0IEwxNiAyNyBaIiBmaWxsPSIjMDAwIiBvcGFjaXR5PSIwLjI1Ii8+PC9zdmc+Cg==",
    "hand.svg": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyMCIgdmlld0JveD0iMCAwIDI0IDIwIj48cmVjdCB4PSIyIiB5PSIyIiB3aWR0aD0iMTciIGhlaWdodD0iMTYiIHJ4PSI2IiBmaWxsPSIjMmY2ZmI1IiBzdHJva2U9IiMwYjBhMTAiIHN0cm9rZS13aWR0aD0iMS42Ii8+PHBhdGggZD0iTTE1IDYgVjE0IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmQxNjYiIHN0cm9rZS13aWR0aD0iMS42IiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48L3N2Zz4K",
    "hand_q.svg": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyMCIgdmlld0JveD0iMCAwIDI0IDIwIj48cmVjdCB4PSIyIiB5PSIyIiB3aWR0aD0iMTciIGhlaWdodD0iMTYiIHJ4PSI2IiBmaWxsPSIjMmY2ZmI1IiBzdHJva2U9IiMwYjBhMTAiIHN0cm9rZS13aWR0aD0iMS42Ii8+PHJlY3QgeD0iMTMiIHk9IjQiIHdpZHRoPSI2IiBoZWlnaHQ9IjEyIiByeD0iMi41IiBmaWxsPSIjZmZkMTY2IiBzdHJva2U9IiMwYjBhMTAiIHN0cm9rZS13aWR0aD0iMS42Ii8+PHBhdGggZD0iTTMgMTMgSDE2IFYxNyBIMyBaIiBmaWxsPSIjMDAwIiBvcGFjaXR5PSIwLjI1Ii8+PC9zdmc+Cg==",
    "foot.svg": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMCIgaGVpZ2h0PSIyMiIgdmlld0JveD0iMCAwIDMwIDIyIj48cGF0aCBkPSJNMyA4IEwxNCA4IEwyNiAxMy41IFEzMCAxNyAyOCAyMC41IEwzIDIwLjUgWiIgZmlsbD0iIzFkNDU3MyIgc3Ryb2tlPSIjMGIwYTEwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik01IDE4IEgyNyIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZkMTY2IiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PC9zdmc+Cg==",
    "foot_q.svg": "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMCIgaGVpZ2h0PSIyMiIgdmlld0JveD0iMCAwIDMwIDIyIj48cGF0aCBkPSJNMyA4IEwxNCA4IEwyNiAxMy41IFEzMCAxNyAyOCAyMC41IEwzIDIwLjUgWiIgZmlsbD0iIzFkNDU3MyIgc3Ryb2tlPSIjMGIwYTEwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjxwYXRoIGQ9Ik0xOSAxMiBMMjYgMTQgUTI5IDE3IDI3IDIwIEwxOSAyMCBaIiBmaWxsPSIjMmY2ZmI1IiBzdHJva2U9IiMwYjBhMTAiIHN0cm9rZS13aWR0aD0iMS42IiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+PHBhdGggZD0iTTUgMTggSDE4IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmQxNjYiIHN0cm9rZS13aWR0aD0iMS42IiBzdHJva2UtbGluZWNhcD0icm91bmQiLz48L3N2Zz4K"
  }
}
```
