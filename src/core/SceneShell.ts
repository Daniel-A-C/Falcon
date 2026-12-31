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

  private readonly trailPoints: Float32Array;
  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailLine: THREE.Line;
  private readonly trailMaxPoints = 40;
  private trailCount = 0;

  // Cross-mode / swing tether visual beam + anchor marker
  private readonly tetherPositions = new Float32Array(6);
  private readonly tetherGeo: THREE.BufferGeometry;
  private readonly tetherLine: THREE.Line;
  private readonly tetherAnchorMesh: THREE.Mesh;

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
    this.scene.fog = new THREE.FogExp2('#0f172a', 0.0024);

    this.camera = new THREE.PerspectiveCamera(
      65,
      window.innerWidth / window.innerHeight,
      0.1,
      900,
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

    // Base Ground Slab (800 x 800m)
    const groundGeo = new THREE.PlaneGeometry(800, 800);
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
      new THREE.Vector3(-400, -2, -400),
      new THREE.Vector3(400, 0, 400),
      ColliderFlags.SOLID | ColliderFlags.SKATABLE,
    );

    const grid = new THREE.GridHelper(800, 120, '#334155', '#1e293b');
    grid.position.y = 0.02;
    this.scene.add(grid);

    // =========================================================================
    // ZONE 1 — CYAN ZONE: Expanded Tribes Rolling Hills & Blue Ramp Basin (WEST)
    // Completely clear of the skyscraper towers!
    // =========================================================================
    this.addZoneBorder(-145, -25, 240, 260, '#06b6d4');

    const hillMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.14,
      flatShading: true,
    });
    // Expanded 200m x 220m Tribes-style rolling hills & deep valleys (x: -250..-50, z: -135..+85)
    this.addRollingHillsMesh(-250, -135, 200, 220, 36, 40, tribesHillHeight, hillMat);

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
    // ZONE 2 — RED ZONE: Web-Swinging Skyline District (NORTH-EAST)
    // =========================================================================
    this.addZoneBorder(95, -85, 120, 140, '#ef4444');

    const towerMat = new THREE.MeshStandardMaterial({
      color: '#2b2433',
      roughness: 0.6,
      metalness: 0.25,
    });
    const redTrimMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#991b1b',
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });
    const towerSpecs: Array<[number, number, number, number]> = [
      [56, 30, -34, 8],
      [92, 42, -40, 9],
      [130, 36, -32, 8],
      [62, 46, -84, 10],
      [104, 54, -92, 10],
      [138, 38, -88, 9],
      [82, 44, -132, 9],
      [122, 48, -136, 9],
    ];
    for (const [x, h, z, w] of towerSpecs) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), towerMat);
      mesh.position.set(x, h / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Crimson roof trim strip to visually identify the Red Swing Zone
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.7, w + 0.3), redTrimMat);
      cap.position.set(x, h - 0.35, z);
      this.scene.add(cap);

      this.world.addBoxCenterSize(
        new THREE.Vector3(x, h / 2, z),
        new THREE.Vector3(w, h, w),
        ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
      );
    }

    // =========================================================================
    // CORDONED FUTURE ZONE PADS (cleanly mapped, zero clutter)
    // =========================================================================
    // Blue Zone — Wingsuit / Aerial Launch (North)
    this.addZoneBorder(2, -110, 56, 90, '#3b82f6');
    // Orange Zone — Parkour Courtyard (East)
    this.addZoneBorder(95, 42, 100, 74, '#f97316');
    // Indigo Zone — Sonic Rails & Orbs (South-East)
    this.addZoneBorder(95, 126, 100, 70, '#6366f1');
    // Magenta / Wildcard Zone — Gravity / Kart / Gel / Rocket / Dig (South)
    this.addZoneBorder(2, 92, 76, 96, '#ec4899');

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

    // Right casting hand indicator (flashes cross-mode ability color, e.g. Red when grappling!)
    this.castHandMat = new THREE.MeshStandardMaterial({
      color: '#06b6d4',
      emissive: '#06b6d4',
      emissiveIntensity: 0.4,
      roughness: 0.25,
    });
    this.castHandMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      this.castHandMat,
    );
    this.castHandMesh.position.set(0.52, 0.05, -0.2);
    this.playerMesh.add(this.castHandMesh);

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

    window.addEventListener('resize', this.handleResize);
  }

  public setPlayerTheme(colorHex: string, accentHex: string): void {
    this.playerBodyMat.color.set(colorHex);
    this.playerBodyMat.emissive.set(colorHex);
    this.playerVisorMat.emissive.set(accentHex);
    this.castHandMat.color.set(colorHex);
    this.castHandMat.emissive.set(colorHex);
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
    modeColor: string,
  ): void {
    this.playerMesh.position.copy(position);

    // Tuck low during Frictionless Ski + forward lunge & subtle stretch on Skate Push!
    const scaleY = 1 - crouch * 0.26 + pushKickPulse * 0.14;
    const scaleXZ = 1 + crouch * 0.1 + pushKickPulse * 0.12;
    this.playerMesh.scale.set(scaleXZ, scaleY, scaleXZ);
    this.playerMesh.position.y -= crouch * 0.2;

    this.playerMesh.rotation.order = 'YXZ';
    this.playerMesh.rotation.y = facingYaw;
    this.playerMesh.rotation.z = -lean * 0.34;
    this.playerMesh.rotation.x = crouch * 0.18 - pushKickPulse * 0.32;

    // Cross-mode casting hand flashes the tether's signature color (e.g. Crimson Red in Cyan mode!)
    if (tetherActive) {
      this.castHandMat.color.set(tetherColor);
      this.castHandMat.emissive.set(tetherColor);
      this.castHandMat.emissiveIntensity = 1.4;
      this.castHandMesh.scale.setScalar(1.35);

      const handWorld = new THREE.Vector3(0.52, 0.05, -0.2);
      handWorld.applyAxisAngle(new THREE.Vector3(0, 1, 0), facingYaw).add(position);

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
  ): void {
    this.world.addHeightfield(originX, originZ, sizeX, sizeZ, segX, segZ, heightFn);

    const dx = sizeX / segX;
    const dz = sizeZ / segZ;
    const verts: number[] = [];
    const colors: number[] = [];

    // Multi-tone blue elevation palette (deep valley navy -> electric cyan -> icy crest)
    const cValley = new THREE.Color('#0c4a6e');
    const cMid = new THREE.Color('#0284c7');
    const cCrest = new THREE.Color('#38bdf8');
    const cAlt = new THREE.Color('#0369a1');
    const tmpColor = new THREE.Color();

    const pushColorForHeight = (y: number, checker: number): void => {
      const t = Math.min(1, Math.max(0, y / 22));
      if (t < 0.5) {
        tmpColor.lerpColors(cValley, cMid, t * 2);
      } else {
        tmpColor.lerpColors(cMid, cCrest, (t - 0.5) * 2);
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
