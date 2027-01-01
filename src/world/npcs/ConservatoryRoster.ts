import type { SchoolId } from '../WorldTypes';

export type NpcRole = 'teacher' | 'student' | 'castle-rival' | 'chancellor';

export type NpcIdleStyle =
  | 'normal'
  | 'bounce'
  | 'pace'
  | 'hover'
  | 'glitch-blink'
  | 'burrow-pop'
  | 'inverted';

export interface NpcSpec {
  readonly id: string;
  readonly name: string;
  readonly school: SchoolId;
  readonly role: NpcRole;
  readonly landmark: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly idle: NpcIdleStyle;
  /** If false, keeps exact authored Y (e.g. mid-air hovering or inverted ceiling NPCs). */
  readonly snapToGround?: boolean;
  readonly dialogue: string;
}

/**
 * Complete 37-NPC Arcana Conservatory Roster synced to the High-Density Layout:
 * - 24 Giant Forest NPCs (12 School Teachers + 12 Students, verbatim from Master Design Doc)
 * - 12 Grand Castle Senior Wing Rivals (telegraphing cross-school Castle combo transitions)
 * - 1 Arch-Chancellor Solis at the +460m Conservatory Apex
 */
export const CONSERVATORY_NPCS: readonly NpcSpec[] = [
  // =========================================================================
  // GIANT FOREST — 12 SCHOOLS (12 TEACHERS + 12 STUDENTS = 24 NPCs)
  // =========================================================================

  // 01. Arachnomancy — The Upper Canopy Conservatory
  {
    id: 'sylvie',
    name: 'Arch-Weaver Sylvie',
    school: 'arachnomancy',
    role: 'teacher',
    landmark: 'Upper Canopy Conservatory',
    x: -75,
    y: 162,
    z: 1176,
    idle: 'normal',
    dialogue:
      'Do not fight the drop, initiate. A web is not a rope to pull—it is a pendulum to sing with. Release at the crest, and the canopy will catch you.',
  },
  {
    id: 'pippa',
    name: 'Loom-Apprentice Pippa',
    school: 'arachnomancy',
    role: 'student',
    landmark: 'Upper Canopy Conservatory',
    x: 52,
    y: 210,
    z: 565,
    idle: 'normal',
    dialogue:
      "Tip? If you jump right as your swing peaks, you can throw yourself straight into a wingsuit glide. Sylvie calls it 'the moth's breath.' I call it really fun.",
  },

  // 02. Kinesis — The Sunken Monolith
  {
    id: 'vex',
    name: 'Coach Vex',
    school: 'kinesis',
    role: 'teacher',
    landmark: 'The Sunken Monolith',
    x: -292,
    y: 40,
    z: 865,
    idle: 'pace',
    dialogue:
      "Concrete doesn't care about your feelings, kid. Orange means climb, kick, or vault. Never stop moving. Flow is the only law.",
  },
  {
    id: 'jax',
    name: 'Rookie Jax',
    school: 'kinesis',
    role: 'student',
    landmark: 'The Sunken Monolith',
    x: -345,
    y: 116,
    z: 620,
    idle: 'normal',
    dialogue:
      "Don't treat parkour like the main event—use it to save a bad landing. Wall-kick out of a missed swing and you keep half your speed.",
  },

  // 03. Aeromancy — The High Spire Aerie
  {
    id: 'zephyr',
    name: 'Master Zephyr',
    school: 'aeromancy',
    role: 'teacher',
    landmark: 'The High Spire Aerie',
    x: -545,
    y: 230,
    z: 885,
    idle: 'normal',
    dialogue:
      "Wings don't make you fly—they make falling a conversation. Dive to earn your speed, level out to trade it for distance, and flare the chute when you want the view.",
  },
  {
    id: 'mira',
    name: 'Skysailor Mira',
    school: 'aeromancy',
    role: 'student',
    landmark: 'The High Spire Aerie',
    x: -445,
    y: 220,
    z: 265,
    idle: 'normal',
    dialogue:
      "If you pull your grapple-zip mid-glide, you can punch straight through a flat gap without losing altitude. It's basically cheating.",
  },

  // 04. Cryo-Hydro — The Glassy Meadow
  {
    id: 'glint',
    name: 'Professor Glint',
    school: 'cryo-hydro',
    role: 'teacher',
    landmark: 'The Glassy Meadow',
    x: 238,
    y: 72,
    z: 1438,
    idle: 'normal',
    dialogue:
      'Friction is a legacy problem! Engage zero-drag slide on the down-slope, toggle instant-grip to carve your turn, and let the meadow carry you forward!',
  },
  {
    id: 'leo',
    name: 'Skater Leo',
    school: 'cryo-hydro',
    role: 'student',
    landmark: 'The Glassy Meadow',
    x: 475,
    y: 54,
    z: 1055,
    idle: 'normal',
    dialogue:
      "Switch from frictionless to instant-grip for half a second at the bottom of a bowl—you'll snap cleanly around the curve without flying off the hill.",
  },

  // 05. Geomancy — The Rolling Root-Waves
  {
    id: 'bramble',
    name: 'Dame Bramble',
    school: 'geomancy',
    role: 'teacher',
    landmark: 'The Hollowed Root-Warrens',
    x: -125,
    y: 22,
    z: 1468,
    idle: 'normal',
    dialogue:
      'Sky wizards act so proud! The earth is softer than air once you spin hard enough. Dive straight into the loam, steer the surge, and burst out twice as fast!',
  },
  {
    id: 'moss',
    name: 'Burrower Moss',
    school: 'geomancy',
    role: 'student',
    landmark: 'The Hollowed Root-Warrens',
    x: -288,
    y: 80,
    z: 1175,
    idle: 'burrow-pop',
    dialogue:
      "Aim your dig at a shallow downward angle near a hill edge. You'll build surge and rocket back into the air like a trout!",
  },

  // 06. Alchemy — The Bubbling Vat-Glade
  {
    id: 'pip',
    name: 'Alchemist Pip',
    school: 'alchemy',
    role: 'teacher',
    landmark: 'The Bubbling Vat-Glade',
    x: 316,
    y: 38,
    z: 772,
    idle: 'bounce',
    dialogue:
      'Oops—spill! Lucky for you, my non-Newtonian miracle bounces back harder the faster you hit it! Slam down from orbit and watch yourself kiss the clouds!',
  },
  {
    id: 'tobi',
    name: 'Mixer Tobi',
    school: 'alchemy',
    role: 'student',
    landmark: 'The Bubbling Vat-Glade',
    x: 435,
    y: 100,
    z: 452,
    idle: 'normal',
    dialogue:
      "Combining a Gravity Rush drop straight onto magenta gel? Best height gain in the whole valley. Just don't forget to open your chute.",
  },

  // 07. Pyro-Acoustics — The Resonance Amphitheater
  {
    id: 'thorne',
    name: 'Magister Thorne',
    school: 'pyro-acoustics',
    role: 'teacher',
    landmark: 'The Resonance Amphitheater',
    x: -24,
    y: 40,
    z: 1132,
    idle: 'normal',
    dialogue:
      'Movement without punctuation is merely stumbling. Detonate a shockwave at your back—let the brass ring announce your departure!',
  },
  {
    id: 'clara',
    name: 'Chime-Bearer Clara',
    school: 'pyro-acoustics',
    role: 'student',
    landmark: 'The Resonance Amphitheater',
    x: -8,
    y: 60,
    z: 956,
    idle: 'normal',
    dialogue:
      'Angle your shockwave slightly downward while mid-air. It gives you a crisp horizontal punch and resets your fall arc.',
  },

  // 08. Astrolabe — The Launch Clearing
  {
    id: 'hal',
    name: 'Flight Director Hal',
    school: 'astrolabe',
    role: 'teacher',
    landmark: 'The Launch Clearing',
    x: 640,
    y: 68,
    z: 632,
    idle: 'normal',
    dialogue:
      "Flight check: thrusters are primed, fuel is finite. Feather your bursts—short, controlled burns over flat gaps. Over-burn and you're hiking.",
  },
  {
    id: 'nora',
    name: 'Cadet Nora',
    school: 'astrolabe',
    role: 'student',
    landmark: 'The Launch Clearing',
    x: 735,
    y: 146,
    z: 335,
    idle: 'normal',
    dialogue:
      'Touch a rail or skim close to a cliff face to flash-refill your tank faster than hovering in open air.',
  },

  // 09. Chrono-Spatial — The Shifted Glade
  {
    id: 'null',
    name: 'Oracle Null',
    school: 'chrono-spatial',
    role: 'teacher',
    landmark: 'The Shifted Glade',
    x: 385,
    y: 168,
    z: 1088,
    idle: 'hover',
    dialogue:
      'Distance is polite fiction. Mark the grid. Snap across. Your velocity survives the fold—spend it wisely.',
  },
  {
    id: 'ren',
    name: 'Glitch-Acolyte Ren',
    school: 'chrono-spatial',
    role: 'student',
    landmark: 'The Shifted Glade',
    x: 520,
    y: 222,
    z: 745,
    idle: 'glitch-blink',
    dialogue:
      "Blink before you hit a wall while spinning or digging—you'll keep every drop of speed and pop out on the far side facing forward.",
  },

  // 10. Momentum-Orb — The Speedway Rings
  {
    id: 'turbo',
    name: 'Coach Turbo',
    school: 'momentum-orb',
    role: 'teacher',
    landmark: 'The Speedway Rings',
    x: -30,
    y: 52,
    z: 732,
    idle: 'pace',
    dialogue:
      'Lock onto the target, tuck into a ball, and launch! Every bounce chains into the next—hit the hoops, keep the combo meter screaming!',
  },
  {
    id: 'kai',
    name: 'Runner Kai',
    school: 'momentum-orb',
    role: 'student',
    landmark: 'The Speedway Rings',
    x: 62,
    y: 102,
    z: 265,
    idle: 'pace',
    dialogue:
      'Chain a homing-bounce straight off a floating ring into a Web-Swing—the lock-on burst gives your arc instant max speed.',
  },

  // 11. Mechanomancy — The Timber Foundry
  {
    id: 'gears',
    name: 'Foreman Gears',
    school: 'mechanomancy',
    role: 'teacher',
    landmark: 'The Timber Foundry',
    x: -472,
    y: 18,
    z: 1192,
    idle: 'normal',
    dialogue:
      "She's heavy, she's loud, and she'll eat any gap you throw at her. Summon her on the straightaway, build redline—and when you eject, don't waste the kick!",
  },
  {
    id: 'sam',
    name: 'Grease-Monkey Sam',
    school: 'mechanomancy',
    role: 'student',
    landmark: 'The Timber Foundry',
    x: -575,
    y: 32,
    z: 495,
    idle: 'normal',
    dialogue:
      'Ejecting off a sloped ramp with full boost launches you higher than any gel pad. Pop straight into your wingsuit at the peak!',
  },

  // 12. Astrosophy — The Inverted Grove
  {
    id: 'lyra',
    name: 'Astronomer Lyra',
    school: 'astrosophy',
    role: 'teacher',
    landmark: 'The Inverted Grove',
    x: 82,
    y: 230,
    z: 418,
    idle: 'inverted',
    snapToGround: false,
    dialogue:
      'Down is merely a habit. Point your gaze where you wish to fall, let the stars rotate the world, and catch yourself in zero-G when you need to breathe.',
  },
  {
    id: 'eli',
    name: 'Stargazer Eli',
    school: 'astrosophy',
    role: 'student',
    landmark: 'The Inverted Grove',
    x: 118,
    y: 238,
    z: 242,
    idle: 'normal',
    dialogue:
      'Tilt gravity sideways along the Castle walls to turn a dead-end cliff into a downhill Tribes slide.',
  },

  // =========================================================================
  // GRAND CASTLE — 12 SENIOR WING RIVALS + ARCH-CHANCELLOR SOLIS (13 NPCs)
  // =========================================================================
  {
    id: 'vance',
    name: 'Outrider Vance',
    school: 'mechanomancy',
    role: 'castle-rival',
    landmark: 'Sub-Basement Eject Shaft',
    x: -255,
    y: -22,
    z: -585,
    idle: 'normal',
    dialogue:
      "Redline through the sub-tunnel and charge your catapult under the skylight shaft—you'll blast straight up into the Kinesis battlements!",
  },
  {
    id: 'hollis',
    name: 'Sapper Hollis',
    school: 'geomancy',
    role: 'castle-rival',
    landmark: 'Crypt Curtain Foundations',
    x: 145,
    y: -12,
    z: -475,
    idle: 'burrow-pop',
    dialogue:
      'Why take the stairs? Every mossy buttress on this fortress is solid loam—melt into the foundation and swim straight up to the stained glass!',
  },
  {
    id: 'soren',
    name: 'Wave-Runner Soren',
    school: 'cryo-hydro',
    role: 'castle-rival',
    landmark: 'Glacial Courtyard Bowl',
    x: 345,
    y: 34,
    z: -485,
    idle: 'normal',
    dialogue:
      "Catch the Art Deco brass balcony blast and land ski-first into our glass aqueduct—you'll hit three hundred before the courtyard!",
  },
  {
    id: 'nyx',
    name: 'Traceur Nyx',
    school: 'kinesis',
    role: 'castle-rival',
    landmark: 'West Dry-Dock Battlements',
    x: -435,
    y: 98,
    z: -745,
    idle: 'pace',
    dialogue:
      'The Castle architects hated straight stairs. Good! Wall-kick between the concrete buttresses and vault the crane boom into the Windmill Keep.',
  },
  {
    id: 'dash',
    name: 'Bell-Striker Dash',
    school: 'momentum-orb',
    role: 'castle-rival',
    landmark: 'Spiral Bell Rampart',
    x: 38,
    y: 112,
    z: -395,
    idle: 'pace',
    dialogue:
      'Grind the outer bell-rail at full combo and homing-chain the bronze chimes—it slingshots you right into the Clocktower atrium!',
  },
  {
    id: 'brass',
    name: 'Cantor Brass',
    school: 'pyro-acoustics',
    role: 'castle-rival',
    landmark: 'Central Rotunda Oculus',
    x: 0,
    y: 72,
    z: -815,
    idle: 'normal',
    dialogue:
      "Three sticky charges on the golden sunburst seal! Look straight up through the oculus and fire—you'll clear three castle stories in one chord!",
  },
  {
    id: 'fiz',
    name: 'Catalyst Fiz',
    school: 'alchemy',
    role: 'castle-rival',
    landmark: 'Skylight Testing Atrium',
    x: 435,
    y: 92,
    z: -775,
    idle: 'bounce',
    dialogue:
      "Drop from the Observatory gantry straight onto the big magenta vat! Just aim for the open skylight or you'll bounce all afternoon!",
  },
  {
    id: 'rhea',
    name: 'Gale-Captain Rhea',
    school: 'aeromancy',
    role: 'castle-rival',
    landmark: 'Windmill Keep Sky-Dock',
    x: -385,
    y: 236,
    z: -985,
    idle: 'normal',
    dialogue:
      "Hook a Ledge-Grapnel onto the upper windmill spar and tap overdrive—you'll vault clear across to the Clocktower spire!",
  },
  {
    id: 'echo',
    name: 'Phase-Walker Echo',
    school: 'chrono-spatial',
    role: 'castle-rival',
    landmark: 'Broken Mirror Gallery',
    x: 365,
    y: 244,
    z: -1020,
    idle: 'hover',
    dialogue:
      'Half this gallery fell into yesterday. Lock a Vector Blink through the mirror frame and redirect ninety degrees up toward the Floating Keep!',
  },
  {
    id: 'sol',
    name: 'Navigator Sol',
    school: 'astrolabe',
    role: 'castle-rival',
    landmark: 'Observatory Gantry Dome',
    x: 295,
    y: 268,
    z: -695,
    idle: 'normal',
    dialogue:
      'Air gets thin up by the Floating Keep. Hover-lock on the brass astrolabe platforms to refuel, then quick-surge across the void!',
  },
  {
    id: 'iris',
    name: 'Bell-Weaver Iris',
    school: 'arachnomancy',
    role: 'castle-rival',
    landmark: 'Clocktower Belfry Spire',
    x: -65,
    y: 349,
    z: -1055,
    idle: 'normal',
    dialogue:
      "Dual-web the twin clock arches and release at twelve o'clock—nothing in the Conservatory swings higher!",
  },
  {
    id: 'ori',
    name: 'Star-Keeper Ori',
    school: 'astrosophy',
    role: 'castle-rival',
    landmark: 'Inverted Grand Staircase',
    x: 55,
    y: 378,
    z: -1165,
    idle: 'inverted',
    snapToGround: false,
    dialogue:
      'The final staircase only leads up if you fall up. Flip your star-compass and walk the underside of the Floating Keep!',
  },
  {
    id: 'solis',
    name: 'Arch-Chancellor Solis',
    school: 'conservatory',
    role: 'chancellor',
    landmark: 'The Conservatory Apex (+460m)',
    x: 0,
    y: 464,
    z: -1238,
    idle: 'hover',
    dialogue:
      'Twelve rival schools, twelve arguing philosophies—yet in motion, they are one spell. Welcome to the Apex of the Conservatory, Initiate!',
  },
];
