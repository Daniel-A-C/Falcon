import * as THREE from 'three';
import {
  ColliderFlags,
  createCapsuleResult,
  createRaycastHit,
} from '../../physics/Collider';
import type { ParkourInteractable } from '../../physics/CollisionWorld';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _wallRight = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _ropeOffset = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _frontHit = createRaycastHit();
const _topHit = createRaycastHit();
const _ceilHit = createRaycastHit();
const _wallProbeHit = createRaycastHit();

const SLIDE_HALF_HEIGHT = 0.14;

/**
 * Mode 4 (Mirror Orange): Heavier, Precise Mirror's Edge Parkour.
 * - Weighted, grounded sprint (16.5 m/s) with committed jump arcs (minimal air control).
 * - Intentional Ledge Grab: jump at a barrier/ledge to snap-grab the lip;
 *     • Press `X / Space` to Vault cleanly up & over with forward speed.
 *     • Hold Left Stick toward the ledge (~0.22s pause) to Smooth Climb-Up onto the lip.
 *     • Press `L2` to drop, or `R1 + X` to 180° kick backward off the ledge.
 * - `L2 / ZL / RMB`: Grounded Low-Profile Slide (ducks under 1.35m bars w/ ceiling check) ·
 *   Mid-Air Dive Roll (forward tuck + automatic Landing Roll on touchdown!).
 * - `R2 / ZR / LMB`: Grounded-only Burst Step (zero mid-air directional magic).
 * - Full Climbing & Traversal Interactables: Ladders, 360° Climb/Slide Poles, Horizontal Swing Bars,
 *   3D Swinging/Climbable Ropes, and Orange Springboards!
 * - Horizontal Wall-Run, Vertical Wall-Climb, Crisp Wall-Kick & `R1` 180° Quick-Turn.
 */
export class ParkourMode implements MovementMode {
  public readonly id = 'parkour' as const;
  public readonly name = 'Parkour';
  public readonly shortName = 'Parkour';
  public readonly bank = 0 as const;
  public readonly faceSlot = 3 as const;
  public readonly color = '#f97316';
  public readonly accentColor = '#fdba74';
  public readonly controls = {
    primary: 'Burst Step',
    secondary: 'Slide / Dive Roll',
    utility: '180° Turn',
  };
  public readonly implemented = true;

  private sliding = false;
  private slideBurstReady = true;
  private diveRolling = false;
  private airDiveBurstReady = true;
  private rollTimer = 0;
  private dashCooldown = 0;

  // Intentional Ledge Grab state (Jump -> Vault, Hold Stick Into Ledge -> Smooth Climb-Up!)
  private ledgeGrabbed = false;
  private ledgeHoldTimer = 0;
  private ledgeCooldown = 0;
  private ledgeLookAway = false;
  private readonly ledgeNormal = new THREE.Vector3();
  private readonly ledgeTopPoint = new THREE.Vector3();
  private readonly ledgeHangPos = new THREE.Vector3();

  // Parkour Interactable state (Ladder / Pole / Swing-Bar / Rope)
  private activeInteractable: ParkourInteractable | null = null;
  private interactCooldown = 0;
  private springCooldown = 0;
  // Pole orbit angle (radians)
  private poleAngle = 0;
  // Swing-bar pendulum state (theta = 0 hanging straight down, +theta swings along swingDir)
  private barTheta = 0;
  private barOmega = 0;
  private barSlideOffset = 0;
  private barSwingDirX = 1;
  private barSwingDirZ = 0;
  // Rope 3D pendulum state
  private ropeLen = 5.0;

  // Wall-Run / Vertical Wall-Climb state
  private wallMode: 'none' | 'horizontal' | 'vertical' = 'none';
  private wallClimbTimer = 0;
  private readonly activeWallNormal = new THREE.Vector3();
  private wallCoyoteTimer = 0;
  private wallKickLockout = 0;
  private wallStepTimer = 0;

  public onEnter(ctx: ModeContext): void {
    this.sliding = false;
    this.slideBurstReady = true;
    this.diveRolling = false;
    this.airDiveBurstReady = true;
    this.rollTimer = 0;
    this.dashCooldown = 0;
    this.ledgeGrabbed = false;
    this.ledgeHoldTimer = 0;
    this.ledgeCooldown = 0;
    this.ledgeLookAway = false;
    this.activeInteractable = null;
    this.interactCooldown = 0;
    this.springCooldown = 0;
    this.wallMode = 'none';
    this.wallClimbTimer = 0;
    this.wallCoyoteTimer = 0;
    this.wallKickLockout = 0;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.subStateLabel = '';
  }

