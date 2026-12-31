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
const _camAim3D = new THREE.Vector3();
const _surfForward = new THREE.Vector3();
const _surfRight = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _tangentVel = new THREE.Vector3();
const _targetTangent = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _aimGravDir = new THREE.Vector3();
const _surfaceNormal = new THREE.Vector3(0, 1, 0);
const _pushNormal = new THREE.Vector3();
const _probeDir = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _groundProbeHit = createRaycastHit();

const SKY_CEILING_Y = 260.0;

const PUSH_OFF_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [0, -1, 0],
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * Mode 7 (Magenta): Persistent Gravity Shift & Zero-G Mode.
 * - ZERO passive air control! All spatial control comes from:
 *     1. Walking on whichever floor/wall/ceiling is aligned with your current gravity.
 *     2. Pushing off ANY nearby surface (`X / Space` — works on walls, ceilings, floors, and in Zero-G!).
 *     3. Shifting GLOBAL gravity (`Hold R2 -> Release`, tilting the entire world & camera with you!).
 * - `L2 / ZL / RMB` (Tap) -> Toggles GLOBAL Zero-G (`gravityScale = 0` <-> `1`) — pure inertia + Surface Push-Off!
 * - `R1 / R / Q` -> Resets GLOBAL gravity cleanly back to `(0, -1, 0)`.
 * - Gravity shifts & Zero-G PERSIST when switching into any other mode!
 */
export class GravityShiftMode implements MovementMode {
  public readonly id = 'gravity-shift' as const;
  public readonly name = 'Gravity';
  public readonly shortName = 'Gravity';
  public readonly bank = -1 as const;
  public readonly faceSlot = 2 as const;
  public readonly color = '#ec4899';
  public readonly accentColor = '#f9a8d4';
  public readonly controls = {
    primary: 'Free 3D Shift',
    secondary: 'Zero-G (◯ Float)',
    utility: 'Cardinal Shift (◻ Reset)',
  };
  public readonly implemented = true;

  private aimingKind: 'none' | 'free' | 'cardinal' = 'none';
  private gravGrounded = false;
  private gravCoyoteTimer = 0;

  public onEnter(ctx: ModeContext): void {
    this.aimingKind = 'none';
    this.gravGrounded = ctx.state.grounded;
    this.gravCoyoteTimer = 0;
    ctx.state.modeTimeScale = 1.0;
    ctx.state.gravityAimActive = false;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.blinkMarkerActive = false;
    ctx.state.blinkVectorAimActive = false;
  }

