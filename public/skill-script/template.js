// Bone Fighter 脚本技能模板。改好后在「招式编辑器 → 脚本技能 → 上传技能文件」里装上，去训练场试。
// 全部字段和 api 函数见同目录的 SKILL.md。一个文件里可以调用好几次 defineSkill。
//
// 这个例子：雷步（236K）——往前突进一掌；打中回一点血，并且往前补一发小电球。

defineSkill({
  id: 'thunder_step', // 小写字母 / 数字 / 下划线；游戏里的招式 id 是 sk_thunder_step
  name: '雷步',
  desc: '突进掌。打中回 30 体力，再放一发小电球',

  // 出招方式：236 + 任意脚
  bind: { kind: 'motion', input: '236', button: 'K' },

  // 解锁条件：{} = 人人都有。例：{ tags: { wind: 1 }, stats: { agi: 14 } }
  requires: {},

  // 招式数据（MoveData）。帧从 0 数；总帧数 = startup - 1 + active + recovery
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
    hitboxes: [{ x: 20, y: 70, w: 80, h: 40 }], // x 朝面朝方向，y 从脚底向上，像素
    advance: { from: 3, to: 10, vx: 900 }, // 第 3~10 帧往前冲（子像素 / 帧，100 = 1 像素）
    anim: 'sp_clawrush', // 借一个现成的动作片段；想自己做动作见 SKILL.md 的 clip
    sound: { swing: 'whoosh_heavy', hit: 'hit_heavy' },
  },

  // 附属招式：自己出不了手，只给脚本用（这里是电球的数据）
  parts: {
    spark: {
      startup: 1, active: 1, recovery: 1, hitboxes: [],
      damage: 25, hitstun: 14, blockstun: 8, hitstop: 5, push: 300,
      projectile: { frame: 0, x: 60, y: 90, w: 30, h: 30, vx: 900, life: 50, look: 'orb', free: true },
    },
  },

  // 钩子：都可以不写
  onStart(api) {
    api.vars.sparked = 0; // api.vars：自己的数字变量，一回合内留着
  },
  onFrame(api) {
    // api.frame = 这一招到第几帧；api.dist() = 和对手的水平距离（像素）
  },
  onHit(api, info) {
    // info.move 是造成这一下的招式 id：招式本身，或者附属招式（sk_thunder_step_spark）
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
