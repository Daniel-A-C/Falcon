import * as THREE from 'three';
import type { InputSnapshot } from '../input/InputState';
import { ColliderFlags, createRaycastHit } from '../physics/Collider';
import type { CollisionWorld } from '../physics/CollisionWorld';

export interface MomentumCameraConfig {
  baseDistance?: number;
  maxSpeedExtraDistance?: number;
  pivotHeight?: number;
  baseFov?: number;
  maxFov?: number;
  maxSpeedForFov?: number;
  stickYawSpeed?: number;
  stickPitchSpeed?: number;
  minPitch?: number;
  maxPitch?: number;
  collisionPadding?: number;
}

export interface CameraTargetState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  facingYaw: number;
  /** Optional banking input [-1..1] from carving or swinging laterally. */
  bankFactor?: number;
  /** Optional persistent global gravity direction & scale for full world-tilted camera orientation. */
  gravityDir?: THREE.Vector3;
  gravityScale?: number;
}

/**
 * Third-person momentum camera designed for high-speed swinging & skating:
 * - Responsive orbit via Pointer Lock mouse OR Switch Pro right stick
 * - Spring-damped focus tracking with velocity look-ahead
 * - Speed-driven dynamic FOV + subtle lateral roll banking
 * - Instant raycast wall/ground collision pull-in with smooth ease-out
 */
export class MomentumCamera {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly baseDistance: number;
  private readonly maxSpeedExtraDistance: number;
  private readonly pivotHeight: number;
  private readonly baseFov: number;
  private readonly maxFov: number;
  private readonly maxSpeedForFov: number;
  private readonly stickYawSpeed: number;
  private readonly stickPitchSpeed: number;
  private readonly minPitch: number;
  private readonly maxPitch: number;
  private readonly collisionPadding: number;

  public yaw = 0;
  public pitch = 0.24;

  private currentDistance: number;
  private currentFov: number;
  private currentRoll = 0;
  private zoomKick = 0;
  private quickTurnRemaining = 0;
  private initialized = false;

