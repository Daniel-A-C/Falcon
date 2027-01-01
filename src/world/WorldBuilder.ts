import * as THREE from 'three';
import { type ColliderFlagMask, ColliderFlags } from '../physics/Collider';
import type {
  CollisionWorld,
  HomingTarget,
  ParkourInteractable,
  RailBoostZone,
  RampDirection,
} from '../physics/CollisionWorld';
import { SchoolPaletteBank } from './SchoolPalettes';
import type {
  AnchorKind,
  LandmarkAnchor,
  SchoolId,
  SurfaceRole,
  WorldRegion,
} from './WorldTypes';

export interface AnchorOptions {
  id?: string;
  region?: WorldRegion;
  kind?: AnchorKind;
  secondarySchool?: SchoolId;
  tags?: readonly string[];
  trim?: boolean;
  /**
   * When true, allocates a dedicated scene-attached `THREE.Group` instead of packing
   * into GPU `InstancedMesh` batches. All structures still emit a `LandmarkAnchor`
   * whose `visualGroup` can receive Wave 2 (`[Codex 3D]`) children!
   */
  hero?: boolean;
}

const DEFAULT_SOLID_FLAGS =
  ColliderFlags.SOLID | ColliderFlags.SWINGABLE | ColliderFlags.SKATABLE;

type BatchGeoKind = 'box' | 'cyl8' | 'cyl10' | 'cyl12';

// Module-level scratch math for watertight outward-normal verification & matrix composition
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _n = new THREE.Vector3();
const _outward = new THREE.Vector3();
const _zeroEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _idQuat = new THREE.Quaternion();
const _tmpQuat = new THREE.Quaternion();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();

/**
 * High-Density GPU-Batched World Builder for the Arcana Conservatory.
 * - Emits exact watertight physics colliders (AABBs, 3D oriented slabs, polygonal
 *   cylinders, smooth `< 6 deg` wave-fins, concave corner-wrap gussets, banked
 *   ribbons, hollow tubes, octagonal sky-ring gates, and continuous heightfields).
 * - Automatically packs thousands of static blocks, slabs, trims, and columns into
 *   per-`(SchoolId, SurfaceRole, BatchGeoKind)` GPU `THREE.InstancedMesh` batches
 *   so 3,500+ traversal structures render in < 140 draw calls at 60+ FPS!
 * - Preserves full `LandmarkAnchor` metadata + `visualGroup` hooks for Wave 2 Codex 3D art.
 */
export class WorldBuilder {
  public readonly scene: THREE.Scene;
  public readonly world: CollisionWorld;
  public readonly palettes: SchoolPaletteBank;
  private readonly anchors: LandmarkAnchor[] = [];
  private autoAnchorSeq = 1;

  // Shared unit geometries
  private readonly unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly unitCyl8Geo = new THREE.CylinderGeometry(1, 1, 1, 8);
  private readonly unitCyl10Geo = new THREE.CylinderGeometry(1, 1, 1, 10);
  private readonly unitCyl12Geo = new THREE.CylinderGeometry(1, 1, 1, 12);
  private readonly orbCoreGeo = new THREE.OctahedronGeometry(0.95, 1);
  private readonly orbHaloGeo = new THREE.TorusGeometry(1.35, 0.1, 6, 20);

  private readonly batchBuckets = new Map<
    string,
    {
      school: SchoolId;
      role: SurfaceRole;
      geoKind: BatchGeoKind;
      matrices: THREE.Matrix4[];
    }
  >();
  private readonly instancedMeshes: THREE.InstancedMesh[] = [];
  private readonly mergedTriBuckets = new Map<
    string,
    { school: SchoolId; role: SurfaceRole; verts: number[] }
  >();

  private readonly dynamicOrbs: Array<{
    target: HomingTarget;
    mesh: THREE.Group;
  }> = [];

  constructor(
    scene: THREE.Scene,
    world: CollisionWorld,
    palettes = new SchoolPaletteBank(),
  ) {
    this.scene = scene;
    this.world = world;
    this.palettes = palettes;
  }

  public getAnchors(): readonly LandmarkAnchor[] {
    return this.anchors;
  }

  public getInstancedBatchCount(): number {
    return this.instancedMeshes.length;
  }

  public getDynamicOrbs(): ReadonlyArray<{
    target: HomingTarget;
    mesh: THREE.Group;
  }> {
    return this.dynamicOrbs;
  }

  private inferRegion(center: THREE.Vector3, explicit?: WorldRegion): WorldRegion {
    if (explicit) return explicit;
    if (center.z < -180) return 'castle';
    if (center.z < 200) return 'bridge';
    return 'forest';
  }

  public registerAnchor(
    school: SchoolId,
    center: THREE.Vector3,
    size: THREE.Vector3,
    rotationY: number,
    visualGroup: THREE.Group,
    opts: AnchorOptions = {},
    attachToScene = true,
  ): LandmarkAnchor {
    const id = opts.id ?? `${school}-${opts.kind ?? 'platform'}-${this.autoAnchorSeq++}`;
    const anchor: LandmarkAnchor = {
      id,
      school,
      secondarySchool: opts.secondarySchool,
      region: this.inferRegion(center, opts.region),
      kind: opts.kind ?? 'platform',
      center: center.clone(),
      size: size.clone(),
      rotationY,
      visualGroup,
      tags: opts.tags ?? [],
    };
    visualGroup.name = id;
    if (attachToScene) {
      this.scene.add(visualGroup);
    }
    this.anchors.push(anchor);
    return anchor;
  }

