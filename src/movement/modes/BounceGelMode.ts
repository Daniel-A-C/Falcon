import * as THREE from 'three';
import {
  ColliderFlags,
  createCapsuleResult,
  createRaycastHit,
} from '../../physics/Collider';
import {
  applyWorldBoundsAndContacts,
  clampMinVelUp,
  getGravityUp,
  getTangentVelocity,
  getVelUp,
  setVelUp,
} from '../GravityFrame';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camAim3D = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3(0, 1, 0);
const _gravityVec = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _toPlayer = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _paintHit = createRaycastHit();

const GEL_SHOOT_RANGE = 68.0;

/**
 * Mode 9 (Lime): Ground Pound & Portal 2-Style Bouncy Slime Gel!
 * - `R2 / ZR / LMB`: Shoot Lime **Bounce Gel** onto any floor, wall, ramp, or ceiling (68m)!
 *   Touching a Bounce Gel pad reflects you cleanly along its normal (+26 m/s minimum trampoline!).
 * - `L2 / ZL / RMB`:
 *     • On Ground: Shoot Neon Cyan **Speed Gel** (rockets tangent speed up to 46 m/s!).
 *     • Mid-Air: **GROUND POUND SLAM!** Dives -48 m/s -> bounces +22 m/s on normal ground,
 *       OR **+42 m/s MEGA-BOUNCE** when pounding onto a Lime Bounce Gel pad!
 * - `R1 / R / Q`: Clear all painted gel patches.
 * - `X / Space`: Jump (zero passive air control!).
 */
export class BounceGelMode implements MovementMode {
  public readonly id = 'bounce-gel' as const;
  public readonly name = 'Bounce Gel';
  public readonly shortName = 'Gel';
  public readonly bank = 1 as const;
  public readonly faceSlot = 0 as const;
  public readonly color = '#84cc16';
  public readonly accentColor = '#bef264';
  public readonly controls = {
    primary: 'Bounce Gel',
    secondary: 'Speed Gel / Pound',
    utility: 'Clear Gel',
  };
  public readonly implemented = true;

  private pounding = false;
  private gelBounceCooldown = 0;
  private shootCooldown = 0;

  public onEnter(ctx: ModeContext): void {
    this.pounding = false;
    this.gelBounceCooldown = 0;
    this.shootCooldown = 0;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.gravityAimActive = false;
    ctx.state.kartActive = false;
    ctx.state.subStateLabel = 'GEL READY';
  }

  public onExit(ctx: ModeContext): void {
    this.pounding = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.gelBounceCooldown = Math.max(0, this.gelBounceCooldown - dt);
    this.shootCooldown = Math.max(0, this.shootCooldown - dt);

    getGravityUp(state, _gravUp);
    camera.getForwardInGravityPlane(_camForward);
    camera.getRightInGravityPlane(_camRight);
    camera.getAimDirection3D(_camAim3D);

    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    if (_wishDir.lengthSq() > 1) _wishDir.normalize();
    const hasWish = _wishDir.lengthSq() > 0.01;

    if (state.grounded) {
      state.coyoteTimer = 0.13;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.13;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 1. R1 -> Clear all painted Gel patches
    if (input.actions.utility.justPressed) {
      world.clearGelPatches();
      ctx.audio?.playGelSplatter(false);
    }

    // 2. R2 -> Shoot Lime Bounce Gel onto any surface!
    if (input.actions.primary.justPressed && this.shootCooldown <= 0) {
      this.shootGel(ctx, 'bounce');
      this.shootCooldown = 0.14;
    }

    // 3. L2 -> On Ground: Shoot Speed Gel | Mid-Air: Ground Pound Slam!
    if (input.actions.secondary.justPressed) {
      if (state.grounded) {
        if (this.shootCooldown <= 0) {
          this.shootGel(ctx, 'speed');
          this.shootCooldown = 0.14;
        }
      } else if (!this.pounding) {
        this.pounding = true;
        this.gelBounceCooldown = 0;
        setVelUp(state, _gravUp, -48.0);
        camera.addZoomKick(0.75);
        ctx.audio?.playWhoosh(1.25);
      }
    }

    // 4. Jump (Ground only)
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      clampMinVelUp(state, _gravUp, 15.0);
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      ctx.audio?.playJump(false);
    }

    // 5. Gravity + Ground Sprint (zero passive air control!)
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.38);

