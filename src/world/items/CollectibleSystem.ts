import * as THREE from 'three';
import type { SoundEngine } from '../../audio/SoundEngine';
import type { SchoolPaletteBank } from '../SchoolPalettes';
import { SCHOOL_DEFINITIONS } from '../SchoolPalettes';
import type { SchoolId } from '../WorldTypes';

export interface SealSpec {
  readonly id: string;
  readonly title: string;
  readonly school: SchoolId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface LiveMote {
  readonly position: THREE.Vector3;
  readonly color: THREE.Color;
  collected: boolean;
}

interface LiveSeal {
  readonly spec: SealSpec;
  readonly group: THREE.Group;
  readonly ringOuter: THREE.Mesh;
  readonly ringInner: THREE.Mesh;
  readonly core: THREE.Mesh;
  readonly beacon: THREE.Mesh;
  collected: boolean;
}

const MOTE_PICKUP_RADIUS_SQ = 3.8 * 3.8;
const SEAL_PICKUP_RADIUS_SQ = 4.4 * 4.4;
const STORAGE_KEY = 'falcon_conservatory_seals_v1';

const _dummy = new THREE.Object3D();

/**
 * High-performance Collectible Manager for the 5 km Arcana Conservatory:
 * - **Arcane Flow Motes (~360+):** Rendered in ONE single `THREE.InstancedMesh` draw call!
 *   Strung along swing arcs, ski valleys, parkour lines, and shockwave trajectories.
 * - **37 Conservatory Seals:** Large rotating dual-gimbal astrolabe crests with vertical
 *   beacon beams rewarding landmark mastery across all 12 Forest pockets & 12 Castle wings.
 */
export class CollectibleSystem {
  private readonly scene: THREE.Scene;
  private readonly palettes: SchoolPaletteBank;
  private readonly motes: LiveMote[] = [];
  private readonly seals: LiveSeal[] = [];
  private moteInstanced: THREE.InstancedMesh | null = null;

  private collectedMotes = 0;
  private collectedSeals = 0;
  private moteCombo = 0;
  private moteComboTimer = 0;
  private clock = 0;
  private readonly savedSealIds = new Set<string>();

  public latestBannerEvent = '';
  private bannerEventTimer = 0;

  constructor(scene: THREE.Scene, palettes: SchoolPaletteBank) {
    this.scene = scene;
    this.palettes = palettes;
    this.loadSavedSeals();
  }

  public addMote(school: SchoolId, x: number, y: number, z: number): void {
    const def = SCHOOL_DEFINITIONS[school];
    this.motes.push({
      position: new THREE.Vector3(x, y, z),
      color: new THREE.Color(def.glowHex),
      collected: false,
    });
  }

  /** Places `count` musical Flow Motes smoothly interpolated along a 3D polyline/spline! */
  public addMoteChain(
    school: SchoolId,
    waypoints: readonly THREE.Vector3[],
    count: number,
  ): void {
    if (waypoints.length < 2 || count <= 0) return;
    const curve = new THREE.CatmullRomCurve3(waypoints.map((p) => p.clone()));
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const pt = curve.getPointAt(t);
      this.addMote(school, pt.x, pt.y, pt.z);
    }
  }

  /** Places a parabolic ballistic arc of Flow Motes between `start` and `end` peaking `+arcLift` higher! */
  public addMoteArc(
    school: SchoolId,
    start: THREE.Vector3,
    end: THREE.Vector3,
    arcLift: number,
    count: number,
  ): void {
    const mid = start.clone().lerp(end, 0.5);
    mid.y = Math.max(start.y, end.y) + arcLift;
    this.addMoteChain(school, [start, mid, end], count);
  }