  public onExit(ctx: ModeContext): void {
    if (this.sliding) {
      ctx.state.position.y += ctx.state.halfHeight - SLIDE_HALF_HEIGHT;
      this.sliding = false;
    }
    this.diveRolling = false;
    this.ledgeGrabbed = false;
    this.activeInteractable = null;
    this.wallMode = 'none';
    ctx.state.tetherActive = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.ledgeCooldown = Math.max(0, this.ledgeCooldown - dt);
    this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    this.springCooldown = Math.max(0, this.springCooldown - dt);
    this.rollTimer = Math.max(0, this.rollTimer - dt);
    this.wallCoyoteTimer = Math.max(0, this.wallCoyoteTimer - dt);
    this.wallKickLockout = Math.max(0, this.wallKickLockout - dt);
    this.wallStepTimer = Math.max(0, this.wallStepTimer - dt);

    // 1. Coyote & Jump buffer
    if (state.grounded) {
      state.coyoteTimer = 0.12;
      this.wallMode = 'none';
      this.diveRolling = false;
      this.airDiveBurstReady = true;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.13;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 2. 180° Quick-Turn (R1 / R / Q)
    if (input.actions.utility.justPressed) {
      camera.triggerQuickTurn();
      state.facingYaw += Math.PI;
      if (this.ledgeGrabbed) {
        this.ledgeLookAway = !this.ledgeLookAway;
      }
      ctx.audio?.playWhoosh(0.8);
    }

    // 3. Camera-relative wish direction
    camera.getForwardXZ(_camForward);
    camera.getRightXZ(_camRight);
    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    if (_wishDir.lengthSq() > 1) {
      _wishDir.normalize();
    }
    const hasWish = _wishDir.lengthSq() > 0.01;

    // 3a. Active Parkour Interactable (Ladder / Pole / Swing-Bar / Rope)
    if (this.activeInteractable) {
      this.updateActiveInteractable(dt, ctx, hasWish);
      return;
    }
    state.tetherActive = false;

    // 3b. Active Ledge Grab State
    //     • Press Jump -> Vault forward!
    //     • Hold Left Stick toward ledge (~0.22s pause) -> Smooth Climb-Up onto top!
    //     • Press L2 -> Drop off!  • R1 + Jump -> 180° Kick backward!
    if (this.ledgeGrabbed) {
      this.updateLedgeGrab(dt, ctx, hasWish);
      return;
    }

    // 4. Grounded-Only Burst Step (R2 / ZR / LMB — zero mid-air directional magic!)
    if (
      input.actions.primary.justPressed &&
      this.dashCooldown <= 0 &&
      (state.grounded || state.coyoteTimer > 0)
    ) {
      const dashDir = hasWish
        ? _wishDir
        : state.horizontalSpeed > 1.0
          ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
          : _camForward;
      const nextSpeed = Math.min(Math.max(state.horizontalSpeed + 11.0, 22.0), 27.0);
      state.velocity.x = dashDir.x * nextSpeed;
      state.velocity.z = dashDir.z * nextSpeed;
      this.dashCooldown = 1.05;
      camera.addZoomKick(0.75);
      ctx.audio?.playDash();
    }

    // 5. L2 / ZL / RMB: Grounded Low-Profile Slide OR Mid-Air Dive Roll!
    const slideHeld = input.actions.secondary.pressed;
    const heightDelta = state.halfHeight - SLIDE_HALF_HEIGHT;

    if (state.grounded && slideHeld) {
      this.diveRolling = false;
      if (!this.sliding) {
        this.sliding = true;
        // Drop capsule center immediately so feet stay glued to ground and head clears 1.35m bars!
        state.position.y -= heightDelta;
        if (this.slideBurstReady && state.horizontalSpeed > 4.5) {
          const slideDir =
            state.horizontalSpeed > 1.0
              ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
              : hasWish
                ? _wishDir
                : _camForward;
          state.velocity.addScaledVector(slideDir, 5.5);
          this.slideBurstReady = false;
          camera.addZoomKick(0.45);
          ctx.audio?.playSlideBurst();
        }
      }
    } else {
      if (this.sliding) {
        const canStand = this.hasHeadroomToStand(ctx);
        if (canStand || !state.grounded) {
          if (state.grounded) {
            state.position.y += heightDelta;
          }
          this.sliding = false;
        }
      }
      if (!slideHeld) {
        this.slideBurstReady = true;
      }

      // Mid-Air L2 Dive Roll (forward tuck + dive -> flows straight into Landing Roll!)
      if (!state.grounded && this.wallMode === 'none') {
        if (slideHeld) {
          if (!this.diveRolling) {
            this.diveRolling = true;
            if (this.airDiveBurstReady) {
              const diveDir =
                state.horizontalSpeed > 2.0
                  ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
                  : hasWish
                    ? _wishDir
                    : _camForward;
              state.velocity.addScaledVector(diveDir, 5.5);
              state.velocity.y = Math.min(state.velocity.y, -4.5);
              this.airDiveBurstReady = false;
              camera.addZoomKick(0.5);
              ctx.audio?.playWhoosh(0.95);
            }
          }
        } else {
          this.diveRolling = false;
        }
      }
    }

    // 6. Jump / Slide-Hop / Angle-Sensitive Wall-Kick (X / Space)
    let justJumped = false;
    if (state.jumpBufferTimer > 0) {
      if (this.wallMode !== 'none' || this.wallCoyoteTimer > 0) {
        // Clean, predictable Wall-Kick (pushes outward along wall normal + crisp vertical lift)
        const wn = this.activeWallNormal;
        const vInto = state.velocity.dot(wn);
        if (vInto < 0) state.velocity.addScaledVector(wn, -vInto);

        state.velocity.x = state.velocity.x * 0.55 + wn.x * 13.5;
        state.velocity.z = state.velocity.z * 0.55 + wn.z * 13.5;
        state.velocity.y = 14.5;

        this.wallMode = 'none';
        this.wallCoyoteTimer = 0;
        this.wallKickLockout = 0.28;
        state.jumpBufferTimer = 0;
        justJumped = true;
        camera.addZoomKick(0.85);
        ctx.audio?.playWallKick();
      } else if (state.coyoteTimer > 0) {
        const wasSliding = this.sliding;
        if (wasSliding && !this.hasHeadroomToStand(ctx)) {
          state.jumpBufferTimer = 0;
        } else {
          if (wasSliding) {
            state.position.y += heightDelta;
            this.sliding = false;
          }
          const jumpSpeed = wasSliding ? 13.8 : 14.5;
          state.velocity.addScaledVector(state.gravityDir, -jumpSpeed);
          if (state.gravityDir.y < -0.9 && state.velocity.y < jumpSpeed) {
            state.velocity.y = jumpSpeed;
          }
          if (wasSliding) {
            const hopDir =
              state.horizontalSpeed > 1.0
                ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
                : hasWish
                  ? _wishDir
                  : _camForward;
            state.velocity.addScaledVector(hopDir, 4.5);
            camera.addZoomKick(0.65);
            ctx.audio?.playWhoosh(0.85);
          }
          ctx.audio?.playJump(wasSliding);
          state.grounded = false;
          state.coyoteTimer = 0;
          state.jumpBufferTimer = 0;
          justJumped = true;
        }
      }
    }

    // 7. Heavy, Grounded Gravity & Movement Sub-States
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.55);

    let targetLean = 0;

    if (this.wallMode !== 'none') {
      const wn = this.activeWallNormal;
      _wallRight.crossVectors(_upAxis, wn).normalize();

      const vDotN = state.velocity.dot(wn);
      if (vDotN < 0) state.velocity.addScaledVector(wn, -vDotN);

      if (this.wallMode === 'vertical') {
        this.wallClimbTimer -= dt;
        state.velocity.y = Math.max(
          state.velocity.y,
          12.0 * Math.max(0.2, this.wallClimbTimer / 0.58),
        );
        state.velocity.x *= Math.exp(-5 * dt);
        state.velocity.z *= Math.exp(-5 * dt);
        if (this.wallClimbTimer <= 0 || !hasWish) {
          this.wallMode = 'none';
        }
      } else {
        const dirSign = state.velocity.dot(_wallRight) >= 0 ? 1 : -1;
        const targetSpeed = Math.max(state.horizontalSpeed, 18.5);
        state.velocity.x = _wallRight.x * dirSign * targetSpeed;
        state.velocity.z = _wallRight.z * dirSign * targetSpeed;
        state.velocity.addScaledVector(_gravityVec, 0.36 * dt);
        targetLean = dirSign * 0.72;
      }

      if (this.wallStepTimer <= 0) {
        ctx.audio?.playWallStep();
        this.wallStepTimer = 0.16;
      }

      _rayDir.copy(wn).negate();
      const stillOnWall = world.raycast(
        state.position,
        _rayDir,
        state.radius + 0.75,
        _wallProbeHit,
        ColliderFlags.SOLID,
      );
      if (!stillOnWall) {
        if (state.velocity.y > 2.5) {
          state.velocity.y = Math.max(state.velocity.y * 0.45, 9.0);
          state.velocity.addScaledVector(wn, -7.5);
          camera.addZoomKick(0.5);
          ctx.audio?.playVault();
        }
        this.wallMode = 'none';
      } else {
        this.wallCoyoteTimer = 0.16;
      }
    } else if (state.grounded) {
      if (this.sliding) {
        const gDotN = _gravityVec.dot(state.groundNormal);
        state.velocity.x += (_gravityVec.x - state.groundNormal.x * gDotN) * dt;
        state.velocity.z += (_gravityVec.z - state.groundNormal.z * gDotN) * dt;
        const slideDrag = Math.exp(-2.0 * dt);
        state.velocity.x *= slideDrag;
        state.velocity.z *= slideDrag;
        if (hasWish && state.horizontalSpeed > 2.0) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          const speed = _horizVel.length();
          _targetHoriz.copy(_wishDir).multiplyScalar(speed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-1.2 * dt)).setLength(speed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        }
        targetLean = input.moveX * 0.45;
      } else {
        const cruiseSpeed = 16.5;
        const horizSpeed = state.horizontalSpeed;

        if (hasWish) {
          if (horizSpeed > 1.2) {
            _horizVel.set(state.velocity.x, 0, state.velocity.z);
            const nextSpeed =
              horizSpeed < cruiseSpeed
                ? Math.min(cruiseSpeed, horizSpeed + 42 * dt)
                : horizSpeed * Math.exp(-1.4 * dt);
            _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
            _horizVel.lerp(_targetHoriz, 1 - Math.exp(-11 * dt));
            if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
            state.velocity.x = _horizVel.x;
            state.velocity.z = _horizVel.z;
          } else {
            state.velocity.addScaledVector(_wishDir, 46 * dt);
          }
          targetLean = input.moveX * 0.4;
        } else {
          const decel = Math.exp(-12.5 * dt);
          state.velocity.x *= decel;
          state.velocity.z *= decel;
        }
      }

      state.velocity.addScaledVector(_gravityVec, dt);
    } else {
      // Airborne: Heavy Gravity + VERY MINIMAL Air Control + Active L2 Dive Roll Tuck
      state.velocity.addScaledVector(_gravityVec, dt);
      if (this.diveRolling && state.gravityScale > 0) {
        state.velocity.addScaledVector(state.gravityDir, 24 * dt);
      } else if (input.actions.dive.pressed && state.gravityScale > 0) {
        state.velocity.addScaledVector(state.gravityDir, 40 * dt);
      }
      if (hasWish && !this.diveRolling) {
        const horizSpeed = state.horizontalSpeed;
        if (horizSpeed > 3.0) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          _targetHoriz.copy(_wishDir).multiplyScalar(horizSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-0.35 * dt)).setLength(horizSpeed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        } else {
          state.velocity.addScaledVector(_wishDir, 3.5 * dt);
        }
        targetLean = input.moveX * 0.25;
      }
    }

    // 8a. Check Parkour Interactables (Springboards, Ladders, Poles, Swing-Bars, Ropes)
    if (this.tryEngageInteractable(ctx, hasWish)) {
      return;
    }

    // 8b. Intentional Airborne Ledge Grab Check (ONLY when airborne & not dive-rolling!)
    if (
      !state.grounded &&
      !this.sliding &&
      !this.diveRolling &&
      this.ledgeCooldown <= 0 &&
      this.wallMode !== 'horizontal' &&
      (hasWish || state.horizontalSpeed > 2.5)
    ) {
      const probeDir = hasWish
        ? _wishDir
        : _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize();
      if (this.tryAirborneLedgeGrab(ctx, probeDir)) {
        return;
      }
    }

    // 9. Integrate & Swept Sub-Stepped Resolve
    const wasGrounded = state.grounded;
    const preVy = state.velocity.y;
    const wasDiveRolling = this.diveRolling;
    const effectiveHalfHeight = this.sliding ? SLIDE_HALF_HEIGHT : state.halfHeight;

    _prevPos.copy(state.position);
    state.position.addScaledVector(state.velocity, dt);
    world.moveAndResolveCapsule(
      _prevPos,
      state.position,
      state.radius,
      effectiveHalfHeight,
      _capsuleRes,
    );
    state.position.copy(_capsuleRes.position);

    const minFloorY = effectiveHalfHeight + state.radius;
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

    // 10. Landing Roll (Mid-air L2 Dive Roll OR hard fall while holding L2!)
    if (!wasGrounded && state.grounded) {
      const rollThreshold = wasDiveRolling ? -5.0 : -12.0;
      if ((wasDiveRolling || slideHeld) && preVy < rollThreshold) {
        const rollDir =
          state.horizontalSpeed > 1.5
            ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
            : hasWish
              ? _wishDir
              : _camForward;
        const rollSpeed = Math.max(state.horizontalSpeed + 6.5, 19.5);
        state.velocity.x = rollDir.x * rollSpeed;
        state.velocity.z = rollDir.z * rollSpeed;
        this.rollTimer = 0.42;
        this.diveRolling = false;
        camera.addZoomKick(0.75);
        ctx.audio?.playVault();
      } else if (preVy < -5.5) {
        ctx.audio?.playLand(-preVy, false);
      }
    }

    if (state.grounded) {
      const vn = state.velocity.dot(state.groundNormal);
      if (vn < 0) state.velocity.addScaledVector(state.groundNormal, -vn);
    }

    // 11. Enter Horizontal Wall-Run OR Vertical Wall-Climb on wall contact
    if (state.wallHit && Math.abs(state.wallNormal.y) < 0.35) {
      const vInto = state.velocity.dot(state.wallNormal);
      if (vInto < 0) state.velocity.addScaledVector(state.wallNormal, -vInto);

      this.activeWallNormal.copy(state.wallNormal);
      this.wallCoyoteTimer = 0.16;

      if (
        !state.grounded &&
        !justJumped &&
        !this.diveRolling &&
        this.wallMode === 'none' &&
        this.wallKickLockout <= 0 &&
        (hasWish || state.horizontalSpeed > 5.0)
      ) {
        const approachDir = hasWish ? _wishDir : _camForward;
        const headOnDot = -approachDir.dot(state.wallNormal);
        if (headOnDot > 0.72) {
          this.wallMode = 'vertical';
          this.wallClimbTimer = 0.58;
          state.velocity.y = Math.max(state.velocity.y, 12.0);
        } else {
          this.wallMode = 'horizontal';
          state.velocity.y = Math.max(state.velocity.y, 3.0);
        }
        ctx.audio?.playWallStep();
      }
    }

    if (state.ceilingHit && state.velocity.y > 0) {
      state.velocity.y = 0;
    }

    // 12. Facing, Sub-State & Pose
    if (this.wallMode === 'vertical') {
      state.facingYaw = Math.atan2(this.activeWallNormal.x, this.activeWallNormal.z);
    } else if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    if (this.rollTimer > 0) {
      state.subStateLabel = 'ROLL';
    } else if (this.diveRolling) {
      state.subStateLabel = 'DIVE ROLL';
    } else if (this.wallMode === 'vertical') {
      state.subStateLabel = 'WALL-CLIMB';
    } else if (this.wallMode === 'horizontal') {
      state.subStateLabel = 'WALL-RUN';
    } else if (this.sliding) {
      state.subStateLabel = 'SLIDE';
    } else {
      state.subStateLabel = '';
    }

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    const targetCrouch = this.diveRolling
      ? 1.55
      : this.sliding || this.rollTimer > 0
        ? 1.15
        : this.wallMode !== 'none'
          ? 0.35
          : 0;
    state.visualCrouch += (targetCrouch - state.visualCrouch) * poseBlend;
    state.isSkiing = this.sliding && state.grounded;
  }

  /**
   * Handles active Ledge Grab:
   * - `X / Space`: snappy Vault up & forward (or 180° Kick-Off if turned away with `R1`).
   * - Hold Left Stick into ledge for ~0.22s pause: Smooth Climb-Up right onto the lip!
   * - `L2`: clean Drop.
   */
  private updateLedgeGrab(dt: number, ctx: ModeContext, hasWish: boolean): void {
    const { state, input, camera } = ctx;
    state.position.copy(this.ledgeHangPos);
    state.velocity.set(0, 0, 0);
    state.grounded = false;
    state.subStateLabel = 'LEDGE GRAB';
    state.visualLean += (0 - state.visualLean) * (1 - Math.exp(-14 * dt));
    state.visualCrouch += (0.55 - state.visualCrouch) * (1 - Math.exp(-14 * dt));
    state.isSkiing = false;

    if (this.ledgeLookAway) {
      state.facingYaw = Math.atan2(-this.ledgeNormal.x, -this.ledgeNormal.z);
    } else {
      state.facingYaw = Math.atan2(this.ledgeNormal.x, this.ledgeNormal.z);
    }

    // Drop off ledge with L2
    if (input.actions.secondary.justPressed) {
      this.ledgeGrabbed = false;
      this.ledgeHoldTimer = 0;
      this.ledgeCooldown = 0.35;
      state.position.addScaledVector(this.ledgeNormal, 0.28);
      state.velocity.set(this.ledgeNormal.x * 2.5, -2.0, this.ledgeNormal.z * 2.5);
      return;
    }

    const intoLedgeX = -this.ledgeNormal.x;
    const intoLedgeZ = -this.ledgeNormal.z;

    // Press Jump -> Vault forward (or 180° Kick-Off if turned away)
    if (state.jumpBufferTimer > 0) {
      state.jumpBufferTimer = 0;
      this.ledgeGrabbed = false;
      this.ledgeHoldTimer = 0;
      this.ledgeCooldown = 0.32;

      if (this.ledgeLookAway) {
        state.position.addScaledVector(this.ledgeNormal, 0.35);
        state.velocity.set(this.ledgeNormal.x * 14.5, 13.5, this.ledgeNormal.z * 14.5);
        this.wallKickLockout = 0.28;
        camera.addZoomKick(0.85);
        ctx.audio?.playWallKick();
      } else {
        state.position.set(
          this.ledgeTopPoint.x + intoLedgeX * 0.55,
          this.ledgeTopPoint.y + state.halfHeight + state.radius + 0.06,
          this.ledgeTopPoint.z + intoLedgeZ * 0.55,
        );
        state.velocity.set(intoLedgeX * 15.5, 5.5, intoLedgeZ * 15.5);
        camera.addZoomKick(0.7);
        ctx.audio?.playVault();
      }
      return;
    }

    // Smooth Climb-Up: push Left Stick toward the ledge for a brief pause (0.22s)
    // to step cleanly onto the ledge top without throwing yourself forward!
    const pushingIntoLedge =
      hasWish && _wishDir.x * intoLedgeX + _wishDir.z * intoLedgeZ > 0.55;
    if (!this.ledgeLookAway && pushingIntoLedge) {
      this.ledgeHoldTimer += dt;
      if (this.ledgeHoldTimer >= 0.22) {
        this.ledgeGrabbed = false;
        this.ledgeHoldTimer = 0;
        this.ledgeCooldown = 0.32;
        state.position.set(
          this.ledgeTopPoint.x + intoLedgeX * 0.45,
          this.ledgeTopPoint.y + state.halfHeight + state.radius + 0.02,
          this.ledgeTopPoint.z + intoLedgeZ * 0.45,
        );
        state.velocity.set(intoLedgeX * 3.0, 0, intoLedgeZ * 3.0);
        state.grounded = true;
        state.subStateLabel = 'CLIMB UP';
        ctx.audio?.playWallStep();
      }
    } else {
      this.ledgeHoldTimer = Math.max(0, this.ledgeHoldTimer - dt * 2.0);
    }
  }

  /**
   * Probes for nearby springboards, ladders, climb poles, swing bars, and hanging ropes.
   */
  private tryEngageInteractable(ctx: ModeContext, hasWish: boolean): boolean {
    const { state, world, camera } = ctx;
    const items = world.getParkourInteractables();
    if (items.length === 0) return false;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];

      if (item.kind === 'springboard') {
        if (this.springCooldown > 0) continue;
        const dx = state.position.x - item.x;
        const dz = state.position.z - item.z;
        const dy = Math.abs(state.position.y - state.halfHeight - state.radius - item.y);
        if (dx * dx + dz * dz <= item.radius * item.radius && dy < 0.85) {
          if (this.sliding) {
            state.position.y += state.halfHeight - SLIDE_HALF_HEIGHT;
            this.sliding = false;
          }
          state.velocity.set(item.launchX, item.launchY, item.launchZ);
          state.grounded = false;
          this.diveRolling = false;
          this.airDiveBurstReady = true;
          this.springCooldown = 0.45;
          camera.addZoomKick(0.9);
          ctx.audio?.playVault();
          return false;
        }
        continue;
      }

      if (this.interactCooldown > 0 || this.sliding) continue;

      if (item.kind === 'ladder') {
        const dx = state.position.x - item.x;
        const dz = state.position.z - item.z;
        const distSq = dx * dx + dz * dz;
        if (
          distSq <= (item.width * 0.6 + 0.55) ** 2 &&
          state.position.y >= item.minY + 0.4 &&
          state.position.y <= item.maxY - 0.1
        ) {
          // Only grab ladder when airborne OR pushing into it on the ground
          const pushingInto =
            hasWish && _wishDir.x * -item.normalX + _wishDir.z * -item.normalZ > 0.35;
          if (!state.grounded || pushingInto) {
            this.activeInteractable = item;
            this.wallMode = 'none';
            this.diveRolling = false;
            this.airDiveBurstReady = true;
            state.velocity.set(0, 0, 0);
            state.grounded = false;
            state.jumpBufferTimer = 0;
            ctx.audio?.playWallStep();
            return true;
          }
        }
      } else if (item.kind === 'pole') {
        const dx = state.position.x - item.x;
        const dz = state.position.z - item.z;
        const dist = Math.hypot(dx, dz);
        if (
          !state.grounded &&
          dist <= item.radius + state.radius + 0.55 &&
          state.position.y >= item.minY + 0.5 &&
          state.position.y <= item.maxY - 0.2
        ) {
          this.activeInteractable = item;
          this.poleAngle = Math.atan2(dx, dz);
          this.wallMode = 'none';
          this.diveRolling = false;
          this.airDiveBurstReady = true;
          state.velocity.set(0, 0, 0);
          state.jumpBufferTimer = 0;
          ctx.audio?.playWallStep();
          return true;
        }
      } else if (item.kind === 'swing-bar') {
        if (state.grounded) continue;
        // Project player offset onto the bar's horizontal axis
        const relX = state.position.x - item.x;
        const relZ = state.position.z - item.z;
        const along = relX * item.axisX + relZ * item.axisZ;
        if (Math.abs(along) > item.halfLength + 0.35) continue;

        const closestX = item.x + item.axisX * along;
        const closestZ = item.z + item.axisZ * along;
        const distToBar = Math.hypot(
          state.position.x - closestX,
          state.position.y + 0.45 - item.y,
          state.position.z - closestZ,
        );
        if (distToBar <= 1.25) {
          this.activeInteractable = item;
          this.barSlideOffset = Math.max(-item.halfLength, Math.min(item.halfLength, along));
          // Swing perpendicular to the bar axis, aligned with incoming velocity or camera forward
          const perpX = -item.axisZ;
          const perpZ = item.axisX;
          const refX = state.horizontalSpeed > 1.5 ? state.velocity.x : _camForward.x;
          const refZ = state.horizontalSpeed > 1.5 ? state.velocity.z : _camForward.z;
          const sign = refX * perpX + refZ * perpZ >= 0 ? 1 : -1;
          this.barSwingDirX = perpX * sign;
          this.barSwingDirZ = perpZ * sign;

          const incomingSpeed = Math.max(
            refX * this.barSwingDirX + refZ * this.barSwingDirZ,
            8.0,
          );
          this.barTheta = -0.35;
          this.barOmega = Math.min(5.2, Math.max(2.6, incomingSpeed / 2.2));
          this.wallMode = 'none';
          this.diveRolling = false;
          this.airDiveBurstReady = true;
          state.jumpBufferTimer = 0;
          ctx.audio?.playWallStep();
          return true;
        }
      } else if (item.kind === 'rope') {
        if (state.grounded) continue;
        // Closest point on the vertical hanging rope segment from anchor down by item.length
        const clampedY = Math.max(
          item.anchorY - item.length,
          Math.min(item.anchorY - 1.5, state.position.y + 0.4),
        );
        const distToRope = Math.hypot(
          state.position.x - item.anchorX,
          state.position.y + 0.4 - clampedY,
          state.position.z - item.anchorZ,
        );
        if (distToRope <= 1.45) {
          this.activeInteractable = item;
          this.ropeLen = Math.max(2.0, Math.min(item.length, item.anchorY - state.position.y));
          this.wallMode = 'none';
          this.diveRolling = false;
          this.airDiveBurstReady = true;
          // Give a healthy initial forward tangency if grabbing from low speed
          if (state.horizontalSpeed < 6.0) {
            state.velocity.x = _camForward.x * 8.5;
            state.velocity.z = _camForward.z * 8.5;
          }
          state.jumpBufferTimer = 0;
          ctx.audio?.playWallStep();
          return true;
        }
      }
    }

    return false;
  }

  /** Updates active Ladder, Pole, Horizontal Swing Bar, or Hanging Rope traversal. */
  private updateActiveInteractable(dt: number, ctx: ModeContext, hasWish: boolean): void {
    const { state, input, camera } = ctx;
    const item = this.activeInteractable!;
    const poseBlend = 1 - Math.exp(-14 * dt);

    if (item.kind === 'ladder') {
      state.subStateLabel = 'LADDER';
      state.grounded = false;
      state.velocity.set(0, 0, 0);
      state.position.x = item.x + item.normalX * (state.radius + 0.14);
      state.position.z = item.z + item.normalZ * (state.radius + 0.14);
      state.position.y += input.moveY * 7.8 * dt;
      state.facingYaw = Math.atan2(item.normalX, item.normalZ);
      state.visualLean += (0 - state.visualLean) * poseBlend;
      state.visualCrouch += (0.25 - state.visualCrouch) * poseBlend;

      // Top crest -> step smoothly onto roof!
      if (state.position.y >= item.maxY) {
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        state.position.set(
          item.x - item.normalX * 0.6,
          item.maxY + state.halfHeight + state.radius + 0.04,
          item.z - item.normalZ * 0.6,
        );
        state.velocity.set(-item.normalX * 4.5, 1.5, -item.normalZ * 4.5);
        ctx.audio?.playVault();
        return;
      }

      // Bottom dismount or L2 drop
      if (state.position.y <= item.minY + state.halfHeight + state.radius || input.actions.secondary.justPressed) {
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        state.position.addScaledVector(
          _horizVel.set(item.normalX, 0, item.normalZ),
          0.3,
        );
        return;
      }

      // X -> Kick backward off ladder
      if (state.jumpBufferTimer > 0) {
        state.jumpBufferTimer = 0;
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        state.velocity.set(item.normalX * 11.5, 11.5, item.normalZ * 11.5);
        camera.addZoomKick(0.65);
        ctx.audio?.playWallKick();
      }
      return;
    }

    if (item.kind === 'pole') {
      state.subStateLabel = 'POLE';
      state.grounded = false;
      state.velocity.set(0, 0, 0);

      // Orbit 360° around pole with Left/Right, climb/slide fast with Up/Down!
      this.poleAngle -= input.moveX * 3.4 * dt;
      const climbRate = input.moveY >= 0 ? 8.2 : 14.5;
      state.position.y = Math.max(
        item.minY + state.halfHeight + state.radius,
        Math.min(item.maxY, state.position.y + input.moveY * climbRate * dt),
      );
      const offsetR = item.radius + state.radius + 0.08;
      const outX = Math.sin(this.poleAngle);
      const outZ = Math.cos(this.poleAngle);
      state.position.x = item.x + outX * offsetR;
      state.position.z = item.z + outZ * offsetR;
      state.facingYaw = Math.atan2(outX, outZ);
      state.visualLean += (input.moveX * 0.45 - state.visualLean) * poseBlend;
      state.visualCrouch += (0.25 - state.visualCrouch) * poseBlend;

      if (input.actions.secondary.justPressed) {
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        state.velocity.set(outX * 3.0, -2.0, outZ * 3.0);
        return;
      }

      // X -> Launch cleanly away from the pole in your aimed 360° direction!
      if (state.jumpBufferTimer > 0) {
        state.jumpBufferTimer = 0;
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        const launchX = hasWish ? _wishDir.x : outX;
        const launchZ = hasWish ? _wishDir.z : outZ;
        state.velocity.set(launchX * 14.5, 13.5, launchZ * 14.5);
        camera.addZoomKick(0.75);
        ctx.audio?.playWallKick();
      }
      return;
    }

    if (item.kind === 'swing-bar') {
      state.subStateLabel = 'SWING BAR';
      state.grounded = false;

      // Pendulum physics around the horizontal bar
      const armLen = 1.45;
      const gravAngular = -(26.0 / armLen) * Math.sin(this.barTheta);
      const pump = input.moveY * 11.5 * Math.cos(this.barTheta);
      this.barOmega += (gravAngular + pump) * dt;
      this.barOmega *= Math.exp(-0.55 * dt);
      this.barTheta = Math.max(-1.45, Math.min(1.45, this.barTheta + this.barOmega * dt));

      const barX = item.x + item.axisX * this.barSlideOffset;
      const barZ = item.z + item.axisZ * this.barSlideOffset;
      state.position.set(
        barX + this.barSwingDirX * Math.sin(this.barTheta) * armLen,
        item.y - Math.cos(this.barTheta) * armLen,
        barZ + this.barSwingDirZ * Math.sin(this.barTheta) * armLen,
      );

      // Tangential velocity for smooth release
      const tanSpeed = this.barOmega * armLen;
      state.velocity.set(
        this.barSwingDirX * Math.cos(this.barTheta) * tanSpeed,
        Math.sin(this.barTheta) * tanSpeed,
        this.barSwingDirZ * Math.cos(this.barTheta) * tanSpeed,
      );
      state.facingYaw = Math.atan2(-this.barSwingDirX, -this.barSwingDirZ);
      state.visualLean += (0 - state.visualLean) * poseBlend;
      state.visualCrouch += (0.2 - state.visualCrouch) * poseBlend;

      if (input.actions.secondary.justPressed) {
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        return;
      }

      // X -> Catapult forward & up off the bar!
      if (state.jumpBufferTimer > 0) {
        state.jumpBufferTimer = 0;
        this.activeInteractable = null;
        this.interactCooldown = 0.35;
        const launchHoriz = Math.max(Math.abs(tanSpeed) * 1.45, 16.5);
        const dirSign = this.barOmega >= -0.2 ? 1 : -1;
        state.velocity.set(
          this.barSwingDirX * dirSign * launchHoriz,
          Math.max(12.5, state.velocity.y + 9.5),
          this.barSwingDirZ * dirSign * launchHoriz,
        );
        camera.addZoomKick(0.85);
        ctx.audio?.playVault();
      }
      return;
    }

    if (item.kind === 'rope') {
      state.subStateLabel = 'ROPE SWING';
      state.grounded = false;

      // Climb up (R2) or slide down (L2) the rope while swinging!
      if (input.actions.primary.pressed) {
        this.ropeLen = Math.max(2.0, this.ropeLen - 5.5 * dt);
      } else if (input.actions.secondary.pressed) {
        this.ropeLen = Math.min(item.length, this.ropeLen + 7.5 * dt);
      }

      // 3D pendulum gravity + Left Stick swing pumping
      state.velocity.y -= state.gravityStrength * 1.35 * dt;
      if (hasWish) {
        state.velocity.addScaledVector(_wishDir, 18.0 * dt);
      }
      state.velocity.multiplyScalar(Math.exp(-0.22 * dt));
      state.position.addScaledVector(state.velocity, dt);

      // Enforce exact rope length constraint around overhead anchor
      _ropeOffset.set(
        state.position.x - item.anchorX,
        state.position.y - item.anchorY,
        state.position.z - item.anchorZ,
      );
      const dist = _ropeOffset.length();
      if (dist > 0.001) {
        _ropeOffset.divideScalar(dist);
        state.position.set(
          item.anchorX + _ropeOffset.x * this.ropeLen,
          item.anchorY + _ropeOffset.y * this.ropeLen,
          item.anchorZ + _ropeOffset.z * this.ropeLen,
        );
        const radialVel = state.velocity.dot(_ropeOffset);
        if (radialVel > 0) {
          state.velocity.addScaledVector(_ropeOffset, -radialVel);
        }
      }

      // Visual taut orange rope tether to the overhead anchor!
      state.tetherActive = true;
      state.tetherAnchor.set(item.anchorX, item.anchorY, item.anchorZ);
      state.tetherColor = '#f59e0b';

      if (state.horizontalSpeed > 1.0) {
        state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
      }
      state.visualLean += (input.moveX * 0.45 - state.visualLean) * poseBlend;
      state.visualCrouch += (0.25 - state.visualCrouch) * poseBlend;

      // X -> Launch cleanly off the rope with full tangential swing momentum!
      if (state.jumpBufferTimer > 0) {
        state.jumpBufferTimer = 0;
        this.activeInteractable = null;
        this.interactCooldown = 0.4;
        state.tetherActive = false;
        const boostDir =
          state.horizontalSpeed > 1.5
            ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
            : _camForward;
        state.velocity.addScaledVector(boostDir, 5.5);
        state.velocity.y = Math.max(state.velocity.y + 8.5, 12.0);
        camera.addZoomKick(0.85);
        ctx.audio?.playVault();
      }
    }
  }

  /** Checks if there is enough vertical headroom to stand up from a slide. */
  private hasHeadroomToStand(ctx: ModeContext): boolean {
    const { state, world } = ctx;
    _rayOrigin.set(state.position.x, state.position.y, state.position.z);
    _rayDir.set(0, 1, 0);
    const needed = 2 * state.halfHeight + state.radius - SLIDE_HALF_HEIGHT + 0.06;
    return !world.raycast(_rayOrigin, _rayDir, needed, _ceilHit, ColliderFlags.SOLID);
  }

  /**
   * Intentional Airborne Ledge Grab: when you jump toward a barrier or rooftop edge,
   * snaps cleanly onto the lip so you can press Jump to vault OR push forward to climb up smoothly.
   */
  private tryAirborneLedgeGrab(ctx: ModeContext, dir: THREE.Vector3): boolean {
    const { state, world } = ctx;

    _rayOrigin.set(state.position.x, state.position.y + 0.15, state.position.z);
    let hitFront = world.raycast(
      _rayOrigin,
      dir,
      state.radius + 0.72,
      _frontHit,
      ColliderFlags.SOLID,
    );
    if (!hitFront || Math.abs(_frontHit.normal.y) > 0.35) {
      _rayOrigin.set(state.position.x, state.position.y - 0.35, state.position.z);
      hitFront = world.raycast(
        _rayOrigin,
        dir,
        state.radius + 0.72,
        _frontHit,
        ColliderFlags.SOLID,
      );
    }
    if (!hitFront || Math.abs(_frontHit.normal.y) > 0.35) return false;

    const probeAbove = state.position.y + 1.45;
    _rayOrigin.set(
      _frontHit.point.x - _frontHit.normal.x * 0.35,
      probeAbove,
      _frontHit.point.z - _frontHit.normal.z * 0.35,
    );
    _rayDir.set(0, -1, 0);
    const hitTop = world.raycast(
      _rayOrigin,
      _rayDir,
      2.6,
      _topHit,
      ColliderFlags.SOLID,
    );
    if (!hitTop || _topHit.normal.y < 0.78) return false;

    const lipDelta = _topHit.point.y - state.position.y;
    if (lipDelta < -0.85 || lipDelta > 1.35) return false;

    _rayOrigin.set(_topHit.point.x, _topHit.point.y + 0.15, _topHit.point.z);
    _rayDir.set(0, 1, 0);
    if (world.raycast(_rayOrigin, _rayDir, 1.85, _ceilHit, ColliderFlags.SOLID)) {
      return false;
    }

    this.ledgeGrabbed = true;
    this.ledgeHoldTimer = 0;
    this.ledgeLookAway = false;
    this.wallMode = 'none';
    this.ledgeNormal.copy(_frontHit.normal);
    this.ledgeTopPoint.copy(_topHit.point);
    this.ledgeHangPos.set(
      _frontHit.point.x + _frontHit.normal.x * (state.radius + 0.08),
      _topHit.point.y - 0.55,
      _frontHit.point.z + _frontHit.normal.z * (state.radius + 0.08),
    );
    state.position.copy(this.ledgeHangPos);
    state.velocity.set(0, 0, 0);
    state.grounded = false;
    state.jumpBufferTimer = 0;
    state.subStateLabel = 'LEDGE GRAB';
    ctx.audio?.playWallStep();
    return true;
  }
}
