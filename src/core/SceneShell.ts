import * as THREE from 'three';
import type { PlayerState } from '../movement/PlayerState';
import { ColliderFlags } from '../physics/Collider';
import {
  CollisionWorld,
  type HomingTarget,
  type RailBoostZone,
  type RampDirection,
} from '../physics/CollisionWorld';

/**
 * 3D viewport shell with color-cordoned mode zones:
 * - West (Cyan): Big Tribes-style 2D rolling hills & blue ramp lane (clear of buildings)
 * - North-East (Red): Web-swinging skyscraper district
 * - North (Blue), East (Orange), South-East (Indigo), South (Magenta): Cordoned future zone pads
 */
export class SceneShell {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly world: CollisionWorld;
  public readonly playerMesh: THREE.Group;
  private readonly playerGravityQuat = new THREE.Quaternion();
  private readonly playerTargetGravityQuat = new THREE.Quaternion();
  private readonly playerLocalQuat = new THREE.Quaternion();
  private readonly playerLocalEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  private readonly playerBodyMat: THREE.MeshStandardMaterial;
  private readonly playerBodyMesh: THREE.Mesh;
  private readonly playerVisorMat: THREE.MeshStandardMaterial;
  private readonly playerVisorMesh: THREE.Mesh;
  private readonly castHandMat: THREE.MeshStandardMaterial;
  private readonly castHandMesh: THREE.Mesh;
  private readonly leftHandMat: THREE.MeshStandardMaterial;
  private readonly leftHandMesh: THREE.Mesh;
  private readonly wingsMesh: THREE.Mesh;
  private readonly chuteMesh: THREE.Mesh;
  private readonly kartMesh: THREE.Group;
  private readonly kartWheelMounts: Array<{
    pivot: THREE.Group;
    sideSign: number;
    frontSign: number;
  }> = [];
  private readonly kartSideFlames: {
    left: THREE.Mesh;
    right: THREE.Mesh;
  };
  private readonly kartFlameMat: THREE.MeshBasicMaterial;
  private readonly jetPlumesGroup: THREE.Group;
  private readonly drillMesh: THREE.Mesh;
  private readonly phaseSwimGroup: THREE.Group;
  private readonly phaseSwimRing: THREE.Mesh;
  private readonly projectileMesh: THREE.Mesh;
  private readonly projectileMat: THREE.MeshBasicMaterial;
  private readonly shockwaveOrbPool: Array<{
    group: THREE.Group;
    core: THREE.Mesh;
    ring: THREE.Mesh;
    coreMat: THREE.MeshBasicMaterial;
    ringMat: THREE.MeshBasicMaterial;
  }> = [];
  private readonly _visUp = new THREE.Vector3(0, 1, 0);
  private readonly _visX = new THREE.Vector3();
  private readonly _visY = new THREE.Vector3();
  private readonly _visZ = new THREE.Vector3();
  private readonly _visMat = new THREE.Matrix4();
  private readonly gelMeshPool: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
  }> = [];
  private syncedGelVersion = -1;

  private readonly trailPoints: Float32Array;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailLine: THREE.Line;
  private readonly trailMaxPoints = 40;
  private trailCount = 0;

  // Dual-hand tether visual beams + anchor markers
  private readonly tetherPositions = new Float32Array(6);
  private readonly tetherGeo: THREE.BufferGeometry;
  private readonly tetherLine: THREE.Line;
  private readonly tetherAnchorMesh: THREE.Mesh;

  private readonly leftTetherPositions = new Float32Array(6);
  private readonly leftTetherGeo: THREE.BufferGeometry;
  private readonly leftTetherLine: THREE.Line;
  private readonly leftTetherAnchorMesh: THREE.Mesh;
  private readonly homingReticleGroup: THREE.Group;
  private readonly blinkMarkerGroup: THREE.Group;
  private readonly blinkMarkerMat: THREE.MeshBasicMaterial;
  private readonly blinkLedgeHalo: THREE.Mesh;
  private readonly blinkLaunchArrowGroup: THREE.Group;
  private readonly warpBeaconGroup: THREE.Group;
  private readonly gravityAimArrowGroup: THREE.Group;
  private readonly gravityCompassGroup: THREE.Group;
  private readonly gravityCompassMat: THREE.MeshBasicMaterial;
  private readonly gravityDebris: Array<{
    mesh: THREE.Mesh;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    rotSpeed: THREE.Vector3;
  }> = [];
  private readonly gravityNpcs: Array<{
    anchor: THREE.Group;
    bodyPivot: THREE.Group;
    baseY: number;
    phase: number;
    baseYaw: number;
  }> = [];
  private readonly dynamicOrbVisuals: Array<{
    target: HomingTarget;
    mesh: THREE.Group;
  }> = [];
  private readonly burstPool: Array<{
    group: THREE.Group;
    ringMat: THREE.MeshBasicMaterial;
    coreMat: THREE.MeshBasicMaterial;
    age: number;
    duration: number;
    baseScale: number;
    active: boolean;
  }> = [];
  private dynamicClock = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0f172a');
    this.scene.fog = new THREE.FogExp2('#0f172a', 0.00085);

    this.camera = new THREE.PerspectiveCamera(
      65,
      window.innerWidth / window.innerHeight,
      0.1,
      2600,
    );

    this.world = new CollisionWorld(20);

    // Lighting
    const hemi = new THREE.HemisphereLight('#bae6fd', '#1e293b', 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff7ed', 2.2);
    sun.position.set(70, 120, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 360;
    const extent = 160;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Base Ground Slab (2400 x 2400m, thick 8m slab for bulletproof anti-tunneling)
    const groundGeo = new THREE.PlaneGeometry(2400, 2400);
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#172033',
      roughness: 0.9,
      metalness: 0.05,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(150, 0, 150);
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.world.addBox(
      new THREE.Vector3(-1050, -8, -1050),
      new THREE.Vector3(1350, 0, 1350),
      ColliderFlags.SOLID | ColliderFlags.SKATABLE | ColliderFlags.SWINGABLE,
    );

    const grid = new THREE.GridHelper(2400, 200, '#334155', '#1e293b');
    grid.position.set(150, 0.02, 150);
    this.scene.add(grid);

    // =========================================================================
    // ZONE 1 — CYAN ZONE: Tribes Hills + Mega Alpine Basin (WEST, snug to Red City!)
    // =========================================================================
    this.addZoneBorder(-115, -25, 220, 250, '#06b6d4');

    const hillMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.14,
      flatShading: true,
    });
    // Existing 200m x 220m rolling hills pulled closer to Red City (x: -215..-15, z: -135..+85)
    this.addRollingHillsMesh(-215, -135, 200, 220, 36, 40, tribesHillHeight, hillMat, 22);

    // Mega Alpine Tribes Basin right beside it (x: -485..-220, z: -260..+110, 35m-56m peaks!)
    this.addZoneBorder(-352.5, -75, 280, 390, '#38bdf8');
    this.addRollingHillsMesh(-485, -260, 265, 370, 36, 44, megaAlpineHillHeight, hillMat, 54);

    // Blue ramp & wave lane right along the Cyan/Red border avenue (x = -8)
    const rampMat = new THREE.MeshStandardMaterial({
      color: '#0ea5e9',
      roughness: 0.42,
      metalness: 0.16,
    });
    const waveMat = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      roughness: 0.38,
      metalness: 0.14,
      flatShading: true,
    });
    this.addRampBlock(new THREE.Vector3(-8, 0, -10), 10, 4.2, 16, '-z', rampMat);
    this.addRampBlock(new THREE.Vector3(-8, 0, -48), 10, 5.0, 18, '+z', rampMat);
    this.addCurvedHillMesh(-8, 12, buildWaveHillProfile(), waveMat);

    // =========================================================================
    // ZONE 2 — RED ZONE: Expanded Varied Web-Swinging Skyline (EAST, snug to Cyan & Blue!)
    // =========================================================================
    this.addZoneBorder(125, -130, 230, 260, '#ef4444');

    const towerMats = [
      new THREE.MeshStandardMaterial({ color: '#272230', roughness: 0.62, metalness: 0.24 }),
      new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.55, metalness: 0.3 }),
      new THREE.MeshStandardMaterial({ color: '#31232b', roughness: 0.68, metalness: 0.18 }),
    ];
    const redTrimMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#991b1b',
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });

    // [x, z, widthX, height, depthZ, matIdx, steppedTopHeight?]
    const towerSpecs: Array<[number, number, number, number, number, number, number?]> = [
      // Front avenue (right across the boulevard from the Cyan Hills!)
      [26, -28, 14, 38, 14, 0],
      [64, -32, 18, 52, 14, 1, 14],
      [108, -28, 16, 44, 18, 2],
      [154, -34, 20, 62, 16, 0, 16],
      [202, -30, 16, 46, 16, 1],
      // Second avenue (wide swinging canyon)
      [32, -82, 16, 56, 18, 1, 14],
      [76, -88, 22, 68, 18, 0, 18],
      [124, -84, 16, 50, 22, 2],
      [172, -90, 20, 76, 18, 1, 16],
      [216, -84, 16, 54, 16, 0],
      // Third avenue (tallest skyline core)
      [38, -140, 18, 64, 16, 2],
      [84, -146, 20, 82, 20, 1, 20],
      [136, -142, 22, 60, 18, 0],
      [186, -148, 18, 72, 20, 2, 16],
      [226, -140, 16, 52, 18, 1],
      // Far North skyline
      [48, -200, 18, 54, 18, 0],
      [98, -206, 22, 74, 18, 2, 16],
      [150, -202, 18, 66, 20, 1],
      [202, -206, 20, 58, 18, 0],
      // Tighter side-alley towers for dual-web canyon slingshots
      [54, -114, 12, 42, 12, 2],
      [148, -114, 12, 48, 12, 1],
    ];

    for (const [x, z, wx, h, dz, matIdx, stepH] of towerSpecs) {
      const mat = towerMats[matIdx % towerMats.length];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(wx, h, dz), mat);
      mesh.position.set(x, h / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Crimson facade trim band strictly BELOW roof (y = h - 1.1, height 0.7 -> top at h - 0.75)
      // Zero coplanar faces -> zero Z-fighting!
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(wx + 0.35, 0.7, dz + 0.35),
        redTrimMat,
      );
      trim.position.set(x, h - 1.1, z);
      this.scene.add(trim);

      this.world.addBoxCenterSize(
        new THREE.Vector3(x, h / 2, z),
        new THREE.Vector3(wx, h, dz),
        ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
      );

      // Optional stepped upper penthouse tier for visual variety & multi-level anchors
      if (stepH && stepH > 0) {
        const sw = wx * 0.58;
        const sd = dz * 0.58;
        const stepY = h + stepH / 2;
        const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(sw, stepH, sd), mat);
        stepMesh.position.set(x, stepY, z);
        stepMesh.castShadow = true;
        stepMesh.receiveShadow = true;
        this.scene.add(stepMesh);

        const stepTrim = new THREE.Mesh(
          new THREE.BoxGeometry(sw + 0.3, 0.55, sd + 0.3),
          redTrimMat,
        );
        stepTrim.position.set(x, h + stepH - 0.9, z);
        this.scene.add(stepTrim);

        this.world.addBoxCenterSize(
          new THREE.Vector3(x, stepY, z),
          new THREE.Vector3(sw, stepH, sd),
          ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
        );
      }
    }

    // Overhead Crimson sky-bridges connecting towers for under-arch & dual-web swinging
    const bridgeSpecs: Array<[number, number, number, number, number, number]> = [
      [45, 26, -30, 24, 2.2, 5.0],
      [131, 34, -31, 26, 2.4, 5.5],
      [100, 40, -86, 28, 2.4, 5.5],
      [61, 46, -143, 30, 2.4, 5.5],
      [161, 44, -145, 30, 2.4, 5.5],
    ];
    for (const [x, y, z, w, h, d] of bridgeSpecs) {
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), redTrimMat);
      bridge.position.set(x, y, z);
      bridge.castShadow = true;
      bridge.receiveShadow = true;
      this.scene.add(bridge);

      this.world.addBoxCenterSize(
        new THREE.Vector3(x, y, z),
        new THREE.Vector3(w, h, d),
        ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
      );
    }

    // =========================================================================
    // ZONE 3 — BLUE ZONE: Wingsuit Launch Spire, Arches & Thermals
    // Positioned cleanly North of Cyan Hills & West of Red Skyline (ZERO overlap!)
    // =========================================================================
    this.addZoneBorder(-52, -222, 116, 126, '#3b82f6');

    const blueCliffMat = new THREE.MeshStandardMaterial({
      color: '#1d4ed8',
      roughness: 0.5,
      metalness: 0.2,
    });
    const blueAccentMat = new THREE.MeshStandardMaterial({
      color: '#60a5fa',
      emissive: '#2563eb',
      emissiveIntensity: 0.55,
      roughness: 0.35,
    });

    // 75m Towering Sky-Blue Launch Spire inside the Blue Zone (x=-52, z=-258)
    const spireMesh = new THREE.Mesh(new THREE.BoxGeometry(22, 75, 22), blueCliffMat);
    spireMesh.position.set(-52, 37.5, -258);
    spireMesh.castShadow = true;
    spireMesh.receiveShadow = true;
    this.scene.add(spireMesh);
    this.world.addBoxCenterSize(
      new THREE.Vector3(-52, 37.5, -258),
      new THREE.Vector3(22, 75, 22),
      ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
    );

    const spireTrim = new THREE.Mesh(new THREE.BoxGeometry(22.5, 0.9, 22.5), blueAccentMat);
    spireTrim.position.set(-52, 73.6, -258);
    this.scene.add(spireTrim);

    // 5 Giant Floating Sky-Blue Arches cleanly inside the Blue Zone airspace
    const archSpecs: Array<[number, number, number, number, number]> = [
      [-52, 58, -222, 16, 0],       // Straight south off the 75m spire
      [-52, 42, -182, 15, 0],       // Lower ring heading toward the Cyan/Red junction
      [-86, 52, -210, 15, 0.45],    // West banking line toward the Cyan Mega Alpine peaks
      [-88, 38, -174, 15, 0.35],    // Lower west exit into the Cyan Hills
      [-14, 50, -196, 15, -0.5],    // East banking line toward the Red Skyline!
    ];
    for (const [ax, ay, az, radius, rotY] of archSpecs) {
      const archGeo = new THREE.TorusGeometry(radius, 1.35, 10, 28);
      const archMesh = new THREE.Mesh(archGeo, blueAccentMat);
      archMesh.position.set(ax, ay, az);
      archMesh.rotation.y = rotY;
      archMesh.castShadow = true;
      this.scene.add(archMesh);
    }

    // 3 Glowing Vertical Thermal Updraft Columns inside the Blue Zone
    const thermalSpecs: Array<[number, number, number, number]> = [
      [-52, -234, 11, 88],   // Elevator right in front of the 75m Blue Spire
      [-82, -192, 11, 76],   // West side of Blue Zone (next to Cyan Hills)
      [-20, -176, 11, 80],   // East side of Blue Zone (next to Red Skyline)
    ];
    const thermalMat = new THREE.MeshBasicMaterial({
      color: '#60a5fa',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const thermalRingMat = new THREE.MeshBasicMaterial({
      color: '#93c5fd',
      transparent: true,
      opacity: 0.55,
    });
    for (const [tx, tz, tr, maxY] of thermalSpecs) {
      this.world.addThermalUpdraft({
        x: tx,
        z: tz,
        radius: tr,
        minY: 0,
        maxY,
        liftAccel: 34,
      });

      const colMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(tr, tr, maxY, 18, 1, true),
        thermalMat,
      );
      colMesh.position.set(tx, maxY / 2, tz);
      this.scene.add(colMesh);

      // Subtle rising ring markers inside the thermal column
      for (let ry = 10; ry < maxY; ry += 16) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(tr * 0.82, 0.22, 6, 24),
          thermalRingMat,
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.set(tx, ry, tz);
        this.scene.add(ring);
      }
    }

    // =========================================================================
    // ZONE 4 — ORANGE ZONE: Mirror's Edge Parkour Courtyard (EAST)
    // Vault hurdles, slide-under bars, parallel wall-run alley, chimney shaft & rooftops
    // =========================================================================
    this.addZoneBorder(110, 52, 114, 84, '#f97316');

    const parkourWhiteMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.45,
      metalness: 0.1,
    });
    const parkourOrangeMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#c2410c',
      emissiveIntensity: 0.45,
      roughness: 0.38,
    });

    const addParkourBox = (
      x: number,
      y: number,
      z: number,
      wx: number,
      hy: number,
      dz: number,
      mat: THREE.Material,
    ): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(wx, hy, dz), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      this.world.addBoxCenterSize(
        new THREE.Vector3(x, y, z),
        new THREE.Vector3(wx, hy, dz),
        ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
      );
    };

    // 1. Vault & Slide-Under Hurdle Lane (runs East along z = 28 from x = 62 -> 148)
    const hurdleXs = [68, 92, 116, 140];
    for (const hx of hurdleXs) {
      // 1.4m Mirror Orange auto-vault barrier
      addParkourBox(hx, 0.7, 28, 1.4, 1.4, 8, parkourOrangeMat);
    }
    const slideBarXs = [80, 104, 128];
    for (const sx of slideBarXs) {
      // Slide-under overhead beam (bottom at y = 1.35m -> slide cleanly underneath!)
      addParkourBox(sx, 2.35, 28, 1.6, 2.0, 8, parkourWhiteMat);
      addParkourBox(sx, 1.5, 24.1, 1.2, 3.0, 0.6, parkourOrangeMat);
      addParkourBox(sx, 1.5, 31.9, 1.2, 3.0, 0.6, parkourOrangeMat);
    }

    // 2. Parallel Wall-Run Corridor (tightened 6.5m inner gap for crisp wall-to-wall kicks!)
    addParkourBox(94, 7, 51.75, 44, 14, 2.0, parkourWhiteMat);
    addParkourBox(94, 7, 60.25, 44, 14, 2.0, parkourWhiteMat);
    // Orange Runner's Vision stripes along wall faces (offset 0.08m outward — zero Z-fighting!)
    const stripeA = new THREE.Mesh(new THREE.BoxGeometry(42, 0.7, 0.16), parkourOrangeMat);
    stripeA.position.set(94, 5.5, 52.83);
    this.scene.add(stripeA);
    const stripeB = new THREE.Mesh(new THREE.BoxGeometry(42, 0.7, 0.16), parkourOrangeMat);
    stripeB.position.set(94, 5.5, 59.17);
    this.scene.add(stripeB);
    // Entry & exit decks flanking the wall-run corridor
    addParkourBox(64, 2.0, 56, 12, 4.0, 14, parkourWhiteMat);
    addParkourBox(124, 3.5, 56, 12, 7.0, 14, parkourWhiteMat);

    // 3. Vertical Chimney Shaft (tight 5.2m inner gap, 24m tall — snappy back-and-forth wall-kicks!)
    addParkourBox(149.0, 12, 52, 2.2, 24, 12, parkourWhiteMat);
    addParkourBox(156.4, 12, 52, 2.2, 24, 12, parkourWhiteMat);
    // Upper lookout deck at top of chimney (y = 22.5m)
    addParkourBox(152.7, 23.0, 65, 14, 1.8, 12, parkourOrangeMat);

    // 4. Stepped Rooftop Flow Course (tight 3.5m jumpable gaps -> Jump, Ledge-Grab, Climb-Up or Vault!)
    addParkourBox(72, 1.25, 78, 10, 2.5, 10, parkourWhiteMat);
    addParkourBox(85.5, 2.5, 78, 10, 5.0, 10, parkourOrangeMat);
    addParkourBox(99.0, 3.75, 78, 10, 7.5, 10, parkourWhiteMat);
    addParkourBox(112.5, 5.0, 78, 10, 10.0, 10, parkourOrangeMat);

    // 5. Parkour Interactables Wing: Ladders, Vertical Poles, Swing Bars, Hanging Ropes & Springboards!
    let nextInteractId = 1;
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#fb923c',
      emissive: '#c2410c',
      emissiveIntensity: 0.35,
      metalness: 0.65,
      roughness: 0.25,
    });
    const ropeMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#b45309',
      emissiveIntensity: 0.3,
      roughness: 0.75,
    });

    // Helper: Orange Ladder visual + interactable
    const addLadder = (
      x: number,
      z: number,
      minY: number,
      maxY: number,
      normalX: number,
      normalZ: number,
    ): void => {
      const h = maxY - minY;
      const midY = minY + h * 0.5;
      const sideX = -normalZ * 0.42;
      const sideZ = normalX * 0.42;
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, h, 8), poleMat);
        rail.position.set(x + sideX * s + normalX * 0.08, midY, z + sideZ * s + normalZ * 0.08);
        this.scene.add(rail);
      }
      const rungs = Math.floor(h / 0.55);
      for (let r = 1; r <= rungs; r++) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.07, 0.07), poleMat);
        rung.position.set(x + normalX * 0.08, minY + r * 0.55, z + normalZ * 0.08);
        if (Math.abs(normalX) > 0.5) rung.rotation.y = Math.PI / 2;
        this.scene.add(rung);
      }
      this.world.addParkourInteractable({
        kind: 'ladder',
        id: nextInteractId++,
        x,
        z,
        minY,
        maxY,
        normalX,
        normalZ,
        width: 1.0,
      });
    };

    // Ladders on the exit deck (z = 49 side) and tall rooftop (z = 73 side)
    addLadder(124, 48.95, 0, 7.0, 0, -1);
    addLadder(112.5, 72.95, 0, 10.0, 0, -1);

    // 2 Vertical 360° Climb / Slide Poles (between hurdle lane and wall-run deck)
    for (const [px, pz, ph] of [
      [66, 40, 13.0],
      [76, 40, 13.0],
    ] as const) {
      const poleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, ph, 12), poleMat);
      poleMesh.position.set(px, ph * 0.5, pz);
      poleMesh.castShadow = true;
      this.scene.add(poleMesh);
      this.world.addParkourInteractable({
        kind: 'pole',
        id: nextInteractId++,
        x: px,
        z: pz,
        minY: 0,
        maxY: ph,
        radius: 0.18,
      });
    }

    // Springboard -> 3-Bar Horizontal Swing-Bar Gauntlet -> Mid Deck -> 2 Hanging Ropes -> High Deck (along z = 16!)
    const addSpringboard = (
      x: number,
      y: number,
      z: number,
      launchX: number,
      launchY: number,
      launchZ: number,
    ): void => {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.25, 2.6), parkourOrangeMat);
      pad.position.set(x, y + 0.14, z);
      pad.rotation.z = 0.18;
      this.scene.add(pad);
      this.world.addParkourInteractable({
        kind: 'springboard',
        id: nextInteractId++,
        x,
        y,
        z,
        radius: 1.65,
        launchX,
        launchY,
        launchZ,
      });
    };

    // Springboard at x = 64, z = 16 launching up & east into Swing-Bar 1!
    addSpringboard(64, 0, 16, 13.5, 16.5, 0);

    // 3 Horizontal Swing Bars (bars run along Z so you swing East along +X!)
    for (const bx of [74, 86, 98]) {
      const barY = 6.2;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 5.2, 10), poleMat);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(bx, barY, 16);
      this.scene.add(bar);
      // Support posts flanking the bar
      addParkourBox(bx, barY * 0.5, 13.2, 0.45, barY + 0.5, 0.45, parkourWhiteMat);
      addParkourBox(bx, barY * 0.5, 18.8, 0.45, barY + 0.5, 0.45, parkourWhiteMat);
      this.world.addParkourInteractable({
        kind: 'swing-bar',
        id: nextInteractId++,
        x: bx,
        y: barY,
        z: 16,
        axisX: 0,
        axisZ: 1,
        halfLength: 2.5,
      });
    }

    // Mid-course landing deck at x = 110, z = 16 (height 5.5m)
    addParkourBox(110, 2.75, 16, 9, 5.5, 9, parkourWhiteMat);

    // Overhead Gantry + 2 Hanging Swinging/Climbable Ropes spanning x = 122 & x = 134!
    addParkourBox(128, 14.4, 16, 28, 0.8, 1.0, parkourWhiteMat);
    addParkourBox(114.5, 7.2, 16, 0.8, 14.4, 0.8, parkourWhiteMat);
    addParkourBox(141.5, 7.2, 16, 0.8, 14.4, 0.8, parkourWhiteMat);
    for (const rx of [122, 134]) {
      const ropeLen = 10.5;
      const ropeMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, ropeLen, 8),
        ropeMat,
      );
      ropeMesh.position.set(rx, 14.0 - ropeLen * 0.5, 16);
      this.scene.add(ropeMesh);
      this.world.addParkourInteractable({
        kind: 'rope',
        id: nextInteractId++,
        anchorX: rx,
        anchorY: 14.0,
        anchorZ: 16,
        length: ropeLen,
      });
    }

    // Final High Orange Finish Deck at x = 148, z = 16 (height 8.5m)
    addParkourBox(148, 4.25, 16, 10, 8.5, 10, parkourOrangeMat);

    // =========================================================================
    // ZONE 5 — INDIGO ZONE: 5x Mega Over-Under Sonic Rollercoaster Park (SOUTH-EAST)
    // Spans 550m x 520m (x: +55..+605, z: +105..+625) across 3 vertical crossing tiers!
    // =========================================================================
    this.addZoneBorder(330, 365, 554, 524, '#6366f1');

    const indigoRailMat = new THREE.MeshStandardMaterial({
      color: '#818cf8',
      emissive: '#4f46e5',
      emissiveIntensity: 0.7,
      metalness: 0.78,
      roughness: 0.2,
    });
    const indigoDeckMat = new THREE.MeshStandardMaterial({
      color: '#312e81',
      emissive: '#3730a3',
      emissiveIntensity: 0.32,
      roughness: 0.45,
      metalness: 0.25,
    });
    const indigoOrbMat = new THREE.MeshStandardMaterial({
      color: '#a5b4fc',
      emissive: '#6366f1',
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.35,
    });
    const movingOrbMat = new THREE.MeshStandardMaterial({
      color: '#e879f9',
      emissive: '#c026d3',
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.4,
    });
    const indigoPylonMat = new THREE.MeshStandardMaterial({
      color: '#1e1b4b',
      roughness: 0.6,
      metalness: 0.4,
    });
    const boostStripMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#f59e0b',
      emissiveIntensity: 1.5,
      metalness: 0.5,
      roughness: 0.2,
    });

    const addVisualGrindRail = (
      controlPts: THREE.Vector3[],
      samples: number,
      laneGroup?: number,
      boostZones: readonly RailBoostZone[] = [],
    ): void => {
      const curve = new THREE.CatmullRomCurve3(controlPts);
      const pts = curve.getPoints(samples);
      this.world.addGrindRail(pts, laneGroup, boostZones);

      const tubeGeo = new THREE.TubeGeometry(curve, samples, 0.2, 8, false);
      const tubeMesh = new THREE.Mesh(tubeGeo, indigoRailMat);
      tubeMesh.castShadow = true;
      this.scene.add(tubeMesh);

      // Render glowing golden Turbo Boost Strips & neon chevron rings right on the rail!
      for (const bz of boostZones) {
        const steps = 6;
        for (let k = 0; k <= steps; k++) {
          const u = Math.min(0.99, Math.max(0.01, bz.startT + ((bz.endT - bz.startT) * k) / steps));
          const p = curve.getPointAt(u);
          const tan = curve.getTangentAt(u);
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(k % 2 === 0 ? 1.15 : 0.62, 0.1, 6, 16),
            boostStripMat,
          );
          ring.position.copy(p);
          ring.lookAt(p.clone().add(tan));
          this.scene.add(ring);
        }
      }

      for (let i = 0; i <= samples; i += Math.max(5, Math.floor(samples / 9))) {
        const p = pts[i];
        if (p.y > 0.6) {
          const pylon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.22, 0.36, p.y, 8),
            indigoPylonMat,
          );
          pylon.position.set(p.x, p.y * 0.5, p.z);
          this.scene.add(pylon);
        }
      }
    };

    const addTwinRailPair = (
      centerPts: THREE.Vector3[],
      offsetX: number,
      offsetZ: number,
      samples: number,
      laneGroup: number,
      leftBoosts: readonly RailBoostZone[],
      rightBoosts: readonly RailBoostZone[],
    ): void => {
      const ptsA = centerPts.map(
        (p) => new THREE.Vector3(p.x - offsetX, p.y, p.z - offsetZ),
      );
      const ptsB = centerPts.map(
        (p) => new THREE.Vector3(p.x + offsetX, p.y, p.z + offsetZ),
      );
      addVisualGrindRail(ptsA, samples, laneGroup, leftBoosts);
      addVisualGrindRail(ptsB, samples, laneGroup, rightBoosts);
    };

    const addHomingOrb = (
      x: number,
      y: number,
      z: number,
      kind: 'orb' | 'spring' = 'orb',
      motion?: HomingTarget['motion'],
    ): void => {
      const pos = new THREE.Vector3(x, y, z);
      const target = this.world.addHomingTarget(pos, 1.05, kind, motion);
      const group = new THREE.Group();
      group.position.copy(pos);
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.92, 1),
        motion ? movingOrbMat : indigoOrbMat,
      );
      group.add(orb);
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.3, 0.09, 6, 20),
        motion ? movingOrbMat : indigoRailMat,
      );
      halo.rotation.x = Math.PI / 2;
      group.add(halo);
      this.scene.add(group);
      if (motion) {
        this.dynamicOrbVisuals.push({ target, mesh: group });
      }
    };

    // 1. Entry Spin-Dash Launch Runway & Boost Ramp (feeds straight onto the 380m 3-Lane Highway!)
    this.addRampBlock(
      new THREE.Vector3(58, 0, 140),
      22,
      2.6,
      14,
      '+x',
      indigoDeckMat,
    );

    // 2. 380m 3-Lane Parallel Curved Grind Rail Highway with staggered Lane Boost Strips!
    const highwayBoosts: readonly (readonly RailBoostZone[])[] = [
      [
        { startT: 0.14, endT: 0.2, boostAdd: 20 },
        { startT: 0.66, endT: 0.72, boostAdd: 22 },
      ],
      [
        { startT: 0.38, endT: 0.45, boostAdd: 22 },
        { startT: 0.84, endT: 0.9, boostAdd: 24 },
      ],
      [
        { startT: 0.25, endT: 0.31, boostAdd: 20 },
        { startT: 0.52, endT: 0.58, boostAdd: 22 },
      ],
    ];
    for (const [laneIdx, baseZ] of [
      [0, 132],
      [1, 140],
      [2, 148],
    ] as const) {
      addVisualGrindRail(
        [
          new THREE.Vector3(68, 2.2, baseZ),
          new THREE.Vector3(124, 15.0, baseZ - 8.0 + laneIdx * 0.5),
          new THREE.Vector3(186, 5.5, baseZ + 12.0),
          new THREE.Vector3(252, 26.0, baseZ - 10.0),
          new THREE.Vector3(318, 12.0, baseZ + 14.0),
          new THREE.Vector3(382, 34.0, baseZ - 6.0),
          new THREE.Vector3(446, 42.0, baseZ + 6.0),
        ],
        68,
        1,
        highwayBoosts[laneIdx],
      );
    }

    // 3. Far-East Citadel Tower (44m tall at x = 468, z = 152) + Giant Indigo Archway Gate!
    addParkourBox(468, 22.0, 152, 26, 44.0, 28, indigoDeckMat);
    addParkourBox(318, 20.0, 130, 4, 40, 4, indigoDeckMat);
    addParkourBox(318, 20.0, 174, 4, 40, 4, indigoDeckMat);
    addParkourBox(318, 41.0, 152, 6, 4, 48, indigoRailMat);

    // 4. Twin-Lane Over-Under Figure-8 Mega Sky-Coaster (~640m parallel rails with alternating boosts!)
    addTwinRailPair(
      [
        new THREE.Vector3(468, 44.5, 168),
        new THREE.Vector3(535, 30.0, 240),
        new THREE.Vector3(450, 10.0, 315),
        new THREE.Vector3(330, 8.0, 280),
        new THREE.Vector3(230, 36.0, 350),
        new THREE.Vector3(320, 58.0, 435),
        new THREE.Vector3(475, 46.0, 470),
        new THREE.Vector3(565, 22.0, 545),
        new THREE.Vector3(440, 9.0, 598),
        new THREE.Vector3(290, 26.0, 575),
        new THREE.Vector3(145, 12.0, 520),
      ],
      4.0,
      3.5,
      96,
      2,
      [
        { startT: 0.12, endT: 0.17, boostAdd: 22 },
        { startT: 0.44, endT: 0.49, boostAdd: 24 },
        { startT: 0.76, endT: 0.81, boostAdd: 24 },
      ],
      [
        { startT: 0.28, endT: 0.33, boostAdd: 22 },
        { startT: 0.6, endT: 0.65, boostAdd: 24 },
        { startT: 0.88, endT: 0.93, boostAdd: 24 },
      ],
    );

    // 5. Twin-Lane High-Altitude Return Express (~480m crossing OVER Figure-8 at y = 66m!)
    addTwinRailPair(
      [
        new THREE.Vector3(135, 14.0, 510),
        new THREE.Vector3(96, 38.0, 435),
        new THREE.Vector3(175, 66.0, 360),
        new THREE.Vector3(270, 50.0, 290),
        new THREE.Vector3(195, 24.0, 225),
        new THREE.Vector3(105, 18.0, 215),
        new THREE.Vector3(68, 12.0, 175),
      ],
      4.0,
      3.2,
      76,
      3,
      [
        { startT: 0.16, endT: 0.22, boostAdd: 22 },
        { startT: 0.56, endT: 0.62, boostAdd: 24 },
      ],
      [
        { startT: 0.36, endT: 0.42, boostAdd: 24 },
        { startT: 0.78, endT: 0.84, boostAdd: 24 },
      ],
    );

    // 6. Vertical Helical Corkscrew Spire Rail with mid-climb Turbo Boost!
    addParkourBox(535, 28.0, 410, 14, 56.0, 14, indigoDeckMat);
    const helixPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const angle = t * Math.PI * 3.0;
      const r = 18.0;
      helixPts.push(
        new THREE.Vector3(
          535 + Math.cos(angle) * r,
          4.0 + t * 54.0,
          410 + Math.sin(angle) * r,
        ),
      );
    }
    addVisualGrindRail(helixPts, 64, 4, [
      { startT: 0.22, endT: 0.3, boostAdd: 24 },
      { startT: 0.64, endT: 0.72, boostAdd: 24 },
    ]);

    // 7. 5 Multi-Tier Sky-Islands + Stepped Launch Pads across the Mega-Park
    addParkourBox(180, 12.0, 260, 22, 24.0, 22, indigoDeckMat);
    addParkourBox(335, 17.0, 365, 24, 34.0, 24, indigoDeckMat);
    addParkourBox(235, 21.0, 470, 24, 42.0, 24, indigoDeckMat);
    addParkourBox(430, 14.0, 520, 26, 28.0, 22, indigoDeckMat);
    addParkourBox(125, 8.0, 370, 20, 16.0, 20, indigoDeckMat);

    // 8. Aerial Homing Orb Chains — Static + Moving Patrol Drones spanning every crossover!
    // Chain A: High-speed aerial bridge above the 380m 3-Lane Highway
    addHomingOrb(115, 22.0, 140, 'orb', { ampX: 0, ampY: 3.0, ampZ: 12.0, freq: 1.3, phase: 0 });
    addHomingOrb(160, 24.0, 140);
    addHomingOrb(205, 28.0, 140, 'orb', { ampX: 0, ampY: 3.5, ampZ: 12.0, freq: 1.4, phase: 1.5 });
    addHomingOrb(250, 32.0, 140);
    addHomingOrb(295, 36.0, 140, 'orb', { ampX: 0, ampY: 3.0, ampZ: 10.0, freq: 1.5, phase: 2.8 });
    addHomingOrb(345, 40.0, 142);
    addHomingOrb(395, 44.0, 146, 'spring', { ampX: 6.0, ampY: 3.0, ampZ: 6.0, freq: 1.2, phase: 0.9 });

    // Chain B: Central Over-Under Canyon Crossing (linking Sky-Islands & High Return Rail!)
    addHomingOrb(195, 30.0, 285, 'orb', { ampX: 12.0, ampY: 4.0, ampZ: 8.0, freq: 1.1, phase: 0.2 });
    addHomingOrb(235, 38.0, 315);
    addHomingOrb(280, 44.0, 340, 'orb', { ampX: 10.0, ampY: 4.0, ampZ: 10.0, freq: 1.2, phase: 1.8 });
    addHomingOrb(325, 46.0, 370, 'spring');
    addHomingOrb(375, 50.0, 395, 'orb', { ampX: 14.0, ampY: 4.0, ampZ: 8.0, freq: 1.0, phase: 3.1 });
    addHomingOrb(430, 52.0, 415);
    addHomingOrb(485, 54.0, 415, 'spring', { ampX: 8.0, ampY: 3.0, ampZ: 10.0, freq: 1.3, phase: 4.2 });

    // Chain C: Southern Canyon Slalom (Moving Patrol Orbs weaving between Sky-Islands!)
    addHomingOrb(385, 34.0, 515, 'orb', { ampX: 14.0, ampY: 4.0, ampZ: 10.0, freq: 1.1, phase: 0.5 });
    addHomingOrb(335, 40.0, 500);
    addHomingOrb(285, 46.0, 485, 'orb', { ampX: 12.0, ampY: 3.5, ampZ: 12.0, freq: 1.3, phase: 2.0 });
    addHomingOrb(190, 46.0, 465, 'orb', { ampX: 10.0, ampY: 4.0, ampZ: 10.0, freq: 1.2, phase: 3.5 });
    addHomingOrb(150, 32.0, 420, 'spring');

    // Chain D: West-Side Ascending Chain up to the High Sky-Crossover (y = 66m!)
    addHomingOrb(92, 16.0, 290);
    addHomingOrb(112, 26.0, 320, 'orb', { ampX: 8.0, ampY: 3.0, ampZ: 6.0, freq: 1.4, phase: 1.1 });
    addHomingOrb(136, 38.0, 345);
    addHomingOrb(155, 52.0, 355, 'spring', { ampX: 6.0, ampY: 3.0, ampZ: 8.0, freq: 1.3, phase: 2.7 });

    // Chain E: Cross-zone Homing Orb bridge linking Indigo Mega-Park <-> Orange Parkour Courtyard!
    addHomingOrb(108, 6.5, 114);
    addHomingOrb(108, 9.0, 102);
    addHomingOrb(108, 11.5, 90);

    // =========================================================================
    // ZONE 6 — VIOLET ZONE: Expansive Blink Colosseum, Giant Citadels & Window Towers (SOUTH-WEST)
    // Spans 210m x 270m (x: -215..-5, z: +95..+365) with huge ledge-snap platforms & refill crystals!
    // =========================================================================
    this.addZoneBorder(-110, 230, 214, 274, '#a855f7');

    const violetStoneMat = new THREE.MeshStandardMaterial({
      color: '#3b0764',
      emissive: '#581c87',
      emissiveIntensity: 0.34,
      roughness: 0.42,
      metalness: 0.25,
    });
    const violetGlowMat = new THREE.MeshStandardMaterial({
      color: '#c084fc',
      emissive: '#a855f7',
      emissiveIntensity: 1.25,
      roughness: 0.2,
      metalness: 0.4,
    });

    // 1. Large, Generous Floating Citadel Platforms (22m–34m wide, 5–8m thick — huge ledge-snap targets!)
    const citadels: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
      [-32, 6, 120, 24, 5.0, 24],
      [-86, 16, 138, 26, 5.5, 26],
      [-148, 26, 152, 28, 6.0, 28],
      [-182, 38, 214, 28, 6.0, 28],
      [-122, 48, 256, 30, 6.5, 30],
      [-52, 34, 224, 26, 6.0, 26],
      [-168, 58, 312, 32, 7.0, 32],
      [-82, 66, 328, 30, 7.0, 30],
      [-110, 82, 210, 34, 8.0, 34], // Central 86m Void Drop Spire Citadel!
    ];
    for (const [sx, sy, sz, wx, hy, dz] of citadels) {
      addParkourBox(sx, sy, sz, wx, hy, dz, violetStoneMat);
      // Bright glowing violet rooftop edge trim (offset cleanly below top — zero Z-fighting)
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(wx + 0.35, 0.55, dz + 0.35),
        violetGlowMat,
      );
      trim.position.set(sx, sy + hy * 0.5 - 0.35, sz);
      this.scene.add(trim);
    }

    // 2. 4 Towering Multi-Window Blink Gates (wide 10m x 8m glowing window cutouts!)
    const addWindowGate = (cx: number, cy: number, cz: number, rotY = 0): void => {
      const pillarMat = violetStoneMat;
      if (Math.abs(rotY) < 0.1) {
        addParkourBox(cx - 9.0, cy, cz, 8, 18, 2.2, pillarMat);
        addParkourBox(cx + 9.0, cy, cz, 8, 18, 2.2, pillarMat);
        addParkourBox(cx, cy - 6.5, cz, 10, 5.0, 2.2, pillarMat);
        addParkourBox(cx, cy + 6.5, cz, 10, 5.0, 2.2, pillarMat);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.4, 2.4), violetGlowMat);
        frame.position.set(cx, cy - 3.9, cz);
        this.scene.add(frame);
        const frameTop = frame.clone();
        frameTop.position.set(cx, cy + 3.9, cz);
        this.scene.add(frameTop);
      } else {
        addParkourBox(cx, cy, cz - 9.0, 2.2, 18, 8, pillarMat);
        addParkourBox(cx, cy, cz + 9.0, 2.2, 18, 8, pillarMat);
        addParkourBox(cx, cy - 6.5, cz, 2.2, 5.0, 10, pillarMat);
        addParkourBox(cx, cy + 6.5, cz, 2.2, 5.0, 10, pillarMat);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 10.2), violetGlowMat);
        frame.position.set(cx, cy - 3.9, cz);
        this.scene.add(frame);
        const frameTop = frame.clone();
        frameTop.position.set(cx, cy + 3.9, cz);
        this.scene.add(frameTop);
      }
    };

    addWindowGate(-60, 16, 128, Math.PI / 2);
    addWindowGate(-152, 34, 184, 0);
    addWindowGate(-86, 44, 238, Math.PI / 2);
    addWindowGate(-126, 66, 318, Math.PI / 2);

    // 3. Giant Glowing Violet Redirect Hoops below the 86m Void Spire (aim 2-Phase Vector Blinks through them!)
    for (const [rx, ry, rz, rotY] of [
      [-110, 42, 210, 0],
      [-110, 18, 174, 0],
      [-52, 22, 182, Math.PI / 2],
      [-156, 48, 266, 0],
      [-32, 26, 276, Math.PI / 2],
    ] as const) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(9.5, 0.42, 8, 28),
        violetGlowMat,
      );
      ring.position.set(rx, ry, rz);
      ring.rotation.y = rotY;
      this.scene.add(ring);
    }

    // 4. Floating Mid-Air Violet Blink Refill Crystals (blink near one to instantly refill 3/3 charges!)
    addHomingOrb(-58, 18, 152);
    addHomingOrb(-118, 30, 154);
    addHomingOrb(-170, 44, 184);
    addHomingOrb(-148, 56, 236);
    addHomingOrb(-82, 54, 200);
    addHomingOrb(-126, 72, 288);
    addHomingOrb(-64, 74, 274);

    // =========================================================================
    // ZONE 7 — MAGENTA ZONE: Escher Gravity Cube, Inverted Atrium & Reactive Debris (SOUTH)
    // Spans x: -2..+50, z: +96..+224 (snug between Violet Colosseum & Indigo Mega-Park!)
    // =========================================================================
    this.addZoneBorder(24, 160, 56, 132, '#ec4899');

    const magentaWallMat = new THREE.MeshStandardMaterial({
      color: '#500724',
      emissive: '#831843',
      emissiveIntensity: 0.34,
      roughness: 0.42,
      metalness: 0.25,
    });
    const magentaGlowMat = new THREE.MeshStandardMaterial({
      color: '#f472b6',
      emissive: '#ec4899',
      emissiveIntensity: 1.25,
      roughness: 0.2,
      metalness: 0.4,
    });

    // 1. Open-Frame 46m x 46m x 46m Escher Gravity Cube (centered at x = 24, y = 23, z = 140)
    // Walkable East & West walls, walkable inverted ceiling deck, open North & South portals!
    addParkourBox(2, 23, 140, 2.4, 46, 46, magentaWallMat);   // West wall
    addParkourBox(46, 23, 140, 2.4, 46, 46, magentaWallMat);  // East wall
    addParkourBox(24, 46, 140, 46, 2.4, 46, magentaWallMat);  // Walkable Inverted Ceiling Deck!
    // Interior Escher Floating Monoliths & Inverted Bridges (walk on top, underside, or sides!)
    addParkourBox(14, 15, 130, 12, 2.2, 16, magentaWallMat);
    addParkourBox(34, 28, 150, 12, 2.2, 16, magentaWallMat);
    addParkourBox(24, 22, 140, 3.0, 24, 10, magentaWallMat);
    // Glowing magenta gravity conduits outlining the Escher Cube edges
    for (const cy of [12, 24, 36]) {
      const stripW = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.6, 44), magentaGlowMat);
      stripW.position.set(3.35, cy, 140);
      this.scene.add(stripW);
      const stripE = stripW.clone();
      stripE.position.set(44.65, cy, 140);
      this.scene.add(stripE);
    }

    // 2. Southern Inverted Sky-Tunnel & Floating Monolith Rings (z = 176 -> 218)
    addParkourBox(24, 32, 194, 32, 2.6, 38, magentaWallMat); // High walkable/inverted canopy
    addParkourBox(8, 16, 194, 2.6, 32, 34, magentaWallMat);  // West tunnel wall
    addParkourBox(40, 16, 194, 2.6, 32, 34, magentaWallMat); // East tunnel wall
    for (const tz of [178, 194, 210]) {
      const archRing = new THREE.Mesh(
        new THREE.TorusGeometry(11.5, 0.35, 8, 28),
        magentaGlowMat,
      );
      archRing.position.set(24, 16, tz);
      this.scene.add(archRing);
    }

    // 3. 18 Reactive Magenta Physics Debris Cubes (physically tumble with global gravityDir & Zero-G!)
    const debrisGeo = new THREE.BoxGeometry(1.7, 1.7, 1.7);
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(
        debrisGeo,
        i % 3 === 0 ? magentaGlowMat : magentaWallMat,
      );
      const px = 8 + ((i * 19) % 32);
      const py = 5 + ((i * 11) % 34);
      const pz = 122 + ((i * 13) % 86);
      mesh.position.set(px, py, pz);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.gravityDebris.push({
        mesh,
        pos: new THREE.Vector3(px, py, pz),
        vel: new THREE.Vector3(0, 0, 0),
        rotSpeed: new THREE.Vector3(
          ((i % 5) - 2) * 0.45,
          (((i + 2) % 5) - 2) * 0.45,
          (((i + 4) % 5) - 2) * 0.45,
        ),
      });
    }

    // 4. 12 Amused Gravity-Reactive Pill-Guy NPCs clinging to the ground around the Escher Arena!
    const npcColors = ['#f472b6', '#fb7185', '#c084fc', '#38bdf8', '#facc15', '#34d399'];
    const npcVisorMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#f8fafc',
      emissiveIntensity: 0.45,
    });
    const npcCoords: ReadonlyArray<readonly [number, number, number]> = [
      [10, 0, 102], [18, 0, 106], [30, 0, 104], [38, 0, 108],
      [12, 0, 128], [24, 0, 124], [36, 0, 132], [18, 0, 152],
      [32, 0, 156], [16, 0, 172], [32, 0, 176], [24, 0, 214],
    ];
    for (let i = 0; i < npcCoords.length; i++) {
      const [nx, ny, nz] = npcCoords[i];
      const anchor = new THREE.Group();
      anchor.position.set(nx, ny, nz);

      // Pivot at their feet (y = 0) so their bodies tilt, strain & dangle while clinging to the ground!
      const bodyPivot = new THREE.Group();
      const npcMat = new THREE.MeshStandardMaterial({
        color: npcColors[i % npcColors.length],
        emissive: npcColors[i % npcColors.length],
        emissiveIntensity: 0.2,
        roughness: 0.35,
      });
      const pill = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.85, 6, 12), npcMat);
      pill.position.y = 0.78;
      pill.castShadow = true;
      bodyPivot.add(pill);

      const npcVisor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.2), npcVisorMat);
      npcVisor.position.set(0, 1.08, -0.28);
      bodyPivot.add(npcVisor);

      // Little grabby hands near ground/sides
      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), npcMat);
      handL.position.set(-0.42, 0.65, -0.15);
      bodyPivot.add(handL);
      const handR = handL.clone();
      handR.position.x = 0.42;
      bodyPivot.add(handR);

      anchor.add(bodyPivot);
      this.scene.add(anchor);
      this.gravityNpcs.push({
        anchor,
        bodyPivot,
        baseY: ny,
        phase: i * 1.15,
        baseYaw: (i * 1.7) % (Math.PI * 2),
      });
    }

    // =========================================================================
    // ZONE 8 — AMBER ZONE: Heavy Supercar Highway & Mega Stunt Bowl (NORTH-WEST)
    // Spans x: -540..-120, z: -660..-260 (wide 42m stunt ramps & 30m jump hoops!)
    // =========================================================================
    this.addZoneBorder(-330, -460, 424, 404, '#f59e0b');
    const amberMat = new THREE.MeshStandardMaterial({
      color: '#b45309',
      emissive: '#92400e',
      emissiveIntensity: 0.32,
      roughness: 0.4,
      metalness: 0.3,
    });
    const amberGlowMat = new THREE.MeshStandardMaterial({
      color: '#fcd34d',
      emissive: '#f59e0b',
      emissiveIntensity: 1.25,
      roughness: 0.2,
    });
    // 4 Wide 42m Supercar Mega-Ramps forming a 300 km/h high-speed circuit!
    this.addRampBlock(new THREE.Vector3(-220, 0, -320), 42, 9, 36, '-x', amberMat);
    this.addRampBlock(new THREE.Vector3(-440, 0, -400), 42, 12, 42, '-z', amberMat);
    this.addRampBlock(new THREE.Vector3(-350, 0, -580), 42, 10, 38, '+x', amberMat);
    this.addRampBlock(new THREE.Vector3(-175, 0, -480), 42, 9, 36, '+z', amberMat);
    // Elevated Supercar Stunt Citadel Deck & Towering Jump/Super-Eject Hoops
    addParkourBox(-310, 8, -455, 68, 16, 68, amberMat);
    for (const [rx, ry, rz, rotY] of [
      [-285, 22, -320, Math.PI / 2],
      [-440, 28, -475, 0],
      [-280, 24, -580, Math.PI / 2],
      [-310, 56, -455, 0], // High Sky-Eject Target Hoop 56m above the Stunt Citadel!
    ] as const) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(13, 0.55, 8, 28), amberGlowMat);
      hoop.position.set(rx, ry, rz);
      hoop.rotation.y = rotY;
      this.scene.add(hoop);
    }

    // =========================================================================
    // ZONE 9 — LIME ZONE: Bounce Gel & Ground-Pound Canyon (NORTH-EAST-FAR)
    // Spans x: +190..+390, z: -240..-20
    // =========================================================================
    this.addZoneBorder(290, -130, 204, 224, '#84cc16');
    const limeStoneMat = new THREE.MeshStandardMaterial({
      color: '#365314',
      emissive: '#3f6212',
      emissiveIntensity: 0.3,
      roughness: 0.45,
      metalness: 0.2,
    });
    // Parallel tall canyon walls for ricochet Bounce-Gel wall-to-wall launches + stepped decks!
    addParkourBox(235, 22, -130, 6, 44, 150, limeStoneMat);
    addParkourBox(275, 22, -130, 6, 44, 150, limeStoneMat);
    addParkourBox(330, 8, -70, 28, 16, 28, limeStoneMat);
    addParkourBox(345, 16, -135, 28, 32, 28, limeStoneMat);
    addParkourBox(330, 24, -195, 32, 48, 32, limeStoneMat);
    // Starter pre-painted Bounce & Speed Gel pads so players see them immediately!
    this.world.addGelPatch('bounce', new THREE.Vector3(255, 0.05, -75), new THREE.Vector3(0, 1, 0), 5.0);
    this.world.addGelPatch('bounce', new THREE.Vector3(310, 0.05, -70), new THREE.Vector3(0, 1, 0), 5.0);
    this.world.addGelPatch('speed', new THREE.Vector3(255, 0.05, -110), new THREE.Vector3(0, 1, 0), 5.5);

    // =========================================================================
    // ZONE 10 — YELLOW ZONE: 3-Stack Shockwave Cannonball Range & Wall-Pogo Gauntlet (FAR-EAST)
    // Spans x: +200..+420, z: +10..+92
    // =========================================================================
    this.addZoneBorder(310, 51, 224, 86, '#eab308');
    const yellowMat = new THREE.MeshStandardMaterial({
      color: '#713f12',
      emissive: '#854d0e',
      emissiveIntensity: 0.32,
      roughness: 0.42,
      metalness: 0.25,
    });
    const yellowGlowMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#eab308',
      emissiveIntensity: 1.3,
      roughness: 0.2,
    });
    // Glowing 3x Shockwave Cannonball Launch Altar aiming West across the entire skyline!
    addParkourBox(405, 1.0, 26, 16, 2.0, 16, yellowMat);
    const launchPadRing = new THREE.Mesh(
      new THREE.TorusGeometry(5.5, 0.28, 8, 28),
      yellowGlowMat,
    );
    launchPadRing.rotation.x = Math.PI / 2;
    launchPadRing.position.set(405, 2.15, 26);
    this.scene.add(launchPadRing);
    // High-altitude Cannonball Sky-Hoops (44m -> 76m -> 102m!) along the Westward launch trajectory!
    for (const [hx, hy, hz] of [
      [345, 44, 24],
      [270, 76, 20],
      [185, 102, 14],
    ] as const) {
      const skyHoop = new THREE.Mesh(
        new THREE.TorusGeometry(12.5, 0.5, 8, 28),
        yellowGlowMat,
      );
      skyHoop.position.set(hx, hy, hz);
      skyHoop.rotation.y = Math.PI / 2;
      this.scene.add(skyHoop);
    }
    // 4 Staggered Vertical Blast-Jump Climb Towers (14m -> 28m -> 44m -> 60m)
    addParkourBox(232, 7, 62, 18, 14, 24, yellowMat);
    addParkourBox(284, 14, 62, 18, 28, 24, yellowMat);
    addParkourBox(336, 22, 62, 18, 44, 24, yellowMat);
    addParkourBox(388, 30, 62, 20, 60, 26, yellowMat);
    for (const [rx, ry] of [
      [258, 22],
      [310, 38],
      [362, 54],
    ] as const) {
      const blastRing = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.36, 8, 24), yellowGlowMat);
      blastRing.position.set(rx, ry, 62);
      blastRing.rotation.y = Math.PI / 2;
      this.scene.add(blastRing);
    }

    // =========================================================================
    // ZONE 11 — TEAL ZONE: Precision Jet-Boost Aerial Ring Course (NORTH-HIGH)
    // Spans x: +30..+240, z: -460..-190
    // =========================================================================
    this.addZoneBorder(135, -325, 214, 274, '#14b8a6');
    const tealMat = new THREE.MeshStandardMaterial({
      color: '#115e59',
      emissive: '#0f766e',
      emissiveIntensity: 0.32,
      roughness: 0.4,
      metalness: 0.3,
    });
    const tealGlowMat = new THREE.MeshStandardMaterial({
      color: '#5eead4',
      emissive: '#14b8a6',
      emissiveIntensity: 1.3,
      roughness: 0.2,
    });
    const jetRings: ReadonlyArray<readonly [number, number, number, number]> = [
      [75, 14, -225, 0],
      [115, 24, -265, Math.PI / 4],
      [165, 34, -305, Math.PI / 2],
      [195, 44, -360, 0],
      [150, 52, -415, Math.PI / 2],
      [90, 42, -400, Math.PI / 4],
      [65, 28, -330, 0],
    ];
    for (const [jx, jy, jz, rotY] of jetRings) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.36, 8, 24), tealGlowMat);
      ring.position.set(jx, jy, jz);
      ring.rotation.y = rotY;
      this.scene.add(ring);
    }
    addParkourBox(135, 18, -325, 14, 36, 14, tealMat);
    addParkourBox(185, 24, -255, 14, 48, 14, tealMat);
    addParkourBox(85, 22, -390, 14, 44, 14, tealMat);

    // =========================================================================
    // ZONE 12 — TERRACOTTA ZONE: Solid Surface Phase-Swim Canyon, Obelisks & Sky-Slabs (SOUTH-FAR)
    // Spans x: -220..+40, z: +390..+610 — 100% solid CollisionWorld geometry usable by ALL 12 modes!
    // =========================================================================
    this.addZoneBorder(-90, 500, 264, 224, '#ea580c');
    const terracottaMat = new THREE.MeshStandardMaterial({
      color: '#9a3412',
      emissive: '#7c2d12',
      emissiveIntensity: 0.32,
      roughness: 0.55,
      metalness: 0.18,
    });
    const terracottaGlowMat = new THREE.MeshStandardMaterial({
      color: '#fdba74',
      emissive: '#ea580c',
      emissiveIntensity: 1.25,
      roughness: 0.25,
    });
    // Entry Launch Ramps feeding directly into 54m Vertical Wall-Swim Obelisks (90-deg floor->wall wrap!)
    this.addRampBlock(new THREE.Vector3(-52, 0, 422), 28, 8, 24, '+z', terracottaMat);
    this.addRampBlock(new THREE.Vector3(-128, 0, 422), 28, 8, 24, '+z', terracottaMat);
    addParkourBox(-52, 26, 456, 26, 52, 22, terracottaMat);
    addParkourBox(-128, 28, 456, 26, 56, 22, terracottaMat);
    // Overhead Sky-Bridge connecting the twin Obelisks (swim up wall -> wrap under ceiling -> breach!)
    addParkourBox(-90, 53, 456, 50, 3.2, 18, terracottaMat);

    // 3 Solid Floating Phase-Dive Sky-Monoliths (dive into side/top/bottom & Dolphin-Breach between them!)
    addParkourBox(-90, 38, 518, 34, 22, 28, terracottaMat);
    addParkourBox(-168, 46, 562, 36, 26, 32, terracottaMat);
    addParkourBox(-14, 44, 562, 36, 26, 32, terracottaMat);

    // Glowing Terracotta Dolphin-Breach Target Hoops suspended above the Obelisk lips!
    for (const [bx, by, bz, rotY] of [
      [-52, 64, 484, 0],
      [-128, 68, 484, 0],
      [-90, 58, 548, 0],
      [-132, 54, 542, Math.PI / 4],
      [-48, 54, 542, -Math.PI / 4],
    ] as const) {
      const hoop = new THREE.Mesh(
        new THREE.TorusGeometry(9.5, 0.42, 8, 26),
        terracottaGlowMat,
      );
      hoop.position.set(bx, by, bz);
      hoop.rotation.y = rotY;
      this.scene.add(hoop);
    }

    // =========================================================================
    // PLAYER STAND-IN RIG (with cross-mode casting hand accent)
    // =========================================================================
    this.playerMesh = new THREE.Group();
    this.playerBodyMat = new THREE.MeshStandardMaterial({
      color: '#06b6d4',
      emissive: '#06b6d4',
      emissiveIntensity: 0.28,
      roughness: 0.3,
      metalness: 0.4,
    });
    this.playerBodyMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.96, 8, 16),
      this.playerBodyMat,
    );
    this.playerBodyMesh.castShadow = true;
    this.playerMesh.add(this.playerBodyMesh);

    this.playerVisorMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#67e8f9',
      emissiveIntensity: 0.65,
    });
    this.playerVisorMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.18, 0.25),
      this.playerVisorMat,
    );
    this.playerVisorMesh.position.set(0, 0.35, -0.34);
    this.playerMesh.add(this.playerVisorMesh);

    // Right & Left casting hand indicators (flash cross-mode or active web color!)
    this.castHandMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#ef4444',
      emissiveIntensity: 0.4,
      roughness: 0.25,
    });
    this.castHandMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      this.castHandMat,
    );
    this.castHandMesh.position.set(0.52, 0.05, -0.2);
    this.playerMesh.add(this.castHandMesh);

    this.leftHandMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#ef4444',
      emissiveIntensity: 0.4,
      roughness: 0.25,
    });
    this.leftHandMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      this.leftHandMat,
    );
    this.leftHandMesh.position.set(-0.52, 0.05, -0.2);
    this.playerMesh.add(this.leftHandMesh);

    // Procedural Sky-Blue Delta Wings (snap open when wingsuiting!)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.55);
    wingShape.lineTo(1.85, -0.55);
    wingShape.lineTo(0.35, -0.65);
    wingShape.lineTo(0, -0.45);
    wingShape.lineTo(-0.35, -0.65);
    wingShape.lineTo(-1.85, -0.55);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    wingGeo.rotateX(-Math.PI / 2);
    this.wingsMesh = new THREE.Mesh(
      wingGeo,
      new THREE.MeshStandardMaterial({
        color: '#3b82f6',
        emissive: '#1d4ed8',
        emissiveIntensity: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.35,
      }),
    );
    this.wingsMesh.position.set(0, 0.1, 0.05);
    this.wingsMesh.visible = false;
    this.playerMesh.add(this.wingsMesh);

    // Translucent Sky-Blue Parachute Canopy (pops open above player on Hold L2!)
    const chuteGeo = new THREE.SphereGeometry(
      2.1,
      16,
      10,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.45,
    );
    this.chuteMesh = new THREE.Mesh(
      chuteGeo,
      new THREE.MeshStandardMaterial({
        color: '#60a5fa',
        emissive: '#2563eb',
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
      }),
    );
    this.chuteMesh.position.set(0, 1.55, 0);
    this.chuteMesh.visible = false;
    this.playerMesh.add(this.chuteMesh);

    // Full Muscular Armored Supercar / Batmobile 3D Rig (2.3m x 4.4m — Mode 8!)
    this.kartMesh = new THREE.Group();
    const carArmorMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      emissive: '#0f172a',
      emissiveIntensity: 0.2,
      metalness: 0.72,
      roughness: 0.28,
    });
    const carTrimMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#b45309',
      emissiveIntensity: 0.5,
      metalness: 0.55,
      roughness: 0.25,
    });
    const carWheelMat = new THREE.MeshStandardMaterial({ color: '#090d16', roughness: 0.9 });
    const carGlassMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      metalness: 0.8,
      roughness: 0.15,
    });

    // Main wide armored chassis + sloped front hood + cockpit canopy
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.58, 4.35), carArmorMat);
    chassis.position.set(0, -0.22, 0.05);
    chassis.castShadow = true;
    this.kartMesh.add(chassis);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.32, 1.8), carTrimMat);
    hood.position.set(0, 0.12, -1.05);
    hood.rotation.x = 0.12;
    this.kartMesh.add(hood);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.48, 1.65), carGlassMat);
    canopy.position.set(0, 0.28, 0.2);
    this.kartMesh.add(canopy);

    // Aggressive rear aerodynamic wing + side armor skirts
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.14, 0.52), carTrimMat);
    spoiler.position.set(0, 0.48, 2.0);
    this.kartMesh.add(spoiler);
    for (const sx of [-1.05, 1.05]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 3.6), carTrimMat);
      skirt.position.set(sx, -0.28, 0.05);
      this.kartMesh.add(skirt);
    }

    // Glowing amber headlights & red tail-light bar
    const headMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
    for (const hx of [-0.72, 0.72]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.12), headMat);
      lamp.position.set(hx, -0.05, -2.14);
      this.kartMesh.add(lamp);
    }
    const tailBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.14, 0.12),
      new THREE.MeshBasicMaterial({ color: '#ef4444' }),
    );
    tailBar.position.set(0, 0.06, 2.24);
    this.kartMesh.add(tailBar);

    // 4 Chunky Articulated Tires on Hydraulic Strut Pivots (splay 35-deg in Arkham Battle-Mode!)
    for (const [wx, wz, r, w, sideSign, frontSign] of [
      [-1.18, -1.35, 0.42, 0.36, -1, 1],
      [1.18, -1.35, 0.42, 0.36, 1, 1],
      [-1.24, 1.38, 0.52, 0.48, -1, -1],
      [1.24, 1.38, 0.52, 0.48, 1, -1],
    ] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, -0.35 + (r - 0.42) * 0.5, wz);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 14), carWheelMat);
      wheel.rotation.z = Math.PI / 2;
      pivot.add(wheel);
      this.kartMesh.add(pivot);
      this.kartWheelMounts.push({ pivot, sideSign, frontSign });
    }

    // 90-Degree Lateral Hydraulic Side-Shunt Thruster Plumes (left & right!)
    const shuntFlameMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    const leftShuntFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.45, 8),
      shuntFlameMat,
    );
    leftShuntFlame.rotation.z = Math.PI / 2;
    leftShuntFlame.position.set(-1.75, -0.1, 0.1);
    leftShuntFlame.visible = false;
    this.kartMesh.add(leftShuntFlame);

    const rightShuntFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.45, 8),
      shuntFlameMat,
    );
    rightShuntFlame.rotation.z = -Math.PI / 2;
    rightShuntFlame.position.set(1.75, -0.1, 0.1);
    rightShuntFlame.visible = false;
    this.kartMesh.add(rightShuntFlame);
    this.kartSideFlames = { left: leftShuntFlame, right: rightShuntFlame };

    // Oversized Central Batmobile Afterburner Jet-Turbine + Exhaust Flame!
    const turbine = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.42, 0.65, 14),
      carArmorMat,
    );
    turbine.rotation.x = Math.PI / 2;
    turbine.position.set(0, -0.08, 2.28);
    this.kartMesh.add(turbine);

    this.kartFlameMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
    const mainFlame = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.65, 10), this.kartFlameMat);
    mainFlame.rotation.x = Math.PI / 2;
    mainFlame.position.set(0, -0.08, 3.15);
    this.kartMesh.add(mainFlame);

    this.kartMesh.visible = false;
    this.playerMesh.add(this.kartMesh);

    // Procedural Teal Jet-Boost Twin Thruster Plumes (Mode 11: Jet-Boost!)
    this.jetPlumesGroup = new THREE.Group();
    const jetFlameMat = new THREE.MeshBasicMaterial({
      color: '#5eead4',
      transparent: true,
      opacity: 0.85,
    });
    for (const jx of [-0.32, 0.32]) {
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.45, 8), jetFlameMat);
      plume.rotation.x = Math.PI;
      plume.position.set(jx, -0.95, 0.25);
      this.jetPlumesGroup.add(plume);
    }
    this.jetPlumesGroup.visible = false;
    this.playerMesh.add(this.jetPlumesGroup);

    // Procedural Terracotta Spinning Nose Drill Cone + Surface-Aligned Phase-Swim Wake!
    this.drillMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.5, 10),
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#ea580c',
        emissiveIntensity: 0.85,
        metalness: 0.6,
        roughness: 0.25,
      }),
    );
    this.drillMesh.rotation.x = -Math.PI / 2;
    this.drillMesh.position.set(0, 0, -1.05);
    this.drillMesh.visible = false;
    this.playerMesh.add(this.drillMesh);

    // World-Space Surface-Aligned Molten Phase-Swim Dorsal Fin & Ripple Wake (Mode 12!)
    this.phaseSwimGroup = new THREE.Group();
    const swimFinMat = new THREE.MeshStandardMaterial({
      color: '#fdba74',
      emissive: '#ea580c',
      emissiveIntensity: 1.2,
      roughness: 0.25,
      metalness: 0.4,
    });
    const dorsalFin = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.35, 6), swimFinMat);
    dorsalFin.position.set(0, 0.42, 0);
    dorsalFin.scale.set(0.42, 1.0, 1.55);
    this.phaseSwimGroup.add(dorsalFin);

    this.phaseSwimRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.11, 8, 24),
      new THREE.MeshBasicMaterial({
        color: '#fb923c',
        transparent: true,
        opacity: 0.9,
      }),
    );
    this.phaseSwimRing.rotation.x = Math.PI / 2;
    this.phaseSwimRing.position.y = 0.06;
    this.phaseSwimGroup.add(this.phaseSwimRing);
    this.phaseSwimGroup.visible = false;
    this.scene.add(this.phaseSwimGroup);

    // Legacy single projectile mesh + 4-Slot Sticky Shockwave Orb Pool (Mode 10!)
    this.projectileMat = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
    this.projectileMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 1),
      this.projectileMat,
    );
    this.projectileMesh.visible = false;
    this.scene.add(this.projectileMesh);

    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 1), coreMat);
      group.add(core);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.09, 8, 24), ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      group.visible = false;
      this.scene.add(group);
      this.shockwaveOrbPool.push({ group, core, ring, coreMat, ringMat });
    }

    // 32 Pooled Live Gel Patch Discs (Mode 9: Bounce Gel & Speed Gel!)
    const gelDiscGeo = new THREE.CylinderGeometry(1, 1, 0.14, 18);
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#84cc16',
        transparent: true,
        opacity: 0.88,
      });
      const mesh = new THREE.Mesh(gelDiscGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.gelMeshPool.push({ mesh, mat });
    }

    this.scene.add(this.playerMesh);

    // Lightweight kinetic skate/ski ribbon trail
    this.trailPoints = new Float32Array(this.trailMaxPoints * 3);
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.trailPoints, 3),
    );
    this.trailGeo.setDrawRange(0, 0);
    const trailMat = new THREE.LineBasicMaterial({
      color: '#67e8f9',
      transparent: true,
      opacity: 0.85,
    });
    this.trailLine = new THREE.Line(this.trailGeo, trailMat);
    this.trailLine.frustumCulled = false;
    this.scene.add(this.trailLine);

    // Cross-mode / swing tether line + glowing anchor node
    this.tetherGeo = new THREE.BufferGeometry();
    this.tetherGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.tetherPositions, 3),
    );
    const tetherMat = new THREE.LineBasicMaterial({
      color: '#ef4444',
      linewidth: 2,
    });
    this.tetherLine = new THREE.Line(this.tetherGeo, tetherMat);
    this.tetherLine.visible = false;
    this.tetherLine.frustumCulled = false;
    this.scene.add(this.tetherLine);

    this.tetherAnchorMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ef4444' }),
    );
    this.tetherAnchorMesh.visible = false;
    this.scene.add(this.tetherAnchorMesh);

    // Left-hand tether line + anchor node for dual-web swinging
    this.leftTetherGeo = new THREE.BufferGeometry();
    this.leftTetherGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.leftTetherPositions, 3),
    );
    this.leftTetherLine = new THREE.Line(
      this.leftTetherGeo,
      new THREE.LineBasicMaterial({ color: '#ef4444', linewidth: 2 }),
    );
    this.leftTetherLine.visible = false;
    this.leftTetherLine.frustumCulled = false;
    this.scene.add(this.leftTetherLine);

    this.leftTetherAnchorMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#ef4444' }),
    );
    this.leftTetherAnchorMesh.visible = false;
    this.scene.add(this.leftTetherAnchorMesh);

    // Spinning glowing Indigo Homing Attack Lock-On Reticle
    this.homingReticleGroup = new THREE.Group();
    const reticleMat = new THREE.MeshBasicMaterial({
      color: '#a5b4fc',
      side: THREE.DoubleSide,
    });
    const reticleRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.08, 8, 24),
      reticleMat,
    );
    this.homingReticleGroup.add(reticleRing);
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.08), reticleMat);
      const a = (i * Math.PI) / 2;
      tick.position.set(Math.cos(a) * 1.38, Math.sin(a) * 1.38, 0);
      tick.rotation.z = a + Math.PI / 2;
      this.homingReticleGroup.add(tick);
    }
    this.homingReticleGroup.visible = false;
    this.scene.add(this.homingReticleGroup);

    // 3D Violet Blink Target Marker (vertical beam + ground ring + ledge-snap halo)
    this.blinkMarkerGroup = new THREE.Group();
    this.blinkMarkerMat = new THREE.MeshBasicMaterial({
      color: '#a855f7',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const blinkRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.08, 8, 24),
      this.blinkMarkerMat,
    );
    blinkRing.rotation.x = Math.PI / 2;
    blinkRing.position.y = -0.82;
    this.blinkMarkerGroup.add(blinkRing);

    const blinkBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.36, 1.9, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#c084fc',
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
      }),
    );
    blinkBeam.position.y = 0.1;
    this.blinkMarkerGroup.add(blinkBeam);

    this.blinkLedgeHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.06, 8, 24),
      new THREE.MeshBasicMaterial({ color: '#f0abfc' }),
    );
    this.blinkLedgeHalo.rotation.x = Math.PI / 2;
    this.blinkLedgeHalo.position.y = 0.85;
    this.blinkLedgeHalo.visible = false;
    this.blinkMarkerGroup.add(this.blinkLedgeHalo);

    this.blinkMarkerGroup.visible = false;
    this.scene.add(this.blinkMarkerGroup);

    // Phase-2 3D Launch Vector Arrow (sprouts out of locked Blink Marker when holding R2 + X!)
    this.blinkLaunchArrowGroup = new THREE.Group();
    const arrowMat = new THREE.MeshBasicMaterial({ color: '#f472b6' });
    const arrowShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 5.2, 8),
      arrowMat,
    );
    arrowShaft.rotation.x = Math.PI / 2;
    arrowShaft.position.z = 2.6;
    this.blinkLaunchArrowGroup.add(arrowShaft);
    const arrowHead = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.5, 10),
      new THREE.MeshBasicMaterial({ color: '#fde047' }),
    );
    arrowHead.rotation.x = Math.PI / 2;
    arrowHead.position.z = 5.6;
    this.blinkLaunchArrowGroup.add(arrowHead);
    this.blinkLaunchArrowGroup.visible = false;
    this.scene.add(this.blinkLaunchArrowGroup);

    // Spinning Violet Warp Anchor Beacon
    this.warpBeaconGroup = new THREE.Group();
    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#e879f9',
      wireframe: true,
    });
    const beaconCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), beaconMat);
    this.warpBeaconGroup.add(beaconCore);
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.06, 6, 20),
      new THREE.MeshBasicMaterial({ color: '#c084fc' }),
    );
    beaconRing.rotation.x = Math.PI / 2;
    this.warpBeaconGroup.add(beaconRing);
    this.warpBeaconGroup.visible = false;
    this.scene.add(this.warpBeaconGroup);

    // 3D Magenta Gravity Aim Arrow (sprouts from player while holding R2 in Gravity Mode!)
    this.gravityAimArrowGroup = new THREE.Group();
    const gravArrowMat = new THREE.MeshBasicMaterial({ color: '#ec4899' });
    const gravShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 5.4, 8),
      gravArrowMat,
    );
    gravShaft.rotation.x = Math.PI / 2;
    gravShaft.position.z = 2.7;
    this.gravityAimArrowGroup.add(gravShaft);
    const gravTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.5, 10),
      new THREE.MeshBasicMaterial({ color: '#f9a8d4' }),
    );
    gravTip.rotation.x = Math.PI / 2;
    gravTip.position.z = 5.8;
    this.gravityAimArrowGroup.add(gravTip);
    this.gravityAimArrowGroup.visible = false;
    this.scene.add(this.gravityAimArrowGroup);

    // Persistent Gravity Compass Ring (visible across ALL modes whenever gravity is shifted or Zero-G!)
    this.gravityCompassGroup = new THREE.Group();
    this.gravityCompassMat = new THREE.MeshBasicMaterial({
      color: '#ec4899',
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
    });
    const compassRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.06, 6, 24),
      this.gravityCompassMat,
    );
    compassRing.rotation.x = Math.PI / 2;
    this.gravityCompassGroup.add(compassRing);
    const compassPointer = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.65, 8),
      this.gravityCompassMat,
    );
    compassPointer.rotation.x = Math.PI;
    compassPointer.position.y = -0.95;
    this.gravityCompassGroup.add(compassPointer);
    this.gravityCompassGroup.visible = false;
    this.scene.add(this.gravityCompassGroup);

    // Zero-GC Burst Explosion VFX Pool (trampoline bounces, rail boost strips, Sonic Booms!)
    for (let i = 0; i < 8; i++) {
      const group = new THREE.Group();
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#e879f9',
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
      });
      const coreMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.85,
        wireframe: true,
      });
      const shockRing = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.14, 8, 20), ringMat);
      shockRing.rotation.x = Math.PI / 2;
      group.add(shockRing);
      const shockRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.1, 8, 20), ringMat);
      group.add(shockRing2);
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 0), coreMat);
      group.add(core);
      group.visible = false;
      this.scene.add(group);
      this.burstPool.push({
        group,
        ringMat,
        coreMat,
        age: 0,
        duration: 0.36,
        baseScale: 1,
        active: false,
      });
    }

    window.addEventListener('resize', this.handleResize);
  }

  public setPlayerTheme(colorHex: string, accentHex: string): void {
    this.playerBodyMat.color.set(colorHex);
    this.playerBodyMat.emissive.set(colorHex);
    this.playerVisorMat.emissive.set(accentHex);
    this.castHandMat.color.set(colorHex);
    this.castHandMat.emissive.set(colorHex);
    this.leftHandMat.color.set(colorHex);
    this.leftHandMat.emissive.set(colorHex);
    (this.trailLine.material as THREE.LineBasicMaterial).color.set(accentHex);
  }

  public updatePlayerPose(
    position: THREE.Vector3,
    facingYaw: number,
    lean: number,
    crouch: number,
    pushKickPulse: number,
    emitTrail: boolean,
    tetherActive: boolean,
    tetherAnchor: THREE.Vector3,
    tetherColor: string,
    leftTetherActive: boolean,
    leftTetherAnchor: THREE.Vector3,
    leftTetherColor: string,
    modeColor: string,
    wingsOpen = false,
    chuteOpen = false,
    flightPitch = 0,
    homingTargetActive = false,
    homingTargetPos?: THREE.Vector3,
    blinkMarkerActive = false,
    blinkMarkerPos?: THREE.Vector3,
    blinkMarkerIsPrecision = false,
    blinkMarkerLedgeSnap = false,
    blinkVectorAimActive = false,
    blinkLaunchDir?: THREE.Vector3,
    warpAnchorActive = false,
    warpAnchorPos?: THREE.Vector3,
    gravityAimActive = false,
    gravityAimDir?: THREE.Vector3,
    gravityDir?: THREE.Vector3,
    gravityScale = 1,
    kartActive = false,
    kartDriftTier = 0,
    jetThrusting = false,
    burrowing = false,
    projectileActive = false,
    projectilePos?: THREE.Vector3,
    projectileColor = '#eab308',
  ): void {
    this.playerMesh.position.copy(position);

    const scaleY = 1 - Math.min(0.4, crouch * 0.26) + pushKickPulse * 0.14;
    const scaleXZ = 1 + Math.min(0.15, crouch * 0.1) + pushKickPulse * 0.12;
    this.playerMesh.scale.set(scaleXZ, scaleY, scaleXZ);

    // Smoothly align player rig's local "up" with -gravityDir so the pill-guy stands upright on walls & angles!
    const gravRefUp = new THREE.Vector3(0, 1, 0);
    if (gravityDir && gravityScale > 0.05) {
      const desiredUp = gravityDir.clone().negate().normalize();
      if (desiredUp.y < -0.999) {
        this.playerTargetGravityQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      } else {
        this.playerTargetGravityQuat.setFromUnitVectors(gravRefUp, desiredUp);
      }
      this.playerGravityQuat.slerp(this.playerTargetGravityQuat, 0.18);
    }

    const crouchOffset = Math.min(0.3, crouch * 0.2);
    const tiltedUp = gravRefUp.clone().applyQuaternion(this.playerGravityQuat);
    this.playerMesh.position.addScaledVector(tiltedUp, -crouchOffset);

    const pitchX = wingsOpen
      ? -Math.PI * 0.44 + flightPitch * 0.85
      : Math.min(1.15, crouch * 0.45) - pushKickPulse * 0.32;
    this.playerLocalEuler.set(pitchX, facingYaw, -lean * 0.38, 'YXZ');
    this.playerLocalQuat.setFromEuler(this.playerLocalEuler);
    this.playerMesh.quaternion
      .copy(this.playerGravityQuat)
      .multiply(this.playerLocalQuat);

    this.wingsMesh.visible = wingsOpen;
    this.chuteMesh.visible = chuteOpen;
    this.kartMesh.visible = kartActive;
    if (kartActive) {
      this.kartFlameMat.color.set(
        kartDriftTier === 3
          ? '#c084fc'
          : kartDriftTier === 2
            ? '#f97316'
            : kartDriftTier === 1
              ? '#38bdf8'
              : '#facc15',
      );
    }
    this.jetPlumesGroup.visible = jetThrusting;
    if (jetThrusting) {
      const flicker = 0.85 + Math.sin(performance.now() * 0.04) * 0.25;
      this.jetPlumesGroup.scale.set(1, flicker, 1);
    }
    this.drillMesh.visible = burrowing;
    if (burrowing) {
      this.drillMesh.rotation.y = performance.now() * 0.025;
    }
    if (projectileActive && projectilePos) {
      this.projectileMesh.visible = true;
      this.projectileMesh.position.copy(projectilePos);
      this.projectileMesh.rotation.y = performance.now() * 0.012;
      this.projectileMat.color.set(projectileColor);
    } else {
      this.projectileMesh.visible = false;
    }

    if (homingTargetActive && homingTargetPos) {
      this.homingReticleGroup.visible = true;
      this.homingReticleGroup.position.copy(homingTargetPos);
      this.homingReticleGroup.lookAt(this.camera.position);
      this.homingReticleGroup.rotateZ(performance.now() * 0.006);
    } else {
      this.homingReticleGroup.visible = false;
    }

    if (blinkMarkerActive && blinkMarkerPos) {
      this.blinkMarkerGroup.visible = true;
      this.blinkMarkerGroup.position.copy(blinkMarkerPos);
      this.blinkMarkerMat.color.set(
        blinkVectorAimActive ? '#f472b6' : blinkMarkerIsPrecision ? '#38bdf8' : '#a855f7',
      );
      this.blinkLedgeHalo.visible = blinkMarkerLedgeSnap;
      this.blinkMarkerGroup.rotation.y = performance.now() * 0.004;

      if (blinkVectorAimActive && blinkLaunchDir) {
        this.blinkLaunchArrowGroup.visible = true;
        this.blinkLaunchArrowGroup.position.copy(blinkMarkerPos);
        this.blinkLaunchArrowGroup.lookAt(
          blinkMarkerPos.x + blinkLaunchDir.x,
          blinkMarkerPos.y + blinkLaunchDir.y,
          blinkMarkerPos.z + blinkLaunchDir.z,
        );
      } else {
        this.blinkLaunchArrowGroup.visible = false;
      }
    } else {
      this.blinkMarkerGroup.visible = false;
      this.blinkLaunchArrowGroup.visible = false;
    }

    if (warpAnchorActive && warpAnchorPos) {
      this.warpBeaconGroup.visible = true;
      this.warpBeaconGroup.position.copy(warpAnchorPos);
      this.warpBeaconGroup.rotation.y = performance.now() * 0.003;
    } else {
      this.warpBeaconGroup.visible = false;
    }

    if (gravityAimActive && gravityAimDir) {
      this.gravityAimArrowGroup.visible = true;
      this.gravityAimArrowGroup.position.copy(position);
      this.gravityAimArrowGroup.lookAt(
        position.x + gravityAimDir.x,
        position.y + gravityAimDir.y,
        position.z + gravityAimDir.z,
      );
    } else {
      this.gravityAimArrowGroup.visible = false;
    }

    // Show Persistent Gravity Compass whenever gravity is shifted away from -Y, Floaty, OR Zero-G!
    const isModifiedGravity =
      gravityScale < 0.9 || (gravityDir !== undefined && gravityDir.y > -0.92);
    if (isModifiedGravity && gravityDir) {
      this.gravityCompassGroup.visible = true;
      this.gravityCompassGroup.position.copy(position);
      if (gravityScale < 0.05) {
        this.gravityCompassMat.color.set('#38bdf8');
        this.gravityCompassGroup.rotation.set(0, performance.now() * 0.003, 0);
      } else {
        this.gravityCompassMat.color.set(gravityScale < 0.5 ? '#c084fc' : '#ec4899');
        const down = new THREE.Vector3(0, -1, 0);
        this.gravityCompassGroup.quaternion.setFromUnitVectors(down, gravityDir);
      }
    } else {
      this.gravityCompassGroup.visible = false;
    }

    const upAxis = new THREE.Vector3(0, 1, 0);

    // Right hand tether
    if (tetherActive) {
      this.castHandMat.color.set(tetherColor);
      this.castHandMat.emissive.set(tetherColor);
      this.castHandMat.emissiveIntensity = 1.4;
      this.castHandMesh.scale.setScalar(1.35);

      const handWorld = new THREE.Vector3(0.52, 0.05, -0.2)
        .applyAxisAngle(upAxis, facingYaw)
        .add(position);

      this.tetherPositions[0] = handWorld.x;
      this.tetherPositions[1] = handWorld.y;
      this.tetherPositions[2] = handWorld.z;
      this.tetherPositions[3] = tetherAnchor.x;
      this.tetherPositions[4] = tetherAnchor.y;
      this.tetherPositions[5] = tetherAnchor.z;
      (this.tetherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.tetherLine.material as THREE.LineBasicMaterial).color.set(tetherColor);
      (this.tetherAnchorMesh.material as THREE.MeshBasicMaterial).color.set(tetherColor);
      this.tetherAnchorMesh.position.copy(tetherAnchor);
      this.tetherLine.visible = true;
      this.tetherAnchorMesh.visible = true;
    } else {
      this.castHandMat.color.set(modeColor);
      this.castHandMat.emissive.set(modeColor);
      this.castHandMat.emissiveIntensity = 0.4 + pushKickPulse * 0.9;
      this.castHandMesh.scale.setScalar(1.0);
      this.tetherLine.visible = false;
      this.tetherAnchorMesh.visible = false;
    }

    // Left hand tether
    if (leftTetherActive) {
      this.leftHandMat.color.set(leftTetherColor);
      this.leftHandMat.emissive.set(leftTetherColor);
      this.leftHandMat.emissiveIntensity = 1.4;
      this.leftHandMesh.scale.setScalar(1.35);

      const leftHandWorld = new THREE.Vector3(-0.52, 0.05, -0.2)
        .applyAxisAngle(upAxis, facingYaw)
        .add(position);

      this.leftTetherPositions[0] = leftHandWorld.x;
      this.leftTetherPositions[1] = leftHandWorld.y;
      this.leftTetherPositions[2] = leftHandWorld.z;
      this.leftTetherPositions[3] = leftTetherAnchor.x;
      this.leftTetherPositions[4] = leftTetherAnchor.y;
      this.leftTetherPositions[5] = leftTetherAnchor.z;
      (this.leftTetherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.leftTetherLine.material as THREE.LineBasicMaterial).color.set(leftTetherColor);
      (this.leftTetherAnchorMesh.material as THREE.MeshBasicMaterial).color.set(leftTetherColor);
      this.leftTetherAnchorMesh.position.copy(leftTetherAnchor);
      this.leftTetherLine.visible = true;
      this.leftTetherAnchorMesh.visible = true;
    } else {
      this.leftHandMat.color.set(modeColor);
      this.leftHandMat.emissive.set(modeColor);
      this.leftHandMat.emissiveIntensity = 0.4;
      this.leftHandMesh.scale.setScalar(1.0);
      this.leftTetherLine.visible = false;
      this.leftTetherAnchorMesh.visible = false;
    }

    if (emitTrail) {
      if (this.trailCount < this.trailMaxPoints) {
        this.trailCount += 1;
      }
      for (let i = this.trailCount - 1; i > 0; i--) {
        this.trailPoints[i * 3] = this.trailPoints[(i - 1) * 3];
        this.trailPoints[i * 3 + 1] = this.trailPoints[(i - 1) * 3 + 1];
        this.trailPoints[i * 3 + 2] = this.trailPoints[(i - 1) * 3 + 2];
      }
      this.trailPoints[0] = position.x;
      this.trailPoints[1] = position.y - 0.72;
      this.trailPoints[2] = position.z;
      this.trailGeo.setDrawRange(0, this.trailCount);
      (this.trailGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else if (this.trailCount > 0) {
      this.trailCount = Math.max(0, this.trailCount - 2);
      this.trailGeo.setDrawRange(0, this.trailCount);
    }
  }

  public spawnBurst(pos: THREE.Vector3, colorHex: string, scale = 1.0): void {
    // Pick first inactive slot, or recycle oldest active slot
    let slot = this.burstPool.find((b) => !b.active);
    if (!slot) {
      slot = this.burstPool.reduce((a, b) => (a.age > b.age ? a : b));
    }
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.36;
    slot.baseScale = scale;
    slot.group.position.copy(pos);
    slot.group.scale.setScalar(0.35 * scale);
    slot.ringMat.color.set(colorHex);
    slot.ringMat.opacity = 0.95;
    slot.coreMat.color.set(colorHex);
    slot.coreMat.opacity = 0.85;
    slot.group.visible = true;
  }

  /**
   * Synchronizes 4-mode overhaul visuals:
   * - Batmobile 4-ray slope pitch/roll, Battle-Mode wheel splay & 90-deg side-shunt flames
   * - Surface-aligned Phase-Swim molten dorsal fin & ripple ring on floors, hills & walls
   * - 4-slot pulsing Sticky Shockwave Mines aligned to surface normals
   */
  public syncOverhaulVisuals(
    state: Readonly<PlayerState>,
    renderPos: THREE.Vector3,
  ): void {
    const hidePilot = state.burrowing || state.kartActive;
    this.playerBodyMesh.visible = !hidePilot;
    this.playerVisorMesh.visible = !hidePilot;
    this.castHandMesh.visible = !hidePilot || state.tetherActive;
    this.leftHandMesh.visible = !hidePilot || state.leftTetherActive;

    // 1. Arkham Batmobile 3D terrain slope pitch/roll, Battle-Mode wheel splay & side-shunt jets
    if (state.kartActive) {
      this.playerMesh.scale.set(1, 1, 1);
      this.playerLocalEuler.set(
        state.kartPitch,
        state.facingYaw,
        -state.kartRoll - state.visualLean * 0.14,
        'YXZ',
      );
      this.playerLocalQuat.setFromEuler(this.playerLocalEuler);
      this.playerMesh.quaternion
        .copy(this.playerGravityQuat)
        .multiply(this.playerLocalQuat);

      this.kartMesh.position.y = -state.visualCrouch * 0.16;

      for (let i = 0; i < this.kartWheelMounts.length; i++) {
        const m = this.kartWheelMounts[i];
        const targetYaw = state.kartBattleMode ? m.sideSign * m.frontSign * 0.58 : 0;
        m.pivot.rotation.y += (targetYaw - m.pivot.rotation.y) * 0.25;
      }

      this.kartSideFlames.left.visible = state.kartShuntDir > 0;
      this.kartSideFlames.right.visible = state.kartShuntDir < 0;
    } else {
      this.kartMesh.position.y = 0;
      this.kartSideFlames.left.visible = false;
      this.kartSideFlames.right.visible = false;
    }

    // 2. Universal Surface Phase-Swim Molten Dorsal Fin & Wake Ring (floors, ramps, 82m walls!)
    if (state.burrowing) {
      this.drillMesh.visible = false;
      this.phaseSwimGroup.visible = true;
      this.phaseSwimGroup.position
        .copy(renderPos)
        .addScaledVector(state.swimNormal, -0.18);

      this._visY.copy(state.swimNormal).normalize();
      this._visZ
        .copy(state.velocity)
        .addScaledVector(this._visY, -state.velocity.dot(this._visY));
      if (this._visZ.lengthSq() > 0.04) {
        this._visZ.normalize().negate();
      } else {
        this._visZ.set(0, 0, -1).addScaledVector(this._visY, -(-this._visY.z));
        if (this._visZ.lengthSq() < 1e-4) this._visZ.set(1, 0, 0);
        this._visZ.normalize();
      }
      this._visX.crossVectors(this._visY, this._visZ).normalize();
      this._visZ.crossVectors(this._visX, this._visY).normalize();
      this._visMat.makeBasis(this._visX, this._visY, this._visZ);
      this.phaseSwimGroup.quaternion.setFromRotationMatrix(this._visMat);

      const pulse = 0.92 + Math.sin(performance.now() * 0.024) * 0.16;
      this.phaseSwimRing.scale.setScalar(pulse);
    } else {
      this.phaseSwimGroup.visible = false;
    }

    // 3. 4-Slot Sticky Shockwave Orb Pool (Mode 10 multi-stack mines!)
    let anyPoolOrbActive = false;
    const nowMs = performance.now();
    for (let i = 0; i < this.shockwaveOrbPool.length; i++) {
      const slot = this.shockwaveOrbPool[i];
      const src = state.projectiles[i];
      if (src && src.active) {
        anyPoolOrbActive = true;
        slot.group.visible = true;
        slot.group.position.copy(src.position).addScaledVector(src.normal, 0.14);
        if (src.normal.y < -0.999) {
          slot.group.quaternion.setFromAxisAngle(this._visX.set(1, 0, 0), Math.PI);
        } else {
          slot.group.quaternion.setFromUnitVectors(this._visUp, src.normal);
        }
        slot.core.rotation.y = nowMs * 0.014 + i;
        slot.coreMat.color.set(src.color);
        slot.ringMat.color.set(src.color);
        const ringScale = src.scale * (0.85 + src.pulse * 0.42);
        slot.ring.scale.setScalar(ringScale);
        slot.core.scale.setScalar(0.85 + src.pulse * 0.28);
      } else {
        slot.group.visible = false;
      }
    }
    if (anyPoolOrbActive) {
      this.projectileMesh.visible = false;
    }
  }

  public updateDynamicWorld(
    simDt: number,
    gravityDir?: THREE.Vector3,
    gravityScale = 1,
  ): void {
    this.dynamicClock += simDt;
    this.world.updateDynamicTargets(this.dynamicClock);

    // Sync live painted Gel Patches to the 32-slot visual disc pool whenever a patch is added/cleared!
    if (this.syncedGelVersion !== this.world.gelVersion) {
      this.syncedGelVersion = this.world.gelVersion;
      const patches = this.world.getGelPatches();
      const upRef = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < this.gelMeshPool.length; i++) {
        const slot = this.gelMeshPool[i];
        if (i < patches.length) {
          const p = patches[i];
          slot.mesh.visible = true;
          slot.mesh.position.copy(p.position).addScaledVector(p.normal, 0.06);
          slot.mesh.scale.set(p.radius, 1, p.radius);
          if (p.normal.y < -0.999) {
            slot.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
          } else {
            slot.mesh.quaternion.setFromUnitVectors(upRef, p.normal);
          }
          slot.mat.color.set(p.kind === 'bounce' ? '#84cc16' : '#22d3ee');
        } else {
          slot.mesh.visible = false;
        }
      }
    }
    for (let i = 0; i < this.dynamicOrbVisuals.length; i++) {
      const entry = this.dynamicOrbVisuals[i];
      entry.mesh.position.copy(entry.target.position);
      entry.mesh.rotation.y = this.dynamicClock * 2.2;
    }
    // Update 18 reactive Magenta Physics Debris Cubes inside the Escher Gravity Arena!
    if (gravityDir && simDt > 0) {
      const gx = gravityDir.x * 22.0 * gravityScale;
      const gy = gravityDir.y * 22.0 * gravityScale;
      const gz = gravityDir.z * 22.0 * gravityScale;
      const drag = Math.exp((gravityScale < 0.5 ? -0.35 : -0.6) * simDt);
      for (let i = 0; i < this.gravityDebris.length; i++) {
        const d = this.gravityDebris[i];
        d.vel.x = (d.vel.x + gx * simDt) * drag;
        d.vel.y = (d.vel.y + gy * simDt) * drag;
        d.vel.z = (d.vel.z + gz * simDt) * drag;
        d.pos.addScaledVector(d.vel, simDt);

        // Soft arena bounds (x: 4..44, y: 1.2..44, z: 118..212) so debris tumbles inside the Escher Cube!
        if (d.pos.x < 4.5) { d.pos.x = 4.5; d.vel.x = Math.abs(d.vel.x) * 0.45; }
        else if (d.pos.x > 43.5) { d.pos.x = 43.5; d.vel.x = -Math.abs(d.vel.x) * 0.45; }
        if (d.pos.y < 1.2) { d.pos.y = 1.2; d.vel.y = Math.abs(d.vel.y) * 0.45; }
        else if (d.pos.y > 43.5) { d.pos.y = 43.5; d.vel.y = -Math.abs(d.vel.y) * 0.45; }
        if (d.pos.z < 118) { d.pos.z = 118; d.vel.z = Math.abs(d.vel.z) * 0.45; }
        else if (d.pos.z > 212) { d.pos.z = 212; d.vel.z = -Math.abs(d.vel.z) * 0.45; }

        d.mesh.position.copy(d.pos);
        d.mesh.rotation.x += d.rotSpeed.x * simDt;
        d.mesh.rotation.y += d.rotSpeed.y * simDt;
        d.mesh.rotation.z += d.rotSpeed.z * simDt;
      }

      // Pairwise cube-to-cube elastic separation so debris cubes clack & stack instead of bunching inside each other!
      const minSep = 1.95;
      const minSepSq = minSep * minSep;
      for (let i = 0; i < this.gravityDebris.length; i++) {
        const a = this.gravityDebris[i];
        for (let j = i + 1; j < this.gravityDebris.length; j++) {
          const b = this.gravityDebris[j];
          const dx = b.pos.x - a.pos.x;
          const dy = b.pos.y - a.pos.y;
          const dz = b.pos.z - a.pos.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < minSepSq && distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            const nz = dz / dist;
            const overlap = (minSep - dist) * 0.5;
            a.pos.x -= nx * overlap;
            a.pos.y -= ny * overlap;
            a.pos.z -= nz * overlap;
            b.pos.x += nx * overlap;
            b.pos.y += ny * overlap;
            b.pos.z += nz * overlap;

            const rvx = b.vel.x - a.vel.x;
            const rvy = b.vel.y - a.vel.y;
            const rvz = b.vel.z - a.vel.z;
            const velAlongN = rvx * nx + rvy * ny + rvz * nz;
            if (velAlongN < 0) {
              const imp = -0.68 * velAlongN;
              a.vel.x -= nx * imp;
              a.vel.y -= ny * imp;
              a.vel.z -= nz * imp;
              b.vel.x += nx * imp;
              b.vel.y += ny * imp;
              b.vel.z += nz * imp;
            }
            a.mesh.position.copy(a.pos);
            b.mesh.position.copy(b.pos);
          }
        }
      }

      // Animate 12 Amused Pill-Guy NPCs clinging to the ground & straining with global gravity!
      const defaultUp = new THREE.Vector3(0, 1, 0);
      const leanDir = new THREE.Vector3();
      const targetQuat = new THREE.Quaternion();
      const wiggleQuat = new THREE.Quaternion();
      const zAxis = new THREE.Vector3(0, 0, 1);

      for (let i = 0; i < this.gravityNpcs.length; i++) {
        const npc = this.gravityNpcs[i];
        const t = this.dynamicClock * 3.8 + npc.phase;
        if (gravityScale < 0.5) {
          // Zero-G: float slightly on tip-toes waving while clinging to the ground!
          npc.anchor.position.y = npc.baseY + 0.35 + Math.sin(t * 0.8) * 0.2;
          targetQuat.setFromAxisAngle(zAxis, Math.sin(t) * 0.25);
          npc.bodyPivot.quaternion.slerp(targetQuat, 1 - Math.exp(-8 * simDt));
        } else if (gravityDir.y < -0.92) {
          // Normal downward gravity: happy upright idle bob!
          npc.anchor.position.y = npc.baseY;
          targetQuat.setFromAxisAngle(defaultUp, npc.baseYaw + Math.sin(t * 0.35) * 0.25);
          npc.bodyPivot.quaternion.slerp(targetQuat, 1 - Math.exp(-8 * simDt));
        } else {
          // Shifted/Inverted gravity: cling desperately to the ground while dangling/leaning along gravityDir!
          npc.anchor.position.y = npc.baseY;
          // Blend upright with gravityDir so they strain sideways or dangle upward while gripping the floor!
          leanDir.set(gravityDir.x, Math.max(0.2, gravityDir.y + 0.35), gravityDir.z).normalize();
          targetQuat.setFromUnitVectors(defaultUp, leanDir);
          wiggleQuat.setFromAxisAngle(zAxis, Math.sin(t * 2.2) * 0.18);
          targetQuat.multiply(wiggleQuat);
          npc.bodyPivot.quaternion.slerp(targetQuat, 1 - Math.exp(-7 * simDt));
        }
      }
    }
    for (let i = 0; i < this.burstPool.length; i++) {
      const b = this.burstPool[i];
      if (!b.active) continue;
      b.age += simDt;
      const t = b.age / b.duration;
      if (t >= 1) {
        b.active = false;
        b.group.visible = false;
        continue;
      }
      const easeOut = 1 - (1 - t) * (1 - t);
      b.group.scale.setScalar((0.35 + easeOut * 3.1) * b.baseScale);
      b.group.rotation.y += simDt * 7.5;
      b.group.rotation.x += simDt * 4.5;
      b.ringMat.opacity = (1 - t) * 0.95;
      b.coreMat.opacity = (1 - t) * 0.8;
    }
  }

  public clearTrail(): void {
    this.trailCount = 0;
    this.trailGeo.setDrawRange(0, 0);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  private addZoneBorder(
    centerX: number,
    centerZ: number,
    width: number,
    depth: number,
    colorHex: string,
  ): void {
    const hw = width * 0.5;
    const hd = depth * 0.5;
    const y = 0.08;
    const pts = [
      new THREE.Vector3(centerX - hw, y, centerZ - hd),
      new THREE.Vector3(centerX + hw, y, centerZ - hd),
      new THREE.Vector3(centerX + hw, y, centerZ + hd),
      new THREE.Vector3(centerX - hw, y, centerZ + hd),
      new THREE.Vector3(centerX - hw, y, centerZ - hd),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: colorHex });
    this.scene.add(new THREE.Line(geo, mat));
  }

  private addRampBlock(
    baseCenter: THREE.Vector3,
    width: number,
    height: number,
    length: number,
    riseDir: RampDirection,
    material: THREE.Material,
  ): void {
    this.world.addRamp(baseCenter, width, height, length, riseDir);

    const hw = width * 0.5;
    const hl = length * 0.5;
    const fl = [-hw, 0, hl];
    const fr = [hw, 0, hl];
    const bl = [-hw, 0, -hl];
    const br = [hw, 0, -hl];
    const tl = [-hw, height, -hl];
    const tr = [hw, height, -hl];

    const positions = new Float32Array([
      ...fl, ...fr, ...tr,
      ...fl, ...tr, ...tl,
      ...br, ...bl, ...tl,
      ...br, ...tl, ...tr,
      ...bl, ...fl, ...tl,
      ...fr, ...br, ...tr,
      ...bl, ...br, ...fr,
      ...bl, ...fr, ...fl,
    ]);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.position.copy(baseCenter);

    if (riseDir === '+z') mesh.rotation.y = Math.PI;
    else if (riseDir === '+x') mesh.rotation.y = -Math.PI / 2;
    else if (riseDir === '-x') mesh.rotation.y = Math.PI / 2;

    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private addCurvedHillMesh(
    centerX: number,
    width: number,
    profileZY: ReadonlyArray<readonly [number, number]>,
    material: THREE.Material,
  ): void {
    this.world.addCurvedHill(centerX, width, profileZY);

    const hw = width * 0.5;
    const xL = centerX - hw;
    const xR = centerX + hw;
    const verts: number[] = [];

    for (let i = 0; i < profileZY.length - 1; i++) {
      const [z0, y0] = profileZY[i];
      const [z1, y1] = profileZY[i + 1];
      const goingNegZ = z1 < z0;

      const p0L = [xL, y0, z0];
      const p0R = [xR, y0, z0];
      const p1L = [xL, y1, z1];
      const p1R = [xR, y1, z1];

      if (goingNegZ) {
        verts.push(...p0L, ...p0R, ...p1R, ...p0L, ...p1R, ...p1L);
      } else {
        verts.push(...p0R, ...p0L, ...p1L, ...p0R, ...p1L, ...p1R);
      }

      if (y0 > 0.01 || y1 > 0.01) {
        const b0L = [xL, 0, z0];
        const b1L = [xL, 0, z1];
        const b0R = [xR, 0, z0];
        const b1R = [xR, 0, z1];
        if (goingNegZ) {
          verts.push(...b1L, ...b0L, ...p0L, ...b1L, ...p0L, ...p1L);
          verts.push(...b0R, ...b1R, ...p1R, ...b0R, ...p1R, ...p0R);
        } else {
          verts.push(...b0L, ...b1L, ...p1L, ...b0L, ...p1L, ...p0L);
          verts.push(...b1R, ...b0R, ...p0R, ...b1R, ...p0R, ...p1R);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private addRollingHillsMesh(
    originX: number,
    originZ: number,
    sizeX: number,
    sizeZ: number,
    segX: number,
    segZ: number,
    heightFn: (worldX: number, worldZ: number) => number,
    material: THREE.Material,
    maxColorHeight = 22,
  ): void {
    this.world.addHeightfield(originX, originZ, sizeX, sizeZ, segX, segZ, heightFn);

    const dx = sizeX / segX;
    const dz = sizeZ / segZ;
    const verts: number[] = [];
    const colors: number[] = [];

    // Multi-tone blue elevation palette (deep valley navy -> electric cyan -> icy glacier crest)
    const cValley = new THREE.Color('#0c4a6e');
    const cMid = new THREE.Color('#0284c7');
    const cCrest = new THREE.Color('#38bdf8');
    const cPeak = new THREE.Color('#bae6fd');
    const cAlt = new THREE.Color('#0369a1');
    const tmpColor = new THREE.Color();

    const pushColorForHeight = (y: number, checker: number): void => {
      const t = Math.min(1, Math.max(0, y / maxColorHeight));
      if (t < 0.45) {
        tmpColor.lerpColors(cValley, cMid, t / 0.45);
      } else if (t < 0.8) {
        tmpColor.lerpColors(cMid, cCrest, (t - 0.45) / 0.35);
      } else {
        tmpColor.lerpColors(cCrest, cPeak, (t - 0.8) / 0.2);
      }
      if (checker === 1) {
        tmpColor.lerp(cAlt, 0.16);
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    };

    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const x0 = originX + ix * dx;
        const x1 = x0 + dx;
        const z0 = originZ + iz * dz;
        const z1 = z0 + dz;

        const y00 = heightFn(x0, z0);
        const y10 = heightFn(x1, z0);
        const y01 = heightFn(x0, z1);
        const y11 = heightFn(x1, z1);
        const checker = (ix + iz) & 1;

        verts.push(
          x0, y00, z0,
          x0, y01, z1,
          x1, y11, z1,
          x0, y00, z0,
          x1, y11, z1,
          x1, y10, z0,
        );

        pushColorForHeight(y00, checker);
        pushColorForHeight(y01, checker);
        pushColorForHeight(y11, checker);
        pushColorForHeight(y00, checker);
        pushColorForHeight(y11, checker);
        pushColorForHeight(y10, checker);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
  };
}

/**
 * Expanded Tribes-style 2D rolling hills & sweeping valleys across the West Cyan Basin
 * (x: -250..-50, z: -135..+85). Smoothly tapers to y=0 along all 4 edges so you
 * can ski cleanly into and out of the hill basin from any direction.
 */
function tribesHillHeight(wx: number, wz: number): number {
  const u = (wx - -215) / 200;
  const v = (wz - -135) / 220;
  if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;

  // Smooth edge taper (0 at borders, 1 across the interior basin)
  const edgeX = Math.sin(u * Math.PI);
  const edgeZ = Math.sin(v * Math.PI);
  const envelope = Math.pow(edgeX * edgeZ, 0.65);

  // Broad sweeping Tribes-style hills & valleys (16m - 26m crests)
  const primaryWaves =
    0.5 +
    0.5 * Math.sin(wx * 0.052 + 0.4) * Math.cos(wz * 0.048 - 0.3);
  const secondaryRidges =
    0.5 + 0.5 * Math.cos((wx - wz * 0.8) * 0.036);

  const height = (primaryWaves * 19.0 + secondaryRidges * 8.5) * envelope;
  return Math.max(0, height);
}

/**
 * Towering Mega Alpine Tribes Basin (x: -485..-220, z: -260..+110) with 35m-56m peaks
 * and deep sweeping ski valleys for high-speed swing-to-ski experimentation.
 */
function megaAlpineHillHeight(wx: number, wz: number): number {
  const u = (wx - -485) / 265;
  const v = (wz - -260) / 370;
  if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;

  const edgeX = Math.sin(u * Math.PI);
  const edgeZ = Math.sin(v * Math.PI);
  const envelope = Math.pow(edgeX * edgeZ, 0.6);

  const macroPeaks =
    0.5 +
    0.5 * Math.sin(wx * 0.032 + 1.1) * Math.cos(wz * 0.028 - 0.5);
  const sweepingRidges =
    0.5 + 0.5 * Math.sin((wx * 0.7 + wz * 0.9) * 0.024);

  const height = (macroPeaks * 42.0 + sweepingRidges * 18.0) * envelope;
  return Math.max(0, height);
}

function buildWaveHillProfile(): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = 54 - t * 44;
    const y = 6.5 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
    pts.push([z, y]);
  }
  return pts;
}
