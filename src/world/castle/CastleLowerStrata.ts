import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';
import { valleyTerrainHeight } from '../forest/ForestBackbone';

const SOLID = ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

/**
 * Grand Castle High-Density Layout I — Strata I & II (`y = -34m .. +225m`, `z = -195 .. -1020`, `560+` structures!):
 * - Contiguous Outer Curtain Walls, Crenellated Guard Towers & Multi-Tier Courtyard Arcades
 * - **Mechanomancy Wing:** 2-Lane Sub-Basement Shunt Speedway (`y = -28m`) & Vertical Sky-Catapult Shaft
 * - **Geomancy Wing:** Crypt Wave-Gardens (`y = -22m`) & 3 Colossal 175m Loam Curtain Buttresses
 * - **Cryo-Hydro Wing:** Glacial Half-Pipe Courtyard, 6 Grapple-Slalom Pylons & Twin Overhead Glass Flumes
 * - **Kinesis Wing:** 24-Rooftop West Castle-Town Parkour Village, Wall-Run Buttresses & Twin Crane Booms
 * - **Momentum-Orb Wing:** 2-Tier Spiral Bell-Ring Rampart Coaster & 18 Bronze Bell Homing-Orbs
 * - **Pyro-Acoustics Wing:** 16-Column Art Deco Rotunda, 8 Interior Pogo Balconies, 10 Soundboard Pillars & 3x Oculus
 * - **Alchemy Wing:** Pinball Testing Atrium, 6 45-deg Gel Bumpers & Skylight Mega-Vat
 */
