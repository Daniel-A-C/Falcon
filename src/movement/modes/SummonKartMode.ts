import * as THREE from 'three';
import { ColliderFlags, createCapsuleResult } from '../../physics/Collider';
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
const _gravUp = new THREE.Vector3(0, 1, 0);
const _carForward = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _tangentVel = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();

/**
 * Mode 8 (Amber): Heavy Armored Supercar & Chargeable Sky-Eject (Arkham Knight x Burnout).
 * - `R2 / ZR / LMB`: Heavy low-end torque throttle (58 m/s / ~209 km/h cruise!).
 * - `L2 / ZL / RMB`: Heavy disc brake & reverse (-22 m/s); Hold + Steer at speed -> Power-Slide!
 * - `Hold Square (faceLeft)`: Dedicated Handbrake Power-Slide (kicks rear out into wide smoky drift,
 *   builds Afterburner fuel, and fires a crisp traction surge on exit!).
 * - `Hold R1 / R / Q`: Batmobile Afterburner Jet-Turbine (+68 m/s² thrust up to 88 m/s / ~316 km/h!).
 * - `Hold X / Space` (or `Circle`) -> Release: **Chargeable Sky-Eject Catapult!**
 *     • Quick Tap: +32 m/s vertical + 125% forward speed.
 *     • Full Charge (1.0s): **+68 m/s SKY-CATAPULT (80+m high!) + 135% forward speed!**
 */
export class SummonKartMode implements MovementMode {
  public readonly id = 'summon-kart' as const;
  public readonly name = 'Car';
  public readonly shortName = 'Car';
  public readonly bank = -1 as const;
  public readonly faceSlot = 3 as const;
  public readonly color = '#f59e0b';
  public readonly accentColor = '#fcd34d';
  public readonly controls = {
    primary: 'Throttle',
    secondary: 'Brake (◻ Drift)',
    utility: 'Afterburner (Hold ✕ Eject)',
  };
  public readonly implemented = true;

  private carHeading = 0;
  private carSummoned = true;
  private powerSliding = false;
  private slideCharge = 0;
  private afterburnerFuel = 1.0; // 0..1
  private exitSurgeTimer = 0;

  // Chargeable Sky-Eject state (Hold X or Circle -> Release!)
  private chargingEject = false;
  private ejectCharge = 0; // 0..1.0s
  private ejectTickTimer = 0;

  public onEnter(ctx: ModeContext): void {
    const { state, camera } = ctx;
    this.carSummoned = true;
    this.powerSliding = false;
    this.slideCharge = 0;
    this.afterburnerFuel = 1.0;
    this.exitSurgeTimer = 0;
    this.chargingEject = false;
    this.ejectCharge = 0;
    this.ejectTickTimer = 0;

    if (state.horizontalSpeed > 2.0) {
      this.carHeading = Math.atan2(-state.velocity.x, -state.velocity.z);
    } else {
      this.carHeading = camera.yaw;
    }

    state.kartActive = true;
    state.kartDriftTier = 0;
    state.tetherActive = false;
    state.leftTetherActive = false;
    state.homingTargetActive = false;
    state.blinkMarkerActive = false;
    state.gravityAimActive = false;
    state.subStateLabel = 'CAR · READY';

    state.burstPending = true;
    state.burstPos.copy(state.position);
    state.burstColor = '#f59e0b';
    state.burstScale = 1.35;
    ctx.audio?.playKartBoost(1);
  }

