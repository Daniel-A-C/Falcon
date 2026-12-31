import * as THREE from 'three';
import {
  ColliderFlags,
  createCapsuleResult,
  createRaycastHit,
} from '../../physics/Collider';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camAimDir = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _slopeGravity = new THREE.Vector3();
const _downSlope = new THREE.Vector3();
const _preImpactVel = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _toAnchor = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _snapOrigin = new THREE.Vector3();
const _snapDir = new THREE.Vector3(0, -1, 0);
const _capsuleRes = createCapsuleResult();
const _grappleHit = createRaycastHit();
const _snapHit = createRaycastHit();

const GRAPPLE_MAX_RANGE = 68;
const GRAPPLE_REEL_ACCEL = 22;
const GRAPPLE_MIN_LENGTH = 3.5;

/**
 * Mode 2 (Electric Cyan): Skate & Frictionless Hill Skiing.
 * - `ZL / L2 / Shift` toggles between:
 *     1) FRICTIONLESS SKI (true Tribes momentum: low steering authority, hills rule velocity)
 *     2) CARVE SKATE (active carving + punchy `ZR` Push strides)
 * - `R / R1 / Q` fires a cross-mode Crimson Red Grapple Hook (Just Cause-style gentle reel-in
 *   + tether constraint for orbit-carving and momentum pulls!).
 */
export class SkateSkiMode implements MovementMode {
  public readonly id = 'skate-ski' as const;
  public readonly name = 'Float / Ski';
  public readonly shortName = 'Float / Ski';
  public readonly bank = 0 as const;
  public readonly faceSlot = 1 as const;
  public readonly color = '#06b6d4';
  public readonly accentColor = '#67e8f9';
  public readonly controls = {
    primary: 'Push',
    secondary: 'Float / Ski',
    utility: 'Grapple',
  };
  public readonly implemented = true;

  /** Toggled via `ZL / L2 / Shift`: true = Float (default, zero stick propulsion), false = Ski (sharp carving). */
  private floatToggled = true;
  private pushCooldown = 0;

  // Cross-mode targeted grapple hook (R1 / R / Q)
  private grappleActive = false;
  private grappleLength = 0;
  private readonly grappleAnchor = new THREE.Vector3();

  public onEnter(ctx: ModeContext): void {
    this.pushCooldown = 0;
    this.grappleActive = false;
    ctx.state.tetherActive = false;
    ctx.state.subStateLabel = this.floatToggled ? 'FLOAT' : 'SKI';
  }

  public onExit(ctx: ModeContext): void {
    this.grappleActive = false;
    ctx.state.tetherActive = false;
    ctx.state.grappleTargetInRange = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.pushKickPulse = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.pushCooldown = Math.max(0, this.pushCooldown - dt);
    state.pushKickPulse = Math.max(0, state.pushKickPulse - dt * 4.5);

    // 1. Toggle Float (default, zero stick propulsion) <-> Ski (sharp carving) on ZL / L2 / Shift
    if (input.actions.secondary.justPressed) {
      this.floatToggled = !this.floatToggled;
      ctx.audio?.playBankTick();
    }
    state.subStateLabel = this.floatToggled ? 'FLOAT' : 'SKI';

    const wasGrounded = state.grounded;

    // 2. Coyote & Jump Buffer timers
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

    // 3. Camera-relative wish direction
    camera.getForwardXZ(_camForward);
    camera.getRightXZ(_camRight);
    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    const wishMag = _wishDir.length();
    if (wishMag > 1) {
      _wishDir.divideScalar(wishMag);
    }
    const hasWish = wishMag > 0.08;

    // 4. Cross-mode Targeted Grapple Hook (R1 / R / Q) — Crimson Red accent!
    camera.camera.getWorldDirection(_camAimDir);
    _rayOrigin.copy(camera.camera.position);
    const aimHit = world.raycast(
      _rayOrigin,
      _camAimDir,
      GRAPPLE_MAX_RANGE,
      _grappleHit,
      ColliderFlags.SOLID,
    );
    state.grappleTargetInRange = aimHit && _grappleHit.distance > 3.5;

    if (input.actions.utility.justPressed && state.grappleTargetInRange) {
      this.grappleActive = true;
      this.grappleAnchor.copy(_grappleHit.point);
      this.grappleLength = Math.max(
        GRAPPLE_MIN_LENGTH,
        state.position.distanceTo(this.grappleAnchor),
      );
      state.tetherActive = true;
      state.tetherAnchor.copy(this.grappleAnchor);
      state.tetherColor = '#ef4444'; // Crimson Red cross-mode tether!
      ctx.audio?.playGrappleFire();
    } else if (!input.actions.utility.pressed && this.grappleActive) {
      this.grappleActive = false;
      state.tetherActive = false;
      ctx.audio?.playGrappleRelease();
    }

    if (this.grappleActive) {
      _toAnchor.subVectors(this.grappleAnchor, state.position);
      const dist = _toAnchor.length();
      if (dist < GRAPPLE_MIN_LENGTH) {
        // Auto-release when reeled right up to the anchor
        this.grappleActive = false;
        state.tetherActive = false;
        ctx.audio?.playGrappleRelease();
      } else {
        _toAnchor.divideScalar(dist);

        // Just Cause-style gentle continuous reel-in pull toward anchor
        state.velocity.addScaledVector(_toAnchor, GRAPPLE_REEL_ACCEL * dt);

        // Gently shorten tether while reeling so you can orbit-carve tightly around hills/pillars
        this.grappleLength = Math.max(
          GRAPPLE_MIN_LENGTH,
          Math.min(this.grappleLength, dist) - 4.5 * dt,
        );

        // Tether distance constraint: redirect outward radial velocity into tangential carve speed!
        if (dist >= this.grappleLength) {
          const radialVel = state.velocity.dot(_toAnchor);
          if (radialVel < 0) {
            state.velocity.addScaledVector(_toAnchor, -radialVel);
          }
        }
      }
    }

    // 5. Punchy Skate Push (ZR / R2 / LMB) — unmistakable stride burst + kick pulse!
    if (
      state.grounded &&
      input.actions.primary.pressed &&
      this.pushCooldown <= 0
    ) {
      const pushDir = hasWish
        ? _wishDir
        : state.horizontalSpeed > 1.5
          ? _horizVel.set(state.velocity.x, 0, state.velocity.z).normalize()
          : _horizVel.set(-Math.sin(state.facingYaw), 0, -Math.cos(state.facingYaw));

      const currentHoriz = state.horizontalSpeed;
      const gain = currentHoriz < 24 ? 9.5 : currentHoriz < 36 ? 5.0 : 2.5;
      state.velocity.addScaledVector(pushDir, gain);
      state.pushKickPulse = 1.0;
      ctx.audio?.playSkatePush();
      this.pushCooldown = 0.42;
    }

    // 6. Ground vs Air movement math
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale);

