import * as THREE from 'three';
import {
  type BoxCollider,
  type CapsuleResult,
  type Collider,
  type ColliderFlagMask,
  ColliderFlags,
  type RaycastHit,
  type TriangleCollider,
  closestPointOnTriangle,
  intersectRayAABB,
  intersectRayTriangle,
} from './Collider';

export type RampDirection = '+x' | '-x' | '+z' | '-z';

export interface ThermalUpdraft {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly minY: number;
  readonly maxY: number;
  readonly liftAccel: number;
}

export interface RailBoostZone {
  /** Normalized start/end along rail length (0..1). */
  readonly startT: number;
  readonly endT: number;
  readonly boostAdd: number;
}

export interface GrindRail {
  readonly id: number;
  readonly points: readonly THREE.Vector3[];
  /** Cumulative arc lengths at each polyline vertex (points.length entries). */
  readonly cumLengths: readonly number[];
  readonly totalLength: number;
  /** Optional group ID linking parallel rails for quick side rail-switching. */
  readonly laneGroup?: number;
  /** Glowing high-speed boost strips on this rail lane. */
  readonly boostZones: readonly RailBoostZone[];
}

export interface RailSample {
  readonly position: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  distanceAlong: number;
  distSq: number;
}

export interface HomingTarget {
  readonly id: number;
  readonly position: THREE.Vector3;
  readonly basePosition: THREE.Vector3;
  readonly radius: number;
  readonly kind: 'orb' | 'spring';
  /** Optional smooth sinusoidal/orbital patrol motion for moving targets. */
  readonly motion?: {
    readonly ampX: number;
    readonly ampY: number;
    readonly ampZ: number;
    readonly freq: number;
    readonly phase: number;
  };
}

export interface GelPatch {
  readonly id: number;
  readonly kind: 'bounce' | 'speed';
  readonly position: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly radius: number;
  readonly permanent?: boolean;
}

export interface BurrowVolume {
  readonly id: number;
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
}

export type ParkourInteractable =
  | {
      readonly kind: 'ladder';
      readonly id: number;
      readonly x: number;
      readonly z: number;
      readonly minY: number;
      readonly maxY: number;
      readonly normalX: number;
      readonly normalZ: number;
      readonly width: number;
    }
  | {
      readonly kind: 'pole';
      readonly id: number;
      readonly x: number;
      readonly z: number;
      readonly minY: number;
      readonly maxY: number;
      readonly radius: number;
    }
  | {
      readonly kind: 'swing-bar';
      readonly id: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      /** Unit axis along the bar (e.g. (0,0,1) for a bar running along Z so you swing along X). */
      readonly axisX: number;
      readonly axisZ: number;
      readonly halfLength: number;
    }
  | {
      readonly kind: 'rope';
      readonly id: number;
      readonly anchorX: number;
      readonly anchorY: number;
      readonly anchorZ: number;
      readonly length: number;
    }
  | {
      readonly kind: 'springboard';
      readonly id: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radius: number;
      readonly launchX: number;
      readonly launchY: number;
      readonly launchZ: number;
    };

/**
 * Custom lightweight 3D collision & spatial query world.
 * Uses a 2D XZ spatial hash grid for fast, zero-dependency static geometry queries
 * (boxes + triangles/ramps), capsule depenetration, and raycasts.
 */
export class CollisionWorld {
  private readonly cellSize: number;
  private readonly grid = new Map<string, Collider[]>();
  private readonly colliders: Collider[] = [];
  private readonly thermals: ThermalUpdraft[] = [];
  private readonly parkourInteractables: ParkourInteractable[] = [];
  private readonly grindRails: GrindRail[] = [];
  private readonly homingTargets: HomingTarget[] = [];
  private readonly gelPatches: GelPatch[] = [];
  private readonly burrowVolumes: BurrowVolume[] = [];
  public gelVersion = 0;
  private nextId = 1;

  // Scratch state for zero-GC hot paths
  private readonly visited = new Set<number>();
  private readonly candidates: Collider[] = [];
  private readonly _p0 = new THREE.Vector3();
  private readonly _p1 = new THREE.Vector3();
  private readonly _pMid = new THREE.Vector3();
  private readonly _closest = new THREE.Vector3();
  private readonly _delta = new THREE.Vector3();
  private readonly _normal = new THREE.Vector3();
  private readonly _rayEnd = new THREE.Vector3();
  private readonly _min = new THREE.Vector3();
  private readonly _max = new THREE.Vector3();
  private readonly _stepStart = new THREE.Vector3();
  private readonly _stepDelta = new THREE.Vector3();
  private readonly _stepTarget = new THREE.Vector3();
  private readonly _defaultUp = new THREE.Vector3(0, 1, 0);

