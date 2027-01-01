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
  setVelUp,
} from '../GravityFrame';
import type { ModeContext, MovementMode } from '../MovementMode';

// Zero-GC scratch vectors
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3(0, 1, 0);
const _carForward = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _tangentVel = new THREE.Vector3();
const _targetStrafe = new THREE.Vector3();
const _gravityVec = new THREE.Vector3();
const _rayOrig = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _capsuleRes = createCapsuleResult();
const _wheelHit = createRaycastHit();

const HALF_TRACK = 1.12;
const HALF_WHEELBASE = 1.65;
const HOP_TAP_THRESHOLD = 0.2;
const MAX_EJECT_CHARGE = 0.78;

/**
 * Mode 8 (Amber): Arkham Batmobile Heavy Bruiser!
 * - **4-Corner Raycast Spring Suspension & 3D Terrain Slope Alignment:**
 *     • Pitches & rolls smoothly across 42m stunt ramps and rolling Alpine mountains,
 *       carrying pitch momentum cleanly off jump lips!
 * - `R2 / ZR / LMB`: Heavy V10/Turbine Throttle (`62 m/s` / `223 km/h` cruise).
 *     • **Burnout Launch:** Hold `R2 + L2` from standstill -> release `L2` for an explosive
 *       `0 -> 74 m/s` (`266 km/h`) torque peel-out!
 *     • **Mid-Air / Ground Re-Summon:** If ejected, pressing `R2` materializes the Batmobile
 *       around you immediately (even in mid-air!).
 * - `Hold L2 / ZL / RMB`:
 *     • **At Speed (`> 22 m/s`) + Steer:** Controlled slip-angle **Powered Arc-Drift**
 *       (counter-steerable bite + up to `+24 m/s` Drift-Exit Surge!).
 *     • **Low/Mid Speed (`<= 22 m/s`):** Transforms into **Arkham Battle-Mode** (wheels splay 35 deg,
 *       chassis locks to camera yaw, instant `28 m/s` 360-degree omni-strafe!).
 * - `Square / Z` (Left) & `Circle / X` (Right): **90-Degree Lateral Thruster Side-Shunt** (`+28 m/s`!).
 * - `Hold R1 / R / Q`: **Jet-Turbine Afterburner** (`+76 m/s^2` up to `96 m/s` / `345 km/h`!).
 * - `X / Space`:
 *     • **Quick Tap (`< 0.20s`):** In-car **Hydraulic Ram-Hop** (`+18 m/s` jump keeping the car!).
 *     • **Hold (`>= 0.20s`) -> Release:** **Batmobile Sky-Catapult Eject** (`+50..+84 m/s` skyward!).
 */
export class SummonKartMode implements MovementMode {
  public readonly id = 'summon-kart' as const;
  public readonly name = 'Batmobile';
  public readonly shortName = 'Car';
  public readonly bank = -1 as const;
  public readonly faceSlot = 3 as const;
  public readonly color = '#f59e0b';
  public readonly accentColor = '#fcd34d';
  public readonly controls = {
    primary: 'Throttle / Summon',
    secondary: 'Battle-Strafe / Drift',
    utility: 'Afterburner (◻/◯ Shunt)',
  };
  public readonly implemented = true;

  private readonly carForward = new THREE.Vector3(0, 0, -1);
  private carSummoned = true;
  private battleMode = false;
  private powerSliding = false;
  private driftSign = 0;
  private slideCharge = 0;
  private burnoutCharge = 0;
  private afterburnerFuel = 1.0; // 0..1
  private exitSurgeTimer = 0;

  // 4-wheel suspension attitude & angular momentum
  private chassisPitch = 0;
  private chassisRoll = 0;
  private pitchVel = 0;

  // 90-deg lateral thruster shunt state
  private shuntCooldown = 0;
  private shuntVisualTimer = 0;
  private shuntVisualDir = 0;

  // Dual-purpose Jump: Quick Tap = In-Car Hydraulic Ram-Hop | Hold = Sky-Catapult Eject!
  private holdingJump = false;
  private jumpHoldTime = 0;
  private ejectTickTimer = 0;

