import * as THREE from 'three';
import type { CapsuleResult } from '../physics/Collider';
import type { PlayerState } from './PlayerState';

export const SKY_CEILING_Y = 850.0;
export const ABYSS_FLOOR_Y = -120.0;

/** Writes the unit "up" vector opposite `state.gravityDir` into `out`. */
export function getGravityUp(
  state: Readonly<PlayerState>,
  out: THREE.Vector3,
): THREE.Vector3 {
  if (state.gravityDir.lengthSq() > 1e-6) {
    return out.copy(state.gravityDir).negate().normalize();
  }
  return out.set(0, 1, 0);
}

/** Returns the signed velocity component along `gravUp`. */
export function getVelUp(
  state: Readonly<PlayerState>,
  gravUp: Readonly<THREE.Vector3>,
): number {
  return state.velocity.dot(gravUp);
}

/** Sets the velocity component along `gravUp` to `targetUp` without altering tangent velocity. */
export function setVelUp(
  state: PlayerState,
  gravUp: Readonly<THREE.Vector3>,
  targetUp: number,
): void {
  const cur = state.velocity.dot(gravUp);
  state.velocity.addScaledVector(gravUp, targetUp - cur);
}

/** Ensures velocity along `gravUp` is at least `minUp`. */
export function clampMinVelUp(
  state: PlayerState,
  gravUp: Readonly<THREE.Vector3>,
  minUp: number,
): void {
  const cur = state.velocity.dot(gravUp);
  if (cur < minUp) {
    state.velocity.addScaledVector(gravUp, minUp - cur);
  }
}

/** Writes the velocity tangent to `gravUp` (perpendicular to gravity) into `out` and returns its length. */
export function getTangentVelocity(
  state: Readonly<PlayerState>,
  gravUp: Readonly<THREE.Vector3>,
  out: THREE.Vector3,
): number {
  const vUp = state.velocity.dot(gravUp);
  out.copy(state.velocity).addScaledVector(gravUp, -vUp);
  return out.length();
}

/**
 * Applies gravity-aware world floor & sky-ceiling safety bounds plus contact-normal
 * velocity cancellation. Replaces duplicated hardcoded `minFloorY` / `velocity.y` logic!
 */
export function applyWorldBoundsAndContacts(
  state: PlayerState,
  res: CapsuleResult,
  gravUp: Readonly<THREE.Vector3>,
  effectiveHalfHeight = state.halfHeight,
): void {
  const minFloorY = ABYSS_FLOOR_Y + effectiveHalfHeight + state.radius;
  if (state.position.y < minFloorY) {
    state.position.y = minFloorY;
    if (state.gravityDir.y < -0.5) {
      res.grounded = true;
      res.groundNormal.set(0, 1, 0);
    } else if (state.velocity.y < 0) {
      state.velocity.y = 0;
    }
  }

  // Sky safety ceiling when falling upward in open sky
  if (state.position.y > SKY_CEILING_Y && state.gravityDir.y > 0.15) {
    state.position.y = SKY_CEILING_Y;
    if (state.velocity.y > 0) state.velocity.y = 0;
  }

  state.grounded = res.grounded;
  state.groundNormal.copy(res.groundNormal);
  state.wallHit = res.wallHit;
  state.wallNormal.copy(res.wallNormal);
  state.ceilingHit = res.ceilingHit;

  if (state.grounded) {
    const vn = state.velocity.dot(state.groundNormal);
    if (vn < 0) state.velocity.addScaledVector(state.groundNormal, -vn);
  }
  if (state.wallHit) {
    const vn = state.velocity.dot(state.wallNormal);
    if (vn < 0) state.velocity.addScaledVector(state.wallNormal, -vn);
  }
  if (state.ceilingHit) {
    const vUp = state.velocity.dot(gravUp);
    if (vUp > 0) state.velocity.addScaledVector(gravUp, -vUp);
  }
}
