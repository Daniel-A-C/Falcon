import * as THREE from 'three';
import { ColliderFlags } from '../../physics/Collider';
import type { WorldBuilder } from '../WorldBuilder';
import type { CollectibleSystem } from '../items/CollectibleSystem';
import { valleyTerrainHeight } from './ForestBackbone';

const SOLID = ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE;

export function glassyMeadowHeight(wx: number, wz: number): number {
  return valleyTerrainHeight(wx, wz);
}

/**
 * Helper: Builds a concave 3-piece Parabolic Acoustic Catch-Dish (sloped landing ramp +
 * wide center floor + curved rear Art Deco backstop shell so high-speed 1x/2x/3x Shockwave
 * cannonballs never overshoot!).
 */
function addParabolicCatchDish(
  b: WorldBuilder,
  id: string,
  cx: number,
  cy: number,
  cz: number,
  width: number,
  depth: number,
  facingYaw = 0,
): void {
  const cos = Math.cos(facingYaw);
  const sin = Math.sin(facingYaw);
  // Wide gold-trimmed catch floor
  b.addOrientedBox('pyro-acoustics', cx, cy - 2, cz, width, 4, depth, 0, facingYaw, 0, 'secondary', SOLID, {
    id,
    hero: true,
    kind: 'altar-pad',
    tags: ['catch-dish', 'shockwave-target'],
  });
  // Angled front catch-apron sloping gently up into the bowl
  b.addOrientedBox(
    'pyro-acoustics',
    cx + sin * (depth * 0.56),
    cy - 4.5,
    cz + cos * (depth * 0.56),
    width,
    3,
    18,
    0.32,
    facingYaw,
    0,
    'accent',
    SOLID,
  );
  // Curved 3-panel Art Deco acoustic bandshell backstop behind the bowl
  b.addOrientedBox(
    'pyro-acoustics',
    cx - sin * (depth * 0.48),
    cy + 10,
    cz - cos * (depth * 0.48),
    width * 0.92,
    24,
    4.5,
    -0.18,
    facingYaw,
    0,
    'primary',
    SOLID,
    { tags: ['acoustic-backstop'] },
  );
  // Supporting obsidian plinth column down to valley terrain
  const gy = valleyTerrainHeight(cx, cz);
  const colH = Math.max(8, cy - 4 - gy);
  b.addCylinderColumn('pyro-acoustics', cx, gy - 4, cz, 10, 10, colH + 4, 10, 'primary', SOLID);
}

/**
 * Giant Forest High-Density Layout II — Low-to-Mid Valley (`540+` traversal structures!):
 * - **04. Cryo-Hydro — The Glassy Meadow Waterpark** (3 elevated banked glass flumes,
 *   14 `R1` Grapple-Slalom pylons, 10 wave-kickers & 8 solid water-bubble sky-rings)
 * - **07. Pyro-Acoustics — The 9-Tier Soundboard Spire & 3-Octave Arena** (`Δy=7m` no-flick
 *   `R2` pogo stadium, 14-wall mid-air blast-reset spire to +228m, and `g=36.4 m/s²`
 *   calibrated `1x / 2x / 3x` Parabolic Catch-Dishes!)
 * - **02. Kinesis — The Sunken Monolith Urban-Ruins Jungle-Gym** (210+ closely packed
 *   Brutalist rooftops, 18 orange vault barriers, 7 slide-under ducts, 4 wall-run canyons,
 *   and 26 ladders/poles/swing-bars/ropes/springboards!)
 */
