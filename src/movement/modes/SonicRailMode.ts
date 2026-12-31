import * as THREE from 'three';
import { createCapsuleResult } from '../../physics/Collider';
import type { GrindRail, HomingTarget, RailSample } from '../../physics/CollisionWorld';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camAim3D = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _railPos = new THREE.Vector3();
const _railTan = new THREE.Vector3();
const _railRight = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _capsuleRes = createCapsuleResult();
const _railSample: RailSample = {
  position: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  distanceAlong: 0,
  distSq: Infinity,
};
const _switchSample: RailSample = {
  position: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  distanceAlong: 0,
  distSq: Infinity,
};

interface SmartTarget {
  kind: 'orb' | 'rail';
  position: THREE.Vector3;
  orb: HomingTarget | null;
  rail: GrindRail | null;
  railDist: number;
}

/**
 * Mode 5 (Indigo): Sonic Spin-Dash, Smart Rail/Orb Homing & Air-Spin Launch.
 * - `Hold R2` on ground -> Charge Spin-Dash, Release -> Supersonic blast (52–84 m/s!),
 *   automatically snapping directly onto any locked Rail Spot or Homing Orb!
 * - `Hold L2` on ground -> Downhill Spin-Roll (curled indigo ball, slope-accelerated).
 * - `Hold L2` in mid-air -> Air Spin-Charge! Kills momentum & hovers in place while spinning up
 *   as you aim the Smart Cursor at any moving Orb or Rail Spot; Release to rocket straight into it!
 * - `X` or `R2` mid-air -> Instant Homing Attack onto locked Orb OR Rail Spot (chains endlessly!).
 * - Auto-snap Spline Rail Grinding (`R2` Rail Boost, `L2` Crouch-Tuck, `R1` Parallel Rail-Switch!).
 */
export class SonicRailMode implements MovementMode {
  public readonly id = 'sonic-rail' as const;
  public readonly name = 'Spin / Rail';
  public readonly shortName = 'Spin';
  public readonly bank = -1 as const;
  public readonly faceSlot = 0 as const;
  public readonly color = '#6366f1';
  public readonly accentColor = '#a5b4fc';
  public readonly controls = {
    primary: 'Spin / Home',
    secondary: 'Roll / Air-Spin',
    utility: 'Rail Switch',
  };
  public readonly implemented = true;

  // Ground Spin-Dash charge state
  private chargingSpin = false;
  private spinCharge = 0; // 0..1.05s
  private spinTickTimer = 0;

  // Mid-Air L2 Spin-Charge state (kills momentum -> hover-aim -> supersonic launch!)
  private airSpinCharging = false;
  private airSpinCharge = 0; // 0..0.95s
  private airSpinReady = true;

  // Rolling state
  private rolling = false;

  // Homing Attack / Targeted Launch flight state (supports BOTH Orbs & Rail Spots!)
  private homingActive = false;
  private homingSpeed = 62.0;
  private homingTimer = 0;
  private readonly activeTarget: SmartTarget = {
    kind: 'orb',
    position: new THREE.Vector3(),
    orb: null,
    rail: null,
    railDist: 0,
  };
  private readonly scanTarget: SmartTarget = {
    kind: 'orb',
    position: new THREE.Vector3(),
    orb: null,
    rail: null,
    railDist: 0,
  };
  private lastHitTargetId = -1;
  private lastHitCooldown = 0;
  private airDashReady = true;

  // Spline Rail Grinding state
  private activeRail: GrindRail | null = null;
  private railDist = 0;
  private railSpeed = 0;
  private railCooldown = 0;
  private railBoostCooldown = 0;
  private railPadCooldown = 0;
  private railSparkTimer = 0;

  // Arcade Momentum Combo Streak (chains bounces, switches, boost pads & bursts!)
  private comboCount = 0;
  private comboTimer = 0;

  public onEnter(ctx: ModeContext): void {
    this.chargingSpin = false;
    this.spinCharge = 0;
    this.spinTickTimer = 0;
    this.airSpinCharging = false;
    this.airSpinCharge = 0;
    this.airSpinReady = true;
    this.rolling = false;
    this.homingActive = false;
    this.homingTimer = 0;
    this.lastHitTargetId = -1;
    this.lastHitCooldown = 0;
    this.airDashReady = true;
    this.activeRail = null;
    this.railCooldown = 0;
    this.railBoostCooldown = 0;
    this.railPadCooldown = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.subStateLabel = '';
  }

