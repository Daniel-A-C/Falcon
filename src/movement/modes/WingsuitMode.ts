import * as THREE from 'three';
import {
  ColliderFlags,
  createCapsuleResult,
  createRaycastHit,
} from '../../physics/Collider';
import { stepBaseLocomotion } from '../BaseLocomotion';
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
const _camAimDir = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _wishDir = new THREE.Vector3();
const _noseDir = new THREE.Vector3();
const _wingRight = new THREE.Vector3();
const _tangVel = new THREE.Vector3();
const _toAnchor = new THREE.Vector3();
const _anchorTang = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _coneDir = new THREE.Vector3();
const _wallOut = new THREE.Vector3();
const _ledgeProbeOrig = new THREE.Vector3();
const _virtualApex = new THREE.Vector3();
const _overDir = new THREE.Vector3();
const _prevPos = new THREE.Vector3();
const _proxDir = new THREE.Vector3();
const _gravUp = new THREE.Vector3(0, 1, 0);
const _capsuleRes = createCapsuleResult();
const _rayHit = createRaycastHit();
const _coneHit = createRaycastHit();
const _ledgeHit = createRaycastHit();
const _headroomHit = createRaycastHit();
const _proxHit = createRaycastHit();

const GRAPPLE_RANGE = 205.0;
const MIN_GLIDE_SPEED = 30.0;
const MIN_AIRBRAKE_SPEED = 21.0;
const CRUISE_GLIDE_SPEED = 50.0;
const SELF_POWERED_MAX_SPEED = 98.0;

/**
 * Mode 3 (Sky Blue): True Just Cause 3 Aerial Trinity (Wingsuit + Speed-Chute + Grapple Reel).
 * - **Zero-Delay Instant Transitions (`X / Space` mid-air):**
 *     • Wingsuit -> Parachute: **0ms instant canopy bloom** converting forward speed into
 *       *Just Cause 3*'s iconic **Upward Canopy Pendulum Swoop** (`+12..+34 m/s` altitude gain!).
 *     • Parachute -> Wingsuit: **0ms instant cut** straight into sleek glide with 100% velocity!
 * - **Physical 205m Grapple Vector-Reel (`Hold R1 / R / Q`):**
 *     • Cone-assisted tether physically pulls & whips your 3D velocity vector toward the anchor,
 *       with automatic ground-skim lift cushion so you can fly **inches above flat ground forever**!
 *     • **JC3 Grapple -> Parachute Slingshot:** Popping Parachute (`X / Space`) mid-reel catapults
 *       you in a massive parasail arc up and over the anchor!
 * - **Analog Wingsuit Air-Brake & High-G Bank Carve (`Hold L2 / ZL / RMB`):**
 *     • Smoothly brakes speed down to `21 m/s` while **more than doubling (`2.25x`) bank-turn rate**
 *       to whip hairpin skyscraper turns or flare onto tiny rooftop pads!
 * - **Uncapped Cross-Mode Super-Speed & Universal 3D `GravityFrame`:**
 *     • Entering Wingsuit from a `134 m/s` 3x Shockwave launch preserves **100% of that `480+ km/h`**,
 *       bleeding only excess speed gently via aerodynamic drag, and works in shifted/inverted gravity!
 */
export class WingsuitMode implements MovementMode {
  public readonly id = 'wingsuit' as const;
  public readonly name = 'Wingsuit';
  public readonly shortName = 'Wingsuit';
  public readonly bank = 0 as const;
  public readonly faceSlot = 2 as const;
  public readonly color = '#3b82f6';
  public readonly accentColor = '#93c5fd';
  public readonly controls = {
    primary: 'Aero-Boost',
    secondary: 'Air-Brake / Carve',
    utility: 'Grapple 200m (Space Chute)',
  };
  public readonly implemented = true;

  private gliding = false;
  private parachuting = false;

  // Gravity-plane unit forward heading (works in normal, sideways & inverted 3D gravity!)
  private readonly flightForward = new THREE.Vector3(0, 0, -1);
  private flightPitch = -0.06;
  private pitchVel = 0;
  private bankAngle = 0;
  private airSpeed = CRUISE_GLIDE_SPEED;
  private diveCharge = 0; // 0..1 Arkham dive-swoop energy capacitor
  private chuteSwoopTimer = 0;

  private dashCooldown = 0;
  private jukeCooldown = 0;
  private jukeRollImpulse = 0;
  private thermalAudioTimer = 0;
  private proxWhooshCooldown = 0;

  // Physical Just Cause 3 surface reel + Batman Arkham Rooftop Ledge Grapnel Boost (R1 / Q)
  private grappleActive = false;
  private grappleIsLedge = false;
  private ledgeOverdrive = false;
  private readonly grappleAnchor = new THREE.Vector3();
  private readonly grappleLedgeNormal = new THREE.Vector3(0, 0, 1);

  // Per-frame aim probe classification
  private aimIsLedge = false;
  private readonly aimLedgeNormal = new THREE.Vector3(0, 0, 1);

  public onEnter(ctx: ModeContext): void {
    const { state } = ctx;
    this.dashCooldown = 0;
    this.jukeCooldown = 0;
    this.jukeRollImpulse = 0;
    this.thermalAudioTimer = 0;
    this.proxWhooshCooldown = 0;
    this.grappleActive = false;
    this.grappleIsLedge = false;
    this.ledgeOverdrive = false;
    this.aimIsLedge = false;
    this.parachuting = false;
    this.pitchVel = 0;
    this.bankAngle = 0;
    this.diveCharge = 0;
    this.chuteSwoopTimer = 0;

    getGravityUp(state, _gravUp);
    if (!state.grounded) {
      this.enterGlideFromVelocity(ctx);
    } else {
      this.gliding = false;
    }
    this.syncVisualFlags(state, false);
  }