  public onEnter(ctx: ModeContext): void {
    const { state, camera } = ctx;
    getGravityUp(state, _gravUp);
    this.carSummoned = true;
    this.battleMode = false;
    this.powerSliding = false;
    this.driftSign = 0;
    this.slideCharge = 0;
    this.burnoutCharge = 0;
    this.afterburnerFuel = 1.0;
    this.exitSurgeTimer = 0;
    this.chassisPitch = 0;
    this.chassisRoll = 0;
    this.pitchVel = 0;
    this.shuntCooldown = 0;
    this.shuntVisualTimer = 0;
    this.shuntVisualDir = 0;
    this.holdingJump = false;
    this.jumpHoldTime = 0;
    this.ejectTickTimer = 0;

    const tangSpeed = getTangentVelocity(state, _gravUp, _tangentVel);
    if (tangSpeed > 2.0) {
      this.carForward.copy(_tangentVel).divideScalar(tangSpeed);
    } else {
      camera.getForwardInGravityPlane(this.carForward);
    }

    state.kartActive = true;
    state.kartDriftTier = 0;
    state.kartPitch = 0;
    state.kartRoll = 0;
    state.kartBattleMode = false;
    state.kartShuntDir = 0;
    state.tetherActive = false;
    state.leftTetherActive = false;
    state.homingTargetActive = false;
    state.blinkMarkerActive = false;
    state.gravityAimActive = false;
    state.burrowing = false;
    state.subStateLabel = 'BATMOBILE · READY';

    state.burstPending = true;
    state.burstPos.copy(state.position);
    state.burstColor = '#f59e0b';
    state.burstScale = 1.4;
    ctx.audio?.playKartBoost(1);
  }