  public onExit(ctx: ModeContext): void {
    // Persistent global gravity survives across ALL mode switches!
    this.aimingKind = 'none';
    ctx.state.modeTimeScale = 1.0;
    ctx.state.gravityAimActive = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    // 1. Camera vectors in the CURRENT TILTED GRAVITY FRAME!
    camera.getForwardInGravityPlane(_camForward);
    camera.getRightInGravityPlane(_camRight);
    camera.getAimDirection3D(_camAim3D);

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.14;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 2. Square (faceLeft) -> Reset Global Gravity cleanly to normal -Y (scale 1.0)!
    if (input.actions.faceLeft.justPressed) {
      state.gravityDir.set(0, -1, 0);
      state.gravityScale = 1.0;
      this.aimingKind = 'none';
      state.gravityAimActive = false;
      state.modeTimeScale = 1.0;
      this.triggerBurst(ctx, state.position, '#f9a8d4', 1.15);
      camera.addZoomKick(0.65);
      ctx.audio?.playGravityReset();
    }

    // 3. Circle (faceRight) -> Toggle Low-G Floaty Mode (0.25x gravity in current direction!)
    if (input.actions.faceRight.justPressed) {
      const floatyOn = state.gravityScale > 0.4 || state.gravityScale < 0.05;
      state.gravityScale = floatyOn ? 0.25 : 1.0;
      this.aimingKind = 'none';
      state.gravityAimActive = false;
      state.modeTimeScale = 1.0;
      this.triggerBurst(ctx, state.position, floatyOn ? '#c084fc' : '#ec4899', 1.15);
      camera.addZoomKick(0.65);
      ctx.audio?.playZeroGToggle(floatyOn);
    }

    // 4. L2 Tap -> Toggle Global Zero-G (0.0x <-> 1.0x)!
    if (input.actions.secondary.justPressed) {
      const zeroGOn = state.gravityScale > 0.05;
      state.gravityScale = zeroGOn ? 0.0 : 1.0;
      this.aimingKind = 'none';
      state.gravityAimActive = false;
      state.modeTimeScale = 1.0;
      if (zeroGOn) {
        this.gravGrounded = false;
        state.grounded = false;
      }
      this.triggerBurst(ctx, state.position, zeroGOn ? '#38bdf8' : '#ec4899', 1.2);
      camera.addZoomKick(0.75);
      ctx.audio?.playZeroGToggle(zeroGOn);
    }

    // 5. Hold R2 -> Free 3D Aim Gravity Shift | Hold R1 -> Strong Cardinal-Snapped Gravity Shift!
    const primaryHeld = input.actions.primary.pressed;
    const utilityHeld = input.actions.utility.pressed;

    if (this.aimingKind === 'none') {
      if (utilityHeld) {
        this.aimingKind = 'cardinal';
      } else if (primaryHeld) {
        this.aimingKind = 'free';
      }
    }

    if (this.aimingKind !== 'none') {
      const isCardinal = this.aimingKind === 'cardinal';
      const stillHeld = isCardinal ? utilityHeld : primaryHeld;
      if (stillHeld) {
        this.computeGravityAimDir(isCardinal, _aimGravDir);
        state.gravityAimActive = true;
        state.gravityAimDir.copy(_aimGravDir);
        state.modeTimeScale = this.gravGrounded ? 1.0 : 0.25;
      } else {
        this.computeGravityAimDir(isCardinal, _aimGravDir);
        state.gravityDir.copy(_aimGravDir).normalize();
        // If currently in Zero-G, restore active gravity; if in Floaty 0.25x, keep Floaty!
        if (state.gravityScale < 0.05) {
          state.gravityScale = 1.0;
        }
        this.aimingKind = 'none';
        state.gravityAimActive = false;
        state.modeTimeScale = 1.0;

        // Decisively brake opposing velocity so reversing mid-flight snaps immediately!
        const vAlongNew = state.velocity.dot(state.gravityDir);
        if (vAlongNew < 0) {
          state.velocity.addScaledVector(state.gravityDir, -vAlongNew * 0.72);
        }
        const pullImpulse = state.gravityScale < 0.5 ? 7.5 : 13.0;
        state.velocity.addScaledVector(state.gravityDir, pullImpulse);

        this.gravGrounded = false;
        state.grounded = false;
        state.pushKickPulse = 0.95;
        this.triggerBurst(ctx, state.position, isCardinal ? '#facc15' : '#ec4899', 1.45);
        camera.addZoomKick(0.95);
        ctx.audio?.playGravityShift();
      }
    } else {
      state.gravityAimActive = false;
      state.modeTimeScale = 1.0;
    }

    // 5. Probe Arbitrary Surface along `state.gravityDir` (supports floors, walls, & ceilings!)
    _gravUp.copy(state.gravityDir).negate().normalize();
    this.probeGravitySurface(ctx);

    if (this.gravGrounded) {
      this.gravCoyoteTimer = 0.14;
      state.coyoteTimer = 0.14;
    } else {
      this.gravCoyoteTimer = Math.max(0, this.gravCoyoteTimer - dt);
      state.coyoteTimer = this.gravCoyoteTimer;
    }

    // 6. Surface Push-Off (`X`) + Grounded Walking — ZERO Passive Mid-Air Control!
    const isZeroG = state.gravityScale <= 0.01;
    let targetLean = 0;

    if (state.jumpBufferTimer > 0) {
      if (!isZeroG && this.gravCoyoteTimer > 0) {
        // Gravity-relative Jump off current floor/wall/ceiling!
        const jumpSpeed = 16.5;
        const vn = state.velocity.dot(_gravUp);
        if (vn < jumpSpeed) {
          state.velocity.addScaledVector(_gravUp, jumpSpeed - vn);
        }
        // Small forward push along camera aim if pushing stick forward
        if (input.moveY > 0.25) {
          state.velocity.addScaledVector(_camForward, 4.5);
        }
        this.gravGrounded = false;
        state.grounded = false;
        this.gravCoyoteTimer = 0;
        state.jumpBufferTimer = 0;
        state.pushKickPulse = 0.7;
        ctx.audio?.playJump(false);
      } else if (this.findNearbyPushSurface(ctx, _pushNormal)) {
        // Omnidirectional Surface Push-Off (works off ANY nearby wall/pillar/ceiling in Gravity OR Zero-G!)
        const vInto = state.velocity.dot(_pushNormal);
        if (vInto < 0) state.velocity.addScaledVector(_pushNormal, -vInto);
        state.velocity.addScaledVector(_pushNormal, 14.5);
        state.velocity.addScaledVector(_camAim3D, 11.5);
        state.jumpBufferTimer = 0;
        state.grounded = false;
        this.gravGrounded = false;
        state.pushKickPulse = 0.9;
        this.triggerBurst(ctx, state.position, '#f9a8d4', 0.9);
        camera.addZoomKick(0.75);
        ctx.audio?.playWallKick();
      }
    }

    if (isZeroG) {
      // Pure Zero-G Inertia! No magical mid-air floating control — push off surfaces or shift gravity!
      state.velocity.multiplyScalar(Math.exp(-0.14 * dt));
    } else {
      _gravityVec
        .copy(state.gravityDir)
        .multiplyScalar(state.gravityStrength * state.gravityScale * 1.12);

      if (this.gravGrounded) {
        // Project camera forward & right onto the current gravity surface plane
        _surfForward
          .copy(_camForward)
          .addScaledVector(_surfaceNormal, -_camForward.dot(_surfaceNormal));
        if (_surfForward.lengthSq() < 0.01) {
          _surfForward
            .copy(_camAim3D)
            .addScaledVector(_surfaceNormal, -_camAim3D.dot(_surfaceNormal));
        }
        if (_surfForward.lengthSq() > 1e-5) _surfForward.normalize();
        _surfRight.crossVectors(_surfForward, _surfaceNormal).normalize();

        _wishDir
          .set(0, 0, 0)
          .addScaledVector(_surfForward, input.moveY)
          .addScaledVector(_surfRight, input.moveX);
        if (_wishDir.lengthSq() > 1) _wishDir.normalize();
        const hasWish = _wishDir.lengthSq() > 0.01;

        const vNormal = state.velocity.dot(_surfaceNormal);
        _tangentVel
          .copy(state.velocity)
          .addScaledVector(_surfaceNormal, -vNormal);
        const tangentSpeed = _tangentVel.length();
        const cruiseSpeed = 18.5;

        if (hasWish) {
          if (tangentSpeed > 1.2) {
            const nextSpeed =
              tangentSpeed < cruiseSpeed
                ? Math.min(cruiseSpeed, tangentSpeed + 42 * dt)
                : tangentSpeed * Math.exp(-0.7 * dt);
            _targetTangent.copy(_wishDir).multiplyScalar(nextSpeed);
            _tangentVel.lerp(_targetTangent, 1 - Math.exp(-10 * dt));
            if (_tangentVel.lengthSq() > 0.001) _tangentVel.setLength(nextSpeed);
          } else {
            _tangentVel.addScaledVector(_wishDir, 44 * dt);
          }
          targetLean = input.moveX * 0.45;
        } else {
          _tangentVel.multiplyScalar(Math.exp(-10.0 * dt));
        }

        state.velocity
          .copy(_tangentVel)
          .addScaledVector(_surfaceNormal, Math.max(0, vNormal));
        state.velocity.addScaledVector(_gravityVec, dt);
      } else {
        // Pure ballistic gravity fall — ZERO passive air control!
        state.velocity.addScaledVector(_gravityVec, dt);
        // In Low-G Floaty mode (Circle), cap terminal fall speed cleanly to 16 m/s for easy navigation!
        if (state.gravityScale < 0.5) {
          const vFall = state.velocity.dot(state.gravityDir);
          if (vFall > 16.0) {
            state.velocity.addScaledVector(state.gravityDir, -(vFall - 16.0) * (1 - Math.exp(-8 * dt)));
          }
        }
      }
    }

    // 7. Swept Sub-Stepped Collision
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
    if (state.position.y > SKY_CEILING_Y && state.gravityDir.y > 0.15) {
      state.position.y = SKY_CEILING_Y;
      if (state.velocity.y > 0) state.velocity.y = 0;
    }

    state.grounded = _capsuleRes.grounded && state.gravityDir.y < -0.5;
    state.groundNormal.copy(_capsuleRes.groundNormal);
    state.wallHit = _capsuleRes.wallHit;
    state.wallNormal.copy(_capsuleRes.wallNormal);
    state.ceilingHit = _capsuleRes.ceilingHit;

    if (_capsuleRes.grounded) {
      const vn = state.velocity.dot(_capsuleRes.groundNormal);
      if (vn < 0) state.velocity.addScaledVector(_capsuleRes.groundNormal, -vn);
    }
    if (_capsuleRes.wallHit) {
      const vn = state.velocity.dot(_capsuleRes.wallNormal);
      if (vn < 0) state.velocity.addScaledVector(_capsuleRes.wallNormal, -vn);
    }
    if (_capsuleRes.ceilingHit && state.velocity.y > 0) {
      state.velocity.y = 0;
    }

    if (!isZeroG) {
      this.probeGravitySurface(ctx);
    }

    // 8. Facing, Sub-State & Pose
    if (this.aimingKind !== 'none') {
      state.facingYaw = Math.atan2(-_camForward.x, -_camForward.z);
    } else if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    }

