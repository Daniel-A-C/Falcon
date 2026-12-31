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
const _wishDir = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _horizVel = new THREE.Vector3();
const _targetHoriz = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _probePt = new THREE.Vector3();
const _downAxis = new THREE.Vector3(0, -1, 0);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _capsuleRes = createCapsuleResult();
const _aimHit = createRaycastHit();
const _ledgeTopHit = createRaycastHit();
const _ceilHit = createRaycastHit();

const MAX_BLINK_RANGE = 56.0;
const UP_BLINK_HEIGHT = 16.5;
const MAX_CHARGES = 3;
const CHARGE_REGEN_SEC = 0.9;

/**
 * Mode 6 (Violet): Precision Dishonored Blink & 2-Phase Vector Redirect Teleport.
 * - `Hold L2 / ZL / RMB` -> Precision Dishonored Blink (56m, forgiving Ledge-Snap, 0.18x Daud Slow-Mo in air),
 *   Release -> Teleports cleanly AND STOPS ALL MOMENTUM for surgical platform landings!
 * - `Hold R2 / ZR / LMB` -> 2-Phase Vector Blink:
 *     • Phase 1 (Hold R2): Place destination marker (release immediately to preserve current momentum!).
 *     • Phase 2 (Hold R2 + Hold X): Locks destination marker in place and projects a glowing 3D Launch Arrow
 *       that you aim with the camera! Release R2 to teleport AND catapult along that exact 3D launch vector!
 * - `X / Space` mid-air (when not aiming) -> Instant Vertical Up-Blink (+16.5m straight up!).
 * - `R1 / R / Q` -> Drop / Recall Violet Warp Anchor Beacon (hold 0.4s to clear).
 */
export class BlinkMode implements MovementMode {
  public readonly id = 'blink' as const;
  public readonly name = 'Blink';
  public readonly shortName = 'Blink';
  public readonly bank = -1 as const;
  public readonly faceSlot = 1 as const;
  public readonly color = '#a855f7';
  public readonly accentColor = '#d8b4fe';
  public readonly controls = {
    primary: 'Vector Blink (+X Aim)',
    secondary: 'Precision Stop Blink',
    utility: 'Warp Anchor',
  };
  public readonly implemented = true;

  private charges = MAX_CHARGES;
  private chargeRegenTimer = 0;

  private aimingKind: 'none' | 'precision' | 'vector' = 'none';
  private vectorPhase2Locked = false;
  private aimCancelled = false;
  private readonly targetPos = new THREE.Vector3();
  private readonly launchDir = new THREE.Vector3(0, 0, -1);
  private targetLedgeSnap = false;

  private warpHoldTimer = 0;
  private warpClearedThisHold = false;

  public onEnter(ctx: ModeContext): void {
    this.charges = MAX_CHARGES;
    this.chargeRegenTimer = 0;
    this.aimingKind = 'none';
    this.vectorPhase2Locked = false;
    this.aimCancelled = false;
    this.targetLedgeSnap = false;
    this.warpHoldTimer = 0;
    this.warpClearedThisHold = false;
    ctx.state.modeTimeScale = 1.0;
    ctx.state.blinkMarkerActive = false;
    ctx.state.blinkVectorAimActive = false;
    ctx.state.tetherActive = false;
    ctx.state.leftTetherActive = false;
    ctx.state.homingTargetActive = false;
    ctx.state.subStateLabel = `BLINK ${this.charges}/${MAX_CHARGES}`;
  }

