import * as THREE from 'three';
import {
  type Collider,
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

interface WebLine {
  active: boolean;
  anchor: THREE.Vector3;
  colliderId: number;
  ropeLength: number;
  occludedTime: number;
  isPinpoint: boolean;
}

type FlashHand = 'right' | 'left' | 'both';

function createWebLine(): WebLine {
  return {
    active: false,
    anchor: new THREE.Vector3(),
    colliderId: -1,
    ropeLength: 0,
    occludedTime: 0,
    isPinpoint: false,
  };
}

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camAimDir = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _toAnchor = new THREE.Vector3();
const _tangentFwd = new THREE.Vector3();
const _queryMin = new THREE.Vector3();
const _queryMax = new THREE.Vector3();
const _candidatePt = new THREE.Vector3();
const _bestAnchor = new THREE.Vector3();
const _toCand = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _losDir = new THREE.Vector3();
const _wallRight = new THREE.Vector3();
const _wallWish = new THREE.Vector3();
const _wallProbeDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3(0, 1, 0);
const _idealSwingPt = new THREE.Vector3();
const _planeDelta = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _rayHit = createRaycastHit();
const _losHit = createRaycastHit();
const _wallProbeHit = createRaycastHit();
const _queryResults: Collider[] = [];

const SWING_SEARCH_RADIUS = 84;
const SWING_MIN_DIST = 8;
const SWING_MAX_DIST = 84;
const SWING_MIN_ROPE = 4.0;
const PINPOINT_RANGE = 90;
const ZIP_SEARCH_RADIUS = 48;

/**
 * Mode 1 (Crimson Red): Dual-Hand Spider-Man Web Swinging + Dynamic Wall-Running.
 * - `L2 / ZL / RMB`: Left-Hand Web · `R2 / ZR / LMB`: Right-Hand Web (dual-web supported!)
 * - Line-of-sight web-break prevents clipping through buildings.
 * - `R1 / R / Q`: Pinpoint crosshair grapple OR aggressive reel-in + SFX while swinging.
 * - `L3 / Shift`: High-power Dive-Bomb (+58 m/s² downward!).
 * - Automatic multi-directional Wall-Running (up, down, lateral) preserving momentum + Roof Auto-Vault.
 * - `✕ / Space`: Ground Jump · Aggressive Wall-Kick (on wall or impact grace) · Swing Launch ·
 *   Aggressive Arm-Over-Arm Vertical Up-Zip (Right -> Left -> Right)!
 * - `◻ / Z`: Ground Momentum Catch (instant web-brake) · Aggressive Arm-Over-Arm Down-Zip!
 * - `◯ / X`: Horizontal Directional Web-Zip along Left Stick!
 */
export class WebSwingMode implements MovementMode {
  public readonly id = 'web-swing' as const;
  public readonly name = 'Web Swing';
  public readonly shortName = 'Swing';
  public readonly bank = 0 as const;
  public readonly faceSlot = 0 as const;
  public readonly color = '#ef4444';
  public readonly accentColor = '#fca5a5';
  public readonly controls = {
    primary: 'R-Web',
    secondary: 'L-Web',
    utility: 'Pinpoint / Reel',
  };
  public readonly implemented = true;

  private readonly leftWeb = createWebLine();
  private readonly rightWeb = createWebLine();
  private bestColliderId = -1;

  // Dynamic Wall-Run & Wall-Kick state
  private wallRunning = false;
  private readonly activeWallNormal = new THREE.Vector3();
  private wallCoyoteTimer = 0;
  private wallKickLockout = 0;
  private wallStepTimer = 0;

  // Arm-over-arm zip alternation (1 = Right hand, -1 = Left hand)
  private nextZipHand: 1 | -1 = 1;
  private zipCooldown = 0;
  private reelAudioTimer = 0;
  private swingWhooshCooldown = 0;
  private prevVy = 0;

  private flashTimer = 0;
  private flashHand: FlashHand = 'right';
  private readonly flashPointA = new THREE.Vector3();
  private readonly flashPointB = new THREE.Vector3();

  public onEnter(ctx: ModeContext): void {
    this.leftWeb.active = false;
    this.rightWeb.active = false;
    this.wallRunning = false;
    this.wallCoyoteTimer = 0;
    this.wallKickLockout = 0;
    this.zipCooldown = 0;
    this.reelAudioTimer = 0;
    this.flashTimer = 0;
    this.nextZipHand = 1;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.subStateLabel = '';
  }

  public onExit(ctx: ModeContext): void {
    this.leftWeb.active = false;
    this.rightWeb.active = false;
    this.wallRunning = false;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.grappleTargetInRange = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.zipCooldown = Math.max(0, this.zipCooldown - dt);
    this.reelAudioTimer = Math.max(0, this.reelAudioTimer - dt);
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    this.wallCoyoteTimer = Math.max(0, this.wallCoyoteTimer - dt);
    this.wallKickLockout = Math.max(0, this.wallKickLockout - dt);
    this.wallStepTimer = Math.max(0, this.wallStepTimer - dt);
    this.swingWhooshCooldown = Math.max(0, this.swingWhooshCooldown - dt);

    // 1. Coyote timer
    if (state.grounded) {
      state.coyoteTimer = 0.13;
      this.wallRunning = false;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    // 2. Camera-relative wish direction in current 3D gravity plane!
    getGravityUp(state, _gravUp);
    camera.getForwardInGravityPlane(_camForward);
    camera.getRightInGravityPlane(_camRight);
    camera.getAimDirection3D(_camAimDir);
    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    if (_wishDir.lengthSq() > 1) {
      _wishDir.normalize();
    }
    const hasWish = _wishDir.lengthSq() > 0.01;

    // 3. Crosshair pinpoint probe for reticle feedback (R1)
    _rayOrigin.copy(camera.camera.position);
    const pinpointHit =
      world.raycast(_rayOrigin, _camAimDir, PINPOINT_RANGE, _rayHit, ColliderFlags.SOLID) &&
      _rayHit.distance > 3.5;
    state.grappleTargetInRange = pinpointHit;

    // 4. Independent Left Web (L2 / secondary) & Right Web (R2 / primary)
    this.handleHandWeb(
      this.leftWeb,
      -1,
      input.actions.secondary.justPressed,
      input.actions.secondary.pressed,
      ctx,
    );
    this.handleHandWeb(
      this.rightWeb,
      1,
      input.actions.primary.justPressed,
      input.actions.primary.pressed,
      ctx,
    );

    if (this.leftWeb.active || this.rightWeb.active) {
      this.wallRunning = false;
    }

    // 5. R1 (utility): Pinpoint Crosshair Grapple (when not swinging) OR Aggressive Reel-In
    const anyStandardSwing =
      (this.leftWeb.active && !this.leftWeb.isPinpoint) ||
      (this.rightWeb.active && !this.rightWeb.isPinpoint);

    if (!anyStandardSwing) {
      if (input.actions.utility.justPressed && !this.rightWeb.active && pinpointHit) {
        this.rightWeb.active = true;
        this.rightWeb.anchor.copy(_rayHit.point);
        this.rightWeb.colliderId = _rayHit.colliderId;
        this.rightWeb.ropeLength = Math.max(
          SWING_MIN_ROPE,
          state.position.distanceTo(_rayHit.point),
        );
        this.rightWeb.occludedTime = 0;
        this.rightWeb.isPinpoint = true;
        this.wallRunning = false;
        if (state.grounded) {
          state.velocity.addScaledVector(state.gravityDir, -5.0);
          state.grounded = false;
        }
        ctx.audio?.playGrappleFire();
      } else if (!input.actions.utility.pressed && this.rightWeb.active && this.rightWeb.isPinpoint) {
        this.rightWeb.active = false;
        this.rightWeb.isPinpoint = false;
        ctx.audio?.playGrappleRelease();
      }
    }

    const anySwinging = this.leftWeb.active || this.rightWeb.active;

    if (anySwinging && input.actions.utility.pressed) {
      const isAggressiveReel = anyStandardSwing;
      const shortenSpeed = isAggressiveReel ? 38 : 14;
      const pullAccel = isAggressiveReel ? 34 : 20;

      if (this.leftWeb.active) {
        this.leftWeb.ropeLength = Math.max(
          SWING_MIN_ROPE,
          this.leftWeb.ropeLength - shortenSpeed * dt,
        );
        _toAnchor.subVectors(this.leftWeb.anchor, state.position).normalize();
        state.velocity.addScaledVector(_toAnchor, pullAccel * dt);
      }
      if (this.rightWeb.active) {
        this.rightWeb.ropeLength = Math.max(
          SWING_MIN_ROPE,
          this.rightWeb.ropeLength - shortenSpeed * dt,
        );
        _toAnchor.subVectors(this.rightWeb.anchor, state.position).normalize();
        state.velocity.addScaledVector(_toAnchor, pullAccel * dt);
      }

      if (isAggressiveReel && this.reelAudioTimer <= 0) {
        ctx.audio?.playReelTick();
        this.reelAudioTimer = 0.085;
      }
    }

    // 6. Face Button X (jump):
    //    Priority: Swinging Launch > Wall-Kick (active or impact grace) > Ground Jump > Arm-Over-Arm Up-Zip!
    if (input.actions.jump.justPressed) {
      if (anySwinging) {
        this.leftWeb.active = false;
        this.rightWeb.active = false;
        this.rightWeb.isPinpoint = false;
        state.velocity.addScaledVector(state.gravityDir, -12.0);
        const launchDir = hasWish ? _wishDir : _camForward;
        state.velocity.addScaledVector(launchDir, 8.5);
        camera.addZoomKick(1.0);
        ctx.audio?.playSwingLaunch();
        ctx.audio?.playWhoosh(1.0);
      } else if (this.wallRunning || this.wallCoyoteTimer > 0) {
        // AGGRESSIVE WALL-KICK: preserves & boosts tangential speed + launches outward & upward!
        const wn = this.activeWallNormal;
        // Remove any velocity pointing into the wall, keep all tangential momentum
        const vInto = state.velocity.dot(wn);
        if (vInto < 0) state.velocity.addScaledVector(wn, -vInto);

        state.velocity.addScaledVector(wn, 18.5);
        clampMinVelUp(state, _gravUp, Math.max(getVelUp(state, _gravUp) * 0.45 + 16.5, 16.5));
        const boostDir = hasWish ? _wishDir : _camForward;
        state.velocity.addScaledVector(boostDir, 8.0);

        this.wallRunning = false;
        this.wallCoyoteTimer = 0;
        this.wallKickLockout = 0.22;
        camera.addZoomKick(1.1);
        ctx.audio?.playWallKick();
      } else if (state.coyoteTimer > 0) {
        // Grounded Jump along _gravUp!
        clampMinVelUp(state, _gravUp, 14.5);
        ctx.audio?.playJump(false);
        state.grounded = false;
        state.coyoteTimer = 0;
      } else if (this.zipCooldown <= 0) {
        // AGGRESSIVE ARM-OVER-ARM GRAVITY-UP ZIP (Right -> Left -> Right!)
        const hand = this.nextZipHand;
        if (this.findDirectionalZipAnchor(ctx, _gravUp, hand, _bestAnchor)) {
          setVelUp(state, _gravUp, Math.max(getVelUp(state, _gravUp) * 0.25 + 33, 33));
          if (hasWish) {
            state.velocity.addScaledVector(_wishDir, 5.5);
          }
          this.triggerZipFlash(_bestAnchor, null, hand === 1 ? 'right' : 'left');
          this.nextZipHand = hand === 1 ? -1 : 1;
          this.zipCooldown = 0.28;
          camera.addZoomKick(1.15);
          ctx.audio?.playWebZip();
          ctx.audio?.playWhoosh(1.2);
        }
      }
    }

    // 7. Face Button Square (faceLeft): Ground Web-Brake Catch OR Aggressive Arm-Over-Arm Down-Zip!
    if (input.actions.faceLeft.justPressed) {
      if (state.grounded) {
        this.leftWeb.active = false;
        this.rightWeb.active = false;
        this.wallRunning = false;
        state.velocity.set(0, 0, 0);
        const gA = state.position.clone().addScaledVector(_gravUp, -0.9).addScaledVector(_camRight, -1.4);
        const gB = state.position.clone().addScaledVector(_gravUp, -0.9).addScaledVector(_camRight, 1.4);
        this.triggerZipFlash(gA, gB, 'both');
        ctx.audio?.playGroundCatch();
      } else if (this.zipCooldown <= 0) {
        this.leftWeb.active = false;
        this.rightWeb.active = false;
        this.wallRunning = false;
        const hand = this.nextZipHand;
        if (this.findDirectionalZipAnchor(ctx, state.gravityDir, hand, _bestAnchor)) {
          setVelUp(state, _gravUp, Math.min(getVelUp(state, _gravUp) * 0.25 - 42, -44));
          this.triggerZipFlash(_bestAnchor, null, hand === 1 ? 'right' : 'left');
          this.nextZipHand = hand === 1 ? -1 : 1;
          this.zipCooldown = 0.28;
          camera.addZoomKick(1.15);
          ctx.audio?.playWebZip();
          ctx.audio?.playWhoosh(1.25);
        }
      }
    }

    // 8. Face Button Circle (faceRight): Horizontal Directional Web-Zip along Left Stick!
    if (input.actions.faceRight.justPressed && this.zipCooldown <= 0) {
      const zipDir = hasWish ? _wishDir : _camForward;
      const hand = this.nextZipHand;
      if (this.findDirectionalZipAnchor(ctx, zipDir, hand, _bestAnchor)) {
        this.leftWeb.active = false;
        this.rightWeb.active = false;
        this.wallRunning = false;
        const curTang = getTangentVelocity(state, _gravUp, _horizVel);
        const speed = Math.max(curTang + 12, 32);
        const vUp = Math.max(getVelUp(state, _gravUp), 5.0);
        state.velocity.copy(zipDir).multiplyScalar(speed).addScaledVector(_gravUp, vUp);
        state.grounded = false;
        this.triggerZipFlash(_bestAnchor, null, hand === 1 ? 'right' : 'left');
        this.nextZipHand = hand === 1 ? -1 : 1;
        this.zipCooldown = 0.42;
        camera.addZoomKick(1.0);
        ctx.audio?.playWebZip();
        ctx.audio?.playWhoosh(1.1);
      }
    }

    // 9. Gravity + Physics Sub-States (Swing / Wall-Run / Ground Run / Dive-Airborne)
    // Weighty 1.48x gravity in Web Swing for crisp, fast pendulum arcs
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.48);

    const stillSwinging = this.leftWeb.active || this.rightWeb.active;
    const diving = !state.grounded && !stillSwinging && !this.wallRunning && input.actions.dive.pressed;
    let targetLean = 0;

    if (stillSwinging) {
      state.velocity.addScaledVector(_gravityVec, dt);

      const inputDir = hasWish ? _wishDir : _camForward;
      const primaryWeb = this.rightWeb.active ? this.rightWeb : this.leftWeb;
      _toAnchor.subVectors(primaryWeb.anchor, state.position);
      const d = _toAnchor.length();
      if (d > 0.001) {
        _toAnchor.divideScalar(d);
        const inDotRope = inputDir.dot(_toAnchor);
        _tangentFwd.copy(inputDir).addScaledVector(_toAnchor, -inDotRope);
        if (_tangentFwd.lengthSq() > 0.001) {
          _tangentFwd.normalize();
          const pumpStrength = hasWish ? 20.0 : 8.0;
          if (state.speed < 52) {
            state.velocity.addScaledVector(_tangentFwd, pumpStrength * dt);
          }
        }
        targetLean = THREE.MathUtils.clamp(-_toAnchor.dot(_camRight) * 1.15, -1, 1);
      }

      // High-speed swing-bottom whoosh!
      const curVelUp = getVelUp(state, _gravUp);
      if (this.prevVy < -2 && curVelUp >= 0 && state.speed > 26 && this.swingWhooshCooldown <= 0) {
        ctx.audio?.playWhoosh(Math.min(1.4, state.speed / 30));
        camera.addZoomKick(0.55);
        this.swingWhooshCooldown = 0.7;
      }

      if (state.gravityDir.y < -0.5 && state.position.y < 3.2 && curVelUp < 0) {
        if (this.leftWeb.active && this.leftWeb.ropeLength > SWING_MIN_ROPE + 2) {
          this.leftWeb.ropeLength -= 7.5 * dt;
        }
        if (this.rightWeb.active && this.rightWeb.ropeLength > SWING_MIN_ROPE + 2) {
          this.rightWeb.ropeLength -= 7.5 * dt;
        }
      }

      this.constrainWebVelocity(this.leftWeb, state);
      this.constrainWebVelocity(this.rightWeb, state);

      if (state.speed > 60) {
        state.velocity.multiplyScalar(Math.exp(-(state.speed - 60) * 0.01 * dt));
      }
    } else if (this.wallRunning) {
      // --- DYNAMIC MULTI-DIRECTIONAL WALL-RUNNING (relative to _gravUp!) ---
      const wn = this.activeWallNormal;
      _wallRight.crossVectors(_gravUp, wn);
      if (_wallRight.lengthSq() > 1e-5) _wallRight.normalize();

      const vDotN = state.velocity.dot(wn);
      state.velocity.addScaledVector(wn, -vDotN);

      _wallWish.set(0, 0, 0);
      if (hasWish) {
        const lateral = _wishDir.dot(_wallRight);
        const vertical = input.moveY;
        _wallWish
          .addScaledVector(_wallRight, lateral)
          .addScaledVector(_gravUp, vertical);
        if (_wallWish.lengthSq() > 1) _wallWish.normalize();

        const curSpeed = state.speed;
        const targetSpeed = Math.max(curSpeed * Math.exp(-0.25 * dt), 26);
        state.velocity.lerp(_wallWish.clone().multiplyScalar(targetSpeed), 1 - Math.exp(-6.5 * dt));
        targetLean = THREE.MathUtils.clamp(-lateral * 0.85, -1, 1);
      } else {
        state.velocity.addScaledVector(_gravityVec, 0.35 * dt);
        state.velocity.multiplyScalar(Math.exp(-0.6 * dt));
      }

      state.velocity.addScaledVector(wn, -2.5 * dt);

      if (state.speed > 7 && this.wallStepTimer <= 0) {
        ctx.audio?.playWallStep();
        this.wallStepTimer = Math.max(0.11, 0.24 - state.speed * 0.004);
      }

      _wallProbeDir.copy(wn).negate();
      const stillOnWall = world.raycast(
        state.position,
        _wallProbeDir,
        state.radius + 0.75,
        _wallProbeHit,
        ColliderFlags.SOLID,
      );

      if (!stillOnWall) {
        const vUp = getVelUp(state, _gravUp);
        if (vUp > 4.0) {
          setVelUp(state, _gravUp, Math.max(vUp * 0.5, 10.5));
          state.velocity.addScaledVector(wn, -10.0);
          camera.addZoomKick(0.65);
          ctx.audio?.playWhoosh(0.95);
        }
        this.wallRunning = false;
      } else {
        if (Math.abs(_wallProbeHit.normal.dot(_gravUp)) < 0.35) {
          this.activeWallNormal.copy(_wallProbeHit.normal);
        }
        this.wallCoyoteTimer = 0.18;
      }
    } else if (state.grounded) {
      // Momentum-preserving run on ANY gravity-aligned floor, wall, or inverted ceiling!
      const runSpeed = 18.0;
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      const vUp = getVelUp(state, _gravUp);

      if (hasWish) {
        if (horizSpeed > 1.5) {
          const nextSpeed =
            horizSpeed < runSpeed
              ? Math.min(runSpeed, horizSpeed + 34 * dt)
              : horizSpeed * Math.exp(-1.1 * dt);
          _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-9 * dt));
          if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
        } else {
          _horizVel.addScaledVector(_wishDir, 38 * dt);
        }
        targetLean = input.moveX * 0.45;
      } else {
        _horizVel.multiplyScalar(Math.exp(-8.0 * dt));
      }

      state.velocity.copy(_horizVel).addScaledVector(_gravUp, vUp);
      state.velocity.addScaledVector(_gravityVec, dt);
    } else {
      // Free airborne + HIGH-POWER L3 DIVE-BOMB along `state.gravityDir`!
      state.velocity.addScaledVector(_gravityVec, dt);

      if (diving && state.gravityScale > 0) {
        const vUp = getVelUp(state, _gravUp);
        if (input.actions.dive.justPressed) {
          setVelUp(state, _gravUp, Math.min(vUp - 16, -24));
          camera.addZoomKick(0.85);
          ctx.audio?.playWhoosh(1.25);
        }
        state.velocity.addScaledVector(state.gravityDir, 95 * dt);
        if (getVelUp(state, _gravUp) < -78) setVelUp(state, _gravUp, -78);
        if (Math.abs(input.lookY) < 0.15) {
          camera.nudgePitch(0.88, 5.5, dt);
        }
      }

      if (hasWish) {
        const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
        const vUp = getVelUp(state, _gravUp);
        if (horizSpeed > 4.0) {
          _targetHoriz.copy(_wishDir).multiplyScalar(horizSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-0.42 * dt)).setLength(horizSpeed);
          state.velocity.copy(_horizVel).addScaledVector(_gravUp, vUp);
        } else {
          state.velocity.addScaledVector(_wishDir, 6.5 * dt);
        }
        targetLean = input.moveX * 0.4;
      }
    }

    this.prevVy = getVelUp(state, _gravUp);

    // 10. Integrate Position & Enforce Dual Pendulum Constraints + Gravity-Aware Swept CollisionWorld
    const wasGrounded = state.grounded;
    const preVy = getVelUp(state, _gravUp);
    const preSpeed = state.speed;
    _prevPos.copy(state.position);
    state.position.addScaledVector(state.velocity, dt);

    for (let pass = 0; pass < 2; pass++) {
      this.constrainWebPosition(this.leftWeb, state);
      this.constrainWebPosition(this.rightWeb, state);
    }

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

    if (!wasGrounded && state.grounded && preVy < -4) {
      ctx.audio?.playLand(-preVy, false);
      this.wallRunning = false;
    }

    // Seamless Wall-Run entry + impact wall-coyote grace for aggressive wall-kicks!
    if (state.wallHit && Math.abs(state.wallNormal.dot(_gravUp)) < 0.35) {
      const vWall = state.velocity.dot(state.wallNormal);
      if (vWall < 0) state.velocity.addScaledVector(state.wallNormal, -vWall);

      this.activeWallNormal.copy(state.wallNormal);
      this.wallCoyoteTimer = 0.18;

      if (
        !state.grounded &&
        !stillSwinging &&
        !this.wallRunning &&
        this.wallKickLockout <= 0 &&
        (preSpeed > 4.5 || hasWish)
      ) {
        this.wallRunning = true;
        if (Math.abs(vWall) > 6 && getVelUp(state, _gravUp) > -6) {
          state.velocity.addScaledVector(_gravUp, Math.min(10, Math.abs(vWall) * 0.45));
        }
        ctx.audio?.playWallStep();
      }
    }

    // 11. Line-of-Sight Web-Break
    this.checkLineOfSightBreak(this.leftWeb, dt, ctx);
    this.checkLineOfSightBreak(this.rightWeb, dt, ctx);

    // 12. Update Dual-Hand Tether Visuals, Sub-State & Pose
    const dualActive = this.leftWeb.active && this.rightWeb.active;

    if (this.leftWeb.active) {
      state.leftTetherActive = true;
      state.leftTetherAnchor.copy(this.leftWeb.anchor);
      state.leftTetherColor = '#ef4444';
    } else if (this.flashTimer > 0 && (this.flashHand === 'left' || this.flashHand === 'both')) {
      state.leftTetherActive = true;
      state.leftTetherAnchor.copy(this.flashHand === 'both' ? this.flashPointB : this.flashPointA);
      state.leftTetherColor = '#fca5a5';
    } else {
      state.leftTetherActive = false;
    }

    if (this.rightWeb.active) {
      state.tetherActive = true;
      state.tetherAnchor.copy(this.rightWeb.anchor);
      state.tetherColor = this.rightWeb.isPinpoint ? '#f87171' : '#ef4444';
    } else if (this.flashTimer > 0 && (this.flashHand === 'right' || this.flashHand === 'both')) {
      state.tetherActive = true;
      state.tetherAnchor.copy(this.flashPointA);
      state.tetherColor = '#fca5a5';
    } else {
      state.tetherActive = false;
    }

    if (dualActive) {
      state.subStateLabel = 'DUAL WEB';
    } else if (this.leftWeb.active) {
      state.subStateLabel = 'L-WEB';
    } else if (this.rightWeb.active) {
      state.subStateLabel = this.rightWeb.isPinpoint ? 'PINPOINT' : 'R-WEB';
    } else if (this.wallRunning) {
      state.subStateLabel = 'WALL-RUN';
    } else if (diving) {
      state.subStateLabel = 'DIVE';
    } else {
      state.subStateLabel = '';
    }

    if (this.wallRunning) {
      // Face along wall-run direction (or toward wall when climbing straight up)
      if (state.horizontalSpeed > 2.0) {
        state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
      } else {
        state.facingYaw = Math.atan2(this.activeWallNormal.x, this.activeWallNormal.z);
      }
    } else if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    const poseBlend = 1 - Math.exp(-12 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    const targetCrouch = diving ? 1.85 : this.wallRunning ? 0.55 : stillSwinging ? 0.35 : 0;
    state.visualCrouch += (targetCrouch - state.visualCrouch) * poseBlend;
    state.isSkiing = false;
  }

  private handleHandWeb(
    web: WebLine,
    side: -1 | 1,
    justPressed: boolean,
    pressed: boolean,
    ctx: ModeContext,
  ): void {
    const { state } = ctx;
    if (justPressed && !web.active) {
      if (this.findSideSwingAnchor(ctx, side, _bestAnchor)) {
        web.active = true;
        web.anchor.copy(_bestAnchor);
        web.colliderId = this.bestColliderId;
        web.ropeLength = Math.max(
          SWING_MIN_ROPE,
          state.position.distanceTo(web.anchor) * 0.94,
        );
        web.occludedTime = 0;
        web.isPinpoint = false;

        if (state.grounded) {
          state.velocity.addScaledVector(state.gravityDir, -7.5);
          state.grounded = false;
        }
        ctx.audio?.playWebShoot();
      }
    } else if (!pressed && web.active && !web.isPinpoint) {
      web.active = false;
      ctx.audio?.playGrappleRelease();
    }
  }

  private constrainWebVelocity(web: WebLine, state: ModeContext['state']): void {
    if (!web.active) return;
    _toAnchor.subVectors(web.anchor, state.position);
    const dist = _toAnchor.length();
    if (dist >= web.ropeLength && dist > 0.001) {
      _toAnchor.divideScalar(dist);
      const radialVel = state.velocity.dot(_toAnchor);
      if (radialVel < 0) {
        state.velocity.addScaledVector(_toAnchor, -radialVel);
      }
    }
  }

  private constrainWebPosition(web: WebLine, state: ModeContext['state']): void {
    if (!web.active) return;
    _toAnchor.subVectors(web.anchor, state.position);
    const dist = _toAnchor.length();
    if (dist > web.ropeLength && dist > 0.001) {
      _toAnchor.divideScalar(dist);
      state.position.copy(web.anchor).addScaledVector(_toAnchor, -web.ropeLength);
    }
  }

  private checkLineOfSightBreak(web: WebLine, dt: number, ctx: ModeContext): void {
    if (!web.active) return;
    _losDir.subVectors(web.anchor, ctx.state.position);
    const dist = _losDir.length();
    if (dist < 2.0) return;
    _losDir.divideScalar(dist);

    const hit = ctx.world.raycast(
      ctx.state.position,
      _losDir,
      dist - 0.85,
      _losHit,
      ColliderFlags.SOLID,
    );

    if (hit && _losHit.colliderId !== web.colliderId) {
      web.occludedTime += dt;
      if (web.occludedTime >= 0.05) {
        web.active = false;
        web.isPinpoint = false;
        ctx.audio?.playWebSnap();
      }
    } else {
      web.occludedTime = 0;
    }
  }

  private triggerZipFlash(
    ptA: THREE.Vector3,
    ptB: THREE.Vector3 | null,
    hand: FlashHand,
  ): void {
    this.flashPointA.copy(ptA);
    if (ptB) {
      this.flashPointB.copy(ptB);
    }
    this.flashHand = hand;
    this.flashTimer = 0.16;
  }

  /**
   * 3D Gravity-Aware Swing Anchor Resolver:
   * Searches all SWINGABLE geometry located "above" the player along `_gravUp`!
   * - Normal gravity: attaches to skyscraper walls/tops above you.
   * - Inverted gravity (+Y): attaches cleanly to the FLOOR & building undersides!
   * - Sideways gravity (+X): attaches cleanly to perpendicular skyscrapers!
   */
  private findSideSwingAnchor(
    ctx: ModeContext,
    side: -1 | 1,
    out: THREE.Vector3,
  ): boolean {
    const { state, world } = ctx;
    const p = state.position;

    _queryMin.set(
      p.x - SWING_SEARCH_RADIUS,
      p.y - SWING_SEARCH_RADIUS,
      p.z - SWING_SEARCH_RADIUS,
    );
    _queryMax.set(
      p.x + SWING_SEARCH_RADIUS,
      p.y + SWING_SEARCH_RADIUS,
      p.z + SWING_SEARCH_RADIUS,
    );

    world.queryAABB(_queryMin, _queryMax, ColliderFlags.SWINGABLE, _queryResults);

    let bestScore = -Infinity;
    let found = false;
    this.bestColliderId = -1;

    _idealSwingPt
      .copy(p)
      .addScaledVector(_camForward, 26)
      .addScaledVector(_camRight, side * 14)
      .addScaledVector(_gravUp, 18);

    for (let i = 0; i < _queryResults.length; i++) {
      const col = _queryResults[i];
      if (col.kind !== 'box') continue;

      _candidatePt.set(
        Math.max(col.min.x, Math.min(_idealSwingPt.x, col.max.x)),
        Math.max(col.min.y, Math.min(_idealSwingPt.y, col.max.y)),
        Math.max(col.min.z, Math.min(_idealSwingPt.z, col.max.z)),
      );

      _toCand.subVectors(_candidatePt, p);
      const dist = _toCand.length();
      if (dist < SWING_MIN_DIST || dist > SWING_MAX_DIST) continue;

      // Anchor must be meaningfully "above" the player along `_gravUp` (unless in Zero-G!)
      const heightAbove = _toCand.dot(_gravUp);
      if (state.gravityScale > 0.05 && heightAbove < 4.0) continue;

      _planeDelta.copy(_toCand).addScaledVector(_gravUp, -heightAbove);
      const planeLen = _planeDelta.length();
      if (planeLen < 2.0) continue;

      const forwardDot = _planeDelta.dot(_camForward) / planeLen;
      if (forwardDot < 0.08) continue;

      _losDir.copy(_toCand).divideScalar(dist);
      if (
        world.raycast(p, _losDir, dist - 0.85, _losHit, ColliderFlags.SOLID) &&
        _losHit.colliderId !== col.id
      ) {
        continue;
      }

      const sideDot = _planeDelta.dot(_camRight) / planeLen;
      const sideScore = sideDot * side;
      const distScore = 1 - Math.abs(dist - 34) / 52;
      const heightScore = Math.min(1, Math.max(0, heightAbove) / 24);

      const score = forwardDot * 2.0 + sideScore * 1.45 + distScore * 1.2 + heightScore * 0.7;
      if (score > bestScore) {
        bestScore = score;
        out.copy(_candidatePt);
        this.bestColliderId = col.id;
        found = true;
      }
    }

    return found;
  }

  /**
   * Finds nearby geometry in `dir` with arm-over-arm side preference (`preferredSide`: +1 right, -1 left).
   */
  private findDirectionalZipAnchor(
    ctx: ModeContext,
    dir: THREE.Vector3,
    preferredSide: 1 | -1,
    out: THREE.Vector3,
  ): boolean {
    const { state, world } = ctx;
    const p = state.position;

    _queryMin.set(
      p.x - ZIP_SEARCH_RADIUS,
      p.y - ZIP_SEARCH_RADIUS,
      p.z - ZIP_SEARCH_RADIUS,
    );
    _queryMax.set(
      p.x + ZIP_SEARCH_RADIUS,
      p.y + ZIP_SEARCH_RADIUS,
      p.z + ZIP_SEARCH_RADIUS,
    );
    world.queryAABB(_queryMin, _queryMax, ColliderFlags.SOLID, _queryResults);

    let bestScore = -Infinity;
    let found = false;

    const targetX = p.x + dir.x * 22 + _camRight.x * preferredSide * 10;
    const targetY = p.y + dir.y * 24;
    const targetZ = p.z + dir.z * 22 + _camRight.z * preferredSide * 10;

    for (let i = 0; i < _queryResults.length; i++) {
      const col = _queryResults[i];
      if (col.kind !== 'box') continue;

      _candidatePt.set(
        Math.max(col.min.x, Math.min(targetX, col.max.x)),
        Math.max(col.min.y, Math.min(targetY, col.max.y)),
        Math.max(col.min.z, Math.min(targetZ, col.max.z)),
      );

      _toCand.subVectors(_candidatePt, p);
      const dist = _toCand.length();
      if (dist < 2.2 || dist > ZIP_SEARCH_RADIUS) continue;

      const align = _toCand.dot(dir) / dist;
      if (align < -0.15) continue;

      const sideDot = _toCand.dot(_camRight) / dist;
      const sideBonus = sideDot * preferredSide * 0.75;
      const score = align * 2.0 + sideBonus + (1 - dist / ZIP_SEARCH_RADIUS);
      if (score > bestScore) {
        bestScore = score;
        out.copy(_candidatePt);
        found = true;
      }
    }

    if (found) return true;

    // Fallback direct raycast in dir
    if (
      world.raycast(p, dir, ZIP_SEARCH_RADIUS, _rayHit, ColliderFlags.SOLID) &&
      _rayHit.distance >= 2.2
    ) {
      out.copy(_rayHit.point);
      return true;
    }

    return false;
  }
}
