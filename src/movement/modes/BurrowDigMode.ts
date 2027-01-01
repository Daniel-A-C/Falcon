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
} from '../GravityFrame';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camAim3D = new THREE.Vector3();
const _camWorldUp = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3(0, 1, 0);
const _gravityVec = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _surfRight = new THREE.Vector3();
const _surfForward = new THREE.Vector3();
const _surfWish = new THREE.Vector3();
const _rayOrig = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _candPos = new THREE.Vector3();
const _turnAxis = new THREE.Vector3();
const _tangTmp = new THREE.Vector3();
const _diveDir = new THREE.Vector3();
const _breachDir = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _surfHit = createRaycastHit();

const BASE_SWIM_SPEED = 36.0;
const TURBO_SWIM_SPEED = 58.0;
const MAX_BREACH_SPEED = 78.0;
const SURFACE_CLEARANCE = 0.24;

/**
 * Mode 12 (Terracotta): Universal Surface Phase-Swim (Splatoon x Pepper Grinder!).
 * - `Hold R2 / ZR / LMB`: Melt into ANY solid floor, hill, ramp, ceiling, or vertical
 *   skyscraper wall across the entire map! Camera stays cleanly outside the surface
 *   watching your glowing molten wake/fin while you carve at 36–58+ m/s!
 * - Seamless 90-degree Concave Corner Wrapping: swim across flat ground straight into
 *   a skyscraper base and flow vertically up the 82m wall with 0% speed loss!
 * - **Dolphin Breach Launch:** Swimming off any rooftop ledge, ramp lip, or hill crest
 *   (or pressing `X / Space`, `R1 / Q`, or releasing `R2`) erupts out of the surface
 *   at **130% swim speed (up to 78 m/s!)**.
 * - `Hold L2 / ZL / RMB`:
 *     • While Swimming: **Turbo Surge** (`58 m/s` / `209 km/h` surface speed!).
 *     • Mid-Air: **Phase-Dive** (`68 m/s` diagonal/downward spear into the next wall or hill!).
 */
export class BurrowDigMode implements MovementMode {
  public readonly id = 'burrow-dig' as const;
  public readonly name = 'Phase-Swim';
  public readonly shortName = 'Swim';
  public readonly bank = 1 as const;
  public readonly faceSlot = 3 as const;
  public readonly color = '#ea580c';
  public readonly accentColor = '#fdba74';
  public readonly controls = {
    primary: 'Phase-Swim',
    secondary: 'Turbo / Dive',
    utility: 'Breach Launch',
  };
  public readonly implemented = true;

  private swimming = false;
  private readonly swimPos = new THREE.Vector3();
  private readonly swimNormal = new THREE.Vector3(0, 1, 0);
  private readonly swimDir = new THREE.Vector3(0, 0, -1);
  private swimSpeed = BASE_SWIM_SPEED;
  private breachCooldown = 0;
  private rumbleTimer = 0;

  public onEnter(ctx: ModeContext): void {
    this.swimming = false;
    this.swimSpeed = BASE_SWIM_SPEED;
    this.breachCooldown = 0;
    this.rumbleTimer = 0;
    ctx.state.burrowing = false;
    ctx.state.swimNormal.set(0, 1, 0);
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.gravityAimActive = false;
    ctx.state.kartActive = false;
    ctx.state.jetThrusting = false;
    ctx.state.projectileActive = false;
    ctx.state.subStateLabel = 'SWIM READY';
  }