  public onExit(ctx: ModeContext): void {
    this.gliding = false;
    this.parachuting = false;
    this.grappleActive = false;
    this.grappleIsLedge = false;
    this.ledgeOverdrive = false;
    this.diveCharge = 0;
    this.chuteSwoopTimer = 0;
    ctx.state.wingsOpen = false;
    ctx.state.chuteOpen = false;
    ctx.state.flightPitch = 0;
    ctx.state.tetherActive = false;
    ctx.state.grappleTargetInRange = false;
    ctx.state.visualLean = 0;
    ctx.state.visualCrouch = 0;
    ctx.state.subStateLabel = '';
  }

  public fixedUpdate(dt: number, ctx: ModeContext): void {
    const { state, input, camera, world } = ctx;
    if (dt <= 0) return;

    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.jukeCooldown = Math.max(0, this.jukeCooldown - dt);
    this.thermalAudioTimer = Math.max(0, this.thermalAudioTimer - dt);
    this.proxWhooshCooldown = Math.max(0, this.proxWhooshCooldown - dt);
    this.chuteSwoopTimer = Math.max(0, this.chuteSwoopTimer - dt);
    this.jukeRollImpulse *= Math.exp(-7.5 * dt);

    getGravityUp(state, _gravUp);
    camera.getForwardInGravityPlane(_camForward);
    camera.getRightInGravityPlane(_camRight);
    camera.getAimDirection3D(_camAimDir);

    // 1. Cone-Assisted 205m Grapple Target Probe
    const aimHit = this.findGrappleTarget(ctx);
    state.grappleTargetInRange = aimHit;

    // 2. Grounded baseline (run + jump off cliffs; OR fire R1 Grapple from street to Arkham-Launch over a roof or JC3 take-off!)
    let startedGrappleThisTick = false;
    if (state.grounded && !this.gliding && !this.parachuting) {
      if (input.actions.utility.justPressed && aimHit) {
        this.startGrapple(ctx);
        startedGrappleThisTick = true;
        clampMinVelUp(state, _gravUp, this.grappleIsLedge ? 18.0 : 11.5);
        state.grounded = false;
        this.enterGlideFromVelocity(ctx);
      } else {
        this.grappleActive = false;
        this.grappleIsLedge = false;
        state.tetherActive = false;
        stepBaseLocomotion(dt, ctx, { walkSpeed: 18.5, jumpSpeed: 15.5 });
        this.syncVisualFlags(state, false);
        return;
      }
    }

    // 3. ZERO-DELAY JC3 AERIAL STATE TRINITY!
    // X / Space (`jump.justPressed`) swaps instantaneously between Wingsuit <-> Speed-Parachute!
    if (input.actions.jump.justPressed) {
      if (this.gliding) {
        this.popParachuteSwoop(ctx);
      } else if (this.parachuting) {
        // Instant 0ms canopy cut straight back into sleek Wingsuit!
        this.parachuting = false;
        this.enterGlideFromVelocity(ctx);
      } else {
        // From Freefall -> open Wingsuit immediately!
        this.enterGlideFromVelocity(ctx);
      }
    }

    // Optional Circle (`faceRight.justPressed`) folds into pure ballistic Freefall (or re-opens Wingsuit)
    if (input.actions.faceRight.justPressed) {
      if (this.gliding || this.parachuting) {
        this.gliding = false;
        this.parachuting = false;
        ctx.audio?.playGrappleRelease();
      } else {
        this.enterGlideFromVelocity(ctx);
      }
    }

    // 4. Physical 205m Grapple: Arkham Tap-Latch Ledge Grapnel Boost + JC3 Hold-Reel Surface Skim!
    if (!startedGrappleThisTick && input.actions.utility.justPressed) {
      if (this.grappleActive && this.grappleIsLedge) {
        // Second R1 tap during a Ledge climb releases early into a manual slingshot!
        this.releaseGrappleSlingshot(ctx);
      } else if (!this.grappleActive && aimHit) {
        this.startGrapple(ctx);
        if (!this.gliding && !this.parachuting) {
          this.enterGlideFromVelocity(ctx);
        }
      }
    } else if (
      !this.grappleIsLedge &&
      !input.actions.utility.pressed &&
      this.grappleActive
    ) {
      // Standard JC3 ground/wall grapple releases when R1 is let go
      this.releaseGrappleSlingshot(ctx);
    }

    // Arkham Grapnel Boost Mk IV Overdrive: tapping R2 (`primary`) mid-ledge-climb supercharges the vault!
    if (
      this.grappleActive &&
      this.grappleIsLedge &&
      !this.ledgeOverdrive &&
      input.actions.primary.justPressed
    ) {
      this.ledgeOverdrive = true;
      this.dashCooldown = 0.35;
      state.burstPending = true;
      state.burstPos.copy(state.position);
      state.burstColor = '#facc15';
      state.burstScale = 1.35;
      camera.addZoomKick(1.1);
      ctx.audio?.playWhoosh(1.45);
    }

    // 5. Thermal Updraft Check
    const thermalLift = world.sampleThermalLift(state.position);
    if (thermalLift > 0) {
      if (this.gliding) {
        this.flightPitch = Math.min(0.72, this.flightPitch + 1.25 * dt);
        this.airSpeed = Math.max(
          this.airSpeed,
          Math.min(SELF_POWERED_MAX_SPEED, this.airSpeed + 14 * dt),
        );
      }
      if (this.thermalAudioTimer <= 0) {
        ctx.audio?.playThermalLift();
        this.thermalAudioTimer = 0.28;
      }
    }

    // 6. Active Flight Sub-State Physics (100% GravityFrame 3D aware!)
    const airBrakeHeld = input.actions.secondary.pressed;
    let targetLean = 0;

    if (this.parachuting) {
      // --- JC3 SPEED-PARACHUTE (Upward Canopy Swoop + Responsive Kiting + Parasail Slingshot!) ---
      const curTangSpeed = getTangentVelocity(state, _gravUp, _tangVel);
      const curUpSpeed = getVelUp(state, _gravUp);

      let desiredHorizSpeed: number;
      if (airBrakeHeld) {
        // Hold L2 in Parachute -> Precision Hover Flare for pinpoint rooftop landings!
        desiredHorizSpeed = 5.5;
      } else {
        const minCruise = 25.0 + Math.max(0, input.moveY) * 11.0;
        desiredHorizSpeed = Math.max(
          curTangSpeed * Math.exp(-0.28 * dt),
          minCruise,
        );
      }

      _wishDir
        .set(0, 0, 0)
        .addScaledVector(_camForward, airBrakeHeld ? input.moveY : Math.max(0.28, input.moveY + 0.72))
        .addScaledVector(_camRight, input.moveX);
      if (_wishDir.lengthSq() > 0.001) {
        _wishDir.normalize();
      } else if (curTangSpeed > 0.5) {
        _wishDir.copy(_tangVel).normalize();
      } else {
        _wishDir.copy(_camForward);
      }

      const horizBlend = 1 - Math.exp(-(airBrakeHeld ? 5.5 : 3.8) * dt);
      _tangVel.lerp(_proxDir.copy(_wishDir).multiplyScalar(desiredHorizSpeed), horizBlend);

      // Vertical parachute lift: preserve initial Canopy Swoop upward climb before settling into gentle glide!
      let nextUp = curUpSpeed;
      if (thermalLift > 0) {
        nextUp += (28.0 - nextUp) * (1 - Math.exp(-5.5 * dt));
      } else if (this.chuteSwoopTimer > 0 && curUpSpeed > -2.0) {
        // Let the upward JC3 canopy bloom carry you smoothly skyward against soft gravity!
        nextUp -= state.gravityStrength * 0.62 * dt;
      } else {
        const targetSink = airBrakeHeld ? -2.2 : input.moveY < -0.25 ? -2.8 : -4.4;
        nextUp += (targetSink - nextUp) * (1 - Math.exp(-5.5 * dt));
      }

      state.velocity.copy(_tangVel).addScaledVector(_gravUp, nextUp);

      // Active Grapple while Parachuting = JC3 Parasail Kite Catapult!
      if (this.grappleActive) {
        _toAnchor.subVectors(this.grappleAnchor, state.position);
        const dist = _toAnchor.length();
        if (dist < 5.5) {
          this.releaseGrappleSlingshot(ctx);
        } else {
          _toAnchor.divideScalar(dist);
          // Strong forward reel + buoyant parasail kite lift!
          state.velocity.addScaledVector(_toAnchor, 64.0 * dt);
          state.velocity.addScaledVector(_gravUp, 32.0 * dt);
        }
      }

      // R2 in Parachute -> Quick forward canopy thruster pulse
      if (input.actions.primary.justPressed && this.dashCooldown <= 0) {
        state.velocity.addScaledVector(_camForward, 20.0).addScaledVector(_gravUp, 6.0);
        this.dashCooldown = 0.8;
        camera.addZoomKick(0.85);
        ctx.audio?.playWhoosh(1.2);
      }

      targetLean = input.moveX * 0.65;
      this.updateFlightForwardFromVelocity(state);
    } else if (this.gliding) {
      // --- JC3 HIGH-VELOCITY WINGSUIT (Agile Banking, Hold-L2 Air-Brake Carve & Vector Grapple!) ---
      // Keep flightForward strictly in the current 3D gravity tangent plane
      this.flightForward.addScaledVector(
        _gravUp,
        -this.flightForward.dot(_gravUp),
      );
      if (this.flightForward.lengthSq() < 1e-5) {
        this.flightForward.copy(_camForward);
      } else {
        this.flightForward.normalize();
      }

      const steepDive = input.actions.dive.pressed;

      // Pitch control + Arkham Dive-Swoop Energy Capacitor!
      let targetPitchRate = 0;
      if (steepDive) {
        targetPitchRate = (-1.14 - this.flightPitch) * 4.4;
        this.diveCharge = Math.min(1.0, this.diveCharge + 1.35 * dt);
        if (Math.abs(input.lookY) < 0.15) {
          camera.nudgePitch(0.82, 4.5, dt);
        }
      } else if (airBrakeHeld && Math.abs(input.moveY) < 0.15) {
        // Airbrake naturally flares nose gently level/upward
        targetPitchRate = (0.08 - this.flightPitch) * 2.8;
      } else if (Math.abs(input.moveY) > 0.06) {
        // W / Stick Up (+moveY) pitches down to build speed; S / Stick Back (-moveY) pulls up to climb!
        const swoopBonus = input.moveY < 0 && this.diveCharge > 0.1 ? 1.28 : 1.0;
        targetPitchRate = -input.moveY * 1.65 * swoopBonus;
        if (input.moveY < -0.15 && this.diveCharge > 0) {
          // Convert stored Arkham dive charge into extra climb speed & lift!
          this.airSpeed += this.diveCharge * 22.0 * dt;
          this.diveCharge = Math.max(0, this.diveCharge - 1.4 * dt);
        }
      } else {
        targetPitchRate = (-0.05 - this.flightPitch) * 1.1;
        this.diveCharge = Math.max(0, this.diveCharge - 0.6 * dt);
      }

      this.pitchVel += (targetPitchRate - this.pitchVel) * (1 - Math.exp(-7.5 * dt));
      this.flightPitch += this.pitchVel * dt;

      const stallFloor = airBrakeHeld ? MIN_AIRBRAKE_SPEED : MIN_GLIDE_SPEED;
      if (this.airSpeed < stallFloor + 2.5 && this.flightPitch > -0.08 && !airBrakeHeld) {
        this.flightPitch -= 1.15 * dt;
      }
      this.flightPitch = THREE.MathUtils.clamp(this.flightPitch, -1.18, 0.96);

      // Responsive Bank-Driven Turning — Hold L2 Air-Brake doubles turn rate for tight alley carves!
      const targetBank = input.moveX * (airBrakeHeld ? 1.22 : 1.0);
      const bankResp = airBrakeHeld ? 9.0 : 6.2;
      this.bankAngle += (targetBank - this.bankAngle) * (1 - Math.exp(-bankResp * dt));

      const speedTurnScale = airBrakeHeld
        ? 1.0
        : THREE.MathUtils.clamp(56 / Math.max(32, this.airSpeed), 0.62, 1.08);
      const baseTurnRate = airBrakeHeld ? 2.75 : 1.32;
      const yawDelta = -this.bankAngle * baseTurnRate * speedTurnScale * dt;
      this.flightForward.applyAxisAngle(_gravUp, yawDelta).normalize();
      targetLean = this.bankAngle * 1.55 + this.jukeRollImpulse;

      // Gentle camera follow on gamepad sticks when not manually orbiting
      if (!input.lookIsDelta && Math.abs(input.lookX) < 0.12 && state.gravityDir.y < -0.85) {
        const headingYaw = Math.atan2(-this.flightForward.x, -this.flightForward.z);
        camera.nudgeYaw(headingYaw, airBrakeHeld ? 3.8 : 2.8, dt);
      }

      // Energy trading: dive converts height -> speed; climb converts speed -> height
      const sinP = Math.sin(this.flightPitch);
      if (airBrakeHeld) {
        // Smooth analog airbrake decelerates down toward 21 m/s without collapsing wings!
        this.airSpeed += (MIN_AIRBRAKE_SPEED - this.airSpeed) * (1 - Math.exp(-3.1 * dt));
      } else {
        if (sinP < 0) {
          const diveGain = -sinP * (steepDive ? 104 : 74) * dt;
          if (this.airSpeed < SELF_POWERED_MAX_SPEED) {
            this.airSpeed = Math.min(SELF_POWERED_MAX_SPEED, this.airSpeed + diveGain);
          }
        } else {
          this.airSpeed -= sinP * 29 * dt;
        }
        if (this.airSpeed < CRUISE_GLIDE_SPEED && sinP <= 0.14) {
          this.airSpeed += 16 * dt;
        }
      }

      // R2 Aero-Boost (+26 m/s crisp jet-wing surge; respects >100 m/s hyper-launches!)
      if (input.actions.primary.justPressed && this.dashCooldown <= 0) {
        if (this.airSpeed < SELF_POWERED_MAX_SPEED + 8) {
          this.airSpeed = Math.min(SELF_POWERED_MAX_SPEED + 8, this.airSpeed + 26);
        } else {
          this.airSpeed += 12;
        }
        this.dashCooldown = 0.8;
        state.burstPending = true;
        state.burstPos.copy(state.position);
        state.burstColor = '#60a5fa';
        state.burstScale = 1.25;
        camera.addZoomKick(1.2);
        ctx.audio?.playWhoosh(1.4);
      }

      // Crisp Barrel-Roll Juke (Square / Z = Left roll juke)
      if (this.jukeCooldown <= 0 && input.actions.faceLeft.justPressed) {
        const dirSign = input.moveX >= 0 ? (input.moveX > 0.1 ? 1 : -1) : -1;
        this.flightForward.applyAxisAngle(_gravUp, -dirSign * 0.16).normalize();
        this.jukeRollImpulse = dirSign * 1.9;
        this.jukeCooldown = 0.45;
        ctx.audio?.playWhoosh(1.0);
      }

      // Physical 205m Grapple: Arkham Ledge Shoot-Over Vault vs JC3 Flat-Ground Vector-Reel!
      let skimCushionActive = false;
      let vaultedOverLedge = false;
      if (this.grappleActive) {
        if (this.grappleIsLedge) {
          vaultedOverLedge = this.stepArkhamLedgeGrapnel(dt, ctx, airBrakeHeld);
        } else {
          _toAnchor.subVectors(this.grappleAnchor, state.position);
          const dist = _toAnchor.length();
          if (dist < 6.5) {
            this.releaseGrappleSlingshot(ctx);
          } else {
            _toAnchor.divideScalar(dist);
            const anchorUp = _toAnchor.dot(_gravUp);
            _anchorTang.copy(_toAnchor).addScaledVector(_gravUp, -anchorUp);
            const tangLen = _anchorTang.length();
            if (tangLen > 1e-4) {
              _anchorTang.divideScalar(tangLen);
              // Physically whip flightForward toward anchor tangent!
              this.flightForward.lerp(_anchorTang, 1 - Math.exp(-5.8 * dt)).normalize();
              this.flightForward
                .addScaledVector(_gravUp, -this.flightForward.dot(_gravUp))
                .normalize();
            }

            // Accelerate forcefully along tether without clamping incoming >100 m/s hyper-speeds!
            if (this.airSpeed < SELF_POWERED_MAX_SPEED) {
              this.airSpeed = Math.min(SELF_POWERED_MAX_SPEED, this.airSpeed + 84.0 * dt);
            }

            // Automatic flat-ground skim cushion: keeps you surfing 2.4m off the road forever!
            const nearDeck = world.raycast(
              state.position,
              state.gravityDir,
              4.6,
              _proxHit,
              ColliderFlags.SOLID,
            );
            let desiredPitch = Math.asin(THREE.MathUtils.clamp(anchorUp, -0.92, 0.92));
            if (nearDeck) {
              skimCushionActive = true;
              const clearance = _proxHit.distance;
              const liftBias = clearance < 2.6 ? 0.16 : 0.06;
              desiredPitch = Math.max(desiredPitch, liftBias);
            }
            this.flightPitch += (desiredPitch - this.flightPitch) * (1 - Math.exp(-6.5 * dt));
          }
        }
      }

      // Multi-Direction Superflight Proximity Rush
      _wingRight.crossVectors(this.flightForward, _gravUp).normalize();
      let nearMiss = false;
      if (world.raycast(state.position, state.gravityDir, 6.5, _proxHit, ColliderFlags.SOLID)) {
        nearMiss = true;
      } else if (world.raycast(state.position, _wingRight, 6.5, _proxHit, ColliderFlags.SOLID)) {
        nearMiss = true;
      } else {
        _proxDir.copy(_wingRight).negate();
        if (world.raycast(state.position, _proxDir, 6.5, _proxHit, ColliderFlags.SOLID)) {
          nearMiss = true;
        }
      }

      if (nearMiss && !airBrakeHeld) {
        if (this.airSpeed < SELF_POWERED_MAX_SPEED) {
          this.airSpeed = Math.min(SELF_POWERED_MAX_SPEED, this.airSpeed + 18 * dt);
        }
        camera.addZoomKick(0.45);
        if (this.proxWhooshCooldown <= 0) {
          ctx.audio?.playWhoosh(1.25);
          this.proxWhooshCooldown = 0.55;
        }
      }

      // Aerodynamic drag: NEVER hard-clamps >98 m/s cross-mode cannonball launches — bleeds excess gently!
      if (this.airSpeed > SELF_POWERED_MAX_SPEED) {
        this.airSpeed -= (this.airSpeed - SELF_POWERED_MAX_SPEED) * 0.16 * dt;
      } else if (!airBrakeHeld) {
        const drag = this.airSpeed > 66 ? 0.08 + (this.airSpeed - 66) * 0.006 : 0.03;
        this.airSpeed *= Math.exp(-drag * dt);
      }
      this.airSpeed = Math.max(
        airBrakeHeld ? MIN_AIRBRAKE_SPEED : MIN_GLIDE_SPEED,
        this.airSpeed,
      );

      // Construct 3D velocity in universal GravityFrame!
      if (this.grappleActive && this.grappleIsLedge && !vaultedOverLedge) {
        // Direct 3D Batclaw winch pull (allows true 85–90° vertical skyscraper climbs!)
        state.velocity.copy(_noseDir).multiplyScalar(this.airSpeed);
      } else if (!vaultedOverLedge || this.gliding) {
        const cosP = Math.cos(this.flightPitch);
        _noseDir
          .copy(this.flightForward)
          .multiplyScalar(cosP)
          .addScaledVector(_gravUp, Math.sin(this.flightPitch))
          .normalize();

        state.velocity.copy(_noseDir).multiplyScalar(this.airSpeed);
        if (thermalLift > 0) {
          state.velocity.addScaledVector(_gravUp, 19.0);
        } else if (!skimCushionActive && !airBrakeHeld && !vaultedOverLedge) {
          state.velocity.addScaledVector(_gravUp, -1.35);
        } else if (skimCushionActive && getVelUp(state, _gravUp) < 1.2) {
          clampMinVelUp(state, _gravUp, 1.2);
        }
      }

      if (Math.hypot(this.flightForward.x, this.flightForward.z) > 0.1) {
        state.facingYaw = Math.atan2(-this.flightForward.x, -this.flightForward.z);
      }
    } else {
      // --- FREEFALL (Wings folded) ---
      state.velocity.addScaledVector(
        state.gravityDir,
        state.gravityStrength * state.gravityScale * dt,
      );
      if (input.actions.dive.pressed && state.gravityScale > 0) {
        state.velocity.addScaledVector(state.gravityDir, 78 * dt);
      }
    }

    // 7. Gravity-Aware Integrate & Swept Sub-Stepped CollisionWorld Resolve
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

    // During an active climb up a building facade toward a Ledge Grapnel, slide cleanly past facade trim!
    if (this.grappleActive && this.grappleIsLedge && _capsuleRes.wallHit) {
      const belowLedge = _toAnchor.subVectors(this.grappleAnchor, state.position).dot(_gravUp);
      if (belowLedge > 0.5) {
        state.position.addScaledVector(_capsuleRes.wallNormal, 0.16);
        _capsuleRes.wallHit = false;
      }
    }

    // If grappling inches above ground OR vaulting a rooftop ledge in Wingsuit, skim instead of collapsing wings!
    if (_capsuleRes.grounded && this.gliding && this.grappleActive) {
      _capsuleRes.grounded = false;
      state.position.addScaledVector(_gravUp, this.grappleIsLedge ? 1.2 : 0.35);
      clampMinVelUp(state, _gravUp, this.grappleIsLedge ? 12.0 : 3.5);
      this.flightPitch = Math.max(this.flightPitch, 0.12);
    }

    applyWorldBoundsAndContacts(state, _capsuleRes, _gravUp);

    if (state.grounded) {
      if (this.gliding || this.parachuting) {
        ctx.audio?.playLand(state.speed, false);
      }
      this.gliding = false;
      this.parachuting = false;
      this.grappleActive = false;
      this.grappleIsLedge = false;
      this.ledgeOverdrive = false;
      this.diveCharge = 0;
      state.tetherActive = false;
    }

    if (state.wallHit && this.gliding) {
      this.updateFlightForwardFromVelocity(state);
    }

    // 8. Visual Pose & Sub-State HUD
    const poseBlend = 1 - Math.exp(-12 * dt);
    state.visualLean += (targetLean - state.visualLean) * poseBlend;
    state.visualCrouch += ((this.gliding ? (airBrakeHeld ? 0.25 : 0.6) : 0) - state.visualCrouch) * poseBlend;
    state.isSkiing = this.gliding && this.airSpeed > 72;
    this.syncVisualFlags(state, airBrakeHeld);
  }