  public addSeal(spec: SealSpec): void {
    const mats = this.palettes.get(spec.school);
    const group = new THREE.Group();
    group.position.set(spec.x, spec.y, spec.z);

    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.45, 0.13, 8, 24),
      mats.accent,
    );
    const ringInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.02, 0.1, 8, 20),
      mats.glow,
    );
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.62, 0),
      mats.glow,
    );
    const beaconMat = new THREE.MeshBasicMaterial({
      color: SCHOOL_DEFINITIONS[spec.school].glowHex,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.75, 26, 10, 1, true),
      beaconMat,
    );
    beacon.position.y = 12;

    group.add(ringOuter, ringInner, core, beacon);
    this.scene.add(group);

    const alreadyCollected = this.savedSealIds.has(spec.id);
    if (alreadyCollected) {
      this.collectedSeals++;
      beacon.visible = false;
      group.scale.setScalar(0.45);
    }

    this.seals.push({
      spec,
      group,
      ringOuter,
      ringInner,
      core,
      beacon,
      collected: alreadyCollected,
    });
  }

  /** Builds the single GPU `InstancedMesh` once all regional Mote chains are registered. */
  public finalizeBuild(): void {
    if (this.motes.length === 0) return;
    const geo = new THREE.OctahedronGeometry(0.58, 0);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.moteInstanced = new THREE.InstancedMesh(geo, mat, this.motes.length);
    this.moteInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.moteInstanced.frustumCulled = false;

    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      _dummy.position.copy(m.position);
      _dummy.rotation.set(0, i * 0.5, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      this.moteInstanced.setMatrixAt(i, _dummy.matrix);
      this.moteInstanced.setColorAt(i, m.color);
    }
    this.moteInstanced.instanceMatrix.needsUpdate = true;
    if (this.moteInstanced.instanceColor) {
      this.moteInstanced.instanceColor.needsUpdate = true;
    }
    this.scene.add(this.moteInstanced);
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    onBurst?: (pos: THREE.Vector3, colorHex: string, scale: number) => void,
    audio?: SoundEngine,
  ): void {
    this.clock += dt;
    this.moteComboTimer = Math.max(0, this.moteComboTimer - dt);
    if (this.moteComboTimer <= 0) this.moteCombo = 0;

    if (this.bannerEventTimer > 0) {
      this.bannerEventTimer -= dt;
      if (this.bannerEventTimer <= 0) {
        this.latestBannerEvent = '';
      }
    }

    // 1. Update & pickup check Arcane Flow Motes (only animate matrices within 220m of player!)
    if (this.moteInstanced) {
      let matrixDirty = false;
      for (let i = 0; i < this.motes.length; i++) {
        const m = this.motes[i];
        if (m.collected) continue;

        const dx = playerPos.x - m.position.x;
        const dy = playerPos.y - m.position.y;
        const dz = playerPos.z - m.position.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq <= MOTE_PICKUP_RADIUS_SQ) {
          m.collected = true;
          this.collectedMotes++;
          this.moteCombo = Math.min(12, this.moteCombo + 1);
          this.moteComboTimer = 2.5;
          _dummy.position.copy(m.position);
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.moteInstanced.setMatrixAt(i, _dummy.matrix);
          matrixDirty = true;

          onBurst?.(m.position, `#${m.color.getHexString()}`, 0.9);
          audio?.playHomingBounce(this.moteCombo);
          continue;
        }

        if (distSq <= 210 * 210) {
          _dummy.position.set(
            m.position.x,
            m.position.y + Math.sin(this.clock * 3.2 + i * 0.7) * 0.28,
            m.position.z,
          );
          _dummy.rotation.set(0, this.clock * 2.4 + i * 0.4, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          this.moteInstanced.setMatrixAt(i, _dummy.matrix);
          matrixDirty = true;
        }
      }
      if (matrixDirty) {
        this.moteInstanced.instanceMatrix.needsUpdate = true;
      }
    }

    // 2. Update & pickup check 37 Conservatory Seals
    for (let i = 0; i < this.seals.length; i++) {
      const s = this.seals[i];
      const p = s.group.position;
      const dx = playerPos.x - p.x;
      const dy = playerPos.y - p.y;
      const dz = playerPos.z - p.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (!s.collected && distSq <= SEAL_PICKUP_RADIUS_SQ) {
        s.collected = true;
        this.collectedSeals++;
        s.beacon.visible = false;
        s.group.scale.setScalar(0.45);
        this.savedSealIds.add(s.spec.id);
        this.persistSeals();

        const hex = SCHOOL_DEFINITIONS[s.spec.school].glowHex;
        onBurst?.(p, hex, 2.25);
        audio?.playRailBoost(6);
        this.latestBannerEvent = `SEAL ATTUNED (${this.collectedSeals}/${this.seals.length}): ${s.spec.title.toUpperCase()}`;
        this.bannerEventTimer = 4.0;
      }

      if (distSq <= 450 * 450) {
        s.ringOuter.rotation.y = this.clock * 1.4 + i;
        s.ringOuter.rotation.x = Math.sin(this.clock * 0.9 + i) * 0.45;
        s.ringInner.rotation.x = this.clock * 2.1 + i;
        s.core.rotation.y = -this.clock * 2.6;
      }
    }
  }

  public getCollectedSeals(): number {
    return this.collectedSeals;
  }

  public getTotalSeals(): number {
    return this.seals.length;
  }

  public getCollectedMotes(): number {
    return this.collectedMotes;
  }

  public getTotalMotes(): number {
    return this.motes.length;
  }

  public getAllSeals(): ReadonlyArray<{
    readonly spec: SealSpec;
    readonly collected: boolean;
  }> {
    return this.seals;
  }

  private loadSavedSeals(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === 'string') this.savedSealIds.add(id);
        }
      }
    } catch {
      // Ignore storage errors in headless/incognito environments
    }
  }

  private persistSeals(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...this.savedSealIds]));
    } catch {
      // Ignore storage errors
    }
  }
}