  public onExit(ctx: ModeContext): void {
    this.powerSliding = false;
    this.battleMode = false;
    this.holdingJump = false;
    ctx.state.kartActive = false;
    ctx.state.kartDriftTier = 0;
    ctx.state.kartPitch = 0;
    ctx.state.kartRoll = 0;
    ctx.state.kartBattleMode = false;
    ctx.state.kartShuntDir = 0;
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

    _wishDir
      .set(0, 0, 0)
      .addScaledVector(_camForward, input.moveY)
      .addScaledVector(_camRight, input.moveX);
    if (_wishDir.lengthSq() > 1) _wishDir.normalize();
    const hasWish = _wishDir.lengthSq() > 0.01;

    this.exitSurgeTimer = Math.max(0, this.exitSurgeTimer - dt);
    this.ejectTickTimer = Math.max(0, this.ejectTickTimer - dt);
    this.shuntCooldown = Math.max(0, this.shuntCooldown - dt);
    this.shuntVisualTimer = Math.max(0, this.shuntVisualTimer - dt);
    if (this.shuntVisualTimer <= 0) {
      this.shuntVisualDir = 0;
    }

    if (state.grounded) {
      state.coyoteTimer = 0.15;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
      this.afterburnerFuel = Math.min(1.0, this.afterburnerFuel + 0.18 * dt);
    }

    // 1. Instant Mid-Air OR Ground Batmobile Re-Summon after Ejecting (`R2 / LMB`)!
    if (!this.carSummoned && input.actions.primary.justPressed) {
      this.summonCarAroundPlayer(ctx);
    }

    // 2. Heavy Planted Vehicle Gravity (1.6x when in Batmobile, 1.3x when ejected on foot/air)
    const gravMult = this.carSummoned ? 1.6 : 1.3;
    _gravityVec
      .copy(state.gravityDir)
      .multiplyScalar(state.gravityStrength * state.gravityScale * gravMult);

    let targetLean = 0;
    let targetSquat = this.carSummoned ? 0.22 : 0;

    if (!this.carSummoned) {
      // Ejected state: pure ballistic cannonball arc (or R2 to re-summon Batmobile mid-air!)
      state.velocity.addScaledVector(_gravityVec, dt);
      if (state.grounded) {
        const horizSpeed = getTangentVelocity(state, _gravUp, _tangentVel);
        const vUp = getVelUp(state, _gravUp);
        if (hasWish) {
          _targetStrafe.copy(_wishDir).multiplyScalar(Math.max(18.0, horizSpeed * 0.96));
          _tangentVel.lerp(_targetStrafe, 1 - Math.exp(-9.0 * dt));
        } else {
          _tangentVel.multiplyScalar(Math.exp(-8.5 * dt));
        }
        state.velocity.copy(_tangentVel).addScaledVector(_gravUp, vUp);
        if (input.actions.jump.justPressed) {
          clampMinVelUp(state, _gravUp, 15.0);
          state.grounded = false;
          ctx.audio?.playJump(false);
        }
      }
      state.subStateLabel = 'EJECTED · R2 SUMMON CAR';
    } else {
      // --- ARKHAM BATMOBILE HEAVY BRUISER MODEL ---
      // Keep carForward orthonormal to current 3D gravity plane
      this.carForward.addScaledVector(_gravUp, -this.carForward.dot(_gravUp));
      if (this.carForward.lengthSq() < 1e-5) {
        this.carForward.copy(_camForward);
      } else {
        this.carForward.normalize();
      }
      _carForward.copy(this.carForward);
      _carRight.crossVectors(_carForward, _gravUp).normalize();

      // 2a. Dual-Purpose Jump (`X / Space`): Quick Tap (<0.20s) = Ram-Hop | Hold = Sky-Catapult Eject!
      if (input.actions.jump.justPressed) {
        this.holdingJump = true;
        this.jumpHoldTime = 0;
        this.ejectTickTimer = 0;
      }
      if (this.holdingJump) {
        if (input.actions.jump.pressed) {
          this.jumpHoldTime += dt;
          if (this.jumpHoldTime >= HOP_TAP_THRESHOLD && this.ejectTickTimer <= 0) {
            const chargeRatio = Math.min(
              1,
              (this.jumpHoldTime - HOP_TAP_THRESHOLD) /
                (MAX_EJECT_CHARGE - HOP_TAP_THRESHOLD),
            );
            ctx.audio?.playSpinCharge(chargeRatio);
            this.ejectTickTimer = 0.1;
          }
        } else {
          const held = this.jumpHoldTime;
          this.holdingJump = false;
          this.jumpHoldTime = 0;

          if (held < HOP_TAP_THRESHOLD) {
            // QUICK TAP -> IN-CAR HYDRAULIC RAM-HOP!
            if (state.coyoteTimer > 0) {
              clampMinVelUp(state, _gravUp, 18.5);
              state.grounded = false;
              state.coyoteTimer = 0;
              this.pitchVel = Math.max(this.pitchVel, 1.35);
              state.pushKickPulse = 0.85;
              camera.addZoomKick(0.65);
              ctx.audio?.playJump(true);
            }
          } else {
            // HELD RELEASE -> BATMOBILE SKY-CATAPULT EJECT!
            const ratio = Math.min(
              1,
              (held - HOP_TAP_THRESHOLD) / (MAX_EJECT_CHARGE - HOP_TAP_THRESHOLD),
            );
            this.performSkyCatapultEject(ctx, ratio);
          }
        }
      }

      // If we just ejected on this frame, skip remaining vehicle forces
      if (this.carSummoned) {
        // 2b. 90-Degree Lateral Thruster Side-Shunts (`Square / Z` = Left, `Circle / X` = Right)!
        if (this.shuntCooldown <= 0) {
          const shuntDir = input.actions.faceLeft.justPressed
            ? -1
            : input.actions.faceRight.justPressed
              ? 1
              : 0;
          if (shuntDir !== 0) {
            this.performLateralShunt(ctx, shuntDir);
          }
        }

        const throttleHeld = input.actions.primary.pressed;
        const throttle = throttleHeld ? 1 : this.battleMode ? 0 : Math.max(0, input.moveY);
        const secondaryHeld = input.actions.secondary.pressed;
        const steer = input.moveX;
        const tangentSpeed = getTangentVelocity(state, _gravUp, _tangentVel);
        const vUp = getVelUp(state, _gravUp);
        const forwardSpeed = _tangentVel.dot(_carForward);
        const lateralSpeed = _tangentVel.dot(_carRight);

        // 2c. Stationary Burnout Torque Charge (`Hold R2 + Hold L2` near standstill -> Release L2!)
        let chargingBurnout = false;
        if (state.grounded && throttleHeld && secondaryHeld && Math.abs(forwardSpeed) < 8.0) {
          chargingBurnout = true;
          this.battleMode = false;
          this.powerSliding = false;
          this.burnoutCharge = Math.min(1.0, this.burnoutCharge + 1.55 * dt);
          _tangentVel.multiplyScalar(Math.exp(-14.0 * dt));
          targetSquat = -0.45;
        } else if (this.burnoutCharge > 0) {
          if (throttleHeld && !secondaryHeld && this.burnoutCharge >= 0.2) {
            // EXPLOSIVE BURNOUT PEEL-OUT LAUNCH!
            const launchSpeed = 54.0 + this.burnoutCharge * 22.0; // up to 76 m/s instant peel-out!
            _tangentVel.copy(_carForward).multiplyScalar(launchSpeed);
            this.exitSurgeTimer = 0.65;
            state.pushKickPulse = 1.0;
            state.burstPending = true;
            state.burstPos.copy(state.position);
            state.burstColor = '#fde047';
            state.burstScale = 1.55;
            camera.addZoomKick(1.15);
            ctx.audio?.playKartBoost(3);
          }
          this.burnoutCharge = 0;
        }

        // 2d. Jet-Turbine Afterburner (`Hold R1 / Q`)
        const afterburnerActive =
          (input.actions.utility.pressed && this.afterburnerFuel > 0.03) ||
          this.exitSurgeTimer > 0;
        if (input.actions.utility.justPressed && this.afterburnerFuel > 0.1) {
          this.battleMode = false;
          camera.addZoomKick(1.0);
          ctx.audio?.playKartBoost(3);
        }
        if (input.actions.utility.pressed && this.afterburnerFuel > 0.03) {
          this.afterburnerFuel = Math.max(0, this.afterburnerFuel - 0.26 * dt);
        } else {
          const regen = this.powerSliding ? 0.42 : tangentSpeed > 25 ? 0.18 : 0.11;
          this.afterburnerFuel = Math.min(1.0, this.afterburnerFuel + regen * dt);
        }

        // 2e. Decide Powered Arc-Drift vs Arkham Battle-Mode Omni-Strafe (`Hold L2 / RMB`)!
        if (!chargingBurnout && !afterburnerActive && secondaryHeld) {
          if (
            state.grounded &&
            (this.powerSliding || (forwardSpeed > 22.0 && Math.abs(steer) > 0.2))
          ) {
            // High-speed Powered Arc-Drift!
            this.battleMode = false;
            if (!this.powerSliding) {
              this.powerSliding = true;
              this.driftSign = Math.sign(steer) || 1;
            } else if (Math.abs(steer) > 0.65 && Math.sign(steer) !== this.driftSign) {
              // Allow counter-steering without losing the drift lock
            }
            this.slideCharge = Math.min(1.5, this.slideCharge + dt);
          } else if (forwardSpeed <= 24.0) {
            // Low/mid speed -> Transform into Arkham Battle-Mode 360-deg Omni-Strafe!
            this.powerSliding = false;
            this.slideCharge = 0;
            this.battleMode = true;
          }
        } else {
          if (this.powerSliding) {
            // Snap out of drift into high-traction bite + Drift-Exit Turbine Surge!
            if (this.slideCharge >= 0.38) {
              const bonus = Math.min(24.0, 11.0 + this.slideCharge * 9.0);
              _tangentVel.addScaledVector(_carForward, bonus);
              this.exitSurgeTimer = 0.55;
              state.pushKickPulse = 0.85;
              state.burstPending = true;
              state.burstPos.copy(state.position);
              state.burstColor = this.slideCharge >= 1.0 ? '#c084fc' : '#f97316';
              state.burstScale = 1.25;
              camera.addZoomKick(0.8);
              ctx.audio?.playKartBoost(this.slideCharge >= 1.0 ? 3 : 2);
            }
            this.powerSliding = false;
            this.slideCharge = 0;
          }
          this.battleMode = false;
        }

        const chargingEjectNow =
          this.holdingJump && this.jumpHoldTime >= HOP_TAP_THRESHOLD;

        state.kartBattleMode = this.battleMode;
        state.kartDriftTier =
          chargingEjectNow || chargingBurnout
            ? 3
            : afterburnerActive
              ? 2
              : this.powerSliding
                ? this.slideCharge >= 0.95
                  ? 3
                  : 1
                : 0;

        if (state.grounded) {
          if (this.battleMode) {
            // --- ARKHAM BATTLE-MODE 360° OMNI-STRAFE ---
            // Lock armored chassis smoothly to camera forward while wheels strafe in any direction!
            this.carForward.lerp(_camForward, 1 - Math.exp(-14.0 * dt)).normalize();
            this.carForward
              .addScaledVector(_gravUp, -this.carForward.dot(_gravUp))
              .normalize();
            _carForward.copy(this.carForward);
            _carRight.crossVectors(_carForward, _gravUp).normalize();

            const strafeMax = 28.0;
            if (hasWish) {
              _targetStrafe.copy(_wishDir).multiplyScalar(strafeMax);
              _tangentVel.lerp(_targetStrafe, 1 - Math.exp(-13.5 * dt));
            } else {
              _tangentVel.multiplyScalar(Math.exp(-14.0 * dt));
            }

            // Throttle while in Battle-Mode punches straight forward out of strafe!
            if (throttleHeld) {
              this.battleMode = false;
              state.kartBattleMode = false;
              _tangentVel.addScaledVector(_carForward, 46.0 * dt);
            }

            targetLean = THREE.MathUtils.clamp(input.moveX * 0.35, -0.5, 0.5);
            targetSquat = 0.32;
          } else {
            // --- PURSUIT MODE HEAVY MUSCLE & POWERED ARC-DRIFT ---
            if (this.powerSliding) {
              // Counter-steerable powered drift: driftSign holds the carve while stick widens/tightens!
              const driftTurnRate = this.driftSign * 1.38 + steer * 1.18;
              this.carForward
                .applyAxisAngle(_gravUp, -driftTurnRate * dt)
                .normalize();
            } else {
              const minTurnFactor = Math.min(1, tangentSpeed / 7.5);
              const highSpeedWeight = 1.0 - Math.min(0.42, tangentSpeed / 145.0);
              const baseSteerRate = 2.15 * highSpeedWeight;
              const revSign = forwardSpeed >= -1.0 ? 1 : -1;
              this.carForward
                .applyAxisAngle(
                  _gravUp,
                  -steer * baseSteerRate * minTurnFactor * revSign * dt,
                )
                .normalize();
            }

            _carForward.copy(this.carForward);
            _carRight.crossVectors(_carForward, _gravUp).normalize();

            const maxSpeed = afterburnerActive ? 96.0 : 62.0; // 223 km/h cruise -> 345 km/h Afterburner!
            const lowEndTorque = forwardSpeed < 26 ? 54.0 : 38.0;
            const accel = afterburnerActive ? 76.0 : lowEndTorque;

            if (!chargingBurnout) {
              if (afterburnerActive) {
                if (_tangentVel.dot(_carForward) < maxSpeed) {
                  _tangentVel.addScaledVector(_carForward, accel * dt);
                }
                targetSquat = -0.38;
              } else if (throttle > 0.05) {
                if (_tangentVel.dot(_carForward) < maxSpeed) {
                  _tangentVel.addScaledVector(_carForward, accel * throttle * dt);
                }
                targetSquat = -0.16;
              } else if (secondaryHeld && !this.powerSliding) {
                // Straight-line heavy disc braking down toward Battle-Mode
                if (forwardSpeed > 2.0) {
                  _tangentVel.addScaledVector(_carForward, -64.0 * dt);
                  targetSquat = 0.55;
                }
              } else if (input.moveY < -0.35 && !this.powerSliding) {
                if (forwardSpeed > 2.0) {
                  _tangentVel.addScaledVector(_carForward, -56.0 * dt);
                } else if (forwardSpeed > -24.0) {
                  _tangentVel.addScaledVector(_carForward, -28.0 * dt);
                }
              } else {
                _tangentVel.multiplyScalar(Math.exp(-0.7 * dt));
              }
            }

            // Controlled Tire Bite: 13.5 grip in Pursuit; 5.6 controlled arc bite in Powered Drift!
            const curLat = _tangentVel.dot(_carRight);
            const latGrip = this.powerSliding
              ? this.shuntVisualTimer > 0
                ? 2.0
                : 5.6
              : this.shuntVisualTimer > 0
                ? 2.5
                : 13.5;
            _tangentVel.addScaledVector(
              _carRight,
              -curLat * (1 - Math.exp(-latGrip * dt)),
            );

            // Smooth camera follow behind Pursuit heading
            if (Math.abs(input.lookX) < 0.08 && tangentSpeed > 6.0 && state.gravityDir.y < -0.85) {
              const headingYaw = Math.atan2(-_carForward.x, -_carForward.z);
              camera.nudgeYaw(headingYaw, 3.8, dt);
            }

            targetLean = THREE.MathUtils.clamp(
              steer * 0.58 + (lateralSpeed / 32) * 0.48,
              -1.05,
              1.05,
            );
          }

          // Aerodynamic downforce keeps Batmobile planted over rolling hill crests
          const downforce = Math.min(20.0, tangentSpeed * 0.24);
          state.velocity
            .copy(_tangentVel)
            .addScaledVector(_gravUp, vUp - downforce * dt);
          state.velocity.addScaledVector(_gravityVec, dt);
        } else {
          // Airborne Heavy Batmobile: weighty ballistic arc + Afterburner thrust!
          state.velocity.addScaledVector(_gravityVec, dt);
          if (afterburnerActive) {
            state.velocity.addScaledVector(_carForward, 26.0 * dt);
          }
        }

        if (chargingEjectNow) {
          const chargeRatio = Math.min(
            1,
            (this.jumpHoldTime - HOP_TAP_THRESHOLD) /
              (MAX_EJECT_CHARGE - HOP_TAP_THRESHOLD),
          );
          targetSquat = 0.85 + chargeRatio * 0.6;
        }

        if (Math.hypot(this.carForward.x, this.carForward.z) > 0.1) {
          state.facingYaw = Math.atan2(-this.carForward.x, -this.carForward.z);
        }

        // HUD Sub-State
        if (chargingEjectNow) {
          const pct = Math.round(
            Math.min(
              1,
              (this.jumpHoldTime - HOP_TAP_THRESHOLD) /
                (MAX_EJECT_CHARGE - HOP_TAP_THRESHOLD),
            ) * 100,
          );
          state.subStateLabel = `CATAPULT CHARGE · ${pct}%`;
        } else if (chargingBurnout) {
          state.subStateLabel = `BURNOUT · ${Math.round(this.burnoutCharge * 100)}%`;
        } else if (this.shuntVisualTimer > 0) {
          state.subStateLabel =
            this.shuntVisualDir < 0 ? '◀ THRUSTER SHUNT!' : 'THRUSTER SHUNT! ▶';
        } else if (afterburnerActive) {
          state.subStateLabel = `AFTERBURNER · ${Math.round(this.afterburnerFuel * 100)}%`;
        } else if (this.battleMode) {
          state.subStateLabel = 'BATTLE-MODE · OMNI-STRAFE';
        } else if (this.powerSliding) {
          state.subStateLabel = `POWER DRIFT · ${Math.round(this.afterburnerFuel * 100)}%`;
        } else {
          state.subStateLabel = `BATMOBILE · BOOST ${Math.round(this.afterburnerFuel * 100)}%`;
        }
      }
    }

    // 3. Swept Gravity-Aware Collision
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

    // 4. Update 4-Corner Raycast Suspension & 3D Slope Pitch / Roll!
    if (this.carSummoned) {
      this.updateFourWheelSuspension(dt, ctx, wasGrounded, preVy);
    } else {
      state.kartPitch = 0;
      state.kartRoll = 0;
      state.kartBattleMode = false;
      state.kartShuntDir = 0;
    }

    if (!wasGrounded && state.grounded && preVy < -8.0) {
      ctx.audio?.playLand(-preVy, false);
      camera.addZoomKick(0.45);
    }

    const poseBlend = 1 - Math.exp(-12 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += (targetSquat - state.visualCrouch) * poseBlend;
    state.pushKickPulse = Math.max(0, state.pushKickPulse - 3.2 * dt);
    state.kartShuntDir = this.shuntVisualDir;
    state.isSkiing =
      this.carSummoned &&
      (this.powerSliding ||
        this.shuntVisualTimer > 0 ||
        this.exitSurgeTimer > 0 ||
        state.speed > 52);
  }

  /**
   * Casts 4 corner suspension rays (FL, FR, RL, RR) along `gravityDir` to align the
   * 4.4m Batmobile chassis pitch & roll to ramps and Tribes hills, while preserving
   * smooth angular pitch momentum off jump lips!
   */
  private updateFourWheelSuspension(
    dt: number,
    ctx: ModeContext,
    wasGrounded: boolean,
    preVy: number,
  ): void {
    const { state, world } = ctx;
    _carForward.copy(this.carForward);
    _carRight.crossVectors(_carForward, _gravUp).normalize();

    const originLift = 0.65;
    const maxRay = state.halfHeight + state.radius + originLift + 1.25;
    const nominalDist = state.halfHeight + state.radius + originLift;

    let hitCount = 0;
    const heights = [0, 0, 0, 0]; // FL, FR, RL, RR signed height relative to nominal contact plane
    const signs: ReadonlyArray<readonly [number, number]> = [
      [1, -1],  // FL (+forward, -right)
      [1, 1],   // FR (+forward, +right)
      [-1, -1], // RL (-forward, -right)
      [-1, 1],  // RR (-forward, +right)
    ];

    for (let i = 0; i < 4; i++) {
      const [fSign, rSign] = signs[i];
      _rayOrig
        .copy(state.position)
        .addScaledVector(_gravUp, originLift)
        .addScaledVector(_carForward, fSign * HALF_WHEELBASE)
        .addScaledVector(_carRight, rSign * HALF_TRACK);

      if (world.raycast(_rayOrig, state.gravityDir, maxRay, _wheelHit, ColliderFlags.SOLID)) {
        heights[i] = nominalDist - _wheelHit.distance;
        hitCount += 1;
      } else {
        heights[i] = -0.85;
      }
    }

    if (state.grounded || hitCount >= 3) {
      const frontAvg = 0.5 * (heights[0] + heights[1]);
      const rearAvg = 0.5 * (heights[2] + heights[3]);
      const leftAvg = 0.5 * (heights[0] + heights[2]);
      const rightAvg = 0.5 * (heights[1] + heights[3]);

      const targetPitch = THREE.MathUtils.clamp(
        Math.atan2(frontAvg - rearAvg, HALF_WHEELBASE * 2),
        -0.78,
        0.78,
      );
      const targetRoll = THREE.MathUtils.clamp(
        Math.atan2(leftAvg - rightAvg, HALF_TRACK * 2),
        -0.65,
        0.65,
      );

      // Heavy landing compression kick
      if (!wasGrounded && preVy < -10.0) {
        this.pitchVel -= 0.85;
      }

      const prevPitch = this.chassisPitch;
      const springBlend = 1 - Math.exp(-18.0 * dt);
      this.chassisPitch += (targetPitch - this.chassisPitch) * springBlend;
      this.chassisRoll += (targetRoll - this.chassisRoll) * (1 - Math.exp(-16.0 * dt));
      this.pitchVel = (this.chassisPitch - prevPitch) / Math.max(dt, 1e-4);
      this.pitchVel = THREE.MathUtils.clamp(this.pitchVel, -3.2, 3.2);
    } else {
      // Airborne: carry ramp-lip pitch velocity and gently nose-follow ballistic trajectory!
      const forwardVel = state.velocity.dot(_carForward);
      const upVel = getVelUp(state, _gravUp);
      const flightAngle =
        Math.abs(forwardVel) > 4.0
          ? THREE.MathUtils.clamp(Math.atan2(upVel, Math.abs(forwardVel)), -0.75, 0.82)
          : 0;

      this.pitchVel *= Math.exp(-3.5 * dt);
      this.chassisPitch += this.pitchVel * dt;
      this.chassisPitch += (flightAngle - this.chassisPitch) * (1 - Math.exp(-2.8 * dt));
      this.chassisPitch = THREE.MathUtils.clamp(this.chassisPitch, -0.85, 0.88);
      this.chassisRoll *= Math.exp(-4.5 * dt);
    }

    state.kartPitch = this.chassisPitch;
    state.kartRoll = this.chassisRoll;
  }

  /** Violent +28 m/s 90-degree lateral hydraulic thruster side-shunt! */
  private performLateralShunt(ctx: ModeContext, shuntDir: -1 | 1): void {
    const { state, camera } = ctx;
    _carRight.crossVectors(this.carForward, _gravUp).normalize();

    // Cancel opposing lateral velocity so side-shunt always snaps cleanly!
    const curLat = state.velocity.dot(_carRight);
    if (curLat * shuntDir < 0) {
      state.velocity.addScaledVector(_carRight, -curLat);
    }
    state.velocity.addScaledVector(_carRight, shuntDir * 28.0);

    this.shuntCooldown = 0.42;
    this.shuntVisualTimer = 0.24;
    this.shuntVisualDir = shuntDir;
    state.kartShuntDir = shuntDir;
    state.pushKickPulse = 0.9;
    state.burstPending = true;
    state.burstPos.copy(state.position).addScaledVector(_carRight, -shuntDir * 1.15);
    state.burstColor = '#38bdf8';
    state.burstScale = 1.25;
    camera.addZoomKick(0.85);
    ctx.audio?.playThrusterShunt();
  }

  private performSkyCatapultEject(ctx: ModeContext, ratio: number): void {
    const { state, camera } = ctx;
    this.carSummoned = false;
    this.powerSliding = false;
    this.battleMode = false;
    state.kartActive = false;
    state.kartDriftTier = 0;
    state.kartBattleMode = false;
    state.kartPitch = 0;
    state.kartRoll = 0;

    const curTang = getTangentVelocity(state, _gravUp, _tangentVel);
    const forwardMult = 1.28 + ratio * 0.14;
    const ejectForward = Math.max(curTang * forwardMult, 28.0 + ratio * 14.0);
    if (curTang > 1.0) {
      _tangentVel.normalize().multiplyScalar(ejectForward);
    } else {
      _tangentVel.copy(this.carForward).multiplyScalar(ejectForward);
    }

    // Hold release: +50 m/s up -> Full charge: +84 m/s SKY-CATAPULT (110+ meter apex!)
    const ejectUp = 50.0 + ratio * 34.0;
    state.velocity.copy(_tangentVel);
    setVelUp(state, _gravUp, Math.max(getVelUp(state, _gravUp), ejectUp));
    state.grounded = false;
    state.coyoteTimer = 0;
    state.pushKickPulse = 1.0;
    state.burstPending = true;
    state.burstPos.copy(state.position);
    state.burstColor = ratio > 0.55 ? '#fde047' : '#f59e0b';
    state.burstScale = 1.65 + ratio * 0.8;
    camera.addZoomKick(1.2 + ratio * 0.4);
    ctx.audio?.playKartEject();
    if (ratio > 0.45) ctx.audio?.playSonicBoom(ratio);
    state.subStateLabel = ratio > 0.6 ? 'MEGA CATAPULT EJECT!' : 'CATAPULT EJECT!';
  }

  private summonCarAroundPlayer(ctx: ModeContext): void {
    const { state, camera } = ctx;
    this.carSummoned = true;
    this.battleMode = false;
    this.powerSliding = false;
    this.holdingJump = false;
    this.jumpHoldTime = 0;
    state.kartActive = true;

    const tangSpeed = getTangentVelocity(state, _gravUp, _tangentVel);
    if (tangSpeed > 2.5) {
      this.carForward.copy(_tangentVel).divideScalar(tangSpeed);
    } else {
      camera.getForwardInGravityPlane(this.carForward);
    }
    if (Math.hypot(this.carForward.x, this.carForward.z) > 0.1) {
      state.facingYaw = Math.atan2(-this.carForward.x, -this.carForward.z);
    }

    state.burstPending = true;
    state.burstPos.copy(state.position);
    state.burstColor = '#f59e0b';
    state.burstScale = 1.35;
    camera.addZoomKick(0.8);
    ctx.audio?.playKartBoost(2);
  }
}
