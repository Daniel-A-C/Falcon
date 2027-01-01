import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';
import { valleyTerrainHeight } from './ForestBackbone';

const SOLID = ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

/**
 * Giant Forest High-Density Layout I — Floor & Sunken Wave-Valley Tier:
 * - **05. Geomancy — The Rolling Root-Waves & Dolphin-Skip Canyon** (`170+` primitives calibrated
 *   to `BurrowDigMode` 36-58 m/s exterior Phase-Swim, `< 5 deg` wave-fins, 42-deg Dolphin-Breach lips,
 *   64 m/s `L2` Phase-Dive wall-billboards, and 45-deg concave corner-wrap gussets!)
 * - **11. Mechanomancy — The Timber Foundry Stunt Complex** (`195+` primitives calibrated to
 *   `SummonKartMode` 3-lane `Z/X` 90-deg Lateral Thruster Side-Shunts, `Tap X` Ram-Hops,
 *   banked figure-8 hairpins, and `Hold X` +84 m/s Sky-Catapult launches!)
 */
export function buildForestFloorZones(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  // ===========================================================================
  // 05. GEOMANCY — THE ROLLING ROOT-WAVES & DOLPHIN-SKIP CANYON
  //     (x: -395 .. -45, z: +1110 .. +1505, y: -24m .. +152m)
  // ===========================================================================

  // Dame Bramble's Entrance Terrace (-125, y=+22, z=+1468) & Waystone #1 (-110, y=+22, z=+1485)
  const brambleGround = valleyTerrainHeight(-120, 1475);
  b.addBox('geomancy', -120, brambleGround + 2, 1476, 66, 8, 56, 'secondary', SOLID, {
    id: 'geomancy-bramble-terrace',
    hero: true,
    tags: ['npc-terrace', 'geomancy-entry'],
  });
  // Smooth dive ramp plunging from Dame Bramble's terrace straight into the Sunken Wave-Swale!
  b.addOrientedBox('geomancy', -138, brambleGround - 5, 1438, 30, 3.6, 42, -0.36, 0.2, 0, 'primary', SOLID, {
    id: 'geomancy-entry-dive-ramp',
    tags: ['dive-ramp'],
  });

  // TRACK A: 7 Cascading S-Curved Whale-Tail Wave-Fins + Spore Sky-Rings (Main Dolphin-Skip Line!)
  const mainFins: ReadonlyArray<{
    x: number;
    z: number;
    yaw: number;
    len: number;
    wid: number;
    crest: number;
    lipDeg: number;
  }> = [
    { x: -152, z: 1418, yaw: 0.14, len: 42, wid: 28, crest: 16, lipDeg: 40 },
    { x: -168, z: 1364, yaw: -0.16, len: 42, wid: 28, crest: 17, lipDeg: 42 },
    { x: -150, z: 1310, yaw: 0.18, len: 42, wid: 28, crest: 18, lipDeg: 42 },
    { x: -172, z: 1256, yaw: -0.15, len: 44, wid: 30, crest: 19, lipDeg: 43 },
    { x: -156, z: 1202, yaw: 0.08, len: 44, wid: 30, crest: 21, lipDeg: 44 },
    { x: -165, z: 1146, yaw: 0.0, len: 48, wid: 32, crest: 26, lipDeg: 46 }, // Mega-Trout Spout!
  ];

  const mainMotePts: THREE.Vector3[] = [];
  for (let i = 0; i < mainFins.length; i++) {
    const f = mainFins[i];
    const baseY = valleyTerrainHeight(f.x, f.z) - 1.2;
    b.addWaveFin(
      'geomancy',
      new THREE.Vector3(f.x, baseY, f.z),
      f.yaw,
      f.len,
      f.wid,
      f.crest,
      f.lipDeg,
      14,
      i % 2 === 0 ? 'primary' : 'accent',
      { id: `geomancy-whale-fin-${i + 1}` },
    );
    const lipZ = f.z - Math.cos(f.yaw) * f.len;
    const lipX = f.x - Math.sin(f.yaw) * f.len;
    const lipY = baseY + f.crest;
    mainMotePts.push(new THREE.Vector3(lipX, lipY + 2.5, lipZ));

    // Solid Bioluminescent Spore Sky-Ring floating at the exact Dolphin-Breach apex!
    if (i < mainFins.length - 1) {
      b.addSkyRingGate('geomancy', lipX, lipY + 13, lipZ - 14, 9.5, 2.2, f.yaw, {
        id: `geomancy-spore-hoop-${i + 1}`,
      });
    }
  }

  // Parallel East & West Flanking Wave-Dunes + 14 Glowing Fungal Swim-Mounds packing the valley floor!
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 0; k < 4; k++) {
      const fx = -162 + side * 66 + (k % 2) * side * 12;
      const fz = 1400 - k * 68;
      const fy = valleyTerrainHeight(fx, fz) - 1.0;
      b.addWaveFin(
        'geomancy',
        new THREE.Vector3(fx, fy, fz),
        -side * 0.14,
        36,
        22,
        15,
        40,
        12,
        'secondary',
      );
    }
  }

  for (let m = 0; m < 14; m++) {
    const mx = -82 - (m % 4) * 74 + ((m * 17) % 19);
    const mz = 1440 - Math.floor(m / 4) * 86 - (m % 2) * 28;
    const my = valleyTerrainHeight(mx, mz);
    const stemH = 14 + (m % 3) * 9;
    b.addCylinderColumn('geomancy', mx, my - 4, mz, 4.2, 4.2, stemH + 4, 8, 'primary', SOLID, {
      tags: ['fungi-pillar'],
    });
    b.addCylinderColumn('geomancy', mx, my + stemH, mz, 10.5, 10.5, 3.4, 10, 'glow', SOLID, {
      tags: ['mushroom-cap'],
    });
    b.addConcaveGusset('geomancy', new THREE.Vector3(mx, my, mz + 3.8), 0, 7.5, 6.5, 'secondary');
  }

  // TRACK B: The Suspended Earth-Wall Skip & 90°-Wrap Gorge (x: -240..-355, z: 1425 -> 1160, y: +12 -> +92m)
  //          8 Staggered Moss-Sandstone Wall-Billboards built for `Hold L2` Phase-Dive -> Wall-Swim -> Breach!
  for (let w = 0; w < 8; w++) {
    const isWest = w % 2 === 0;
    const wx = isWest ? -338 : -252;
    const wz = 1420 - w * 36;
    const wy = 16 + w * 9.5;
    const tiltZ = isWest ? -0.1 : 0.1;
    const rotY = isWest ? -0.14 : 0.14;

    // Towering Loam Wall-Billboard + Support Root Column anchored into terrain
    const gy = valleyTerrainHeight(wx, wz);
    b.addCylinderColumn('geomancy', wx + (isWest ? -5 : 5), gy - 4, wz, 5.5, 5.5, wy - gy + 8, 8, 'secondary', SOLID);
    b.addOrientedBox(
      'geomancy',
      wx,
      wy + 12,
      wz,
      5.5,
      28,
      36,
      0,
      rotY,
      tiltZ,
      w % 2 === 0 ? 'primary' : 'accent',
      SOLID,
      { id: `geomancy-dive-wall-${w + 1}`, tags: ['phase-dive-wall'] },
    );
    // Overhanging Top Canopy Lip + 45-deg Concave Under-Chamfer so swimming UP the wall wraps onto the roof!
    b.addOrientedBox(
      'geomancy',
      wx + (isWest ? 6 : -6),
      wy + 26.5,
      wz,
      16,
      3.5,
      34,
      0,
      rotY,
      0,
      'secondary',
      SOLID,
      { tags: ['mushroom-overhang'] },
    );
    b.addOrientedBox(
      'geomancy',
      wx + (isWest ? 2.5 : -2.5),
      wy + 23.5,
      wz,
      7.5,
      2.6,
      32,
      0,
      rotY,
      isWest ? -0.78 : 0.78,
      'accent',
      SOLID,
      { trim: false },
    );
  }

  // Burrower Moss's Elevated Hollow-Root Cathedral Shelf (-288, y=+76m, z=+1175) & Seal #1!
  b.addBox('geomancy', -288, 72, 1175, 62, 8, 58, 'primary', SOLID, {
    id: 'geomancy-moss-cathedral-shelf',
    hero: true,
    tags: ['npc-terrace', 'root-cathedral'],
  });
  // Overarching Hollow Root Vault above Moss's Shelf (14-sided smooth bore!)
  b.addHollowTube(
    'geomancy',
    [
      new THREE.Vector3(-288, 84, 1212),
      new THREE.Vector3(-288, 88, 1175),
      new THREE.Vector3(-288, 94, 1138),
    ],
    10.5,
    2.2,
    14,
    'accent',
    SOLID,
    { id: 'geomancy-cathedral-root-arch', tags: ['root-tunnel'] },
  );

  // TRACK C: Helical Redwood Bark-Flume spiraling 1.5 turns up SW Sentinel Redwood (-215, +1390) to y=+148m!
  const barkSpiralPts: THREE.Vector3[] = [];
  const barkBanks: number[] = [];
  for (let s = 0; s <= 24; s++) {
    const t = s / 24;
    const ang = -Math.PI * 0.5 + t * Math.PI * 3.0;
    const rad = 31.5 - t * 4.5;
    barkSpiralPts.push(
      new THREE.Vector3(
        -215 + Math.cos(ang) * rad,
        6 + t * 142,
        1390 + Math.sin(ang) * rad,
      ),
    );
    barkBanks.push(-0.24);
  }
  b.addRibbonTrack('geomancy', barkSpiralPts, 16, 3.2, barkBanks, 'primary', SOLID, {
    id: 'geomancy-sentinel-bark-flume',
    tags: ['bark-flume', 'canopy-climb'],
  });

  // Geomancy Seals (2) + 34 Flow Motes
  collectibles.addSeal({
    id: 'seal-geomancy-core',
    title: 'Root-Cathedral Wall-Skip Seal',
    school: 'geomancy',
    x: -288,
    y: 86,
    z: 1175,
  });
  collectibles.addSeal({
    id: 'seal-geomancy-breach',
    title: 'Trout-Breach Sky Seal',
    school: 'geomancy',
    x: -165,
    y: 72,
    z: 1072,
  });
  collectibles.addMoteChain('geomancy', mainMotePts, 34);

  // ===========================================================================
  // 11. MECHANOMANCY — THE TIMBER FOUNDRY STUNT COMPLEX
  //     (x: -855 .. -335, z: +215 .. +1235, y: +4m .. +98m)
  // ===========================================================================

  // Foreman Gears's Foundry Pit Yard (-465, z=+1195) & Waystone #2 (-450, z=+1215)
  const pitY = valleyTerrainHeight(-465, 1200) + 2;
  b.addBox('mechanomancy', -465, pitY - 2, 1200, 108, 8, 92, 'primary', SOLID, {
    id: 'mechano-pit-garage-pad',
    hero: true,
    tags: ['foundry-pit', 'npc-terrace'],
  });
  for (let g = 0; g < 3; g++) {
    b.addSwingArch('mechanomancy', -465, pitY + 16, 1170 - g * 24, 46, 26, 0, {
      id: g === 0 ? 'mechano-foundry-start-gantry' : undefined,
    });
  }

  // TRACK A: 3-Lane Parallel Lateral-Shunt Trestle Straightaway (z = +1145 -> +735!)
  //          3 lanes at x = -501 (Left), -465 (Center), -429 (Right) -> 36m spacing = 1 crisp Z/X Side-Shunt!
  const laneXs = [-501, -465, -429] as const;
  for (let li = 0; li < laneXs.length; li++) {
    const lx = laneXs[li];
    b.addRibbonTrack(
      'mechanomancy',
      [
        new THREE.Vector3(lx, pitY + 2.5, 1150),
        new THREE.Vector3(lx, 24, 1010),
        new THREE.Vector3(lx, 26, 875),
        new THREE.Vector3(lx, 24, 735),
      ],
      24,
      3.2,
      undefined,
      li === 1 ? 'primary' : 'secondary',
      SOLID,
      { id: `mechano-shunt-trestle-lane-${li}`, tags: ['shunt-lane', 'trestle'] },
    );
    // Trestle Steel Support Bents down into the rolling timber hills
    for (let pz = 1100; pz >= 760; pz -= 68) {
      const gy = valleyTerrainHeight(lx, pz);
      b.addBox('mechanomancy', lx, (24 + gy) * 0.5, pz, 8, Math.max(8, 24 - gy), 8, 'secondary', SOLID, {
        trim: false,
      });
    }
  }

  // 9 Alternating Blast-Walls (force Z/X 90-deg Side-Shunt!) & Low Hop-Pipes (Tap X Ram-Hop!)
  const shuntPattern: ReadonlyArray<readonly [number, number, 'wall' | 'hop']> = [
    [1, 1085, 'hop'],
    [1, 1035, 'wall'],
    [0, 985, 'wall'],
    [2, 985, 'hop'],
    [2, 935, 'wall'],
    [1, 885, 'wall'],
    [0, 835, 'hop'],
    [2, 835, 'wall'],
    [1, 785, 'hop'],
  ];
  for (const [laneIdx, bz, kind] of shuntPattern) {
    const bx = laneXs[laneIdx];
    if (kind === 'wall') {
      b.addBox('mechanomancy', bx, 31, bz, 20, 11, 4.5, 'accent', SOLID, {
        tags: ['blast-barrier'],
      });
    } else {
      // 2.4m-tall glowing pipeline hurdle — Tap X Hydraulic Ram-Hop sails right over at 250 km/h!
      b.addBox('mechanomancy', bx, 26.4, bz, 22, 2.4, 3.0, 'glow', SOLID, {
        trim: false,
        tags: ['ram-hop-hurdle'],
      });
    }
  }
  // Bonus Outer West Shunt Outrigger Deck for Seal #1 (-537, y=+27, z=+910)
  b.addBox('mechanomancy', -537, 25.5, 910, 22, 3.5, 56, 'accent', SOLID, {
    id: 'mechano-shunt-outrigger',
    tags: ['shunt-target'],
  });

  // TRACK B: Sweeping Banked Figure-8 West Redwood Circuit & 42-deg Wall-Ride Hairpin Bowl!
  const westLoopPts = [
    new THREE.Vector3(-465, 24, 735),
    new THREE.Vector3(-565, 27, 680),
    new THREE.Vector3(-710, 34, 695),
    new THREE.Vector3(-815, 42, 620),
    new THREE.Vector3(-810, 44, 485),
    new THREE.Vector3(-705, 36, 420),
    new THREE.Vector3(-575, 28, 495), // Grease-Monkey Sam's Trestle Hub!
    new THREE.Vector3(-485, 22, 385),
    new THREE.Vector3(-475, 18, 275),
  ];
  const westBanks = [0, 0.18, 0.32, 0.44, 0.42, 0.28, 0, -0.16, 0];
  b.addRibbonTrack('mechanomancy', westLoopPts, 36, 3.4, westBanks, 'primary', SOLID, {
    id: 'mechano-west-bowl-circuit',
    tags: ['speedway', 'banked-bowl'],
  });
  // Curved Outer Wall-Ride Steel Guard-Shell around the West Hairpin (-825, z=485..620)
  for (let w = 0; w < 5; w++) {
    const wz = 625 - w * 35;
    b.addOrientedBox('mechanomancy', -836, 52, wz, 4.5, 18, 38, 0, 0, -0.38, 'accent', SOLID, {
      tags: ['wall-ride'],
    });
  }

  // Grease-Monkey Sam's Trestle Service Hub (-575, y=+28, z=+495) + Return East Overpass Loop!
  b.addBox('mechanomancy', -575, 25, 495, 68, 6, 64, 'secondary', SOLID, {
    id: 'mechano-sam-trestle-deck',
    hero: true,
    tags: ['npc-terrace', 'trestle'],
  });
  b.addRibbonTrack(
    'mechanomancy',
    [
      new THREE.Vector3(-575, 28, 495),
      new THREE.Vector3(-385, 34, 565),
      new THREE.Vector3(-365, 30, 825),
      new THREE.Vector3(-395, 24, 1085),
      new THREE.Vector3(-445, pitY + 2.5, 1185),
    ],
    28,
    3.0,
    [0, -0.22, -0.18, -0.14, 0],
    'secondary',
    SOLID,
    { id: 'mechano-east-overpass-loop', tags: ['speedway'] },
  );

  // Inner Foundry Stunt Yard: 2 Giant Riveted Culvert Pipe Tunnels + 12 Rally Kickers & Fuel Silos!
  b.addHollowTube(
    'mechanomancy',
    [
      new THREE.Vector3(-635, valleyTerrainHeight(-635, 1020) + 10, 1020),
      new THREE.Vector3(-655, valleyTerrainHeight(-655, 920) + 11, 920),
      new THREE.Vector3(-635, valleyTerrainHeight(-635, 820) + 10, 820),
    ],
    10.5,
    1.8,
    14,
    'secondary',
    SOLID,
    { id: 'mechano-culvert-pipe-tunnel', tags: ['pipe-tunnel'] },
  );

  for (let s = 0; s < 12; s++) {
    const sx = -580 - (s % 3) * 78;
    const sz = 1120 - Math.floor(s / 3) * 210;
    const sy = valleyTerrainHeight(sx, sz);
    b.addCylinderColumn('mechanomancy', sx + 26, sy - 4, sz, 9, 9, 32, 10, 'secondary', SOLID, {
      tags: ['foundry-silo'],
    });
    b.addWaveFin('mechanomancy', new THREE.Vector3(sx, sy - 1, sz + 18), (s % 2) * 0.25 - 0.12, 34, 20, 13, 34, 10, 'accent');
  }

  // TRACK C: 3 Directional Sky-Catapult Mega-Ramps (North Causeway, East Kinesis, SE Pyro!)
  b.addWaveFin(
    'mechanomancy',
    new THREE.Vector3(-475, 17, 280),
    0,
    58,
    38,
    28,
    44,
    14,
    'accent',
    { id: 'mechano-north-eject-ramp', hero: true, tags: ['mega-ramp', 'eject'] },
  );
  b.addSkyRingGate('mechanomancy', -475, 88, 195, 14, 2.6, 0, {
    id: 'mechano-catapult-sky-ring',
  });
  // Cross-school ramp launching East straight into Kinesis's Sunken Monolith rooftops!
  b.addWaveFin('mechanomancy', new THREE.Vector3(-395, 31, 635), -1.35, 44, 24, 18, 38, 12, 'accent', {
    id: 'mechano-to-kinesis-ramp',
    secondarySchool: 'kinesis',
  });
  // Cross-school ramp launching SE straight onto Pyro-Acoustics' West Balcony!
  b.addWaveFin('mechanomancy', new THREE.Vector3(-378, 24, 985), -1.15, 44, 24, 20, 40, 12, 'accent', {
    id: 'mechano-to-pyro-ramp',
    secondarySchool: 'pyro-acoustics',
  });

  // Mechanomancy Seals (2) + 38 Flow Motes
  collectibles.addSeal({
    id: 'seal-mechano-shunt',
    title: 'Redline Shunt Outrigger Seal',
    school: 'mechanomancy',
    x: -537,
    y: 31,
    z: 910,
  });
  collectibles.addSeal({
    id: 'seal-mechano-eject',
    title: 'Foundry Sky-Catapult Seal',
    school: 'mechanomancy',
    x: -475,
    y: 88,
    z: 195,
  });
  collectibles.addMoteChain(
    'mechanomancy',
    [
      new THREE.Vector3(-465, pitY + 5, 1140),
      new THREE.Vector3(-501, 29, 1020),
      new THREE.Vector3(-429, 29, 910),
      new THREE.Vector3(-465, 29, 760),
      ...westLoopPts.map((p) => p.clone().setY(p.y + 3)),
    ],
    38,
  );
}