  /**
   * 0-delay Just Cause 3 Wingsuit -> Parachute Canopy Swoop!
   * Converts forward wingsuit speed (+ any active grapple pull) into an exhilarating upward climb!
   */
  private popParachuteSwoop(ctx: ModeContext): void {
    const { state, camera } = ctx;
    const wasGrappling = this.grappleActive;
    this.gliding = false;
    this.parachuting = true;
    this.chuteSwoopTimer = 0.52;

    const tangSpeed = getTangentVelocity(state, _gravUp, _tangVel);
    const swoopLift = THREE.MathUtils.clamp(
      (tangSpeed - 20.0) * 0.44 + (wasGrappling ? 16.0 : 5.0),
      11.5,
      36.0,
    );

    const horizCarry = wasGrappling ? 1.02 : 0.8;
    if (tangSpeed > 1.0) {
      _tangVel.multiplyScalar(horizCarry);
    } else {
      _tangVel.copy(this.flightForward).multiplyScalar(24.0);
    }

    state.velocity
      .copy(_tangVel)
      .addScaledVector(_gravUp, Math.max(getVelUp(state, _gravUp) + 6.0, swoopLift));

    camera.addZoomKick(wasGrappling ? 1.2 : 0.9);
    ctx.audio?.playCanopySwoop();
  }