  /** Minimum normal.y to classify a surface as walkable/skatable ground (~51 deg). */
  public readonly groundNormalMinY = 0.62;

  constructor(cellSize = 16) {
    this.cellSize = cellSize;
  }

  public addBox(
    min: THREE.Vector3,
    max: THREE.Vector3,
    flags: ColliderFlagMask = ColliderFlags.SOLID,
  ): BoxCollider {
    const collider: BoxCollider = {
      kind: 'box',
      id: this.nextId++,
      flags,
      min: min.clone(),
      max: max.clone(),
    };
    this.insertCollider(collider);
    return collider;
  }

  public addBoxCenterSize(
    center: THREE.Vector3,
    size: THREE.Vector3,
    flags: ColliderFlagMask = ColliderFlags.SOLID,
  ): BoxCollider {
    const half = size.clone().multiplyScalar(0.5);
    return this.addBox(center.clone().sub(half), center.clone().add(half), flags);
  }

  public addTriangle(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    flags: ColliderFlagMask = ColliderFlags.SOLID,
  ): TriangleCollider {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    const normal = new THREE.Vector3().crossVectors(ab, ac).normalize();

    const min = new THREE.Vector3(
      Math.min(a.x, b.x, c.x),
      Math.min(a.y, b.y, c.y),
      Math.min(a.z, b.z, c.z),
    );
    const max = new THREE.Vector3(
      Math.max(a.x, b.x, c.x),
      Math.max(a.y, b.y, c.y),
      Math.max(a.z, b.z, c.z),
    );

    const collider: TriangleCollider = {
      kind: 'triangle',
      id: this.nextId++,
      flags,
      a: a.clone(),
      b: b.clone(),
      c: c.clone(),
      normal,
      min,
      max,
    };
    this.insertCollider(collider);
    return collider;
  }

  /**
   * Adds a solid wedge/ramp collider whose sloped face rises toward `riseDir`.
   * Emits exact sloped top triangles plus back/side walls so both skating and
   * side collisions are watertight.
   */
  public addRamp(
    baseCenter: THREE.Vector3,
    width: number,
    height: number,
    length: number,
    riseDir: RampDirection,
    flags: ColliderFlagMask = ColliderFlags.SOLID | ColliderFlags.SKATABLE,
  ): void {
    const hw = width * 0.5;
    const hl = length * 0.5;
    const y0 = baseCenter.y;
    const y1 = baseCenter.y + height;

    // Build in local space where ramp rises toward -Z, then rotate by riseDir
    let rotY = 0;
    if (riseDir === '+z') rotY = Math.PI;
    else if (riseDir === '+x') rotY = -Math.PI / 2;
    else if (riseDir === '-x') rotY = Math.PI / 2;

    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const toWorld = (lx: number, ly: number, lz: number): THREE.Vector3 =>
      new THREE.Vector3(
        baseCenter.x + lx * cos + lz * sin,
        ly,
        baseCenter.z - lx * sin + lz * cos,
      );

    // Low edge at +hl, high edge at -hl
    const fl = toWorld(-hw, y0, hl);
    const fr = toWorld(hw, y0, hl);
    const bl = toWorld(-hw, y0, -hl);
    const br = toWorld(hw, y0, -hl);
    const tl = toWorld(-hw, y1, -hl);
    const tr = toWorld(hw, y1, -hl);

    // Sloped deck (normals pointing upward/outward)
    this.addTriangle(fl, fr, tr, flags);
    this.addTriangle(fl, tr, tl, flags);

    // Back vertical face
    this.addTriangle(br, bl, tl, flags);
    this.addTriangle(br, tl, tr, flags);

    // Left and right triangular side walls
    this.addTriangle(bl, fl, tl, flags);
    this.addTriangle(fr, br, tr, flags);
  }

