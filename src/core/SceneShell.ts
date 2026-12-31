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
    // ZONE 1 — CYAN ZONE: Existing Tribes Hills + NEW Mega Alpine Basin (WEST)
    // =========================================================================
    this.addZoneBorder(-145, -25, 240, 260, '#06b6d4');

    const hillMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.14,
      flatShading: true,
    });
    // Existing 200m x 220m rolling hills (kept intact!)
    this.addRollingHillsMesh(-250, -135, 200, 220, 36, 40, tribesHillHeight, hillMat, 22);

    // NEW Mega Alpine Tribes Basin right next to it (x: -520..-255, z: -260..+110, 35m-56m peaks!)
    this.addZoneBorder(-387.5, -75, 280, 390, '#38bdf8');
    this.addRollingHillsMesh(-520, -260, 265, 370, 36, 44, megaAlpineHillHeight, hillMat, 54);

    // Blue ramp & half-pipe lane along the eastern edge of the Cyan basin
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
    this.addRampBlock(new THREE.Vector3(-36, 0, -10), 10, 4.2, 16, '-z', rampMat);
    this.addRampBlock(new THREE.Vector3(-36, 0, -48), 10, 5.0, 18, '+z', rampMat);
    this.addCurvedHillMesh(-36, 12, buildWaveHillProfile(), waveMat);

    // =========================================================================
    // ZONE 2 — RED ZONE: Expanded Varied Web-Swinging Skyline (NORTH-EAST)
    // =========================================================================
    this.addZoneBorder(145, -135, 240, 260, '#ef4444');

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
      // Front avenue (near spawn)
      [42, -32, 14, 38, 14, 0],
      [82, -36, 18, 52, 14, 1, 14],
      [126, -32, 16, 44, 18, 2],
      [172, -38, 20, 62, 16, 0, 16],
      [220, -34, 16, 46, 16, 1],
      // Second avenue (wide swinging canyon)
      [48, -86, 16, 56, 18, 1, 14],
      [94, -92, 22, 68, 18, 0, 18],
      [142, -88, 16, 50, 22, 2],
      [190, -94, 20, 76, 18, 1, 16],
      [234, -88, 16, 54, 16, 0],
      // Third avenue (tallest skyline core)
      [52, -144, 18, 64, 16, 2],
      [102, -150, 20, 82, 20, 1, 20],
      [154, -146, 22, 60, 18, 0],
      [204, -152, 18, 72, 20, 2, 16],
      [244, -144, 16, 52, 18, 1],
      // Far North skyline
      [64, -204, 18, 54, 18, 0],
      [116, -210, 22, 74, 18, 2, 16],
      [168, -206, 18, 66, 20, 1],
      [220, -210, 20, 58, 18, 0],
      // Tighter side-alley towers for dual-web canyon slingshots
      [70, -118, 12, 42, 12, 2],
      [166, -118, 12, 48, 12, 1],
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
      [62, 26, -34, 24, 2.2, 5.0],
      [149, 34, -35, 26, 2.4, 5.5],
      [118, 40, -90, 28, 2.4, 5.5],
      [77, 46, -147, 30, 2.4, 5.5],
      [179, 44, -149, 30, 2.4, 5.5],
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
    // CORDONED FUTURE ZONE PADS (cleanly mapped, zero clutter)
    // =========================================================================
    // Blue Zone — Wingsuit / Aerial Launch (Far North)
    this.addZoneBorder(-10, -155, 60, 110, '#3b82f6');
    // Orange Zone — Parkour Courtyard (East)
    this.addZoneBorder(110, 52, 110, 80, '#f97316');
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
  ): void {
    this.playerMesh.position.copy(position);

    const scaleY = 1 - Math.min(0.4, crouch * 0.26) + pushKickPulse * 0.14;
    const scaleXZ = 1 + Math.min(0.15, crouch * 0.1) + pushKickPulse * 0.12;
    this.playerMesh.scale.set(scaleXZ, scaleY, scaleXZ);
    this.playerMesh.position.y -= Math.min(0.3, crouch * 0.2);

    this.playerMesh.rotation.order = 'YXZ';
    this.playerMesh.rotation.y = facingYaw;
    this.playerMesh.rotation.z = -lean * 0.34;
    // Allow steep nose-down pitch during aggressive L3 Dive-Bomb!
    this.playerMesh.rotation.x = Math.min(1.15, crouch * 0.45) - pushKickPulse * 0.32;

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
  const u = (wx - -250) / 200;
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
 * Towering Mega Alpine Tribes Basin (x: -520..-255, z: -260..+110) with 35m-56m peaks
 * and deep sweeping ski valleys for high-speed swing-to-ski experimentation.
 */
function megaAlpineHillHeight(wx: number, wz: number): number {
  const u = (wx - -520) / 265;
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
