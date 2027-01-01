import * as THREE from 'three';
import type { ModeId } from '../movement/MovementMode';

/**
 * The 12 Schools of Locomotion Magic in the Arcana Conservatory,
 * plus `'conservatory'` for shared ancient redwood bark & base castle masonry.
 */
export type SchoolId =
  | 'arachnomancy'
  | 'kinesis'
  | 'aeromancy'
  | 'cryo-hydro'
  | 'geomancy'
  | 'alchemy'
  | 'pyro-acoustics'
  | 'astrolabe'
  | 'chrono-spatial'
  | 'momentum-orb'
  | 'mechanomancy'
  | 'astrosophy'
  | 'conservatory';

export type WorldRegion = 'forest' | 'bridge' | 'castle';

export type SurfaceRole = 'primary' | 'secondary' | 'accent' | 'glow' | 'glass';

export type AnchorKind =
  | 'redwood-trunk'
  | 'canopy-bough'
  | 'platform'
  | 'monolith-slab'
  | 'ramp'
  | 'curved-slope'
  | 'arch-hoop'
  | 'hollow-tunnel'
  | 'castle-hall'
  | 'tower-spire'
  | 'bridge-span'
  | 'altar-pad'
  | 'blend-corridor';

export interface SchoolDefinition {
  readonly id: SchoolId;
  readonly number: number;
  readonly name: string;
  readonly modeId: ModeId | null;
  readonly aesthetic: string;
  readonly forestLandmark: string;
  readonly castleWing: string;
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly accentHex: string;
  readonly glowHex: string;
  readonly glassHex: string;
  readonly roughness: number;
  readonly metalness: number;
}

/**
 * Semantic handle emitted by `WorldBuilder` for every landmark, wing, bridge,
 * or structure in the 5 km Conservatory.
 *
 * Wave 2 (`[Codex 3D]`) decorators iterate over `LandmarkAnchor`s matching their
 * `school` and attach/replace procedural 3D art inside `visualGroup` WITHOUT
 * touching `CollisionWorld` colliders!
 */
export interface LandmarkAnchor {
  readonly id: string;
  readonly school: SchoolId;
  readonly secondarySchool?: SchoolId;
  readonly region: WorldRegion;
  readonly kind: AnchorKind;
  readonly center: THREE.Vector3;
  readonly size: THREE.Vector3;
  readonly rotationY: number;
  readonly visualGroup: THREE.Group;
  readonly tags: readonly string[];
}

/** Contract implemented by isolated Wave 2 Codex 3D art modules (`src/world/aesthetics/*Art.ts`). */
export type SchoolDecoratorFn = (
  anchors: readonly LandmarkAnchor[],
  scene: THREE.Scene,
) => void;
