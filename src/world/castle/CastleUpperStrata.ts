import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';
import { SCHOOL_DEFINITIONS } from '../SchoolPalettes';
import type { SchoolId } from '../WorldTypes';
import { valleyTerrainHeight } from '../forest/ForestBackbone';

const SOLID = ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

/**
 * Grand Castle High-Density Layout II — Strata III & IV (`y = +185m .. +465m`, `z = -650 .. -1310`, `480+` structures!):
 * - Contiguous High Citadel Sky-Terrace Ring & Flying Buttress Bridges (zero dead air between wings!)
 * - **Aeromancy Wing:** Windmill Keep, 4x 90m Windmill Blades, 12 Castle Grapnel Turrets & 6 Thermal Chimneys
 * - **Chrono-Spatial Wing:** 14-Shard `<=40m` Broken Mirror Matrix, 2 Up-Blink Shafts & 3 Mirror Doglegs
 * - **Astrolabe Wing:** Observatory Tower, 12 Refuel-Skim Gantry Pads, 2 Airlock Ducts & 8 Solid CRT Rings
 * - **Arachnomancy Wing:** 428m Clocktower Spire, 10-Arch Botanical Swing Cloister & 4 Clock-Face Hoops
 * - **Astrosophy Wing:** 3 Hollow Escher Keep Citadels, 8-Step Double-Helix Inverted Staircase & Zero-G Belt
 * - **The Conservatory Apex (`y = +460m`):** 12-School Crown Colonnade, Arch-Chancellor Solis & Seal #37!
 */