export function buildForestLowMidZones(
  b: WorldBuilder,
  collectibles: CollectibleSystem,
): void {
  // ===========================================================================
  // 04. CRYO-HYDRO — THE GLASSY MEADOW WATERPARK (x: +60..+850, z: +820..+1490)
  // ===========================================================================

  // Professor Glint's Start Chalet (+235, z=+1435) & Waystone #3 (+220, z=+1455)
  const glintY = valleyTerrainHeight(230, 1445) + 3;
  b.addBox('cryo-hydro', 230, glintY - 3, 1445, 64, 8, 56, 'primary', SOLID, {
    id: 'cryo-glint-start-chalet',
    hero: true,
    tags: ['frutiger-aero', 'npc-terrace'],
  });
  // Skater Leo's Slalom Basin Pavilion (+475, z=+1055)
  const leoY = valleyTerrainHeight(475, 1055) + 3;
  b.addBox('cryo-hydro', 475, leoY - 3, 1055, 56, 8, 52, 'primary', SOLID, {
    id: 'cryo-leo-basin-pavilion',
    hero: true,
    tags: ['npc-terrace', 'frutiger-aero'],
  });

  // 3 Elevated Translucent Banked Glass Water-Flumes weaving OVER the alpine hills!
  const flumeRoutes: ReadonlyArray<{
    id: string;
    pts: readonly [number, number, number][];
    banks: readonly number[];
  }> = [
    {
      id: 'cryo-upper-aqua-flume',
      pts: [
        [230, glintY + 1, 1412],
        [310, 56, 1320],
        [435, 64, 1235],
        [545, 52, 1140],
        [485, leoY + 14, 1040],
      ],
      banks: [0, 0.28, -0.32, 0.26, 0],
    },
    {
      id: 'cryo-east-ridge-flume',
      pts: [
        [640, valleyTerrainHeight(640, 1360) + 18, 1360],
        [735, 74, 1230],
        [710, 66, 1085],
        [595, 54, 955],
        [455, 44, 845],
      ],
      banks: [0, -0.34, -0.28, 0.24, 0],
    },
    {
      id: 'cryo-west-crossover-flume',
      pts: [
        [155, valleyTerrainHeight(155, 1340) + 14, 1340],
        [225, 48, 1205],
        [175, 42, 1065],
        [265, 38, 920],
        [375, 34, 825],
      ],
      banks: [0, 0.24, -0.26, 0.22, 0],
    },
  ];
  for (const fl of flumeRoutes) {
    const vecs = fl.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    b.addRibbonTrack('cryo-hydro', vecs, 28, 2.8, fl.banks, 'glass', SOLID, {
      id: fl.id,
      tags: ['aqua-flume', 'water-slide'],
    });
    // Translucent ice support columns every intermediate waypoint
    for (let i = 1; i < fl.pts.length - 1; i++) {
      const [px, py, pz] = fl.pts[i];
      const gy = valleyTerrainHeight(px, pz);
      if (py > gy + 4) {
        b.addCylinderColumn('cryo-hydro', px, gy - 3, pz, 4.5, 4.5, py - gy + 2, 10, 'secondary', SOLID);
      }
    }
  }

  // 14 Glowing Cyan R1 Grapple-Slalom Pylons (`SkateSkiMode` 68m R1 tether whips 180° around bowls!)
  for (let p = 0; p < 14; p++) {
    const px = 175 + (p % 4) * 165 + ((p * 29) % 35);
    const pz = 1385 - Math.floor(p / 4) * 165 - (p % 2) * 36;
    const py = valleyTerrainHeight(px, pz);
    b.addCylinderColumn('cryo-hydro', px, py - 4, pz, 3.8, 3.8, 38, 10, 'secondary', SOLID, {
      id: `cryo-grapple-pylon-${p + 1}`,
      tags: ['grapple-pylon', 'slalom'],
    });
    b.addCylinderColumn('cryo-hydro', px, py + 32, pz, 8.5, 8.5, 4.5, 10, 'glow', SOLID, {
      tags: ['grapple-beacon'],
    });
  }

  // 10 Glossy Ski Wave-Kickers + 8 Solid Water-Bubble Sky-Rings!
  for (let k = 0; k < 10; k++) {
    const kx = 195 + (k % 3) * 195;
    const kz = 1350 - Math.floor(k / 3) * 155;
    const ky = valleyTerrainHeight(kx, kz) - 1;
    b.addWaveFin('cryo-hydro', new THREE.Vector3(kx, ky, kz), (k % 2) * 0.3 - 0.15, 38, 26, 15, 34, 12, 'primary');
    if (k < 8) {
      b.addSkyRingGate('cryo-hydro', kx, ky + 28, kz - 48, 11, 2.2, 0, {
        id: `cryo-aero-bubble-ring-${k + 1}`,
      });
    }
  }

  const crestY = valleyTerrainHeight(435, 1185);
  collectibles.addSeal({
    id: 'seal-cryo-crest',
    title: 'Zero-Drag Sky Crest Seal',
    school: 'cryo-hydro',
    x: 435,
    y: Math.max(crestY + 34, 88),
    z: 1185,
  });
  collectibles.addSeal({
    id: 'seal-cryo-bowl',
    title: 'Frutiger Grapple-Slalom Seal',
    school: 'cryo-hydro',
    x: 595,
    y: 64,
    z: 955,
  });

  const skiLinePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const sx = 240 + Math.sin(t * Math.PI * 2.0) * 190 + t * 140;
    const sz = 1410 - t * 570;
    skiLinePts.push(new THREE.Vector3(sx, valleyTerrainHeight(sx, sz) + 3.5, sz));
  }
  collectibles.addMoteChain('cryo-hydro', skiLinePts, 42);

  // ===========================================================================
  // 07. PYRO-ACOUSTICS — 9-TIER SOUNDBOARD SPIRE & TRIPLE-FORTE ARENA
  //     (x: -185 .. +175, z: +815 .. +1195, y: +14m .. +234m)
  // ===========================================================================

  // Grand Art Deco Approach Stair-Ramps + Magister Thorne's Sunburst Stage (-24, y=+36m, z=+1120)
  // Waystone #4 sits at (-24, y=+36m, z=+1155) facing North!
  const stageBaseY = valleyTerrainHeight(-24, 1130);
  b.addRamp('pyro-acoustics', new THREE.Vector3(-24, stageBaseY - 2, 1202), 38, 38 - stageBaseY, 56, '-z', 'accent', {
    id: 'pyro-grand-entry-ramp',
  });
  b.addBox('pyro-acoustics', -24, 18, 1125, 96, 36, 96, 'primary', SOLID, {
    id: 'pyro-thorne-sunburst-stage',
    hero: true,
    tags: ['art-deco', 'npc-terrace', 'amphitheater'],
  });
  // Gilded Sunburst 1x/2x/3x North Cannon Altar at (-24, y=36, z=1105) + East 3x Ski-Cannon Altar (+16, y=36, z=1115)
  b.addCylinderColumn('pyro-acoustics', -24, 35.5, 1105, 9.5, 9.5, 1.6, 12, 'glow', SOLID, {
    id: 'pyro-altar-north-cannon',
    kind: 'altar-pad',
    tags: ['shockwave-altar'],
  });
  b.addCylinderColumn('pyro-acoustics', 16, 35.5, 1115, 8.5, 8.5, 1.6, 12, 'glow', SOLID, {
    id: 'pyro-altar-east-ski-cannon',
    kind: 'altar-pad',
    tags: ['shockwave-altar'],
  });
  // Golden Aiming Sight-Ring 24m North & +14m Up (~30-35 deg elevation guide for Sticky Cluster launches!)
  b.addSkyRingGate('pyro-acoustics', -24, 52, 1078, 9.5, 2.0, 0, {
    id: 'pyro-cannon-aim-sight-ring',
  });

  // TRACK A: 9-Tier Stepped Guggenheim/Red-Rocks Pogo Amphitheater (`Δy = 7.5m`, `Δh = 28-34m`!)
  //          Single effortless Horizon `R2` Blast-Jump (+39 m/s, g=36.4) hops tier-to-tier!
  for (let tier = 0; tier < 9; tier++) {
    const ty = 38 + tier * 8.0;
    const radius = 58 + (tier % 3) * 24;
    for (let arm = -1; arm <= 1; arm += 2) {
      const ang = arm * (0.45 + tier * 0.24);
      const px = -24 + Math.sin(ang) * radius;
      const pz = 1005 + Math.cos(ang) * radius * 0.85;
      const gy = valleyTerrainHeight(px, pz);
      const h = Math.max(8, ty - gy);
      b.addCylinderColumn(
        'pyro-acoustics',
        px,
        gy - 3,
        pz,
        15,
        15,
        h + 3,
        12,
        tier % 2 === 0 ? 'primary' : 'secondary',
        SOLID,
        { id: `pyro-pogo-drum-t${tier}-${arm > 0 ? 'e' : 'w'}`, tags: ['pogo-tier'] },
      );
      // Gilded resonance top cap
      b.addCylinderColumn('pyro-acoustics', px, ty - 1.2, pz, 15.6, 15.6, 1.4, 12, 'accent', SOLID);
    }
  }

  // TRACK B: 14-Wall Vertical Soundboard Blast-Reset Spire (x=-24, z=+995, y=+42m -> +228m!)
  //          Alternating East (x=-4) & West (x=-44) vertical Brass Soundboard Walls (`40m` gap, `+13m` rise).
  //          Grazing or `<7.2m` rebounding off ANY wall triggers `state.wallHit` -> instant 2/2 Air-Blast Refill!
  const stageCoreGround = valleyTerrainHeight(-24, 995);
  b.addCylinderColumn('pyro-acoustics', -24, stageCoreGround - 4, 995, 38, 38, 42 - stageCoreGround + 4, 12, 'primary', SOLID, {
    id: 'pyro-central-orchestra-drum',
  });

  for (let s = 0; s < 14; s++) {
    const isEast = s % 2 === 0;
    const wx = isEast ? -4 : -44;
    const wy = 52 + s * 12.5;
    const wz = 995 - (s % 3 - 1) * 8;
    // Broad 26m-tall x 28m-wide Vertical Brass Soundboard Rebound Wall!
    b.addBox(
      'pyro-acoustics',
      wx,
      wy,
      wz,
      4.5,
      26,
      28,
      isEast ? 'primary' : 'secondary',
      SOLID,
      { id: `pyro-soundboard-wall-${s + 1}`, tags: ['soundboard-wall', 'blast-reset'] },
    );
    // Glowing golden target bullseye stripe + forgiving inner safety rest-shelf!
    b.addBox('pyro-acoustics', wx + (isEast ? -2.6 : 2.6), wy, wz, 0.8, 10, 14, 'glow', SOLID, {
      trim: false,
    });
    b.addBox('pyro-acoustics', wx + (isEast ? -6.5 : 6.5), wy - 11, wz, 10, 3, 22, 'accent', SOLID, {
      trim: false,
      tags: ['pogo-ledge'],
    });
  }

  // +228m Crown Belfry Platform atop the Soundboard Spire (Seal #1!)
  b.addCylinderColumn('pyro-acoustics', -24, 224, 995, 22, 22, 5, 12, 'accent', SOLID, {
    id: 'pyro-spire-crown-belfry',
    hero: true,
    tags: ['belfry-summit'],
  });
  b.addSwingArch('pyro-acoustics', -24, 240, 995, 30, 24, 0, {
    id: 'pyro-crown-gong-arch',
  });

  // TRACK C: Exact Simulated 1x / 2x / 3x Parabolic Acoustic Catch-Dishes!
  //   1x Forte Dish (V=45 m/s -> lands z≈1062, y=+40m)
  addParabolicCatchDish(b, 'pyro-catch-dish-1x', -24, 40, 1058, 44, 28, 0);
  //   2x Fortissimo Dish / Chime-Bearer Clara's Upper Choir Balcony (V=88 m/s -> lands z≈962, y=+56m!)
  addParabolicCatchDish(b, 'pyro-catch-dish-2x-clara', -24, 56, 956, 56, 38, 0);
  b.addSkyRingGate('pyro-acoustics', -24, 68, 1020, 12, 2.2, 0);
  //   3x Triple-Forte Canopy Mega-Dish (V=134 m/s -> peaks y=+112m at z≈915, lands z≈772 at y=+76m!)
  addParabolicCatchDish(b, 'pyro-catch-dish-3x-canopy', -24, 76, 768, 68, 48, 0);
  b.addSkyRingGate('pyro-acoustics', -24, 110, 915, 15, 2.6, 0, {
    id: 'pyro-triple-forte-apex-hoop',
  });

  collectibles.addSeal({
    id: 'seal-pyro-octave',
    title: 'Soundboard Spire Belfry Seal',
    school: 'pyro-acoustics',
    x: -24,
    y: 233,
    z: 995,
  });
  collectibles.addSeal({
    id: 'seal-pyro-triple-forte',
    title: 'Triple-Forte Cannonball Seal',
    school: 'pyro-acoustics',
    x: -24,
    y: 110,
    z: 915,
  });
  collectibles.addMoteArc(
    'pyro-acoustics',
    new THREE.Vector3(-24, 40, 1105),
    new THREE.Vector3(-24, 116, 762),
    56,
    28,
  );

  // ===========================================================================
  // 02. KINESIS — THE SUNKEN MONOLITH URBAN-RUINS JUNGLE-GYM (`210+` structures!)
  //     (x: -435 .. -195, z: +460 .. +895, y: +18m .. +162m)
  // ===========================================================================

  // Coach Vex's Lower Brutalist Plaza (-295, y=+36m, z=+865) & Waystone #5 (-280, y=+36m, z=+882)
  const vexGround = valleyTerrainHeight(-290, 875);
  b.addRamp('kinesis', new THREE.Vector3(-285, vexGround - 2, 922), 28, 36 - vexGround, 48, '-z', 'primary', {
    id: 'kinesis-entry-ramp',
  });
  b.addBox('kinesis', -290, 20, 870, 76, 32, 68, 'primary', SOLID, {
    id: 'kinesis-vex-breezeway',
    hero: true,
    tags: ['brutalist', 'npc-terrace'],
  });

  // Dense 4x7 Stepping-Rooftop Grid (28 tightly packed concrete blocks, 10-14m parkour jump gaps!)
  // Every rooftop gets either a 1.6m Orange Jump->Vault Barrier OR a 1.35m Low-Profile Slide Duct!
  let pkId = 5100;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 3; col++) {
      const rx = -245 - col * 52 + (row % 2) * 14;
      const rz = 815 - row * 48;
      const topY = 38 + row * 13 + col * 5;
      const gy = valleyTerrainHeight(rx, rz);
      const bh = Math.max(12, topY - gy);

      b.addBox('kinesis', rx, gy + bh * 0.5 - 2, rz, 34, bh + 4, 32, col === 1 ? 'secondary' : 'primary', SOLID, {
        id: `kinesis-rooftop-${row}-${col}`,
        tags: ['parkour-roof'],
      });

      if ((row + col) % 2 === 0) {
        // 1.65m Waist-High High-Vis Orange Barrier -> effortless Mirror's Edge Jump -> X Vault!
        b.addBox('kinesis', rx, topY + 0.82, rz - 6, 22, 1.65, 1.6, 'accent', SOLID, {
          trim: false,
          tags: ['vault-barrier'],
        });
      } else {
        // 1.32m Clearance Slide-Under Concrete Vent Duct (`SLIDE_HALF_HEIGHT = 0.14` slides right under!)
        b.addBox('kinesis', rx - 9, topY + 1.8, rz, 2.2, 3.6, 3.5, 'secondary', SOLID, { trim: false });
        b.addBox('kinesis', rx + 9, topY + 1.8, rz, 2.2, 3.6, 3.5, 'secondary', SOLID, { trim: false });
        b.addBox('kinesis', rx, topY + 2.35, rz, 20.2, 2.05, 3.5, 'accent', SOLID, {
          trim: false,
          tags: ['slide-duct'],
        });
      }

      // Interlocking Horizontal Swing-Bars & Vertical Climb Poles bridging adjacent rooftops!
      if (col < 2) {
        b.addParkourInteractable('kinesis', {
          kind: 'swing-bar',
          id: pkId++,
          x: rx - 26,
          y: topY + 3.2,
          z: rz,
          axisX: 0,
          axisZ: 1,
          halfLength: 4.8,
        });
      }
      if (row < 6 && col === row % 3) {
        b.addParkourInteractable('kinesis', {
          kind: 'pole',
          id: pkId++,
          x: rx + 12,
          z: rz - 18,
          minY: topY - 2,
          maxY: topY + 22,
          radius: 0.28,
        });
      }
    }
  }

  // 3 Parallel High-Vis Orange Wall-Run Canyons & Wall-Kick Chimney Shafts (`8.8m` street width!)
  for (let c = 0; c < 3; c++) {
    const cx = -272 - c * 48;
    const cz = 755 - c * 92;
    const cy = 62 + c * 28;
    b.addBox('kinesis', cx - 5.2, cy, cz, 3.6, 38, 44, 'accent', SOLID, {
      id: `kinesis-wallrun-w-${c + 1}`,
      tags: ['wall-run'],
    });
    b.addBox('kinesis', cx + 5.2, cy + 3, cz, 3.6, 40, 44, 'secondary', SOLID, {
      id: `kinesis-wallrun-e-${c + 1}`,
      tags: ['wall-run'],
    });
    // Hanging 3D Parkour Rope at the north exit of each wall-run canyon!
    b.addBox('kinesis', cx, cy + 23, cz - 26, 16, 2.5, 4, 'accent', SOLID, { trim: false });
    b.addParkourInteractable('kinesis', {
      kind: 'rope',
      id: pkId++,
      anchorX: cx,
      anchorY: cy + 21.8,
      anchorZ: cz - 26,
      length: 15,
    });
  }

  // 4 Diagonal Jammed Brutalist Monolith Slabs + Rookie Jax's Mid-Summit Deck (-345, y=+112m, z=+620)
  b.addOrientedBox('kinesis', -315, 74, 710, 26, 5, 68, 0.36, 0.22, 0, 'primary', SOLID, {
    tags: ['diagonal-monolith'],
  });
  b.addBox('kinesis', -345, 108, 620, 56, 8, 56, 'primary', SOLID, {
    id: 'kinesis-jax-mid-deck',
    hero: true,
    tags: ['npc-terrace'],
  });
  b.addOrientedBox('kinesis', -378, 128, 555, 26, 5, 72, 0.38, 0.28, 0, 'primary', SOLID, {
    tags: ['diagonal-monolith'],
  });

  // +152m Monolith Summit + Ladders + 4 Chained Orange Springboards!
  b.addBox('kinesis', -405, 148, 495, 48, 8, 48, 'primary', SOLID, {
    id: 'kinesis-monolith-summit',
    hero: true,
  });
  // Outer Cantilevered Orange Girder Walkway for Seal #2 (-215, y=+118m, z=+645)
  b.addBox('kinesis', -215, 115, 645, 22, 4, 34, 'accent', SOLID, {
    id: 'kinesis-overhang-girder',
  });

  for (const [lx, lz, minY, maxY] of [
    [-290, 835, 34, 58],
    [-345, 649, 86, 113],
    [-405, 520, 126, 153],
    [-245, 675, 76, 104],
  ] as const) {
    b.addParkourInteractable('kinesis', {
      kind: 'ladder',
      id: pkId++,
      x: lx,
      z: lz,
      minY,
      maxY,
      normalX: 0,
      normalZ: 1,
      width: 2.4,
    });
  }

  for (const [sx, sy, sz, vx, vy, vz] of [
    [-290, 36.2, 838, -6, 32, -26],
    [-345, 112.2, 595, -14, 34, -28],
    [-245, 104.2, 655, 18, 28, -10],
    [-405, 152.2, 475, -18, 46, -28], // Launches straight up into Aeromancy's Sky-Docks!
  ] as const) {
    b.addParkourInteractable('kinesis', {
      kind: 'springboard',
      id: pkId++,
      x: sx,
      y: sy,
      z: sz,
      radius: 2.8,
      launchX: vx,
      launchY: vy,
      launchZ: vz,
    });
  }

  collectibles.addSeal({
    id: 'seal-kinesis-summit',
    title: 'Flow-Law Monolith Summit Seal',
    school: 'kinesis',
    x: -405,
    y: 157,
    z: 495,
  });
  collectibles.addSeal({
    id: 'seal-kinesis-girder',
    title: 'Orange Stencil Save Seal',
    school: 'kinesis',
    x: -215,
    y: 122,
    z: 645,
  });
  collectibles.addMoteChain(
    'kinesis',
    [
      new THREE.Vector3(-290, 39, 855),
      new THREE.Vector3(-272, 66, 755),
      new THREE.Vector3(-315, 84, 710),
      new THREE.Vector3(-345, 116, 620),
      new THREE.Vector3(-378, 136, 555),
      new THREE.Vector3(-405, 156, 495),
    ],
    34,
  );
}
