import * as THREE from 'three';
import type { SoundEngine } from '../../audio/SoundEngine';
import { ColliderFlags, createRaycastHit } from '../../physics/Collider';
import type { CollisionWorld } from '../../physics/CollisionWorld';
import { SCHOOL_DEFINITIONS, type SchoolPaletteBank } from '../SchoolPalettes';
import { CONSERVATORY_NPCS, type NpcSpec } from './ConservatoryRoster';

export interface ActiveNpcDialogue {
  readonly spec: NpcSpec;
  readonly schoolName: string;
  readonly schoolNumber: number;
  readonly accentHex: string;
  readonly text: string;
}

interface LiveNpc {
  readonly spec: NpcSpec;
  readonly anchor: THREE.Group;
  readonly bodyPivot: THREE.Group;
  baseX: number;
  baseY: number;
  baseZ: number;
  readonly phase: number;
  lastChimeAt: number;
}

const PROXIMITY_RADIUS = 12.0;
const PROXIMITY_RADIUS_SQ = PROXIMITY_RADIUS * PROXIMITY_RADIUS;
const LINGER_SECONDS = 3.2;

const _rayOrig = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _hit = createRaycastHit();

/**
 * Renders all 37 Arcana Conservatory Pill-NPCs with school-coded regalia,
 * Teacher/Student/Chancellor crowns, custom personality idles, terrain surface
 * snapping, and zero-interruption kinetic proximity dialogue detection.
 */
export class NpcSystem {
  private readonly npcs: LiveNpc[] = [];
  private clock = 0;
  private activeNpc: LiveNpc | null = null;
  private lingerTimer = 0;