  public onExit(ctx: ModeContext): void {
    this.powerSliding = false;
    this.chargingEject = false;
    ctx.state.kartActive = false;
    ctx.state.kartDriftTier = 0;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.isSkiing = false;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    getGravityUp(state, _gravUp);
    camera.getForwardInGravityPlane(_camForward);
    camera.getRightInGravityPlane(_camRight);

    this.exitSurgeTimer = Math.max(0, this.exitSurgeTimer - dt);
    this.ejectTickTimer = Math.max(0, this.ejectTickTimer - dt);

    if (state.grounded) {
      state.coyoteTimer = 0.14;
      // Re-summon car cleanly on ground when player taps Throttle after ejecting!
      if (!this.carSummoned && input.actions.primary.justPressed) {
        this.carSummoned = true;
        state.kartActive = true;
        this.carHeading = camera.yaw;
        state.burstPending = true;
        state.burstPos.copy(state.position);
        state.burstColor = '#f59e0b';
        state.burstScale = 1.25;
        ctx.audio?.playKartBoost(1);
      }
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
      this.afterburnerFuel = Math.min(1.0, this.afterburnerFuel + 0.16 * dt);
    }

    // 1. Chargeable Sky-High Batmobile Eject! (Hold X or Circle -> Release!)
    const ejectHeld = input.actions.jump.pressed || input.actions.faceRight.pressed;
    if (this.carSummoned) {
      if (ejectHeld) {
        if (!this.chargingEject) {
          this.chargingEject = true;
          this.ejectCharge = 0.05;
          this.ejectTickTimer = 0;
        }
        this.ejectCharge = Math.min(1.0, this.ejectCharge + dt);
        if (this.ejectTickTimer <= 0) {
          ctx.audio?.playSpinCharge(this.ejectCharge);
          this.ejectTickTimer = 0.11;
        }
      } else if (this.chargingEject) {
        // RELEASE -> SKY-HIGH EJECT CATAPULT!
        const ratio = Math.min(1, this.ejectCharge);
        this.chargingEject = false;
        this.ejectCharge = 0;
        this.carSummoned = false;
        this.powerSliding = false;
        state.kartActive = false;
        state.kartDriftTier = 0;

        const curTang = getTangentVelocity(state, _gravUp, _tangentVel);
        const forwardMult = 1.25 + ratio * 0.12;
        const ejectForward = Math.max(curTang * forwardMult, 24.0 + ratio * 12.0);
        if (curTang > 1.0) {
          _tangentVel.normalize().multiplyScalar(ejectForward);
        } else {
          _tangentVel.copy(_camForward).multiplyScalar(ejectForward);
        }

        // Quick tap = +32 m/s up; Full 1.0s charge = +68 m/s SKY-CATAPULT (80+ m apex!)
        const ejectUp = 32.0 + ratio * 36.0;
        state.velocity.copy(_tangentVel);
        clampMinVelUp(state, _gravUp, ejectUp);
        state.grounded = false;
        state.pushKickPulse = 1.0;
        state.burstPending = true;
        state.burstPos.copy(state.position);
        state.burstColor = ratio > 0.6 ? '#fde047' : '#f59e0b';
        state.burstScale = 1.55 + ratio * 0.75;
        camera.addZoomKick(1.15 + ratio * 0.45);
        ctx.audio?.playKartEject();
        if (ratio > 0.5) ctx.audio?.playSonicBoom(ratio);
        state.subStateLabel = ratio > 0.65 ? 'SUPER EJECT!' : 'EJECT LAUNCH!';
      }
    }

    // 2. Heavy Vehicle Gravity (1.65x for planted, muscular road feel!)
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * 1.65);

    let targetLean = 0;
    let targetSquat = this.carSummoned ? 0.25 : 0;

