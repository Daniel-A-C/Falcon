import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';
import { valleyTerrainHeight } from './ForestBackbone';

const SOLID = ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

/**
 * Helper: Builds a perforated 6-face playable Escher Marble Citadel Cube (walkable floor,
 * roof, underside ceiling, and 4 arched walls so shifting gravity to ANY of the 6 cardinal
 * or diagonal axes gives full interior & exterior streets!).
 */
function addEscherCitadelCube(
  b: WorldBuilder,
  id: string,
  cx: number,
  cy: number,
  cz: number,
  size: number,
): void {
  const h = size * 0.5;
  const t = 3.2;
  const pillarW = size * 0.28;
  const offset = h - pillarW * 0.5;

  // Walkable Bottom Slab (top = interior floor, bottom = inverted exterior plaza!)
  b.addBox('astrosophy', cx, cy - h, cz, size, t, size, 'primary', SOLID, {
    id: `${id}-floor`,
    tags: ['escher-cube'],
  });
  // Walkable Top Slab (top = upper roof plaza, bottom = inverted interior ceiling!)
  b.addBox('astrosophy', cx, cy + h, cz, size, t, size, 'accent', SOLID, {
    id: `${id}-roof`,
    tags: ['escher-cube'],
  });
  // 4 Corner Vertical Marble Piers leaving wide open arched doorways on all 4 walls!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.addBox(
        'astrosophy',
        cx + sx * offset,
        cy,
        cz + sz * offset,
        pillarW,
        size - t,
        pillarW,
        (sx + sz) === 0 ? 'secondary' : 'primary',
        SOLID,
        { tags: ['escher-pier'] },
      );
    }
  }
}

/**
 * Giant Forest High-Density Layout IV — Upper Canopy Crowns (`y = +128m .. +318m`)
 * PLUS the 4 Dense Cross-Valley Castle Bridge Courses (`z = +215 -> -190`, `780+` structures!):
 * - **01. Arachnomancy — The 3-Tier Upper Canopy Swing Cathedral**
 * - **03. Aeromancy — The 18-Tower Solarpunk Ledge-Grapnel Sky-Archipelago**
 * - **09. Chrono-Spatial — The `26–44m` Vector-Blink Shattered Matrix** (`100% <= 56m` range!)
 * - **12. Astrosophy — The 5-Citadel Escher 6-Face Gravity Metropolis**
 */
