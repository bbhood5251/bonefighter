// 成套配装的英文（按 id）。blurb 里的招式名要和招式 / 技能的英文表对得上。
import type { Kit } from '../../data/kits';

type En = Partial<Pick<Kit, 'name' | 'blurb' | 'tagline'>>;

export const EN_KITS: Record<string, En> = {
  flame: {
    name: 'Blaze Fist',
    blurb: 'Hadou Wave · Blaze Wave, Rising Dragon · Flame Dragon Fist, Handstand Spin, Mawashi Uke, Bone Kick',
    tagline: 'A brawler who meets you head-on with burning fists and feet',
  },
  ninja: {
    name: 'Gale Ninja',
    blurb: 'Whirlwind Kick, Shuriken, Air Shuriken, Fuma Shuriken, Wind Dance, Wind Ride, Substitution, Shadow Clone, Backstab, Hawk Dive Kick, Slide, Gale Kicks, Sway, Roll, Mikiri',
    tagline: 'Comes and goes like the wind: shuriken on the ground, full air combos in the sky',
  },
  juggernaut: {
    name: 'Juggernaut',
    blurb: 'Flying Dropkick, Suplex, Iron Shoulder, Pendulum, Greatsword, Blade Reflect, Heaven Piercer, Suppression, Super Armor, Deflect',
    tagline: 'A walking tin can with a greatsword: eats a hit, then hits back',
  },
  bulwark: {
    name: 'Bulwark',
    blurb: 'Shield Guard, Iron Wall, Shield Charge, Charge Slide, Shield Leap, Suplex, Crush, Deflect, Parry, Auto Heal, Iron Shoulder, Flying Dropkick',
    tagline: 'An iron guard with a tower shield on his back: blocks with it, charges behind it, the hardest kit to break through',
  },
  power: {
    name: 'Steelsworn Power Armor',
    blurb: 'Jet Jump, Shoulder Cannon, Wrist Cannon, Overload, Flying Dropkick, Suplex, Iron Shoulder, Pendulum, Super Armor, Auto Heal, Deflect',
    tagline: 'Heavy armor with a jump pack: a tank that flies',
  },
  waltz: {
    name: 'Iron Waltz',
    blurb: 'Wheel Rush, Blade Wheel Kick, Spinning Palm, Ground Blade Flip, Air Blade Spin, Thunder Heel, Reading Palm, Afterimage Step, Thousand Blade Dance, Mikiri, Hawk Dive Kick',
    tagline: 'Cyborg on skates: reads you, slips past, spin-kicks',
  },
  azure_cut: {
    name: 'Azure Star Gunner (Cutout)',
    blurb: 'Slap, Elbow, Leg Check, Push Kick, Low Sweep, Burst Fire, Heavy Snipe, Jumping Burst, Focus Laser Cannon',
    tagline: 'Experimental character assembled from cropped bitmap art',
  },
  azure: {
    name: 'Azure Star Gunner',
    blurb: 'Slap, Elbow, Leg Check, Push Kick, Low Sweep, Burst Fire, Heavy Snipe, Jumping Burst, Focus Laser Cannon',
    tagline: 'Girl with a morphing gun: burst pressure, a kneeling guard-breaking snipe, and a one-bar laser',
  },
  blood: {
    name: 'Blood Claw',
    blurb: 'Lifesteal, Blood Kill, Pounce Strike, Combo Punch I · Combo Punch II · Sky Rend, Combo Punch III, Pouncing Claw, Double Jump',
    tagline: 'A beast that chains steel-claw combos and drinks blood to keep going',
  },
  exorcist: {
    name: 'Silversworn Exorcist',
    blurb: 'Oath Awakening, Wave Sword, Demonbane Ascension, Stigmata Thrust, Greatsword, Suplex, Iron Shoulder, Super Armor',
    tagline: 'A swordswoman with an exorcist greatsword, strong and quick; her charged thrust cannot be blocked',
  },
  crimson: {
    name: 'Crimson Mage',
    blurb: 'Hadou Wave · Blaze Wave, Flame Pillar, Fire Mine, Magic Shield, Blink, Flame Bind, Flame Bullet, Flame Dragon Wave',
    tagline: 'A long-range mage who commands fire',
  },
  hunyuan: {
    name: 'Hunyuan Tai Chi',
    blurb: 'Probing Palm, Double Push, Golden Rooster, White Crane Kick, Heaven-Lifting Palm, Snake Creeps Down, Soaring Heel Kick, Yielding Push Hands, Single Whip, Cloud Hands, Through-Arm Cleave',
    tagline: 'A quick, hard-to-kill Tai Chi fighter: yield to the attack, then Single Whip into Cloud Hands',
  },
  ma_dashuai: {
    name: 'Master Ma',
    blurb: 'Probing Palm, Chain Whip, Golden Rooster, White Crane Kick, Heaven-Lifting Palm, Snake Creeps Down, Soaring Heel Kick, Three Whips, Four Whips, Five Whips, Receive Transform Release, Thunder Mantle, Pounce Strike',
    tagline: 'Tai Chi grandmaster: turns your force against you and pushes you off the stage',
  },
  colossus: {
    name: 'Colossus MK-IX',
    blurb: 'Straight Punch, Iron Fist, Front Kick, Ground Quake, Leg Flamers, Jet Punch, Back Missiles, Force Shield, Overdrive, Full-Screen Cannon, Armor Recoil',
    tagline: 'A super-heavy armored mech: it cannot jump or be staggered, and every close hit launches you. Hit and run'
  },
};