    const isFloaty = state.gravityScale > 0.05 && state.gravityScale < 0.5;
    const canPushOff = !this.gravGrounded && this.findNearbyPushSurface(ctx, _pushNormal);
    if (this.aimingKind === 'cardinal') {
      state.subStateLabel = `CARDINAL AIM · ${this.formatGravityLabel(_aimGravDir)}`;
    } else if (this.aimingKind === 'free') {
      state.subStateLabel = 'FREE 3D GRAVITY AIM';
    } else if (isZeroG) {
      state.subStateLabel = canPushOff ? 'ZERO-G · X PUSH-OFF' : 'ZERO-G FLOAT';
    } else if (isFloaty) {
      state.subStateLabel = `FLOATY 0.25× · ${this.formatGravityLabel(state.gravityDir)}`;
    } else if (canPushOff) {
      state.subStateLabel = `${this.formatGravityLabel(state.gravityDir)} · X PUSH`;
    } else {
      state.subStateLabel = this.formatGravityLabel(state.gravityDir);
    }

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    const targetCrouch = isZeroG || isFloaty ? 0.35 : this.aimingKind !== 'none' ? 0.5 : 0;
    state.visualCrouch += (targetCrouch - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = !this.gravGrounded && state.speed > 26;
  }

  /** Probes along `state.gravityDir` to detect any wall, ceiling, or floor we can stand/walk on! */
  private probeGravitySurface(ctx: ModeContext): void {
    const { state, world } = ctx;
    if (state.gravityScale <= 0.01) {
      this.gravGrounded = false;
      return;
    }

    const probeDist = state.halfHeight + state.radius + 0.35;
    const hit = world.raycast(
      state.position,
      state.gravityDir,
      probeDist,
      _groundProbeHit,
      ColliderFlags.SOLID,
    );
    if (hit && _groundProbeHit.normal.dot(_gravUp) > 0.62) {
      this.gravGrounded = true;
      _surfaceNormal.copy(_groundProbeHit.normal);
      return;
    }
    this.gravGrounded = false;
  }