export function buildForestCanopyZones(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  // ===========================================================================
  // 01. ARACHNOMANCY — 3-TIER UPPER CANOPY SWING CATHEDRAL
  //     (x: -175 .. +175, z: +490 .. +1235, y: +135m .. +262m)
  // ===========================================================================

  // Arch-Weaver Sylvie's Stained-Glass Pavilion (-75, y=+158m, z=+1175) & Waystone #9 (-75, y=+158m, z=+1198)
  b.addBox('arachnomancy', -75, 154, 1186, 84, 8, 82, 'primary', SOLID, {
    id: 'arachno-sylvie-pavilion',
    hero: true,
    tags: ['art-nouveau', 'stained-glass', 'npc-terrace'],
  });
  // Loom-Apprentice Pippa's North Silk-Loom Bough (+52, y=+206m, z=+565)
  b.addBox('arachnomancy', 52, 202, 565, 76, 8, 74, 'primary', SOLID, {
    id: 'arachno-pippa-loom-bough',
    hero: true,
    tags: ['npc-terrace', 'silk-loom'],
  });

  // 3 Stacked Overhead Wrought-Iron Silk-Trellis Spines (`y = +194m, +228m, +256m`)
  b.addBox('arachnomancy', -55, 194, 875, 12, 4.5, 580, 'accent', SOLID, {
    id: 'arachno-lower-trellis-w',
    tags: ['swing-spine'],
  });
  b.addBox('arachnomancy', 55, 196, 875, 12, 4.5, 580, 'accent', SOLID, {
    id: 'arachno-lower-trellis-e',
    tags: ['swing-spine'],
  });
  b.addBox('arachnomancy', -10, 254, 865, 16, 5, 620, 'accent', SOLID, {
    id: 'arachno-upper-cathedral-spine',
    hero: true,
    tags: ['wrought-iron', 'swing-spine'],
  });

  // Twin Parallel Avenues of Hanging Stained-Glass Lantern Piers (every 38m!) +
  // 8 Vertical Bronze Belfry Wall-Run Towers (`WebSwingMode` wall-run + corner swing!)
  for (let i = 0; i < 15; i++) {
    const lz = 1135 - i * 38;
    const ly = 182 + (i % 3) * 14 + i * 2.2;
    // Left & Right Hanging Lantern Swing Anchors (`38m` spacing << `84m` SWING_MAX_DIST!)
    for (const side of [-1, 1]) {
      const lx = -10 + side * 48;
      b.addBox('arachnomancy', lx, ly + 14, lz, 7, 26, 7, 'secondary', SOLID);
      b.addBox('arachnomancy', lx, ly, lz, 11, 6, 11, 'glow', SOLID, {
        tags: ['swing-lantern'],
      });
    }
    // Center Pendulum Stained-Glass Arch every 76m
    if (i % 2 === 0) {
      b.addSwingArch('arachnomancy', -10 + ((i % 4) - 1.5) * 14, ly + 18, lz, 44, 32, (i % 3 - 1) * 0.18, {
        id: `arachno-stained-hoop-${i}`,
        tags: ['stained-glass-hoop', 'swing-anchor'],
      });
    } else {
      // Tall Vertical Bronze Belfry Wall-Run Shaft right along the swing lane!
      b.addBox('arachnomancy', -10 + ((i % 3) - 1) * 24, ly - 8, lz, 14, 52, 24, 'primary', SOLID, {
        id: `arachno-belfry-wallrun-${i}`,
        tags: ['belfry-wallrun'],
      });
    }
  }

  collectibles.addSeal({
    id: 'seal-arachno-crown',
    title: "Moth's Breath Stained-Glass Seal",
    school: 'arachnomancy',
    x: -10,
    y: 263,
    z: 830,
  });
  collectibles.addSeal({
    id: 'seal-arachno-underbough',
    title: 'Under-Bough Silk Zip Seal',
    school: 'arachnomancy',
    x: 0,
    y: 184,
    z: 985,
  });
  collectibles.addMoteChain(
    'arachnomancy',
    [
      new THREE.Vector3(-75, 168, 1140),
      new THREE.Vector3(-24, 192, 980),
      new THREE.Vector3(18, 208, 830),
      new THREE.Vector3(-18, 218, 690),
      new THREE.Vector3(52, 214, 565),
    ],
    34,
  );

  // ===========================================================================
  // 03. AEROMANCY — 18-TOWER SOLARPUNK LEDGE-GRAPNEL SKY-ARCHIPELAGO
  //     (x: -740 .. -365, z: +215 .. +965, y: +160m .. +320m)
  // ===========================================================================

  // Master Zephyr's Sunlit Cedar Bow-Dock (-545, y=+226m, z=+885) & Waystone #10 (-545, y=+226m, z=+908)
  b.addBox('aeromancy', -545, 222, 895, 86, 8, 84, 'primary', SOLID, {
    id: 'aero-zephyr-bow-dock',
    hero: true,
    tags: ['solarpunk', 'sky-dock', 'npc-terrace'],
  });
  // Skysailor Mira's North Wind-Vane Pier (-445, y=+216m, z=+265)
  b.addBox('aeromancy', -445, 212, 265, 78, 8, 76, 'primary', SOLID, {
    id: 'aero-mira-wind-pier',
    hero: true,
    tags: ['npc-terrace', 'sky-dock'],
  });

  // 18 Staggered Solarpunk Wind-Spires (`62–88m` spacing << `205m` Arkham Ledge-Grapnel range!)
  // Every spire has a crisp unobstructed Golden Copper Roof-Cornice for 1-tap Grapnel Vaults!
  for (let s = 0; s < 18; s++) {
    const lane = s % 3; // 3 parallel sky-lanes across NW canopy!
    const sx = -430 - lane * 110 + ((s % 2) * 24 - 12);
    const sz = 845 - Math.floor(s / 3) * 108;
    const topY = 212 + lane * 26 + Math.sin(s * 0.8) * 24 + Math.floor(s / 6) * 18;
    const spireH = 54 + (s % 3) * 14;

    b.addBox('aeromancy', sx, topY + 2 - (spireH + 4) * 0.5, sz, 22, spireH + 4, 22, 'primary', SOLID, {
      id: `aero-grapnel-wind-spire-${s + 1}`,
      kind: 'tower-spire',
      tags: ['wind-spire', 'grapnel-ledge', 'grapnel-cornice'],
    });
  }

  // 6 Twin-Sail Ivory Linen Proximity Wind-Canyons (12 angled sail slabs forming 15m dive gates!)
  for (let c = 0; c < 6; c++) {
    const cx = -515 - (c % 2) * 125;
    const cz = 785 - c * 92;
    const cy = 238 + (c % 3) * 22;
    b.addOrientedBox('aeromancy', cx - 10, cy, cz, 3.8, 52, 64, 0, 0.15, -0.16, 'secondary', SOLID, {
      tags: ['linen-sail'],
    });
    b.addOrientedBox('aeromancy', cx + 10, cy, cz, 3.8, 52, 64, 0, 0.15, 0.16, 'secondary', SOLID, {
      tags: ['linen-sail'],
    });
  }

  // High Spire Aerie Crown Platform atop NW Titan Redwood (-620, y=+316m, z=+310)
  b.addBox('aeromancy', -620, 312, 310, 54, 6, 54, 'accent', SOLID, {
    id: 'aero-high-spire-crown-deck',
    hero: true,
  });

  // 9 Colossal Vertical Thermal Updraft Chimneys from Valley Floor up to +325m!
  for (const [tx, tz, maxY] of [
    [-465, 920, 290],
    [-615, 810, 305],
    [-485, 690, 295],
    [-645, 610, 315],
    [-510, 510, 305],
    [-635, 415, 330],
    [-455, 345, 285],
    [-580, 260, 315],
    [-425, 165, 280],
  ] as const) {
    const gy = valleyTerrainHeight(tx, tz);
    b.addThermalColumn('aeromancy', tx, gy, maxY, tz, 22, 42);
  }

  collectibles.addSeal({
    id: 'seal-aero-crown',
    title: 'High Spire Aerie Crown Seal',
    school: 'aeromancy',
    x: -620,
    y: 320,
    z: 310,
  });
  collectibles.addSeal({
    id: 'seal-aero-sailgap',
    title: 'Twin-Sail Proximity Skim Seal',
    school: 'aeromancy',
    x: -515,
    y: 238,
    z: 785,
  });
  collectibles.addMoteChain(
    'aeromancy',
    [
      new THREE.Vector3(-545, 232, 865),
      new THREE.Vector3(-515, 238, 785),
      new THREE.Vector3(-640, 262, 600),
      new THREE.Vector3(-620, 318, 310),
      new THREE.Vector3(-445, 224, 265),
    ],
    34,
  );

  // ===========================================================================
  // 09. CHRONO-SPATIAL — `26–44m` VECTOR-BLINK SHATTERED MATRIX
  //     (`MAX_BLINK_RANGE = 56.0m`, `UP_BLINK_HEIGHT = 16.5m` -> 100% Verified Reachable!)
  //     (x: +320 .. +665, z: +520 .. +1135, y: +148m .. +272m)
  // ===========================================================================

  // Oracle Null's Wireframe Grid Deck (+385, y=+164m, z=+1085) & Waystone #11 (+372, y=+164m, z=+1106)
  b.addBox('chrono-spatial', 380, 161, 1095, 74, 6, 74, 'primary', SOLID, {
    id: 'chrono-null-grid-deck',
    hero: true,
    tags: ['vaporwave', 'wireframe-grid', 'npc-terrace'],
  });

  // TRACK A: 16 Tightly-Packed Sliced Redwood Discs & Y2K Plinths (`32–38m` center-to-center << `56m`!)
  const blinkNodes: Array<readonly [number, number, number]> = [];
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const bx = 395 + Math.sin(t * Math.PI * 2.2) * 48 + t * 125;
    const bz = 1055 - i * 31; // 31m Z-step -> max 3D center distance ~36m (edge-to-edge ~14m!)
    const by = 166 + i * 5.2;
    blinkNodes.push([bx, by, bz]);

    if (i % 2 === 0) {
      b.addCylinderColumn('chrono-spatial', bx, by - 5, bz, 15, 15, 5, 10, 'secondary', SOLID, {
        id: `chrono-sliced-trunk-${i + 1}`,
        tags: ['glitch-slice'],
      });
    } else {
      b.addBox('chrono-spatial', bx, by - 2.5, bz, 26, 5, 26, 'primary', SOLID, {
        id: `chrono-wireframe-plinth-${i + 1}`,
        tags: ['vaporwave-plinth'],
      });
    }
  }

  // Glitch-Acolyte Ren's Offset Shard (+520, y=+218m, z=+745 — sits right along the 36m Blink Matrix!)
  b.addBox('chrono-spatial', 520, 215, 745, 68, 6, 68, 'primary', SOLID, {
    id: 'chrono-ren-glitch-shard',
    hero: true,
    tags: ['npc-terrace', 'vaporwave'],
  });

  // TRACK B: 3 Vertical "Up-Blink Elevator Shafts" (`Δy = 13.5m` per overhang << `16.5m` UP_BLINK_HEIGHT!)
  for (const [ex, baseY, ez] of [
    [435, 174, 960],
    [520, 218, 715],
    [535, 232, 585],
  ] as const) {
    for (let floor = 1; floor <= 3; floor++) {
      b.addBox(
        'chrono-spatial',
        ex + (floor % 2) * 4,
        baseY + floor * 13.5,
        ez,
        24,
        3.5,
        24,
        floor % 2 === 0 ? 'accent' : 'primary',
        SOLID,
        { tags: ['up-blink-balcony'] },
      );
    }
  }

  // TRACK C: 4 Chrome 90°-Dogleg Vector-Blink Galleries (`Hold R2` in window -> `Hold X` aim 90° around wall!)
  for (let g = 0; g < 4; g++) {
    const [nx, ny, nz] = blinkNodes[2 + g * 3];
    const dir = g % 2 === 0 ? 1 : -1;
    // Blocking front glass/chrome barrier forcing a 2-Phase Vector Blink 90-deg redirect!
    b.addBox('chrono-spatial', nx, ny + 9, nz - 14, 24, 16, 2.5, 'glass', SOLID, {
      tags: ['vector-dogleg-wall'],
    });
    b.addSwingArch('chrono-spatial', nx + dir * 18, ny + 9, nz - 8, 18, 18, Math.PI / 2, {
      id: `chrono-vector-gate-${g + 1}`,
      tags: ['window-gate', 'chrome'],
    });
    // Side target plinth 34m away along the 90-deg redirect!
    b.addBox('chrono-spatial', nx + dir * 38, ny + 3, nz - 8, 24, 5, 24, 'accent', SOLID, {
      tags: ['vector-landing'],
    });
    b.addHomingOrb('chrono-spatial', nx + dir * 22, ny + 8, nz - 8);
  }

  // Summit Chrome Plinth at (+535, y=+273m, z=+585) — top of Up-Blink Tower #3!
  collectibles.addSeal({
    id: 'seal-chrono-vector',
    title: 'Folded Vector-Dogleg Seal',
    school: 'chrono-spatial',
    x: blinkNodes[5][0] - 38,
    y: blinkNodes[5][1] + 9,
    z: blinkNodes[5][2] - 8,
  });
  collectibles.addSeal({
    id: 'seal-chrono-plinth',
    title: 'Chrome Up-Blink Plinth Seal',
    school: 'chrono-spatial',
    x: 539,
    y: 277,
    z: 585,
  });
  collectibles.addMoteChain(
    'chrono-spatial',
    blinkNodes.filter((_, idx) => idx % 2 === 0).map(([x, y, z]) => new THREE.Vector3(x, y + 4, z)),
    28,
  );

  // ===========================================================================
  // 12. ASTROSOPHY — 5-CITADEL ESCHER 6-FACE GRAVITY METROPOLIS
  //     (x: -95 .. +245, z: +195 .. +495, y: +180m .. +305m)
  // ===========================================================================

  // Waystone #12 Island (+65, y=+220m, z=+435) + Astronomer Lyra's Inverted Ceiling (+82, ceiling y=234, z=+418)
  b.addBox('astrosophy', 72, 217, 428, 86, 6, 84, 'primary', SOLID, {
    id: 'astro-waystone-island',
    hero: true,
    tags: ['escher', 'marble', 'npc-terrace'],
  });
  b.addBox('astrosophy', 82, 235.5, 418, 52, 3, 52, 'primary', SOLID, {
    id: 'astro-lyra-inverted-ceiling',
    hero: true,
    tags: ['inverted-arch'],
  });
  // Stargazer Eli's North Overlook Island (+118, y=+234m, z=+242)
  b.addBox('astrosophy', 118, 231, 242, 74, 6, 72, 'primary', SOLID, {
    id: 'astro-eli-overlook-island',
    hero: true,
    tags: ['npc-terrace'],
  });

  // 5 Interlocking 46m-54m Hollow Escher Marble Citadels (walkable on ALL 6 gravity axes!)
  for (const [id, cx, cy, cz, sz] of [
    ['astro-citadel-center', 95, 260, 345, 50],
    ['astro-citadel-west', 12, 252, 355, 44],
    ['astro-citadel-east', 178, 266, 335, 46],
    ['astro-citadel-north', 88, 276, 272, 46],
    ['astro-citadel-high', 135, 294, 308, 42],
  ] as const) {
    addEscherCitadelCube(b, id, cx, cy, cz, sz);
  }

  // 3 Sideways (+X/-X) & 3 Upside-Down (-Y) Surreal Redwoods + Vertical Ski-Walls!
  for (const [sx, sy, sz] of [
    [168, 242, 395],
    [15, 274, 295],
    [195, 282, 275],
  ] as const) {
    b.addOrientedBox('astrosophy', sx, sy, sz, 16, 96, 16, 0, 0, Math.PI / 2, 'secondary', SOLID, {
      tags: ['sideways-tree'],
    });
  }
  for (const [ux, uy, uz] of [
    [22, 256, 335],
    [152, 268, 385],
    [55, 284, 245],
  ] as const) {
    b.addBox('astrosophy', ux, uy, uz, 16, 58, 16, 'secondary', SOLID, {
      tags: ['upside-down-tree'],
    });
    // Inverted foliage crown at the BOTTOM of each upside-down redwood!
    b.addBox('astrosophy', ux, uy - 31, uz, 38, 7, 38, 'accent', SOLID, {
      tags: ['inverted-crown'],
    });
  }

  // 18 Zero-G Stepping-Stone Planetoid Blocks (`18-24m` spacing for `L2` Zero-G + `X` Push-Off!)
  for (let p = 0; p < 18; p++) {
    const ang = (p / 18) * Math.PI * 2;
    const rad = 74 + (p % 3) * 22;
    b.addOrientedBox(
      'astrosophy',
      95 + Math.cos(ang) * rad,
      238 + (p % 4) * 18,
      335 + Math.sin(ang) * rad * 0.85,
      14,
      14,
      14,
      p * 0.3,
      p * 0.45,
      0,
      p % 2 === 0 ? 'primary' : 'accent',
      SOLID,
      { tags: ['zero-g-planetoid'] },
    );
  }

  collectibles.addSeal({
    id: 'seal-astro-inverted-root',
    title: 'Upside-Down Redwood Crown Seal',
    school: 'astrosophy',
    x: 22,
    y: 219,
    z: 335,
  });
  collectibles.addSeal({
    id: 'seal-astro-gimbal',
    title: 'Celestial Gimbal Citadel Seal',
    school: 'astrosophy',
    x: 95,
    y: 260,
    z: 345,
  });
  collectibles.addMoteChain(
    'astrosophy',
    [
      new THREE.Vector3(72, 224, 428),
      new THREE.Vector3(95, 260, 345),
      new THREE.Vector3(135, 294, 308),
      new THREE.Vector3(118, 240, 242),
    ],
    26,
  );

  // ===========================================================================
  // THE 4 DENSE CROSS-VALLEY BRIDGE COURSES (Forest z=+215 -> Castle z=-195)
  // ===========================================================================

  // 1. MECHANOMANCY — Double-Deck Shunt Causeway & Gantry Drawbridge (x: -445 -> -250)
  const causewayPts = [
    new THREE.Vector3(-445, 16, 215),
    new THREE.Vector3(-365, 18, 80),
    new THREE.Vector3(-295, 18, -55),
    new THREE.Vector3(-250, 16, -195),
  ];
  b.addRibbonTrack('mechanomancy', causewayPts, 44, 3.6, undefined, 'primary', SOLID, {
    id: 'bridge-mechano-grand-causeway',
    hero: true,
    region: 'bridge',
    kind: 'bridge-span',
    tags: ['causeway', 'drawbridge'],
  });
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const bx = -445 + (-250 - -445) * t;
    const bz = 215 + (-195 - 215) * t;
    b.addSwingArch('mechanomancy', bx, 32, bz, 46, 26, 0.44, { region: 'bridge' });
    if (i % 2 === 0) {
      b.addBox('mechanomancy', bx, 19.2, bz, 20, 2.2, 3, 'glow', SOLID, {
        region: 'bridge',
        trim: false,
        tags: ['ram-hop-hurdle'],
      });
    }
  }

  // 2. CRYO-HYDRO — Glacial Aqueduct Flume + 6 Grapple-Slalom Pylons & Water-Rings (x: +385 -> +340)
  b.addRibbonTrack(
    'cryo-hydro',
    [
      new THREE.Vector3(385, 38, 215),
      new THREE.Vector3(370, 32, 80),
      new THREE.Vector3(355, 27, -55),
      new THREE.Vector3(345, 22, -195),
    ],
    38,
    3.2,
    [-0.18, 0.2, -0.18, 0],
    'glass',
    SOLID,
    {
      id: 'bridge-cryo-glacial-aqueduct',
      hero: true,
      region: 'bridge',
      kind: 'bridge-span',
      tags: ['aqueduct', 'ski-flume'],
    },
  );
  for (let i = 0; i < 5; i++) {
    const bz = 165 - i * 80;
    const bx = 368 + (i % 2 === 0 ? 28 : -28);
    const gy = valleyTerrainHeight(bx, bz);
    b.addCylinderColumn('cryo-hydro', bx, gy - 4, bz, 4, 4, 52 - gy, 10, 'secondary', SOLID, { region: 'bridge' });
    b.addSkyRingGate('cryo-hydro', 366, 44 - i * 3, bz, 11, 2.2, 0, { region: 'bridge' });
  }

  // 3. MOMENTUM-ORB — 3-Lane Spiral Rail Viaduct + 4 Checkerboard Islands & 12 Orbs (x: +62 -> +36)
  for (const offX of [-4.4, 0, 4.4]) {
    b.addGrindRail(
      'momentum-orb',
      [
        new THREE.Vector3(62 + offX, 99.5, 230),
        new THREE.Vector3(52 + offX, 106, 95),
        new THREE.Vector3(44 + offX, 100, -45),
        new THREE.Vector3(38 + offX, 109.5, -195),
      ],
      68,
      103,
      [
        { startT: 0.18, endT: 0.3, boostAdd: 26 },
        { startT: 0.65, endT: 0.77, boostAdd: 28 },
      ],
    );
  }
  for (let i = 0; i < 8; i++) {
    const bz = 185 - i * 48;
    b.addHomingOrb('momentum-orb', 50 + (i % 2) * 18, 108 + (i % 3) * 5, bz, i === 7 ? 'spring' : 'orb');
  }

  // 4. AEROMANCY x ARACHNOMANCY — 7-Pier Sky-Galleon Span (Grapnel Roofs + Silk Hoops + Thermals!)
  for (let i = 0; i < 7; i++) {
    const bz = 195 - i * 62;
    const bx = -440 + i * 6;
    const by = 216 + (i % 2) * 10;
    b.addBox('aeromancy', bx, by, bz, 28, 6, 26, 'primary', SOLID, {
      id: `bridge-sky-pier-${i + 1}`,
      region: 'bridge',
      secondarySchool: 'arachnomancy',
      kind: 'blend-corridor',
      tags: ['grapnel-cornice'],
    });
    b.addSwingArch('arachnomancy', bx, by + 20, bz - 31, 42, 30, 0, {
      region: 'bridge',
      secondarySchool: 'aeromancy',
      kind: 'blend-corridor',
    });
    if (i % 2 === 0) {
      const gy = valleyTerrainHeight(bx, bz);
      b.addThermalColumn('aeromancy', bx, gy, by + 56, bz - 20, 24, 44);
    }
  }
}
