import * as THREE from 'three';
import type { SchoolDefinition, SchoolId, SurfaceRole } from './WorldTypes';

/**
 * Authoritative 12-School Diegetic Palette & Spatial Affordance Registry.
 * Every aesthetic doubles as a readable movement cue from 2+ km away.
 */
export const SCHOOL_DEFINITIONS: Readonly<Record<SchoolId, SchoolDefinition>> = {
  arachnomancy: {
    id: 'arachnomancy',
    number: 1,
    name: 'Arachnomancy',
    modeId: 'web-swing',
    aesthetic: 'Art Nouveau',
    forestLandmark: 'The Upper Canopy Conservatory',
    castleWing: 'The Clocktower Spire & Botanical Atrium',
    primaryHex: '#065f46',
    secondaryHex: '#292524',
    accentHex: '#d4af37',
    glowHex: '#34d399',
    glassHex: '#fef9c3',
    roughness: 0.36,
    metalness: 0.42,
  },
  kinesis: {
    id: 'kinesis',
    number: 2,
    name: 'Kinesis',
    modeId: 'parkour',
    aesthetic: 'Brutalism + Skate-Punk / Zine',
    forestLandmark: 'The Sunken Monolith',
    castleWing: 'The Service Stairwells, Outer Battlements & Dry-Dock Roofs',
    primaryHex: '#78716c',
    secondaryHex: '#18181b',
    accentHex: '#f97316',
    glowHex: '#fb923c',
    glassHex: '#e4e4e7',
    roughness: 0.78,
    metalness: 0.08,
  },
  aeromancy: {
    id: 'aeromancy',
    number: 3,
    name: 'Aeromancy',
    modeId: 'wingsuit',
    aesthetic: 'Solarpunk',
    forestLandmark: 'The High Spire Aerie',
    castleWing: 'The Open Sky-Bridges & Windmill Keep',
    primaryHex: '#92400e',
    secondaryHex: '#fafaf9',
    accentHex: '#0ea5e9',
    glowHex: '#38bdf8',
    glassHex: '#bae6fd',
    roughness: 0.48,
    metalness: 0.22,
  },
  'cryo-hydro': {
    id: 'cryo-hydro',
    number: 4,
    name: 'Cryo-Hydro',
    modeId: 'skate-ski',
    aesthetic: 'Frutiger Aero',
    forestLandmark: 'The Glassy Meadow',
    castleWing: 'The Conservatory Aqueducts & Glacial Courtyard Slopes',
    primaryHex: '#e0f2fe',
    secondaryHex: '#06b6d4',
    accentHex: '#84cc16',
    glowHex: '#22d3ee',
    glassHex: '#7dd3fc',
    roughness: 0.14,
    metalness: 0.18,
  },
  geomancy: {
    id: 'geomancy',
    number: 5,
    name: 'Geomancy',
    modeId: 'burrow-dig',
    aesthetic: 'Cottagecore / Goblincore',
    forestLandmark: 'The Hollowed Root-Warrens',
    castleWing: 'The Foundations, Crypt Gardens & Terraced Earth-Walls',
    primaryHex: '#7c2d12',
    secondaryHex: '#3f6212',
    accentHex: '#c2410c',
    glowHex: '#f59e0b',
    glassHex: '#fde68a',
    roughness: 0.84,
    metalness: 0.12,
  },
  alchemy: {
    id: 'alchemy',
    number: 6,
    name: 'Alchemy',
    modeId: 'bounce-gel',
    aesthetic: 'Memphis Design / 80s Toybox',
    forestLandmark: 'The Bubbling Vat-Glade',
    castleWing: "The Alchemist's Lab & Testing Chambers",
    primaryHex: '#22d3ee',
    secondaryHex: '#171717',
    accentHex: '#ec4899',
    glowHex: '#facc15',
    glassHex: '#f472b6',
    roughness: 0.25,
    metalness: 0.15,
  },
  'pyro-acoustics': {
    id: 'pyro-acoustics',
    number: 7,
    name: 'Pyro-Acoustics',
    modeId: 'impulse-rocket',
    aesthetic: 'Art Deco',
    forestLandmark: 'The Resonance Amphitheater',
    castleWing: 'The Grand Banquet Hall, Throne Room & Central Rotunda',
    primaryHex: '#111827',
    secondaryHex: '#7f1d1d',
    accentHex: '#eab308',
    glowHex: '#fde047',
    glassHex: '#fef08a',
    roughness: 0.26,
    metalness: 0.62,
  },
  astrolabe: {
    id: 'astrolabe',
    number: 8,
    name: 'Astrolabe',
    modeId: 'jet-boost',
    aesthetic: 'Cassette Futurism / Retro-NASA',
    forestLandmark: 'The Launch Clearing',
    castleWing: 'The Observatory Roof & Gantry Towers',
    primaryHex: '#d6d3d1',
    secondaryHex: '#27272a',
    accentHex: '#ea580c',
    glowHex: '#fbbf24',
    glassHex: '#fed7aa',
    roughness: 0.45,
    metalness: 0.32,
  },
  'chrono-spatial': {
    id: 'chrono-spatial',
    number: 9,
    name: 'Chrono-Spatial',
    modeId: 'blink',
    aesthetic: 'Y2K / Vaporwave',
    forestLandmark: 'The Shifted Glade',
    castleWing: 'The Broken Gallery & Mirror Corridor',
    primaryHex: '#cbd5e1',
    secondaryHex: '#4a044e',
    accentHex: '#d946ef',
    glowHex: '#22d3ee',
    glassHex: '#f0abfc',
    roughness: 0.18,
    metalness: 0.72,
  },
  'momentum-orb': {
    id: 'momentum-orb',
    number: 10,
    name: 'Momentum-Orb',
    modeId: 'sonic-rail',
    aesthetic: 'Low-Poly 90s Arcade / Dreamcast',
    forestLandmark: 'The Speedway Rings',
    castleWing: 'The Outer Ramparts, Spiral Viaduct & Bell-Ring Course',
    primaryHex: '#1d4ed8',
    secondaryHex: '#f8fafc',
    accentHex: '#ef4444',
    glowHex: '#facc15',
    glassHex: '#93c5fd',
    roughness: 0.32,
    metalness: 0.25,
  },
  mechanomancy: {
    id: 'mechanomancy',
    number: 11,
    name: 'Mechanomancy',
    modeId: 'summon-kart',
    aesthetic: 'Dieselpunk / Retro-Industrial',
    forestLandmark: 'The Timber Foundry',
    castleWing: 'The Grand Causeway, Drawbridge & Sub-Basement Tunnels',
    primaryHex: '#3f4a3c',
    secondaryHex: '#451a03',
    accentHex: '#b45309',
    glowHex: '#fbbf24',
    glassHex: '#fde68a',
    roughness: 0.56,
    metalness: 0.58,
  },
  astrosophy: {
    id: 'astrosophy',
    number: 12,
    name: 'Astrosophy',
    modeId: 'gravity-shift',
    aesthetic: 'Liminal Space / Escher-ian Surrealism',
    forestLandmark: 'The Inverted Grove',
    castleWing: 'The Floating Keep & Inverted Grand Staircase',
    primaryHex: '#e2e8f0',
    secondaryHex: '#312e81',
    accentHex: '#ca8a04',
    glowHex: '#fde047',
    glassHex: '#c7d2fe',
    roughness: 0.34,
    metalness: 0.35,
  },
  conservatory: {
    id: 'conservatory',
    number: 0,
    name: 'Arcana Conservatory',
    modeId: null,
    aesthetic: 'Ancient Redwood & Citadel Stone',
    forestLandmark: 'The Initiation Overlook & Titan Redwoods',
    castleWing: 'The Conservatory Apex & Curtain Walls',
    primaryHex: '#4a2518',
    secondaryHex: '#1f2937',
    accentHex: '#15803d',
    glowHex: '#fef08a',
    glassHex: '#bae6fd',
    roughness: 0.82,
    metalness: 0.08,
  },
};