  public onExit(ctx: ModeContext): void {
    this.aimingKind = 'none';
    this.vectorPhase2Locked = false;
    this.aimCancelled = false;
    ctx.state.modeTimeScale = 1.0;
    ctx.state.blinkMarkerActive = false;
    ctx.state.blinkVectorAimActive = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    // 1. Charge Regeneration (instant refill on ground, 0.9s/charge in air)
    if (state.grounded) {
      this.charges = MAX_CHARGES;
      this.chargeRegenTimer = 0;
      state.coyoteTimer = 0.13;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
      if (this.charges < MAX_CHARGES && this.aimingKind === 'none') {
        this.chargeRegenTimer += dt;
        if (this.chargeRegenTimer >= CHARGE_REGEN_SEC) {
          this.chargeRegenTimer -= CHARGE_REGEN_SEC;
          this.charges = Math.min(MAX_CHARGES, this.charges + 1);
        }
      }
    }

    if (input.actions.jump.justPressed) {
      state.jumpBufferTimer = 0.13;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    // 2. Camera-relative wish & 3D aim vectors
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

    // 3. Warp Anchor Beacon (R1 / R / Q): Tap to drop / Tap to warp back / Hold 0.4s to clear
    if (input.actions.utility.justPressed) {
      this.warpHoldTimer = 0;
      this.warpClearedThisHold = false;
    }
    if (input.actions.utility.pressed && state.warpAnchorActive && !this.warpClearedThisHold) {
      this.warpHoldTimer += dt;
      if (this.warpHoldTimer >= 0.4) {
        state.warpAnchorActive = false;
        this.warpClearedThisHold = true;
        ctx.audio?.playWarpDrop();
      }
    }
    if (input.actions.utility.justReleased && !this.warpClearedThisHold) {
      if (!state.warpAnchorActive) {
        state.warpAnchorActive = true;
        state.warpAnchorPos.copy(state.position);
        this.triggerBurst(ctx, state.position, '#c084fc', 0.9);
        ctx.audio?.playWarpDrop();
      } else {
        const carriedSpeed = state.speed;
        state.position.copy(state.warpAnchorPos);
        world.resolveCapsule(
          state.position,
          state.radius,
          state.halfHeight,
          _capsuleRes,
        );
        state.position.copy(_capsuleRes.position);
        state.prevPosition.copy(state.position);
        if (carriedSpeed > 6.0) {
          state.velocity.copy(_camAim3D).multiplyScalar(carriedSpeed);
        }
        state.warpAnchorActive = false;
        state.grounded = false;
        state.pushKickPulse = 0.95;
        this.charges = Math.min(MAX_CHARGES, this.charges + 1);
        this.triggerBurst(ctx, state.position, '#e879f9', 1.45);
        camera.addZoomKick(1.05);
        ctx.audio?.playWarpRecall();
      }
    }

    // 4. Blink Aiming:
    //    • Hold L2 -> Precision Dishonored Blink (stops momentum on arrival!)
    //    • Hold R2 -> Phase 1 Place Destination; Hold R2 + X -> Phase 2 Aim Launch Vector!
    const primaryHeld = input.actions.primary.pressed;
    const secondaryHeld = input.actions.secondary.pressed;
    const jumpHeld = input.actions.jump.pressed;

    if (!primaryHeld && !secondaryHeld) {
      this.aimCancelled = false;
    }

    if (this.aimingKind === 'none') {
      if (!this.aimCancelled && this.charges > 0) {
        if (secondaryHeld) {
          this.aimingKind = 'precision';
          this.vectorPhase2Locked = false;
        } else if (primaryHeld) {
          this.aimingKind = 'vector';
          this.vectorPhase2Locked = false;
          this.computeBlinkTarget(ctx);
        }
      }
    } else if (this.aimingKind === 'precision') {
      // L2 Precision Blink: X cancels cleanly, releasing L2 teleports & STOPS momentum!
      if (input.actions.jump.justPressed) {
        this.aimingKind = 'none';
        this.aimCancelled = true;
        state.jumpBufferTimer = 0;
      } else if (secondaryHeld) {
        this.computeBlinkTarget(ctx);
        state.blinkMarkerActive = true;
        state.blinkMarkerPos.copy(this.targetPos);
        state.blinkMarkerIsPrecision = true;
        state.blinkMarkerLedgeSnap = this.targetLedgeSnap;
        state.blinkVectorAimActive = false;
        state.modeTimeScale = state.grounded ? 1.0 : 0.18;
      } else {
        this.computeBlinkTarget(ctx);
        this.executePrecisionBlink(ctx);
        this.aimingKind = 'none';
      }
    } else if (this.aimingKind === 'vector') {
      // R2 2-Phase Vector Blink:
      // - Tap L2 to cancel cleanly
      // - While holding R2:
      //     • If X is pressed/held -> lock destination marker & aim 3D Launch Arrow!
      //     • Release R2 -> execute teleport (with aimed Launch Vector if Phase 2 was used, or preserve momentum!)
      if (input.actions.secondary.justPressed) {
        this.aimingKind = 'none';
        this.vectorPhase2Locked = false;
        this.aimCancelled = true;
      } else if (primaryHeld) {
        if (jumpHeld) {
          if (!this.vectorPhase2Locked) {
            // Lock the already-placed Phase 1 destination marker right as X is pressed!
            this.vectorPhase2Locked = true;
            state.jumpBufferTimer = 0;
          }
          // Aim the 3D Launch Arrow directly with the camera!
          this.launchDir.copy(_camAim3D);
        } else if (!this.vectorPhase2Locked) {
          // Phase 1: freely move the destination marker
          this.computeBlinkTarget(ctx);
        } else {
          // Even if X was released before R2, keep destination locked & keep updating launch arrow!
          this.launchDir.copy(_camAim3D);
        }

        state.blinkMarkerActive = true;
        state.blinkMarkerPos.copy(this.targetPos);
        state.blinkMarkerIsPrecision = false;
        state.blinkMarkerLedgeSnap = this.targetLedgeSnap;
        state.blinkVectorAimActive = this.vectorPhase2Locked;
        state.blinkLaunchDir.copy(this.launchDir);
        state.modeTimeScale = state.grounded && !this.vectorPhase2Locked ? 1.0 : 0.18;
      } else {
        // Released R2 -> Execute Teleport!
        if (!this.vectorPhase2Locked) {
          this.computeBlinkTarget(ctx);
        }
        this.executeVectorBlink(ctx, this.vectorPhase2Locked);
        this.aimingKind = 'none';
        this.vectorPhase2Locked = false;
      }
    }

    if (this.aimingKind === 'none') {
      state.blinkMarkerActive = false;
      state.blinkVectorAimActive = false;
      state.modeTimeScale = 1.0;
    }

    // 5. Jump (Ground) OR Instant Vertical Up-Blink (Mid-Air X!)
    if (this.aimingKind === 'none' && state.jumpBufferTimer > 0) {
      if (state.coyoteTimer > 0) {
        const jumpSpeed = 14.5;
        state.velocity.addScaledVector(state.gravityDir, -jumpSpeed);
        if (state.gravityDir.y < -0.9 && state.velocity.y < jumpSpeed) {
          state.velocity.y = jumpSpeed;
        }
        state.grounded = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        ctx.audio?.playJump(false);
      } else if (this.charges > 0) {
        // MID-AIR X -> INSTANT VERTICAL UP-BLINK!
        state.jumpBufferTimer = 0;
        this.executeVerticalUpBlink(ctx);
      }
    }

    // 6. Crisp Ground Sprint & Committed Low-Control Air Physics
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.35);

    let targetLean = 0;
    if (state.grounded) {
      const cruiseSpeed = 19.5;
      const horizSpeed = state.horizontalSpeed;
      if (hasWish) {
        if (horizSpeed > 1.2) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          const nextSpeed =
            horizSpeed < cruiseSpeed
              ? Math.min(cruiseSpeed, horizSpeed + 44 * dt)
              : horizSpeed * Math.exp(-0.65 * dt);
          _targetHoriz.copy(_wishDir).multiplyScalar(nextSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-10 * dt));
          if (_horizVel.lengthSq() > 0.001) _horizVel.setLength(nextSpeed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        } else {
          state.velocity.addScaledVector(_wishDir, 46 * dt);
        }
        targetLean = input.moveX * 0.45;
      } else {
        const decel = Math.exp(-10.5 * dt);
        state.velocity.x *= decel;
        state.velocity.z *= decel;
      }
      state.velocity.addScaledVector(_gravityVec, dt);
    } else {
      state.velocity.addScaledVector(_gravityVec, dt);
      if (hasWish) {
        const horizSpeed = state.horizontalSpeed;
        if (horizSpeed > 3.0) {
          _horizVel.set(state.velocity.x, 0, state.velocity.z);
          _targetHoriz.copy(_wishDir).multiplyScalar(horizSpeed);
          _horizVel.lerp(_targetHoriz, 1 - Math.exp(-0.4 * dt)).setLength(horizSpeed);
          state.velocity.x = _horizVel.x;
          state.velocity.z = _horizVel.z;
        } else {
          state.velocity.addScaledVector(_wishDir, 4.0 * dt);
        }
        targetLean = input.moveX * 0.25;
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

    // 8. Check Mid-Air Blink Crystal Refill Nodes (homing targets in Violet Zone!)
    if (!state.grounded && this.charges < MAX_CHARGES) {
      const targets = world.getHomingTargets();
      for (let i = 0; i < targets.length; i++) {
        if (state.position.distanceToSquared(targets[i].position) <= 4.5 * 4.5) {
          this.charges = MAX_CHARGES;
          this.chargeRegenTimer = 0;
          this.triggerBurst(ctx, targets[i].position, '#e879f9', 1.1);
          ctx.audio?.playHomingBounce(3);
          break;
        }
      }
    }

    // 9. Facing, Sub-State & Pose
    if (this.aimingKind !== 'none') {
      state.facingYaw = Math.atan2(-_camForward.x, -_camForward.z);
    } else if (state.horizontalSpeed > 1.2) {
      state.facingYaw = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else if (hasWish) {
      state.facingYaw = Math.atan2(-_wishDir.x, -_wishDir.z);
    }

    if (this.aimingKind === 'precision') {
      state.subStateLabel = this.targetLedgeSnap
        ? `PRECISION LEDGE · STOP`
        : `PRECISION BLINK · STOP`;
    } else if (this.aimingKind === 'vector') {
      if (this.vectorPhase2Locked) {
        const sp = Math.round(Math.max(state.speed, 30));
        state.subStateLabel = `AIM LAUNCH VECTOR · ${sp} m/s`;
      } else {
        state.subStateLabel = this.targetLedgeSnap
          ? `PLACE LEDGE · HOLD X TO AIM`
          : `PLACE BLINK · HOLD X TO AIM`;
      }
    } else if (state.warpAnchorActive) {
      state.subStateLabel = `BLINK ${this.charges}/${MAX_CHARGES} · WARP SET`;
    } else {
      state.subStateLabel = `BLINK ${this.charges}/${MAX_CHARGES}`;
    }

    const poseBlend = 1 - Math.exp(-14 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    const targetCrouch = this.aimingKind !== 'none' ? 0.55 : 0;
    state.visualCrouch += (targetCrouch - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing = state.speed > 28;
  }

  /**
   * Forgiving Dishonored-style 3D Blink Target Resolver:
   * 1. Direct raycast up to 56m.
   * 2. If hitting a vertical wall face, probes up to 4.5m above the hit point to snap onto the rooftop!
   * 3. Near-miss lip snap: even if the ray sails just above a floating platform's edge,
   *    probes downward beneath the aim point to magnetically snap onto the platform top!
   */
  private computeBlinkTarget(ctx: ModeContext): void {
    const { state, world } = ctx;
    this.targetLedgeSnap = false;

    _rayOrigin.set(state.position.x, state.position.y + 0.55, state.position.z);
    const hit = world.raycast(
      _rayOrigin,
      _camAim3D,
      MAX_BLINK_RANGE,
      _aimHit,
      ColliderFlags.SOLID,
    );

    const minY = state.halfHeight + state.radius + 0.05;

    if (hit) {
      // Case A: Hit a vertical wall face -> generous 4.5m upward rooftop ledge-snap!
      if (Math.abs(_aimHit.normal.y) < 0.45) {
        if (
          this.trySnapOntoLedge(
            ctx,
            _aimHit.point.x - _aimHit.normal.x * 0.65,
            _aimHit.point.y + 4.5,
            _aimHit.point.z - _aimHit.normal.z * 0.65,
            5.2,
          )
        ) {
          return;
        }
      }

      // Case B: Hit a flat floor/rooftop directly!
      if (_aimHit.normal.y > 0.72) {
        this.targetPos.set(
          _aimHit.point.x,
          _aimHit.point.y + state.halfHeight + state.radius + 0.08,
          _aimHit.point.z,
        );
        this.targetLedgeSnap = _aimHit.point.y > 1.0;
        return;
      }

      // Case C: Standard wall/ceiling standoff
      this.targetPos
        .copy(_aimHit.point)
        .addScaledVector(_aimHit.normal, state.radius + 0.3);
      if (this.targetPos.y < minY) this.targetPos.y = minY;
      return;
    }

    // Case D: Ray sailed into open air — check near-miss downward lip-snap along the aim line!
    for (const d of [18, 30, 42, MAX_BLINK_RANGE]) {
      _probePt.copy(_rayOrigin).addScaledVector(_camAim3D, d);
      if (
        _probePt.y > 2.0 &&
        this.trySnapOntoLedge(ctx, _probePt.x, _probePt.y + 0.8, _probePt.z, 3.8)
      ) {
        return;
      }
    }

    // Open-air destination at max range
    this.targetPos
      .copy(_rayOrigin)
      .addScaledVector(_camAim3D, MAX_BLINK_RANGE);
    if (this.targetPos.y < minY) this.targetPos.y = minY;
  }

  private trySnapOntoLedge(
    ctx: ModeContext,
    x: number,
    probeY: number,
    z: number,
    probeDist: number,
  ): boolean {
    const { state, world } = ctx;
    _rayDir.set(x, probeY, z);
    const topHit = world.raycast(
      _rayDir,
      _downAxis,
      probeDist,
      _ledgeTopHit,
      ColliderFlags.SOLID,
    );
    if (!topHit || _ledgeTopHit.normal.y < 0.75 || _ledgeTopHit.point.y < 0.5) {
      return false;
    }
    // Verify clear standing headroom on the ledge
    _rayDir.set(_ledgeTopHit.point.x, _ledgeTopHit.point.y + 0.15, _ledgeTopHit.point.z);
    if (world.raycast(_rayDir, _upAxis, 1.85, _ceilHit, ColliderFlags.SOLID)) {
      return false;
    }
    this.targetPos.set(
      _ledgeTopHit.point.x,
      _ledgeTopHit.point.y + state.halfHeight + state.radius + 0.08,
      _ledgeTopHit.point.z,
    );
    this.targetLedgeSnap = true;
    return true;
  }

  /** L2 Precision Dishonored Blink: teleports cleanly & STOPS ALL MOMENTUM! */
  private executePrecisionBlink(ctx: ModeContext): void {
    const { state, camera, world } = ctx;
    this.charges = Math.max(0, this.charges - 1);

    state.position.copy(this.targetPos);
    world.resolveCapsule(state.position, state.radius, state.halfHeight, _capsuleRes);
    state.position.copy(_capsuleRes.position);
    const minY = state.halfHeight + state.radius;
    if (state.position.y < minY) state.position.y = minY;
    state.prevPosition.copy(state.position);

    // Complete precision momentum stop!
    state.velocity.set(0, 0, 0);
    state.grounded = false;
    state.pushKickPulse = 0.6;
    this.triggerBurst(ctx, state.position, '#c084fc', 1.0);
    camera.addZoomKick(0.65);
    ctx.audio?.playBlink(false);
  }

  /** R2 2-Phase Vector Blink: teleports & catapults along aimed 3D Launch Arrow (or keeps momentum)! */
  private executeVectorBlink(ctx: ModeContext, useAimedLaunch: boolean): void {
    const { state, camera, world } = ctx;
    this.charges = Math.max(0, this.charges - 1);

    const preSpeed = state.speed;
    state.position.copy(this.targetPos);
    world.resolveCapsule(state.position, state.radius, state.halfHeight, _capsuleRes);
    state.position.copy(_capsuleRes.position);
    const minY = state.halfHeight + state.radius;
    if (state.position.y < minY) state.position.y = minY;
    state.prevPosition.copy(state.position);
    state.grounded = false;

    if (useAimedLaunch) {
      // Phase 2 Launch! Catapult directly along the aimed 3D Launch Vector!
      const launchSpeed = Math.max(preSpeed, 30.0);
      state.velocity.copy(this.launchDir).multiplyScalar(launchSpeed);
    } else {
      // Phase 1 quick release: preserve 100% of existing velocity vector!
      if (preSpeed < 6.0) {
        state.velocity.copy(_camAim3D).multiplyScalar(14.0);
      }
      if (this.targetLedgeSnap && state.velocity.y < 0) {
        state.velocity.y = Math.max(state.velocity.y, 2.0);
      }
    }

    state.pushKickPulse = 1.0;
    this.triggerBurst(
      ctx,
      state.position,
      useAimedLaunch ? '#f472b6' : '#a855f7',
      useAimedLaunch ? 1.55 : 1.15,
    );
    camera.addZoomKick(useAimedLaunch ? 1.15 : 0.85);
    ctx.audio?.playBlink(useAimedLaunch);
  }

  /** Mid-Air X: Instant Vertical Up-Blink (+16.5m straight up with ceiling check)! */
  private executeVerticalUpBlink(ctx: ModeContext): void {
    const { state, camera, world } = ctx;
    this.charges = Math.max(0, this.charges - 1);

    let riseDist = UP_BLINK_HEIGHT;
    if (
      world.raycast(
        state.position,
        _upAxis,
        UP_BLINK_HEIGHT + state.halfHeight + state.radius,
        _ceilHit,
        ColliderFlags.SOLID,
      )
    ) {
      riseDist = Math.max(
        0,
        _ceilHit.distance - state.halfHeight - state.radius - 0.15,
      );
    }

    state.position.y += riseDist;
    world.resolveCapsule(state.position, state.radius, state.halfHeight, _capsuleRes);
    state.position.copy(_capsuleRes.position);
    state.prevPosition.copy(state.position);
    state.grounded = false;
    state.velocity.y = Math.max(state.velocity.y, 7.5);
    state.pushKickPulse = 0.85;
    this.triggerBurst(ctx, state.position, '#d8b4fe', 1.15);
    camera.addZoomKick(0.8);
    ctx.audio?.playBlink(false);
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
