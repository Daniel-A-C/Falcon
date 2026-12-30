import * as THREE from 'three';

/**
 * Initial 3D viewport shell: WebGLRenderer, lighting, sky/fog,
 * and spatial reference geometry for early movement & camera iteration.
 */
export class SceneShell {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly beacon: THREE.Mesh;
  private elapsed = 0;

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
    this.scene.fog = new THREE.FogExp2('#0f172a', 0.0045);

    this.camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / window.innerHeight,
      0.1,
      600,
    );
    this.camera.position.set(0, 8, 18);
    this.camera.lookAt(0, 2, 0);

    // Lighting
    const hemi = new THREE.HemisphereLight('#bae6fd', '#1e293b', 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff7ed', 2.2);
    sun.position.set(40, 75, 35);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 220;
    const extent = 75;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    // Ground plane + spatial grid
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

    const grid = new THREE.GridHelper(400, 80, '#38bdf8', '#334155');
    grid.position.y = 0.02;
    this.scene.add(grid);

    // Placeholder vertical towers (future swing-anchor reference)
    const towerMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.65,
      metalness: 0.2,
    });
    const towerPositions: Array<[number, number, number, number]> = [
      [-18, 24, -22, 6],
      [20, 32, -26, 7],
      [-28, 36, -55, 8],
      [26, 28, -58, 7],
    ];
    for (const [x, h, z, w] of towerPositions) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), towerMat);
      mesh.position.set(x, h / 2, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // Center placeholder beacon (will be replaced by player rig)
    const beaconGeo = new THREE.OctahedronGeometry(0.9, 0);
    const beaconMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.5,
    });
    this.beacon = new THREE.Mesh(beaconGeo, beaconMat);
    this.beacon.position.set(0, 2.2, 0);
    this.beacon.castShadow = true;
    this.scene.add(this.beacon);

    window.addEventListener('resize', this.handleResize);
  }

  public fixedUpdate(dt: number): void {
    this.elapsed += dt;
    this.beacon.rotation.y += dt * 1.4;
    this.beacon.position.y = 2.2 + Math.sin(this.elapsed * 2.4) * 0.25;
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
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