  public onExit(ctx: ModeContext): void {
    if (this.swimming) {
      // Pop cleanly outside the surface normal so capsule never clips on mode switch!
      ctx.state.position
        .copy(this.swimPos)
        .addScaledVector(this.swimNormal, ctx.state.radius + ctx.state.halfHeight + 0.08);
    }
    this.swimming = false;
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
    _camWorldUp.crossVectors(_camRight, _camAim3D);
    if (_camWorldUp.lengthSq() > 1e-5) {
      _camWorldUp.normalize();
    } else {
      _camWorldUp.copy(_gravUp);
    }

    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    if (_wishDir.lengthSq() > 1) _wishDir.normalize();
    const hasWish = _wishDir.lengthSq() > 0.01;

    const swimHeld = input.actions.primary.pressed;
    const turboHeld = input.actions.secondary.pressed;

    // 1. Try entering Surface Phase-Swim on ANY solid floor, ramp, hill, wall, or ceiling!
    if (!this.swimming && swimHeld && this.breachCooldown <= 0) {
      if (this.tryAttachToSurface(ctx, hasWish)) {
        // Attached cleanly — fall straight into active surface swimming!
      }
    }

    // 2. ACTIVE UNIVERSAL SURFACE PHASE-SWIMMING!
    if (this.swimming) {
      // Manual Dolphin Breach via R1, Jump (X / Space), or releasing R2!
      if (
        input.actions.utility.justPressed ||
        input.actions.jump.justPressed ||
        !swimHeld
      ) {
        this.performBreach(ctx, true);
        return;
      }

      // Compute camera-relative 2D tangent basis on `this.swimNormal` (works on floors, 82m walls & ceilings!)
      _surfRight
        .copy(_camRight)
        .addScaledVector(this.swimNormal, -_camRight.dot(this.swimNormal));
      if (_surfRight.lengthSq() < 1e-4) {
        _surfRight
          .copy(_camForward)
          .addScaledVector(this.swimNormal, -_camForward.dot(this.swimNormal));
      }
      if (_surfRight.lengthSq() > 1e-6) {
        _surfRight.normalize();
      } else {
        _surfRight.set(1, 0, 0);
      }

      _surfForward.crossVectors(this.swimNormal, _surfRight).normalize();
      // Ensure `W / Stick Up` always drives forward across floors/ceilings AND upward on vertical walls!
      const viewAlign =
        _surfForward.dot(_camAim3D) + _surfForward.dot(_camWorldUp) * 0.78;
      if (viewAlign < 0) {
        _surfForward.negate();
      }

      const rawStickMagSq = input.moveX * input.moveX + input.moveY * input.moveY;
      if (rawStickMagSq > 0.01) {
        _surfWish
          .set(0, 0, 0)
          .addScaledVector(_surfForward, input.moveY)
          .addScaledVector(_surfRight, input.moveX)
          .normalize();
        this.swimDir.lerp(_surfWish, 1 - Math.exp(-10.5 * dt));
      } else {
        // Gentle mouse-aim surface carving when cruising without directional keys
        _surfWish
          .copy(_camAim3D)
          .addScaledVector(this.swimNormal, -_camAim3D.dot(this.swimNormal));
        if (_surfWish.lengthSq() > 0.04) {
          _surfWish.normalize();
          this.swimDir.lerp(_surfWish, 1 - Math.exp(-3.4 * dt));
        }
      }
      // Keep swimDir strictly tangent to current surface
      this.swimDir.addScaledVector(
        this.swimNormal,
        -this.swimDir.dot(this.swimNormal),
      );
      if (this.swimDir.lengthSq() > 1e-6) {
        this.swimDir.normalize();
      } else {
        this.swimDir.copy(_surfForward);
      }

      // Speed control: preserves high incoming speed, surges to 58 m/s on L2 Turbo!
      const targetBase = turboHeld ? TURBO_SWIM_SPEED : BASE_SWIM_SPEED;
      if (this.swimSpeed < targetBase) {
        this.swimSpeed += (targetBase - this.swimSpeed) * (1 - Math.exp(-7.5 * dt));
      } else {
        this.swimSpeed = Math.max(
          targetBase,
          this.swimSpeed * Math.exp(-0.28 * dt),
        );
      }

      // Sub-stepped surface traversal: wraps 90-deg concave corners & Dolphin-Breaches off ledges!
      const totalDist = this.swimSpeed * dt;
      const steps = Math.max(1, Math.min(6, Math.ceil(totalDist / 0.6)));
      const stepDist = totalDist / steps;

      for (let s = 0; s < steps; s++) {
        // 2a. Concave Wall / Ramp Ahead Probe -> Seamless 0-loss 90-deg Wall Wrap!
        _rayOrig.copy(this.swimPos).addScaledVector(this.swimNormal, 0.3);
        const hitAhead = world.raycast(
          _rayOrig,
          this.swimDir,
          stepDist + 0.38,
          _surfHit,
          ColliderFlags.SOLID,
        );
        if (hitAhead && _surfHit.normal.dot(this.swimNormal) < 0.96) {
          _turnAxis.crossVectors(this.swimNormal, this.swimDir);
          if (_turnAxis.lengthSq() > 1e-6) {
            _turnAxis.normalize();
            this.swimDir.crossVectors(_turnAxis, _surfHit.normal).normalize();
          } else {
            this.swimDir
              .addScaledVector(_surfHit.normal, -this.swimDir.dot(_surfHit.normal))
              .normalize();
          }
          this.swimPos.copy(_surfHit.point);
          this.swimNormal.copy(_surfHit.normal);
          continue;
        }

        // 2b. Advance along tangent & track underlying hill/wall/ceiling surface!
        _candPos.copy(this.swimPos).addScaledVector(this.swimDir, stepDist);
        _rayOrig.copy(_candPos).addScaledVector(this.swimNormal, 0.75);
        _rayDir.copy(this.swimNormal).negate();
        const hitSurface = world.raycast(
          _rayOrig,
          _rayDir,
          1.55,
          _surfHit,
          ColliderFlags.SOLID,
        );

        if (hitSurface) {
          if (_surfHit.normal.dot(this.swimNormal) < 0.999) {
            _turnAxis.crossVectors(this.swimNormal, this.swimDir);
            if (_turnAxis.lengthSq() > 1e-6) {
              _turnAxis.normalize();
              this.swimDir.crossVectors(_turnAxis, _surfHit.normal).normalize();
            }
          }
          this.swimPos.copy(_surfHit.point);
          this.swimNormal.copy(_surfHit.normal);
        } else {
          // Swam clean off a rooftop lip, ramp crest, or cliff edge -> DOLPHIN BREACH LAUNCH!
          this.swimPos.copy(_candPos);
          this.performBreach(ctx, false);
          return;
        }
      }

      if (this.rumbleTimer <= 0) {
        ctx.audio?.playWallStep();
        this.rumbleTimer = turboHeld ? 0.075 : 0.12;
      }

      // Position player wake slightly outside surface so MomentumCamera is never blocked!
      state.position
        .copy(this.swimPos)
        .addScaledVector(this.swimNormal, SURFACE_CLEARANCE);
      state.velocity.copy(this.swimDir).multiplyScalar(this.swimSpeed);
      state.swimNormal.copy(this.swimNormal);
      state.burrowing = true;
      state.grounded = false;

      if (Math.hypot(this.swimDir.x, this.swimDir.z) > 0.15) {
        state.facingYaw = Math.atan2(-this.swimDir.x, -this.swimDir.z);
      }
      state.visualLean += (input.moveX * 0.75 - state.visualLean) * (1 - Math.exp(-12 * dt));
      state.visualCrouch += (1.38 - state.visualCrouch) * (1 - Math.exp(-14 * dt));
      state.isSkiing = true;

      const isWall = Math.abs(this.swimNormal.dot(_gravUp)) < 0.45;
      state.subStateLabel = turboHeld
        ? isWall
          ? 'WALL TURBO SWIM!'
          : 'TURBO PHASE-SWIM!'
        : isWall
          ? 'WALL PHASE-SWIM'
          : 'PHASE-SWIMMING';
      return;
    }

    // 3. ABOVE-SURFACE / AIRBORNE STATE (with L2 High-Speed Phase-Dive!)
    state.burrowing = false;
    if (state.grounded) {
      state.coyoteTimer = 0.13;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed && state.coyoteTimer > 0) {
      clampMinVelUp(state, _gravUp, 15.0);
      state.grounded = false;
      state.coyoteTimer = 0;
      ctx.audio?.playJump(false);
    }

    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.32);

