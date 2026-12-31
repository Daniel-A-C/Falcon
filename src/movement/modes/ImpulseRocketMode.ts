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
const _wishDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3(0, 1, 0);
const _gravityVec = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _projStep = new THREE.Vector3();
const _projDir = new THREE.Vector3();
const _blastVec = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _projHit = createRaycastHit();

interface ActiveProjectile {
  active: boolean;
  kind: 'rocket' | 'impulse';
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fuse: number;
}

/**
 * Mode 10 (Yellow): TF2 Rocket Jump & Fortnite Impulse Grenade!
 * - `R2 / ZR / LMB`: Fire fast Yellow Rocket (78 m/s). Detonates on surface impact with an
 *   11m radial blast (+32 m/s launch impulse — classic Jump + Shoot Feet / Wall Pogo!).
 * - `L2 / ZL / RMB`: Lob arcing Impulse Grenade (detonates on impact or 0.55s fuse) with a
 *   massive 14m pure-momentum knockback wave (+36 m/s!).
 * - `R1 / R / Q`: Remote Air-Detonate live projectile (or fire instant recoil Air-Blast if none in flight!).
 * - `X / Space`: Crisp Jump (zero passive air control — steer with rockets & impulses!).
 */
export class ImpulseRocketMode implements MovementMode {
  public readonly id = 'impulse-rocket' as const;
  public readonly name = 'Rocket';
  public readonly shortName = 'Rocket';
  public readonly bank = 1 as const;
  public readonly faceSlot = 1 as const;
  public readonly color = '#eab308';
  public readonly accentColor = '#fde047';
  public readonly controls = {
    primary: 'Rocket Jump',
    secondary: 'Impulse Grenade',
    utility: 'Air Detonate',
  };
  public readonly implemented = true;

  private readonly proj: ActiveProjectile = {
    active: false,
    kind: 'rocket',
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    fuse: 0,
  };
  private fireCooldown = 0;

  public onEnter(ctx: ModeContext): void {
    this.proj.active = false;
    this.fireCooldown = 0;
    ctx.state.projectileActive = false;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.gravityAimActive = false;
    ctx.state.kartActive = false;
    ctx.state.subStateLabel = 'ROCKET READY';
  }

  public onExit(ctx: ModeContext): void {
    this.proj.active = false;
    ctx.state.projectileActive = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);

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

    // 1. R2 -> Fire Fast Rocket along 3D camera aim!
    if (input.actions.primary.justPressed && this.fireCooldown <= 0) {
      this.spawnProjectile(ctx, 'rocket');
      this.fireCooldown = 0.32;
    }

    // 2. L2 -> Lob Arcing Impulse Grenade!
    if (input.actions.secondary.justPressed && this.fireCooldown <= 0) {
      this.spawnProjectile(ctx, 'impulse');
      this.fireCooldown = 0.38;
    }

    // 3. R1 -> Remote Air-Detonate active projectile OR Instant Directional Recoil Blast!
    if (input.actions.utility.justPressed) {
      if (this.proj.active) {
        this.detonateProjectile(ctx);
      } else if (this.fireCooldown <= 0) {
        // Instant recoil blast opposite camera aim (great for mid-air TF2 style course-correction!)
        state.velocity.addScaledVector(_camAim3D, -30.0);
        state.grounded = false;
        state.pushKickPulse = 0.95;
        state.burstPending = true;
        state.burstPos.copy(state.position).addScaledVector(_camAim3D, 1.4);
        state.burstColor = '#fde047';
        state.burstScale = 1.35;
        camera.addZoomKick(0.95);
        ctx.audio?.playExplosion(true);
        this.fireCooldown = 0.45;
      }
    }

    // 4. Advance Active Projectile (swept raycast so rockets never tunnel!)
    if (this.proj.active) {
      this.stepProjectile(dt, ctx);
    }
    state.projectileActive = this.proj.active;
    if (this.proj.active) {
      state.projectilePos.copy(this.proj.position);
      state.projectileColor = this.proj.kind === 'rocket' ? '#f59e0b' : '#38bdf8';
    }

