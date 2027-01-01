import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';

export const INITIATION_SPAWN = new THREE.Vector3(0, 41.2, 1560);

const GROUND_FLAGS =
  ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussian2D(
  wx: number,
  wz: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
): number {
  const dx = (wx - cx) / rx;
  const dz = (wz - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

/**
 * Authoritative continuous Multi-Biome Valley & Castle Terrain Heightfield (`y` in `-36m .. +84m`).
 * Replaces 100% of flat `y = 0` ground boxes so EVERY square meter of the Conservatory floor
 * is a rolling ski hill, Phase-Swim wave-swale, rally dirt berm, sunken river gorge, or castle crag!
 */
export function valleyTerrainHeight(wx: number, wz: number): number {
  // Base organic rolling hills everywhere (zero dead-flat planes!)
  const macroRoll =
    Math.sin(wx * 0.0145 + 0.4) * Math.cos(wz * 0.0135 - 0.25) * 9.5 +
    Math.cos((wx * 0.72 + wz * 0.68) * 0.022) * 5.8 +
    Math.sin((wx * 0.55 - wz * 0.85) * 0.036) * 3.2 +
    10.5;

  // 1. South Initiation Amphitheater Ridge (z > +1440 rises naturally to +28..+36m)
  const southRidge = smoothstep(1400, 1590, wz) * 20.0;

  // 2. SW Geomancy Rolling Loam Wave-Valley (x in [-410..-30], z in [+1120..+1490])
  //    Smooth sunken wave swale (-22m .. +14m) with high-frequency sinusoidal loam dunes!
  const geoMask =
    smoothstep(-430, -330, wx) *
    (1 - smoothstep(-95, -20, wx)) *
    smoothstep(1090, 1170, wz) *
    (1 - smoothstep(1445, 1515, wz));
  const geoWaves =
    -24.0 +
    Math.sin(wz * 0.056 + wx * 0.018) * 10.5 +
    Math.cos(wx * 0.048) * 5.5;

  // 3. SE Cryo-Hydro Frutiger Aero Multi-Bowl Alpine Park (x in [+45..+880], z in [+820..+1510])
  const cryoMask =
    smoothstep(35, 135, wx) *
    (1 - smoothstep(790, 895, wx)) *
    smoothstep(790, 885, wz) *
    (1 - smoothstep(1445, 1525, wz));
  const cryoBowl =
    (0.5 + 0.5 * Math.sin(wx * 0.017 + 0.5) * Math.cos(wz * 0.016 - 0.35)) * 54.0 +
    (0.5 + 0.5 * Math.cos((wx * 0.78 - wz * 0.88) * 0.024)) * 24.0 +
    Math.sin(wz * 0.044) * 6.0;

  // 4. Cross-Valley River Gorge Chasm (z in [-185..+195] drops smoothly to -28m!)
  const gorgeMask =
    smoothstep(-215, -105, wz) * (1 - smoothstep(105, 215, wz));
  const gorgeDepth = -34.0 + Math.sin(wx * 0.028) * 4.5;

  // 5. Grand Castle Rising Crag Foothills (z < -195 climbs toward North Citadel + Sub-Basins)
  const castleRise = (1 - smoothstep(-1320, -210, wz)) * 26.0;
  // Smooth sunken trenches for Mechanomancy Sub-Basement (-255, -490) & Geomancy Crypt (+145, -490)
  const mechSubTrench = -42.0 * gaussian2D(wx, wz, -255, -490, 95, 210);
  const geoCryptTrench = -40.0 * gaussian2D(wx, wz, 145, -490, 95, 165);

  let h = macroRoll + southRidge + castleRise + mechSubTrench + geoCryptTrench;
  h = h * (1 - geoMask) + geoWaves * geoMask;
  h = h + cryoBowl * cryoMask;
  h = h * (1 - gorgeMask) + gorgeDepth * gorgeMask;
  return h;
}

/**
 * 14 Colossal Titan Redwood Trunks (245m–316m tall) compacted into a tight, zero-gap
 * `1.6 km × 1.4 km` Giant Forest canopy lattice framing the Grand Castle sightline!
 */
export const TITAN_REDWOODS: ReadonlyArray<{
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly rBot: number;
  readonly rTop: number;
  readonly height: number;
}> = [
  { id: 'redwood-sw-sentinel', x: -215, z: 1390, rBot: 22, rTop: 15, height: 248 },
  { id: 'redwood-se-sentinel', x: 205, z: 1390, rBot: 22, rTop: 15, height: 248 },
  { id: 'redwood-foundry-s', x: -460, z: 1120, rBot: 25, rTop: 17, height: 272 },
  { id: 'redwood-aerie-w', x: -690, z: 820, rBot: 26, rTop: 18, height: 294 },
  { id: 'redwood-monolith-nw', x: -420, z: 580, rBot: 25, rTop: 17, height: 302 },
  { id: 'redwood-aerie-crown', x: -620, z: 310, rBot: 27, rTop: 19, height: 316 },
  { id: 'redwood-canopy-cw', x: -175, z: 980, rBot: 24, rTop: 16, height: 268 },
  { id: 'redwood-canopy-ce', x: 175, z: 990, rBot: 24, rTop: 16, height: 268 },
  { id: 'redwood-speedway-w', x: -165, z: 540, rBot: 25, rTop: 17, height: 284 },
  { id: 'redwood-speedway-e', x: 175, z: 540, rBot: 25, rTop: 17, height: 284 },
  { id: 'redwood-alchemy-ne', x: 470, z: 540, rBot: 24, rTop: 16, height: 266 },
  { id: 'redwood-astrolabe-e', x: 690, z: 430, rBot: 26, rTop: 18, height: 278 },
  { id: 'redwood-chrono-e', x: 540, z: 890, rBot: 24, rTop: 16, height: 278 },
  { id: 'redwood-gateway-n', x: -20, z: 275, rBot: 24, rTop: 16, height: 290 },
];

/**
 * 48 Secondary Elder Redwoods (95m–188m tall) filling every seam between the 14 Titans
 * so players NEVER cross empty air or bare ground anywhere in the Giant Forest!
 */
export const ELDER_REDWOODS: ReadonlyArray<
  readonly [number, number, number, number]
> = [
  // South Overlook & Rim Grove (z = 1260..1510)
  [-95, 1465, 9.5, 132], [95, 1465, 9.5, 132], [-340, 1445, 11, 148], [340, 1455, 11, 146],
  [-495, 1340, 12, 162], [-330, 1255, 10, 138], [-95, 1245, 10, 144], [95, 1250, 10, 144],
  [335, 1280, 11, 152], [585, 1350, 12, 158], [755, 1240, 11, 148], [-660, 1220, 12, 164],
  // Mid-South Seam Ring (z = 940..1200)
  [-795, 1030, 12, 170], [-585, 980, 11, 158], [-320, 1085, 10, 148], [-305, 910, 10.5, 154],
  [-65, 1110, 9.5, 136], [75, 1115, 9.5, 136], [315, 1085, 11, 156], [465, 1135, 11, 160],
  [685, 1045, 12, 168], [820, 940, 11, 152], [-835, 720, 12, 174], [-555, 725, 11, 166],
  // Mid-North Forest Matrix (z = 580..900)
  [-285, 745, 10.5, 162], [-80, 765, 9.5, 146], [85, 770, 9.5, 148], [295, 845, 11, 162],
  [395, 745, 10.5, 158], [645, 715, 11.5, 168], [810, 685, 11, 160], [-745, 540, 12, 182],
  [-295, 555, 10.5, 164], [-65, 610, 9.5, 152], [75, 615, 9.5, 152], [325, 605, 11, 164],
  // North Canopy Rim & Gorge Brow (z = 225..520)
  [590, 520, 11, 168], [815, 495, 11.5, 172], [-775, 340, 12, 186], [-485, 395, 11.5, 178],
  [-305, 365, 11, 172], [-155, 340, 10, 166], [135, 355, 10.5, 168], [295, 385, 11, 170],
  [455, 330, 11, 166], [625, 295, 11.5, 174], [785, 290, 11, 164], [-625, 205, 10.5, 156],
];

/**
 * Builds the continuous sculpted Multi-Biome Valley & Castle Terrain, the packed
 * Initiation Overlook Playground, 62 Titan & Elder Redwoods (with concave Phase-Swim
 * root gussets & multi-tier spiral bough decks!), and dense Gorge/Inter-Zone connectors.
 */
export function buildForestBackbone(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  const cMoss = new THREE.Color('#2d5a27');
  const cLoam = new THREE.Color('#7c2d12');
  const cOchre = new THREE.Color('#b45309');
  const cLagoon = new THREE.Color('#0891b2');
  const cAqua = new THREE.Color('#22d3ee');
  const cFrost = new THREE.Color('#f8fafc');
  const cGorge = new THREE.Color('#1e293b');
  const cCrag = new THREE.Color('#334155');

  const terrainColor = (
    wx: number,
    y: number,
    wz: number,
    checker: number,
    out: THREE.Color,
  ): void => {
    // River Gorge & Subterranean Trenches
    if (wz > -205 && wz < 205 && y < -4) {
      out.lerpColors(cGorge, cAqua, checker === 1 ? 0.18 : 0.06);
      return;
    }
    // Castle Crag Foothills
    if (wz <= -195) {
      const t = Math.max(0, Math.min(1, (y + 20) / 58));
      out.lerpColors(cGorge, cCrag, t);
      if (wx > 30 && wx < 240 && wz > -680 && wz < -310) out.lerp(cLoam, 0.55);
      return;
    }
    // SE Frutiger Aero Glassy Meadow
    if (wx > 65 && wz > 805 && wz < 1515) {
      const t = Math.max(0, Math.min(1, y / 72));
      if (t < 0.42) out.lerpColors(cLagoon, cAqua, t / 0.42);
      else out.lerpColors(cAqua, cFrost, (t - 0.42) / 0.58);
      if (checker === 1) out.lerp(cMoss, 0.08);
      return;
    }
    // SW Geomancy Loam Wave-Valley
    if (wx < -35 && wx > -425 && wz > 1100 && wz < 1505) {
      const t = Math.max(0, Math.min(1, (y + 28) / 42));
      out.lerpColors(cLoam, cOchre, t);
      if (checker === 1) out.lerp(cMoss, 0.22);
      return;
    }
    // Rolling Giant Forest Moss & Timber Floor
    const t = Math.max(0, Math.min(1, (y + 6) / 36));
    out.lerpColors(cLoam, cMoss, 0.35 + t * 0.65);
    if (checker === 1) out.offsetHSL(0, 0, 0.025);
  };

  // 1. CONTINUOUS SCULPTED TERRAIN (2 high-resolution contiguous chunks covering 3.2 km x 2.0 km!)
  //    Chunk A: Giant Forest & Cross-Valley Gorge (z = -200 .. +1680)
  b.addHeightfield(
    'conservatory',
    -980,
    -200,
    1960,
    1880,
    96,
    96,
    valleyTerrainHeight,
    terrainColor,
    0.58,
    0.12,
    { id: 'terrain-giant-forest-and-gorge', region: 'forest', hero: true, tags: ['sculpted-terrain'] },
  );
  //    Chunk B: Grand Castle Foothills & Sub-Trenches (z = -1460 .. -200)
  b.addHeightfield(
    'conservatory',
    -880,
    -1460,
    1760,
    1260,
    72,
    64,
    valleyTerrainHeight,
    terrainColor,
    0.66,
    0.16,
    { id: 'terrain-castle-foothills', region: 'castle', hero: true, tags: ['sculpted-terrain'] },
  );

  // =========================================================================
  // 2. PACKED INITIATION OVERLOOK HUB (Immediate Multi-Mode Action at Frame 1!)
  // =========================================================================
  b.addBox('conservatory', 0, 22, 1560, 124, 34, 86, 'secondary', GROUND_FLAGS, {
    id: 'initiation-overlook-deck',
    hero: true,
    tags: ['spawn', 'overlook'],
  });
  // Center Main Launch Ramp + East Cryo Ski Drop + West Geomancy Dive Chute!
  b.addRamp('conservatory', new THREE.Vector3(0, 14, 1490), 38, 25, 58, '+z', 'primary', {
    id: 'initiation-center-ramp',
  });
  b.addWaveFin('geomancy', new THREE.Vector3(-42, 26, 1515), 0.34, 56, 22, 16, 40, 12, 'primary', {
    id: 'initiation-west-geomancy-chute',
  });
  b.addWaveFin('cryo-hydro', new THREE.Vector3(44, 24, 1515), -0.38, 58, 24, 14, 34, 12, 'secondary', {
    id: 'initiation-east-cryo-ski-drop',
  });

  // Immediate Frame-1 Swing Colonnade & Ledge-Grapnel Towers leading straight North!
  for (let i = 0; i < 4; i++) {
    const pz = 1518 - i * 44;
    const py = 54 + i * 8;
    b.addBox('arachnomancy', -36, py * 0.5 + 10, pz, 9, py, 9, 'primary', GROUND_FLAGS, {
      kind: 'tower-spire',
    });
    b.addBox('aeromancy', 36, py * 0.5 + 10, pz, 9, py, 9, 'primary', GROUND_FLAGS, {
      kind: 'tower-spire',
    });
    b.addSwingArch('arachnomancy', 0, 48 + i * 10, pz - 16, 46, 34, 0);
  }
  // Immediate Twin Starter Grind Rails + Bounce Gel Pad right off the Overlook!
  b.addPermanentGelPad('bounce', -20, 39.1, 1525, 6.2);
  for (const ox of [-9, 9]) {
    b.addGrindRail(
      'momentum-orb',
      [
        new THREE.Vector3(ox, 40.2, 1522),
        new THREE.Vector3(ox * 1.4, 31, 1455),
        new THREE.Vector3(ox * 1.8, 38, 1380),
        new THREE.Vector3(ox * 1.5, 46, 1300),
      ],
      40,
      901,
      [{ startT: 0.25, endT: 0.45, boostAdd: 24 }],
    );
  }

  collectibles.addMoteChain(
    'conservatory',
    [
      new THREE.Vector3(0, 42, 1532),
      new THREE.Vector3(0, 34, 1485),
      new THREE.Vector3(0, 44, 1430),
      new THREE.Vector3(0, 56, 1365),
    ],
    16,
  );

  // =========================================================================
  // 3. 14 TITAN REDWOODS + CONCAVE PHASE-SWIM GUSSETS + SPIRAL TRUNK PLATFORMS!
  // =========================================================================
  for (let ti = 0; ti < TITAN_REDWOODS.length; ti++) {
    const t = TITAN_REDWOODS[ti];
    const groundY = Math.min(0, valleyTerrainHeight(t.x, t.z)) - 12;
    const totalH = t.height - groundY;
    b.addCylinderColumn(
      'conservatory',
      t.x,
      groundY,
      t.z,
      t.rBot,
      t.rTop,
      totalH,
      12,
      'primary',
      GROUND_FLAGS,
      { id: t.id, hero: true, tags: ['redwood', 'titan-trunk'] },
    );
    // Walkable emerald foliage crown cushion deck
    b.addCylinderColumn(
      'conservatory',
      t.x,
      t.height - 14,
      t.z,
      t.rTop * 2.35,
      t.rTop * 1.8,
      12,
      12,
      'accent',
      GROUND_FLAGS,
      { id: `${t.id}-crown`, hero: true, kind: 'canopy-bough', tags: ['canopy', 'foliage'] },
    );

    // 4 Cardinal Concave Root-Buttress Gussets so Phase-Swim & Skate wrap straight up every Titan!
    const groundAtTrunk = valleyTerrainHeight(t.x, t.z);
    for (let g = 0; g < 4; g++) {
      const yaw = (g * Math.PI) / 2 + (ti % 2) * 0.35;
      const gx = t.x + Math.sin(yaw) * (t.rBot - 1.5);
      const gz = t.z + Math.cos(yaw) * (t.rBot - 1.5);
      b.addConcaveGusset('conservatory', new THREE.Vector3(gx, groundAtTrunk, gz), yaw, 14, 11, 'primary');
    }

    // 5 Spiral Bark-Shelf Platforms climbing every Titan Redwood (every ~42m of height!)
    for (let s = 1; s <= 5; s++) {
      const sy = 38 + s * 38;
      if (sy >= t.height - 24) break;
      const ang = ti * 1.1 + s * 1.25;
      const rAtH = t.rBot + (t.rTop - t.rBot) * (sy / t.height);
      const px = t.x + Math.cos(ang) * (rAtH + 8);
      const pz = t.z + Math.sin(ang) * (rAtH + 8);
      b.addOrientedBox(
        'conservatory',
        px,
        sy,
        pz,
        22,
        4.5,
        18,
        0,
        -ang,
        0,
        s % 2 === 0 ? 'accent' : 'primary',
        GROUND_FLAGS,
        { kind: 'canopy-bough', tags: ['bark-shelf'] },
      );
    }
  }

  // =========================================================================
  // 4. 48 SECONDARY ELDER REDWOODS + MID-BOUGH CROWNS + ROOT ARCHES (DENSE MATRIX!)
  // =========================================================================
  for (let ei = 0; ei < ELDER_REDWOODS.length; ei++) {
    const [ex, ez, rad, eh] = ELDER_REDWOODS[ei];
    const gy = valleyTerrainHeight(ex, ez);
    const baseY = gy - 10;
    b.addCylinderColumn(
      'conservatory',
      ex,
      baseY,
      ez,
      rad,
      rad,
      eh + 10,
      10,
      'primary',
      GROUND_FLAGS,
      { id: `elder-redwood-${ei + 1}`, tags: ['redwood', 'elder-trunk'] },
    );
    // Mid-height & Top-crown walkable foliage platforms on every Elder Redwood!
    b.addCylinderColumn(
      'conservatory',
      ex,
      gy + eh * 0.52,
      ez,
      rad * 1.85,
      rad * 1.85,
      5.5,
      10,
      'accent',
      GROUND_FLAGS,
      { kind: 'canopy-bough', tags: ['foliage-ring'] },
    );
    b.addCylinderColumn(
      'conservatory',
      ex,
      gy + eh - 7,
      ez,
      rad * 2.2,
      rad * 2.2,
      7.5,
      10,
      'accent',
      GROUND_FLAGS,
      { kind: 'canopy-bough', tags: ['foliage-crown'] },
    );
    // Alternating Swing-Lantern Arch or tilted Fallen Root Ramp at the base of each Elder tree!
    if (ei % 2 === 0) {
      const yaw = (ei * 0.7) % Math.PI;
      b.addOrientedBox(
        'conservatory',
        ex + Math.cos(yaw) * (rad + 14),
        gy + 7.5,
        ez + Math.sin(yaw) * (rad + 14),
        10,
        3.5,
        28,
        0.38,
        yaw,
        0,
        'primary',
        GROUND_FLAGS,
        { tags: ['root-ramp'] },
      );
    } else {
      b.addSwingArch('conservatory', ex, gy + 32, ez + rad + 16, 26, 24, ei * 0.5);
    }
  }

  // =========================================================================
  // 5. 18 CANOPY BOUGH HIGHWAYS & 16 GORGE / VALLEY CONNECTOR SPIRES!
  // =========================================================================
  const boughPairs: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [0, 6, 132, 148, 152],
    [1, 7, 132, 150, 152],
    [6, 7, 162, 176, 164],
    [6, 8, 168, 184, 192],
    [7, 9, 168, 184, 192],
    [8, 9, 196, 208, 196],
    [8, 13, 202, 214, 218],
    [9, 13, 202, 214, 218],
    [2, 3, 182, 204, 218],
    [3, 4, 220, 234, 228],
    [4, 5, 232, 248, 260],
    [4, 8, 185, 196, 192],
    [7, 12, 165, 178, 184],
    [12, 10, 182, 192, 186],
    [10, 11, 168, 178, 184],
    [9, 10, 174, 184, 176],
  ];
  for (let i = 0; i < boughPairs.length; i++) {
    const [iA, iB, yA, yMid, yB] = boughPairs[i];
    const tA = TITAN_REDWOODS[iA];
    const tB = TITAN_REDWOODS[iB];
    const midX = (tA.x + tB.x) * 0.5;
    const midZ = (tA.z + tB.z) * 0.5;
    b.addRibbonTrack(
      'conservatory',
      [
        new THREE.Vector3(tA.x, yA, tA.z),
        new THREE.Vector3(midX, yMid, midZ),
        new THREE.Vector3(tB.x, yB, tB.z),
      ],
      15,
      3.4,
      undefined,
      'primary',
      GROUND_FLAGS,
      { id: `forest-giant-bough-${i + 1}`, kind: 'canopy-bough', tags: ['bough'] },
    );
  }

  // Sunken River Gorge Stone Pillars & Low Bounce/Swing Recovery Chain (z = -150 .. +150)
  for (let gx = -640; gx <= 640; gx += 80) {
    const gz = Math.sin(gx * 0.012) * 55;
    const gy = valleyTerrainHeight(gx, gz);
    const spireH = 56 + ((Math.abs(gx) / 80) % 3) * 24;
    b.addBox(
      'conservatory',
      gx,
      gy + spireH * 0.5 - 4,
      gz,
      18,
      spireH + 8,
      18,
      'secondary',
      GROUND_FLAGS,
      { region: 'bridge', kind: 'tower-spire', tags: ['gorge-pillar'] },
    );
    if ((gx / 80) % 2 === 0) {
      b.addPermanentGelPad('bounce', gx, gy + spireH + 4.1, gz, 6.8);
    }
  }
}