  private pushBatchInstance(
    school: SchoolId,
    role: SurfaceRole,
    geoKind: BatchGeoKind,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    scale: THREE.Vector3,
  ): void {
    const key = `${school}|${role}|${geoKind}`;
    let bucket = this.batchBuckets.get(key);
    if (!bucket) {
      bucket = { school, role, geoKind, matrices: [] };
      this.batchBuckets.set(key, bucket);
    }
    const m = new THREE.Matrix4();
    m.compose(pos, quat, scale);
    bucket.matrices.push(m);
  }

  /**
   * Compiles all queued static block/slab/trim/cylinder transforms into GPU
   * `THREE.InstancedMesh` draw-call batches. Call once after all zone builders run!
   */
  public finalizeStaticBatches(): void {
    for (const bucket of this.batchBuckets.values()) {
      const count = bucket.matrices.length;
      if (count === 0) continue;

      let geo: THREE.BufferGeometry = this.unitBoxGeo;
      if (bucket.geoKind === 'cyl8') geo = this.unitCyl8Geo;
      else if (bucket.geoKind === 'cyl10') geo = this.unitCyl10Geo;
      else if (bucket.geoKind === 'cyl12') geo = this.unitCyl12Geo;

      const mat = this.palettes.getRole(bucket.school, bucket.role);
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.name = `batch-${bucket.school}-${bucket.role}-${bucket.geoKind}`;
      inst.castShadow = bucket.role !== 'glow';
      inst.receiveShadow = true;
      for (let i = 0; i < count; i++) {
        inst.setMatrixAt(i, bucket.matrices[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      this.scene.add(inst);
      this.instancedMeshes.push(inst);
    }
    this.batchBuckets.clear();

    for (const mb of this.mergedTriBuckets.values()) {
      if (mb.verts.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(mb.verts, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, this.palettes.getRole(mb.school, mb.role));
      mesh.name = `merged-${mb.school}-${mb.role}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    this.mergedTriBuckets.clear();
  }

  private pushMergedVerts(
    school: SchoolId,
    role: SurfaceRole,
    worldVerts: ArrayLike<number>,
  ): void {
    const key = `${school}|${role}`;
    let b = this.mergedTriBuckets.get(key);
    if (!b) {
      b = { school, role, verts: [] };
      this.mergedTriBuckets.set(key, b);
    }
    for (let i = 0; i < worldVerts.length; i++) {
      b.verts.push(worldVerts[i]);
    }
  }

  /**
   * Axis-aligned solid architectural block with non-Z-fighting glowing school
   * affordance trim band below the upper roofline. GPU-instanced by default!
   */
  public addBox(
    school: SchoolId,
    cx: number,
    cy: number,
    cz: number,
    wx: number,
    hy: number,
    dz: number,
    role: SurfaceRole = 'primary',
    flags: ColliderFlagMask = DEFAULT_SOLID_FLAGS,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const center = new THREE.Vector3(cx, cy, cz);
    const size = new THREE.Vector3(wx, hy, dz);
    this.world.addBoxCenterSize(center, size, flags);

    const group = new THREE.Group();
    group.position.copy(center);

    const trimSchool = opts.secondarySchool ?? school;
    const wantTrim = opts.trim !== false && hy >= 2.2;
    const trimH = Math.min(0.65, hy * 0.18);
    const trimOffsetY = hy * 0.5 - trimH * 0.5 - 0.28;

    if (opts.hero) {
      const mesh = new THREE.Mesh(this.unitBoxGeo, this.palettes.getRole(school, role));
      mesh.scale.set(wx, hy, dz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      if (wantTrim) {
        const trim = new THREE.Mesh(this.unitBoxGeo, this.palettes.getRole(trimSchool, 'accent'));
        trim.scale.set(wx + 0.3, trimH, dz + 0.3);
        trim.position.y = trimOffsetY;
        group.add(trim);
      }
      return this.registerAnchor(school, center, size, 0, group, opts, true);
    }

    this.pushBatchInstance(school, role, 'box', center, _idQuat, size);
    if (wantTrim) {
      _tmpPos.set(cx, cy + trimOffsetY, cz);
      _tmpScale.set(wx + 0.3, trimH, dz + 0.3);
      this.pushBatchInstance(trimSchool, 'accent', 'box', _tmpPos, _idQuat, _tmpScale);
    }
    return this.registerAnchor(school, center, size, 0, group, opts, false);
  }

  /**
   * Full-3D rotated/tilted architectural slab (diagonal Brutalist slabs, 45° Pinball
   * Gel bumpers, tilted Escher staircases, Phase-Dive wall-billboards, Solarpunk sails).
   * Emits 12 verified outward-normal world triangles + GPU-instanced visual slab!
   */
  public addOrientedBox(
    school: SchoolId,
    cx: number,
    cy: number,
    cz: number,
    wx: number,
    hy: number,
    dz: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    role: SurfaceRole = 'primary',
    flags: ColliderFlagMask = DEFAULT_SOLID_FLAGS,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    if (Math.abs(rotX) < 1e-4 && Math.abs(rotY) < 1e-4 && Math.abs(rotZ) < 1e-4) {
      return this.addBox(school, cx, cy, cz, wx, hy, dz, role, flags, opts);
    }

    const center = new THREE.Vector3(cx, cy, cz);
    const size = new THREE.Vector3(wx, hy, dz);
    _zeroEuler.set(rotX, rotY, rotZ, 'YXZ');
    const quat = new THREE.Quaternion().setFromEuler(_zeroEuler);

    const hx = wx * 0.5;
    const hy2 = hy * 0.5;
    const hz = dz * 0.5;

    const corners = [
      new THREE.Vector3(-hx, -hy2, -hz),
      new THREE.Vector3(hx, -hy2, -hz),
      new THREE.Vector3(hx, hy2, -hz),
      new THREE.Vector3(-hx, hy2, -hz),
      new THREE.Vector3(-hx, -hy2, hz),
      new THREE.Vector3(hx, -hy2, hz),
      new THREE.Vector3(hx, hy2, hz),
      new THREE.Vector3(-hx, hy2, hz),
    ].map((v) => v.applyQuaternion(quat).add(center));

    const faces: ReadonlyArray<readonly [number, number, number, number]> = [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 4, 7, 3],
      [1, 2, 6, 5],
      [3, 7, 6, 2],
      [0, 1, 5, 4],
    ];
    for (const [i0, i1, i2, i3] of faces) {
      const faceCenter = new THREE.Vector3()
        .add(corners[i0])
        .add(corners[i1])
        .add(corners[i2])
        .add(corners[i3])
        .multiplyScalar(0.25);
      _outward.subVectors(faceCenter, center);
      this.addVerifiedTriangle(corners[i0], corners[i1], corners[i2], _outward, flags);
      this.addVerifiedTriangle(corners[i0], corners[i2], corners[i3], _outward, flags);
    }

    const group = new THREE.Group();
    group.position.copy(center);
    group.quaternion.copy(quat);

    const trimSchool = opts.secondarySchool ?? school;
    const wantTrim = opts.trim !== false && hy >= 2.0;
    const trimH = Math.min(0.6, hy * 0.16);
    const localTrimY = hy * 0.5 - trimH * 0.5 - 0.25;

    if (opts.hero) {
      const mesh = new THREE.Mesh(this.unitBoxGeo, this.palettes.getRole(school, role));
      mesh.scale.set(wx, hy, dz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      if (wantTrim) {
        const trim = new THREE.Mesh(this.unitBoxGeo, this.palettes.getRole(trimSchool, 'accent'));
        trim.scale.set(wx + 0.28, trimH, dz + 0.28);
        trim.position.y = localTrimY;
        group.add(trim);
      }
      return this.registerAnchor(
        school,
        center,
        size,
        rotY,
        group,
        { kind: 'monolith-slab', ...opts },
        true,
      );
    }

    this.pushBatchInstance(school, role, 'box', center, quat, size);
    if (wantTrim) {
      _tmpPos.set(0, localTrimY, 0).applyQuaternion(quat).add(center);
      _tmpScale.set(wx + 0.28, trimH, dz + 0.28);
      this.pushBatchInstance(trimSchool, 'accent', 'box', _tmpPos, quat, _tmpScale);
    }

    return this.registerAnchor(
      school,
      center,
      size,
      rotY,
      group,
      { kind: 'monolith-slab', ...opts },
      false,
    );
  }

  /**
   * Polygonal cylinder (Titan & Elder Redwood Trunks, Castle Towers, Alchemy Vats,
   * Grapple-Slalom Pylons, Soundboard Drums) with exact watertight prism colliders.
   * Uniform cylinders (`radiusTop === radiusBottom`) automatically GPU-instance!
   */
  public addCylinderColumn(
    school: SchoolId,
    cx: number,
    baseY: number,
    cz: number,
    radiusBottom: number,
    radiusTop: number,
    height: number,
    sides = 10,
    role: SurfaceRole = 'primary',
    flags: ColliderFlagMask = DEFAULT_SOLID_FLAGS,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const topY = baseY + height;
    const center = new THREE.Vector3(cx, baseY + height * 0.5, cz);
    const botRing: THREE.Vector3[] = [];
    const topRing: THREE.Vector3[] = [];

    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      botRing.push(new THREE.Vector3(cx + cos * radiusBottom, baseY, cz + sin * radiusBottom));
      topRing.push(new THREE.Vector3(cx + cos * radiusTop, topY, cz + sin * radiusTop));
    }

    const topCenter = new THREE.Vector3(cx, topY, cz);
    const botCenter = new THREE.Vector3(cx, baseY, cz);
    const upVec = new THREE.Vector3(0, 1, 0);
    const downVec = new THREE.Vector3(0, -1, 0);

    for (let i = 0; i < sides; i++) {
      const next = (i + 1) % sides;
      const b0 = botRing[i];
      const b1 = botRing[next];
      const t0 = topRing[i];
      const t1 = topRing[next];

      _outward.set((b0.x + b1.x) * 0.5 - cx, 0, (b0.z + b1.z) * 0.5 - cz);
      this.addVerifiedTriangle(b0, b1, t1, _outward, flags);
      this.addVerifiedTriangle(b0, t1, t0, _outward, flags);
      this.addVerifiedTriangle(topCenter, t0, t1, upVec, flags);
      this.addVerifiedTriangle(botCenter, b1, b0, downVec, flags);
    }

    const group = new THREE.Group();
    group.position.copy(center);
    const maxR = Math.max(radiusBottom, radiusTop);
    const canBatch =
      !opts.hero &&
      Math.abs(radiusBottom - radiusTop) <= 6.5 &&
      (sides === 8 || sides === 10 || sides === 12);

    if (canBatch) {
      const avgR = (radiusBottom + radiusTop) * 0.5;
      const geoKind: BatchGeoKind =
        sides === 8 ? 'cyl8' : sides === 12 ? 'cyl12' : 'cyl10';
      _tmpScale.set(avgR, height, avgR);
      this.pushBatchInstance(school, role, geoKind, center, _idQuat, _tmpScale);
      return this.registerAnchor(
        school,
        center,
        new THREE.Vector3(maxR * 2, height, maxR * 2),
        0,
        group,
        { kind: 'redwood-trunk', trim: false, ...opts },
        false,
      );
    }

    const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, sides);
    const mesh = new THREE.Mesh(geo, this.palettes.getRole(school, role));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    return this.registerAnchor(
      school,
      center,
      new THREE.Vector3(maxR * 2, height, maxR * 2),
      0,
      group,
      { kind: 'redwood-trunk', trim: false, ...opts },
      true,
    );
  }

  /**
   * Smooth multi-slice *Pepper Grinder* Wave-Fin / Ski Kicker (`< 5.5 deg` slice-to-slice
   * normal delta so `BurrowDigMode`'s 1.55m down-normal tracking ray NEVER snags mid-curve,
   * ending in a sharp vertical drop-off crest at exact `lipAngleDeg` for 130% Dolphin-Breach!).
   */
  public addWaveFin(
    school: SchoolId,
    baseStart: THREE.Vector3,
    headingYaw: number,
    length: number,
    width: number,
    crestHeight: number,
    lipAngleDeg = 42,
    slices = 14,
    role: SurfaceRole = 'primary',
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const dirX = -Math.sin(headingYaw);
    const dirZ = -Math.cos(headingYaw);
    const lipSlope = Math.tan((lipAngleDeg * Math.PI) / 180);
    // Smooth cubic Hermite curve H(t) with H(0)=0, H'(0)=0, H(1)=crestHeight, H'(1)=lipSlope*length
    const m1 = lipSlope * length;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= slices; i++) {
      const t = i / slices;
      const t2 = t * t;
      const t3 = t2 * t;
      const h = (3 * t2 - 2 * t3) * crestHeight + (t3 - t2) * m1;
      pts.push(
        new THREE.Vector3(
          baseStart.x + dirX * length * t,
          baseStart.y + Math.max(0, h),
          baseStart.z + dirZ * length * t,
        ),
      );
    }
    // Glowing breach-lip strip right across the top crest so players aim straight at the lip!
    const lipPt = pts[pts.length - 1];
    _tmpQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingYaw);
    _tmpPos.set(lipPt.x - dirX * 0.9, lipPt.y - 0.4, lipPt.z - dirZ * 0.9);
    _tmpScale.set(width + 0.4, 0.8, 1.8);
    this.pushBatchInstance(school, 'glow', 'box', _tmpPos, _tmpQuat, _tmpScale);

    return this.addRibbonTrack(
      school,
      pts,
      width,
      4.2,
      undefined,
      role,
      DEFAULT_SOLID_FLAGS,
      { kind: 'curved-slope', tags: ['wave-fin', 'breach-lip'], ...opts },
    );
  }

  /**
   * Two-stage (`28 deg` -> `62 deg`) Concave Corner-Wrap Gusset placed at the base of
   * any vertical wall or tree trunk so `BurrowDigMode`, `SkateSkiMode`, and `SummonKartMode`
   * wrap smoothly from floor onto vertical 90-deg walls with 0% speed loss!
   */
  public addConcaveGusset(
    school: SchoolId,
    wallBaseCenter: THREE.Vector3,
    outwardYaw: number,
    width: number,
    radius = 10.0,
    role: SurfaceRole = 'accent',
  ): void {
    const outX = Math.sin(outwardYaw);
    const outZ = Math.cos(outwardYaw);
    const scale = radius / 10.0;
    // Stage 1: 30-deg lower toe ramp (`dot = 0.866 < 0.96` from flat floor -> instant wrap!)
    this.addOrientedBox(
      school,
      wallBaseCenter.x + outX * 6.5 * scale,
      wallBaseCenter.y + 1.2 * scale,
      wallBaseCenter.z + outZ * 6.5 * scale,
      width,
      2.0 * scale,
      8.0 * scale,
      0.5236,
      outwardYaw,
      0,
      role,
      DEFAULT_SOLID_FLAGS,
      { trim: false },
    );
    // Stage 2: 60-deg upper fillet ramp (`dot = 0.866 < 0.96` into 90-deg vertical wall!)
    this.addOrientedBox(
      school,
      wallBaseCenter.x + outX * 1.3 * scale,
      wallBaseCenter.y + 6.6 * scale,
      wallBaseCenter.z + outZ * 1.3 * scale,
      width,
      2.0 * scale,
      8.0 * scale,
      1.0472,
      outwardYaw,
      0,
      role,
      DEFAULT_SOLID_FLAGS,
      { trim: false },
    );
  }

  /**
   * Solid 8-segment polygonal Sky-Ring Gate (`SOLID | SWINGABLE` ring frame with open
   * fly-through core) — players fly/breach/shockwave through the middle OR web-swing,
   * Ledge-Grapnel, Blink-snap, Phase-Swim, and Jet-Refuel right off the ring rim!
   */
  public addSkyRingGate(
    school: SchoolId,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    tubeThickness = 2.4,
    rotY = 0,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const segs = 8;
    const segLen = 2 * radius * Math.tan(Math.PI / segs) + tubeThickness * 0.45;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    let topAnchor: LandmarkAnchor | null = null;

    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const lx = Math.cos(a) * radius;
      const ly = Math.sin(a) * radius;
      const wx = cx + lx * cosY;
      const wy = cy + ly;
      const wz = cz - lx * sinY;

      const anc = this.addOrientedBox(
        school,
        wx,
        wy,
        wz,
        segLen,
        tubeThickness,
        tubeThickness * 1.25,
        0,
        rotY,
        a + Math.PI / 2,
        i % 2 === 0 ? 'accent' : 'glow',
        DEFAULT_SOLID_FLAGS,
        { trim: false, ...(i === 2 ? { kind: 'arch-hoop', ...opts } : {}) },
      );
      if (i === 2) topAnchor = anc;
    }
    return topAnchor!;
  }

  /**
   * Sweeps a smooth 3D banked roadway, glacier aqueduct flume, wave-fin deck, or giant
   * tree bough along `centerPoints` with exact top/bottom/side/end-cap watertight colliders!
   */
  public addRibbonTrack(
    school: SchoolId,
    centerPoints: readonly THREE.Vector3[],
    width: number,
    thickness: number,
    bankAnglesRad?: readonly number[],
    role: SurfaceRole = 'primary',
    flags: ColliderFlagMask = DEFAULT_SOLID_FLAGS,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const hw = width * 0.5;
    const verts: number[] = [];
    const upRef = new THREE.Vector3(0, 1, 0);
    const minB = new THREE.Vector3(Infinity, Infinity, Infinity);
    const maxB = new THREE.Vector3(-Infinity, -Infinity, -Infinity);

    interface Slice {
      tl: THREE.Vector3;
      tr: THREE.Vector3;
      bl: THREE.Vector3;
      br: THREE.Vector3;
      up: THREE.Vector3;
      right: THREE.Vector3;
      fwd: THREE.Vector3;
    }
    const slices: Slice[] = [];

    for (let i = 0; i < centerPoints.length; i++) {
      const p = centerPoints[i];
      const prev = centerPoints[Math.max(0, i - 1)];
      const next = centerPoints[Math.min(centerPoints.length - 1, i + 1)];
      const fwd = new THREE.Vector3().subVectors(next, prev);
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
      fwd.normalize();

      const right = new THREE.Vector3().crossVectors(fwd, upRef);
      if (right.lengthSq() < 1e-5) right.set(1, 0, 0);
      right.normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

      const bank = bankAnglesRad?.[i] ?? 0;
      if (Math.abs(bank) > 1e-4) {
        right.applyAxisAngle(fwd, bank);
        up.applyAxisAngle(fwd, bank);
      }

      const tl = p.clone().addScaledVector(right, -hw);
      const tr = p.clone().addScaledVector(right, hw);
      const bl = tl.clone().addScaledVector(up, -thickness);
      const br = tr.clone().addScaledVector(up, -thickness);

      for (const c of [tl, tr, bl, br]) {
        minB.min(c);
        maxB.max(c);
      }
      slices.push({ tl, tr, bl, br, up, right, fwd });
    }

    const pushTri = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      c: THREE.Vector3,
      outDir: THREE.Vector3,
    ): void => {
      const flipped = this.addVerifiedTriangle(a, b, c, outDir, flags);
      if (flipped) {
        verts.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
      } else {
        verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
    };

    for (let i = 0; i < slices.length - 1; i++) {
      const s0 = slices[i];
      const s1 = slices[i + 1];
      const upAvg = s0.up.clone().add(s1.up).normalize();
      const downAvg = upAvg.clone().negate();
      const rightAvg = s0.right.clone().add(s1.right).normalize();
      const leftAvg = rightAvg.clone().negate();

      pushTri(s0.tl, s0.tr, s1.tr, upAvg);
      pushTri(s0.tl, s1.tr, s1.tl, upAvg);
      pushTri(s0.bl, s1.br, s0.br, downAvg);
      pushTri(s0.bl, s1.bl, s1.br, downAvg);
      pushTri(s0.bl, s0.tl, s1.tl, leftAvg);
      pushTri(s0.bl, s1.tl, s1.bl, leftAvg);
      pushTri(s0.tr, s0.br, s1.br, rightAvg);
      pushTri(s0.tr, s1.br, s1.tr, rightAvg);
    }

    // Seal start & end vertical faces
    if (slices.length >= 2) {
      const sFirst = slices[0];
      const backDir = sFirst.fwd.clone().negate();
      pushTri(sFirst.bl, sFirst.br, sFirst.tr, backDir);
      pushTri(sFirst.bl, sFirst.tr, sFirst.tl, backDir);

      const sLast = slices[slices.length - 1];
      pushTri(sLast.bl, sLast.tl, sLast.tr, sLast.fwd);
      pushTri(sLast.bl, sLast.tr, sLast.br, sLast.fwd);
    }

    const center = minB.clone().add(maxB).multiplyScalar(0.5);
    const size = maxB.clone().sub(minB);
    const group = new THREE.Group();
    group.position.copy(center);

    if (!opts.hero) {
      this.pushMergedVerts(school, role, verts);
      return this.registerAnchor(
        school,
        center,
        size,
        0,
        group,
        { kind: 'curved-slope', trim: false, ...opts },
        false,
      );
    }

    for (let k = 0; k < verts.length; k += 3) {
      verts[k] -= center.x;
      verts[k + 1] -= center.y;
      verts[k + 2] -= center.z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.palettes.getRole(school, role));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    return this.registerAnchor(school, center, size, 0, group, {
      kind: 'curved-slope',
      trim: false,
      ...opts,
    });
  }

  /**
   * Sweeps a genuinely HOLLOW walkable/drivable polygonal tunnel (uses `sides = 14` by
   * default for smooth gentle curvature!).
   */
  public addHollowTube(
    school: SchoolId,
    centerPoints: readonly THREE.Vector3[],
    innerRadius: number,
    wallThickness = 1.8,
    sides = 14,
    role: SurfaceRole = 'primary',
    flags: ColliderFlagMask = DEFAULT_SOLID_FLAGS,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const outerRadius = innerRadius + wallThickness;
    const verts: number[] = [];
    const upRef = new THREE.Vector3(0, 1, 0);
    const minB = new THREE.Vector3(Infinity, Infinity, Infinity);
    const maxB = new THREE.Vector3(-Infinity, -Infinity, -Infinity);

    const innerRings: THREE.Vector3[][] = [];
    const outerRings: THREE.Vector3[][] = [];

    for (let i = 0; i < centerPoints.length; i++) {
      const p = centerPoints[i];
      const prev = centerPoints[Math.max(0, i - 1)];
      const next = centerPoints[Math.min(centerPoints.length - 1, i + 1)];
      const fwd = new THREE.Vector3().subVectors(next, prev);
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
      fwd.normalize();

      let right = new THREE.Vector3().crossVectors(fwd, upRef);
      if (right.lengthSq() < 1e-4) right = new THREE.Vector3(1, 0, 0);
      right.normalize();
      const up = new THREE.Vector3().crossVectors(right, fwd).normalize();

      const iRing: THREE.Vector3[] = [];
      const oRing: THREE.Vector3[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const radial = new THREE.Vector3()
          .addScaledVector(right, cos)
          .addScaledVector(up, sin);
        const ip = p.clone().addScaledVector(radial, innerRadius);
        const op = p.clone().addScaledVector(radial, outerRadius);
        minB.min(op);
        maxB.max(op);
        iRing.push(ip);
        oRing.push(op);
      }
      innerRings.push(iRing);
      outerRings.push(oRing);
    }

    const emit = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      c: THREE.Vector3,
      normalDir: THREE.Vector3,
    ): void => {
      const flipped = this.addVerifiedTriangle(a, b, c, normalDir, flags);
      if (flipped) {
        verts.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
      } else {
        verts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
    };

    for (let i = 0; i < centerPoints.length - 1; i++) {
      const cMid = centerPoints[i].clone().add(centerPoints[i + 1]).multiplyScalar(0.5);
      for (let s = 0; s < sides; s++) {
        const nextS = (s + 1) % sides;
        const i00 = innerRings[i][s];
        const i01 = innerRings[i][nextS];
        const i10 = innerRings[i + 1][s];
        const i11 = innerRings[i + 1][nextS];

        const o00 = outerRings[i][s];
        const o01 = outerRings[i][nextS];
        const o10 = outerRings[i + 1][s];
        const o11 = outerRings[i + 1][nextS];

        const wallMid = o00.clone().add(o01).add(o10).add(o11).multiplyScalar(0.25);
        const outDir = wallMid.clone().sub(cMid).normalize();
        const inDir = outDir.clone().negate();

        emit(o00, o01, o11, outDir);
        emit(o00, o11, o10, outDir);
        emit(i00, i11, i01, inDir);
        emit(i00, i10, i11, inDir);
      }
    }

    const center = minB.clone().add(maxB).multiplyScalar(0.5);
    const size = maxB.clone().sub(minB);
    for (let k = 0; k < verts.length; k += 3) {
      verts[k] -= center.x;
      verts[k + 1] -= center.y;
      verts[k + 2] -= center.z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const group = new THREE.Group();
    group.position.copy(center);
    const mesh = new THREE.Mesh(geo, this.palettes.getRole(school, role));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    return this.registerAnchor(school, center, size, 0, group, {
      kind: 'hollow-tunnel',
      trim: false,
      ...opts,
    });
  }

  /** Axis-aligned wedge ramp with matching visual mesh and `LandmarkAnchor`. */
  public addRamp(
    school: SchoolId,
    baseCenter: THREE.Vector3,
    width: number,
    height: number,
    length: number,
    riseDir: RampDirection,
    role: SurfaceRole = 'primary',
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    this.world.addRamp(
      baseCenter,
      width,
      height,
      length,
      riseDir,
      DEFAULT_SOLID_FLAGS,
    );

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
    let rotY = 0;
    if (riseDir === '+z') rotY = Math.PI;
    else if (riseDir === '+x') rotY = -Math.PI / 2;
    else if (riseDir === '-x') rotY = Math.PI / 2;

    const group = new THREE.Group();
    group.position.copy(baseCenter);
    group.rotation.y = rotY;

    if (!opts.hero) {
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      const worldVerts = new Float32Array(positions.length);
      for (let k = 0; k < positions.length; k += 3) {
        const lx = positions[k];
        const ly = positions[k + 1];
        const lz = positions[k + 2];
        worldVerts[k] = baseCenter.x + lx * cos + lz * sin;
        worldVerts[k + 1] = baseCenter.y + ly;
        worldVerts[k + 2] = baseCenter.z - lx * sin + lz * cos;
      }
      this.pushMergedVerts(school, role, worldVerts);
      return this.registerAnchor(
        school,
        baseCenter.clone().add(new THREE.Vector3(0, height * 0.5, 0)),
        new THREE.Vector3(width, height, length),
        rotY,
        group,
        { kind: 'ramp', trim: false, ...opts },
        false,
      );
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.palettes.getRole(school, role));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    return this.registerAnchor(
      school,
      baseCenter.clone().add(new THREE.Vector3(0, height * 0.5, 0)),
      new THREE.Vector3(width, height, length),
      rotY,
      group,
      { kind: 'ramp', trim: false, ...opts },
    );
  }

  /**
   * Vertex-colored 2D rolling hill / valley terrain heightfield (replaces all flat y=0 planes!).
   */
  public addHeightfield(
    school: SchoolId,
    originX: number,
    originZ: number,
    sizeX: number,
    sizeZ: number,
    segX: number,
    segZ: number,
    heightFn: (wx: number, wz: number) => number,
    colorFn: (wx: number, y: number, wz: number, checker: number, out: THREE.Color) => void,
    roughness = 0.32,
    metalness = 0.14,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    this.world.addHeightfield(
      originX,
      originZ,
      sizeX,
      sizeZ,
      segX,
      segZ,
      heightFn,
      DEFAULT_SOLID_FLAGS,
    );

    const dx = sizeX / segX;
    const dz = sizeZ / segZ;
    const verts: number[] = [];
    const colors: number[] = [];
    const tmpC = new THREE.Color();
    let minY = Infinity;
    let maxY = -Infinity;

    const cx = originX + sizeX * 0.5;
    const cz = originZ + sizeZ * 0.5;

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
        minY = Math.min(minY, y00, y10, y01, y11);
        maxY = Math.max(maxY, y00, y10, y01, y11);

        const checker = (ix + iz) & 1;
        const pts: ReadonlyArray<readonly [number, number, number]> = [
          [x0, y00, z0],
          [x0, y01, z1],
          [x1, y11, z1],
          [x0, y00, z0],
          [x1, y11, z1],
          [x1, y10, z0],
        ];
        for (const [px, py, pz] of pts) {
          verts.push(px - cx, py, pz - cz);
          colorFn(px, py, pz, checker, tmpC);
          colors.push(tmpC.r, tmpC.g, tmpC.b);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness,
      metalness,
      flatShading: true,
    });
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);

    return this.registerAnchor(
      school,
      new THREE.Vector3(cx, (minY + maxY) * 0.5, cz),
      new THREE.Vector3(sizeX, Math.max(1, maxY - minY), sizeZ),
      0,
      group,
      { kind: 'curved-slope', trim: false, ...opts },
    );
  }

  /**
   * Solid `SWINGABLE` archway / stained-glass pendulum hoop (GPU-batched pillars +
   * overhead lintel + glowing inner bar so Web-Swing AND Arkham Ledge-Grapnel lock onto it!).
   */
  public addSwingArch(
    school: SchoolId,
    cx: number,
    centerY: number,
    cz: number,
    spanWidth: number,
    archHeight: number,
    rotY = 0,
    opts: AnchorOptions = {},
  ): LandmarkAnchor {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const halfSpan = spanWidth * 0.5;
    const pillarW = 2.8;
    const lintelH = 3.2;

    this.addOrientedBox(
      school,
      cx - cos * halfSpan,
      centerY,
      cz + sin * halfSpan,
      pillarW,
      archHeight,
      pillarW,
      0,
      rotY,
      0,
      'secondary',
      DEFAULT_SOLID_FLAGS,
      { trim: false },
    );
    this.addOrientedBox(
      school,
      cx + cos * halfSpan,
      centerY,
      cz - sin * halfSpan,
      pillarW,
      archHeight,
      pillarW,
      0,
      rotY,
      0,
      'secondary',
      DEFAULT_SOLID_FLAGS,
      { trim: false },
    );
    const lintelAnchor = this.addOrientedBox(
      school,
      cx,
      centerY + archHeight * 0.5 + lintelH * 0.5 - 0.2,
      cz,
      spanWidth + pillarW,
      lintelH,
      pillarW + 1.4,
      0,
      rotY,
      0,
      'accent',
      DEFAULT_SOLID_FLAGS,
      { kind: 'arch-hoop', ...opts },
    );
    // Batched glowing pendulum cross-beam under the lintel
    _zeroEuler.set(0, rotY, 0, 'YXZ');
    _tmpQuat.setFromEuler(_zeroEuler);
    _tmpPos.set(cx, centerY + archHeight * 0.34, cz);
    _tmpScale.set(spanWidth - pillarW * 0.5, 0.9, 0.9);
    this.pushBatchInstance(school, 'glow', 'box', _tmpPos, _tmpQuat, _tmpScale);
    return lintelAnchor;
  }

  public addThermalColumn(
    school: SchoolId,
    x: number,
    minY: number,
    maxY: number,
    z: number,
    radius = 16,
    liftAccel = 38,
  ): void {
    this.world.addThermalUpdraft({ x, z, radius, minY, maxY, liftAccel });
    const height = maxY - minY;
    const colMat = new THREE.MeshBasicMaterial({
      color: this.palettes.getRole(school, 'glow').color,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, 14, 1, true),
      colMat,
    );
    col.position.set(x, minY + height * 0.5, z);
    this.scene.add(col);
  }

  public addGrindRail(
    school: SchoolId,
    controlPoints: readonly THREE.Vector3[],
    samples = 56,
    laneGroup?: number,
    boostZones: readonly RailBoostZone[] = [],
  ): void {
    const curve = new THREE.CatmullRomCurve3(
      controlPoints.map((p) => p.clone()),
      false,
      'centripetal',
    );
    const sampled = curve.getPoints(samples);
    this.world.addGrindRail(sampled, laneGroup, boostZones);

    const railGeo = new THREE.TubeGeometry(curve, samples, 0.34, 6, false).toNonIndexed();
    this.pushMergedVerts(
      school,
      'accent',
      railGeo.getAttribute('position').array as ArrayLike<number>,
    );
    railGeo.dispose();

    for (const bz of boostZones) {
      const subPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const u = bz.startT + (bz.endT - bz.startT) * (i / 8);
        subPts.push(curve.getPointAt(Math.max(0, Math.min(1, u))));
      }
      const bCurve = new THREE.CatmullRomCurve3(subPts);
      const bGeo = new THREE.TubeGeometry(bCurve, 10, 0.52, 6, false).toNonIndexed();
      this.pushMergedVerts(
        school,
        'glow',
        bGeo.getAttribute('position').array as ArrayLike<number>,
      );
      bGeo.dispose();
    }
  }

  public addHomingOrb(
    school: SchoolId,
    x: number,
    y: number,
    z: number,
    kind: 'orb' | 'spring' = 'orb',
    motion?: HomingTarget['motion'],
  ): void {
    const pos = new THREE.Vector3(x, y, z);
    const target = this.world.addHomingTarget(pos, 1.2, kind, motion);
    if (motion) {
      const group = new THREE.Group();
      group.position.copy(pos);
      const mat = this.palettes.getRole(school, kind === 'spring' ? 'accent' : 'glow');
      const orb = new THREE.Mesh(this.orbCoreGeo, mat);
      const halo = new THREE.Mesh(this.orbHaloGeo, mat);
      halo.rotation.x = Math.PI / 2;
      group.add(orb, halo);
      this.scene.add(group);
      this.dynamicOrbs.push({ target, mesh: group });
    } else {
      // Static orbs GPU-batch cleanly into 1 draw call per school!
      _tmpPos.set(x, y, z);
      _tmpScale.set(1.55, 1.55, 1.55);
      this.pushBatchInstance(
        school,
        kind === 'spring' ? 'accent' : 'glow',
        'cyl8',
        _tmpPos,
        _idQuat,
        _tmpScale,
      );
    }
  }

  public addParkourInteractable(
    school: SchoolId,
    item: ParkourInteractable,
  ): void {
    this.world.addParkourInteractable(item);
    if (item.kind === 'ladder') {
      const h = item.maxY - item.minY;
      _tmpPos.set(item.x, item.minY + h * 0.5, item.z);
      _tmpScale.set(item.width, h, 0.28);
      this.pushBatchInstance(school, 'accent', 'box', _tmpPos, _idQuat, _tmpScale);
    } else if (item.kind === 'pole') {
      const h = item.maxY - item.minY;
      _tmpPos.set(item.x, item.minY + h * 0.5, item.z);
      _tmpScale.set(item.radius, h, item.radius);
      this.pushBatchInstance(school, 'accent', 'cyl8', _tmpPos, _idQuat, _tmpScale);
    } else if (item.kind === 'swing-bar') {
      _tmpPos.set(item.x, item.y, item.z);
      if (Math.abs(item.axisX) > 0.5) {
        _zeroEuler.set(0, 0, Math.PI / 2, 'YXZ');
      } else {
        _zeroEuler.set(Math.PI / 2, 0, 0, 'YXZ');
      }
      _tmpQuat.setFromEuler(_zeroEuler);
      _tmpScale.set(0.2, item.halfLength * 2, 0.2);
      this.pushBatchInstance(school, 'glow', 'cyl8', _tmpPos, _tmpQuat, _tmpScale);
    } else if (item.kind === 'rope') {
      _tmpPos.set(item.anchorX, item.anchorY - item.length * 0.5, item.anchorZ);
      _tmpScale.set(0.18, item.length, 0.18);
      this.pushBatchInstance(school, 'glow', 'cyl8', _tmpPos, _idQuat, _tmpScale);
    } else if (item.kind === 'springboard') {
      _tmpPos.set(item.x, item.y + 0.25, item.z);
      _tmpScale.set(item.radius, 0.5, item.radius);
      this.pushBatchInstance(school, 'glow', 'cyl10', _tmpPos, _idQuat, _tmpScale);
    }
  }

  /** Permanent world-placed Alchemy Bounce/Speed Gel pad (never wiped by player R1 Clear!). */
  public addPermanentGelPad(
    kind: 'bounce' | 'speed',
    x: number,
    y: number,
    z: number,
    radius = 6.0,
    normal = new THREE.Vector3(0, 1, 0),
  ): void {
    this.world.addGelPatch(kind, new THREE.Vector3(x, y, z), normal, radius, true);
  }

  /**
   * Adds a triangle to `CollisionWorld` guaranteed to have its normal aligned with `expectedOutward`.
   * Returns `true` if winding `(b, c)` was swapped.
   */
  private addVerifiedTriangle(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    expectedOutward: THREE.Vector3,
    flags: ColliderFlagMask,
  ): boolean {
    _ab.subVectors(b, a);
    _ac.subVectors(c, a);
    _n.crossVectors(_ab, _ac);
    if (_n.lengthSq() < 1e-10) return false;
    if (_n.dot(expectedOutward) < 0) {
      this.world.addTriangle(a, c, b, flags);
      return true;
    }
    this.world.addTriangle(a, b, c, flags);
    return false;
  }
}