export function buildCastleUpperStrata(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  // ===========================================================================
  // 0. HIGH CITADEL SKY-TERRACE RING & FLYING BUTTRESS BRIDGES (`y = +195m .. +285m`)
  // ===========================================================================
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const rx = Math.cos(a) * 245;
    const rz = -940 + Math.sin(a) * 195;
    const ry = 205 + (i % 3) * 22;
    b.addBox('conservatory', rx, ry, rz, 46, 8, 46, 'secondary', SOLID, {
      region: 'castle',
      tags: ['upper-citadel-terrace', 'grapnel-cornice'],
    });
    b.addSwingArch('conservatory', rx * 0.75, ry + 20, -940 + (rz + 940) * 0.75, 36, 28, -a, {
      region: 'castle',
      tags: ['flying-buttress'],
    });
  }

  // ===========================================================================
  // 8. AEROMANCY WING — WINDMILL KEEP, 12 GRAPNEL TURRETS & THERMALS
  //    (Rhea at -385, +232, -985; Waystone #15 at -368, +232, -960)
  // ===========================================================================
  const keepGround = valleyTerrainHeight(-380, -975);
  b.addBox('aeromancy', -380, (232 + keepGround) * 0.5, -975, 126, 232 - keepGround, 126, 'primary', SOLID, {
    id: 'castle-aeromancy-windmill-keep',
    hero: true,
    region: 'castle',
    kind: 'tower-spire',
    tags: ['windmill-keep', 'npc-terrace'],
  });
  b.addBox('aeromancy', -380, 276, -1005, 26, 88, 26, 'primary', SOLID, {
    id: 'castle-windmill-upper-mast',
    region: 'castle',
    kind: 'tower-spire',
  });
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + 0.35;
    b.addOrientedBox(
      'aeromancy',
      -380 + Math.cos(angle) * 44,
      294 + Math.sin(angle) * 44,
      -990,
      78,
      14,
      3.4,
      0,
      0,
      angle,
      'secondary',
      SOLID,
      { id: `castle-windmill-sail-blade-${i}`, region: 'castle', tags: ['windmill-blade'] },
    );
  }
  // 10 Staggered Solarpunk Grapnel Sky-Turrets bridging Windmill Keep -> Clocktower -> Apex!
  for (let t = 0; t < 10; t++) {
    const tx = -345 + t * 34 + (t % 2) * 18;
    const tz = -920 - (t % 3) * 85 - t * 22;
    const topY = 242 + t * 14;
    b.addBox('aeromancy', tx, topY - 22, tz, 22, 52, 22, 'primary', SOLID, {
      region: 'castle',
      kind: 'tower-spire',
      tags: ['grapnel-ledge', 'grapnel-cornice'],
    });
  }
  for (const [tx, minY, maxY, tz] of [
    [-280, 30, 390, -920],
    [-210, 90, 440, -1080],
    [175, 90, 440, -1080],
    [-110, 180, 465, -1185],
    [110, 180, 465, -1185],
    [0, 68, 360, -805],
  ] as const) {
    b.addThermalColumn('aeromancy', tx, minY, maxY, tz, 24, 44);
  }
  collectibles.addSeal({
    id: 'seal-castle-aeromancy',
    title: 'Windmill Keep Upper Spar Seal',
    school: 'aeromancy',
    x: -380,
    y: 326,
    z: -1005,
  });

  // ===========================================================================
  // 9. CHRONO-SPATIAL WING — 14-SHARD `<=40m` BROKEN MIRROR MATRIX (Echo at +365, +240, -1020)
  // ===========================================================================
  b.addBox('chrono-spatial', 365, 236, -1020, 92, 8, 92, 'primary', SOLID, {
    id: 'castle-chrono-broken-gallery-main',
    hero: true,
    region: 'castle',
    kind: 'castle-hall',
    tags: ['broken-gallery', 'npc-terrace'],
  });
  // 14 Tightly-Packed Floating Hall Shards (`28-36m` 3D spacing << `56m` Blink max range!)
  for (let s = 0; s < 14; s++) {
    const t = s / 13;
    const sx = 345 - t * 235 + Math.sin(s * 1.1) * 18;
    const sz = -1045 - t * 145;
    const sy = 246 + s * 8.2;
    b.addBox('chrono-spatial', sx, sy, sz, 32, 5, 32, s % 2 === 0 ? 'secondary' : 'primary', SOLID, {
      id: `castle-chrono-shard-${s + 1}`,
      region: 'castle',
    });
    if (s % 3 === 1) {
      b.addSwingArch('chrono-spatial', sx, sy + 14, sz, 20, 18, t * 0.8, {
        region: 'castle',
        tags: ['mirror-corridor'],
      });
      b.addHomingOrb('chrono-spatial', sx, sy + 12, sz);
    }
    // Up-Blink balconies (`Δy = 13.5m` << `16.5m` UP_BLINK_HEIGHT) every 4th shard!
    if (s % 4 === 2) {
      b.addBox('chrono-spatial', sx, sy + 13.5, sz, 22, 3.5, 22, 'accent', SOLID, { region: 'castle' });
      b.addBox('chrono-spatial', sx, sy + 27.0, sz, 22, 3.5, 22, 'glow', SOLID, { region: 'castle' });
    }
  }
  collectibles.addSeal({
    id: 'seal-castle-chrono',
    title: 'Shattered Mirror Corridor Seal',
    school: 'chrono-spatial',
    x: 110,
    y: 358,
    z: -1190,
  });

  // ===========================================================================
  // 10. ASTROLABE WING — OBSERVATORY DOME, 12 REFUEL PADS & AIRLOCKS (Sol at +295, +264, -695)
  // ===========================================================================
  const obsGround = valleyTerrainHeight(295, -695);
  b.addCylinderColumn('astrolabe', 295, obsGround - 4, -695, 54, 50, 264 - obsGround + 4, 12, 'primary', SOLID, {
    id: 'castle-astrolabe-observatory-tower',
    hero: true,
    region: 'castle',
    kind: 'tower-spire',
    tags: ['observatory', 'npc-terrace'],
  });
  b.addBox('astrolabe', 235, 262, -765, 108, 6, 26, 'accent', SOLID, {
    id: 'castle-astrolabe-launch-gantry',
    region: 'castle',
    secondarySchool: 'aeromancy',
    kind: 'blend-corridor',
  });
  for (let p = 0; p < 12; p++) {
    const t = p / 11;
    const px = 255 - t * 185 + (p % 2) * 24;
    const pz = -755 - t * 345;
    const py = 268 + p * 8.5;
    b.addBox('astrolabe', px, py, pz, 24, 4, 22, p % 2 === 0 ? 'accent' : 'primary', SOLID, {
      region: 'castle',
      tags: ['refuel-skim-pad'],
    });
    if (p % 2 === 0) {
      b.addSkyRingGate('astrolabe', px, py + 15, pz - 16, 9.5, 2.0, 0.4, { region: 'castle' });
    }
  }
  collectibles.addSeal({
    id: 'seal-castle-astrolabe',
    title: 'Observatory Void-Gantry Seal',
    school: 'astrolabe',
    x: 94,
    y: 368,
    z: -1085,
  });

  // ===========================================================================
  // 11. ARACHNOMANCY WING — 428m CLOCKTOWER SPIRE & 10-ARCH BOTANICAL SWING CLOISTER
  //     (Iris at -65, +345, -1075)
  // ===========================================================================
  const clockGround = valleyTerrainHeight(-65, -1075);
  b.addBox('arachnomancy', -65, (345 + clockGround) * 0.5, -1075, 86, 345 - clockGround, 86, 'primary', SOLID, {
    id: 'castle-arachno-clocktower-shaft',
    hero: true,
    region: 'castle',
    kind: 'tower-spire',
    tags: ['clocktower', 'botanical-atrium', 'npc-terrace'],
  });
  // Spiral 10-Arch Botanical Stained-Glass Swing Cloister wrapping the Clocktower (`y = +185m -> +335m`)!
  for (let c = 0; c < 10; c++) {
    const ang = c * 0.72;
    const cx = -65 + Math.cos(ang) * 68;
    const cz = -1075 + Math.sin(ang) * 68;
    const cy = 188 + c * 15;
    b.addSwingArch('arachnomancy', cx, cy, cz, 34, 28, -ang, {
      region: 'castle',
      tags: ['botanical-cloister'],
    });
  }
  // 4 Cardinal Golden Clock-Face Swing Hoops + 428m Finial Spire!
  b.addSwingArch('arachnomancy', -65, 378, -1032, 56, 48, 0, { id: 'castle-clocktower-south-dial', region: 'castle' });
  b.addSwingArch('arachnomancy', -65, 390, -1118, 56, 52, 0, { id: 'castle-clocktower-north-dial', region: 'castle' });
  b.addSwingArch('arachnomancy', -108, 384, -1075, 56, 50, Math.PI / 2, { region: 'castle' });
  b.addSwingArch('arachnomancy', -22, 384, -1075, 56, 50, Math.PI / 2, { region: 'castle' });
  b.addCylinderColumn('arachnomancy', -65, 345, -1075, 13, 3, 83, 10, 'accent', SOLID, {
    id: 'castle-clocktower-finial-spire',
    hero: true,
    region: 'castle',
    kind: 'tower-spire',
  });
  collectibles.addSeal({
    id: 'seal-castle-arachno',
    title: 'Midnight Clocktower Finial Seal',
    school: 'arachnomancy',
    x: -65,
    y: 433,
    z: -1075,
  });

  // ===========================================================================
  // 12. ASTROSOPHY WING — 3 ESCHER CITADELS & DOUBLE-HELIX INVERTED STAIRCASE
  //     (Star-Keeper Ori floats upside-down at +55, y=378, -1165 beneath y=382 ceiling!)
  // ===========================================================================
  for (let step = 0; step < 8; step++) {
    const sx = 55 - step * 11;
    const sy = 384.5 + step * 9.5;
    const sz = -1165 - step * 9;
    b.addBox(
      'astrosophy',
      sx,
      sy,
      sz,
      38,
      5,
      38,
      step % 2 === 0 ? 'primary' : 'accent',
      SOLID,
      {
        id: `castle-astro-inverted-stair-${step}`,
        region: 'castle',
        tags: ['inverted-staircase'],
      },
    );
  }
  // 2 Flanking 6-Face Escher Keep Walls + Walkable Underside Plazas & 12 Zero-G Blocks!
  for (const side of [-1, 1]) {
    b.addBox('astrosophy', side * 66, 412, -1205, 6, 76, 104, 'secondary', SOLID, {
      region: 'castle',
      tags: ['escher-keep-wall'],
    });
    b.addBox('astrosophy', side * 42, 374, -1205, 44, 5, 88, 'primary', SOLID, {
      region: 'castle',
    });
  }
  for (let z = 0; z < 12; z++) {
    const ang = (z / 12) * Math.PI * 2;
    b.addOrientedBox(
      'astrosophy',
      Math.cos(ang) * 95,
      395 + (z % 3) * 18,
      -1215 + Math.sin(ang) * 75,
      14,
      14,
      14,
      z * 0.4,
      z * 0.5,
      0,
      z % 2 === 0 ? 'primary' : 'accent',
      SOLID,
      { region: 'castle', tags: ['zero-g-planetoid'] },
    );
  }
  collectibles.addSeal({
    id: 'seal-castle-astrosophy',
    title: 'Inverted Grand Staircase Seal',
    school: 'astrosophy',
    x: 55,
    y: 373,
    z: -1165,
  });

  // ===========================================================================
  // 13. THE CONSERVATORY APEX (+460m, z=-1235) — 12-SCHOOL CROWN COLONNADE & SOLIS!
  // ===========================================================================
  b.addCylinderColumn('conservatory', 0, 452, -1235, 58, 54, 8, 12, 'glow', SOLID, {
    id: 'castle-conservatory-apex-crown-dais',
    hero: true,
    region: 'castle',
    kind: 'altar-pad',
    tags: ['apex', 'chancellor-dais'],
  });
  // Monumental 12-School Heraldic Colonnade ringing the +460m Apex (1 pillar per School!)
  const schoolList = (Object.keys(SCHOOL_DEFINITIONS) as SchoolId[]).filter(
    (s) => s !== 'conservatory',
  );
  for (let i = 0; i < schoolList.length; i++) {
    const a = (i / schoolList.length) * Math.PI * 2;
    const px = Math.cos(a) * 44;
    const pz = -1235 + Math.sin(a) * 44;
    b.addBox(schoolList[i], px, 469, pz, 5.5, 18, 5.5, 'accent', SOLID, {
      region: 'castle',
      kind: 'tower-spire',
      tags: ['apex-school-pillar'],
    });
  }
  b.addSkyRingGate('astrosophy', 0, 484, -1235, 36, 2.6, 0, {
    id: 'castle-apex-celestial-halo',
    region: 'castle',
  });

  // Seal #37 — The Grand Conservatory Crown Seal!
  collectibles.addSeal({
    id: 'seal-conservatory-apex-crown',
    title: 'Grand Conservatory Apex Crown Seal',
    school: 'conservatory',
    x: 0,
    y: 468,
    z: -1255,
  });

  collectibles.addMoteChain(
    'conservatory',
    [
      new THREE.Vector3(-380, 245, -975),
      new THREE.Vector3(-210, 305, -1025),
      new THREE.Vector3(-65, 355, -1075),
      new THREE.Vector3(-25, 415, -1155),
      new THREE.Vector3(0, 465, -1235),
    ],
    34,
  );
}
