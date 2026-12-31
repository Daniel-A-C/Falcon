import * as THREE from 'three';
import { ColliderFlags } from '../physics/Collider';
import { CollisionWorld, type RampDirection } from '../physics/CollisionWorld';

/**
 * 3D viewport shell: WebGLRenderer, lighting, sky/fog, player stand-in mesh,
 * and starter collision-backed geometry (ground, swing towers, test ramps).
 */
export class SceneShell {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly world: CollisionWorld;
  public readonly playerMesh: THREE.Group;
  private readonly playerBodyMat: THREE.MeshStandardMaterial;
  private readonly playerVisorMat: THREE.MeshStandardMaterial;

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
    this.scene.fog = new THREE.FogExp2('#0f172a', 0.004);

    this.camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / window.innerHeight,
      0.1,
      600,
    );

    this.world = new CollisionWorld(16);

    // Lighting
    const hemi = new THREE.HemisphereLight('#bae6fd', '#1e293b', 0.9);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff7ed', 2.2);
    sun.position.set(45, 80, 40);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 240;
    const extent = 85;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Ground slab (visual + solid skatable collider)
    const groundGeo = new THREE.PlaneGeometry(400, 400);
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.88,
      metalness: 0.08,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.world.addBox(
      new THREE.Vector3(-200, -2, -200),
      new THREE.Vector3(200, 0, 200),
      ColliderFlags.SOLID | ColliderFlags.SKATABLE,
    );

    const grid = new THREE.GridHelper(400, 80, '#38bdf8', '#334155');
    grid.position.y = 0.02;
    this.scene.add(grid);

    // Starter swing towers (visual + SOLID | SWINGABLE colliders)
    const towerMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.65,
      metalness: 0.2,
    });
    const towerSpecs: Array<[number, number, number, number]> = [
      [-18, 24, -22, 6],
      [20, 32, -26, 7],
      [-28, 36, -55, 8],
      [26, 28, -58, 7],
      [0, 22, -42, 6],
    ];
    for (const [x, h, z, w] of towerSpecs) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), towerMat);
      mesh.position.set(x, h / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      this.world.addBoxCenterSize(
        new THREE.Vector3(x, h / 2, z),
        new THREE.Vector3(w, h, w),
        ColliderFlags.SOLID | ColliderFlags.SWINGABLE,
      );
    }

    // Starter test ramps (visual + SOLID | SKATABLE wedge colliders)
    const rampMat = new THREE.MeshStandardMaterial({
      color: '#0ea5e9',
      roughness: 0.45,
      metalness: 0.15,
    });
    this.addRampBlock(new THREE.Vector3(0, 0, -14), 8, 3.2, 12, '-z', rampMat);
    this.addRampBlock(new THREE.Vector3(14, 0, -6), 7, 2.5, 10, '+x', rampMat);

    // Player capsule stand-in (replaced by full wizard/character rig in FLC-10)
    this.playerMesh = new THREE.Group();
    this.playerBodyMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#ef4444',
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
      emissive: '#fca5a5',
      emissiveIntensity: 0.65,
    });
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.18, 0.25),
      this.playerVisorMat,
    );
    visor.position.set(0, 0.35, -0.34);
    this.playerMesh.add(visor);

    this.scene.add(this.playerMesh);

    window.addEventListener('resize', this.handleResize);
  }

  public setPlayerTheme(colorHex: string, accentHex: string): void {
    this.playerBodyMat.color.set(colorHex);
    this.playerBodyMat.emissive.set(colorHex);
    this.playerVisorMat.emissive.set(accentHex);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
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

    // Build visual mesh from the exact same local-space vertices as CollisionWorld.addRamp
    // (low edge at +length/2, high edge at -length/2, then rotated by riseDir)
    const hw = width * 0.5;
    const hl = length * 0.5;
    const fl = [-hw, 0, hl];
    const fr = [hw, 0, hl];
    const bl = [-hw, 0, -hl];
    const br = [hw, 0, -hl];
    const tl = [-hw, height, -hl];
    const tr = [hw, height, -hl];

    const positions = new Float32Array([
      // Sloped deck
      ...fl, ...fr, ...tr,
      ...fl, ...tr, ...tl,
      // Back vertical face
      ...br, ...bl, ...tl,
      ...br, ...tl, ...tr,
      // Left side wall
      ...bl, ...fl, ...tl,
      // Right side wall
      ...fr, ...br, ...tr,
      // Bottom face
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

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
  };
}