  public onExit(ctx: ModeContext): void {
    this.chargingSpin = false;
    this.airSpinCharging = false;
    this.rolling = false;
    this.homingActive = false;
    this.activeRail = null;
    ctx.state.homingTargetActive = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.railCooldown = Math.max(0, this.railCooldown - dt);
    this.railBoostCooldown = Math.max(0, this.railBoostCooldown - dt);
    this.railPadCooldown = Math.max(0, this.railPadCooldown - dt);
    this.railSparkTimer = Math.max(0, this.railSparkTimer - dt);
    this.lastHitCooldown = Math.max(0, this.lastHitCooldown - dt);
    if (this.lastHitCooldown <= 0) this.lastHitTargetId = -1;

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
      }
    }

    // 1. Coyote & Jump buffer
    if (state.grounded) {
      state.coyoteTimer = 0.13;
      this.airDashReady = true;
      this.airSpinReady = true;
      this.airSpinCharging = false;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.13;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 2. Camera-relative wish direction & 3D aim direction
    camera.getForwardXZ(_camForward);
    camera.getRightXZ(_camRight);
    const cosPitch = Math.cos(camera.pitch);
    _camAim3D
      .set(
        -Math.sin(camera.yaw) * cosPitch,
        -Math.sin(camera.pitch),
        -Math.cos(camera.yaw) * cosPitch,
      )
      .normalize();

    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    if (_wishDir.lengthSq() > 1) _wishDir.normalize();
    const hasWish = _wishDir.lengthSq() > 0.01;

    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.42);

    // 3. Active Spline Rail Grinding
    if (this.activeRail) {
      this.updateRailGrind(dt, ctx, hasWish);
      return;
    }

    // 4. Active Homing / Targeted Launch Flight (toward Orb OR Rail Spot!)
    if (this.homingActive) {
      this.updateHomingFlight(dt, ctx);
      return;
    }

    // 5. Smart Aiming Cursor: snaps to best Moving/Static Orb OR Rail Spot!
    // Active both in mid-air AND on the ground (especially while charging Spin-Dash!)
    const hasLock = this.findBestSmartTarget(ctx, this.scanTarget);
    if (hasLock) {
      state.homingTargetActive = true;
      state.homingTargetPos.copy(this.scanTarget.position);
    } else {
      state.homingTargetActive = false;
    }

    // 6. Grounded Spin-Dash Charge & Supersonic Release (Hold R2 -> Release!)
    const primaryHeld = input.actions.primary.pressed;
    if (state.grounded && primaryHeld) {
      if (!this.chargingSpin) {
        this.chargingSpin = true;
        this.spinCharge = 0.2;
        this.spinTickTimer = 0;
        this.rolling = false;
      }
      this.spinCharge = Math.min(1.05, this.spinCharge + dt);
      if (this.spinTickTimer <= 0) {
        ctx.audio?.playSpinCharge(this.spinCharge / 1.05);
        this.spinTickTimer = 0.1;
      }
      this.spinTickTimer -= dt;
      const brake = Math.exp(-9.0 * dt);
      state.velocity.x *= brake;
      state.velocity.z *= brake;
      if (hasLock) {
        _toTarget.subVectors(this.scanTarget.position, state.position);
        state.facingYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
      } else if (hasWish) {
        state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
      } else {
        state.facingYaw = Math.atan2(-_camForward.x, -_camForward.z);
      }
    } else if (this.chargingSpin) {
      // RELEASE SPIN-DASH -> Supersonic 52–84 m/s + Arcade Combo Bonus!
      const chargeRatio = Math.min(1, this.spinCharge / 1.05);
      this.bumpCombo();
      const launchSpeed = 52.0 + chargeRatio * 32.0 + this.getComboSpeedBonus() * 0.5;
      this.chargingSpin = false;
      this.spinCharge = 0;
      this.triggerBurst(ctx, state.position, '#818cf8', 1.15);

      if (hasLock) {
        this.startTargetedLaunch(ctx, this.scanTarget, Math.max(66.0, launchSpeed));
        ctx.audio?.playSpinRelease();
        return;
      }

      const launchDir = hasWish ? _wishDir : _camForward;
      state.velocity.x = launchDir.x * launchSpeed;
      state.velocity.z = launchDir.z * launchSpeed;
      this.rolling = true;
      camera.addZoomKick(1.0 + chargeRatio * 0.45);
      ctx.audio?.playSpinRelease();
    }

    // 7. Grounded Roll (Hold L2) vs Mid-Air L2 Air Spin-Charge (kill momentum -> aim -> launch!)
    const secondaryHeld = input.actions.secondary.pressed;
    if (state.grounded) {
      if (!this.chargingSpin) {
        this.rolling = secondaryHeld || (this.rolling && state.horizontalSpeed > 28.0);
      }
    } else {
      this.rolling = false;
      if (secondaryHeld && (this.airSpinCharging || this.airSpinReady)) {
        if (!this.airSpinCharging) {
          this.airSpinCharging = true;
          this.airSpinReady = false;
          this.airSpinCharge = 0.08;
          this.spinTickTimer = 0;
          // Mostly kills momentum (~22% preserved) so you still carry a subtle drift line!
          state.velocity.x *= 0.22;
          state.velocity.z *= 0.22;
          state.velocity.y = Math.max(1.8, state.velocity.y * 0.2);
          camera.addZoomKick(0.45);
        }
        this.airSpinCharge = Math.min(1.0, this.airSpinCharge + dt);
        const chargeRatio = this.airSpinCharge;
        if (this.spinTickTimer <= 0) {
          ctx.audio?.playSpinCharge(chargeRatio);
          this.spinTickTimer = 0.095;
        }
        this.spinTickTimer -= dt;

        // Gentle horizontal drift + rising upward lift as you rev up!
        const horizDamp = Math.exp(-2.6 * dt);
        state.velocity.x *= horizDamp;
        state.velocity.z *= horizDamp;
        const targetRiseVy = 4.2 + chargeRatio * 3.8;
        state.velocity.y += (targetRiseVy - state.velocity.y) * (1 - Math.exp(-8 * dt));
        state.position.addScaledVector(state.velocity, dt);

        if (hasLock) {
          _toTarget.subVectors(this.scanTarget.position, state.position);
          state.facingYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
        } else {
          state.facingYaw = Math.atan2(-_camForward.x, -_camForward.z);
        }

        const pct = Math.round(chargeRatio * 100);
        state.subStateLabel = hasLock
          ? `AIR SPIN ${pct}% · LOCKED`
          : `AIR SPIN ${pct}%`;
        state.visualCrouch += (1.55 - state.visualCrouch) * (1 - Math.exp(-16 * dt));
        state.pushKickPulse = 0.25 + chargeRatio * 0.45;
        state.isSkiing = true;
        return;
      } else if (this.airSpinCharging) {
        // RELEASE AIR SPIN -> Charge-scaled supersonic burst (52 -> 108 m/s + combo!) with explosion VFX!
        const ratio = Math.min(1, this.airSpinCharge);
        this.bumpCombo();
        const airLaunchSpeed = Math.min(
          118.0,
          52.0 + ratio * 56.0 + this.getComboSpeedBonus() * 0.5,
        );
        this.airSpinCharging = false;
        this.airSpinCharge = 0;

        state.pushKickPulse = 1.0;
        camera.addZoomKick(1.0 + ratio * 0.6);
        this.triggerBurst(ctx, state.position, '#a5b4fc', 1.2 + ratio * 0.6);
        ctx.audio?.playSonicBoom(ratio);

        if (hasLock) {
          this.startTargetedLaunch(ctx, this.scanTarget, airLaunchSpeed);
          return;
        }

        // Free-aimed 3D rocket launch along camera aim!
        state.velocity.copy(_camAim3D).multiplyScalar(airLaunchSpeed * 0.82);
        state.velocity.y = Math.max(state.velocity.y, 5.0 + ratio * 6.0);
        state.subStateLabel = this.withCombo('SONIC BURST');
      }
    }

    // 8. Jump (Ground) OR Instant Homing Attack onto Orb / Rail Spot (Mid-Air)
    if (state.jumpBufferTimer > 0) {
      if (state.coyoteTimer > 0) {
        this.chargingSpin = false;
        this.rolling = false;
        const jumpSpeed = 16.0;
        state.velocity.addScaledVector(state.gravityDir, -jumpSpeed);
        if (state.gravityDir.y < -0.9 && state.velocity.y < jumpSpeed) {
          state.velocity.y = jumpSpeed;
        }
        state.grounded = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        ctx.audio?.playJump(true);
      } else if (hasLock) {
        state.jumpBufferTimer = 0;
        this.startTargetedLaunch(ctx, this.scanTarget, 62.0);
        return;
      }
    }

    // Mid-air R2 -> Instant Homing Attack (if locked) OR 1x short Sonic Air-Dash
    if (!state.grounded && input.actions.primary.justPressed) {
      if (hasLock) {
        this.startTargetedLaunch(ctx, this.scanTarget, 62.0);
        return;
      } else if (this.airDashReady) {
        const dashDir = hasWish ? _wishDir : _camForward;
        const dashSpeed = Math.max(state.horizontalSpeed, 28.0);
        state.velocity.x = dashDir.x * dashSpeed;
        state.velocity.z = dashDir.z * dashSpeed;
        if (state.velocity.y < 1.5) state.velocity.y = 2.5;
        this.airDashReady = false;
        camera.addZoomKick(0.75);
        ctx.audio?.playDash();
      }
    }

    // 9. Ground / Roll / Air Integration
    let targetLean = 0;
    if (state.grounded && !this.chargingSpin) {
      if (this.rolling) {
        const gDotN = _gravityVec.dot(state.groundNormal);
        state.velocity.x += (_gravityVec.x - state.groundNormal.x * gDotN) * 1.5 * dt;
        state.velocity.z += (_gravityVec.z - state.groundNormal.z * gDotN) * 1.5 * dt;
        const rollDrag = Math.exp(-0.42 * dt);
        state.velocity.x *= rollDrag;
        state.velocity.z *= rollDrag;
        if (hasWish && state.horizontalSpeed > 2.0) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          const speed = Math.min(86.0, _horizVel.length());
          _targetHoriz.copy(_wishDir).multiplyScalar(speed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-2.8 * dt)).setLength(speed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        }
        targetLean = input.moveX * 0.65;
      } else {
        const cruiseSpeed = 28.0 + this.getComboSpeedBonus() * 0.65;
        const horizSpeed = state.horizontalSpeed;
        if (hasWish) {
          if (horizSpeed > 1.5) {
            _horizVel.set(state.velocity.x, 0, state.velocity.z);
            const nextSpeed =
              horizSpeed < cruiseSpeed
                ? Math.min(cruiseSpeed, horizSpeed + 48 * dt)
                : horizSpeed * Math.exp(-0.38 * dt);
            _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
            _horizVel.lerp(_targetHoriz, 1 - Math.exp(-7.5 * dt));
            if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
            state.velocity.x = _horizVel.x;
            state.velocity.z = _horizVel.z;
          } else {
            state.velocity.addScaledVector(_wishDir, 54 * dt);
          }
          targetLean = input.moveX * 0.55;
        } else {
          const decel = Math.exp(-7.5 * dt);
          state.velocity.x *= decel;
          state.velocity.z *= decel;
        }
      }
      state.velocity.addScaledVector(_gravityVec, dt);
    } else if (!state.grounded) {
      // Committed Air Physics (low passive air control — use Air-Spin & Homing to redirect!)
      state.velocity.addScaledVector(_gravityVec, dt);
      if (hasWish) {
        const horizSpeed = state.horizontalSpeed;
        if (horizSpeed > 3.0) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          _targetHoriz.copy(_wishDir).multiplyScalar(horizSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-0.42 * dt)).setLength(horizSpeed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        } else {
          state.velocity.addScaledVector(_wishDir, 4.5 * dt);
        }
        targetLean = input.moveX * 0.35;
      }
    }

    // 10. Swept Sub-Stepped Collision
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
      const vn = state.velocity.dot(state.groundNormal);
      if (vn < 0) state.velocity.addScaledVector(state.groundNormal, -vn);
    }

    if (state.wallHit && Math.abs(state.wallNormal.y) < 0.35) {
      const vInto = state.velocity.dot(state.wallNormal);
      if (vInto < 0) state.velocity.addScaledVector(state.wallNormal, -vInto);
    }

    if (state.ceilingHit && state.velocity.y > 0) {
      state.velocity.y = 0;
    }

    // 11. Auto-Snap onto Nearby Spline Grind Rail!
    if (
      this.railCooldown <= 0 &&
      !this.chargingSpin &&
      (!state.grounded || input.actions.utility.justPressed)
    ) {
      if (this.trySnapToRail(ctx)) {
        return;
      }
    }

    // 12. Facing, Sub-State & Pose
    if (!this.chargingSpin && state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (!this.chargingSpin && hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    if (this.chargingSpin) {
      const pct = Math.round((this.spinCharge / 1.05) * 100);
      state.subStateLabel = hasLock
        ? `SPIN ${pct}% · ${this.scanTarget.kind === 'rail' ? 'RAIL LOCK' : 'ORB LOCK'}`
        : `SPIN CHARGE ${pct}%`;
    } else if (this.rolling) {
      state.subStateLabel = this.withCombo('SPIN ROLL');
    } else if (hasLock) {
      state.subStateLabel = this.withCombo(
        this.scanTarget.kind === 'rail' ? 'RAIL LOCK' : 'HOMING LOCK',
      );
    } else {
      state.subStateLabel = this.comboCount >= 2 ? `FLOW x${this.comboCount}` : '';
    }

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    const targetCrouch = this.chargingSpin || this.rolling ? 1.45 : 0;
    state.visualCrouch += (targetCrouch - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing =
      this.rolling || this.chargingSpin || state.horizontalSpeed > 28;
  }

  /**
   * Smart Aiming Cursor: scans BOTH static/moving Homing Orbs AND Rail Spots within 46m
   * aligned with the camera's 3D aim ray, snapping the lock-on reticle to the best match!
   */
  private findBestSmartTarget(ctx: ModeContext, out: SmartTarget): boolean {
    const { state, world } = ctx;
    const maxRange = 64.0;
    let bestScore = Infinity;
    let found = false;

    // 1. Scan all static & moving Homing Orbs
    const targets = world.getHomingTargets();
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t.id === this.lastHitTargetId) continue;
      _toTarget.subVectors(t.position, state.position);
      const dist = _toTarget.length();
      if (dist > maxRange || dist < 1.2) continue;

      _toTarget.divideScalar(dist);
      const aimDot = _toTarget.dot(_camAim3D);
      const horizDot = _toTarget.x * _camForward.x + _toTarget.z * _camForward.z;
      const coneDot = Math.max(aimDot, horizDot);
      if (dist > 8.5 && coneDot < 0.45) continue;

      // Strongly favor targets close to the crosshair ray
      const score = dist * (1.45 - Math.max(0, coneDot) * 0.85);
      if (score < bestScore) {
        bestScore = score;
        out.kind = 'orb';
        out.position.copy(t.position);
        out.orb = t;
        out.rail = null;
        out.railDist = 0;
        found = true;
      }
    }

    // 2. Scan Grind Rail spots (so you can Spin-Dash OR Air-Spin directly onto any rail!)
    const rails = world.getGrindRails();
    for (let i = 0; i < rails.length; i++) {
      const r = rails[i];
      const step = Math.max(6.0, r.totalLength / 14);
      for (let s = 0; s <= r.totalLength; s += step) {
        world.sampleRailAtDistance(r, s, _railPos, _railTan);
        _toTarget.subVectors(_railPos, state.position);
        const dist = _toTarget.length();
        if (dist > maxRange || dist < 2.2) continue;

        _toTarget.divideScalar(dist);
        const aimDot = _toTarget.dot(_camAim3D);
        const horizDot = _toTarget.x * _camForward.x + _toTarget.z * _camForward.z;
        const coneDot = Math.max(aimDot, horizDot);
        // Require intentional aiming toward the rail (tighter cone so orbs take priority when equally aligned)
        if (coneDot < 0.72) continue;

        const score = dist * (1.55 - coneDot * 0.85);
        if (score < bestScore) {
          bestScore = score;
          out.kind = 'rail';
          out.position.copy(_railPos);
          out.orb = null;
          out.rail = r;
          out.railDist = s;
          found = true;
        }
      }
    }

    return found;
  }

  private startTargetedLaunch(
    ctx: ModeContext,
    target: SmartTarget,
    speed: number,
  ): void {
    const { state, camera } = ctx;
    this.homingActive = true;
    this.homingSpeed = speed;
    this.homingTimer = 0.85;
    this.activeTarget.kind = target.kind;
    this.activeTarget.position.copy(target.position);
    this.activeTarget.orb = target.orb;
    this.activeTarget.rail = target.rail;
    this.activeTarget.railDist = target.railDist;
    state.grounded = false;
    state.homingTargetActive = true;
    state.homingTargetPos.copy(target.position);
    camera.addZoomKick(0.95);
    ctx.audio?.playDash();
  }

  private updateHomingFlight(dt: number, ctx: ModeContext): void {
    const { state, camera, world } = ctx;
    this.homingTimer -= dt;

    // Track live position if homing onto a moving orb!
    if (this.activeTarget.kind === 'orb' && this.activeTarget.orb) {
      this.activeTarget.position.copy(this.activeTarget.orb.position);
    }
    state.homingTargetActive = true;
    state.homingTargetPos.copy(this.activeTarget.position);

    _toTarget.subVectors(this.activeTarget.position, state.position);
    const dist = _toTarget.length();
    const hitRadius =
      this.activeTarget.kind === 'orb' && this.activeTarget.orb
        ? this.activeTarget.orb.radius + state.radius + 0.5
        : 1.55;

    if (dist <= hitRadius || this.homingTimer <= 0) {
      this.homingActive = false;
      state.homingTargetActive = false;
      this.airDashReady = true;
      this.airSpinReady = true;

      if (this.activeTarget.kind === 'rail' && this.activeTarget.rail) {
        // Snap directly into high-speed Rail Grind!
        const rail = this.activeTarget.rail;
        const s = this.activeTarget.railDist;
        world.sampleRailAtDistance(rail, s, _railPos, _railTan);
        this.activeRail = rail;
        this.railDist = s;
        const vAlong = state.velocity.dot(_railTan);
        const dirSign = Math.abs(vAlong) > 2.0 ? Math.sign(vAlong) : 1;
        this.railSpeed = dirSign * Math.max(38.0, Math.min(72.0, this.homingSpeed * 0.78));
        state.position.set(
          _railPos.x,
          _railPos.y + state.halfHeight + state.radius + 0.06,
          _railPos.z,
        );
        state.velocity.copy(_railTan).multiplyScalar(this.railSpeed);
        state.subStateLabel = 'RAIL GRIND';
        camera.addZoomKick(0.9);
        ctx.audio?.playRailSwitch();
        return;
      }

      // Orb Impact -> Big Trampoline Spring Rebound + Explosion Burst VFX + Arcade Combo!
      const orb = this.activeTarget.orb;
      this.bumpCombo();
      const comboBonus = this.getComboSpeedBonus();
      state.position.copy(this.activeTarget.position);
      state.position.y += (orb?.radius ?? 0.9) + 0.45;
      const carrySpeed = Math.max(
        20.0 + comboBonus * 0.45,
        Math.min(54.0, this.homingSpeed * 0.52 + comboBonus * 0.45),
      );
      const trampolineVy =
        orb?.kind === 'spring'
          ? 29.0 + Math.min(8, this.comboCount) * 1.0
          : 22.5 + Math.min(8, this.comboCount) * 1.35;
      state.velocity.set(
        _camForward.x * carrySpeed,
        trampolineVy,
        _camForward.z * carrySpeed,
      );
      if (orb) {
        this.lastHitTargetId = orb.id;
        this.lastHitCooldown = 0.36;
      }
      state.grounded = false;
      state.pushKickPulse = 0.9;
      state.subStateLabel = this.withCombo('TRAMPOLINE BOUNCE');
      this.triggerBurst(
        ctx,
        this.activeTarget.position,
        orb?.motion ? '#e879f9' : '#38bdf8',
        1.45 + Math.min(0.6, this.comboCount * 0.08),
      );
      camera.addZoomKick(1.1);
      ctx.audio?.playHomingBounce(this.comboCount);
      return;
    }

    _toTarget.divideScalar(dist);
    state.velocity.copy(_toTarget).multiplyScalar(this.homingSpeed);
    state.position.addScaledVector(state.velocity, dt);
    state.facingYaw = Math.atan2(-_toTarget.x, -_toTarget.z);
    state.visualCrouch = 1.45;
    state.isSkiing = true;
    state.subStateLabel =
      this.activeTarget.kind === 'rail' ? 'RAIL LAUNCH' : 'HOMING ATTACK';
  }

  private trySnapToRail(ctx: ModeContext): boolean {
    const { state, world } = ctx;
    const rails = world.getGrindRails();
    if (rails.length === 0) return false;

    const footY = state.position.y - state.halfHeight - state.radius;
    const probePos = _prevPos.set(state.position.x, footY + 0.25, state.position.z);

    let bestRail: GrindRail | null = null;
    let bestDistSq = 1.45 * 1.45;
    let bestS = 0;

    for (let i = 0; i < rails.length; i++) {
      const r = rails[i];
      world.closestPointOnRail(r, probePos, _railSample);
      if (_railSample.distSq < bestDistSq) {
        bestDistSq = _railSample.distSq;
        bestRail = r;
        bestS = _railSample.distanceAlong;
        _railPos.copy(_railSample.position);
        _railTan.copy(_railSample.tangent);
      }
    }

    if (!bestRail) return false;

    this.activeRail = bestRail;
    this.railDist = bestS;
    this.rolling = false;
    this.airDashReady = true;
    this.airSpinReady = true;

    const vAlong = state.velocity.dot(_railTan);
    const camAlong = _camForward.dot(_railTan);
    const dirSign = Math.abs(vAlong) > 2.0 ? Math.sign(vAlong) : camAlong >= 0 ? 1 : -1;
    const enterSpeed = Math.max(Math.abs(vAlong), state.horizontalSpeed, 28.0);
    this.railSpeed = dirSign * enterSpeed;

    state.position.set(
      _railPos.x,
      _railPos.y + state.halfHeight + state.radius + 0.06,
      _railPos.z,
    );
    state.velocity.copy(_railTan).multiplyScalar(this.railSpeed);
    state.grounded = false;
    state.homingTargetActive = false;
    state.jumpBufferTimer = 0;
    ctx.audio?.playRailSwitch();
    return true;
  }

  private updateRailGrind(dt: number, ctx: ModeContext, hasWish: boolean): void {
    const { state, input, camera, world } = ctx;
    const rail = this.activeRail!;

    world.sampleRailAtDistance(rail, this.railDist, _railPos, _railTan);

    const crouchTuck = input.actions.secondary.pressed;
    const slopeAccel = _gravityVec.dot(_railTan) * (crouchTuck ? 1.6 : 1.2);
    this.railSpeed += slopeAccel * dt;

    const drag = crouchTuck ? 0.09 : 0.22;
    this.railSpeed *= Math.exp(-drag * dt);
    const minRailSpeed = 24.0 + this.getComboSpeedBonus() * 0.7;
    if (Math.abs(this.railSpeed) < minRailSpeed) {
      this.railSpeed = (this.railSpeed >= 0 ? 1 : -1) * minRailSpeed;
    }

    // Check Glowing Rail Boost Sections on this lane!
    if (this.railPadCooldown <= 0 && rail.boostZones.length > 0 && rail.totalLength > 0) {
      const normT = this.railDist / rail.totalLength;
      for (let i = 0; i < rail.boostZones.length; i++) {
        const z = rail.boostZones[i];
        if (normT >= z.startT && normT <= z.endT) {
          this.bumpCombo();
          const sign = this.railSpeed >= 0 ? 1 : -1;
          this.railSpeed =
            sign *
            Math.min(
              102.0,
              Math.abs(this.railSpeed) + z.boostAdd + this.getComboSpeedBonus() * 0.35,
            );
          this.railPadCooldown = 0.55;
          state.pushKickPulse = 0.95;
          this.triggerBurst(ctx, state.position, '#facc15', 1.35);
          camera.addZoomKick(1.1);
          ctx.audio?.playRailBoost(this.comboCount);
          break;
        }
      }
    }

    // R2 -> Rail Spark Boost!
    if (input.actions.primary.justPressed && this.railBoostCooldown <= 0) {
      const sign = this.railSpeed >= 0 ? 1 : -1;
      this.railSpeed =
        sign * Math.min(88.0, Math.abs(this.railSpeed) + 16.0 + this.getComboSpeedBonus() * 0.3);
      this.railBoostCooldown = 0.55;
      camera.addZoomKick(0.85);
      ctx.audio?.playSpinRelease();
    }

    // R1 -> Parallel Rail-Switch Hop!
    if (input.actions.utility.justPressed) {
      const switched = this.tryParallelRailSwitch(ctx, rail, input.moveX);
      if (switched) return;
    }

    // X -> Jump cleanly off the rail preserving 100% tangent momentum!
    if (state.jumpBufferTimer > 0) {
      state.jumpBufferTimer = 0;
      this.activeRail = null;
      this.railCooldown = 0.26;
      this.airSpinReady = true;
      this.airDashReady = true;
      state.velocity.copy(_railTan).multiplyScalar(this.railSpeed);
      state.velocity.y = Math.max(state.velocity.y + 14.0, 15.0);
      if (hasWish) {
        state.velocity.addScaledVector(_wishDir, 3.5);
      }
      camera.addZoomKick(0.75);
      ctx.audio?.playJump(true);
      return;
    }

    this.railDist += this.railSpeed * dt;
    if (this.railDist <= 0 || this.railDist >= rail.totalLength) {
      this.activeRail = null;
      this.railCooldown = 0.26;
      this.airSpinReady = true;
      this.airDashReady = true;
      state.velocity.copy(_railTan).multiplyScalar(this.railSpeed);
      state.velocity.y = Math.max(state.velocity.y, 5.5);
      camera.addZoomKick(0.6);
      ctx.audio?.playWhoosh(0.95);
      return;
    }

    world.sampleRailAtDistance(rail, this.railDist, _railPos, _railTan);
    state.position.set(
      _railPos.x,
      _railPos.y + state.halfHeight + state.radius + 0.06,
      _railPos.z,
    );
    state.velocity.copy(_railTan).multiplyScalar(this.railSpeed);

    const sign = this.railSpeed >= 0 ? 1 : -1;
    state.facingYaw = Math.atan2(-_railTan.x * sign, -_railTan.z * sign);

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (input.moveX * 0.65 - state.visualLean) * poseBlend;
    state.visualCrouch += ((crouchTuck ? 1.1 : 0.35) - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = true;
    state.subStateLabel = this.withCombo(
      this.railPadCooldown > 0.25
        ? 'TURBO BOOST'
        : crouchTuck
          ? 'RAIL TUCK'
          : 'RAIL GRIND',
    );

    if (this.railSparkTimer <= 0) {
      ctx.audio?.playWallStep();
      this.railSparkTimer = 0.16;
    }
  }

  private tryParallelRailSwitch(
    ctx: ModeContext,
    currentRail: GrindRail,
    steerX: number,
  ): boolean {
    const { state, camera, world } = ctx;
    const rails = world.getGrindRails();
    const sign = this.railSpeed >= 0 ? 1 : -1;
    _railRight.crossVectors(_railTan, _upAxis).normalize().multiplyScalar(sign);

    let bestRail: GrindRail | null = null;
    let bestScore = Infinity;
    let bestS = 0;

    for (let i = 0; i < rails.length; i++) {
      const candidate = rails[i];
      if (candidate.id === currentRail.id) continue;
      world.closestPointOnRail(candidate, state.position, _switchSample);
      const dist = Math.sqrt(_switchSample.distSq);
      if (dist > 12.5 || dist < 1.0) continue;

      _toTarget.subVectors(_switchSample.position, state.position);
      const sideDot = _toTarget.dot(_railRight);
      if (Math.abs(steerX) > 0.25 && sideDot * steerX < 0) continue;

      if (dist < bestScore) {
        bestScore = dist;
        bestRail = candidate;
        bestS = _switchSample.distanceAlong;
      }
    }

    if (!bestRail) return false;

    this.activeRail = bestRail;
    this.railDist = bestS;
    this.bumpCombo();
    const switchSign = this.railSpeed >= 0 ? 1 : -1;
    this.railSpeed = switchSign * Math.min(96.0, Math.abs(this.railSpeed) + 4.5);
    world.sampleRailAtDistance(bestRail, bestS, _railPos, _railTan);
    state.position.set(
      _railPos.x,
      _railPos.y + state.halfHeight + state.radius + 0.06,
      _railPos.z,
    );
    state.velocity.copy(_railTan).multiplyScalar(this.railSpeed);
    state.subStateLabel = this.withCombo('RAIL SWITCH');
    this.triggerBurst(ctx, state.position, '#a5b4fc', 0.9);
    camera.addZoomKick(0.8);
    ctx.audio?.playRailSwitch();
    return true;
  }

  private bumpCombo(): void {
    this.comboCount = Math.min(12, this.comboCount + 1);
    this.comboTimer = 4.5;
  }

  private getComboSpeedBonus(): number {
    return Math.min(8, this.comboCount) * 4.5;
  }

  private withCombo(label: string): string {
    return this.comboCount >= 2 ? `${label} · x${this.comboCount}` : label;
  }

  private triggerBurst(
    ctx: ModeContext,
    pos: THREE.Vector3,
    color: string,
    scale = 1.0,
  ): void {
    ctx.state.burstPending = true;
    ctx.state.burstPos.copy(pos);
    ctx.state.burstColor = color;
    ctx.state.burstScale = scale;
  }
}
