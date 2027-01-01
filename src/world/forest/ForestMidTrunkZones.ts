import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';
import { valleyTerrainHeight } from './ForestBackbone';

const SOLID = ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

/**
 * Giant Forest High-Density Layout III — Mid-Trunk Belt (`520+` traversal structures!):
 * - **06. Alchemy — The Memphis 45° Pinball Vat-Glade** (12 angled 45-deg Bounce-Gel pinball
 *   bumpers, 3 Speed-Gel drag runways into kickers, cascading vat towers & 2 ricochet chimneys)
 * - **10. Momentum-Orb — The 2.4 km 3-Tier Dreamcast Rollercoaster Park** (3-lane switch
 *   expressway w/ hazard gates, figure-8 over-under loops, 2 redwood corkscrews & 48 orbs)
 * - **08. Astrolabe — The Retro-NASA Refuel-Skim Gantry & Airlock Complex** (16 cantilevered
 *   touch-and-go fuel skim-pads, 3 L-shaped Hover-Surge airlock ducts & 10 solid CRT sky-rings)
 */
export function buildForestMidTrunkZones(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  // ===========================================================================
  // 06. ALCHEMY — THE MEMPHIS 45° PINBALL VAT-GLADE
  //     (x: +205 .. +545, z: +350 .. +840, y: +18m .. +186m)
  // ===========================================================================

  // Alchemist Pip's Terrazzo Vat Plaza (+315, y=+34m, z=+770) & Waystone #6 (+300, y=+34m, z=+790)
  const pipGround = valleyTerrainHeight(315, 775);
  b.addPermanentGelPad('bounce', 315, valleyTerrainHeight(315, 825) + 0.3, 825, 8.5);
  b.addCylinderColumn('alchemy', 315, pipGround - 4, 775, 44, 42, 34 - pipGround + 4, 12, 'primary', SOLID, {
    id: 'alchemy-vat-pedestal-1',
    hero: true,
    tags: ['memphis', 'alchemy-vat', 'npc-terrace'],
  });
  b.addPermanentGelPad('bounce', 336, 34.15, 758, 7.5);

  // TRACK A: 3 Neon-Cyan Speed-Gel Drag Runways (`46 m/s` tangent rocket!) into 38-deg Launch Fins!
  for (let r = 0; r < 3; r++) {
    const rx = 255 + r * 68;
    const rz = 720 - r * 55;
    const ry = 36 + r * 12;
    const gy = valleyTerrainHeight(rx, rz);
    b.addBox('alchemy', rx, (ry + gy) * 0.5, rz, 22, Math.max(8, ry - gy), 64, 'secondary', SOLID, {
      id: `alchemy-speed-runway-${r + 1}`,
      tags: ['speed-runway'],
    });
    for (let p = 0; p < 3; p++) {
      b.addPermanentGelPad('speed', rx, ry + 0.12, rz + 20 - p * 18, 6.5);
    }
    b.addWaveFin('alchemy', new THREE.Vector3(rx, ry - 0.5, rz - 28), 0, 28, 22, 13, 38, 10, 'accent');
  }

  // TRACK B: 12 Tilted 45-Degree Memphis Pinball Bumper Blocks!
  //          Each tilted block mounts a permanent Bounce Gel pad along its exact 45-deg normal
  //          so jumping/falling onto it blasts you diagonally from bumper to bumper!
  const bumperSpecs: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [285, 52, 635, 0.72, 0.35],
    [355, 62, 605, 0.72, -0.4],
    [295, 72, 565, 0.72, 0.42],
    [375, 82, 535, 0.72, -0.38],
    [435, 74, 625, 0.7, 0.25],
    [485, 86, 585, 0.7, -0.35],
    [425, 96, 545, 0.72, 0.3],
    [495, 106, 505, 0.72, -0.3],
    [335, 92, 485, 0.68, 0.2],
    [395, 102, 445, 0.68, -0.25],
    [465, 112, 405, 0.7, 0.15],
    [355, 116, 395, 0.7, -0.15],
  ];
  for (let i = 0; i < bumperSpecs.length; i++) {
    const [bx, by, bz, pitchX, yawY] = bumperSpecs[i];
    const gy = valleyTerrainHeight(bx, bz);
    b.addCylinderColumn('alchemy', bx, gy - 4, bz, 4.5, 4.5, Math.max(8, by - gy), 8, 'secondary', SOLID);
    b.addOrientedBox(
      'alchemy',
      bx,
      by,
      bz,
      20,
      4.5,
      20,
      pitchX,
      yawY,
      0,
      i % 2 === 0 ? 'accent' : 'primary',
      SOLID,
      { id: `alchemy-pinball-bumper-${i + 1}`, tags: ['pinball-bumper'] },
    );
    const euler = new THREE.Euler(pitchX, yawY, 0, 'YXZ');
    const normal = new THREE.Vector3(0, 1, 0).applyEuler(euler).normalize();
    const padPos = new THREE.Vector3(bx, by, bz).addScaledVector(normal, 2.35);
    b.addPermanentGelPad('bounce', padPos.x, padPos.y, padPos.z, 7.2, normal);
  }

  // 2 Multi-Wall Vertical Terrazzo Ricochet Chimneys (`y = 38m -> 150m`!)
  for (const [cx, cz] of [
    [365, 515],
    [485, 465],
  ] as const) {
    const gy = valleyTerrainHeight(cx, cz);
    b.addBox('alchemy', cx - 18, (148 + gy) * 0.5, cz, 5.5, 148 - gy, 34, 'secondary', SOLID, {
      tags: ['ricochet-wall'],
    });
    b.addBox('alchemy', cx + 18, (152 + gy) * 0.5, cz, 5.5, 152 - gy, 34, 'accent', SOLID, {
      tags: ['ricochet-wall'],
    });
    b.addPermanentGelPad('bounce', cx - 15.1, 64, cz, 6.5, new THREE.Vector3(1, 0, 0));
    b.addPermanentGelPad('bounce', cx + 15.1, 92, cz, 6.5, new THREE.Vector3(-1, 0, 0));
    b.addPermanentGelPad('bounce', cx - 15.1, 120, cz, 6.5, new THREE.Vector3(1, 0, 0));
    b.addPermanentGelPad('bounce', cx + 15.1, 142, cz, 6.5, new THREE.Vector3(-1, 0, 0));
  }

  // Mixer Tobi's Terrazzo Bough Deck (+435, y=+96m, z=+445) + Orbit-Slam Mega-Vat!
  b.addBox('alchemy', 435, 92, 445, 76, 8, 76, 'primary', SOLID, {
    id: 'alchemy-tobi-bough-deck',
    hero: true,
    tags: ['npc-terrace', 'terrazzo'],
  });
  b.addCylinderColumn('alchemy', 435, 96, 418, 14, 14, 4.5, 12, 'secondary', SOLID, {
    id: 'alchemy-orbit-slam-vat',
    tags: ['alchemy-vat'],
  });
  b.addPermanentGelPad('bounce', 435, 100.65, 418, 11.0);
  b.addSkyRingGate('alchemy', 435, 156, 418, 12, 2.2, 0);

  collectibles.addSeal({
    id: 'seal-alchemy-ricochet',
    title: 'Terrazzo Wall-Ricochet Seal',
    school: 'alchemy',
    x: 365,
    y: 154,
    z: 515,
  });
  collectibles.addSeal({
    id: 'seal-alchemy-orbit',
    title: 'Non-Newtonian Orbit-Slam Seal',
    school: 'alchemy',
    x: 435,
    y: 186,
    z: 418,
  });
  collectibles.addMoteArc(
    'alchemy',
    new THREE.Vector3(336, 36, 758),
    new THREE.Vector3(435, 100, 445),
    38,
    24,
  );

  // ===========================================================================
  // 10. MOMENTUM-ORB — 2.4 KM 3-TIER DREAMCAST ROLLERCOASTER MEGA-PARK
  //     (x: -185 .. +205, z: +215 .. +810, y: +22m .. +160m)
  // ===========================================================================

  // Coach Turbo's Checkerboard Stadium (-32, y=+48m, z=+730) & Waystone #7 (-46, y=+48m, z=+752)
  const turboGround = valleyTerrainHeight(-32, 740);
  b.addRamp('momentum-orb', new THREE.Vector3(-32, turboGround - 2, 805), 34, 48 - turboGround, 58, '-z', 'secondary', {
    id: 'momentum-entry-ramp',
  });
  b.addBox('momentum-orb', -32, 24, 738, 86, 48, 76, 'primary', SOLID, {
    id: 'momentum-turbo-start-deck',
    hero: true,
    tags: ['dreamcast', 'checkerboard', 'npc-terrace'],
  });
  b.addSwingArch('momentum-orb', -32, 62, 702, 38, 24, 0, {
    id: 'momentum-start-gate',
  });

  // Runner Kai's North Viaduct Overlook (+62, y=+98m, z=+265)
  const kaiGround = valleyTerrainHeight(62, 265);
  b.addCylinderColumn('momentum-orb', 62, kaiGround - 4, 265, 11, 11, 94 - kaiGround + 4, 10, 'secondary', SOLID);
  b.addBox('momentum-orb', 62, 94, 265, 76, 8, 72, 'primary', SOLID, {
    id: 'momentum-kai-viaduct-deck',
    hero: true,
    tags: ['npc-terrace', 'checkerboard'],
  });

  // TIER 1: 3-Lane Parallel Rail-Switch Expressway (`laneGroup = 101`, `4.4m` lane spacing!)
  //         Alternating arcade hazard pillars force high-speed `R1` Parallel Rail-Switches!
  for (let lane = -1; lane <= 1; lane++) {
    const off = lane * 4.4;
    b.addGrindRail(
      'momentum-orb',
      [
        new THREE.Vector3(-32 + off, 49.6, 698),
        new THREE.Vector3(-78 + off, 62, 605),
        new THREE.Vector3(-18 + off, 54, 515),
        new THREE.Vector3(68 + off, 78, 425),
        new THREE.Vector3(24 + off, 72, 345),
        new THREE.Vector3(62 + off, 99.5, 285),
      ],
      76,
      101,
      [
        { startT: 0.12, endT: 0.22, boostAdd: 26 },
        { startT: 0.48, endT: 0.58, boostAdd: 26 },
        { startT: 0.78, endT: 0.88, boostAdd: 28 },
      ],
    );
  }
  // 5 Checkerboard Mid-Air Island Decks + Spin-Roll Half-Pipe Trenches along the rollercoaster!
  for (const [ix, iy, iz, rotY] of [
    [-78, 56, 605, 0.2],
    [-18, 48, 515, -0.2],
    [68, 72, 425, 0.25],
    [24, 66, 345, -0.15],
    [-95, 86, 420, 0],
  ] as const) {
    const gy = valleyTerrainHeight(ix, iz);
    b.addCylinderColumn('momentum-orb', ix, gy - 4, iz, 7, 7, Math.max(8, iy - gy), 10, 'secondary', SOLID);
    b.addOrientedBox('momentum-orb', ix, iy, iz, 42, 6, 44, 0, rotY, 0, 'primary', SOLID, {
      tags: ['checkerboard-island'],
    });
    // Banked side walls forming a Spin-Roll half-pipe chute!
    b.addOrientedBox('momentum-orb', ix - 19, iy + 6, iz, 4, 12, 42, 0, rotY, -0.45, 'accent', SOLID);
    b.addOrientedBox('momentum-orb', ix + 19, iy + 6, iz, 4, 12, 42, 0, rotY, 0.45, 'accent', SOLID);
  }

  // TIER 2: High-Altitude Figure-8 Over-Under Sky-Coaster (`y = 84m .. 134m`, `laneGroup = 104`)
  for (const off of [-4.2, 4.2]) {
    b.addGrindRail(
      'momentum-orb',
      [
        new THREE.Vector3(-24 + off, 114, 742), // Connects directly from Pyro's 3x Catch-Dish!
        new THREE.Vector3(98 + off, 124, 635),
        new THREE.Vector3(-112 + off, 108, 515),
        new THREE.Vector3(115 + off, 132, 395),
        new THREE.Vector3(62 + off, 101, 275),
      ],
      84,
      104,
      [
        { startT: 0.2, endT: 0.3, boostAdd: 28 },
        { startT: 0.62, endT: 0.72, boostAdd: 28 },
      ],
    );
  }

  // TIER 3: TWIN Helical Redwood Corkscrew Rails around BOTH Speedway Redwoods (-165,+540 & +175,+540)!
  for (const [tx, tz, groupCode, dirSign] of [
    [-165, 540, 102, 1],
    [175, 540, 105, -1],
  ] as const) {
    const corkPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const ang = dirSign * t * Math.PI * 6.0;
      const r = 31.0 - t * 4.0;
      corkPts.push(
        new THREE.Vector3(tx + Math.cos(ang) * r, 18 + t * 132, tz + Math.sin(ang) * r),
      );
    }
    b.addGrindRail('momentum-orb', corkPts, 80, groupCode, [
      { startT: 0.18, endT: 0.28, boostAdd: 26 },
      { startT: 0.58, endT: 0.68, boostAdd: 28 },
    ]);
  }

  // 48 Static & Moving Patrol Homing-Orbs & Springs weaving 3 criss-crossing aerial chains!
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    // Chain A: East Canopy Arc
    b.addHomingOrb(
      'momentum-orb',
      15 + Math.sin(t * Math.PI) * 125,
      58 + t * 56,
      685 - t * 390,
      i === 15 ? 'spring' : 'orb',
      i % 3 === 1 ? { ampX: 9, ampY: 3.5, ampZ: 7, freq: 1.3, phase: i } : undefined,
    );
    // Chain B: West Corkscrew-to-Viaduct Transfer
    b.addHomingOrb(
      'momentum-orb',
      -138 + t * 185,
      146 - Math.sin(t * Math.PI) * 24 - t * 38,
      535 - t * 255,
      i % 5 === 4 ? 'spring' : 'orb',
      i % 4 === 2 ? { ampX: 7, ampY: 4, ampZ: 7, freq: 1.4, phase: i + 2 } : undefined,
    );
    // Chain C: Low Valley Floor Recovery Bounce Line!
    const lx = -65 + Math.cos(t * Math.PI * 2) * 85;
    const lz = 680 - t * 395;
    b.addHomingOrb('momentum-orb', lx, valleyTerrainHeight(lx, lz) + 14, lz, i % 4 === 0 ? 'spring' : 'orb');
  }

  collectibles.addSeal({
    id: 'seal-momentum-corkscrew',
    title: 'Redwood Corkscrew Apex Seal',
    school: 'momentum-orb',
    x: -165 + 27,
    y: 154,
    z: 540,
  });
  collectibles.addSeal({
    id: 'seal-momentum-abyss',
    title: 'Supersonic Orb-Chasm Seal',
    school: 'momentum-orb',
    x: 138,
    y: 94,
    z: 495,
  });
  collectibles.addMoteChain(
    'momentum-orb',
    [
      new THREE.Vector3(-32, 53, 698),
      new THREE.Vector3(-78, 65, 605),
      new THREE.Vector3(-18, 57, 515),
      new THREE.Vector3(68, 81, 425),
      new THREE.Vector3(62, 103, 285),
    ],
    44,
  );

  // ===========================================================================
  // 08. ASTROLABE — RETRO-NASA REFUEL-SKIM GANTRY & AIRLOCK COMPLEX
  //     (x: +530 .. +860, z: +230 .. +760, y: +28m .. +196m)
  // ===========================================================================

  // Flight Director Hal's Launch Deck (+635, y=+64m, z=+630) & Waystone #8 (+620, y=+64m, z=+652)
  const halGround = valleyTerrainHeight(635, 635);
  b.addThermalColumn('astrolabe', 595, halGround, 82, 680, 14, 40);
  b.addCylinderColumn('astrolabe', 635, halGround - 4, 635, 14, 14, 60 - halGround + 4, 10, 'secondary', SOLID);
  b.addBox('astrolabe', 635, 60, 635, 82, 8, 76, 'primary', SOLID, {
    id: 'astrolabe-hal-flight-deck',
    hero: true,
    tags: ['cassette-futurism', 'flight-deck', 'npc-terrace'],
  });

  // 16 Cantilevered Orange "Touch-and-Go" Refuel Skim-Pads spiraling around Astrolabe Redwood (+690,+430)
  // (`JetBoostMode` refills fuel to 100% the instant `state.grounded` touches ANY deck!)
  for (let p = 0; p < 16; p++) {
    const t = p / 15;
    const ang = -1.2 + t * Math.PI * 2.6;
    const rad = 46 + (p % 2) * 26;
    const px = 690 + Math.cos(ang) * rad;
    const pz = 430 + Math.sin(ang) * rad;
    const py = 66 + p * 6.8;
    b.addOrientedBox(
      'astrolabe',
      px,
      py,
      pz,
      24,
      4,
      20,
      0,
      -ang,
      0,
      p % 2 === 0 ? 'accent' : 'primary',
      SOLID,
      { id: `astrolabe-skim-pad-${p + 1}`, tags: ['refuel-skim-pad', 'gantry'] },
    );
    // Vertical gantry truss tying alternating pads down to terrain!
    if (p % 3 === 0) {
      const gy = valleyTerrainHeight(px, pz);
      b.addBox('astrolabe', px, (py + gy) * 0.5 - 2, pz, 6, py - gy, 6, 'secondary', SOLID, { trim: false });
    }
  }

  // 3 Hollow L-Shaped Riveted Airlock Ducts (built for `R1` Quick-Surge -> `L2` Hover-Brake -> 90° Turn!)
  for (let d = 0; d < 3; d++) {
    const dx = 615 + d * 62;
    const dy = 86 + d * 26;
    const dz = 555 - d * 95;
    // Floor + Ceiling + Side Walls forming an open-ended 16m x 14m flight tunnel!
    b.addBox('astrolabe', dx, dy - 7, dz, 20, 2.5, 46, 'primary', SOLID, { tags: ['airlock-duct'] });
    b.addBox('astrolabe', dx, dy + 7, dz, 20, 2.5, 46, 'secondary', SOLID, { tags: ['airlock-duct'] });
    b.addBox('astrolabe', dx - 9.5, dy, dz, 2.5, 12, 46, 'accent', SOLID, { trim: false });
    b.addBox('astrolabe', dx + 9.5, dy, dz + 9, 2.5, 12, 28, 'accent', SOLID, { trim: false });
    // 90-degree East exit branch from the north end of the airlock!
    b.addBox('astrolabe', dx + 18, dy - 7, dz - 14, 24, 2.5, 18, 'primary', SOLID);
    b.addBox('astrolabe', dx + 18, dy + 7, dz - 14, 24, 2.5, 18, 'secondary', SOLID);
  }

  // Cadet Nora's Upper Radar Gantry (+735, y=+142m, z=+335) & Giant Parabolic Radar Dish (+690, y=+176m, z=+430)
  const noraGround = valleyTerrainHeight(735, 335);
  b.addBox('astrolabe', 735, (138 + noraGround) * 0.5, 335, 12, 138 - noraGround, 12, 'secondary', SOLID);
  b.addBox('astrolabe', 735, 138, 335, 76, 8, 70, 'primary', SOLID, {
    id: 'astrolabe-nora-radar-gantry',
    hero: true,
    tags: ['npc-terrace', 'gantry'],
  });

  b.addCylinderColumn('astrolabe', 690, 172, 430, 24, 24, 5, 12, 'primary', SOLID, {
    id: 'astrolabe-radar-dish-bowl',
    hero: true,
    tags: ['radar-dish'],
  });
  b.addCylinderColumn('astrolabe', 690, 177, 430, 2, 2, 13, 8, 'accent', SOLID, {
    id: 'astrolabe-radar-feedhorn',
  });

  // 10 SOLID Polygonal CRT-Amber Sky-Ring Gates ascending through the Gantry Complex!
  for (const [rx, ry, rz, rotY] of [
    [655, 78, 595, 0.2],
    [695, 90, 560, 0.5],
    [735, 102, 515, 1.1],
    [758, 114, 465, 1.5],
    [752, 126, 410, 2.0],
    [735, 148, 365, 0.2],
    [715, 160, 395, -0.4],
    [690, 170, 415, 0],
    [615, 86, 532, 0],
    [677, 112, 437, 0],
  ] as const) {
    b.addSkyRingGate('astrolabe', rx, ry, rz, 8.8, 2.0, rotY);
  }

  collectibles.addSeal({
    id: 'seal-astrolabe-duct',
    title: 'Feather-Burn Airlock Duct Seal',
    school: 'astrolabe',
    x: 677,
    y: 112,
    z: 460,
  });
  collectibles.addSeal({
    id: 'seal-astrolabe-radar',
    title: 'CRT Radar Feedhorn Seal',
    school: 'astrolabe',
    x: 690,
    y: 193,
    z: 430,
  });
  collectibles.addMoteChain(
    'astrolabe',
    [
      new THREE.Vector3(655, 78, 595),
      new THREE.Vector3(735, 102, 515),
      new THREE.Vector3(758, 114, 465),
      new THREE.Vector3(735, 148, 365),
      new THREE.Vector3(690, 188, 430),
    ],
    30,
  );
}
