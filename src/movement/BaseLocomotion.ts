import * as THREE from 'three';
import { ColliderFlags, createCapsuleResult } from '../physics/Collider';
import {
  applyWorldBoundsAndContacts,
  clampMinVelUp,
  getGravityUp,
  getTangentVelocity,
} from './GravityFrame';
import type { ModeContext } from './MovementMode';

// Reusable scratch vectors (zero per-frame GC allocation)
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3();
const _tangentVel = new THREE.Vector3();
const _targetTangent = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();

export interface BaseLocomotionTuning {
  maxGroundSpeed?: number;
  walkSpeed?: number;
  groundAccel?: number;
  groundFriction?: number;
  airAccel?: number;
  airDrag?: number;
  jumpSpeed?: number;
  coyoteDuration?: number;
  jumpBufferDuration?: number;
}

/**
 * Shared 3D-gravity-native base third-person locomotion used by default/placeholder modes
 * and future modes. Works identically on floors, vertical walls, diagonals, inverted ceilings,
 * and Zero-G!
 */
export function stepBaseLocomotion(
  dt: number,
  ctx: ModeContext,
  tuning: BaseLocomotionTuning = {},
): void {
  if (dt <= 0) return;

  const { state, input, camera, world } = ctx;
  const maxGroundSpeed = tuning.maxGroundSpeed ?? tuning.walkSpeed ?? 13.5;
  const groundAccel = tuning.groundAccel ?? 58;
  const groundFriction = tuning.groundFriction ?? 11;
  const airAccel = tuning.airAccel ?? 12;
  const airDrag = tuning.airDrag ?? 0.25;
  const jumpSpeed = tuning.jumpSpeed ?? 12.2;
  const coyoteDuration = tuning.coyoteDuration ?? 0.13;
  const jumpBufferDuration = tuning.jumpBufferDuration ?? 0.13;

  getGravityUp(state, _gravUp);

  if (state.grounded) {
    state.coyoteTimer = coyoteDuration;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  if (input.actions.jump.justPressed) {
    state.jumpBufferTimer = jumpBufferDuration;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  camera.getForwardInGravityPlane(_camForward);
  camera.getRightInGravityPlane(_camRight);
  _wishDir
    .set(0, 0, 0)
    .addScaledVector(_camForward, input.moveY)
    .addScaledVector(_camRight, input.moveX);
  if (_wishDir.lengthSq() > 1) {
    _wishDir.normalize();
  }

  const hasMoveInput = _wishDir.lengthSq() > 0.001;

  if (state.grounded) {
    getTangentVelocity(state, _gravUp, _tangentVel);
    if (hasMoveInput) {
      _targetTangent.copy(_wishDir).multiplyScalar(maxGroundSpeed);
      const blend = 1 - Math.exp((-groundAccel / maxGroundSpeed) * dt);
      _tangentVel.lerp(_targetTangent, blend);
    } else {
      const damping = Math.exp(-groundFriction * dt);
      _tangentVel.multiplyScalar(damping);
    }
    const vUp = state.velocity.dot(_gravUp);
    state.velocity.copy(_tangentVel).addScaledVector(_gravUp, vUp);
  } else {
    if (hasMoveInput) {
      state.velocity.addScaledVector(_wishDir, airAccel * dt);
    }
    state.velocity.multiplyScalar(Math.exp(-airDrag * dt));
  }

  // Jump opposite current global gravityDir
  if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    clampMinVelUp(state, _gravUp, jumpSpeed);
    state.grounded = false;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
  }

  // Persistent global gravity (0 in Zero-G)
  if (state.gravityScale > 0) {
    state.velocity.addScaledVector(
      state.gravityDir,
      state.gravityStrength * state.gravityScale * dt,
    );
  }

  // Integrate & resolve against 3D gravity-oriented capsule
  _prevPos.copy(state.position);
  state.position.addScaledVector(state.velocity, dt);
  world.moveAndResolveCapsule(
    _prevPos,
    state.position,
    state.radius,
    state.halfHeight,
    _capsuleRes,
    ColliderFlags.SOLID,
    _gravUp,
  );
  state.position.copy(_capsuleRes.position);

  applyWorldBoundsAndContacts(state, _capsuleRes, _gravUp);

  if (hasMoveInput) {
    state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
  } else if (state.horizontalSpeed > 0.8) {
    state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
  }
}