export interface SchoolMaterialSet {
  readonly primary: THREE.MeshStandardMaterial;
  readonly secondary: THREE.MeshStandardMaterial;
  readonly accent: THREE.MeshStandardMaterial;
  readonly glow: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
}

/**
 * Shared cached material bank (only 65 compiled materials across the entire 5 km map!)
 * so Pill-Mode geometry & Wave 2 3D art run at 60+ FPS with minimal WebGL state changes.
 */
export class SchoolPaletteBank {
  private readonly cache = new Map<SchoolId, SchoolMaterialSet>();

  public get(school: SchoolId): SchoolMaterialSet {
    const existing = this.cache.get(school);
    if (existing) return existing;

    const def = SCHOOL_DEFINITIONS[school];
    const set: SchoolMaterialSet = {
      primary: new THREE.MeshStandardMaterial({
        color: def.primaryHex,
        roughness: def.roughness,
        metalness: def.metalness,
      }),
      secondary: new THREE.MeshStandardMaterial({
        color: def.secondaryHex,
        roughness: Math.min(0.92, def.roughness + 0.08),
        metalness: Math.max(0.05, def.metalness - 0.08),
      }),
      accent: new THREE.MeshStandardMaterial({
        color: def.accentHex,
        emissive: def.accentHex,
        emissiveIntensity: 0.28,
        roughness: Math.max(0.2, def.roughness - 0.12),
        metalness: Math.min(0.8, def.metalness + 0.15),
      }),
      glow: new THREE.MeshStandardMaterial({
        color: def.glowHex,
        emissive: def.glowHex,
        emissiveIntensity: 1.15,
        roughness: 0.2,
        metalness: 0.25,
      }),
      glass: new THREE.MeshStandardMaterial({
        color: def.glassHex,
        emissive: def.glowHex,
        emissiveIntensity: 0.35,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.72,
      }),
    };
    this.cache.set(school, set);
    return set;
  }

  public getRole(school: SchoolId, role: SurfaceRole): THREE.MeshStandardMaterial {
    return this.get(school)[role];
  }
}