    if (!this.carSummoned) {
      // Ejected airborne state: pure ballistic arc (zero passive air control — swap to Wingsuit/Web/Sonic!)
      state.velocity.addScaledVector(_gravityVec, dt);
      if (state.grounded && input.actions.jump.justPressed) {
        clampMinVelUp(state, _gravUp, 14.5);
        state.grounded = false;
        ctx.audio?.playJump(false);
      }
    } else {
      // --- HEAVY ARMORED SUPERCAR DRIVING MODEL ---
      const throttle = input.actions.primary.pressed ? 1 : Math.max(0, input.moveY);
      const brakeHeld = input.actions.secondary.pressed || input.moveY < -0.35;
      const handbrakeHeld = input.actions.faceLeft.pressed;
      const steer = input.moveX;
      const tangentSpeed = getTangentVelocity(state, _gravUp, _tangentVel);
      const vUp = getVelUp(state, _gravUp);

      // Local vehicle frame in current 3D gravity plane
      _carForward.set(-Math.sin(this.carHeading), 0, -Math.cos(this.carHeading));
      _carForward.addScaledVector(_gravUp, -_carForward.dot(_gravUp));
      if (_carForward.lengthSq() < 1e-4) _carForward.copy(_camForward);
      _carForward.normalize();
      _carRight.crossVectors(_carForward, _gravUp).normalize();

      const forwardSpeed = _tangentVel.dot(_carForward);
      const lateralSpeed = _tangentVel.dot(_carRight);

      // Batmobile Afterburner Jet-Turbine (Hold R1!)
      const afterburnerActive =
        (input.actions.utility.pressed && this.afterburnerFuel > 0.03) ||
        this.exitSurgeTimer > 0;
      if (input.actions.utility.justPressed && this.afterburnerFuel > 0.12) {
        camera.addZoomKick(0.95);
        ctx.audio?.playKartBoost(3);
      }
      if (input.actions.utility.pressed && this.afterburnerFuel > 0.03) {
        this.afterburnerFuel = Math.max(0, this.afterburnerFuel - 0.28 * dt);
      } else {
        // Recharges steadily while driving fast, faster while power-sliding!
        const regen = this.powerSliding ? 0.34 : tangentSpeed > 25 ? 0.16 : 0.1;
        this.afterburnerFuel = Math.min(1.0, this.afterburnerFuel + regen * dt);
      }

      // Handbrake Power-Slide (Hold Square OR Hold L2 while steering at > 20 m/s!)
      const wantsSlide =
        state.grounded &&
        forwardSpeed > 18.0 &&
        (handbrakeHeld || (input.actions.secondary.pressed && Math.abs(steer) > 0.25));

      if (wantsSlide) {
        this.powerSliding = true;
        this.slideCharge = Math.min(1.5, this.slideCharge + dt);
      } else if (this.powerSliding) {
        // Snap back into high-grip traction + crisp exit surge if held >= 0.45s!
        if (this.slideCharge >= 0.45) {
          const bonus = Math.min(22.0, 10.0 + this.slideCharge * 8.0);
          _tangentVel.addScaledVector(_carForward, bonus);
          this.exitSurgeTimer = 0.5;
          state.pushKickPulse = 0.75;
          state.burstPending = true;
          state.burstPos.copy(state.position);
          state.burstColor = this.slideCharge >= 1.1 ? '#c084fc' : '#f97316';
          state.burstScale = 1.2;
          camera.addZoomKick(0.75);
          ctx.audio?.playKartBoost(this.slideCharge >= 1.1 ? 3 : 2);
        }
        this.powerSliding = false;
        this.slideCharge = 0;
      }

      // Drive exhaust flame tier visual
      state.kartDriftTier = this.chargingEject
        ? 3
        : afterburnerActive
          ? 2
          : this.powerSliding
            ? this.slideCharge >= 1.0
              ? 3
              : 1
            : 0;

      if (state.grounded) {
        // Speed-sensitive heavy car steering (sharp at low speed, planted & weighty at 200+ km/h!)
        const minTurnFactor = Math.min(1, tangentSpeed / 9.0);
        const highSpeedWeight = 1.0 - Math.min(0.45, tangentSpeed / 130.0);
        const baseSteerRate = this.powerSliding ? 2.55 : 1.95 * highSpeedWeight;
        const revSign = forwardSpeed >= -1.0 ? 1 : -1;
        this.carHeading -= steer * baseSteerRate * minTurnFactor * revSign * dt;

        // Recompute forward/right after steering
        _carForward.set(-Math.sin(this.carHeading), 0, -Math.cos(this.carHeading));
        _carForward.addScaledVector(_gravUp, -_carForward.dot(_gravUp));
        if (_carForward.lengthSq() > 1e-4) _carForward.normalize();
        _carRight.crossVectors(_carForward, _gravUp).normalize();

        // Heavy Muscle-Car Torque Curve + Afterburner Thrust!
        const maxSpeed = afterburnerActive ? 88.0 : 58.0; // 209 km/h cruise -> 316 km/h Afterburner!
        const lowEndTorque = forwardSpeed < 22 ? 48.0 : 34.0;
        const accel = afterburnerActive ? 68.0 : lowEndTorque;

        if (afterburnerActive) {
          if (forwardSpeed < maxSpeed) {
            _tangentVel.addScaledVector(_carForward, accel * dt);
          }
          targetSquat = -0.35; // Rear squat under roaring Afterburner!
        } else if (throttle > 0.05) {
          if (forwardSpeed < maxSpeed) {
            _tangentVel.addScaledVector(_carForward, accel * throttle * dt);
          }
          targetSquat = -0.15;
        } else if (brakeHeld && !this.powerSliding) {
          if (forwardSpeed > 2.0) {
            _tangentVel.addScaledVector(_carForward, -56.0 * dt); // Heavy disc brakes!
            targetSquat = 0.55; // Nose dive under heavy braking!
          } else if (forwardSpeed > -22.0) {
            _tangentVel.addScaledVector(_carForward, -26.0 * dt);
          }
        } else {
          // Heavy rolling coast momentum
          _tangentVel.multiplyScalar(Math.exp(-0.78 * dt));
        }

        // True Slip-Angle Tire Grip (planted 12.0 normally; wide smoky 2.2 slide on handbrake!)
        const curLat = _tangentVel.dot(_carRight);
        const latGrip = this.powerSliding ? 2.2 : 12.0;
        _tangentVel.addScaledVector(_carRight, -curLat * (1 - Math.exp(-latGrip * dt)));

        // Subtle aerodynamic downforce keeps car hugging rolling hills at high speed
        const downforce = Math.min(18.0, tangentSpeed * 0.22);
        state.velocity.copy(_tangentVel).addScaledVector(_gravUp, vUp - downforce * dt);
        state.velocity.addScaledVector(_gravityVec, dt);

        // Smooth camera follow behind heavy car heading
        if (Math.abs(input.lookX) < 0.08 && tangentSpeed > 5.0) {
          camera.nudgeYaw(this.carHeading, 3.8, dt);
        }

        // Suspension body roll into corners!
        targetLean = THREE.MathUtils.clamp(
          steer * 0.6 + (lateralSpeed / 30) * 0.5,
          -1.1,
          1.1,
        );
      } else {
        // Airborne Heavy Car: weighty ballistic arc + Afterburner forward thrust (zero fake air-steering!)
        state.velocity.addScaledVector(_gravityVec, dt);
        if (afterburnerActive) {
          state.velocity.addScaledVector(_carForward, 22.0 * dt);
        }
      }

      if (this.chargingEject) {
        targetSquat = 0.85 + this.ejectCharge * 0.55; // Hunker down on springs while charging Eject!
      }

      state.facingYaw = this.carHeading;

      if (this.chargingEject) {
        state.subStateLabel = `EJECT CHARGE · ${Math.round(this.ejectCharge * 100)}%`;
      } else if (afterburnerActive) {
        state.subStateLabel = `AFTERBURNER · ${Math.round(this.afterburnerFuel * 100)}%`;
      } else if (this.powerSliding) {
        state.subStateLabel = `POWER SLIDE · ${Math.round(this.afterburnerFuel * 100)}%`;
      } else {
        state.subStateLabel = `CAR · BOOST ${Math.round(this.afterburnerFuel * 100)}%`;
      }
    }

    // 3. Swept Gravity-Aware Collision + Wall-Glance Preservation
    const wasGrounded = state.grounded;
    const preVy = getVelUp(state, _gravUp);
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

    if (!wasGrounded && state.grounded && preVy < -8.0) {
      ctx.audio?.playLand(-preVy, false);
      camera.addZoomKick(0.35);
    }

    const poseBlend = 1 - Math.exp(-11 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += (targetSquat - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.isSkiing =
      this.carSummoned && (this.powerSliding || this.exitSurgeTimer > 0 || state.speed > 52);
  }
}
