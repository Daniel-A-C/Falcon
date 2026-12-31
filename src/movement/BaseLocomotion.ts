import * as THREE from 'three';
import { createCapsuleResult } from '../physics/Collider';
import type { ModeContext } from './MovementMode';

const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();

export interface BaseLocomotionTuning {
  walkSpeed?: number;
  groundAccel?: number;
  airAccel?: number;
  jumpSpeed?: number;
  coyoteDuration?: number;
  jumpBufferDuration?: number;
}

/**
 * Clean, responsive walking/running + jump + coyote time + jump buffering baseline.
 * Respects persistent global `state.gravityDir` and `state.gravityScale` (Zero-G),
 * and serves as the shared locomotion core that individual modes can extend or override.
 */
export function stepBaseLocomotion(
  dt: number,
  ctx: ModeContext,
  tuning: BaseLocomotionTuning = {},
): void {
  const { state, input, camera, world } = ctx;

  const walkSpeed = tuning.walkSpeed ?? 13.5;
  const groundAccel = tuning.groundAccel ?? 12;
  const airAccel = tuning.airAccel ?? 3.5;
  const jumpSpeed = tuning.jumpSpeed ?? 12.0;
  const coyoteDuration = tuning.coyoteDuration ?? 0.12;
  const jumpBufferDuration = tuning.jumpBufferDuration ?? 0.12;

  // Coyote & jump buffer timers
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

  // Camera-relative horizontal wish direction
  camera.getForwardXZ(_camForward);
  camera.getRightXZ(_camRight);
  _wishDir
    .set(0, 0, 0)
    .addScaledVector(_camForward, input.moveY)
    .addScaledVector(_camRight, input.moveX);
  if (_wishDir.lengthSq() > 1) {
    _wishDir.normalize();
  }

  const targetVx = _wishDir.x * walkSpeed;
  const targetVz = _wishDir.z * walkSpeed;
  const rate = state.grounded ? groundAccel : airAccel;
  const blend = 1 - Math.exp(-rate * dt);

  // Preserve higher momentum in air if already moving faster than walkSpeed
  const currentHorizSpeed = Math.hypot(state.velocity.x, state.velocity.z);
  if (state.grounded || currentHorizSpeed <= walkSpeed + 1 || _wishDir.lengthSq() < 0.01) {
    state.velocity.x += (targetVx - state.velocity.x) * blend;
    state.velocity.z += (targetVz - state.velocity.z) * blend;
  } else {
    // Gentle air steering without scrubbing high momentum
    state.velocity.x += _wishDir.x * walkSpeed * airAccel * 0.25 * dt;
    state.velocity.z += _wishDir.z * walkSpeed * airAccel * 0.25 * dt;
  }

  // Jump (respects coyote time, jump buffer, and global gravity up-vector)
  if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
    // Launch opposite to gravity direction
    state.velocity.addScaledVector(state.gravityDir, -jumpSpeed);
    // If standard downward gravity, ensure crisp minimum upward speed
    if (state.gravityDir.y < -0.9 && state.velocity.y < jumpSpeed) {
      state.velocity.y = jumpSpeed;
    }
    ctx.audio?.playJump(false);
    state.grounded = false;
    state.coyoteTimer = 0;
    state.jumpBufferTimer = 0;
  }

  // Apply persistent global gravity
  if (state.gravityScale > 0) {
    state.velocity.addScaledVector(
      state.gravityDir,
      state.gravityStrength * state.gravityScale * dt,
    );
  }

  // Integrate & swept sub-stepped resolve against CollisionWorld
  _prevPos.copy(state.position);
  state.position.addScaledVector(state.velocity, dt);
  world.moveAndResolveCapsule(
    _prevPos,
    state.position,
    state.radius,
    state.halfHeight,
    _capsuleRes,
  );
  state.position.copy(_capsuleRes.position);

  const minFloorY = state.halfHeight + state.radius;
  if (state.position.y < minFloorY) {
    state.position.y = minFloorY;
    _capsuleRes.grounded = true;
    _capsuleRes.groundNormal.set(0, 1, 0);
  }

  state.grounded = _capsuleRes.grounded;
  state.groundNormal.copy(_capsuleRes.groundNormal);
  state.wallHit = _capsuleRes.wallHit;
  state.wallNormal.copy(_capsuleRes.wallNormal);
  state.ceilingHit = _capsuleRes.ceilingHit;

  // Cancel velocity moving into ground or ceiling
  if (state.grounded) {
    const vn = state.velocity.dot(state.groundNormal);
    if (vn < 0) {
      state.velocity.addScaledVector(state.groundNormal, -vn);
    }
  }
  if (state.ceilingHit && state.velocity.y > 0) {
    state.velocity.y = 0;
  }

  // Smooth facing yaw along input wish or velocity
  if (_wishDir.lengthSq() > 0.04) {
    state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
  }
}