  /**
   * Adds a smooth, watertight curved hill/valley/jump surface extruded along `width`
   * from an ordered list of 2D profile points `[z, y]` centered at `centerX`.
   * Points should be ordered from low Z to high Z (or high Z to low Z — normals always point +Y).
   */
  public addCurvedHill(
    centerX: number,
    width: number,
    profileZY: ReadonlyArray<readonly [number, number]>,
    flags: ColliderFlagMask = ColliderFlags.SOLID | ColliderFlags.SKATABLE,
  ): void {
    if (profileZY.length < 2) return;
    const hw = width * 0.5;
    const xL = centerX - hw;
    const xR = centerX + hw;

    for (let i = 0; i < profileZY.length - 1; i++) {
      const [z0, y0] = profileZY[i];
      const [z1, y1] = profileZY[i + 1];

      // Ensure winding always produces an upward (+Y) normal regardless of profile order
      const goingNegZ = z1 < z0;
      const p0L = new THREE.Vector3(xL, y0, z0);
      const p0R = new THREE.Vector3(xR, y0, z0);
      const p1L = new THREE.Vector3(xL, y1, z1);
      const p1R = new THREE.Vector3(xR, y1, z1);

      if (goingNegZ) {
        this.addTriangle(p0L, p0R, p1R, flags);
        this.addTriangle(p0L, p1R, p1L, flags);
      } else {
        this.addTriangle(p0R, p0L, p1L, flags);
        this.addTriangle(p0R, p1L, p1R, flags);
      }

      // Side skirts down to y=0 so players can't clip underneath the hill from the sides
      const b0L = new THREE.Vector3(xL, 0, z0);
      const b1L = new THREE.Vector3(xL, 0, z1);
      const b0R = new THREE.Vector3(xR, 0, z0);
      const b1R = new THREE.Vector3(xR, 0, z1);
      if (y0 > 0.01 || y1 > 0.01) {
        if (goingNegZ) {
          this.addTriangle(b1L, b0L, p0L, flags);
          this.addTriangle(b1L, p0L, p1L, flags);
          this.addTriangle(b0R, b1R, p1R, flags);
          this.addTriangle(b0R, p1R, p0R, flags);
        } else {
          this.addTriangle(b0L, b1L, p1L, flags);
          this.addTriangle(b0L, p1L, p0L, flags);
          this.addTriangle(b1R, b0R, p0R, flags);
          this.addTriangle(b1R, p0R, p1R, flags);
        }
      }
    }
  }

