import * as THREE from 'three';
import { ColliderFlags } from '../physics/Collider';
import { CollisionWorld, type RampDirection } from '../physics/CollisionWorld';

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

  private readonly playerBodyMat: THREE.MeshStandardMaterial;
  private readonly playerVisorMat: THREE.MeshStandardMaterial;
  private readonly castHandMat: THREE.MeshStandardMaterial;
  private readonly castHandMesh: THREE.Mesh;
  private readonly leftHandMat: THREE.MeshStandardMaterial;
  private readonly leftHandMesh: THREE.Mesh;
  private readonly wingsMesh: THREE.Mesh;
  private readonly chuteMesh: THREE.Mesh;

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
    this.scene.fog = new THREE.FogExp2('#0f172a', 0.0017);

    this.camera = new THREE.PerspectiveCamera(
      65,
      window.innerWidth / window.innerHeight,
      0.1,
      1400,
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

    // Base Ground Slab (1200 x 1200m, thick 8m slab for bulletproof anti-tunneling)
    const groundGeo = new THREE.PlaneGeometry(1200, 1200);
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#172033',
      roughness: 0.9,
      metalness: 0.05,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.world.addBox(
      new THREE.Vector3(-600, -8, -600),
      new THREE.Vector3(600, 0, 600),
      ColliderFlags.SOLID | ColliderFlags.SKATABLE,
    );

    const grid = new THREE.GridHelper(1200, 150, '#334155', '#1e293b');
    grid.position.y = 0.02;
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
    // CORDONED FUTURE ZONE PADS (cleanly mapped, zero clutter)
    // =========================================================================
    // Indigo Zone — Sonic Rails & Orbs (South-East)
    this.addZoneBorder(110, 145, 110, 76, '#6366f1');
    // Magenta / Wildcard Zone — Gravity / Kart / Gel / Rocket / Dig (South)
    this.addZoneBorder(-5, 105, 86, 100, '#ec4899');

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
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.42, 0.96, 8, 16),
      this.playerBodyMat,
    );
    body.castShadow = true;
    this.playerMesh.add(body);

    this.playerVisorMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#67e8f9',
      emissiveIntensity: 0.65,
    });
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.18, 0.25),
      this.playerVisorMat,
    );
    visor.position.set(0, 0.35, -0.34);
    this.playerMesh.add(visor);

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
  ): void {
    this.playerMesh.position.copy(position);

    const scaleY = 1 - Math.min(0.4, crouch * 0.26) + pushKickPulse * 0.14;
    const scaleXZ = 1 + Math.min(0.15, crouch * 0.1) + pushKickPulse * 0.12;
    this.playerMesh.scale.set(scaleXZ, scaleY, scaleXZ);
    this.playerMesh.position.y -= Math.min(0.3, crouch * 0.2);

    this.playerMesh.rotation.order = 'YXZ';
    this.playerMesh.rotation.y = facingYaw;
    this.playerMesh.rotation.z = -lean * 0.38;

    if (wingsOpen) {
      // Horizontal Superman / Wingsuit flight posture tilted by live flightPitch
      this.playerMesh.rotation.x = -Math.PI * 0.44 + flightPitch * 0.85;
    } else {
      // Allow steep nose-down pitch during aggressive L3 Dive-Bomb!
      this.playerMesh.rotation.x = Math.min(1.15, crouch * 0.45) - pushKickPulse * 0.32;
    }

    this.wingsMesh.visible = wingsOpen;
    this.chuteMesh.visible = chuteOpen;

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
