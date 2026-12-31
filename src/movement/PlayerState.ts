import * as THREE from 'three';

/**
 * Persistent player physics state shared across ALL 12 movement modes.
 * Switching modes preserves 100% of velocity AND any active global gravity shift.
 */
export class PlayerState {
  public readonly radius = 0.42;
  public readonly halfHeight = 0.48;

  public readonly position = new THREE.Vector3();
  public readonly prevPosition = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public facingYaw = 0;

  // Persistent global gravity state (survives across all mode switches!)
  public readonly gravityDir = new THREE.Vector3(0, -1, 0);
  public gravityStrength = 28;
  /** 1 = normal gravity, 0 = Zero-G float. */
  public gravityScale = 1;

  // Latest collision contacts
  public grounded = false;
  public readonly groundNormal = new THREE.Vector3(0, 1, 0);
  public wallHit = false;
  public readonly wallNormal = new THREE.Vector3();
  public ceilingHit = false;

  // Universal platformer/movement feel timers
  public coyoteTimer = 0;
  public jumpBufferTimer = 0;

  // Lightweight procedural visual pose hooks (driven by active mode, read by SceneShell)
  public visualLean = 0;
  public visualCrouch = 0;
  public pushKickPulse = 0;
  public isSkiing = false;
  public wingsOpen = false;
  public chuteOpen = false;
  public flightPitch = 0;
  /** Optional HUD sub-state label (e.g., "SKI · FRICTIONLESS" vs "SKATE · CARVE"). */
  public subStateLabel = '';

  // Dual independent hand tether visual state (rendered by SceneShell)
  public tetherActive = false;
  public readonly tetherAnchor = new THREE.Vector3();
  public tetherColor = '#ef4444';

  public leftTetherActive = false;
  public readonly leftTetherAnchor = new THREE.Vector3();
  public leftTetherColor = '#ef4444';

  public grappleTargetInRange = false;

  // Sonic Homing Attack lock-on target (rendered as glowing Indigo Reticle by SceneShell)
  public homingTargetActive = false;
  public readonly homingTargetPos = new THREE.Vector3();

  // One-shot burst explosion VFX request (consumed & cleared by SceneShell each frame)
  public burstPending = false;
  public readonly burstPos = new THREE.Vector3();
  public burstColor = '#a5b4fc';
  public burstScale = 1.0;

  constructor(spawn: THREE.Vector3) {
    this.reset(spawn);
  }

  public get speed(): number {
    return this.velocity.length();
  }

  public get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  public reset(spawn: THREE.Vector3): void {
    this.position.copy(spawn);
    this.prevPosition.copy(spawn);
    this.velocity.set(0, 0, 0);
    this.facingYaw = 0;
    this.gravityDir.set(0, -1, 0);
    this.gravityStrength = 28;
    this.gravityScale = 1;
    this.grounded = false;
    this.groundNormal.set(0, 1, 0);
    this.wallHit = false;
    this.wallNormal.set(0, 0, 0);
    this.ceilingHit = false;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.visualLean = 0;
    this.visualCrouch = 0;
    this.pushKickPulse = 0;
    this.isSkiing = false;
    this.wingsOpen = false;
    this.chuteOpen = false;
    this.flightPitch = 0;
    this.subStateLabel = '';
    this.tetherActive = false;
    this.homingTargetActive = false;
    this.homingTargetPos.set(0, 0, 0);
    this.burstPending = false;
    this.tetherAnchor.set(0, 0, 0);
    this.leftTetherActive = false;
    this.leftTetherAnchor.set(0, 0, 0);
    this.grappleTargetInRange = false;
  }
}
