import * as THREE from 'three';
import {
  ColliderFlags,
  createCapsuleResult,
  createRaycastHit,
} from '../../physics/Collider';
import {
  ABYSS_FLOOR_Y,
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
const _projStep = new THREE.Vector3();
const _projDir = new THREE.Vector3();
const _rayOrig = new THREE.Vector3();
const _blastVec = new THREE.Vector3();
const _clusterCenter = new THREE.Vector3();
const _intentDir = new THREE.Vector3();
const _launchDir = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _rayHit = createRaycastHit();

const MAX_STICKY_ORBS = 3;
const CLUSTER_RADIUS = 16.5;
const CLUSTER_SYNC_FUSE = 2.6;
// Multiplicative stack launch speeds: 1x = 45 m/s, 2x = 88 m/s, 3x = 134 m/s (~482 km/h!)
const STACK_LAUNCH_SPEEDS = [0, 45.0, 88.0, 134.0] as const;

interface StickyOrb {
  active: boolean;
  stuck: boolean;
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly normal: THREE.Vector3;
  age: number;
}

/**
 * Mode 10 (Yellow): 3-Stack Sticky Shockwave & No-Flick Blast-Jump!
 * - **Premier Momentum Cannonball Mode** (inspired by Fortnite Shockwave Bow & Sticky Clusters):
 * - `R2 / ZR / LMB`: **No-Flick Third-Person Blast-Jump!** Launches you forward + upward
 *   along your 3D camera aim / movement vector (`+39 m/s`) without ever flicking your mouse
 *   90 degrees down at the floor! (Up to 2 mid-air pogo charges, or rebounds off nearby walls).
 * - `Tap / Hold L2 / ZL / RMB`: **Sticky Shockwave Orb (Stack up to 3!)**
 *     • **Quick Tap** while looking ahead: Underhand-plants a Sticky Shockwave Orb right on
 *       the floor/wall at your feet without looking down!
 *     • **Hold (`>=0.18s`) or Aim at Surface**: Fires an aimed Sticky Orb (`52 m/s`) onto any wall/floor.
 * - `R1 / R / Q` (or synced 2.6s cluster fuse): **Detonate All Sticky Orbs Simultaneously!**
 *     • `1x Orb` = `45 m/s` (`162 km/h`)
 *     • `2x Orbs` = `88 m/s` (`317 km/h`)
 *     • `3x Orbs` = **`134 m/s` (`482 km/h`) Map-Crossing Human Cannonball!**
 */
export class ImpulseRocketMode implements MovementMode {
  public readonly id = 'impulse-rocket' as const;
  public readonly name = 'Shockwave';
  public readonly shortName = 'Shock';
  public readonly bank = 1 as const;
  public readonly faceSlot = 1 as const;
  public readonly color = '#eab308';
  public readonly accentColor = '#fde047';
  public readonly controls = {
    primary: 'Blast Jump',
    secondary: 'Sticky Orb (x3)',
    utility: 'Detonate Stack',
  };
  public readonly implemented = true;

  private readonly orbs: StickyOrb[] = Array.from({ length: MAX_STICKY_ORBS }, () => ({
    active: false,
    stuck: false,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
    age: 0,
  }));

  private clusterFuse = 0;
  private blastCooldown = 0;
  private orbCooldown = 0;
  private airBlastsRemaining = 2;
  private holdingThrow = false;
  private throwHoldTime = 0;
  private plantCycleIdx = 0;

  public onEnter(ctx: ModeContext): void {
    this.clearOrbs(ctx.state);
    this.blastCooldown = 0;
    this.orbCooldown = 0;
    this.airBlastsRemaining = 2;
    this.holdingThrow = false;
    this.throwHoldTime = 0;
    this.plantCycleIdx = 0;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.gravityAimActive = false;
    ctx.state.kartActive = false;
    ctx.state.burrowing = false;
    ctx.state.subStateLabel = 'SHOCKWAVE READY';
  }

  public onExit(ctx: ModeContext): void {
    this.clearOrbs(ctx.state);
    this.holdingThrow = false;
    this.throwHoldTime = 0;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.blastCooldown = Math.max(0, this.blastCooldown - dt);
    this.orbCooldown = Math.max(0, this.orbCooldown - dt);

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

    if (state.grounded || state.wallHit) {
      if (state.grounded) state.coyoteTimer = 0.13;
      this.airBlastsRemaining = 2;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.13;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 1. R2 / LMB -> No-Flick Third-Person Shockwave Blast-Jump!
    if (input.actions.primary.justPressed && this.blastCooldown <= 0) {
      this.performNoFlickBlastJump(ctx, hasWish);
    }

    // 2. L2 / RMB -> Tap for Quick Feet-Plant Sticky Orb OR Hold/Aim for Thrown Sticky Orb (up to 3x!)
    if (input.actions.secondary.justPressed && this.orbCooldown <= 0) {
      this.holdingThrow = true;
      this.throwHoldTime = 0;
    }
    if (this.holdingThrow) {
      if (input.actions.secondary.pressed) {
        this.throwHoldTime += dt;
      } else {
        const heldSec = this.throwHoldTime;
        this.holdingThrow = false;
        this.throwHoldTime = 0;
        this.deployStickyOrb(ctx, heldSec);
        this.orbCooldown = 0.12;
      }
    }

    // Also allow Circle / X (`faceRight`) as a dedicated 1-frame Quick-Feet Plant shortcut!
    if (input.actions.faceRight.justPressed && this.orbCooldown <= 0) {
      this.deployStickyOrb(ctx, 0);
      this.orbCooldown = 0.12;
    }

    // 3. R1 / Q -> Synchronized Cluster Detonation!
    const activeBeforeStep = this.getActiveOrbCount();
    if (input.actions.utility.justPressed) {
      if (activeBeforeStep > 0) {
        this.detonateCluster(ctx);
      } else if (this.orbCooldown <= 0) {
        // Convenience: pressing Q with 0 orbs plants the first Sticky Orb right at your feet!
        this.deployStickyOrb(ctx, 0);
        this.orbCooldown = 0.12;
      }
    }

    // 4. Step Active Sticky Orbs & Synced Countdown Fuse
    this.stepOrbs(dt, ctx);

    // 5. Crisp Ground Jump
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      clampMinVelUp(state, _gravUp, 14.8);
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      ctx.audio?.playJump(false);
    }

    // 6. Gravity + Ground Sprint (zero passive Left-Stick mid-air steering!)
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.3);

    let targetLean = 0;
    if (state.grounded) {
      const cruiseSpeed = 18.5;
      const horizSpeed = getTangentVelocity(state, _gravUp, _horizVel);
      const vUp = getVelUp(state, _gravUp);
      if (hasWish) {
        if (horizSpeed > 1.2) {
          const nextSpeed =
            horizSpeed < cruiseSpeed
              ? Math.min(cruiseSpeed, horizSpeed + 42 * dt)
              : horizSpeed * Math.exp(-0.48 * dt);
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
    }

    // 7. Swept Gravity-Aware Collision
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

    // 8. Sync Multi-Orb Visual Slots & HUD Sub-State
    this.syncVisualProjectiles(state);

    if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    const activeOrbs = this.getActiveOrbCount();
    if (this.holdingThrow && this.throwHoldTime >= 0.18) {
      state.subStateLabel = `AIM STICKY ORB (${Math.min(MAX_STICKY_ORBS, activeOrbs + 1)}/${MAX_STICKY_ORBS})`;
    } else if (activeOrbs > 0) {
      state.subStateLabel = `${activeOrbs}× SHOCKWAVE ARMED · ${this.clusterFuse.toFixed(1)}S`;
    } else if (!state.grounded) {
      state.subStateLabel = `AIR BLASTS · ${this.airBlastsRemaining}/2`;
    } else {
      state.subStateLabel = 'SHOCKWAVE READY';
    }

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += (0 - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = !state.grounded && state.speed > 26;
  }

  /**
   * Fires an instant third-person shockwave jump WITHOUT forcing the player to flick
   * the camera 90 degrees downward at their feet!
   * - Looking forward/up: blasts beneath/behind you to launch toward your 3D aim / movement!
   * - Deliberately aiming at a close wall/floor (<7.5m): rebounds physically off that surface!
   */
  private performNoFlickBlastJump(ctx: ModeContext, hasWish: boolean): void {
    const { state, camera, world } = ctx;

    // Check if near any solid floor/wall for unlimited surface pogos vs mid-air recoil charges
    _rayOrig.copy(state.position);
    const nearGround =
      state.grounded ||
      state.coyoteTimer > 0 ||
      world.raycast(
        _rayOrig,
        state.gravityDir,
        state.halfHeight + state.radius + 2.4,
        _rayHit,
        ColliderFlags.SOLID,
      );
    const nearSurface = nearGround || state.wallHit;

    if (!nearSurface && this.airBlastsRemaining <= 0) {
      return;
    }
    if (!nearSurface) {
      this.airBlastsRemaining -= 1;
    }

    let burstOriginCopied = false;
    // If player intentionally aimed right at a close wall/floor (< 7.2m) at a steep angle, rebound off it!
    const aimedCloseSurface =
      world.raycast(state.position, _camAim3D, 7.2, _rayHit, ColliderFlags.SOLID) &&
      (_camAim3D.dot(_gravUp) < -0.45 || Math.abs(_rayHit.normal.dot(_gravUp)) < 0.5);

    if (aimedCloseSurface) {
      _launchDir
        .subVectors(state.position, _rayHit.point)
        .normalize()
        .addScaledVector(_gravUp, 0.34)
        .normalize();
      state.burstPos.copy(_rayHit.point);
      burstOriginCopied = true;
    } else {
      // No-Flick Forward/Horizon Blast: propel forward + upward along intentional aim/wish!
      _launchDir.copy(_camAim3D);
      if (hasWish) {
        _launchDir.lerp(_wishDir, 0.42);
      }
      const curUpDot = _launchDir.dot(_gravUp);
      const minUpDot = nearSurface ? 0.52 : Math.max(0.35, curUpDot + 0.24);
      if (curUpDot < minUpDot) {
        _launchDir.addScaledVector(_gravUp, minUpDot - curUpDot);
      }
      if (_launchDir.lengthSq() < 1e-5) {
        _launchDir.copy(_gravUp);
      } else {
        _launchDir.normalize();
      }
    }

    // Cancel downward sink first so mid-air Blast-Jumps always catch & pop height crisply!
    if (getVelUp(state, _gravUp) < 0) {
      setVelUp(state, _gravUp, 0);
    }

    const impulse = nearSurface ? 39.0 : 32.0;
    state.velocity.addScaledVector(_launchDir, impulse);
    state.grounded = false;
    state.coyoteTimer = 0;
    state.pushKickPulse = 1.0;

    if (!burstOriginCopied) {
      state.burstPos.copy(state.position).addScaledVector(_launchDir, -1.25);
    }
    state.burstPending = true;
    state.burstColor = '#facc15';
    state.burstScale = 1.55;
    camera.addZoomKick(1.05);
    ctx.audio?.playExplosion(false);
    this.blastCooldown = 0.28;
  }

  /**
   * Plants or lobs a Sticky Shockwave Orb (up to 3 simultaneous stacked charges!).
   * - Quick tap (`heldSec < 0.18`) while looking forward: underhand-plants right onto the
   *   ground/wall at your feet in a neat 3-point triangle so you never look down on KB+M!
   * - Hold (`>= 0.18s`) or aiming straight at a nearby surface: shoots aimed Sticky Orb (`52 m/s`).
   */
  private deployStickyOrb(ctx: ModeContext, heldSec: number): void {
    const { state, world } = ctx;
    const slot = this.acquireOrbSlot();
    slot.age = 0;

    const cycleOffset = ((this.plantCycleIdx % 3) - 1) * 0.55;
    this.plantCycleIdx += 1;

    const lookingAtCloseSurface =
      _camAim3D.dot(_gravUp) < -0.36 &&
      world.raycast(state.position, _camAim3D, 22.0, _rayHit, ColliderFlags.SOLID);

    const wantsAimedShot = heldSec >= 0.18 || lookingAtCloseSurface;

    if (!wantsAimedShot) {
      // Quick Underhand Feet-Plant! Check floor beneath player + 0.9m ahead
      _rayOrig
        .copy(state.position)
        .addScaledVector(_camForward, 0.9)
        .addScaledVector(_camRight, cycleOffset)
        .addScaledVector(_gravUp, 0.45);
      const hitFloor = world.raycast(
        _rayOrig,
        state.gravityDir,
        state.halfHeight + state.radius + 2.8,
        _rayHit,
        ColliderFlags.SOLID,
      );
      if (hitFloor) {
        slot.active = true;
        slot.stuck = true;
        slot.position.copy(_rayHit.point);
        slot.normal.copy(_rayHit.normal);
        slot.velocity.set(0, 0, 0);
      } else if (state.wallHit) {
        slot.active = true;
        slot.stuck = true;
        slot.position
          .copy(state.position)
          .addScaledVector(state.wallNormal, -state.radius);
        slot.normal.copy(state.wallNormal);
        slot.velocity.set(0, 0, 0);
      } else {
        // High in mid-air: toss a short underhand sticky orb right below/ahead of your path!
        slot.active = true;
        slot.stuck = false;
        slot.position
          .copy(state.position)
          .addScaledVector(_camForward, 0.85)
          .addScaledVector(_camRight, cycleOffset);
        slot.velocity
          .copy(state.velocity)
          .addScaledVector(_camForward, 14.0)
          .addScaledVector(state.gravityDir, 10.0);
        slot.normal.copy(_gravUp);
      }
    } else {
      // Aimed Sticky Shockwave Shot along 3D crosshair!
      slot.active = true;
      slot.stuck = false;
      slot.position
        .copy(state.position)
        .addScaledVector(_gravUp, 0.38)
        .addScaledVector(_camAim3D, 0.95);
      slot.velocity
        .copy(_camAim3D)
        .multiplyScalar(52.0)
        .addScaledVector(_gravUp, 3.5);
      slot.normal.copy(_gravUp);
    }

    const activeCount = this.getActiveOrbCount();
    this.clusterFuse = CLUSTER_SYNC_FUSE;
    ctx.audio?.playStickyPlant(activeCount);
  }

  private stepOrbs(dt: number, ctx: ModeContext): void {
    const { state, world } = ctx;
    let anyActive = false;

    for (let i = 0; i < this.orbs.length; i++) {
      const orb = this.orbs[i];
      if (!orb.active) continue;
      anyActive = true;
      orb.age += dt;

      if (orb.stuck) continue;

      orb.velocity.addScaledVector(
        state.gravityDir,
        state.gravityStrength * 0.75 * dt,
      );
      _projStep.copy(orb.velocity).multiplyScalar(dt);
      const stepLen = _projStep.length();
      if (stepLen > 1e-4) {
        _projDir.copy(_projStep).divideScalar(stepLen);
        if (
          world.raycast(
            orb.position,
            _projDir,
            stepLen + 0.28,
            _rayHit,
            ColliderFlags.SOLID,
          )
        ) {
          orb.position.copy(_rayHit.point);
          orb.normal.copy(_rayHit.normal);
          orb.velocity.set(0, 0, 0);
          orb.stuck = true;
          continue;
        }
      }

      orb.position.add(_projStep);
      if (orb.position.y <= ABYSS_FLOOR_Y + 0.05 && state.gravityDir.y < -0.5) {
        orb.position.y = ABYSS_FLOOR_Y + 0.05;
        orb.normal.set(0, 1, 0);
        orb.velocity.set(0, 0, 0);
        orb.stuck = true;
      }
    }

    if (anyActive) {
      this.clusterFuse -= dt;
      if (this.clusterFuse <= 0) {
        this.detonateCluster(ctx);
      }
    }
  }

  /**
   * Detonates all active Sticky Shockwave Orbs simultaneously!
   * Multiplicatively stacks 1x / 2x / 3x into up to 134 m/s (482 km/h) toward your 3D aim!
   */
  private detonateCluster(ctx: ModeContext): void {
    const { state, camera } = ctx;
    let totalActive = 0;
    let inRangeCount = 0;
    let weightSum = 0;
    _clusterCenter.set(0, 0, 0);
    let lastPosOrb: StickyOrb | null = null;

    for (let i = 0; i < this.orbs.length; i++) {
      const orb = this.orbs[i];
      if (!orb.active) continue;
      totalActive += 1;
      lastPosOrb = orb;

      const dist = state.position.distanceTo(orb.position);
      if (dist <= CLUSTER_RADIUS) {
        inRangeCount += 1;
        // Full 1.0 potency anywhere within 6.5m so feet-clusters deliver 100% power reliably!
        const w =
          dist <= 6.5
            ? 1.0
            : Math.max(0.35, 1.0 - ((dist - 6.5) / (CLUSTER_RADIUS - 6.5)) * 0.65);
        weightSum += w;
        _clusterCenter.addScaledVector(orb.position, w);
      }
      orb.active = false;
      orb.stuck = false;
    }

    if (totalActive === 0) return;

    if (inRangeCount > 0 && weightSum > 0) {
      _clusterCenter.divideScalar(weightSum);
      _blastVec.subVectors(state.position, _clusterCenter);
      const distToCluster = _blastVec.length();
      if (distToCluster > 0.05) {
        _blastVec.divideScalar(distToCluster);
      } else {
        _blastVec.copy(_gravUp);
      }
      _blastVec.addScaledVector(_gravUp, 0.28).normalize();

      // Intentional 3D forward+up aim vector so close feet-clusters NEVER blast you backward!
      _intentDir.copy(_camAim3D);
      const aimUp = _intentDir.dot(_gravUp);
      if (aimUp < 0.36) {
        _intentDir.addScaledVector(_gravUp, 0.36 - aimUp);
      }
      if (_intentDir.lengthSq() < 1e-5) {
        _intentDir.copy(_gravUp);
      } else {
        _intentDir.normalize();
      }

      // Within 3.8m of cluster: steer launch cleanly along crosshair aim; farther out: physical radial wave!
      const aimBlend =
        distToCluster <= 1.2
          ? 1.0
          : distToCluster >= 4.5
            ? 0.0
            : 1.0 - (distToCluster - 1.2) / 3.3;
      _launchDir
        .copy(_blastVec)
        .lerp(_intentDir, aimBlend * 0.92)
        .normalize();

      const clampedStack = Math.min(3, inRangeCount) as 1 | 2 | 3;
      const avgFalloff = weightSum / inRangeCount;
      const targetLaunchSpeed = STACK_LAUNCH_SPEEDS[clampedStack] * avgFalloff;

      // Remove opposing velocity component, then add/reach monumental stack speed!
      const curAlong = state.velocity.dot(_launchDir);
      if (curAlong < 0) {
        state.velocity.addScaledVector(_launchDir, -curAlong);
      }
      const postAlong = Math.max(0, state.velocity.dot(_launchDir));
      const boostToAdd = Math.max(
        targetLaunchSpeed * 0.65,
        targetLaunchSpeed - postAlong,
      );
      state.velocity.addScaledVector(_launchDir, boostToAdd);

      state.grounded = false;
      state.coyoteTimer = 0;
      state.pushKickPulse = 1.0;
      camera.addZoomKick(1.1 + clampedStack * 0.22);
      state.subStateLabel =
        clampedStack === 3
          ? '3× MEGA SHOCKWAVE!'
          : clampedStack === 2
            ? '2× DOUBLE SHOCKWAVE!'
            : 'SHOCKWAVE LAUNCH!';

      state.burstPos.copy(_clusterCenter);
    } else if (lastPosOrb) {
      state.burstPos.copy(lastPosOrb.position);
    }

    state.burstPending = true;
    state.burstColor = inRangeCount >= 3 ? '#fde047' : '#38bdf8';
    state.burstScale = 1.65 + Math.min(3, Math.max(1, inRangeCount)) * 0.55;
    ctx.audio?.playClusterDetonate(Math.max(1, inRangeCount));
    this.clusterFuse = 0;
    this.syncVisualProjectiles(state);
  }

  private acquireOrbSlot(): StickyOrb {
    for (let i = 0; i < this.orbs.length; i++) {
      if (!this.orbs[i].active) return this.orbs[i];
    }
    // Recycle oldest active orb if all 3 slots are already planted
    let oldest = this.orbs[0];
    for (let i = 1; i < this.orbs.length; i++) {
      if (this.orbs[i].age > oldest.age) oldest = this.orbs[i];
    }
    return oldest;
  }

  private getActiveOrbCount(): number {
    let n = 0;
    for (let i = 0; i < this.orbs.length; i++) {
      if (this.orbs[i].active) n += 1;
    }
    return n;
  }

  private clearOrbs(state: ModeContext['state']): void {
    for (let i = 0; i < this.orbs.length; i++) {
      this.orbs[i].active = false;
      this.orbs[i].stuck = false;
    }
    this.clusterFuse = 0;
    this.syncVisualProjectiles(state);
  }

  private syncVisualProjectiles(state: ModeContext['state']): void {
    const activeCount = this.getActiveOrbCount();
    const urgency =
      this.clusterFuse > 0 ? 1 - Math.min(1, this.clusterFuse / CLUSTER_SYNC_FUSE) : 0;
    const pulseFreq = 8 + urgency * 24;
    const pulseVal = 0.5 + 0.5 * Math.sin(urgency * pulseFreq * Math.PI);

    let firstActiveSet = false;
    for (let i = 0; i < state.projectiles.length; i++) {
      const vis = state.projectiles[i];
      const src = i < this.orbs.length ? this.orbs[i] : undefined;
      if (src && src.active) {
        vis.active = true;
        vis.position.copy(src.position);
        vis.normal.copy(src.normal);
        vis.stuck = src.stuck;
        vis.color =
          activeCount >= 3 ? '#fde047' : activeCount === 2 ? '#38bdf8' : '#22d3ee';
        vis.scale = 0.95 + activeCount * 0.16;
        vis.pulse = pulseVal;

        if (!firstActiveSet) {
          state.projectileActive = true;
          state.projectilePos.copy(src.position);
          state.projectileColor = vis.color;
          firstActiveSet = true;
        }
      } else {
        vis.active = false;
      }
    }
    if (!firstActiveSet) {
      state.projectileActive = false;
    }
  }
}