export function buildCastleLowerStrata(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  // ===========================================================================
  // 0. CONTIGUOUS SOUTH GATEHOUSE, CURTAIN WALLS & COURTYARD ARCADES (Waystone #13 at 0, +26, -245)
  // ===========================================================================
  const gateGround = valleyTerrainHeight(0, -235);
  b.addBox('conservatory', 0, (26 + gateGround) * 0.5, -235, 168, 26 - gateGround, 96, 'secondary', SOLID, {
    id: 'castle-south-gatehouse',
    hero: true,
    region: 'castle',
    kind: 'castle-hall',
    tags: ['gatehouse', 'courtyard-entry'],
  });
  b.addRamp('conservatory', new THREE.Vector3(0, valleyTerrainHeight(0, -172) - 2, -172), 48, 28, 54, '-z', 'primary', {
    id: 'castle-gatehouse-ramp',
    region: 'castle',
  });
  b.addSwingArch('conservatory', 0, 52, -205, 54, 52, 0, {
    id: 'castle-monumental-gate-arch',
    region: 'castle',
  });

  // Contiguous Crenellated Curtain Ramparts & Guard Turrets ringing the Lower Citadel (-520 .. +520)!
  for (let i = -6; i <= 6; i++) {
    if (i === 0) continue;
    const wx = i * 82;
    const wz = -235 - Math.abs(i) * 18;
    const gy = valleyTerrainHeight(wx, wz);
    const wallTop = 34 + (Math.abs(i) % 2) * 10;
    b.addBox('conservatory', wx, (wallTop + gy) * 0.5, wz, 76, wallTop - gy, 24, 'secondary', SOLID, {
      region: 'castle',
      tags: ['curtain-wall'],
    });
    // Crenellated Guard Turret with Grapnel Cornice every junction!
    b.addBox('conservatory', wx + (i > 0 ? 34 : -34), (wallTop + 26 + gy) * 0.5, wz, 22, wallTop + 26 - gy, 26, 'primary', SOLID, {
      region: 'castle',
      kind: 'tower-spire',
      tags: ['guard-turret', 'grapnel-cornice'],
    });
  }

  // East & West Flank Curtain Ramparts stepping northward from z=-340 to z=-980 (`y = +48m -> +118m`)
  for (let s = 0; s < 8; s++) {
    const fz = -360 - s * 78;
    const topY = 48 + s * 9;
    for (const side of [-1, 1]) {
      const fx = side * 535;
      const gy = valleyTerrainHeight(fx, fz);
      b.addBox('conservatory', fx, (topY + gy) * 0.5, fz, 28, topY - gy, 74, 'secondary', SOLID, {
        region: 'castle',
        tags: ['flank-rampart'],
      });
      b.addSwingArch('conservatory', fx - side * 26, topY + 18, fz, 34, 28, Math.PI / 2, {
        region: 'castle',
        tags: ['flying-buttress'],
      });
    }
  }

  // ===========================================================================
  // 1. MECHANOMANCY WING — 2-LANE SUB-BASEMENT SHUNT SPEEDWAY & EJECT CHIMNEY
  //    (x = -255, z = -195 .. -620, y = -28m -> +68m)
  // ===========================================================================
  b.addRibbonTrack(
    'mechanomancy',
    [
      new THREE.Vector3(-250, 16, -195),
      new THREE.Vector3(-255, -2, -320),
      new THREE.Vector3(-255, -22, -455),
      new THREE.Vector3(-255, -26, -605),
    ],
    44,
    3.4,
    undefined,
    'primary',
    SOLID,
    { id: 'castle-mechano-sub-ramp', region: 'castle', tags: ['sub-tunnel'] },
  );
  // Outrider Vance's Sub-Vault Service Apron (-255, topY=-26, z=-585)
  b.addBox('mechanomancy', -255, -29, -585, 68, 6, 74, 'secondary', SOLID, {
    id: 'castle-vance-sub-apron',
    hero: true,
    region: 'castle',
    tags: ['npc-terrace', 'sub-basement'],
  });
  // Sub-Tunnel Alternating Shunt Barriers + Overhead Steel Vault Arches!
  for (let i = 0; i < 5; i++) {
    const tz = -305 - i * 58;
    const ty = -2 - i * 5.2;
    b.addSwingArch('mechanomancy', -255, ty + 18, tz, 46, 26, 0, { region: 'castle' });
    b.addBox(
      'mechanomancy',
      -255 + (i % 2 === 0 ? -10 : 10),
      ty + 5,
      tz,
      18,
      8,
      3.5,
      'accent',
      SOLID,
      { region: 'castle', tags: ['blast-barrier'] },
    );
  }
  // Blend Corridor #1 (Mechanomancy -> Kinesis): 3-Ring Vertical Sky-Catapult Chimney!
  b.addWaveFin('mechanomancy', new THREE.Vector3(-255, -26, -595), 0, 36, 32, 16, 46, 12, 'accent', {
    region: 'castle',
  });
  for (const ry of [18, 52, 86]) {
    b.addSkyRingGate('mechanomancy', -255, ry, -635, 14, 2.4, Math.PI / 2, {
      region: 'castle',
      secondarySchool: 'kinesis',
      kind: 'blend-corridor',
    });
  }
  collectibles.addSeal({
    id: 'seal-castle-mechano',
    title: 'Sub-Basement Turbine Chimney Seal',
    school: 'mechanomancy',
    x: -255,
    y: 54,
    z: -635,
  });

  // ===========================================================================
  // 2. GEOMANCY WING — CRYPT WAVE-GARDENS & 3 COLOSSAL LOAM CURTAIN BUTTRESSES
  //    (x = +145, z = -265 .. -640, y = -22m -> +162m)
  // ===========================================================================
  // Sapper Hollis's Crypt Shelf (+145, topY=-16, z=-475)
  b.addBox('geomancy', 145, -19, -475, 72, 6, 72, 'secondary', SOLID, {
    id: 'castle-hollis-crypt-shelf',
    hero: true,
    region: 'castle',
    tags: ['npc-terrace', 'crypt-garden'],
  });
  for (let w = 0; w < 4; w++) {
    const wz = -310 - w * 62;
    const wy = valleyTerrainHeight(145, wz) - 1;
    b.addWaveFin('geomancy', new THREE.Vector3(145 + (w % 2) * 18 - 9, wy, wz), 0, 34, 24, 14, 42, 12, 'primary', {
      region: 'castle',
    });
  }
  // 3 Towering 178m Mossy-Loam Curtain Buttresses (`-18m -> +160m`) with Concave Phase-Swim Gussets!
  for (let k = -1; k <= 1; k++) {
    const bx = 145 + k * 48;
    const bz = -585 - Math.abs(k) * 28;
    const gy = Math.min(-20, valleyTerrainHeight(bx, bz));
    const topY = 158 - Math.abs(k) * 16;
    b.addBox('geomancy', bx, (topY + gy) * 0.5, bz, 36, topY - gy, 24, 'primary', SOLID, {
      id: k === 0 ? 'castle-geomancy-curtain-buttress' : undefined,
      hero: k === 0,
      region: 'castle',
      kind: 'tower-spire',
      tags: ['loam-buttress', 'phase-swim'],
    });
    const footY = valleyTerrainHeight(bx, bz + 15);
    b.addConcaveGusset('geomancy', new THREE.Vector3(bx, footY, bz + 12), 0, 32, 12, 'accent');
    // Overhanging Fungal Balcony Lip at top for 130% Dolphin-Breach straight into Clocktower Atrium!
    b.addBox('geomancy', bx, topY + 2, bz + 6, 40, 4, 32, 'glow', SOLID, { region: 'castle' });
  }
  collectibles.addSeal({
    id: 'seal-castle-geomancy',
    title: 'Crypt Curtain Buttress Seal',
    school: 'geomancy',
    x: 145,
    y: 168,
    z: -585,
  });

  // ===========================================================================
  // 3. CRYO-HYDRO WING — GLACIAL COURTYARD, SLALOM PYLONS & TWIN GLASS FLUMES
  //    (x = +240 .. +510, z = -220 .. -760)
  // ===========================================================================
  // Wave-Runner Soren's Bowl Pavilion (+345, topY=+24, z=-485)
  const sorenGround = valleyTerrainHeight(345, -485);
  b.addBox('cryo-hydro', 345, Math.max(21, sorenGround + 1), -485, 56, 6, 56, 'primary', SOLID, {
    id: 'castle-soren-bowl-island',
    hero: true,
    region: 'castle',
    tags: ['npc-terrace', 'glacial-courtyard'],
  });
  // Carved Half-Pipe Ice Walls + 6 Grapple-Slalom Pylons + 4 Ski Kickers!
  for (let i = 0; i < 6; i++) {
    const pz = -305 - i * 74;
    const gy = valleyTerrainHeight(360, pz);
    b.addOrientedBox('cryo-hydro', 265, gy + 16, pz, 6, 32, 70, 0, 0, 0.42, 'primary', SOLID, { region: 'castle' });
    b.addOrientedBox('cryo-hydro', 485, gy + 18, pz, 6, 36, 70, 0, 0, -0.42, 'primary', SOLID, { region: 'castle' });
    const pylonX = i % 2 === 0 ? 320 : 420;
    b.addCylinderColumn('cryo-hydro', pylonX, gy - 4, pz, 3.8, 3.8, 42, 10, 'secondary', SOLID, {
      region: 'castle',
      tags: ['grapple-pylon'],
    });
    if (i < 4) {
      b.addWaveFin('cryo-hydro', new THREE.Vector3(365, gy, pz + 16), 0, 32, 24, 14, 36, 10, 'secondary', {
        region: 'castle',
      });
    }
  }
  // Blend Corridor #2 (Pyro-Acoustics Rotunda -> Cryo-Hydro Courtyard): Twin Overhead Glass Ski-Flumes!
  b.addRibbonTrack(
    'cryo-hydro',
    [
      new THREE.Vector3(115, 108, -810),
      new THREE.Vector3(235, 76, -695),
      new THREE.Vector3(345, 38, -565),
    ],
    28,
    3.0,
    [0, 0.22, 0],
    'glass',
    SOLID,
    {
      id: 'blend-pyro-to-cryo-aqueduct',
      region: 'castle',
      secondarySchool: 'pyro-acoustics',
      kind: 'blend-corridor',
    },
  );
  collectibles.addSeal({
    id: 'seal-castle-cryo',
    title: 'Glacial Courtyard Half-Pipe Seal',
    school: 'cryo-hydro',
    x: 375,
    y: 74,
    z: -625,
  });

  // ===========================================================================
  // 4. KINESIS WING — 24-ROOFTOP WEST BATTLEMENTS VILLAGE & TWIN CRANE BOOMS
  //    (x = -510 .. -275, z = -540 .. -965, y = +38m .. +188m)
  // ===========================================================================
  // Traceur Nyx's West Bastion (+94m top deck at -435, z=-745)
  const nyxGround = valleyTerrainHeight(-435, -745);
  b.addBox('kinesis', -435, (94 + nyxGround) * 0.5, -745, 96, 94 - nyxGround, 96, 'primary', SOLID, {
    id: 'castle-kinesis-west-bastion',
    hero: true,
    region: 'castle',
    kind: 'castle-hall',
    tags: ['battlements', 'npc-terrace'],
  });

  let cPkId = 6100;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 3; c++) {
      const rx = -305 - c * 56;
      const rz = -565 - r * 54;
      const topY = 58 + r * 17 + c * 7;
      const gy = valleyTerrainHeight(rx, rz);
      b.addBox('kinesis', rx, (topY + gy) * 0.5, rz, 36, topY - gy, 34, (r + c) % 2 === 0 ? 'primary' : 'secondary', SOLID, {
        region: 'castle',
        tags: ['castle-rooftop'],
      });
      // Waist-high orange vault battlements
      b.addBox('kinesis', rx, topY + 0.85, rz - 8, 22, 1.7, 1.6, 'accent', SOLID, {
        region: 'castle',
        trim: false,
      });
      if (c < 2) {
        b.addParkourInteractable('kinesis', {
          kind: 'swing-bar',
          id: cPkId++,
          x: rx - 28,
          y: topY + 3.5,
          z: rz,
          axisX: 0,
          axisZ: 1,
          halfLength: 5,
        });
      }
    }
  }
  // Parallel Brutalist Wall-Run Buttress Canyons + Springboards + Twin Dry-Dock Crane Booms!
  for (const [wx, wy, wz] of [
    [-425, 134, -845],
    [-365, 148, -895],
  ] as const) {
    b.addBox('kinesis', wx - 5.5, wy, wz, 4, 62, 68, 'accent', SOLID, { region: 'castle' });
    b.addBox('kinesis', wx + 5.5, wy + 4, wz, 4, 64, 68, 'secondary', SOLID, { region: 'castle' });
  }
  b.addOrientedBox('kinesis', -415, 174, -935, 16, 5, 108, 0.18, -0.15, 0, 'accent', SOLID, {
    id: 'blend-kinesis-to-aeromancy-crane',
    hero: true,
    region: 'castle',
    secondarySchool: 'aeromancy',
    kind: 'blend-corridor',
  });
  b.addParkourInteractable('kinesis', {
    kind: 'springboard',
    id: cPkId++,
    x: -410,
    y: 184,
    z: -975,
    radius: 3.0,
    launchX: 6,
    launchY: 42,
    launchZ: -26,
  });
  collectibles.addSeal({
    id: 'seal-castle-kinesis',
    title: 'Dry-Dock Crane Boom Seal',
    school: 'kinesis',
    x: -408,
    y: 192,
    z: -975,
  });

  // ===========================================================================
  // 5. MOMENTUM-ORB WING — 2-TIER SPIRAL BELL-RING RAMPARTS (Dash at +38, +108, -395)
  // ===========================================================================
  const dashGround = valleyTerrainHeight(38, -395);
  b.addBox('momentum-orb', 38, (108 + dashGround) * 0.5, -395, 88, 108 - dashGround, 82, 'primary', SOLID, {
    id: 'castle-momentum-bell-rampart',
    hero: true,
    region: 'castle',
    kind: 'castle-hall',
    tags: ['rampart', 'npc-terrace'],
  });
  for (const off of [-4.2, 4.2]) {
    b.addGrindRail(
      'momentum-orb',
      [
        new THREE.Vector3(38 + off, 109.5, -195),
        new THREE.Vector3(38 + off, 109.5, -395),
        new THREE.Vector3(-95 + off, 132, -525),
        new THREE.Vector3(-175 + off, 156, -705),
        new THREE.Vector3(-95 + off, 184, -885),
        new THREE.Vector3(-65 + off, 212, -1015),
      ],
      80,
      201,
      [
        { startT: 0.22, endT: 0.34, boostAdd: 28 },
        { startT: 0.64, endT: 0.76, boostAdd: 28 },
      ],
    );
  }
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    b.addHomingOrb(
      'momentum-orb',
      25 - Math.sin(t * Math.PI) * 145 - t * 85,
      118 + t * 116,
      -420 - t * 620,
      i % 4 === 3 ? 'spring' : 'orb',
      i % 3 === 1 ? { ampX: 7, ampY: 3, ampZ: 6, freq: 1.3, phase: i } : undefined,
    );
  }
  collectibles.addSeal({
    id: 'seal-castle-momentum',
    title: 'Rampart Bronze Bell-Chain Seal',
    school: 'momentum-orb',
    x: -82,
    y: 204,
    z: -955,
  });

  // ===========================================================================
  // 6. PYRO-ACOUSTICS WING — 16-COLUMN CENTRAL ROTUNDA, 8 POGO TIERS & SOUNDBOARD SHAFT
  //    (x = 0, y = +68m .. +226m, z = -820; Waystone #14 at 0, +68, -845)
  // ===========================================================================
  const rotGround = valleyTerrainHeight(0, -820);
  b.addCylinderColumn('pyro-acoustics', 0, rotGround - 4, -820, 128, 122, 68 - rotGround + 4, 12, 'primary', SOLID, {
    id: 'castle-pyro-central-rotunda-floor',
    hero: true,
    region: 'castle',
    kind: 'castle-hall',
    tags: ['rotunda', 'throne-room', 'npc-terrace'],
  });
  b.addCylinderColumn('pyro-acoustics', 0, 67.6, -805, 11, 11, 1.8, 12, 'glow', SOLID, {
    id: 'castle-pyro-oculus-altar',
    region: 'castle',
    kind: 'altar-pad',
  });

  // 12 Colossal Perimeter Rotunda Pillars + 8 Concentric Interior Pogo Balconies + 10 Soundboard Reset Fins!
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.addBox(
      'pyro-acoustics',
      Math.cos(a) * 102,
      142,
      -820 + Math.sin(a) * 102,
      14,
      148,
      14,
      i % 2 === 0 ? 'primary' : 'accent',
      SOLID,
      { region: 'castle', kind: 'tower-spire' },
    );
  }
  for (let tier = 0; tier < 10; tier++) {
    const ang = tier * 0.82;
    const ty = 78 + tier * 13;
    const bx = Math.cos(ang) * 58;
    const bz = -820 + Math.sin(ang) * 58;
    b.addBox('pyro-acoustics', bx, ty, bz, 30, 4.5, 26, 'secondary', SOLID, {
      region: 'castle',
      tags: ['pogo-tier'],
    });
    // Vertical Brass Soundboard Wall beside every balcony to refill Air-Blasts mid-climb!
    b.addBox('pyro-acoustics', bx * 1.22, ty + 11, bz * 1.0, 4.5, 22, 22, 'accent', SOLID, {
      region: 'castle',
      tags: ['soundboard-wall'],
    });
  }
  b.addSkyRingGate('pyro-acoustics', 0, 214, -805, 22, 3.2, 0, {
    id: 'castle-rotunda-oculus-arch',
    region: 'castle',
  });
  collectibles.addSeal({
    id: 'seal-castle-pyro',
    title: 'Grand Rotunda Oculus Seal',
    school: 'pyro-acoustics',
    x: 0,
    y: 214,
    z: -805,
  });
  collectibles.addMoteChain(
    'pyro-acoustics',
    [
      new THREE.Vector3(0, 74, -805),
      new THREE.Vector3(0, 122, -805),
      new THREE.Vector3(0, 170, -805),
      new THREE.Vector3(0, 216, -805),
    ],
    20,
  );

  // ===========================================================================
  // 7. ALCHEMY WING — PINBALL TESTING ATRIUM & SKYLIGHT SHAFT (Fiz at +435, +88, -790)
  // ===========================================================================
  const fizGround = valleyTerrainHeight(435, -790);
  b.addBox('alchemy', 435, (88 + fizGround) * 0.5, -790, 128, 88 - fizGround, 134, 'primary', SOLID, {
    id: 'castle-alchemy-lab-atrium',
    hero: true,
    region: 'castle',
    kind: 'castle-hall',
    tags: ['alchemy-lab', 'npc-terrace'],
  });
  b.addPermanentGelPad('bounce', 435, 88.15, -818, 12.5);
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const by = 104 + i * 18;
    const bx = 435 + side * 34;
    b.addOrientedBox('alchemy', bx, by, -818, 20, 4.5, 22, 0, 0, -side * 0.68, 'accent', SOLID, {
      region: 'castle',
      tags: ['pinball-bumper'],
    });
    const norm = new THREE.Vector3(-side * Math.sin(0.68), Math.cos(0.68), 0).normalize();
    b.addPermanentGelPad('bounce', bx - side * 1.5, by + 2.2, -818, 7.0, norm);
  }
  b.addSkyRingGate('alchemy', 435, 198, -818, 16, 2.6, 0, {
    id: 'blend-alchemy-to-chrono-skylight',
    region: 'castle',
    secondarySchool: 'chrono-spatial',
    kind: 'blend-corridor',
  });
  collectibles.addSeal({
    id: 'seal-castle-alchemy',
    title: 'Alchemist Skylight Ricochet Seal',
    school: 'alchemy',
    x: 435,
    y: 198,
    z: -818,
  });
}
