import * as THREE from 'three';
import type { PlayerState } from '../movement/PlayerState';
import { CollisionWorld } from '../physics/CollisionWorld';
import { ConservatoryWorld } from '../world/ConservatoryWorld';

/**
 * 3D viewport shell hosting the 5 km Arcana Conservatory (`ConservatoryWorld`),
 * player stand-in rig, dual-hand tethers, reticles, 4-slot Shockwave mines,
 * 72-slot Gel disc pool, and zero-GC burst VFX.
 */
export class SceneShell {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly world: CollisionWorld;
  public readonly conservatory: ConservatoryWorld;
  public readonly playerMesh: THREE.Group;
  private readonly sun: THREE.DirectionalLight;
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
    this.scene.background = new THREE.Color('#0e172a');
    this.scene.fog = new THREE.FogExp2('#0e172a', 0.00018);

    this.camera = new THREE.PerspectiveCamera(
      65,
      window.innerWidth / window.innerHeight,
      0.15,
      7800,
    );

    this.world = new CollisionWorld(28);

    // Lighting — Sun shadow frustum dynamically tracks player across the 5 km Conservatory!
    const hemi = new THREE.HemisphereLight('#bae6fd', '#1e293b', 0.98);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight('#fff7ed', 2.25);
    this.sun.position.set(140, 260, 120);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 15;
    this.sun.shadow.camera.far = 720;
    const extent = 256;
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.bias = -0.00045;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Populate the 5 km Arcana Conservatory (3x Giant Forest + 4 Bridges + 2x Grand Castle)
    this.conservatory = new ConservatoryWorld(this.scene, this.world);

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

    // 180 Pooled Live + Permanent Vat Gel Patch Discs (Mode 9: Alchemy!)
    const gelDiscGeo = new THREE.CylinderGeometry(1, 1, 0.14, 18);
    for (let i = 0; i < 180; i++) {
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
    // Texel-snapped player-following directional shadow frustum across the 5 km valley!
    const texelStep = 0.5;
    const sx = Math.round(renderPos.x / texelStep) * texelStep;
    const sy = Math.round(renderPos.y / texelStep) * texelStep;
    const sz = Math.round(renderPos.z / texelStep) * texelStep;
    this.sun.target.position.set(sx, sy, sz);
    this.sun.position.set(sx + 150, sy + 270, sz + 130);
    this.sun.target.updateMatrixWorld();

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
    _gravityDir?: THREE.Vector3,
    _gravityScale = 1,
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
    this.conservatory.dispose();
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
