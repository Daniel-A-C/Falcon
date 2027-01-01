import * as THREE from 'three';
import type { SoundEngine } from '../../audio/SoundEngine';
import type { MomentumCamera } from '../../camera/MomentumCamera';
import type { PlayerState } from '../../movement/PlayerState';
import { ColliderFlags, createRaycastHit } from '../../physics/Collider';
import type { CollisionWorld } from '../../physics/CollisionWorld';
import { SCHOOL_DEFINITIONS, type SchoolPaletteBank } from '../SchoolPalettes';
import type { SchoolId } from '../WorldTypes';

export interface WaystoneSpec {
  readonly id: string;
  readonly name: string;
  readonly school: SchoolId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facingYaw: number;
}

interface LiveWaystone {
  readonly spec: WaystoneSpec;
  readonly group: THREE.Group;
  readonly crystal: THREE.Mesh;
  readonly ring: THREE.Mesh;
  attuned: boolean;
}

const _orig = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _hit = createRaycastHit();

/**
 * 17 Conservatory Attunement Waystones (Initiation Overlook + 12 Forest Landmarks + 4 Castle Strata).
 * - Automatically attunes when passing within `9m`.
 * - Players can press `[` or `]` at any time to cycle-warp cleanly across all 17 landmarks
 *   in the 5 km valley without losing flow!
 */
export class WaystoneSystem {
  private readonly stones: LiveWaystone[] = [];
  private activeIdx = 0;
  private clock = 0;
  private nearbyStone: LiveWaystone | null = null;

  constructor(
    scene: THREE.Scene,
    palettes: SchoolPaletteBank,
    specs: readonly WaystoneSpec[],
  ) {
    const plinthGeo = new THREE.CylinderGeometry(2.2, 2.6, 0.45, 16);
    const ringGeo = new THREE.TorusGeometry(1.9, 0.1, 6, 24);
    const crystalGeo = new THREE.OctahedronGeometry(0.68, 0);

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const mats = palettes.get(spec.school);
      const group = new THREE.Group();
      group.position.set(spec.x, spec.y, spec.z);

      const plinth = new THREE.Mesh(plinthGeo, mats.secondary);
      plinth.position.y = 0.22;
      plinth.receiveShadow = true;
      group.add(plinth);

      const ring = new THREE.Mesh(ringGeo, mats.glow);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.52;
      group.add(ring);

      const crystal = new THREE.Mesh(crystalGeo, mats.glow);
      crystal.scale.set(0.75, 1.55, 0.75);
      crystal.position.y = 2.4;
      group.add(crystal);

      scene.add(group);
      this.stones.push({
        spec,
        group,
        crystal,
        ring,
        attuned: i === 0,
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown);
    }
  }

  private pendingWarpDelta = 0;

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (e.code === 'BracketRight') {
      this.pendingWarpDelta = 1;
    } else if (e.code === 'BracketLeft') {
      this.pendingWarpDelta = -1;
    }
  };

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
    }
  }

  public snapToTerrain(world: CollisionWorld): void {
    for (let i = 0; i < this.stones.length; i++) {
      const s = this.stones[i];
      _orig.set(s.spec.x, s.spec.y + 28, s.spec.z);
      if (world.raycast(_orig, _down, 92, _hit, ColliderFlags.SOLID)) {
        if (_hit.normal.y > 0.5) {
          s.group.position.y = _hit.point.y;
        }
      }
    }
  }

  public getWaystones(): ReadonlyArray<{
    readonly spec: WaystoneSpec;
    readonly position: THREE.Vector3;
  }> {
    return this.stones.map((s) => ({
      spec: s.spec,
      position: s.group.position,
    }));
  }

  public warpToIndex(
    idx: number,
    state: PlayerState,
    camera: MomentumCamera,
    audio?: SoundEngine,
  ): WaystoneSpec | null {
    if (this.stones.length === 0) return null;
    const wrapped = ((idx % this.stones.length) + this.stones.length) % this.stones.length;
    this.activeIdx = wrapped;
    const target = this.stones[wrapped];
    target.attuned = true;

    const p = target.group.position;
    state.position.set(p.x, p.y + state.halfHeight + state.radius + 1.1, p.z);
    state.prevPosition.copy(state.position);
    state.velocity.set(0, 0, 0);
    state.gravityDir.set(0, -1, 0);
    state.gravityScale = 1;
    state.facingYaw = target.spec.facingYaw;
    camera.snapBehind(state.position, target.spec.facingYaw);

    state.burstPending = true;
    state.burstPos.copy(state.position);
    state.burstColor = SCHOOL_DEFINITIONS[target.spec.school].glowHex;
    state.burstScale = 1.65;
    audio?.playWarpRecall();
    return target.spec;
  }

  public update(
    dt: number,
    state: PlayerState,
    camera: MomentumCamera,
    audio?: SoundEngine,
  ): string {
    this.clock += dt;

    if (this.pendingWarpDelta !== 0) {
      const delta = this.pendingWarpDelta;
      this.pendingWarpDelta = 0;
      const dest = this.warpToIndex(this.activeIdx + delta, state, camera, audio);
      if (dest) {
        return `WARP: ${dest.name.toUpperCase()}`;
      }
    }

    let nearest: LiveWaystone | null = null;
    let bestSq = 9.5 * 9.5;
    let regionLabel = state.position.z < -200 ? 'THE GRAND CASTLE' : 'THE GIANT FOREST';
    let closestLandmarkSq = Infinity;

    for (let i = 0; i < this.stones.length; i++) {
      const s = this.stones[i];
      const p = s.group.position;
      const dx = state.position.x - p.x;
      const dy = state.position.y - p.y;
      const dz = state.position.z - p.z;
      const dSq = dx * dx + dy * dy + dz * dz;

      if (dSq < closestLandmarkSq) {
        closestLandmarkSq = dSq;
        regionLabel = s.spec.name;
      }

      if (dSq < bestSq) {
        bestSq = dSq;
        nearest = s;
      }

      if (dSq < 280 * 280) {
        s.crystal.rotation.y = this.clock * 1.8 + i;
        s.crystal.position.y = 2.4 + Math.sin(this.clock * 2.5 + i) * 0.24;
        s.ring.rotation.z = this.clock * 0.8;
      }
    }

    if (nearest && !nearest.attuned) {
      nearest.attuned = true;
      this.activeIdx = this.stones.indexOf(nearest);
      audio?.playWarpDrop();
    }
    this.nearbyStone = nearest;

    if (this.nearbyStone) {
      return `${this.nearbyStone.spec.name.toUpperCase()} · [ / ] WARP`;
    }
    return regionLabel.toUpperCase();
  }
}
