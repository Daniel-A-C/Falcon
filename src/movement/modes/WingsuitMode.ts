import * as THREE from 'three';
import {
  ColliderFlags,
  createCapsuleResult,
  createRaycastHit,
} from '../../physics/Collider';
import { stepBaseLocomotion } from '../BaseLocomotion';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camAimDir = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _noseDir = new THREE.Vector3();
const _wingRight = new THREE.Vector3();
const _toAnchor = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _proxDir = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _rayHit = createRaycastHit();
const _proxHit = createRaycastHit();

const GRAPPLE_RANGE = 185;
const MIN_GLIDE_SPEED = 32;
const CRUISE_GLIDE_SPEED = 48;
const MAX_GLIDE_SPEED = 96;
const CHUTE_DEPLOY_TIME = 0.45;
const CHUTE_STOW_TIME = 0.38;

type FlightTransition = 'none' | 'deploying-chute' | 'stowing-chute';

/**
 * Mode 3 (Sky Blue): High-Velocity Wingsuit & Speed-Wing Parachute.
 * - Speed-vs-Control trade-off: barreling forward at 115–345 km/h with heavy,
 *   bank-driven wide turning arcs and committed pitch inertia.
 * - `L2 / ZL / RMB` toggles Wingsuit <-> Parachute with a realistic deployment/cut
 *   time-loss window (prevents instant spam-switching).
 * - `R1 / R / Q`: Long-range 185m Just Cause 3 Grapple Slingshot / Kite Climb.
 * - `R2 / ZR / LMB`: Aero-Dash forward pulse.
 * - `L3 / Shift`: Steep Arkham Dive-Bomb.
 */
export class WingsuitMode implements MovementMode {
  public readonly id = 'wingsuit' as const;
  public readonly name = 'Wingsuit';
  public readonly shortName = 'Wingsuit';
  public readonly bank = 0 as const;
  public readonly faceSlot = 2 as const;
  public readonly color = '#3b82f6';
  public readonly accentColor = '#93c5fd';
  public readonly controls = {
    primary: 'Aero-Dash',
    secondary: 'Toggle Chute',
    utility: 'Grapple 185m',
  };
  public readonly implemented = true;

  private gliding = false;
  private parachuting = false;
  private transition: FlightTransition = 'none';
  private transitionTimer = 0;

  private flightYaw = 0;
  private flightPitch = -0.08;
  private pitchVel = 0;
  private bankAngle = 0;
  private airSpeed = CRUISE_GLIDE_SPEED;

  private dashCooldown = 0;
  private jukeCooldown = 0;
  private jukeRollImpulse = 0;
  private thermalAudioTimer = 0;
  private proxWhooshCooldown = 0;

  // Cross-mode Just Cause 3 long-range grapple slingshot (R1)
  private grappleActive = false;
  private readonly grappleAnchor = new THREE.Vector3();

  public onEnter(ctx: ModeContext): void {
    const { state } = ctx;
    this.dashCooldown = 0;
    this.jukeCooldown = 0;
    this.jukeRollImpulse = 0;
    this.thermalAudioTimer = 0;
    this.proxWhooshCooldown = 0;
    this.grappleActive = false;
    this.parachuting = false;
    this.transition = 'none';
    this.transitionTimer = 0;
    this.pitchVel = 0;
    this.bankAngle = 0;

    if (!state.grounded) {
      this.enterGlideFromVelocity(ctx);
    } else {
      this.gliding = false;
    }
    this.syncVisualFlags(state);
  }