    let targetLean = 0;

    if (state.grounded) {
      const n = state.groundNormal;

      // Project velocity onto surface tangent plane
      const vn = state.velocity.dot(n);
      if (vn < 0) {
        state.velocity.addScaledVector(n, -vn);
      }

      if (this.floatToggled) {
        // --- PURE FRICTIONLESS FLOAT (Zero Left-Stick propulsion or steering!) ---
        // Momentum, hill gravity, Push (ZR), R1 Grapple, or toggling into CARVE are the ONLY ways to change velocity.
        const gDotN = _gravityVec.dot(n);
        _slopeGravity.copy(_gravityVec).addScaledVector(n, -gDotN);
        const slopeAccelMult = _slopeGravity.lengthSq() > 0.4 ? 1.5 : 1.0;
        state.velocity.addScaledVector(_slopeGravity, slopeAccelMult * dt);

        if (hasWish) {
          targetLean = input.moveX * Math.min(1, state.horizontalSpeed / 24);
        }

        // Ultra-low frictionless hover drag + soft aerodynamic drag above 55 m/s (~198 km/h)
        const speed = state.speed;
        const drag = speed > 55 ? 0.018 + (speed - 55) * 0.005 : 0.018;
        state.velocity.multiplyScalar(Math.exp(-drag * dt));
      } else {
        // --- CARVING SKI MODE (Momentum-biased sweeping carves, uninterrupted flow) ---
        const cruiseSpeed = 24.0;
        const horizSpeed = state.horizontalSpeed;

        const gDotN = _gravityVec.dot(n);
        _slopeGravity.copy(_gravityVec).addScaledVector(n, -gDotN);
        state.velocity.addScaledVector(_slopeGravity, 1.15 * dt);

        if (hasWish) {
          if (horizSpeed > 1.5) {
            _horizVel.set(state.velocity.x, 0, state.velocity.z);
            const nextSpeed =
              horizSpeed < cruiseSpeed
                ? Math.min(cruiseSpeed, horizSpeed + 16 * dt)
                : horizSpeed * Math.exp(-0.14 * dt);
            _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
            // Weighty ski carving biased toward current momentum (no twitchy snapping)
            const carveBlend = 1 - Math.exp(-2.6 * dt);
            _horizVel.lerp(_targetHoriz, carveBlend);
            if (_horizVel.lengthSq() > 0.001) {
              _horizVel.setLength(nextSpeed);
            }
            state.velocity.x = _horizVel.x;
            state.velocity.z = _horizVel.z;
          } else {
            state.velocity.addScaledVector(_wishDir, 22 * dt);
          }
          targetLean = input.moveX * Math.min(1, horizSpeed / 18);
        } else {
          // Gentle ski coast when stick is neutral — never abruptly interrupts momentum!
          const coast = Math.exp(-0.55 * dt);
          state.velocity.x *= coast;
          state.velocity.z *= coast;
        }
      }
    } else {
      // --- AIRBORNE: Pure inertia in Float mode, subtle carve in Ski mode ---
      state.velocity.addScaledVector(_gravityVec, dt);

      if (hasWish && !this.floatToggled) {
        const horizSpeed = state.horizontalSpeed;
        if (horizSpeed > 4.0) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          _targetHoriz.copy(_wishDir).multiplyScalar(horizSpeed);
          const airBlend = 1 - Math.exp(-1.1 * dt);
          _horizVel.lerp(_targetHoriz, airBlend).setLength(horizSpeed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        } else {
          state.velocity.addScaledVector(_wishDir, 12 * dt);
        }
        targetLean = input.moveX * 0.45;
      } else if (hasWish) {
        targetLean = input.moveX * 0.3;
      }

      const speed = state.speed;
      if (speed > 55) {
        state.velocity.multiplyScalar(Math.exp(-(speed - 55) * 0.005 * dt));
      }
    }