    let targetLean = 0;
    if (state.grounded) {
      const cruiseSpeed = 19.0;
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      const vUp = getVelUp(state, _gravUp);
      if (hasWish) {
        if (horizSpeed > 1.2) {
          const nextSpeed =
            horizSpeed < cruiseSpeed
              ? Math.min(cruiseSpeed, horizSpeed + 42 * dt)
              : horizSpeed * Math.exp(-0.55 * dt);
          _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-9.5 * dt));
          if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
        } else {
          _horizVel.addScaledVector(_wishDir, 44 * dt);
        }
        targetLean = input.moveX * 0.45;
      } else {
        _horizVel.multiplyScalar(Math.exp(-8.5 * dt));
      }
      state.velocity.copy(_horizVel).addScaledVector(_gravUp, vUp);
      state.velocity.addScaledVector(_gravityVec, dt);
    } else {
      state.velocity.addScaledVector(_gravityVec, dt);
      if (this.pounding) {
        setVelUp(state, _gravUp, Math.min(getVelUp(state, _gravUp), -48.0));
      }
    }

    // 6. Swept Gravity-Aware Collision
    const wasGrounded = state.grounded;
    const preVelUp = getVelUp(state, _gravUp);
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

    // 7. Check Gel Patch Interactions (Bounce Gel + Speed Gel + Ground Pound Rebound!)
    const hitBounceGel = this.checkGelInteractions(ctx, wasGrounded, preVelUp);

    if (!hitBounceGel && !wasGrounded && state.grounded && this.pounding) {
      // Ground Pound onto normal solid ground -> Super Rebound (+22 m/s)!
      this.pounding = false;
      clampMinVelUp(state, _gravUp, 22.5);
      state.grounded = false;
      state.pushKickPulse = 0.95;
      state.burstPending = true;
      state.burstPos.copy(state.position);
      state.burstColor = '#a3e635';
      state.burstScale = 1.45;
      camera.addZoomKick(1.0);
      ctx.audio?.playGelBounce(false);
    }

    // 8. Facing, Sub-State & Pose
    if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    const patchCount = world.getGelPatches().length;
    if (this.pounding) {
      state.subStateLabel = 'GROUND POUND!';
    } else {
      state.subStateLabel = patchCount > 0 ? `GEL PADS · ${patchCount}` : 'GEL READY';
    }

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += ((this.pounding ? 1.5 : 0) - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = state.speed > 26;
  }

  private shootGel(ctx: ModeContext, kind: 'bounce' | 'speed'): void {
    const { state, camera, world } = ctx;
    _rayOrigin.copy(state.position).addScaledVector(_gravUp, 0.45);
    const hit = world.raycast(
      _rayOrigin,
      _camAim3D,
      GEL_SHOOT_RANGE,
      _paintHit,
      ColliderFlags.SOLID,
    );
    if (!hit) return;

    world.addGelPatch(kind, _paintHit.point, _paintHit.normal, 4.4);
    state.burstPending = true;
    state.burstPos.copy(_paintHit.point);
    state.burstColor = kind === 'bounce' ? '#84cc16' : '#22d3ee';
    state.burstScale = 0.95;
    camera.addZoomKick(0.35);
    ctx.audio?.playGelSplatter(kind === 'speed');
  }

  private checkGelInteractions(
    ctx: ModeContext,
    _wasGrounded: boolean,
    preVelUp: number,
  ): boolean {
    const { state, camera, world } = ctx;
    const patches = world.getGelPatches();
    if (patches.length === 0) return false;

    const footOffset = state.halfHeight + state.radius;

    for (let i = 0; i < patches.length; i++) {
      const p = patches[i];
      _toPlayer.subVectors(state.position, p.position);
      const distAlongNormal = _toPlayer.dot(p.normal);
      if (distAlongNormal < -0.5 || distAlongNormal > footOffset + 0.65) continue;

      // Radial distance on the patch plane
      const planeDistSq = _toPlayer.lengthSq() - distAlongNormal * distAlongNormal;
      if (planeDistSq > p.radius * p.radius) continue;

      if (p.kind === 'bounce' && this.gelBounceCooldown <= 0) {
        const wasPound = this.pounding;
        this.pounding = false;
        this.gelBounceCooldown = 0.16;

        const impactSpeed = Math.max(Math.abs(preVelUp), Math.abs(state.velocity.dot(p.normal)));
        const bounceSpeed = wasPound
          ? Math.max(42.0, impactSpeed * 1.15)
          : Math.max(26.5, impactSpeed * 1.32);

        // Reflect cleanly along patch surface normal!
        const vn = state.velocity.dot(p.normal);
        state.velocity.addScaledVector(p.normal, bounceSpeed - vn);
        state.grounded = false;
        state.pushKickPulse = 1.0;
        state.burstPending = true;
        state.burstPos.copy(p.position);
        state.burstColor = wasPound ? '#bef264' : '#84cc16';
        state.burstScale = wasPound ? 1.8 : 1.3;
        camera.addZoomKick(wasPound ? 1.25 : 0.9);
        ctx.audio?.playGelBounce(wasPound);
        state.subStateLabel = wasPound ? 'MEGA BOUNCE!' : 'GEL BOUNCE!';
        return true;
      }

      if (p.kind === 'speed' && state.grounded) {
        const curTang = getTangentVelocity(state, _gravUp, _horizVel);
        if (curTang < 46.0) {
          const dir = curTang > 1.0 ? _horizVel.normalize() : _camForward;
          const vUp = getVelUp(state, _gravUp);
          state.velocity.copy(dir).multiplyScalar(Math.min(46.0, curTang + 18.0)).addScaledVector(_gravUp, vUp);
        }
        state.subStateLabel = 'SPEED GEL!';
      }
    }
    return false;
  }
}