  /**
   * Adds a smooth 2D rolling hill heightfield (Tribes-style hills & valleys)
   * with exact upward-facing triangles covering [originX..originX+sizeX] x [originZ..originZ+sizeZ].
   */
  public addHeightfield(
    originX: number,
    originZ: number,
    sizeX: number,
    sizeZ: number,
    segX: number,
    segZ: number,
    heightFn: (worldX: number, worldZ: number) => number,
    flags: ColliderFlagMask = ColliderFlags.SOLID | ColliderFlags.SKATABLE,
  ): void {
    const dx = sizeX / segX;
    const dz = sizeZ / segZ;

    const grid: THREE.Vector3[][] = [];
    for (let iz = 0; iz <= segZ; iz++) {
      const row: THREE.Vector3[] = [];
      const wz = originZ + iz * dz;
      for (let ix = 0; ix <= segX; ix++) {
        const wx = originX + ix * dx;
        row.push(new THREE.Vector3(wx, heightFn(wx, wz), wz));
      }
      grid.push(row);
    }

    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const p00 = grid[iz][ix];
        const p10 = grid[iz][ix + 1];
        const p01 = grid[iz + 1][ix];
        const p11 = grid[iz + 1][ix + 1];
        // Winding yields +Y upward normals
        this.addTriangle(p00, p01, p11, flags);
        this.addTriangle(p00, p11, p10, flags);
      }
    }
  }

  public getAllColliders(): readonly Collider[] {
    return this.colliders;
  }

  public addThermalUpdraft(thermal: ThermalUpdraft): void {
    this.thermals.push(thermal);
  }

  public addParkourInteractable(item: ParkourInteractable): void {
    this.parkourInteractables.push(item);
  }

  public getParkourInteractables(): readonly ParkourInteractable[] {
    return this.parkourInteractables;
  }

  public addGrindRail(
    rawPoints: readonly THREE.Vector3[],
    laneGroup?: number,
    boostZones: readonly RailBoostZone[] = [],
  ): GrindRail {
    const points = rawPoints.map((p) => p.clone());
    const cumLengths: number[] = [0];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += points[i - 1].distanceTo(points[i]);
      cumLengths.push(total);
    }
    const rail: GrindRail = {
      id: this.nextId++,
      points,
      cumLengths,
      totalLength: total,
      laneGroup,
      boostZones,
    };
    this.grindRails.push(rail);
    return rail;
  }

  public getGrindRails(): readonly GrindRail[] {
    return this.grindRails;
  }

  /** Samples position & unit forward tangent along `rail` at arc distance `s`. */
  public sampleRailAtDistance(
    rail: GrindRail,
    s: number,
    outPos: THREE.Vector3,
    outTan: THREE.Vector3,
  ): void {
    const clamped = Math.max(0, Math.min(rail.totalLength, s));
    const pts = rail.points;
    const lens = rail.cumLengths;
    let seg = 0;
    for (let i = 0; i < lens.length - 1; i++) {
      if (clamped <= lens[i + 1] || i === lens.length - 2) {
        seg = i;
        break;
      }
    }
    const segLen = Math.max(1e-5, lens[seg + 1] - lens[seg]);
    const t = Math.max(0, Math.min(1, (clamped - lens[seg]) / segLen));
    outPos.lerpVectors(pts[seg], pts[seg + 1], t);
    outTan.subVectors(pts[seg + 1], pts[seg]).normalize();
  }

  /** Finds the closest point on `rail` to `pos`, writing position, tangent, arc distance, and distSq. */
  public closestPointOnRail(
    rail: GrindRail,
    pos: THREE.Vector3,
    out: RailSample,
  ): RailSample {
    let bestDistSq = Infinity;
    let bestS = 0;
    let bestSeg = 0;
    let bestT = 0;
    const pts = rail.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + aby * aby + abz * abz;
      if (abLenSq < 1e-6) continue;
      let t =
        ((pos.x - a.x) * abx + (pos.y - a.y) * aby + (pos.z - a.z) * abz) /
        abLenSq;
      t = Math.max(0, Math.min(1, t));
      const cx = a.x + abx * t;
      const cy = a.y + aby * t;
      const cz = a.z + abz * t;
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const dz = pos.z - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSeg = i;
        bestT = t;
        bestS =
          rail.cumLengths[i] +
          (rail.cumLengths[i + 1] - rail.cumLengths[i]) * t;
      }
    }
    out.position.lerpVectors(pts[bestSeg], pts[bestSeg + 1], bestT);
    out.tangent.subVectors(pts[bestSeg + 1], pts[bestSeg]).normalize();
    out.distanceAlong = bestS;
    out.distSq = bestDistSq;
    return out;
  }

  public addHomingTarget(
    position: THREE.Vector3,
    radius = 0.75,
    kind: 'orb' | 'spring' = 'orb',
    motion?: HomingTarget['motion'],
  ): HomingTarget {
    const target: HomingTarget = {
      id: this.nextId++,
      position: position.clone(),
      basePosition: position.clone(),
      radius,
      kind,
      motion,
    };
    this.homingTargets.push(target);
    return target;
  }

  public getHomingTargets(): readonly HomingTarget[] {
    return this.homingTargets;
  }

  public addGelPatch(
    kind: 'bounce' | 'speed',
    position: THREE.Vector3,
    normal: THREE.Vector3,
    radius = 4.2,
    permanent = false,
  ): GelPatch {
    if (!permanent) {
      let tempCount = 0;
      let firstTempIdx = -1;
      for (let i = 0; i < this.gelPatches.length; i++) {
        if (!this.gelPatches[i].permanent) {
          tempCount++;
          if (firstTempIdx === -1) firstTempIdx = i;
        }
      }
      if (tempCount >= 32 && firstTempIdx !== -1) {
        this.gelPatches.splice(firstTempIdx, 1);
      }
    }
    const patch: GelPatch = {
      id: this.nextId++,
      kind,
      position: position.clone(),
      normal: normal.clone().normalize(),
      radius,
      permanent,
    };
    this.gelPatches.push(patch);
    this.gelVersion++;
    return patch;
  }

  public clearGelPatches(): void {
    for (let i = this.gelPatches.length - 1; i >= 0; i--) {
      if (!this.gelPatches[i].permanent) {
        this.gelPatches.splice(i, 1);
      }
    }
    this.gelVersion++;
  }

  public getGelPatches(): readonly GelPatch[] {
    return this.gelPatches;
  }

  public addBurrowVolume(min: THREE.Vector3, max: THREE.Vector3): BurrowVolume {
    const vol: BurrowVolume = {
      id: this.nextId++,
      min: min.clone(),
      max: max.clone(),
    };
    this.burrowVolumes.push(vol);
    return vol;
  }

  /** Returns true if `pos` is inside any drillable Terracotta earth volume (or below y = 0.25 ground). */
  public isInsideBurrowable(pos: THREE.Vector3, pad = 0): boolean {
    if (pos.y <= 0.25 + pad && pos.y >= -18.0) {
      return true;
    }
    for (let i = 0; i < this.burrowVolumes.length; i++) {
      const v = this.burrowVolumes[i];
      if (
        pos.x >= v.min.x - pad &&
        pos.x <= v.max.x + pad &&
        pos.y >= v.min.y - pad &&
        pos.y <= v.max.y + pad &&
        pos.z >= v.min.z - pad &&
        pos.z <= v.max.z + pad
      ) {
        return true;
      }
    }
    return false;
  }

  /** Advances all moving homing targets cleanly at the fixed physics clock. */
  public updateDynamicTargets(elapsedSec: number): void {
    for (let i = 0; i < this.homingTargets.length; i++) {
      const t = this.homingTargets[i];
      if (!t.motion) continue;
      const angle = elapsedSec * t.motion.freq + t.motion.phase;
      t.position.set(
        t.basePosition.x + Math.sin(angle) * t.motion.ampX,
        t.basePosition.y + Math.sin(angle * 1.5) * t.motion.ampY,
        t.basePosition.z + Math.cos(angle) * t.motion.ampZ,
      );
    }
  }

  /** Returns the total upward lift acceleration (m/s^2) at `pos` from any overlapping thermal column. */
  public sampleThermalLift(pos: THREE.Vector3): number {
    let lift = 0;
    for (let i = 0; i < this.thermals.length; i++) {
      const t = this.thermals[i];
      if (pos.y < t.minY || pos.y > t.maxY) continue;
      const dx = pos.x - t.x;
      const dz = pos.z - t.z;
      if (dx * dx + dz * dz <= t.radius * t.radius) {
        lift = Math.max(lift, t.liftAccel);
      }
    }
    return lift;
  }

  /**
   * Queries all colliders overlapping the given AABB that match `mask`.
   */
  public queryAABB(
    min: THREE.Vector3,
    max: THREE.Vector3,
    mask: ColliderFlagMask = ColliderFlags.SOLID,
    out: Collider[] = [],
  ): Collider[] {
    out.length = 0;
    this.gatherCandidates(min, max, mask, ColliderFlags.NONE, out);
    return out;
  }

  /**
   * Resolves a vertical capsule (defined by center, radius, and segment halfHeight)
   * against all matching colliders using iterative sphere-sweep depenetration.
   */
  public resolveCapsule(
    center: THREE.Vector3,
    radius: number,
    halfHeight: number,
    out: CapsuleResult,
    mask: ColliderFlagMask = ColliderFlags.SOLID,
    upDir?: THREE.Vector3,
  ): CapsuleResult {
    const up = upDir ?? this._defaultUp;
    out.position.copy(center);
    out.grounded = false;
    out.groundNormal.copy(up);
    out.wallHit = false;
    out.wallNormal.set(0, 0, 0);
    out.ceilingHit = false;
    out.hitCount = 0;

    const pad = radius + halfHeight + 0.15;
    this._min.set(center.x - pad, center.y - pad, center.z - pad);
    this._max.set(center.x + pad, center.y + pad, center.z + pad);

    this.gatherCandidates(
      this._min,
      this._max,
      mask,
      ColliderFlags.NONE,
      this.candidates,
    );
    if (this.candidates.length === 0) {
      return out;
    }

    const iterations = 4;
    const samplePoints = [this._p0, this._pMid, this._p1];

    for (let iter = 0; iter < iterations; iter++) {
      let movedThisIter = false;

      this._p0.copy(out.position).addScaledVector(up, -halfHeight);
      this._pMid.copy(out.position);
      this._p1.copy(out.position).addScaledVector(up, halfHeight);

      for (let i = 0; i < this.candidates.length; i++) {
        const col = this.candidates[i];

        for (let s = 0; s < samplePoints.length; s++) {
          const sp = samplePoints[s];

          if (col.kind === 'box') {
            this._closest.set(
              Math.max(col.min.x, Math.min(sp.x, col.max.x)),
              Math.max(col.min.y, Math.min(sp.y, col.max.y)),
              Math.max(col.min.z, Math.min(sp.z, col.max.z)),
            );
          } else {
            closestPointOnTriangle(sp, col.a, col.b, col.c, this._closest);
          }

          this._delta.subVectors(sp, this._closest);
          const distSq = this._delta.lengthSq();

          if (distSq >= radius * radius) continue;

          let penetration = 0;
          if (distSq > 1e-10) {
            const dist = Math.sqrt(distSq);
            this._normal.copy(this._delta).divideScalar(dist);
            penetration = radius - dist;
          } else if (col.kind === 'triangle') {
            this._normal.copy(col.normal);
            penetration = radius;
          } else {
            // Sphere center inside AABB: push out along shallowest axis
            const dxMin = Math.abs(sp.x - col.min.x);
            const dxMax = Math.abs(col.max.x - sp.x);
            const dyMin = Math.abs(sp.y - col.min.y);
            const dyMax = Math.abs(col.max.y - sp.y);
            const dzMin = Math.abs(sp.z - col.min.z);
            const dzMax = Math.abs(col.max.z - sp.z);
            const minPen = Math.min(dxMin, dxMax, dyMin, dyMax, dzMin, dzMax);

            if (minPen === dyMax) this._normal.set(0, 1, 0);
            else if (minPen === dyMin) this._normal.set(0, -1, 0);
            else if (minPen === dxMin) this._normal.set(-1, 0, 0);
            else if (minPen === dxMax) this._normal.set(1, 0, 0);
            else if (minPen === dzMin) this._normal.set(0, 0, -1);
            else this._normal.set(0, 0, 1);

            penetration = radius + minPen;
          }

          // For triangles, prevent pushing through the back-face of thin ramps
          if (col.kind === 'triangle' && this._normal.dot(col.normal) < 0) {
            continue;
          }

          out.position.addScaledVector(this._normal, penetration);
          sp.addScaledVector(this._normal, penetration);
          out.hitCount += 1;
          movedThisIter = true;

          const nDotUp = this._normal.dot(up);
          if (nDotUp >= this.groundNormalMinY) {
            if (!out.grounded || nDotUp > out.groundNormal.dot(up)) {
              out.grounded = true;
              out.groundNormal.copy(this._normal);
            }
          } else if (nDotUp <= -0.65) {
            out.ceilingHit = true;
          } else {
            out.wallHit = true;
            out.wallNormal.copy(this._normal);
          }
        }
      }

      if (!movedThisIter) break;
    }

    return out;
  }

  /**
   * Swept sub-stepped capsule movement from `startPos` to `endPos`.
   * Supports arbitrary 3D gravity up-vectors (`upDir`) so inverted & sideways gravity
   * classify ceilings and walls as walkable ground automatically!
   */
  public moveAndResolveCapsule(
    startPos: THREE.Vector3,
    endPos: THREE.Vector3,
    radius: number,
    halfHeight: number,
    out: CapsuleResult,
    mask: ColliderFlagMask = ColliderFlags.SOLID,
    upDir?: THREE.Vector3,
  ): CapsuleResult {
    const up = upDir ?? this._defaultUp;
    this._stepDelta.subVectors(endPos, startPos);
    const totalDist = this._stepDelta.length();
    const maxStep = Math.max(0.18, radius * 0.6);

    if (totalDist <= maxStep) {
      return this.resolveCapsule(endPos, radius, halfHeight, out, mask, up);
    }

    const steps = Math.min(10, Math.ceil(totalDist / maxStep));
    this._stepDelta.divideScalar(steps);
    this._stepStart.copy(startPos);

    let anyGrounded = false;
    let anyWall = false;
    let anyCeiling = false;
    const bestGroundNormal = up.clone();
    const lastWallNormal = new THREE.Vector3();
    let totalHits = 0;

    for (let s = 0; s < steps; s++) {
      this._stepTarget.copy(this._stepStart).add(this._stepDelta);
      this.resolveCapsule(this._stepTarget, radius, halfHeight, out, mask, up);
      this._stepStart.copy(out.position);
      totalHits += out.hitCount;

      if (out.grounded) {
        anyGrounded = true;
        bestGroundNormal.copy(out.groundNormal);
      }
      if (out.wallHit) {
        anyWall = true;
        lastWallNormal.copy(out.wallNormal);
      }
      if (out.ceilingHit) {
        anyCeiling = true;
      }

      // Stop advancing along the blocked downward component after early ground impact
      if (out.hitCount > 0 && out.grounded) {
        const stepAlongUp = this._stepDelta.dot(up);
        if (stepAlongUp < 0) {
          this._stepDelta.addScaledVector(up, -stepAlongUp);
        }
      }
    }

    out.position.copy(this._stepStart);
    out.grounded = anyGrounded;
    if (anyGrounded) out.groundNormal.copy(bestGroundNormal);
    out.wallHit = anyWall;
    if (anyWall) out.wallNormal.copy(lastWallNormal);
    out.ceilingHit = anyCeiling;
    out.hitCount = totalHits;
    return out;
  }

  /**
   * Raycast against static world colliders. `dir` must be normalized.
   */
  public raycast(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDistance: number,
    out: RaycastHit,
    mask: ColliderFlagMask = ColliderFlags.SOLID,
    excludeMask: ColliderFlagMask = ColliderFlags.NONE,
  ): boolean {
    out.hit = false;
    out.distance = maxDistance;
    out.colliderId = -1;
    out.flags = ColliderFlags.NONE;

    this._rayEnd.copy(origin).addScaledVector(dir, maxDistance);
    this._min.set(
      Math.min(origin.x, this._rayEnd.x),
      Math.min(origin.y, this._rayEnd.y),
      Math.min(origin.z, this._rayEnd.z),
    );
    this._max.set(
      Math.max(origin.x, this._rayEnd.x),
      Math.max(origin.y, this._rayEnd.y),
      Math.max(origin.z, this._rayEnd.z),
    );

    this.gatherCandidates(this._min, this._max, mask, excludeMask, this.candidates);

    for (let i = 0; i < this.candidates.length; i++) {
      const col = this.candidates[i];
      let t = -1;

      if (col.kind === 'box') {
        t = intersectRayAABB(origin, dir, col.min, col.max, out.distance, this._normal);
      } else {
        t = intersectRayTriangle(origin, dir, col.a, col.b, col.c, out.distance);
        if (t >= 0) {
          this._normal.copy(col.normal);
          if (this._normal.dot(dir) > 0) {
            this._normal.negate();
          }
        }
      }

      if (t >= 0 && t < out.distance) {
        out.hit = true;
        out.distance = t;
        out.point.copy(origin).addScaledVector(dir, t);
        out.normal.copy(this._normal);
        out.colliderId = col.id;
        out.flags = col.flags;
      }
    }

    return out.hit;
  }

  private insertCollider(collider: Collider): void {
    this.colliders.push(collider);
    const minCX = Math.floor(collider.min.x / this.cellSize);
    const maxCX = Math.floor(collider.max.x / this.cellSize);
    const minCZ = Math.floor(collider.min.z / this.cellSize);
    const maxCZ = Math.floor(collider.max.z / this.cellSize);

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const key = `${cx},${cz}`;
        let cell = this.grid.get(key);
        if (!cell) {
          cell = [];
          this.grid.set(key, cell);
        }
        cell.push(collider);
      }
    }
  }

  private gatherCandidates(
    min: THREE.Vector3,
    max: THREE.Vector3,
    mask: ColliderFlagMask,
    excludeMask: ColliderFlagMask,
    out: Collider[],
  ): void {
    out.length = 0;
    this.visited.clear();

    const minCX = Math.floor(min.x / this.cellSize);
    const maxCX = Math.floor(max.x / this.cellSize);
    const minCZ = Math.floor(min.z / this.cellSize);
    const maxCZ = Math.floor(max.z / this.cellSize);

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const cell = this.grid.get(`${cx},${cz}`);
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const col = cell[i];
          if (this.visited.has(col.id)) continue;
          if ((col.flags & mask) === 0) continue;
          if (excludeMask !== 0 && (col.flags & excludeMask) !== 0) continue;
          if (
            col.max.x < min.x ||
            col.min.x > max.x ||
            col.max.y < min.y ||
            col.min.y > max.y ||
            col.max.z < min.z ||
            col.min.z > max.z
          ) {
            continue;
          }
          this.visited.add(col.id);
          out.push(col);
        }
      }
    }
  }
}