  private startGrapple(ctx: ModeContext): void {
    const { state, camera } = ctx;
    this.grappleActive = true;
    this.grappleIsLedge = this.aimIsLedge;
    this.ledgeOverdrive = false;
    this.grappleAnchor.copy(_rayHit.point);
    this.grappleLedgeNormal.copy(this.aimLedgeNormal);
    state.tetherActive = true;
    state.tetherAnchor.copy(this.grappleAnchor);
    // Golden Arkham tether for Rooftop Ledge Grapnel vs Crimson for JC3 surface reel!
    state.tetherColor = this.grappleIsLedge ? '#facc15' : '#ef4444';
    camera.addZoomKick(this.grappleIsLedge ? 0.95 : 0.8);
    ctx.audio?.playGrappleFire();
  }

  /**
   * Batman: Arkham Knight Rooftop Ledge Grapnel Boost!
   * Pulls toward a virtual apex 3.6m ABOVE the ledge lip so you never smack into the
   * building parapet, then catapults you UP AND OVER the roofline at 78–96 m/s!
   * (Hold L2 Air-Brake while cresting if you actually want to perch/land on the roof).
   */
  private stepArkhamLedgeGrapnel(
    dt: number,
    ctx: ModeContext,
    airBrakeHeld: boolean,
  ): boolean {
    const { state, camera } = ctx;

    _toAnchor.subVectors(this.grappleAnchor, state.position);
    const heightBelowLedge = _toAnchor.dot(_gravUp);
    _anchorTang.copy(_toAnchor).addScaledVector(_gravUp, -heightBelowLedge);
    const horizDist = _anchorTang.length();

    // 2-Stage Batclaw Winch Target:
    // - Below roofline (`heightBelowLedge > 3.2`): aim 1.6m OUTSIDE the facade & 2.8m above the lip
    //   so even vertical climbs from the foot of an 82m skyscraper never rub into the wall!
    // - Near roofline: pull up and inward across the cornice!
    const outOffset = heightBelowLedge > 3.2 ? 1.6 : -1.4;
    _virtualApex
      .copy(this.grappleAnchor)
      .addScaledVector(_gravUp, 3.2)
      .addScaledVector(this.grappleLedgeNormal, outOffset);

    const distToLedge = _toAnchor.length();
    const crestedLedge =
      (heightBelowLedge <= 2.2 && horizDist <= 3.8) || distToLedge < 3.6;

    if (crestedLedge) {
      this.grappleActive = false;
      this.grappleIsLedge = false;
      state.tetherActive = false;

      // Ensure capsule clears the rooftop parapet cleanly with zero shin-snag!
      if (heightBelowLedge > -2.3) {
        state.position.addScaledVector(_gravUp, heightBelowLedge + 2.35);
      }

      // Compute forward direction OVER the rooftop (strictly inward across the roof!)
      _overDir.copy(this.flightForward);
      if (_overDir.dot(this.grappleLedgeNormal) > -0.55) {
        _overDir
          .addScaledVector(
            this.grappleLedgeNormal,
            -0.75 - _overDir.dot(this.grappleLedgeNormal),
          )
          .addScaledVector(_gravUp, -_overDir.dot(_gravUp));
      }
      if (_overDir.lengthSq() < 1e-4) {
        _overDir.copy(this.grappleLedgeNormal).negate();
      }
      _overDir.addScaledVector(_gravUp, -_overDir.dot(_gravUp)).normalize();

      if (airBrakeHeld) {
        // Hold L2 while cresting -> Arkham Rooftop Perch Flare (land neatly on the roof!)
        this.gliding = false;
        this.parachuting = false;
        state.position.addScaledVector(_overDir, 2.4);
        state.velocity.copy(_overDir).multiplyScalar(8.5).addScaledVector(_gravUp, 2.0);
        this.ledgeOverdrive = false;
        ctx.audio?.playGrappleRelease();
        return true;
      }

      // DEFAULT: SHOOT CLEANLY UP AND OVER THE LEDGE INTO HIGH-SPEED WINGSUIT SOAR!
      this.flightForward.copy(_overDir);
      const targetVaultSpeed = this.ledgeOverdrive ? 96.0 : 78.0;
      this.airSpeed = Math.max(this.airSpeed, targetVaultSpeed);
      this.flightPitch = Math.max(
        0.2,
        Math.min(0.45, this.ledgeOverdrive ? 0.28 : 0.22),
      );

      state.burstPending = true;
      state.burstPos.copy(this.grappleAnchor).addScaledVector(_gravUp, 1.0);
      state.burstColor = this.ledgeOverdrive ? '#fde047' : '#60a5fa';
      state.burstScale = this.ledgeOverdrive ? 1.85 : 1.45;
      state.pushKickPulse = 1.0;
      camera.addZoomKick(this.ledgeOverdrive ? 1.38 : 1.15);
      ctx.audio?.playSwingLaunch();
      ctx.audio?.playWhoosh(this.ledgeOverdrive ? 1.45 : 1.25);
      this.ledgeOverdrive = false;
      return true;
    }

    // Direct 3D Batclaw winch vector toward `_virtualApex` (supports up to 90° vertical climbs!)
    _noseDir.subVectors(_virtualApex, state.position).normalize();
    const apexUp = _noseDir.dot(_gravUp);
    _anchorTang.copy(_noseDir).addScaledVector(_gravUp, -apexUp);
    const tangLen = _anchorTang.length();
    if (tangLen > 1e-4) {
      _anchorTang.divideScalar(tangLen);
      this.flightForward.lerp(_anchorTang, 1 - Math.exp(-12.0 * dt)).normalize();
      this.flightForward
        .addScaledVector(_gravUp, -this.flightForward.dot(_gravUp))
        .normalize();
    }

    const reelCap = this.ledgeOverdrive ? 106.0 : 90.0;
    this.airSpeed = Math.max(
      this.airSpeed,
      Math.min(reelCap, this.airSpeed + 145.0 * dt),
    );
    this.flightPitch = THREE.MathUtils.clamp(
      Math.asin(THREE.MathUtils.clamp(apexUp, -0.85, 0.99)),
      -0.95,
      1.35,
    );
    return false;
  }