    let targetLean = 0;
    const isPhaseDiving = !state.grounded && turboHeld;

    if (state.grounded) {
      const cruiseSpeed = 18.5;
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      const vUp = getVelUp(state, _gravUp);
      if (hasWish) {
        if (horizSpeed > 1.2) {
          const nextSpeed =
            horizSpeed < cruiseSpeed
              ? Math.min(cruiseSpeed, horizSpeed + 42 * dt)
              : horizSpeed * Math.exp(-0.6 * dt);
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
      // Airborne: zero passive Left-Stick air control, intentional L2 Phase-Dive spear!
      state.velocity.addScaledVector(_gravityVec, dt);
      if (isPhaseDiving) {
        // Spear diagonally along 3D camera aim biased downward toward the next wall or hill!
        _diveDir.copy(_camAim3D).addScaledVector(state.gravityDir, 0.55).normalize();
        const targetDiveSpeed = Math.max(state.speed, 64.0);
        state.velocity.lerp(
          _tangTmp.copy(_diveDir).multiplyScalar(targetDiveSpeed),
          1 - Math.exp(-6.5 * dt),
        );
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

    // Instant dive-to-swim catch when holding R2 (or L2+R2) and impacting a wall/hill!
    if (
      swimHeld &&
      this.breachCooldown <= 0 &&
      (state.grounded || state.wallHit || state.ceilingHit)
    ) {
      if (this.tryAttachToSurface(ctx, hasWish)) {
        return;
      }
    }

    // 5. Facing, Sub-State & Pose
    if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    state.subStateLabel = isPhaseDiving ? 'PHASE DIVE!' : 'SWIM READY';
    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += ((isPhaseDiving ? 1.45 : 0) - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = !state.grounded && state.speed > 26;
  }

  /** Attempts to meld into any adjacent solid floor, ramp, hill, wall, or ceiling. */
  private tryAttachToSurface(ctx: ModeContext, hasWish: boolean): boolean {
    const { state, camera, world } = ctx;
    let found = false;

    // Priority 1: Direct active contacts from CollisionWorld
    if (state.wallHit && state.wallNormal.lengthSq() > 0.25) {
      this.swimNormal.copy(state.wallNormal).normalize();
      _rayOrig.copy(state.position);
      _rayDir.copy(this.swimNormal).negate();
      if (world.raycast(_rayOrig, _rayDir, state.radius + 0.9, _surfHit, ColliderFlags.SOLID)) {
        this.swimPos.copy(_surfHit.point);
        this.swimNormal.copy(_surfHit.normal);
      } else {
        this.swimPos.copy(state.position).addScaledVector(this.swimNormal, -state.radius);
      }
      found = true;
    } else if (state.grounded) {
      this.swimNormal.copy(state.groundNormal).normalize();
      _rayOrig.copy(state.position).addScaledVector(_gravUp, 0.25);
      _rayDir.copy(this.swimNormal).negate();
      if (
        world.raycast(
          _rayOrig,
          _rayDir,
          state.halfHeight + state.radius + 0.95,
          _surfHit,
          ColliderFlags.SOLID,
        )
      ) {
        this.swimPos.copy(_surfHit.point);
        this.swimNormal.copy(_surfHit.normal);
      } else {
        this.swimPos
          .copy(state.position)
          .addScaledVector(this.swimNormal, -(state.halfHeight + state.radius));
      }
      found = true;
    }

    // Priority 2: Short-range omnidirectional surface-catch rays (velocity, aim, gravity down)
    if (!found) {
      let bestDist = Infinity;
      const probeDirs: Array<[THREE.Vector3, number]> = [];
      if (state.velocity.lengthSq() > 4.0) {
        probeDirs.push([_tangTmp.copy(state.velocity).normalize(), 1.95]);
      }
      probeDirs.push([_camAim3D, 1.95]);
      probeDirs.push([state.gravityDir, state.halfHeight + state.radius + 1.0]);

      for (let i = 0; i < probeDirs.length; i++) {
        const [dir, maxDist] = probeDirs[i];
        if (
          world.raycast(state.position, dir, maxDist, _surfHit, ColliderFlags.SOLID) &&
          _surfHit.distance < bestDist
        ) {
          bestDist = _surfHit.distance;
          this.swimPos.copy(_surfHit.point);
          this.swimNormal.copy(_surfHit.normal);
          found = true;
        }
      }
    }

    if (!found) return false;

    // Project incoming 3D velocity onto the surface plane with 100% speed preservation!
    const incomingSpeed = state.speed;
    _tangTmp
      .copy(state.velocity)
      .addScaledVector(this.swimNormal, -state.velocity.dot(this.swimNormal));

    if (_tangTmp.lengthSq() > 2.0) {
      this.swimDir.copy(_tangTmp).normalize();
    } else if (hasWish) {
      _tangTmp
        .copy(_wishDir)
        .addScaledVector(this.swimNormal, -_wishDir.dot(this.swimNormal));
      if (_tangTmp.lengthSq() > 1e-4) {
        this.swimDir.copy(_tangTmp).normalize();
      } else {
        this.swimDir.set(0, 1, 0);
      }
    } else {
      _tangTmp
        .copy(_camAim3D)
        .addScaledVector(this.swimNormal, -_camAim3D.dot(this.swimNormal));
      if (_tangTmp.lengthSq() > 1e-4) {
        this.swimDir.copy(_tangTmp).normalize();
      } else {
        this.swimDir
          .copy(_camForward)
          .addScaledVector(this.swimNormal, -_camForward.dot(this.swimNormal));
        if (this.swimDir.lengthSq() < 1e-4) this.swimDir.copy(_gravUp);
        this.swimDir.normalize();
      }
    }

    this.swimming = true;
    this.swimSpeed = Math.max(incomingSpeed, BASE_SWIM_SPEED);
    state.burrowing = true;
    state.grounded = false;
    state.swimNormal.copy(this.swimNormal);
    state.position
      .copy(this.swimPos)
      .addScaledVector(this.swimNormal, SURFACE_CLEARANCE);

    state.burstPending = true;
    state.burstPos.copy(this.swimPos).addScaledVector(this.swimNormal, 0.15);
    state.burstColor = '#ea580c';
    state.burstScale = 1.25;
    camera.addZoomKick(0.7);
    ctx.audio?.playPhaseSwimEnter();
    return true;
  }

  /** Erupts cleanly out of any floor, ramp, hill, or vertical wall at 130% speed! */
  private performBreach(ctx: ModeContext, manualPop: boolean): void {
    const { state, camera } = ctx;
    this.swimming = false;
    this.breachCooldown = 0.2;
    state.burrowing = false;

    const clearOffset = state.radius + state.halfHeight + 0.1;
    state.position.copy(this.swimPos).addScaledVector(this.swimNormal, clearOffset);

    const launchSpeed = Math.min(
      MAX_BREACH_SPEED,
      Math.max(this.swimSpeed * 1.3, 38.0),
    );

    if (manualPop) {
      // Manual Jump / R1 / Release pop: dolphin arc outward from surface normal + forward tangent!
      _breachDir
        .copy(this.swimDir)
        .multiplyScalar(0.78)
        .addScaledVector(this.swimNormal, 0.65)
        .normalize();
      state.velocity.copy(_breachDir).multiplyScalar(launchSpeed);
    } else {
      // Ledge / Rooftop Lip Exit Breach: shoot off along surface tangent + crisp dolphin lift kick!
      _breachDir
        .copy(this.swimDir)
        .addScaledVector(this.swimNormal, 0.24)
        .normalize();
      state.velocity.copy(_breachDir).multiplyScalar(launchSpeed);
    }

    state.grounded = false;
    state.pushKickPulse = 1.0;
    state.burstPending = true;
    state.burstPos.copy(this.swimPos).addScaledVector(this.swimNormal, 0.2);
    state.burstColor = '#fb923c';
    state.burstScale = 1.65;
    camera.addZoomKick(1.15);
    ctx.audio?.playDrillBreach();
    state.subStateLabel = 'DOLPHIN BREACH!';
  }
}
