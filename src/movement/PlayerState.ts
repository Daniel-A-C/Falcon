import * as THREE from 'three';

export interface ProjectileVisualSlot {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly normal: THREE.Vector3;
  color: string;
  scale: number;
  pulse: number;
  stuck: boolean;
}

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

  // Mode-requested time scale (e.g., Daud mid-air Blink aim slow-mo = 0.18x)
  public modeTimeScale = 1.0;

  // Blink Mode 3D aiming marker, Phase-2 Launch Arrow & Warp Anchor beacon (rendered by SceneShell)
  public blinkMarkerActive = false;
  public readonly blinkMarkerPos = new THREE.Vector3();
  public blinkMarkerIsPrecision = false;
  public blinkMarkerLedgeSnap = false;
  public blinkVectorAimActive = false;
  public readonly blinkLaunchDir = new THREE.Vector3(0, 0, -1);

  public warpAnchorActive = false;
  public readonly warpAnchorPos = new THREE.Vector3();

  // Gravity Shift Mode 3D aim arrow (rendered by SceneShell)
  public gravityAimActive = false;
  public readonly gravityAimDir = new THREE.Vector3(0, -1, 0);

  // Modes 8-12 procedural visual hooks (Batmobile, Multi-Orb Shockwave, Jet-Boost, Phase-Swim)
  public kartActive = false;
  public kartDriftTier = 0; // 0..3
  public kartPitch = 0;
  public kartRoll = 0;
  public kartBattleMode = false;
  public kartShuntDir = 0; // -1 left, 0 none, +1 right
  public jetThrusting = false;
  public burrowing = false;
  public readonly swimNormal = new THREE.Vector3(0, 1, 0);
  public projectileActive = false;
  public readonly projectilePos = new THREE.Vector3();
  public projectileColor = '#eab308';
  public readonly projectiles: readonly ProjectileVisualSlot[] = Array.from(
    { length: 4 },
    () => ({
      active: false,
      position: new THREE.Vector3(),
      normal: new THREE.Vector3(0, 1, 0),
      color: '#eab308',
      scale: 1,
      pulse: 0,
      stuck: false,
    }),
  );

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
    this.modeTimeScale = 1.0;
    this.blinkMarkerActive = false;
    this.blinkMarkerPos.set(0, 0, 0);
    this.blinkMarkerIsPrecision = false;
    this.blinkMarkerLedgeSnap = false;
    this.blinkVectorAimActive = false;
    this.blinkLaunchDir.set(0, 0, -1);
    this.warpAnchorActive = false;
    this.warpAnchorPos.set(0, 0, 0);
    this.gravityAimActive = false;
    this.gravityAimDir.set(0, -1, 0);
    this.kartActive = false;
    this.kartDriftTier = 0;
    this.kartPitch = 0;
    this.kartRoll = 0;
    this.kartBattleMode = false;
    this.kartShuntDir = 0;
    this.jetThrusting = false;
    this.burrowing = false;
    this.swimNormal.set(0, 1, 0);
    this.projectileActive = false;
    this.projectilePos.set(0, 0, 0);
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      p.active = false;
      p.position.set(0, 0, 0);
      p.normal.set(0, 1, 0);
      p.scale = 1;
      p.pulse = 0;
      p.stuck = false;
    }
    this.tetherAnchor.set(0, 0, 0);
    this.leftTetherActive = false;
    this.leftTetherAnchor.set(0, 0, 0);
    this.grappleTargetInRange = false;
  }
}
