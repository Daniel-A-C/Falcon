import * as THREE from 'three';

export const ColliderFlags = {
  NONE: 0,
  SOLID: 1 << 0,
  SWINGABLE: 1 << 1,
  SKATABLE: 1 << 2,
  CAMERA_IGNORE: 1 << 3,
} as const;

export type ColliderFlagMask = number;

export interface BoxCollider {
  readonly kind: 'box';
  readonly id: number;
  readonly flags: ColliderFlagMask;
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
}

export interface TriangleCollider {
  readonly kind: 'triangle';
  readonly id: number;
  readonly flags: ColliderFlagMask;
  readonly a: THREE.Vector3;
  readonly b: THREE.Vector3;
  readonly c: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
}

export type Collider = BoxCollider | TriangleCollider;

export interface RaycastHit {
  hit: boolean;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  colliderId: number;
  flags: ColliderFlagMask;
}

export interface CapsuleResult {
  position: THREE.Vector3;
  grounded: boolean;
  groundNormal: THREE.Vector3;
  wallHit: boolean;
  wallNormal: THREE.Vector3;
  ceilingHit: boolean;
  hitCount: number;
}

export function createRaycastHit(): RaycastHit {
  return {
    hit: false,
    distance: Infinity,
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    colliderId: -1,
    flags: ColliderFlags.NONE,
  };
}

export function createCapsuleResult(): CapsuleResult {
  return {
    position: new THREE.Vector3(),
    grounded: false,
    groundNormal: new THREE.Vector3(0, 1, 0),
    wallHit: false,
    wallNormal: new THREE.Vector3(),
    ceilingHit: false,
    hitCount: 0,
  };
}

// Reusable scratch vectors for pure math helpers (zero per-call GC)
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();
const _ap = new THREE.Vector3();
const _bp = new THREE.Vector3();
const _cp = new THREE.Vector3();
const _edge1 = new THREE.Vector3();
const _edge2 = new THREE.Vector3();
const _h = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Vector3();

/**
 * Computes the closest point on triangle (a, b, c) to point p.
 * Uses Christer Ericson's Voronoi region algorithm (Real-Time Collision Detection).
 */
export function closestPointOnTriangle(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  _ab.subVectors(b, a);
  _ac.subVectors(c, a);
  _ap.subVectors(p, a);

  const d1 = _ab.dot(_ap);
  const d2 = _ac.dot(_ap);
  if (d1 <= 0 && d2 <= 0) return out.copy(a);

  _bp.subVectors(p, b);
  const d3 = _ab.dot(_bp);
  const d4 = _ac.dot(_bp);
  if (d3 >= 0 && d4 <= d3) return out.copy(b);

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return out.copy(a).addScaledVector(_ab, v);
  }

  _cp.subVectors(p, c);
  const d5 = _ab.dot(_cp);
  const d6 = _ac.dot(_cp);
  if (d6 >= 0 && d5 <= d6) return out.copy(c);

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return out.copy(a).addScaledVector(_ac, w);
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return out.copy(b).addScaledVector(_ac.subVectors(c, b), w);
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return out.copy(a).addScaledVector(_ab, v).addScaledVector(_ac, w);
}

/**
 * Ray vs AABB slab intersection.
 * Returns hit distance along normalized ray dir (or -1 if no hit within maxDist).
 */
export function intersectRayAABB(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  min: THREE.Vector3,
  max: THREE.Vector3,
  maxDist: number,
  outNormal: THREE.Vector3,
): number {
  let tMin = 0;
  let tMax = maxDist;
  let hitAxis = -1;
  let hitSign = 0;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < min.x || origin.x > max.x) return -1;
  } else {
    const inv = 1 / dir.x;
    let t1 = (min.x - origin.x) * inv;
    let t2 = (max.x - origin.x) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 0;
      hitSign = sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return -1;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < min.y || origin.y > max.y) return -1;
  } else {
    const inv = 1 / dir.y;
    let t1 = (min.y - origin.y) * inv;
    let t2 = (max.y - origin.y) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 1;
      hitSign = sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return -1;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < min.z || origin.z > max.z) return -1;
  } else {
    const inv = 1 / dir.z;
    let t1 = (min.z - origin.z) * inv;
    let t2 = (max.z - origin.z) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitAxis = 2;
      hitSign = sign;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return -1;
  }

  if (hitAxis === -1) {
    // Ray started inside the AABB
    return -1;
  }

  outNormal.set(
    hitAxis === 0 ? hitSign : 0,
    hitAxis === 1 ? hitSign : 0,
    hitAxis === 2 ? hitSign : 0,
  );
  return tMin;
}

/**
 * Möller–Trumbore ray vs triangle intersection (double-sided).
 * Returns hit distance along normalized ray dir (or -1 if no hit within maxDist).
 */
export function intersectRayTriangle(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  maxDist: number,
): number {
  const EPS = 1e-7;
  _edge1.subVectors(b, a);
  _edge2.subVectors(c, a);
  _h.crossVectors(dir, _edge2);
  const det = _edge1.dot(_h);

  if (det > -EPS && det < EPS) return -1;

  const invDet = 1 / det;
  _s.subVectors(origin, a);
  const u = invDet * _s.dot(_h);
  if (u < 0 || u > 1) return -1;

  _q.crossVectors(_s, _edge1);
  const v = invDet * dir.dot(_q);
  if (v < 0 || u + v > 1) return -1;

  const t = invDet * _edge2.dot(_q);
  if (t > EPS && t <= maxDist) {
    return t;
  }
  return -1;
}
