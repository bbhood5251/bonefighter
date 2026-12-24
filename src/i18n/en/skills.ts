// 内置技能规则的英文（按规则 id）。src/data/skills.ts 里用 localize() 套上；新增内置规则时这里也加一条。
// notation 只在带中文的时候才写（纯小键盘记法如 236P 不用翻）。衍生技的 notation 里嵌着前一招的英文名，
// 要和 i18n/en/moves.ts 里的名字一致，格式是「After <招式> hits <按键>」（skillText.formatNotation 会把最后的按键换成 + P / + K）。

export const EN_SKILLS: Record<string, { name?: string; desc?: string; notation?: string }> = {
  shoulder_cannon: {
    name: 'Shoulder Cannon',
    desc: 'The shoulder rack fires two small missiles that angle slightly downward, so they hit crouching opponents too. Like the Hadou Wave, only one volley at a time',
  },
  overload: {
    name: 'Overload',
    desc: 'Costs one meter bar: the power armor servos run flat out for 20 seconds and you move as if you weighed half as much. The heavier you are, the bigger the boost. Your weight itself is unchanged, so jumping and how far you get knocked stay the same. When it runs out, a self-repair restores 20% durability to every piece of gear (broken pieces come back too)',
  },
  skyfall: {
    name: 'Skyfall Slam',
    desc: 'Jet-powered upgrade of Mountain Breaker. Throw super (1 meter bar, invulnerable start, cannot be teched): grab the opponent and fire every thruster, spinning round and round as you rocket skyward, then hurl them forward from the top. Each extra jet per jump (jump pack + jet greaves) adds 20% damage (with a single jet it matches Mountain Breaker)',
  },
  jet_jump_legs: {
    name: 'Leg Jets',
    notation: 'Air ↑ / →→ / ←←',
    desc: 'The thruster pods on your legs can also Jet Jump (same inputs). Stacks with a jet back item: two jets per jump',
  },
  air_tech: {
    name: 'Tech Roll',
    notation: 'Press any attack button before landing after being knocked down',
    desc: 'After being launched or knocked down, press any attack button before you land: you roll and get straight back up instead of lying down (fully invulnerable during the roll, with the usual wake-up invulnerability after)',
  },
  wrist_cannon: {
    name: 'Wrist Cannon',
    desc: 'Your standing heavy punch becomes the Wrist Cannon Straight: a stepping rear straight while the gauntlet blasts a gust of fist wind one body length further. Two hits (the gust is an extra projectile that does not use up your projectile slot)',
  },
  fireball: {
    name: 'Hadou Wave',
    desc: 'Projectile. Only one can be on screen at a time',
  },
  sword_rise: {
    name: 'Demonbane Ascension',
    desc: 'Draws the greatsword from your back and swings it in a huge arc, covering everything from in front of you to overhead. Launches on hit. Brief startup invincibility and very long recovery: whiff it and eat a full combo',
  },
  uppercut: {
    name: 'Rising Dragon',
    desc: 'Invincible-on-startup anti-air. Launches on hit',
  },
  firemine: {
    name: 'Fire Mine',
    desc: 'Plants a mine on the ground in front of you. If the opponent steps on it within 5 seconds they get blown sky-high (low; jumping over it is safe). Doesn\'t count against your Hadou Wave limit; only one mine at a time',
  },
  spinkick: {
    name: 'Whirlwind Kick',
    desc: 'Spins forward while kicking. Knocks down on hit; can be ducked',
  },
  flipblade: {
    name: 'Ground Blade Flip',
    desc: 'Backflip while the bladed foot sweeps from low in front up over your head: a strong anti-air, briefly invincible on startup, launches on hit. Very punishable on block or whiff',
  },
  dropkick: {
    name: 'Flying Dropkick',
    desc: 'Running leap into a two-footed dropkick: long range, high damage, knockdown. You have to get back up after landing, so it\'s very punishable on block or whiff',
  },
  handspin: {
    name: 'Handstand Spin',
    desc: 'Plant one hand and sweep the floor with two spinning kicks: low, hits in front and behind, knocks down. Very punishable on block',
  },
  tongbi: {
    name: 'Through-Arm Cleave',
    desc: 'Anti-air: sink low, then whirl the lead arm a full circle back and over the head and cleave down in front, leaving a crescent of light. Invincible on startup and launches on hit; long recovery if blocked or whiffed',
  },
  leifu: {
    name: 'Thunder Mantle',
    desc: 'Super (1 bar): sink, gather your breath and lift both palms as lightning crackles over you. For 30 s you move 10% faster and hits carry thunder for +10% damage. Invincible on startup, does not attack; casting again refreshes the 30 s',
  },
  boss_aura: {
    name: 'Grandmaster Aura',
    notation: 'Passive',
    desc: 'Boss only: health x1.5, damage +30%. Needs four pieces of boss gear',
  },
  huajin: {
    name: 'Yielding Push Hands',
    desc: 'Sink into a half squat and circle the hands (about 0.7 s), absorbing one strike or projectile; the moment it absorbs, both palms push out a qi wave in return (+30% damage). With nothing absorbed it pushes when the circle ends. You cannot step while circling, and the wave fades after a little over one body length. Can be thrown while circling',
  },
  danbian: {
    name: 'Single Whip',
    desc: 'Turn and step forward into a single whip that reaches two body lengths. On hit the opponent staggers, and you can cancel straight into Cloud Hands',
  },
  yunshou: {
    name: 'Cloud Hands',
    desc: 'Spin forward one body length and push out with the palm as you turn back; knocks down on hit (Single Whip cancels into it). While spinning it absorbs one strike or projectile (no damage, no interruption), +20% damage',
  },
  jiehuafa: {
    name: 'Receive, Transform, Release',
    desc: 'Sink into a half squat while the outstretched hand slowly circles in front for one second, absorbing one strike or projectile, and you can step forward or back while circling. The moment it absorbs a hit, both palms push out a white qi wave in return (+50% damage); with nothing absorbed it pushes after the full second (about one and a half body lengths). Can be thrown while circling',
  },
  wubian: {
    name: 'Five Whips',
    desc: 'Spin forward two body lengths with arms spread, then turn back and strike with a single whip that knocks down (Four Whips cancels into it on hit). While spinning it absorbs three strikes or projectiles (no damage, no interruption); +30% damage per absorbed hit',
  },
  sibian: {
    name: 'Four Whips',
    desc: 'Sink and charge, then take a big step and strike with a single whip that reaches three body lengths. Hold the button to charge up to half a second; fully charged it cannot be blocked and hits harder. On hit the opponent staggers for a long time, easy to follow up (a second hit in the same combo knocks down); on hit it cancels straight into Five Whips (the one-button combo does this too)',
  },
  sanbian: {
    name: 'Three Whips',
    desc: 'Link move (replaces Palm Strike): hop forward a step and chop one hand down from overhead (overhead: must block standing). On hit it pulls the opponent in close. Chains after normals and cancels into specials such as Four Whips',
  },
  lianbian: {
    name: 'Chain Whip',
    desc: 'Replaces standing heavy punch with two flicks of the hand: high first (head height, ducks under it), then mid. The flick throws a crescent of whip wind that reaches a little past the hand. On contact it cancels into Three Whips and specials',
  },
  pounce_boss: {
    name: 'Pounce Strike',
    notation: 'Air 63214K',
    desc: 'Jump high enough, hover and charge for half a second, then dive forward (a jump-in: blockable standing, not crouching). On hit you vault over and land behind a turned-around opponent, ready to keep attacking. Bound to the back piece (Yin-Yang)',
  },
  mawashi: {
    name: 'Mawashi Uke',
    desc: 'Circle both hands into a guard for up to one second. The moment it absorbs a strike or projectile you release: both palms push out a big wave that travels the full screen and is never cancelled by other projectiles. Base damage equals Hadou Wave; +50% per absorbed hit (a second hit absorbed before release adds another 50%). Can be thrown while guarding; if nothing is absorbed you hold the full second before releasing',
  },
  bonekick: {
    name: 'Bone Kick',
    desc: 'Leap forward with one leg thrust straight out; the kick stays active for the whole flight and launches high on hit, and you land fast to chase. Getting hit mid-flight never knocks you down: you only take light-punch hitstun (made for trading hits). A jump-in: blockable standing, punishable on block or whiff',
  },
  pounce: {
    name: 'Pounce Strike',
    notation: 'Air 63214K',
    desc: 'In the air, once high enough (110px up; a short hop is too low), hang in the air beating your wings back for half a second, then swoop down claws first (a jump-in: blockable standing, not crouching). You hold still while charging, an easy anti-air target. On hit it only does light-punch damage, but you vault over and land behind them while they reel far back with their back to you: free follow-up. Long recovery on whiff. Bound to the claws',
  },
  blood_kill: {
    name: 'Blood Kill',
    desc: '1-bar grab super: invincible start, lunge a long way forward; touch the opponent on the way and you pin them, claw four times, then fling them off with a last swipe. Cannot be blocked or teched, and drains half the damage dealt. Misses jumping opponents and opponents in hitstun; huge recovery on whiff. Bound to the claws',
  },
  clawrush: {
    name: 'Combo Punch I',
    desc: 'High-speed dashing strike. Slow recovery even on hit, so it can be punished; on hit it can continue into a follow-up (Combo Punch II)',
  },
  claw_chase: {
    name: 'Combo Punch II',
    notation: 'After Combo Punch I hits K',
    desc: 'Follow-up: an extra strike after Combo Punch I hits. Knocks down on hit',
  },
  claw_rend: {
    name: 'Sky Rend',
    notation: 'After Combo Punch II hits P',
    desc: 'Follow-up: a rising slash after Combo Punch II hits that launches. Finishes the three-hit string (needs claws)',
  },
  overhead: {
    name: 'Pendulum',
    desc: 'Swing the fist down from behind like a pendulum and hammer upward, launching the opponent high enough to follow up before they land. Super Armor before it hits (needs the Super Armor passive); very minus on block',
  },
  claw_low: {
    name: 'Combo Punch III',
    desc: 'Crouching LP becomes a ducking low punch with more range. Must be blocked crouching',
  },
  low_kick: {
    name: 'Low Kick',
    desc: 'Standing LK becomes a low kick to the shin. Slightly slower but more damage',
  },
  greatsword: {
    name: 'Greatsword',
    desc: 'Standing HP becomes a drawn horizontal sword slash: more range and damage, but slower startup',
  },
  claw_reach: {
    name: 'Claw Edge',
    desc: 'LP hitboxes extend along the claw tips',
  },
  sword_chop: {
    name: 'Downward Cleave',
    desc: 'Sword Art I: Crouching HP becomes an overhead-to-ground sword chop. Long range and hurts, but no longer an anti-air',
  },
  sword_air: {
    name: 'Air Cleave',
    desc: 'Sword Art II: Jumping HP becomes a downward-diagonal sword cleave with long reach and a big hitbox',
  },
  sword_low: {
    name: 'Low Sweep Slash',
    desc: 'Sword Art III: Crouching LP becomes a ground-skimming sword sweep. Low, longer than the claw, 2 frames slower',
  },
  st_karate_jhk: {
    name: 'Flying Side Kick',
    desc: 'Karate stance: Jumping HK becomes a sideways flying kick. More range and damage, 1 frame slower',
  },
  st_karate_chk: {
    name: 'Rear-Leg Sweep',
    desc: 'Karate stance: Crouching HK sweeps with the rear leg. A bit more range, 1 frame slower',
  },
  st_sword_jlp: {
    name: 'Push Palm',
    desc: 'Swordsman low guard: the jumping light punch becomes a flat palm push straight ahead whose hitbox stays out. Good air-to-air and against jumps, low damage',
  },
  wave_sword: {
    name: 'Wave Sword',
    desc: 'Costs half a meter bar: raise the sword overhead and bring it down slowly; a serpentine sword wave crawls forward along the ground, stops 350 px out and lingers briefly. High damage; it launches the opponent high and pulls them slightly toward you, so you can rush in for a juggle. It destroys enemy projectiles and keeps going. Slow to come out and long recovery, so it gets punished up close',
  },
  oath: {
    name: 'Oath Awakening',
    desc: 'Two meter bars: hold the sword up and swear the oath. You glow with a thick golden aura and transform for 20 seconds: every move costs one bar less (one-bar supers, Wave Sword and Stigmata Thrust become free) and standing light punch becomes Swift Blade, a drawn-sword thrust that reaches further and chains into itself. Invulnerable startup, deals no damage itself; cannot be used again while active and does not carry over between rounds',
  },
  st_ninja_jlp: {
    name: 'Plunging Chop',
    desc: 'Ninja stance: Jumping LP becomes a tucked chop straight down. The fist is the lowest point of the body, so it hits even when crossing over the opponent\'s head (they have to block the other way)',
  },
  st_ninja_jhp: {
    name: 'Diving Palm',
    desc: 'Ninja stance: Jumping HP becomes a head-first diagonal diving palm with the arm fully extended. Long-lasting hitbox',
  },
  st_boxing_jhp: {
    name: 'Pouncing Claw',
    desc: 'Boxing stance: Jumping HP becomes a head-first claw stabbing down at a steeper angle than the Diving Palm. The hitbox stays out until it hits or you land',
  },
  st_ninja_jhk: {
    name: 'Flying Knee',
    desc: 'Ninja stance: Jumping HK becomes a knee strike. Close, high hitbox; fast startup and long active frames. Great air-to-air',
  },
  st_heavy_jhk: {
    name: 'Two-Foot Stomp',
    desc: 'Heavy stance: Jumping HK becomes a two-footed stomp kick. Slow startup, but the hitbox stays out until just before landing',
  },
  st_waltz_jhk: {
    name: 'Flip Double Kick',
    desc: 'Iron Waltz stance: Jumping HK flips forward. The hitbox comes out overhead as both legs extend upward while inverted, then follows the feet to straight ahead and down-forward; until you land it keeps kicking down-forward with the hitbox active',
  },
  st_waltz_jhp: {
    name: 'Heaven-Turn Palm',
    desc: 'Iron Waltz stance: Jumping HP first dives head-first diagonally, then the whole body swings 45° counterclockwise, sweeping the palm from down-forward to straight ahead',
  },
  st_waltz_jlk: {
    name: 'Double Kick',
    desc: 'Iron Waltz stance: Jumping LK kicks once with each leg',
  },
  st_boxing_lp: {
    name: 'Jab',
    desc: 'Boxing stance: Standing LP becomes a jab. The fastest normal in the game, lowest damage',
  },
  st_boxing_hp: {
    name: 'Hook',
    desc: 'Boxing stance: Standing HP becomes a hook. 2 frames faster, a bit shorter; links into the Cross on hit',
  },
  st_boxing_lk: {
    name: 'Push Kick',
    desc: 'Boxing stance: Standing LK becomes a push kick. Very low damage, pushes the opponent far away, doesn\'t combo into anything',
  },
  st_boxing_hk: {
    name: 'Cross',
    desc: 'Boxing stance: Standing HK becomes a stepping rear-hand cross. Has Super Armor; cancels into Special Moves',
  },
  st_boxing_chp: {
    name: 'Uppercut',
    desc: 'Boxing stance: Crouching HP becomes an uppercut. Anti-air with faster startup',
  },
  st_sword_lp: {
    name: 'Pommel Strike',
    desc: 'Swordsman low guard: Standing LP becomes a pommel strike. Longer range, 1 frame slower, can\'t be chained; only combos into HP and Crouching HK',
  },
  st_sword_hp: {
    name: 'Iai Slash',
    desc: 'Swordsman low guard: Standing HP becomes an iai slash. The longest-reaching HP, but slow startup and recovery',
  },
  st_sword_lk: {
    name: 'Sliding Sweep',
    desc: 'Swordsman low guard: Standing LK becomes a sliding low kick to the shins',
  },
  st_sword_hk: {
    name: 'Stepping Roundhouse',
    desc: 'Swordsman low guard: Standing HK has more range, is slower, and pushes the opponent further away',
  },
  st_ninja_lp: {
    name: 'Knife Hand',
    desc: 'Ninja stance: Standing LP becomes a knife-hand strike. As fast as a jab, slightly shorter',
  },
  st_ninja_hp: {
    name: 'Lunging Palm',
    desc: 'Ninja stance: Standing HP becomes a lunging palm strike. Fast and light, no Super Armor',
  },
  st_ninja_lk: {
    name: 'Spin Kick',
    desc: 'Ninja stance: Standing LK is faster and combos into Standing HK',
  },
  st_ninja_hk: {
    name: 'Roundhouse',
    desc: 'Ninja stance: Standing HK has fast startup and recovery, low damage, no Super Armor',
  },
  st_heavy_lp: {
    name: 'Hammer Fist',
    desc: 'Heavy stance: Standing LP becomes a hammer fist. The slowest and hardest-hitting LP; only combos into HP',
  },
  st_heavy_hp: {
    name: 'Cannon Punch',
    desc: 'Heavy stance: Standing HP is slower, hits harder, pushes further, and has Super Armor',
  },
  st_heavy_lk: {
    name: 'Stomp',
    desc: 'Heavy stance: Standing LK becomes a low stomp on the foot. Short range',
  },
  st_heavy_hk: {
    name: 'Quake Stomp',
    desc: 'Heavy stance: Standing HK becomes a ground-shaking stomp. Slowest startup, has Super Armor, knocks down on hit',
  },
  st_waltz_lp: {
    name: 'Probing Palm',
    desc: 'Iron Waltz stance: Standing LP becomes a probing palm. A bit more range, short recovery',
  },
  greatsword_draw: {
    name: 'Draw Sword',
    desc: 'Iron Waltz or Tai Chi stance with a greatsword on your back: Standing HP draws the sword for a horizontal slash instead of kicking or palm-pushing',
  },
  st_waltz_chp: {
    name: 'Skyward Kick',
    desc: 'Iron Waltz stance: Crouching HP becomes a vertical kick straight over the head. Anti-air, fast startup',
  },
  st_waltz_hp: {
    name: 'Straight Kick',
    desc: 'Iron Waltz stance: Standing HP becomes a straight kick: knee up, foot thrust out level. Outranges other HPs, short recovery, combos into HK, no Super Armor',
  },
  st_waltz_lk: {
    name: 'Flick Kick',
    desc: 'Iron Waltz stance: Standing LK becomes a flick kick that chains into itself',
  },
  st_waltz_hk: {
    name: 'Gliding Kick',
    desc: 'Iron Waltz stance: Standing HK kicks while gliding forward. Short recovery, no Super Armor',
  },
  st_taichi_lp: {
    name: 'Probing Palm',
    desc: 'Tai Chi stance: Standing LP becomes a small circling palm push. One frame slower, pushes further, plus on hit',
  },
  st_taichi_hp: {
    name: 'Double Push',
    desc: 'Tai Chi stance: Standing HP sinks, then steps in with both palms. Slow, but shoves the opponent far away. No Super Armor',
  },
  st_taichi_lk: {
    name: 'Golden Rooster',
    desc: 'Tai Chi stance: Standing LK becomes a rising knee. Close range, combos into HP and HK',
  },
  st_taichi_hk: {
    name: 'White Crane Kick',
    desc: 'Tai Chi stance: Standing HK crosses the hands, spreads them and thrusts the lead foot out, kicking the opponent far away. No Super Armor',
  },
  st_taichi_chp: {
    name: 'Heaven-Lifting Palm',
    desc: 'Tai Chi stance: Crouching HP rises onto one leg, one palm lifted overhead and the other pushed forward. Hits both above the head and in front, so it works as anti-air and against standing opponents',
  },
  st_taichi_jhk: {
    name: 'Soaring Heel Kick',
    desc: 'Tai Chi stance: Jumping HK leans back like Bone Kick and thrusts one leg straight up and forward. High hitbox that stays out long',
  },
  st_sweep_taichi: {
    name: 'Snake Creeps Down',
    desc: 'Tai Chi stance: sink onto one leg and slide the other along the floor. Long range, knockdown, slow recovery',
  },
  st_sweep_ninja: {
    name: 'Twin Sweep',
    desc: 'Ninja stance: Crouching HK becomes two hits, near then far; the second knocks down',
  },
  st_sweep_boxing: {
    name: 'Ducking Low Hook',
    desc: 'Boxing stance: Crouching HK becomes a ducking punch swung at the feet. Short range, fast startup',
  },
  st_sweep_heavy: {
    name: 'Braced Side Kick',
    desc: 'Heavy stance: brace one hand on the floor, turn sideways and kick out. Longest range, high damage, very slow recovery',
  },
  st_sweep_waltz: {
    name: 'Spinning Sweep',
    desc: 'Iron Waltz stance: a full ground-level spinning sweep. Medium range, fast recovery',
  },
  claw_swipe: {
    name: 'Claw Swipe',
    desc: 'Standing LP\'s animation becomes a downward claw swipe (visual only, same frame data)',
  },
  iron_kick: {
    name: 'Iron Boots',
    desc: 'HK deals more damage, slightly slower recovery',
  },
  shuriken: {
    name: 'Shuriken',
    desc: 'Flick out a shuriken: fast and long-range, low damage, short recovery. Bound to the hands: lost if the Gale Gloves break',
  },
  st_gunner_lp: {
    name: 'Slap',
    desc: 'Gun Kata stance: standing LP becomes a quick lead-hand slap, one frame less recovery, shorter and lighter',
  },
  st_gunner_hp: {
    name: 'Elbow',
    desc: 'Gun Kata stance: standing HP becomes a close elbow: fast, short and light, no armor, cancels into gun skills',
  },
  st_gunner_lk: {
    name: 'Shin Check',
    desc: 'Gun Kata stance: standing LK becomes a kick to the shin that only links into the elbow',
  },
  st_gunner_hk: {
    name: 'Push Kick',
    desc: 'Gun Kata stance: standing HK shoves the opponent far away for low damage, making room to shoot',
  },
  st_gunner_chk: {
    name: 'Low Sweep',
    desc: 'Gun Kata stance: crouching HK is a little shorter and lighter',
  },
  gun_laser: {
    name: 'Focus Laser Cannon',
    notation: '236236P',
    desc: 'One bar: the gun turns into a cannon and, after a charge, fires a beam across the whole screen for eight hits. It can be blocked; afterwards the gun vents and you take more damage',
  },
  gun_burst: {
    name: 'Burst Fire',
    notation: '236P',
    desc: 'Draw and fire three shots: fast bullets, low damage, pressure from mid to long range. Long recovery, so a jump-in punishes it. Comes with the Gun Kata stance',
  },
  gun_snipe: {
    name: 'Heavy Snipe',
    notation: '214P',
    desc: 'Drop to one knee and unfold the gun into a long rifle. Tap: fires angled upward as an anti-air, and can be blocked. Hold punch to charge: the muzzle slowly drops and damage rises; fully charged it fires level and cannot be blocked, but can be jumped. The recoil slides you back',
  },
  gun_mag: {
    name: 'Mag Toss',
    notation: '214K',
    desc: 'Eject the magazine and fling it at the ground ahead: a hit explodes and knocks down; a miss leaves a mine where it lands (one at a time, launches whoever steps on it). Fast to throw, then a long reload',
  },
  gun_mag_chase: {
    name: 'Mag Toss · Chase',
    notation: 'K after Burst Fire',
    desc: 'Follow-up: press kick after the third shot of Burst Fire. Up close the three shots link into the toss for a knockdown',
  },
  gun_air: {
    name: 'Leaping Burst',
    notation: 'Air 236P',
    desc: 'Fold forward in the air and fire three shots diagonally down to pin a grounded opponent. Needs enough height',
  },
  shuriken_air: {
    name: 'Air Shuriken',
    notation: 'Air 214P',
    desc: 'Throw a shuriken diagonally down from the air to beat anti-airs. Can cancel from an air normal that made contact. Bound to the hands',
  },
  flamepillar: {
    name: 'Flame Pillar',
    desc: 'A pillar of fire erupts from the ground at a distance and launches on hit. Not a projectile, so it can be used while a Hadou Wave is on screen. Can\'t hit up close; slow startup',
  },
  sword_thrust: {
    name: 'Stigmata Thrust',
    desc: 'Costs half a bar of Meter. Draw the sword and spin into a long-range thrust that launches the opponent high; they are still airborne when you recover, so you can follow up. Hold P while drawing to charge; at a full 2-second charge the blade wraps in a whirlwind and the thrust becomes unblockable with more damage. You stand still while charging and can be interrupted',
  },
  divekick: {
    name: 'Hawk Dive Kick',
    notation: 'Air 236K',
    desc: 'A steep diving kick from the air that throws off the opponent\'s anti-air timing',
  },
  wentian: {
    name: 'Heaven Piercer',
    desc: 'Anti-air: thrust the sword with both hands straight up-forward at 45 degrees, briefly invincible at the start. On hit the opponent is skewered on the tip, swung over your head and flung behind you. Long recovery on block or whiff',
  },
  suppress: {
    name: 'Suppression',
    notation: 'Air 214P',
    desc: 'In the air, raise the sword over your head and chop down two-handed, crashing down with an active hitbox all the way (overhead: block standing). On landing the sword hits the ground and a shockwave around you pops opponents straight up, high enough to follow up before they land',
  },
  crush: {
    name: 'Crush',
    notation: 'After a throw / Suplex knocks down: ↓ + P',
    desc: 'Pursuit on a downed opponent: after a throw knocks them down, press ↓ + P to turn toward them, leap and slam the shield down (only hits someone lying on the ground). You recover on the same frame they get up, so neither side gains',
  },
  shield_guard: {
    name: 'Shield Guard',
    notation: 'Block',
    desc: 'Shield on your back: you block with it in hand, blocking wears no gear, and damage you take is 10% lower. Bound to the shield',
  },
  shield_charge: {
    name: 'Shield Charge',
    desc: 'Raise the shield and run forward for almost a second. Projectiles and light attacks from the front bounce off the shield (heavy attacks, specials and throws still connect); ramming the opponent launches them. Half a second into the run you can branch into a slide or a leap. Punishable on block or whiff',
  },
  shield_slide: {
    name: 'Charge Slide',
    notation: 'Shield Charge (after 0.5s) ↓ + K',
    desc: 'Follow-up: half a second into Shield Charge, press ↓ + K to slide low on the momentum. Low, knocks down',
  },
  shield_leap: {
    name: 'Shield Leap',
    notation: 'Shield Charge (after 0.5s) ↑ + P',
    desc: 'Follow-up: half a second into Shield Charge, press ↑ + P to leap and slam the shield down. Overhead (block standing), knocks down. With the slide it makes a high/low guess',
  },
  parry: {
    name: 'Iron Wall',
    desc: 'Counter: swing the shield off your back and raise it; get hit in that instant and you bounce the attacker away (works on projectiles too), leaving them in long hitstun. Very punishable if you guess wrong, and it doesn\'t stop throws. Bound to the shield',
  },
  magic_shield: {
    name: 'Magic Shield',
    desc: 'For 4 seconds the first hit you take is absorbed (only a quarter of the damage, no hitstun), so you can trade through attacks. Throws and Supers ignore the shield',
  },
  suplex: {
    name: 'Suplex',
    desc: 'Command throw: grab the waist and arch backward, flinging the opponent over your head to land behind you (switches sides). More range than a normal throw, huge damage, can\'t be teched; long recovery on whiff',
  },
  flamegrab: {
    name: 'Flame Bind',
    desc: 'Command throw: seize the opponent from a distance, hold them up and burn them for half a second, then detonate to blast them skyward. Longest-range grab, but slow startup (can be jumped on reaction); can\'t be teched or blocked, very punishable on whiff',
  },
  flame_bullet: {
    name: 'Flame Bullet',
    notation: 'Air 236P',
    desc: 'In the air, fire a fireball diagonally down at the ground; the recoil pushes you back and up. Shares the one-projectile limit with Hadou Wave',
  },
  slide: {
    name: 'Slide',
    desc: 'A low sliding attack along the ground. Knocks down on hit',
  },
  shoulder: {
    name: 'Iron Shoulder',
    desc: 'Dashing shoulder charge with big pushback; safe on block. With the Super Armor passive it can absorb a hit',
  },
  flame_dragon: {
    name: 'Flame Dragon Fist',
    desc: 'Rising Dragon is wreathed in flames for more damage (requires Rising Dragon)',
  },
  blaze_wave: {
    name: 'Blaze Wave',
    desc: 'Hadou Wave is faster and hits harder (requires Hadou Wave)',
  },
  swift_kick: {
    name: 'Gale Kicks',
    desc: 'All kicks are 1 frame faster',
  },
  double_jump: {
    name: 'Double Jump',
    notation: 'Air ↑',
    desc: 'Press up again in the air to jump once more (with a front flip)',
  },
  jet_jump: {
    name: 'Jet Jump',
    notation: 'Air ↑ / →→ / ←←',
    desc: 'Fire your thrusters in the air (once per jump): ↑ boosts upward (slightly higher than a Double Jump); →→ dashes forward horizontally; ←← dashes backward. You can use air attacks during the dash',
  },
  blade_reflect: {
    name: 'Blade Reflect',
    desc: 'Heavy stance with a greatsword on your back: spin twice with the sword in both hands (one second), creeping one body length forward. Any projectile the spin touches is batted back, faster. Opponents caught in it take two cuts, the second knocks down. Long recovery after the spin: punishable on block or whiff',
  },
  substitute: {
    name: 'Substitution',
    desc: 'Costs half a bar: you vanish on the spot for a second (strikes and projectiles miss, but you can be thrown) while an exact copy of you leaps forward. The copy turns into a log when it lands or gets hit; when hit it also explodes, damaging a nearby opponent. After a third of a second you can reappear with any move',
  },
  clone: {
    name: 'Shadow Clone',
    desc: '2 bars of Meter: form a seal and send out a shadow clone that rushes the opponent and throws a barrage of punches for 3 seconds (blockable; it turns into a log if hit). You can act right away and double-team with it',
  },
  backstab: {
    name: 'Backstab',
    notation: 'Air ← + P',
    desc: 'After jumping over the opponent, hold back and punch in the air: you turn around at once and hammer down (overhead, must be blocked standing). On hit you close in on them so you can keep attacking after landing',
  },
  backkick: {
    name: 'Turnback Kick',
    notation: 'Air 421K',
    desc: 'Mule-kick behind you in the air: hit an opponent’s back after jumping over them. On hit you turn to face them and they are left facing away, so you can keep hitting after landing',
  },
  phase_throw: {
    name: 'Phase Throw',
    desc: '1-bar throw Super: invincible on startup, grabs the opponent (can’t be teched or blocked). On release they stagger on their feet while you slip past to their back, leaving them facing away — keep hitting their back. Very punishable on whiff',
  },
  air_dance: {
    name: 'Wind Dance',
    notation: 'Repeat in the air',
    desc: 'Four wind items: up to 4 air attacks / air specials per jump (normally 1), each move at most once per jump. An air normal that makes contact can cancel into another air normal (hits do not lift you, so you land normally and can keep attacking on the ground). E.g. j.LP → j.LK → j.HP → Air Shuriken / Hawk Dive Kick. Mashing HP chains it automatically (the air auto combo)',
  },
  cape_drift: {
    name: 'Wind Ride',
    notation: 'Air ← / →',
    desc: 'Ninja stance with a cape: hold left or right in the air to nudge your landing spot slightly that way (about 30 pixels per jump at most), to line up on the opponent or slip past an anti-air. Bound to the cape',
  },
  armor: {
    name: 'Super Armor',
    desc: 'Standing HP / Standing HK / Pendulum can absorb one hit during early startup (you still take damage)',
  },
  vampire: {
    name: 'Lifesteal',
    desc: 'Recover 20% of the damage you deal on hit',
  },
  auto_heal: {
    name: 'Auto Heal',
    notation: 'Automatic',
    desc: 'Cycle skill: every radar cycle you regain 70 HP (held while at full health, used as soon as you are hurt). The cycle is 20 seconds, 0.5 seconds shorter per point of Tech; with your headgear broken or missing it stretches to 60 seconds',
  },
  auto_missile: {
    name: 'Auto Missile',
    notation: 'Automatic',
    desc: 'Cycle skill: every radar cycle the shoulder rack fires one small missile ahead on its own. It takes no action and does not use your one-projectile limit (delayed while you are being hit or knocked down). Bound to the arms',
  },
  auto_shield: {
    name: 'Auto Shield',
    notation: 'Automatic',
    desc: 'Cycle skill: every radar cycle you get a 3-second shield; the first hit during it deals a quarter of the damage and causes no hitstun (throws and Supers ignore it)',
  },
  auto_repair: {
    name: 'Auto Repair',
    notation: 'Automatic',
    desc: 'Cycle skill: every radar cycle each piece of gear regains 8% durability, broken pieces included (their skills come back, and a repaired head restores the radar cycle)',
  },
  radar_boost: {
    name: 'Radar Boost',
    desc: 'Tech headgear: the radar cycle of your cycle skills is 4 seconds shorter (minimum 8). Bound to the head, lost if the head is broken',
  },
  quick_base: {
    name: 'Quick Skill',
    notation: 'Skill key',
    desc: 'Everyone gets 2 Quick Slots: press the Skill key (or → + Skill key) to perform the assigned Special Move without a motion input (80% damage). Pick the moves in the Loadout panel',
  },
  quick_base2: {
    name: 'Quick Skill (2nd slot)',
    notation: '→ Skill key',
    desc: 'The second Quick Slot everyone gets',
  },
  quick_agi: {
    name: 'Footwork (+1 Quick Slot)',
    notation: '↓ / ← Skill key',
    desc: 'High enough AGI: 1 extra Quick Slot (4 at most)',
  },
  quick_visor: {
    name: 'Tactical Assist (+1 Quick Slot)',
    notation: '↓ / ← Skill key',
    desc: 'Wearing tech gear: 1 extra Quick Slot',
  },
  quick_neuro: {
    name: 'Neural Link (+1 Quick Slot)',
    notation: '↓ / ← Skill key',
    desc: 'Two pieces of tech gear: 1 more Quick Slot',
  },
  blink: {
    name: 'Blink',
    desc: 'Half a bar: vanish and reappear three character-widths ahead, passing through the opponent and projectiles. Invincible during the frames you\'re gone',
  },
  blink_back: {
    name: 'Blink: Retreat',
    desc: 'Half a bar: blink three character-widths backward to create space',
  },
  sidestep: {
    name: 'Sway',
    desc: 'Evade: lean back out of the way; strikes and projectiles miss (throws still connect). After a successful evade you can counterattack immediately and gain a little Meter',
  },
  roll: {
    name: 'Roll',
    desc: 'Evade: roll forward along the ground, passing through the opponent to get behind them. Fairly long recovery',
  },
  mikiri: {
    name: 'Mikiri',
    desc: 'Dodging an attack with the invincible frames of a backdash counts as a successful evade: you recover instantly and can counterattack right away',
  },
  deflect: {
    name: 'Deflect',
    desc: 'Parry stance: catch a high or mid attack and automatically answer with a knockdown palm strike (doesn\'t catch lows or throws)',
  },
  guard_cancel: {
    name: 'Parry',
    notation: 'While blocking 6HP',
    desc: 'Guard counter: after blocking a high or mid with your shield, press → + HP. Costs half a bar of Meter; an invincible shield bash knocks the opponent down and gets you out of pressure. Not available after blocking a low; lost if the shield is broken',
  },
  just_guard: {
    name: 'Just Guard',
    notation: 'Press back just before the hit',
    desc: 'Block by pressing back within 6 frames before the hit: half blockstun, no pushback, extra Meter, easier to punish',
  },
  wheelrush: {
    name: 'Wheel Rush',
    desc: 'Push off with your foot wheels and slide far along the ground into a kick. Not plus even on hit; follow up with Blade Wheel Kick',
  },
  wheelspin: {
    name: 'Blade Wheel Kick',
    notation: 'After Wheel Rush hits K',
    desc: 'Follow-up: after Wheel Rush hits, spin in place into a kick that launches the opponent',
  },
  spinpalm: {
    name: 'Spinning Palm',
    notation: 'After Wheel Rush misses K',
    desc: 'Follow-up: when Wheel Rush whiffs or is blocked, plant the kicking leg, crouch, spring high, somersault and only then dive palms first (no hitbox during the windup and flip, so it can be anti-aired). Works like Pounce Strike: a jump-in (blockable standing, not crouching), only light-punch damage, but you vault over the head and land behind a staggered opponent. Landing recovery if it misses',
  },
  heeldrop: {
    name: 'Thunder Heel',
    notation: 'Air 214K',
    desc: 'Drop the heel almost straight down from the air. Overhead (must be blocked standing), knocks down on hit',
  },
  spinball: {
    name: 'Air Blade Spin',
    notation: 'Air 623K',
    desc: 'Curl into a ball and spin, keeping the direction and speed of the jump, while your blades cut up to three times. Overhead (must be blocked standing). After three contacts (hit or block) you uncurl and fall; a third hit knocks down, so no follow-up. Land before that and you roll straight into your crouching heavy kick (low). No pushbox while rolling, so you can pass through the opponent',
  },
  readpalm: {
    name: 'Reading Palm',
    desc: 'Read: get hit during the stance (any height) and you deflect it, instantly answering with a knockdown Shock Palm. Very punishable if you guess wrong, and it doesn\'t stop throws',
  },
  afterimage: {
    name: 'Afterimage Step',
    desc: 'Evade: drop low and dash past the opponent at high speed. Evades and passes through; faster than Roll with shorter recovery',
  },
  thousand: {
    name: 'Thousand Blade Dance',
    desc: '1 bar of Meter: glide in close and spin through four slashes. Invincible on startup; the last hit launches',
  },
  ultimate: {
    name: 'Annihilation: Zenith',
    desc: '2-bar Super: instantly rush in for a six-hit flurry ending in a rising strike. Huge damage. With only 1 bar, the same input performs the 1-bar version',
  },
  inferno: {
    name: 'Flame Dragon: Worldender',
    desc: '1 bar of Meter: a blazing Rising Dragon that soars into the sky. Invincible on startup, launches on hit',
  },
  clawstorm: {
    name: 'Thousand Blade Skyrend',
    desc: '1 bar of Meter: a high-speed lunging slash with very long range. Knocks down on hit',
  },
  grave: {
    name: 'Mountain Breaker',
    desc: '1-bar throw Super: hoist the opponent overhead and hurl them to the far corner. Long range, invincible on startup, can\'t be teched or blocked, highest damage; hugely punishable on whiff',
  },
  meteor: {
    name: 'Meteor Fall',
    notation: 'Air 236236K',
    desc: '1-bar air Super: freeze in midair, then crash straight down. Invincible on startup, knocks down. Can be comboed into directly from an air normal',
  },
  fuma: {
    name: 'Fuma Shuriken',
    desc: '1 bar of Meter: hurl five shuriken in a row, alternating hands, high and low. The first four pin the opponent, the last big one knocks down. Invincible on startup. Bound to the hands',
  },
  quake: {
    name: 'Iron Avalanche',
    desc: '1 bar of Meter: a full-body charge. The highest-damage 1-bar Super',
  },
  flare: {
    name: 'Flame Dragon Wave',
    desc: '1-bar projectile Super: a thick dragon of fire crawls forward along the ground, coiling around the opponent for five hits; the last one knocks down. Plows through enemy projectiles. Invincible on startup',
  },
  burst: {
    name: 'Burst Fist',
    desc: '1 bar of Meter: the Super everyone has. Rush in with four punches; the fifth knocks down',
  },
  elbow: {
    name: 'Elbow',
    desc: 'Link move (Karate, Ninja, Iron Waltz): cancel a cancelable normal into Elbow on hit, then cancel Elbow into a Special Move (e.g. Standing HP → Elbow → Whirlwind Kick)',
  },
  stepkick: {
    name: 'Step Kick',
    desc: 'Link move (Ninja, Swordsman, Iron Waltz): a stepping kick with more range and slightly more damage than Elbow; also cancels into Special Moves',
  },
  palm: {
    name: 'Burst Palm',
    desc: 'Link move (Karate, Boxing, Iron Waltz, Tai Chi): → + LP. Slowest and hardest-hitting; goes after normals and cancels into Special Moves (e.g. Standing HP → Burst Palm → Whirlwind Kick)',
  },
  heavy_frame: {
    name: 'Heavy Frame',
    notation: 'Passive',
    desc: 'Mech stance: too heavy to jump (pressing up does nothing). With the Boss Aura it also cannot be thrown, except while venting after the shoulder cannon',
  },
  mech_armor: {
    name: 'Armored Frame',
    notation: 'Passive',
    desc: 'Full-time armor: hits still deal damage but cause no hitstun, knockdown or launch, so it cannot be comboed (it can still block). Damage taken fills a break gauge; about 220 within 4 seconds breaks the armor: it is stunned for 2 seconds, takes 1.5× damage and can be comboed and thrown. No armor while venting after the shoulder cannon. Needs 5 mech pieces; cannot be broken off',
  },
  mech_repel: {
    name: 'Armor Recoil',
    notation: 'While blocking →P',
    desc: 'Guard cancel: during blockstun from a high or mid attack, spends half a bar and blasts the attacker away with every jet. Armored half-second wind-up, huge damage, knocks down: back off when you see it charge. Needs 5 mech pieces; cannot be broken off',
  },
  st_mech_lp: { name: 'Straight Punch', desc: 'Mech stance: Standing LP becomes a straight punch, the mech\'s fastest normal, but the wind-up is easy to see. Launches on hit; long recovery when blocked' },
  st_mech_hp: { name: 'Iron Fist', desc: 'Mech stance: Standing HP becomes a full-arm Iron Fist that launches on hit for huge damage. Very slow, long recovery when blocked' },
  st_mech_lk: { name: 'Front Kick', desc: 'Mech stance: Standing LK becomes a front kick that sends close opponents flying' },
  st_mech_hk: { name: 'Ground Quake', desc: 'Mech stance: Standing HK becomes a stomp that shakes the ground in front. Low, knocks down, big damage' },
  st_mech_clp: { name: 'Straight Punch (Crouch)', desc: 'Mech stance: too heavy for quick crouching attacks. Crouching LP stands up and does Straight Punch' },
  st_mech_chp: { name: 'Iron Fist (Crouch)', desc: 'Mech stance: too heavy for quick crouching attacks. Crouching HP stands up and does Iron Fist' },
  st_mech_clk: { name: 'Front Kick (Crouch)', desc: 'Mech stance: too heavy for quick crouching attacks. Crouching LK stands up and does Front Kick' },
  st_mech_chk: { name: 'Ground Quake (Crouch)', desc: 'Mech stance: too heavy for quick crouching attacks. Crouching HK stands up and does Ground Quake' },
  mech_throw: { name: 'Lumbering', desc: 'Mech stance: slow to grab. Throws come out 25 frames later (about half a second), so you can jump away when it reaches; a landed throw deals +80 damage' },
  mech_flame: {
    name: 'Leg Flamers',
    notation: 'Auto · 8 s',
    desc: 'Cycle: the shin nozzles blast the floor and a wave of fire runs both ways along the ground. Low, knocks down: jump over it or block low',
  },
  mech_jet: {
    name: 'Jet Punch',
    notation: 'Auto · 6 s',
    desc: 'Cycle: the elbow jets fire and the mech charges a long way forward with a punch. Knocks down; very long recovery when blocked',
  },
  mech_missiles: {
    name: 'Back Missiles',
    notation: 'Auto · 12 s',
    desc: 'Cycle: fires six missiles into the sky that land around the opponent. Red circles mark where they will hit',
  },
  mech_shield: {
    name: 'Force Shield',
    notation: 'Auto · 15 s',
    desc: 'Cycle: raises a shield for 4 seconds. Hits deal a quarter damage and cause no hitstun; after 6 hits (heavy hits count as 2) it shatters and the mech staggers',
  },
  mech_rocket: {
    name: 'Rocket Fist',
    notation: 'Auto · 9 s',
    desc: 'Cycle: the fist flies out and comes back, hitting once each way; the return hit drags you toward the mech. Can be blocked',
  },
  mech_magnet: {
    name: 'Magnetic Pull',
    notation: 'Auto · 14 s',
    desc: 'Cycle: drags the opponent toward the mech for 2 seconds. Run away or you end up under its fists',
  },
  mech_drone: {
    name: 'Drone',
    notation: 'Auto · 16 s',
    desc: 'Cycle: launches a drone that hovers for 5 seconds and fires 4 shots, each aimed at where you are at that moment: keep moving and they miss. Needs the Drone Bay',
  },
  mech_emp: {
    name: 'EMP Burst',
    notation: 'Auto · 11 s',
    desc: 'Cycle: charges for 1 second, then bursts in a ring around the body, hitting both sides and launching. Leave the warning ring on the floor. Needs the Pulse Core',
  },
  mech_laser: {
    name: 'Full-Screen Cannon',
    notation: 'Auto · 25 s',
    desc: 'Cycle: after a 1.5 second charge a thick, tall laser fires from the shoulder cannon across the whole screen; it cannot be blocked or jumped over, only ducked under. Afterwards the mech vents for 3 seconds: it takes 1.5× damage and can be thrown',
  },
  mech_overdrive: {
    name: 'Overdrive',
    notation: 'Auto · 10 s',
    desc: 'Cycle: the thrusters overload for 5 seconds, +40% movement speed to chase you down. Needs 5 mech pieces; cannot be broken off',
  },
};