    // 7. Jump / Uphill Crest Launch
    let justJumped = false;
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      const uphillBonus = state.velocity.y > 2.0 ? 2.4 : 0;
      const jumpImpulse = 13.0 + uphillBonus;
      state.velocity.addScaledVector(state.gravityDir, -jumpImpulse);
      if (state.gravityDir.y < -0.9 && state.velocity.y < jumpImpulse) {
        state.velocity.y = jumpImpulse;
      }
      ctx.audio?.playJump(uphillBonus > 0);
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      justJumped = true;
    }

    // 8. Integrate & Swept Sub-Stepped Resolve Collisions (anti-tunneling + smooth hills!)
    _preImpactVel.copy(state.velocity);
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

    // Ground-snap probe: keeps capsule smoothly glued to curved hills & triangle seams
    // while still allowing fast uphill ramp crests (vy >= 4.5) to launch cleanly into the air!
    if (
      wasGrounded &&
      !state.grounded &&
      !justJumped &&
      !this.grappleActive &&
      state.gravityScale > 0 &&
      state.velocity.y < 4.5
    ) {
      const footOffset = state.halfHeight + state.radius;
      _snapOrigin.set(
        state.position.x,
        state.position.y - footOffset + 0.18,
        state.position.z,
      );
      _snapDir.copy(state.gravityDir);
      if (
        world.raycast(
          _snapOrigin,
          _snapDir,
          0.72,
          _snapHit,
          ColliderFlags.SOLID,
        ) &&
        _snapHit.normal.y >= world.groundNormalMinY
      ) {
        state.position.y = _snapHit.point.y + footOffset - 0.005;
        state.grounded = true;
        state.groundNormal.copy(_snapHit.normal);
        // Project velocity smoothly along the newly snapped hill slope
        const vn = state.velocity.dot(state.groundNormal);
        state.velocity.addScaledVector(state.groundNormal, -vn);
      }
    }

    if (!wasGrounded && state.grounded) {
      const n = state.groundNormal;
      const impactIntoNormal = -_preImpactVel.dot(n);
      const isSlope = n.y < 0.992;

      if (isSlope && impactIntoNormal > 3.0) {
        const gDotN = state.gravityDir.dot(n);
        _downSlope.copy(state.gravityDir).addScaledVector(n, -gDotN);
        if (_downSlope.lengthSq() > 1e-6) {
          _downSlope.normalize();
          state.velocity.copy(_preImpactVel).addScaledVector(n, impactIntoNormal);
          const alignedDownhill = state.velocity.dot(_downSlope) >= -1.0;
          const baseConv = this.floatToggled ? 0.98 : 0.85;
          const conversion = alignedDownhill ? baseConv : 0.45;
          state.velocity.addScaledVector(_downSlope, impactIntoNormal * conversion);
          if (alignedDownhill && impactIntoNormal > 8.0) {
            state.velocity.addScaledVector(_downSlope, this.floatToggled ? 4.5 : 3.0);
            ctx.audio?.playLand(impactIntoNormal, true);
          } else {
            ctx.audio?.playLand(impactIntoNormal, false);
          }
        }
      } else if (impactIntoNormal > 0) {
        state.velocity.addScaledVector(n, impactIntoNormal);
        if (impactIntoNormal > 3.5) {
          ctx.audio?.playLand(impactIntoNormal, false);
        }
      }
    } else if (state.grounded) {
      const vn = state.velocity.dot(state.groundNormal);
      if (vn < 0) {
        state.velocity.addScaledVector(state.groundNormal, -vn);
      }
    }

    if (state.wallHit) {
      const vIntoWall = state.velocity.dot(state.wallNormal);
      if (vIntoWall < 0) {
        state.velocity.addScaledVector(state.wallNormal, -vIntoWall);
      }
    }

    if (state.ceilingHit && state.velocity.y > 0) {
      state.velocity.y = 0;
    }

    // 9. Facing yaw + procedural pose
    if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    const poseBlend = 1 - Math.exp(-12 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    // FLOAT = upright hover (no ground ski trail); SKI = crouched carving stance + cyan ski trail!
    const targetCrouch = this.floatToggled ? 0 : 1;
    state.visualCrouch += (targetCrouch - state.visualCrouch) * poseBlend;
    state.isSkiing = !this.floatToggled && state.grounded;
  }
}