  private releaseGrappleSlingshot(ctx: ModeContext): void {
    const { state, camera } = ctx;
    if (this.gliding) {
      if (this.airSpeed < SELF_POWERED_MAX_SPEED + 10) {
        this.airSpeed = Math.min(SELF_POWERED_MAX_SPEED + 10, this.airSpeed + 14);
      }
      this.flightPitch = Math.max(this.flightPitch, 0.12);
      camera.addZoomKick(0.95);
      ctx.audio?.playWhoosh(1.25);
    } else if (this.parachuting) {
      clampMinVelUp(state, _gravUp, Math.max(getVelUp(state, _gravUp), 18.0));
      camera.addZoomKick(0.95);
    }
    this.grappleActive = false;
    this.grappleIsLedge = false;
    this.ledgeOverdrive = false;
    state.tetherActive = false;
    ctx.audio?.playGrappleRelease();
  }

  private enterGlideFromVelocity(ctx: ModeContext): void {
    const { state, camera } = ctx;
    this.gliding = true;
    this.parachuting = false;
    this.pitchVel = 0;
    this.bankAngle = 0;

    // Preserve 100% of incoming speed even above 100+ m/s (e.g. 3x Shockwave launches!)
    this.airSpeed = Math.max(state.speed, CRUISE_GLIDE_SPEED);

    const tangSpeed = getTangentVelocity(state, _gravUp, _tangVel);
    const upSpeed = getVelUp(state, _gravUp);

    if (tangSpeed > 2.0) {
      this.flightForward.copy(_tangVel).divideScalar(tangSpeed);
      this.flightPitch = THREE.MathUtils.clamp(
        Math.atan2(upSpeed, tangSpeed),
        -0.95,
        0.78,
      );
    } else {
      camera.getForwardInGravityPlane(this.flightForward);
      this.flightPitch = -0.1;
    }

    if (Math.hypot(this.flightForward.x, this.flightForward.z) > 0.1) {
      state.facingYaw = Math.atan2(-this.flightForward.x, -this.flightForward.z);
    }

    camera.addZoomKick(0.85);
    ctx.audio?.playWingSnap();
    ctx.audio?.playWhoosh(1.1);
  }

