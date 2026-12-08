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