    // 5. Crisp Ground Jump (pairs with Shoot-Feet for huge TF2 Rocket Jumps!)
    if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
      clampMinVelUp(state, _gravUp, 14.5);
      state.grounded = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      ctx.audio?.playJump(false);
    }

    // 6. Gravity + Ground Sprint (zero passive air control!)
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.32);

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

    // 8. Facing, Sub-State & Pose
    if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    state.subStateLabel = this.proj.active
      ? this.proj.kind === 'rocket'
        ? 'ROCKET IN FLIGHT'
        : 'IMPULSE ARMED'
      : 'ROCKET READY';

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += (0 - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = !state.grounded && state.speed > 26;
  }

  private spawnProjectile(ctx: ModeContext, kind: 'rocket' | 'impulse'): void {
    const { state } = ctx;
    this.proj.active = true;
    this.proj.kind = kind;
    this.proj.position
      .copy(state.position)
      .addScaledVector(_gravUp, 0.35)
      .addScaledVector(_camAim3D, 0.9);
    if (kind === 'rocket') {
      this.proj.velocity.copy(_camAim3D).multiplyScalar(78.0);
      this.proj.fuse = 2.0;
    } else {
      this.proj.velocity
        .copy(_camAim3D)
        .multiplyScalar(32.0)
        .addScaledVector(_gravUp, 6.0);
      this.proj.fuse = 0.55;
    }
    ctx.audio?.playRocketFire();
  }

  private stepProjectile(dt: number, ctx: ModeContext): void {
    const { world } = ctx;
    this.proj.fuse -= dt;

    if (this.proj.kind === 'impulse') {
      this.proj.velocity.addScaledVector(
        ctx.state.gravityDir,
        ctx.state.gravityStrength * 0.9 * dt,
      );
    }

    _projStep.copy(this.proj.velocity).multiplyScalar(dt);
    const stepLen = _projStep.length();
    if (stepLen > 1e-4) {
      _projDir.copy(_projStep).divideScalar(stepLen);
      const hit = world.raycast(
        this.proj.position,
        _projDir,
        stepLen + 0.35,
        _projHit,
        ColliderFlags.SOLID,
      );
      if (hit) {
        this.proj.position.copy(_projHit.point);
        this.detonateProjectile(ctx);
        return;
      }
    }

    this.proj.position.add(_projStep);
    if (this.proj.position.y <= 0.1) {
      this.proj.position.y = 0.1;
      this.detonateProjectile(ctx);
      return;
    }

    if (this.proj.fuse <= 0) {
      this.detonateProjectile(ctx);
    }
  }

  private detonateProjectile(ctx: ModeContext): void {
    const { state, camera } = ctx;
    const isImpulse = this.proj.kind === 'impulse';
    const radius = isImpulse ? 14.5 : 11.5;
    const maxBoost = isImpulse ? 36.0 : 32.0;

    _blastVec.subVectors(state.position, this.proj.position);
    const dist = _blastVec.length();

    if (dist < radius) {
      if (dist > 0.05) {
        _blastVec.divideScalar(dist);
      } else {
        _blastVec.copy(_gravUp);
      }
      // Subtle upward bias so shooting right at your feet gives crisp height + distance!
      _blastVec.addScaledVector(_gravUp, 0.28).normalize();
      const falloff = 1 - (dist / radius) * 0.55;
      state.velocity.addScaledVector(_blastVec, maxBoost * falloff);
      state.grounded = false;
      state.pushKickPulse = 1.0;
      camera.addZoomKick(1.15);
    }

    state.burstPending = true;
    state.burstPos.copy(this.proj.position);
    state.burstColor = isImpulse ? '#38bdf8' : '#facc15';
    state.burstScale = isImpulse ? 1.85 : 1.65;
    ctx.audio?.playExplosion(isImpulse);
    this.proj.active = false;
  }
}