  private updateFlightForwardFromVelocity(state: ModeContext['state']): void {
    const tangSpeed = getTangentVelocity(state, _gravUp, _tangVel);
    if (tangSpeed > 2.0) {
      this.flightForward.copy(_tangVel).divideScalar(tangSpeed);
      if (Math.hypot(this.flightForward.x, this.flightForward.z) > 0.1) {
        state.facingYaw = Math.atan2(-this.flightForward.x, -this.flightForward.z);
      }
    }
  }

  /**
   * 205m pinpoint raycast + 4.5-deg forgiveness cone + sky-above-roofline downward catch rays
   * + Batman Arkham Rooftop Ledge Lip Snap!
   */
  private findGrappleTarget(ctx: ModeContext): boolean {
    const { state, camera, world } = ctx;
    this.aimIsLedge = false;
    _rayOrigin.copy(camera.camera.position);

    let found =
      world.raycast(_rayOrigin, _camAimDir, GRAPPLE_RANGE, _rayHit, ColliderFlags.SOLID) &&
      _rayHit.distance > 3.5;

    if (!found) {
      _camUp.crossVectors(_camRight, _camAimDir);
      if (_camUp.lengthSq() > 1e-5) {
        _camUp.normalize();
        const coneTan = 0.078; // ~4.5 degrees
        let bestDist = Infinity;

        for (let i = 0; i < 6; i++) {
          const angle = (i * Math.PI) / 3;
          _coneDir
            .copy(_camAimDir)
            .addScaledVector(_camRight, Math.cos(angle) * coneTan)
            .addScaledVector(_camUp, Math.sin(angle) * coneTan)
            .normalize();

          if (
            world.raycast(_rayOrigin, _coneDir, GRAPPLE_RANGE, _coneHit, ColliderFlags.SOLID) &&
            _coneHit.distance > 4.0 &&
            _coneHit.distance < bestDist
          ) {
            bestDist = _coneHit.distance;
            _rayHit.distance = _coneHit.distance;
            _rayHit.point.copy(_coneHit.point);
            _rayHit.normal.copy(_coneHit.normal);
            _rayHit.colliderId = _coneHit.colliderId;
            found = true;
          }
        }

        // Sky-Above-Roofline Catch: if aiming slightly into open sky above a skyscraper roof,
        // fan downward rays (-6 deg, -9.5 deg, -13 deg) to catch the building's upper roofline!
        if (!found && _camAimDir.dot(_gravUp) > -0.18) {
          for (const dropTan of [0.105, 0.168, 0.23]) {
            _coneDir
              .copy(_camAimDir)
              .addScaledVector(_camUp, -dropTan)
              .normalize();
            if (
              world.raycast(_rayOrigin, _coneDir, GRAPPLE_RANGE, _coneHit, ColliderFlags.SOLID) &&
              _coneHit.distance > 5.0
            ) {
              // Only accept sky-drop catch on elevated structures (not flat ground y=0!)
              const hitElev = _coneHit.point.dot(_gravUp);
              if (hitElev > 4.5) {
                _rayHit.distance = _coneHit.distance;
                _rayHit.point.copy(_coneHit.point);
                _rayHit.normal.copy(_coneHit.normal);
                _rayHit.colliderId = _coneHit.colliderId;
                found = true;
                break;
              }
            }
          }
        }
      }
    }

    if (!found) return false;

    // --- ARKHAM ROOFTOP / LEDGE LIP SNAP ---
    const normalDotUp = _rayHit.normal.dot(_gravUp);
    const hitElev = _rayHit.point.dot(_gravUp);
    const relElev = hitElev - state.position.dot(_gravUp);

    // Case A: Hit a vertical building wall, bridge face, or obelisk -> snap upward to its rooftop lip!
    if (Math.abs(normalDotUp) < 0.45) {
      _wallOut
        .copy(_rayHit.normal)
        .addScaledVector(_gravUp, -normalDotUp);
      if (_wallOut.lengthSq() > 1e-4) {
        _wallOut.normalize();
        const aimingUpward = _camAimDir.dot(_gravUp) >= 0.06 || relElev > 6.0;
        const probeHeights = aimingUpward
          ? [10, 24, 42, 64, 88]
          : [6, 14, 22];

        for (let i = 0; i < probeHeights.length; i++) {
          const h = probeHeights[i];
          _ledgeProbeOrig
            .copy(_rayHit.point)
            .addScaledVector(_wallOut, -0.85)
            .addScaledVector(_gravUp, h);

          if (
            world.raycast(
              _ledgeProbeOrig,
              state.gravityDir,
              h + 0.6,
              _ledgeHit,
              ColliderFlags.SOLID,
            ) &&
            _ledgeHit.normal.dot(_gravUp) > 0.68
          ) {
            const roofElev = _ledgeHit.point.dot(_gravUp);
            if (roofElev > 3.8) {
              // Verify open headroom above the roof so we never snap under a low ceiling
              _ledgeProbeOrig.copy(_ledgeHit.point).addScaledVector(_gravUp, 0.3);
              const blockedAbove = world.raycast(
                _ledgeProbeOrig,
                _gravUp,
                3.2,
                _headroomHit,
                ColliderFlags.SOLID,
              );
              if (!blockedAbove) {
                _rayHit.point
                  .copy(_ledgeHit.point)
                  .addScaledVector(_wallOut, 0.45);
                this.aimIsLedge = true;
                this.aimLedgeNormal.copy(_wallOut);
                return true;
              }
            }
            break;
          }
        }
      }
    } else if (normalDotUp > 0.72 && hitElev > 4.5 && relElev > -12.0) {
      // Case B: Hit the top deck of an elevated rooftop / floating platform / sky-bridge directly!
      // Snap forward onto the NEAR outer cornice lip facing the player so you never pull into the front wall!
      _wallOut
        .subVectors(state.position, _rayHit.point)
        .addScaledVector(_gravUp, -(state.position.dot(_gravUp) - hitElev));
      const playerHorizDist = _wallOut.length();
      if (playerHorizDist > 1e-2) {
        _wallOut.divideScalar(playerHorizDist);
        const searchBack = Math.min(playerHorizDist, 48.0);
        _ledgeProbeOrig
          .copy(_rayHit.point)
          .addScaledVector(_wallOut, searchBack)
          .addScaledVector(_gravUp, -0.6);
        _coneDir.copy(_wallOut).negate();
        if (
          world.raycast(
            _ledgeProbeOrig,
            _coneDir,
            searchBack + 1.0,
            _ledgeHit,
            ColliderFlags.SOLID,
          )
        ) {
          _rayHit.point
            .copy(_ledgeHit.point)
            .addScaledVector(_gravUp, 0.6)
            .addScaledVector(_wallOut, 0.45);
        }
        this.aimIsLedge = true;
        this.aimLedgeNormal.copy(_wallOut);
      }
    }

    return true;
  }

  private syncVisualFlags(state: ModeContext['state'], airBrakeHeld: boolean): void {
    state.wingsOpen = this.gliding;
    state.chuteOpen = this.parachuting;
    state.flightPitch = this.gliding ? this.flightPitch : 0;

    if (this.parachuting) {
      state.subStateLabel = this.grappleActive
        ? 'PARASAIL SLINGSHOT!'
        : this.chuteSwoopTimer > 0.1
          ? 'CANOPY SWOOP!'
          : airBrakeHeld
            ? 'CHUTE FLARE'
            : 'SPEED CHUTE';
    } else if (this.gliding) {
      state.subStateLabel = this.grappleActive
        ? this.grappleIsLedge
          ? this.ledgeOverdrive
            ? 'GRAPNEL BOOST MK IV!'
            : 'LEDGE GRAPNEL!'
          : 'GRAPPLE REEL!'
        : airBrakeHeld
          ? 'AIR-BRAKE CARVE'
          : this.airSpeed > SELF_POWERED_MAX_SPEED + 4
            ? 'SUPERSONIC GLIDE!'
            : 'WINGSUIT';
    } else {
      state.subStateLabel = '';
    }
  }
}