  constructor(
    scene: THREE.Scene,
    palettes: SchoolPaletteBank,
    specs: readonly NpcSpec[] = CONSERVATORY_NPCS,
  ) {
    const pillGeo = new THREE.CapsuleGeometry(0.42, 0.96, 6, 12);
    const visorGeo = new THREE.BoxGeometry(0.46, 0.16, 0.22);
    const handGeo = new THREE.SphereGeometry(0.13, 8, 8);
    const crownGeo = new THREE.TorusGeometry(0.54, 0.07, 6, 18);
    const studentBadgeGeo = new THREE.OctahedronGeometry(0.2, 0);
    const visorMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#f8fafc',
      emissiveIntensity: 0.55,
    });

    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const mats = palettes.get(spec.school);
      const isTeacher = spec.role === 'teacher' || spec.role === 'chancellor';

      const anchor = new THREE.Group();
      anchor.position.set(spec.x, spec.y, spec.z);

      const bodyPivot = new THREE.Group();
      const scale = spec.role === 'chancellor' ? 1.42 : isTeacher ? 1.24 : 1.0;
      bodyPivot.scale.setScalar(scale);

      const body = new THREE.Mesh(pillGeo, mats.primary);
      body.position.y = 0.9;
      body.castShadow = true;
      bodyPivot.add(body);

      // School trim sash around waist
      const sash = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.46, 0.22, 12),
        mats.accent,
      );
      sash.position.y = 0.78;
      bodyPivot.add(sash);

      const visor = new THREE.Mesh(visorGeo, visorMat);
      visor.position.set(0, 1.22, -0.32);
      bodyPivot.add(visor);

      const handL = new THREE.Mesh(handGeo, mats.accent);
      handL.position.set(-0.5, 0.82, -0.16);
      const handR = handL.clone();
      handR.position.x = 0.5;
      bodyPivot.add(handL, handR);

      if (isTeacher) {
        // Floating glowing Teacher / Chancellor Astrolabe Halo so players spot mentors from afar!
        const crown = new THREE.Mesh(crownGeo, mats.glow);
        crown.rotation.x = Math.PI / 2;
        crown.position.y = 1.88;
        bodyPivot.add(crown);
      } else {
        // Floating Student / Rival diamond crest pip
        const pip = new THREE.Mesh(studentBadgeGeo, mats.glow);
        pip.position.y = 1.82;
        bodyPivot.add(pip);
      }

      if (spec.idle === 'inverted') {
        bodyPivot.rotation.z = Math.PI;
        bodyPivot.position.y = 1.95;
      }

      anchor.add(bodyPivot);
      scene.add(anchor);

      this.npcs.push({
        spec,
        anchor,
        bodyPivot,
        baseX: spec.x,
        baseY: spec.y,
        baseZ: spec.z,
        phase: i * 1.37,
        lastChimeAt: -99,
      });
    }
  }

  public getAllNpcs(): ReadonlyArray<{
    readonly spec: NpcSpec;
    readonly position: THREE.Vector3;
  }> {
    return this.npcs.map((n) => ({
      spec: n.spec,
      position: n.anchor.position,
    }));
  }

  /**
   * Called once after all Forest & Castle geometry is built so every grounded NPC
   * stands flush on top of curved heightfields, ramps, boughs, or castle stone!
   */
  public snapToTerrain(world: CollisionWorld): void {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.spec.snapToGround === false) continue;

      _rayOrig.set(n.baseX, n.baseY + 28.0, n.baseZ);
      if (world.raycast(_rayOrig, _down, 92.0, _hit, ColliderFlags.SOLID)) {
        if (_hit.normal.y > 0.5) {
          n.baseY = _hit.point.y;
          n.anchor.position.y = n.baseY;
        }
      }
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    collectedSeals: number,
    totalSeals: number,
    audio?: SoundEngine,
  ): ActiveNpcDialogue | null {
    this.clock += dt;
    this.lingerTimer = Math.max(0, this.lingerTimer - dt);

    let bestNpc: LiveNpc | null = null;
    let bestDistSq = PROXIMITY_RADIUS_SQ;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const dx = playerPos.x - npc.baseX;
      const dy = playerPos.y - (npc.baseY + 1.0);
      const dz = playerPos.z - npc.baseZ;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestNpc = npc;
      }

      // Only animate NPCs within 240m of player to keep CPU near zero across 37 NPCs!
      if (distSq > 240 * 240) continue;

      const t = this.clock * 3.4 + npc.phase;
      let ox = 0;
      let oy = 0;

      switch (npc.spec.idle) {
        case 'bounce':
          oy = Math.abs(Math.sin(t * 1.9)) * 0.52;
          break;
        case 'pace':
          ox = Math.sin(t * 0.75) * 1.45;
          oy = Math.abs(Math.cos(t * 1.5)) * 0.1;
          break;
        case 'hover':
          oy = 0.42 + Math.sin(t * 0.85) * 0.18;
          break;
        case 'glitch-blink': {
          // Glitch-Acolyte Ren accidentally blinks 1.1m sideways every couple seconds!
          const slot = Math.floor((this.clock + npc.phase) * 0.55) % 3;
          ox = (slot - 1) * 1.15;
          oy = 0.08;
          break;
        }
        case 'burrow-pop': {
          const wave = Math.sin(t * 0.7);
          oy = wave < -0.35 ? (wave + 0.35) * 1.3 : Math.max(0, wave * 0.22);
          break;
        }
        case 'inverted':
          oy = Math.sin(t * 0.75) * 0.22;
          break;
        default:
          oy = Math.sin(t * 0.65) * 0.06;
          break;
      }

      npc.anchor.position.set(npc.baseX + ox, npc.baseY + oy, npc.baseZ);

      // Turn smoothly toward player when within 28m!
      if (distSq < 28 * 28 && npc.spec.idle !== 'inverted') {
        const yawToPlayer = Math.atan2(-(playerPos.x - npc.anchor.position.x), -(playerPos.z - npc.anchor.position.z));
        npc.bodyPivot.rotation.y = yawToPlayer;
      } else if (npc.spec.idle !== 'inverted') {
        npc.bodyPivot.rotation.y = Math.sin(t * 0.3) * 0.35;
      } else {
        npc.bodyPivot.rotation.y = this.clock * 0.45;
      }
    }

    if (bestNpc) {
      if (this.activeNpc !== bestNpc && this.clock - bestNpc.lastChimeAt > 8.0) {
        bestNpc.lastChimeAt = this.clock;
        const schoolDef = SCHOOL_DEFINITIONS[bestNpc.spec.school];
        audio?.playModeSwitch(schoolDef.number);
      }
      this.activeNpc = bestNpc;
      this.lingerTimer = LINGER_SECONDS;
    } else if (this.lingerTimer <= 0) {
      this.activeNpc = null;
    }

    if (!this.activeNpc) return null;

    const spec = this.activeNpc.spec;
    const def = SCHOOL_DEFINITIONS[spec.school];
    let text = spec.dialogue;
    if (spec.role === 'chancellor') {
      text = `${spec.dialogue} [Conservatory Seals Attuned: ${collectedSeals}/${totalSeals}]`;
    }

    return {
      spec,
      schoolName: def.name,
      schoolNumber: def.number,
      accentHex: def.accentHex,
      text,
    };
  }
}
