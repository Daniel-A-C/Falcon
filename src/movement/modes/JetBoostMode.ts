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
const _capsuleRes = createCapsuleResult();

/**
 * Mode 11 (Teal): Precision Jet-Boost Aerial Control!
 * Distinct from Wingsuit's wild speed-for-control trade-off — Jet-Boost is explicit,
 * surgical 3D aerial thrusters (Anthem x Armored Core VI Assault Boost):
 * - `Hold R2 / ZR / LMB`: Main Precision Jet Thrusters (strong lift along `_gravUp` + crisp
 *   directional thrust along Left Stick so you can thread tight sky-rings!).
 * - `Hold L2 / ZL / RMB`: Precision Air-Brake / Hover-Lock (damps velocity smoothly & suspends you in place!).
 * - `R1 / R / Q`: Armored Core Quick-Boost Surge (+34 m/s directional burst along stick/3D aim!).
 * - `X / Space`: Jump on ground, or Vertical Pulse Lift in air.
 */
export class JetBoostMode implements MovementMode {
  public readonly id = 'jet-boost' as const;
  public readonly name = 'Jet-Boost';
  public readonly shortName = 'Jet';
  public readonly bank = 1 as const;
  public readonly faceSlot = 2 as const;
  public readonly color = '#14b8a6';
  public readonly accentColor = '#5eead4';
  public readonly controls = {
    primary: 'Jet Thrust',
    secondary: 'Hover Brake',
    utility: 'Quick Surge',
  };
  public readonly implemented = true;

  private fuel = 1.0; // 0..1, rapid recharge for smooth demo flow
  private surgeCooldown = 0;

  public onEnter(ctx: ModeContext): void {
    this.fuel = 1.0;
    this.surgeCooldown = 0;
    ctx.state.jetThrusting = false;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.gravityAimActive = false;
    ctx.state.kartActive = false;
    ctx.state.subStateLabel = 'JET · 100%';
  }

  public onExit(ctx: ModeContext): void {
    ctx.state.jetThrusting = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.surgeCooldown = Math.max(0, this.surgeCooldown - dt);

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
      this.fuel = 1.0;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.13;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    const thrustHeld = input.actions.primary.pressed && this.fuel > 0.02;
    const hoverBrakeHeld = input.actions.secondary.pressed && !state.grounded;

    // 1. R1 -> Armored Core Quick-Boost Surge (+34 m/s along Left Stick or 3D camera aim!)
    if (input.actions.utility.justPressed && this.surgeCooldown <= 0 && this.fuel >= 0.15) {
      const surgeDir = hasWish ? _wishDir : _camAim3D;
      const surgeSpeed = Math.max(state.speed + 14.0, 34.0);
      state.velocity.copy(surgeDir).multiplyScalar(Math.min(58.0, surgeSpeed));
      if (state.grounded) {
        clampMinVelUp(state, _gravUp, 4.5);
        state.grounded = false;
      }
      this.fuel = Math.max(0, this.fuel - 0.18);
      this.surgeCooldown = 0.72;
      state.pushKickPulse = 0.95;
      state.burstPending = true;
      state.burstPos.copy(state.position);
      state.burstColor = '#14b8a6';
      state.burstScale = 1.3;
      camera.addZoomKick(1.0);
      ctx.audio?.playJetSurge();
    }

    // 2. Jump (Ground) OR Vertical Pulse Lift (Air X)
    if (state.jumpBufferTimer > 0) {
      if (state.coyoteTimer > 0) {
        clampMinVelUp(state, _gravUp, 14.5);
        state.grounded = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        ctx.audio?.playJump(false);
      } else if (this.fuel >= 0.12) {
        clampMinVelUp(state, _gravUp, Math.max(getVelUp(state, _gravUp) + 12.0, 14.0));
        this.fuel = Math.max(0, this.fuel - 0.12);
        state.jumpBufferTimer = 0;
        state.burstPending = true;
        state.burstPos.copy(state.position);
        state.burstColor = '#5eead4';
        state.burstScale = 0.85;
        ctx.audio?.playJetSurge();
      }
    }

    // 3. Gravity + Precision Thrusters / Hover-Brake / Ground Run
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.2);

    let targetLean = 0;
    const isJetActive = thrustHeld || hoverBrakeHeld;

    if (thrustHeld) {
      // Main Precision Jet Thrusters: counters gravity + crisp 3D steering!
      this.fuel = Math.max(0, this.fuel - 0.24 * dt);
      state.grounded = false;
      state.velocity.addScaledVector(_gravityVec, dt);

      // Strong upward lift along `_gravUp` (up to 26 m/s climb!)
      const vUp = getVelUp(state, _gravUp);
      if (vUp < 26.0) {
        state.velocity.addScaledVector(_gravUp, 64.0 * dt);
      }

      // Precision horizontal thruster control along Left Stick!
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      const curUp = getVelUp(state, _gravUp);
      const targetCruise = 28.0;
      if (hasWish) {
        _targetHoriz.copy(_wishDir).multiplyScalar(Math.max(horizSpeed, targetCruise));
        _horizVel.lerp(_targetHoriz, 1 - Math.exp(-6.5 * dt));
        targetLean = input.moveX * 0.65;
      } else {
        _horizVel.multiplyScalar(Math.exp(-2.8 * dt));
      }
      state.velocity.copy(_horizVel).addScaledVector(_gravUp, curUp);
    } else if (hoverBrakeHeld) {
      // Precision Air-Brake / Hover-Lock: cancels gravity & smoothly brakes to a dead hover!
      this.fuel = Math.max(0, this.fuel - 0.14 * dt);
      const damp = Math.exp(-7.5 * dt);
      state.velocity.multiplyScalar(damp);
      if (hasWish) {
        state.velocity.addScaledVector(_wishDir, 18.0 * dt);
        targetLean = input.moveX * 0.35;
      }
    } else {
      // Rapid fuel regen whenever thrusters are off!
      this.fuel = Math.min(1.0, this.fuel + 0.45 * dt);

      if (state.grounded) {
        const cruiseSpeed = 17.5;
        const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
        const vUp = getVelUp(state, _gravUp);
        if (hasWish) {
          if (horizSpeed > 1.2) {
            const nextSpeed =
              horizSpeed < cruiseSpeed
                ? Math.min(cruiseSpeed, horizSpeed + 40 * dt)
                : horizSpeed * Math.exp(-0.8 * dt);
            _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
            _horizVel.lerp(_targetHoriz, 1 - Math.exp(-9.5 * dt));
            if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
          } else {
            _horizVel.addScaledVector(_wishDir, 42 * dt);
          }
          targetLean = input.moveX * 0.45;
        } else {
          _horizVel.multiplyScalar(Math.exp(-9.5 * dt));
        }
        state.velocity.copy(_horizVel).addScaledVector(_gravUp, vUp);
        state.velocity.addScaledVector(_gravityVec, dt);
      } else {
        // Unpowered freefall: zero passive air control (use thrusters to steer!)
        state.velocity.addScaledVector(_gravityVec, dt);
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

    const pct = Math.round(this.fuel * 100);
    if (hoverBrakeHeld) {
      state.subStateLabel = `HOVER LOCK · ${pct}%`;
    } else if (thrustHeld) {
      state.subStateLabel = `JET THRUST · ${pct}%`;
    } else {
      state.subStateLabel = `JET · ${pct}%`;
    }

    state.jetThrusting = isJetActive;
    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += ((hoverBrakeHeld ? 0.35 : 0) - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = isJetActive || state.speed > 26;
  }
}