  private readonly focusPos = new THREE.Vector3();
  private readonly desiredFocus = new THREE.Vector3();
  private readonly lookAhead = new THREE.Vector3();
  private readonly camOffsetDir = new THREE.Vector3();
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly rayHit = createRaycastHit();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private readonly desiredUp = new THREE.Vector3(0, 1, 0);
  private readonly gravityQuat = new THREE.Quaternion();
  private readonly targetGravityQuat = new THREE.Quaternion();
  private readonly forwardTmp = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    config: MomentumCameraConfig = {},
  ) {
    this.camera = camera;
    this.baseDistance = config.baseDistance ?? 8.0;
    this.maxSpeedExtraDistance = config.maxSpeedExtraDistance ?? 1.8;
    this.pivotHeight = config.pivotHeight ?? 1.6;
    this.baseFov = config.baseFov ?? 65;
    this.maxFov = config.maxFov ?? 84;
    this.maxSpeedForFov = config.maxSpeedForFov ?? 52;
    this.stickYawSpeed = config.stickYawSpeed ?? 2.4;
    this.stickPitchSpeed = config.stickPitchSpeed ?? 1.8;
    this.minPitch = config.minPitch ?? -1.15;
    this.maxPitch = config.maxPitch ?? 1.25;
    this.collisionPadding = config.collisionPadding ?? 0.45;

    this.currentDistance = this.baseDistance;
    this.currentFov = this.baseFov;
  }

  /** Horizontal camera forward direction on the XZ plane (unit vector). */
  public getForwardXZ(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  /** Horizontal camera right direction on the XZ plane (unit vector). */
  public getRightXZ(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  /** Camera forward direction projected into the current tilted gravity plane. */
  public getForwardInGravityPlane(out: THREE.Vector3): THREE.Vector3 {
    return out
      .set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
      .applyQuaternion(this.gravityQuat)
      .normalize();
  }

  /** Camera right direction projected into the current tilted gravity plane. */
  public getRightInGravityPlane(out: THREE.Vector3): THREE.Vector3 {
    return out
      .set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
      .applyQuaternion(this.gravityQuat)
      .normalize();
  }

  /** Exact 3D world-space direction the camera is currently looking (respects tilted gravity!). */
  public getAimDirection3D(out: THREE.Vector3): THREE.Vector3 {
    const cosPitch = Math.cos(this.pitch);
    return out
      .set(
        -Math.sin(this.yaw) * cosPitch,
        -Math.sin(this.pitch),
        -Math.cos(this.yaw) * cosPitch,
      )
      .applyQuaternion(this.gravityQuat)
      .normalize();
  }

  /** Triggers a snappy kinetic FOV + zoom kick on launches, zips, and wall-kicks. */
  public addZoomKick(intensity = 1.0): void {
    this.zoomKick = Math.min(1.6, Math.max(this.zoomKick, intensity));
  }

  /** Smoothly tilts camera pitch toward `targetPitch` (e.g., looking down during L3 Dive-Bomb). */
  public nudgePitch(targetPitch: number, rate: number, dt: number): void {
    const clamped = Math.max(this.minPitch, Math.min(this.maxPitch, targetPitch));
    this.pitch += (clamped - this.pitch) * expDecay(rate, dt);
  }

  /** Smoothly follows `targetYaw` (e.g., gentle camera follow during high-speed wingsuit banks). */
  public nudgeYaw(targetYaw: number, rate: number, dt: number): void {
    const diff = normalizeAngle(targetYaw - this.yaw);
    this.yaw += diff * expDecay(rate, dt);
  }

  /** Triggers a snappy Mirror's Edge 180-degree camera whip-pan (~0.14s). */
  public triggerQuickTurn(): void {
    this.quickTurnRemaining += Math.PI;
  }

  public getZoomKick(): number {
    return this.zoomKick;
  }

  /** Reset camera behind the given yaw angle. */
  public snapBehind(targetPos: THREE.Vector3, facingYaw = 0): void {
    this.yaw = facingYaw;
    this.pitch = 0.24;
    this.focusPos.set(targetPos.x, targetPos.y + this.pivotHeight, targetPos.z);
    this.currentDistance = this.baseDistance;
    this.currentFov = this.baseFov;
    this.currentRoll = 0;
    this.zoomKick = 0;
    this.quickTurnRemaining = 0;
    this.initialized = true;
  }

  public update(
    dt: number,
    input: Readonly<InputSnapshot>,
    target: Readonly<CameraTargetState>,
    world: CollisionWorld,
  ): void {
    if (!this.initialized) {
      this.snapBehind(target.position, target.facingYaw);
    }

    // 1. Orbit input (mouse delta vs right stick rate) + 180-deg Quick-Turn whip-pan
    if (this.quickTurnRemaining > 0.001) {
      const step = Math.min(this.quickTurnRemaining, (Math.PI / 0.14) * dt);
      this.yaw += step;
      this.quickTurnRemaining -= step;
    }

    if (input.lookIsDelta) {
      this.yaw -= input.lookX;
      this.pitch -= input.lookY;
    } else {
      this.yaw -= input.lookX * this.stickYawSpeed * dt;
      this.pitch -= input.lookY * this.stickPitchSpeed * dt;
    }

    // Recenter smoothly behind velocity/facing when requested
    if (input.actions.recenter.pressed) {
      const horizSpeedSq =
        target.velocity.x * target.velocity.x +
        target.velocity.z * target.velocity.z;
      const desiredYaw =
        horizSpeedSq > 1.0
          ? Math.atan2(-target.velocity.x, -target.velocity.z)
          : target.facingYaw;
      const diff = normalizeAngle(desiredYaw - this.yaw);
      this.yaw += diff * expDecay(10, dt);
      this.pitch += (0.24 - this.pitch) * expDecay(8, dt);
    }

    this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch));

    // 2. Direct pivot tracking (crisp, zero swoop below 18 m/s; kinetic FOV & zoom kick above!)
    const speed = target.velocity.length();
    // Only engage dynamic FOV/distance above 18 m/s (~65 km/h) so normal movement stays rock-solid
    const highSpeedRatio = Math.min(1, Math.max(0, (speed - 18) / (this.maxSpeedForFov - 18)));
    this.zoomKick *= Math.exp(-7.5 * dt);
    if (this.zoomKick < 0.005) this.zoomKick = 0;

    this.lookAhead.set(0, 0, 0);

    // 2b. Smoothly slerp world-tilted gravity frame so horizontal/inverted gravity rotates the entire world!
    const gScale = target.gravityScale ?? 1;
    if (target.gravityDir && gScale > 0.05) {
      this.desiredUp.copy(target.gravityDir).negate().normalize();
      if (this.desiredUp.y < -0.999) {
        this.targetGravityQuat.setFromAxisAngle(
          this.forwardTmp.set(1, 0, 0),
          Math.PI,
        );
      } else {
        this.targetGravityQuat.setFromUnitVectors(
          this.upAxis.set(0, 1, 0),
          this.desiredUp,
        );
      }
      this.gravityQuat.slerp(this.targetGravityQuat, expDecay(6.5, dt));
      this.worldUp.set(0, 1, 0).applyQuaternion(this.gravityQuat).normalize();
    }

    this.desiredFocus
      .copy(target.position)
      .addScaledVector(this.worldUp, this.pivotHeight);
    this.focusPos.copy(this.desiredFocus);

    // 3. Desired orbit arm direction (from focus outward to camera, rotated into gravity frame!)
    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    this.camOffsetDir
      .set(
        Math.sin(this.yaw) * cosPitch,
        sinPitch,
        Math.cos(this.yaw) * cosPitch,
      )
      .applyQuaternion(this.gravityQuat)
      .normalize();

    const targetDistance =
      this.baseDistance +
      highSpeedRatio * this.maxSpeedExtraDistance +
      this.zoomKick * 1.15;

    // 4. World collision avoidance (instant pull-in, smooth ease-out)
    let allowedDistance = targetDistance;
    const hit = world.raycast(
      this.focusPos,
      this.camOffsetDir,
      targetDistance + this.collisionPadding,
      this.rayHit,
      ColliderFlags.SOLID,
      ColliderFlags.CAMERA_IGNORE,
    );

    if (hit) {
      allowedDistance = Math.max(1.2, this.rayHit.distance - this.collisionPadding);
    }

    if (allowedDistance < this.currentDistance) {
      this.currentDistance = allowedDistance;
    } else {
      this.currentDistance +=
        (allowedDistance - this.currentDistance) * expDecay(8, dt);
    }

    // 5. Apply position + lookAt + banking roll
    this.desiredCamPos
      .copy(this.focusPos)
      .addScaledVector(this.camOffsetDir, this.currentDistance);

    // Never dip below ground plane y=0.35 when gravity is roughly standard
    if (this.worldUp.y > 0.5 && this.desiredCamPos.y < -119.5) {
      this.desiredCamPos.y = -119.5;
    }

    this.camera.position.copy(this.desiredCamPos);

    const targetRoll = (target.bankFactor ?? 0) * -0.095;
    this.currentRoll += (targetRoll - this.currentRoll) * expDecay(10, dt);
    this.upAxis.copy(this.worldUp);
    if (Math.abs(this.currentRoll) > 0.0005) {
      this.forwardTmp
        .subVectors(this.focusPos, this.camera.position)
        .normalize();
      this.upAxis.applyAxisAngle(this.forwardTmp, this.currentRoll);
    }
    this.camera.up.copy(this.upAxis);
    this.camera.lookAt(this.focusPos);

    // 6. Dynamic speed-based FOV + snappy impulse zoom kick
    const targetFov =
      this.baseFov +
      highSpeedRatio * (this.maxFov - this.baseFov) +
      this.zoomKick * 5.8;
    this.currentFov += (targetFov - this.currentFov) * expDecay(10, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.02) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Phase-locks the camera to the interpolated render position inside `onRender(alpha)`
   * so 120Hz/144Hz displays have zero back-and-forth jitter against the 60Hz sim.
   */
  public syncRenderPosition(renderPos: THREE.Vector3): void {
    if (!this.initialized) return;
    this.focusPos
      .copy(renderPos)
      .addScaledVector(this.worldUp, this.pivotHeight);
    this.desiredCamPos
      .copy(this.focusPos)
      .addScaledVector(this.camOffsetDir, this.currentDistance);
    if (this.worldUp.y > 0.5 && this.desiredCamPos.y < -119.5) {
      this.desiredCamPos.y = -119.5;
    }
    this.camera.position.copy(this.desiredCamPos);
    this.camera.up.copy(this.upAxis);
    this.camera.lookAt(this.focusPos);
  }
}

function expDecay(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
