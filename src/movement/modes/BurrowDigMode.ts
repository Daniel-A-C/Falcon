import * as THREE from 'three';
import { ColliderFlags, createCapsuleResult } from '../../physics/Collider';
import {
  applyWorldBoundsAndContacts,
  clampMinVelUp,
  getGravityUp,
  getTangentVelocity,
  getVelUp,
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
const _drillDir = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();

/**
 * Mode 12 (Terracotta): Experimental 3D Burrow / Drill Dig (Pepper Grinder in 3D!).
 * - `Hold R2 / ZR / LMB`: Activate Drill! Touching the ground OR any Terracotta Burrow Mound
 *   plunges you underground into `BURROWING` state — steer in full 3D along camera aim at 32–54 m/s!
 * - **Dolphin Breach Launch:** Steering back out of the earth or through the far side of a floating
 *   earth island launches you cleanly into the sky at 125% drill speed (up to 64 m/s!) with an earth-burst!
 * - `Hold L2 / ZL / RMB`:
 *     • Underground: **Turbo Bore** (surges drill speed up to 54 m/s for giant sky breaches!).
 *     • Airborne: **Drill Dive** straight downward into the earth to chain Pepper Grinder skips!
 * - `R1 / R / Q`: Quick Breach Pop (+24 m/s upward ejection out of the ground!).
 */
export class BurrowDigMode implements MovementMode {
  public readonly id = 'burrow-dig' as const;
  public readonly name = 'Burrow';
  public readonly shortName = 'Burrow';
  public readonly bank = 1 as const;
  public readonly faceSlot = 3 as const;
  public readonly color = '#ea580c';
  public readonly accentColor = '#fdba74';
  public readonly controls = {
    primary: 'Drill / Burrow',
    secondary: 'Turbo Bore / Dive',
    utility: 'Breach Pop',
  };
  public readonly implemented = true;

  private burrowing = false;
  private drillSpeed = 30.0;
  private breachCooldown = 0;
  private rumbleTimer = 0;

  public onEnter(ctx: ModeContext): void {
    this.burrowing = false;
    this.drillSpeed = 30.0;
    this.breachCooldown = 0;
    this.rumbleTimer = 0;
    ctx.state.burrowing = false;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.gravityAimActive = false;
    ctx.state.kartActive = false;
    ctx.state.jetThrusting = false;
    ctx.state.subStateLabel = 'DRILL READY';
  }

  public onExit(ctx: ModeContext): void {
    // If exiting while underground, pop safely above ground surface!
    if (this.burrowing && ctx.state.position.y < ctx.state.halfHeight + ctx.state.radius) {
      ctx.state.position.y = ctx.state.halfHeight + ctx.state.radius + 0.15;
    }
    this.burrowing = false;
    ctx.state.burrowing = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.breachCooldown = Math.max(0, this.breachCooldown - dt);
    this.rumbleTimer = Math.max(0, this.rumbleTimer - dt);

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

    const drillHeld = input.actions.primary.pressed;
    const turboHeld = input.actions.secondary.pressed;

    // 1. Enter Burrowing when holding R2 and touching ground or any Terracotta Burrow Volume!
    if (
      !this.burrowing &&
      drillHeld &&
      this.breachCooldown <= 0 &&
      (state.grounded || world.isInsideBurrowable(state.position, 1.0))
    ) {
      this.burrowing = true;
      this.drillSpeed = Math.max(state.speed, 30.0);
      // Plunge cleanly below the surface if starting on the ground plane
      if (state.position.y < 1.2 && state.position.y > -0.6) {
        state.position.y = -0.75;
      }
      state.grounded = false;
      state.burstPending = true;
      state.burstPos.copy(state.position);
      state.burstColor = '#ea580c';
      state.burstScale = 1.2;
      camera.addZoomKick(0.65);
      ctx.audio?.playDrillBreach();
    }

    // 2. ACTIVE 3D UNDERGROUND BURROWING!
    if (this.burrowing) {
      // Quick Breach Pop (R1) OR Jump (X) while burrowing -> Eject cleanly into the sky!
      if (input.actions.utility.justPressed || input.actions.jump.justPressed) {
        this.performBreach(ctx, true);
        return;
      }

      // If player releases R2 underground, smoothly breach upward out of the ground!
      if (!drillHeld) {
        this.performBreach(ctx, true);
        return;
      }

      // Steer smoothly in full 3D along `_camAim3D` (biased forward/down if stick pushed)
      const targetSpeed = turboHeld ? 54.0 : 34.0;
      this.drillSpeed += (targetSpeed - this.drillSpeed) * (1 - Math.exp(-5.0 * dt));

      _drillDir.copy(_camAim3D);
      if (hasWish) {
        _drillDir.addScaledVector(_wishDir, 0.35).normalize();
      }
      state.velocity.lerp(_drillDir.multiplyScalar(this.drillSpeed), 1 - Math.exp(-8.5 * dt));
      if (state.velocity.lengthSq() > 1) {
        state.velocity.setLength(this.drillSpeed);
      }

      state.position.addScaledVector(state.velocity, dt);
      // Keep underground depth bounded cleanly so you never fall out of the world
      if (state.position.y < -14.0) {
        state.position.y = -14.0;
        if (state.velocity.y < 0) state.velocity.y = 0;
      }

      if (this.rumbleTimer <= 0) {
        ctx.audio?.playWallStep();
        this.rumbleTimer = turboHeld ? 0.08 : 0.13;
      }

      // Check if we have emerged OUT of burrowable earth -> DOLPHIN BREACH LAUNCH!
      if (!world.isInsideBurrowable(state.position, 0.1)) {
        this.performBreach(ctx, false);
        return;
      }

      state.burrowing = true;
      state.grounded = false;
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
      state.visualLean += (input.moveX * 0.7 - state.visualLean) * (1 - Math.exp(-12 * dt));
      state.visualCrouch += (1.35 - state.visualCrouch) * (1 - Math.exp(-12 * dt));
      state.isSkiing = true;
      state.subStateLabel = turboHeld ? 'TURBO BORE!' : 'BURROWING 3D';
      return;
    }

    // 3. ABOVE-GROUND / AIRBORNE STATE (with L2 Drill Dive!)
    state.burrowing = false;
    if (state.grounded) {
      state.coyoteTimer = 0.13;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed && state.coyoteTimer > 0) {
      clampMinVelUp(state, _gravUp, 14.5);
      state.grounded = false;
      state.coyoteTimer = 0;
      ctx.audio?.playJump(false);
    }

    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.35);

    let targetLean = 0;
    if (state.grounded) {
      const cruiseSpeed = 18.0;
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      const vUp = getVelUp(state, _gravUp);
      if (hasWish) {
        if (horizSpeed > 1.2) {
          const nextSpeed =
            horizSpeed < cruiseSpeed
              ? Math.min(cruiseSpeed, horizSpeed + 42 * dt)
              : horizSpeed * Math.exp(-0.65 * dt);
          _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-9.5 * dt));
          if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
        } else {
          _horizVel.addScaledVector(_wishDir, 44 * dt);
        }
        targetLean = input.moveX * 0.45;
      } else {
        _horizVel.multiplyScalar(Math.exp(-9.5 * dt));
      }
      state.velocity.copy(_horizVel).addScaledVector(_gravUp, vUp);
      state.velocity.addScaledVector(_gravityVec, dt);
    } else {
      // Airborne: zero passive air control + L2 Nose-Down Drill Dive straight back into the earth!
      state.velocity.addScaledVector(_gravityVec, dt);
      if (turboHeld && state.gravityScale > 0) {
        state.velocity.addScaledVector(state.gravityDir, 72.0 * dt);
      }
    }

    // 4. Swept Gravity-Aware Collision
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

    // 5. Facing, Sub-State & Pose
    if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    state.subStateLabel = !state.grounded && turboHeld ? 'DRILL DIVE!' : 'DRILL READY';
    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += ((!state.grounded && turboHeld ? 1.45 : 0) - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = !state.grounded && state.speed > 26;
  }

  /** Launches the player cleanly out of underground earth like a dolphin! */
  private performBreach(ctx: ModeContext, forcedUpward: boolean): void {
    const { state, camera } = ctx;
    this.burrowing = false;
    this.breachCooldown = 0.25;
    state.burrowing = false;

    const minSurfaceY = state.halfHeight + state.radius + 0.12;
    if (state.position.y < minSurfaceY) {
      state.position.y = minSurfaceY;
    }

    const boostSpeed = Math.min(64.0, Math.max(this.drillSpeed * 1.25, 28.0));
    if (forcedUpward) {
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      if (horizSpeed > 1.0) {
        _horizVel.normalize().multiplyScalar(Math.max(horizSpeed, 16.0));
      } else {
        _horizVel.copy(_camForward).multiplyScalar(14.0);
      }
      state.velocity.copy(_horizVel).addScaledVector(_gravUp, 24.0);
    } else {
      if (state.velocity.lengthSq() > 1) {
        state.velocity.normalize().multiplyScalar(boostSpeed);
      } else {
        state.velocity.copy(_gravUp).multiplyScalar(24.0);
      }
    }

    state.grounded = false;
    state.pushKickPulse = 1.0;
    state.burstPending = true;
    state.burstPos.copy(state.position);
    state.burstColor = '#fb923c';
    state.burstScale = 1.55;
    camera.addZoomKick(1.1);
    ctx.audio?.playDrillBreach();
    state.subStateLabel = 'BREACH LAUNCH!';
  }
}