  /** Finds any nearby solid surface within 1.15m in 6 directions for crisp Surface Push-Off! */
  private findNearbyPushSurface(ctx: ModeContext, outNormal: THREE.Vector3): boolean {
    const { state, world } = ctx;
    if (state.position.y <= state.halfHeight + state.radius + 0.35) {
      outNormal.set(0, 1, 0);
      return true;
    }
    let bestDist = 1.2;
    let found = false;
    for (let i = 0; i < PUSH_OFF_DIRS.length; i++) {
      const [dx, dy, dz] = PUSH_OFF_DIRS[i];
      _probeDir.set(dx, dy, dz);
      if (
        world.raycast(
          state.position,
          _probeDir,
          bestDist,
          _groundProbeHit,
          ColliderFlags.SOLID,
        )
      ) {
        bestDist = _groundProbeHit.distance;
        outNormal.copy(_groundProbeHit.normal);
        found = true;
      }
    }
    return found;
  }

  /**
   * Free 3D aim (R2): exact 3D camera direction with gentle ~12° snap for pure Down/Up.
   * Cardinal mode (R1): snaps strictly to the dominant ±X, ±Y, or ±Z world axis!
   */
  private computeGravityAimDir(cardinal: boolean, out: THREE.Vector3): void {
    out.copy(_camAim3D).normalize();
    if (cardinal) {
      const ax = Math.abs(out.x);
      const ay = Math.abs(out.y);
      const az = Math.abs(out.z);
      if (ax >= ay && ax >= az) {
        out.set(out.x >= 0 ? 1 : -1, 0, 0);
      } else if (ay >= ax && ay >= az) {
        out.set(0, out.y >= 0 ? 1 : -1, 0);
      } else {
        out.set(0, 0, out.z >= 0 ? 1 : -1);
      }
      return;
    }
    // Gentle 12-degree snap (cos 12° ≈ 0.978) only for pure Down or pure Up
    if (out.y < -0.978) {
      out.set(0, -1, 0);
    } else if (out.y > 0.978) {
      out.set(0, 1, 0);
    }
  }

  private formatGravityLabel(g: THREE.Vector3): string {
    if (g.y < -0.92) return 'GRAVITY · NORMAL';
    if (g.y > 0.82) return 'GRAVITY · INVERTED (+Y)';
    if (Math.abs(g.x) >= Math.abs(g.z)) {
      return g.x > 0 ? 'GRAVITY · EAST (+X)' : 'GRAVITY · WEST (-X)';
    }
    return g.z > 0 ? 'GRAVITY · SOUTH (+Z)' : 'GRAVITY · NORTH (-Z)';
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
