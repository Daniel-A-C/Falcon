import * as THREE from 'three';
import type { SoundEngine } from '../audio/SoundEngine';
import type { MomentumCamera } from '../camera/MomentumCamera';
import type { PlayerState } from '../movement/PlayerState';
import type { CollisionWorld } from '../physics/CollisionWorld';
import { SchoolPaletteBank } from './SchoolPalettes';
import { WorldBuilder } from './WorldBuilder';
import type { LandmarkAnchor, SchoolDecoratorFn } from './WorldTypes';
import { SCHOOL_DECORATORS } from './aesthetics';
import { buildCastleLowerStrata } from './castle/CastleLowerStrata';
import { buildCastleUpperStrata } from './castle/CastleUpperStrata';
import { INITIATION_SPAWN, buildForestBackbone } from './forest/ForestBackbone';
import { buildForestCanopyZones } from './forest/ForestCanopyZones';
import { buildForestFloorZones } from './forest/ForestFloorZones';
import { buildForestLowMidZones } from './forest/ForestLowMidZones';
import { buildForestMidTrunkZones } from './forest/ForestMidTrunkZones';
import { CollectibleSystem } from './items/CollectibleSystem';
import { CONSERVATORY_WAYSTONES } from './items/WaystoneRoster';
import { WaystoneSystem } from './items/WaystoneSystem';
import { NpcSystem, type ActiveNpcDialogue } from './npcs/NpcSystem';

export { INITIATION_SPAWN };

export interface ConservatoryFrameState {
  readonly dialogue: ActiveNpcDialogue | null;
  readonly sealsCollected: number;
  readonly sealsTotal: number;
  readonly motesCollected: number;
  readonly motesTotal: number;
  readonly landmarkLabel: string;
  readonly sealToast: string;
}

/**
 * Top-level orchestrator for the high-density Arcana Conservatory:
 * - Builds continuous sculpted multi-biome valley terrain (zero flat y=0 planes),
 *   62 Titan & Elder Redwoods, 12 physics-calibrated Forest School courses,
 *   4 dense Cross-Valley Bridge courses, and the contiguous Grand Castle Citadel (+460m Apex).
 * - Compiles static blocks/slabs/columns into GPU `InstancedMesh` batches (< 140 draw calls).
 * - Snaps all 37 Pill-NPCs and 17 Fast-Travel Waystones onto exact `CollisionWorld` surfaces.
 */
export class ConservatoryWorld {
  public readonly palettes: SchoolPaletteBank;
  public readonly builder: WorldBuilder;
  public readonly collectibles: CollectibleSystem;
  public readonly npcs: NpcSystem;
  public readonly waystones: WaystoneSystem;

  constructor(scene: THREE.Scene, world: CollisionWorld) {
    this.palettes = new SchoolPaletteBank();
    this.builder = new WorldBuilder(scene, world, this.palettes);
    this.collectibles = new CollectibleSystem(scene, this.palettes);

    // 1. Build Giant Forest (Sculpted Terrain + 62 Redwoods + 12 Dense School Courses + 4 Bridges)
    buildForestBackbone(this.builder, this.collectibles);
    buildForestFloorZones(this.builder, this.collectibles);
    buildForestLowMidZones(this.builder, this.collectibles);
    buildForestMidTrunkZones(this.builder, this.collectibles);
    buildForestCanopyZones(this.builder, this.collectibles);

    // 2. Build Grand Castle Dense Vertical Metropolis (-38m .. +460m)
    buildCastleLowerStrata(this.builder, this.collectibles);
    buildCastleUpperStrata(this.builder, this.collectibles);

    // 3. Compile GPU InstancedMesh Static Batches & Flow Motes
    this.builder.finalizeStaticBatches();
    this.collectibles.finalizeBuild();

    // 4. Spawn & terrain-snap all 37 Pill-NPCs and 17 Fast-Travel Waystones!
    this.npcs = new NpcSystem(scene, this.palettes);
    this.npcs.snapToTerrain(world);

    this.waystones = new WaystoneSystem(scene, this.palettes, CONSERVATORY_WAYSTONES);
    this.waystones.snapToTerrain(world);

    // 5. Apply any registered Wave 2 ([Codex 3D]) School Aesthetic Decorators
    if (SCHOOL_DECORATORS.length > 0) {
      this.applyDecorators(SCHOOL_DECORATORS);
    }
  }

  public getAnchors(): readonly LandmarkAnchor[] {
    return this.builder.getAnchors();
  }

  /** Hook for Wave 2 (`[Codex 3D]`) decorator modules (`src/world/aesthetics/*Art.ts`). */
  public applyDecorators(decorators: readonly SchoolDecoratorFn[]): void {
    const anchors = this.builder.getAnchors();
    for (const decorate of decorators) {
      decorate(anchors, this.builder.scene);
    }
    // Automatically attach any batched anchor visualGroups that Wave 2 decorators populated!
    for (let i = 0; i < anchors.length; i++) {
      const vg = anchors[i].visualGroup;
      if (vg.children.length > 0 && !vg.parent) {
        this.builder.scene.add(vg);
      }
    }
  }

  public update(
    simDt: number,
    state: PlayerState,
    camera: MomentumCamera,
    onBurst?: (pos: THREE.Vector3, colorHex: string, scale: number) => void,
    audio?: SoundEngine,
  ): ConservatoryFrameState {
    const orbs = this.builder.getDynamicOrbs();
    for (let i = 0; i < orbs.length; i++) {
      orbs[i].mesh.position.copy(orbs[i].target.position);
      orbs[i].mesh.rotation.y += simDt * 2.2;
    }

    this.collectibles.update(simDt, state.position, onBurst, audio);
    const landmarkLabel = this.waystones.update(simDt, state, camera, audio);
    const dialogue = this.npcs.update(
      simDt,
      state.position,
      this.collectibles.getCollectedSeals(),
      this.collectibles.getTotalSeals(),
      audio,
    );

    return {
      dialogue,
      sealsCollected: this.collectibles.getCollectedSeals(),
      sealsTotal: this.collectibles.getTotalSeals(),
      motesCollected: this.collectibles.getCollectedMotes(),
      motesTotal: this.collectibles.getTotalMotes(),
      landmarkLabel,
      sealToast: this.collectibles.latestBannerEvent,
    };
  }

  public dispose(): void {
    this.waystones.dispose();
  }
}