  public onExit(ctx: ModeContext): void {
    this.gliding = false;
    this.parachuting = false;
    this.transition = 'none';
    this.transitionTimer = 0;
    this.grappleActive = false;
    ctx.state.wingsOpen = false;
    ctx.state.chuteOpen = false;
    ctx.state.flightPitch = 0;
    ctx.state.tetherActive = false;
    ctx.state.grappleTargetInRange = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.jukeCooldown = Math.max(0, this.jukeCooldown - dt);
    this.thermalAudioTimer = Math.max(0, this.thermalAudioTimer - dt);
    this.proxWhooshCooldown = Math.max(0, this.proxWhooshCooldown - dt);
    this.jukeRollImpulse *= Math.exp(-7.0 * dt);

    camera.getForwardXZ(_camForward);
    camera.getRightXZ(_camRight);
    camera.camera.getWorldDirection(_camAimDir);

    // 1. Long-range 185m pinpoint R1 Grapple probe
    _rayOrigin.copy(camera.camera.position);
    const aimHit =
      world.raycast(_rayOrigin, _camAimDir, GRAPPLE_RANGE, _rayHit, ColliderFlags.SOLID) &&
      _rayHit.distance > 4.0;
    state.grappleTargetInRange = aimHit;

    // 2. Grounded baseline (run + jump off cliffs -> X pops wings!)
    if (state.grounded && !this.gliding && !this.parachuting && this.transition === 'none') {
      this.grappleActive = false;
      state.tetherActive = false;
      stepBaseLocomotion(dt, ctx, { walkSpeed: 18.0, jumpSpeed: 15.0 });
      this.syncVisualFlags(state);
      return;
    }

    // 3. Mode-Switch Toggle (L2 / ZL / RMB) with realistic deployment / cut time-loss!
    if (input.actions.secondary.justPressed && this.transition === 'none') {
      if (this.parachuting) {
        // Cut chute -> brief freefall drop before wings snap open
        this.parachuting = false;
        this.gliding = false;
        this.transition = 'stowing-chute';
        this.transitionTimer = CHUTE_STOW_TIME;
        ctx.audio?.playGrappleRelease();
      } else {
        // Pop chute -> brief deployment drag/drop before canopy blooms fully
        this.gliding = false;
        this.parachuting = false;
        this.transition = 'deploying-chute';
        this.transitionTimer = CHUTE_DEPLOY_TIME;
        ctx.audio?.playWhoosh(0.8);
      }
    }

    // Tick active transition delay
    if (this.transition !== 'none') {
      this.transitionTimer -= dt;
      if (this.transitionTimer <= 0) {
        const finished = this.transition;
        this.transition = 'none';
        this.transitionTimer = 0;
        if (finished === 'deploying-chute') {
          this.parachuting = true;
          this.gliding = false;
          ctx.audio?.playWingSnap();
        } else {
          this.enterGlideFromVelocity(ctx);
        }
      }
    }

    // X toggles Wingsuit <-> Freefall when not parachuting or mid-transition
    if (!this.parachuting && this.transition === 'none' && input.actions.jump.justPressed) {
      if (this.gliding) {
        this.gliding = false;
        ctx.audio?.playGrappleRelease();
      } else {
        this.enterGlideFromVelocity(ctx);
      }
    }

    // 4. Cross-mode 185m Just Cause 3 Grapple Slingshot (R1 / Q)
    if (input.actions.utility.justPressed && !this.grappleActive && aimHit) {
      this.grappleActive = true;
      this.grappleAnchor.copy(_rayHit.point);
      state.tetherActive = true;
      state.tetherAnchor.copy(this.grappleAnchor);
      state.tetherColor = '#ef4444';
      camera.addZoomKick(0.75);
      ctx.audio?.playGrappleFire();
    } else if (!input.actions.utility.pressed && this.grappleActive) {
      if (this.gliding) {
        this.airSpeed = Math.min(MAX_GLIDE_SPEED, this.airSpeed + 12);
        this.flightPitch = Math.max(this.flightPitch, 0.06);
        camera.addZoomKick(0.85);
        ctx.audio?.playWhoosh(1.2);
      }
      this.grappleActive = false;
      state.tetherActive = false;
      ctx.audio?.playGrappleRelease();
    }

    // 5. Thermal Updraft Check
    const thermalLift = world.sampleThermalLift(state.position);
    if (thermalLift > 0) {
      if (this.gliding) {
        this.flightPitch = Math.min(0.65, this.flightPitch + 1.1 * dt);
        this.airSpeed = Math.min(MAX_GLIDE_SPEED, this.airSpeed + 12 * dt);
      }
      if (this.thermalAudioTimer <= 0) {
        ctx.audio?.playThermalLift();
        this.thermalAudioTimer = 0.28;
      }
    }

    // 6. Active Flight Sub-State Physics
    let targetLean = 0;

    if (this.transition !== 'none') {
      // --- DEPLOYING / CUTTING TRANSITION (Time-loss freefall drop + drag!) ---
      state.velocity.addScaledVector(
        state.gravityDir,
        state.gravityStrength * state.gravityScale * dt,
      );
      if (this.transition === 'deploying-chute') {
        // Canopy unfurling creates growing air drag before locking in
        state.velocity.multiplyScalar(Math.exp(-1.4 * dt));
      }
      targetLean = input.moveX * 0.35;
    } else if (this.parachuting) {
      // --- SPEED-WING PARACHUTE (Forward parasail + pull-back landing flare + Kite Climb!) ---
      const forwardIntent = input.moveY;
      const targetHorizSpeed =
        forwardIntent < -0.25
          ? 7.5
          : Math.max(
              state.horizontalSpeed * Math.exp(-0.22 * dt),
              26.0 + Math.max(0, forwardIntent) * 10.0,
            );

      _wishDir
        .set(0, 0, 0)
        .addScaledVector(_camForward, Math.max(0.35, input.moveY + 0.65))
        .addScaledVector(_camRight, input.moveX);
      if (_wishDir.lengthSq() > 0.001) _wishDir.normalize();

      const blend = 1 - Math.exp(-3.4 * dt);
      state.velocity.x += (_wishDir.x * targetHorizSpeed - state.velocity.x) * blend;
      state.velocity.z += (_wishDir.z * targetHorizSpeed - state.velocity.z) * blend;

      const targetVy = thermalLift > 0 ? 26.0 : -4.2;
      state.velocity.y += (targetVy - state.velocity.y) * (1 - Math.exp(-5.0 * dt));

      if (this.grappleActive) {
        _toAnchor.subVectors(this.grappleAnchor, state.position);
        const dist = _toAnchor.length();
        if (dist < 5.0) {
          this.grappleActive = false;
          state.tetherActive = false;
          ctx.audio?.playGrappleRelease();
        } else {
          _toAnchor.divideScalar(dist);
          state.velocity.addScaledVector(_toAnchor, 48 * dt);
          state.velocity.y += 26 * dt;
        }
      }

      targetLean = input.moveX * 0.6;
      if (state.horizontalSpeed > 2.0) {
        state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
      }
    } else if (this.gliding) {
      // --- HEAVY HIGH-SPEED WINGSUIT (Blistering forward momentum, limited bank-driven turning!) ---
      const steepDive = input.actions.dive.pressed;

      // Committed pitch inertia: pitching up or down takes real anticipation
      let targetPitchRate = 0;
      if (steepDive) {
        targetPitchRate = (-1.12 - this.flightPitch) * 3.8;
        if (Math.abs(input.lookY) < 0.15) {
          camera.nudgePitch(0.82, 4.5, dt);
        }
      } else if (Math.abs(input.moveY) > 0.08) {
        targetPitchRate = -input.moveY * 1.25;
      } else {
        targetPitchRate = (-0.08 - this.flightPitch) * 0.85;
      }

      this.pitchVel += (targetPitchRate - this.pitchVel) * (1 - Math.exp(-5.5 * dt));
      this.flightPitch += this.pitchVel * dt;

      if (this.airSpeed < MIN_GLIDE_SPEED + 2 && this.flightPitch > -0.1) {
        this.flightPitch -= 1.1 * dt;
      }
      this.flightPitch = THREE.MathUtils.clamp(this.flightPitch, -1.16, 0.92);

      // Bank-driven wide turning (limited air control — faster = wider turn radius!)
      const targetBank = input.moveX * 1.0;
      this.bankAngle += (targetBank - this.bankAngle) * (1 - Math.exp(-3.4 * dt));
      const speedTurnScale = THREE.MathUtils.clamp(48 / Math.max(32, this.airSpeed), 0.52, 1.0);
      const turnRate = 0.78 * speedTurnScale;
      this.flightYaw -= this.bankAngle * turnRate * dt;
      targetLean = this.bankAngle * 1.65 + this.jukeRollImpulse;

      if (!input.lookIsDelta && Math.abs(input.lookX) < 0.12) {
        camera.nudgeYaw(this.flightYaw, 2.6, dt);
      }

      // Aggressive energy trading + forward drive toward cruise speed
      const sinP = Math.sin(this.flightPitch);
      if (sinP < 0) {
        this.airSpeed += -sinP * (steepDive ? 95 : 68) * dt;
      } else {
        this.airSpeed -= sinP * 32 * dt;
      }
      if (this.airSpeed < CRUISE_GLIDE_SPEED && sinP <= 0.15) {
        this.airSpeed += 14 * dt;
      }

      // R2 Aero-Dash (+26 m/s forward pulse)
      if (input.actions.primary.justPressed && this.dashCooldown <= 0) {
        this.airSpeed = Math.min(MAX_GLIDE_SPEED, this.airSpeed + 26);
        this.dashCooldown = 0.85;
        camera.addZoomKick(1.25);
        ctx.audio?.playWhoosh(1.4);
      }

      // Subtle Wing-Tilt Roll Nudge (Square = Left roll, Circle = Right roll)
      if (this.jukeCooldown <= 0 && (input.actions.faceLeft.justPressed || input.actions.faceRight.justPressed)) {
        const dirSign = input.actions.faceRight.justPressed ? 1 : -1;
        this.flightYaw -= dirSign * 0.09;
        this.jukeRollImpulse = dirSign * 1.8;
        this.jukeCooldown = 0.55;
        ctx.audio?.playWhoosh(0.95);
      }

      // 185m Just Cause 3 Mid-Glide Grapple Slingshot!
      if (this.grappleActive) {
        _toAnchor.subVectors(this.grappleAnchor, state.position);
        const dist = _toAnchor.length();
        if (dist < 6.0) {
          this.grappleActive = false;
          state.tetherActive = false;
          this.airSpeed = Math.min(MAX_GLIDE_SPEED, this.airSpeed + 14);
          this.flightPitch = Math.max(this.flightPitch, 0.14);
          camera.addZoomKick(1.0);
          ctx.audio?.playWhoosh(1.3);
        } else {
          _toAnchor.divideScalar(dist);
          this.airSpeed = Math.min(MAX_GLIDE_SPEED, this.airSpeed + 68 * dt);
          const anchorYaw = Math.atan2(-_toAnchor.x, -_toAnchor.z);
          const diff = normalizeAngle(anchorYaw - this.flightYaw);
          this.flightYaw += diff * (1 - Math.exp(-2.2 * dt));
        }
      }

      // Multi-Direction Superflight Proximity Rush
      _wingRight.set(Math.cos(this.flightYaw), 0, -Math.sin(this.flightYaw));
      let nearMiss = false;
      _proxDir.set(0, -1, 0);
      if (world.raycast(state.position, _proxDir, 6.5, _proxHit, ColliderFlags.SOLID)) {
        nearMiss = true;
      } else if (world.raycast(state.position, _wingRight, 6.5, _proxHit, ColliderFlags.SOLID)) {
        nearMiss = true;
      } else {
        _proxDir.copy(_wingRight).negate();
        if (world.raycast(state.position, _proxDir, 6.5, _proxHit, ColliderFlags.SOLID)) {
          nearMiss = true;
        }
      }

      if (nearMiss) {
        this.airSpeed = Math.min(MAX_GLIDE_SPEED, this.airSpeed + 18 * dt);
        camera.addZoomKick(0.5);
        if (this.proxWhooshCooldown <= 0) {
          ctx.audio?.playWhoosh(1.25);
          this.proxWhooshCooldown = 0.55;
        }
      }

      const drag = this.airSpeed > 64 ? 0.1 + (this.airSpeed - 64) * 0.008 : 0.04;
      this.airSpeed *= Math.exp(-drag * dt);
      this.airSpeed = THREE.MathUtils.clamp(this.airSpeed, MIN_GLIDE_SPEED, MAX_GLIDE_SPEED);

      const cosP = Math.cos(this.flightPitch);
      _noseDir.set(
        -Math.sin(this.flightYaw) * cosP,
        sinP,
        -Math.cos(this.flightYaw) * cosP,
      );
      state.velocity.copy(_noseDir).multiplyScalar(this.airSpeed);
      if (thermalLift > 0) {
        state.velocity.y += 18.0;
      } else {
        state.velocity.y -= 1.8;
      }

      state.facingYaw = this.flightYaw;
    } else {
      // --- FREEFALL (Wings folded) ---
      state.velocity.addScaledVector(
        state.gravityDir,
        state.gravityStrength * state.gravityScale * dt,
      );
      if (input.actions.dive.pressed && state.gravityScale > 0) {
        state.velocity.addScaledVector(state.gravityDir, 75 * dt);
      }
    }

    // 7. Integrate & Swept Sub-Stepped CollisionWorld Resolve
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

    if (state.grounded) {
      if (this.gliding || this.parachuting) {
        ctx.audio?.playLand(Math.abs(state.velocity.y), false);
      }
      this.gliding = false;
      this.parachuting = false;
      this.transition = 'none';
      this.transitionTimer = 0;
      this.grappleActive = false;
      state.tetherActive = false;
      const vn = state.velocity.dot(state.groundNormal);
      if (vn < 0) state.velocity.addScaledVector(state.groundNormal, -vn);
    }

    if (state.wallHit) {
      const vWall = state.velocity.dot(state.wallNormal);
      if (vWall < 0) state.velocity.addScaledVector(state.wallNormal, -vWall);
      if (this.gliding && state.horizontalSpeed > 3) {
        this.flightYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
      }
    }

    // 8. Visual Pose & Sub-State HUD
    const poseBlend = 1 - Math.exp(-10 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += ((this.gliding ? 0.6 : 0) - state.visualCrouch) * poseBlend;
    state.isSkiing = false;
    this.syncVisualFlags(state);
  }

  private enterGlideFromVelocity(ctx: ModeContext): void {
    const { state, camera } = ctx;
    this.gliding = true;
    this.parachuting = false;
    this.pitchVel = 0;
    this.bankAngle = 0;

    const speed = state.speed;
    this.airSpeed = THREE.MathUtils.clamp(
      Math.max(speed, CRUISE_GLIDE_SPEED),
      MIN_GLIDE_SPEED,
      MAX_GLIDE_SPEED,
    );

    if (state.horizontalSpeed > 2.0) {
      this.flightYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
      this.flightPitch = THREE.MathUtils.clamp(
        Math.atan2(state.velocity.y, state.horizontalSpeed),
        -0.95,
        0.75,
      );
    } else {
      this.flightYaw = camera.yaw;
      this.flightPitch = -0.14;
    }

    camera.addZoomKick(0.9);
    ctx.audio?.playWingSnap();
    ctx.audio?.playWhoosh(1.1);
  }

  private syncVisualFlags(state: ModeContext['state']): void {
    state.wingsOpen = this.gliding;
    state.chuteOpen = this.parachuting;
    state.flightPitch = this.gliding ? this.flightPitch : 0;

    if (this.transition === 'deploying-chute') {
      state.subStateLabel = 'DEPLOYING...';
    } else if (this.transition === 'stowing-chute') {
      state.subStateLabel = 'CUTTING...';
    } else if (this.parachuting) {
      state.subStateLabel = this.grappleActive ? 'KITE CLIMB' : 'SPEED CHUTE';
    } else if (this.gliding) {
      state.subStateLabel = this.grappleActive ? 'SLINGSHOT' : 'WINGSUIT';
    } else {
      state.subStateLabel = '';
    }
  }
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
