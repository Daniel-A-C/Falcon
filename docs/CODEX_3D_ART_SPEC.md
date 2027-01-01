# Falcon — Codex 3D Aesthetic Decorator Specification (Wave 2: `FLC-36`–`FLC-43`)

> **Low-Token Context Contract for Codex:**
> Read ONLY this file (`docs/CODEX_3D_ART_SPEC.md`), `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts` (plus `src/core/SceneShell.ts` & `src/world/npcs/NpcSystem.ts` ONLY if working on `FLC-43` Wizard/NPC rigs).
> **Do NOT read or modify `src/physics/*`, `src/movement/*`, or regional layout files unless verifying an anchor tag.**

---

## 1. Project & Stack Constraints (Non-Negotiable)
- **License:** 100% MIT / Apache-2.0 open-source (`three` + TypeScript + Vite only — zero external model packs, zero non-MIT libraries, zero external URLs/network fetches).
- **Procedural 3D Art Only:** Build all architectural details, trim, foliage, stained glass, billboards, moldings, shaders, and procedural textures using `THREE.BufferGeometry` primitives, `THREE.ExtrudeGeometry` / `LatheGeometry` / `TubeGeometry`, `THREE.CanvasTexture` (procedural 2D canvas patterns like checkerboards, terrazzo, hazard tape, wireframes, sunbursts, stained glass!), and `THREE.InstancedMesh`.
- **60+ FPS Performance Discipline:** Reuse materials and procedural `CanvasTexture`s across anchors of the same school. Prefer `InstancedMesh` or merged static meshes when adding repeated details (rivets, leaves, ironwork balusters, mushrooms, neon tubes).
- **Build Gate:** Every change MUST pass `npm run build` (`tsc --noEmit && vite build`) with **zero** TypeScript errors or unused variables.

---

## 2. How `LandmarkAnchor` Decorators Work (GPU-Batched + Hero-Anchor Architecture)

The high-density **3.5 km Arcana Conservatory** (`62` Titan & Elder Redwoods + continuous sculpted Multi-Biome Valley Terrain + `12` physics-calibrated Forest courses + `4` Cross-Valley Bridge courses + contiguous `1,000+` structure Grand Castle from `y = -34m` to `y = +460m`) emits **`2,105` semantic `LandmarkAnchor` handles** while packing **`3,445+` static blocks/columns/trims into `75` GPU `THREE.InstancedMesh` batches** (`~216` architecture draw calls total, `0.0038 ms/query` physics!).

Each Wave 2 decorator module exports a `SchoolDecoratorFn` (`(anchors: readonly LandmarkAnchor[], scene: THREE.Scene) => void`) and registers it in `src/world/aesthetics/index.ts` (`SCHOOL_DECORATORS`):

```ts
import * as THREE from 'three';
import type { LandmarkAnchor, SchoolDecoratorFn } from '../WorldTypes';

export const decorateExampleSchools: SchoolDecoratorFn = (anchors, scene) => {
  for (const a of anchors) {
    if (a.school !== 'arachnomancy' && a.secondarySchool !== 'arachnomancy') continue;

    // `a.visualGroup` is ALREADY positioned at `a.center` (and oriented for rotated slabs/ramps)!
    // Its local bounding box spans [-a.size.x/2..+a.size.x/2, -a.size.y/2..+a.size.y/2, -a.size.z/2..+a.size.z/2].
    //
    // IMPORTANT — Two Anchor Visual Modes:
    // 1. Hero Landmarks (`a.visualGroup.children.length > 0`):
    //    `const baseMesh = a.visualGroup.children[0] as THREE.Mesh | undefined;`
    //    You may swap/upgrade `baseMesh.material` (e.g. with a procedural `CanvasTexture`)
    //    and append ornate child meshes onto `a.visualGroup`.
    // 2. GPU-Batched Course Blocks (`a.visualGroup.children.length === 0`):
    //    Their base solid block is already rendered in a fast GPU `InstancedMesh`.
    //    - If you append child meshes to `a.visualGroup`, `ConservatoryWorld.applyDecorators()`
    //      automatically attaches `a.visualGroup` to `scene`!
    //    - PERFORMANCE RULE: Because there are ~150-220 batched blocks per school, DO NOT spawn
    //      dozens of individual unbatched `THREE.Mesh` objects on every single small course block!
    //      Instead, attach rich multi-mesh art to Hero Landmarks (`a.visualGroup.children.length > 0`)
    //      and use school-wide `THREE.InstancedMesh`es added directly to `scene` (using `a.center`,
    //      `a.size`, and `a.rotationY`) for repeated props across batched blocks!
  }
};
```

### Critical Rules When Dressing `a.visualGroup`
1. **NEVER move or rotate `a.visualGroup.position` / `a.visualGroup.quaternion` or scale `a.visualGroup`:** Physics colliders in `CollisionWorld` remain fixed to `a.center` and `a.size`.
2. **Keep Walkable Top Decks & Driving Lanes Clear:** On platforms, ramps, speedways, aqueducts, and `npc-terrace` anchors, keep the central top surface (`local y = +a.size.y * 0.5`) clear of tall solid-looking clutter so skates, Batmobile tires, and standing Pill-NPCs sit cleanly on the surface. Place parapets, columns, lanterns, arches, banners, vines, pipes, and trim along **perimeters (`±a.size.x/2`, `±a.size.z/2`), soffits/undersides (`-a.size.y/2`), facade walls, and high overhead spans**!
3. **Zero Z-Fighting:** Offset any surface trim, procedural decal plane, hazard stripe, or molding by **`>= 0.08m` outward** from the base mesh face so faces are never coplanar at `far = 7800m`.

---

## 3. Complete 12-School Diegetic Aesthetic & Anchor Catalog

Every aesthetic in the Arcana Conservatory is a **diegetic spatial affordance** telling players at a glance which movement magic belongs to that structure:

| School (`SchoolId`) | Mode Affordance | Diegetic Aesthetic & Procedural 3D Motifs | Emitted Anchor `id` Prefixes & `tags` |
| :--- | :--- | :--- | :--- |
| **`conservatory`** | Shared Backbone | **Ancient Fluted Redwood Bark, Lush Canopy Needles & Citadel Stone:** Deep fluted bark ridges around 14 Titan Redwoods (`248–316m`) & 48 Elder Redwoods (`95–186m`), layered pine-bough frond clusters on crowns, carved masonry on Initiation Overlook, Curtain Walls, Gatehouse & `+460m` Apex Dais. | `redwood-*`, `elder-redwood-*`, `*-crown`, `forest-giant-bough-*`, `initiation-*`, `castle-south-gatehouse`, `castle-conservatory-apex-crown-dais` · tags: `redwood`, `titan-trunk`, `elder-trunk`, `canopy`, `foliage`, `bough`, `bark-shelf`, `curtain-wall`, `guard-turret`, `overlook`, `gatehouse`, `apex` |
| **`arachnomancy`** (01) | Web-Swinging | **Art Nouveau (Alphonse Mucha):** Whiplash curved oxidized-bronze ironwork vines, glowing translucent stained-glass floral rosettes inside `arch-hoop`s, antique gold filigree on `swing-lantern` piers & `belfry-wallrun` shafts, Clocktower clock-hands & numerals. | `arachno-*`, `castle-arachno-clocktower-*`, `castle-clocktower-*` · tags: `art-nouveau`, `stained-glass`, `stained-glass-hoop`, `swing-lantern`, `belfry-wallrun`, `botanical-cloister`, `silk-loom`, `wrought-iron`, `swing-spine`, `clocktower` |
| **`kinesis`** (02) | Parkour | **Brutalism + Skate-Punk / Zine:** Board-formed poured concrete tie-holes (`CanvasTexture`), high-vis safety-orange corner guards & directional chevrons on `wall-run` canyons, `vault-barrier`s & `slide-duct`s, hazard-tape borders, wheatpaste zines, crane trusses. | `kinesis-*`, `castle-kinesis-*`, `blend-kinesis-to-aeromancy-crane` · tags: `brutalist`, `parkour-roof`, `castle-rooftop`, `vault-barrier`, `slide-duct`, `wall-run`, `diagonal-monolith`, `battlements` |
| **`aeromancy`** (03) | Wingsuit & Chute | **Solarpunk:** Curved warm cedar ship-ribs & bowsprits on sky-docks, copper roof-cornice molding on `wind-spire` / `grapnel-ledge` towers (keep vertical wall & top lip unobstructed for Arkham Ledge-Grapnel!), stitched ivory `linen-sail`s, Windmill Keep blades. | `aero-*`, `bridge-sky-pier-*`, `castle-aeromancy-windmill-*`, `castle-windmill-*` · tags: `solarpunk`, `sky-dock`, `wind-spire`, `grapnel-ledge`, `grapnel-cornice`, `linen-sail`, `windmill-keep`, `windmill-blade` |
| **`cryo-hydro`** (04) | Float / Ski | **Frutiger Aero (Early-2000s Tech Gloss):** High-gloss specular aqua/white acrylic sheen, glowing cyan halo rings on `grapple-pylon`s, sleek translucent curb fins along elevated `aqua-flume`s, specular water-bubble `arch-hoop` rings. | `cryo-*`, `bridge-cryo-glacial-aqueduct`, `castle-soren-*`, `blend-pyro-to-cryo-aqueduct` · tags: `frutiger-aero`, `aqua-flume`, `water-slide`, `grapple-pylon`, `aqueduct`, `ski-flume`, `glacial-courtyard` |
| **`geomancy`** (05) | Surface Phase-Swim | **Cottagecore / Goblincore:** Carved mossy sandstone & glowing amber spore-trim along `wave-fin` breach lips (keep top swim surfaces 100% smooth!), copper-riveted moss frames & crystal veins on `phase-dive-wall` billboards & `loam-buttress`es, bioluminescent `fungi-pillar`s & `mushroom-cap`s. | `geomancy-*`, `castle-geomancy-*`, `castle-hollis-*` · tags: `wave-fin`, `breach-lip`, `phase-dive-wall`, `bark-flume`, `root-cathedral`, `root-tunnel`, `fungi-pillar`, `mushroom-cap`, `crypt-garden`, `loam-buttress` |
| **`alchemy`** (06) | Bounce & Speed Gel | **Memphis Design / 80s Toybox:** Procedural colorful terrazzo & black-squiggle `CanvasTexture` on pedestals, `pinball-bumper` frames & `speed-runway`s, wooden barrel staves & brass hoops around `alchemy-vat`s, floating 80s geometric totems. | `alchemy-*`, `castle-alchemy-*`, `blend-alchemy-to-chrono-skylight` · tags: `memphis`, `alchemy-vat`, `pinball-bumper`, `speed-runway`, `ricochet-wall`, `terrazzo`, `alchemy-lab` |
| **`pyro-acoustics`** (07) | 3× Shockwave | **Art Deco:** Stark obsidian marble with gilded-brass sunburst fan reliefs on `shockwave-altar`s & parabolic `catch-dish`es (`acoustic-backstop` shells), golden bullseye grilles & organ-pipe fins on `soundboard-wall`s & `pogo-tier` drums, 16-column Castle Rotunda. | `pyro-*`, `castle-pyro-*`, `castle-rotunda-*` · tags: `art-deco`, `amphitheater`, `pogo-tier`, `soundboard-wall`, `catch-dish`, `acoustic-backstop`, `shockwave-altar`, `rotunda` |
| **`astrolabe`** (08) | Precision Jet-Boost | **Cassette Futurism / Retro-NASA:** Chunky beige enamel panels with orange warning-stripe `CanvasTexture` on `flight-deck`s, `refuel-skim-pad`s & `airlock-duct`s, charcoal X-brace trusses, CRT-amber consoles, parabolic ribs on `radar-dish` & `observatory`. | `astrolabe-*`, `castle-astrolabe-*` · tags: `cassette-futurism`, `flight-deck`, `refuel-skim-pad`, `airlock-duct`, `gantry`, `radar-dish`, `observatory` |
| **`chrono-spatial`** (09) | Vector Blink | **Y2K / Vaporwave:** Neon cyan-on-purple wireframe grid `CanvasTexture` on `vaporwave-plinth`s, `glitch-slice` discs & `up-blink-balcony` towers, iridescent chrome frames on `window-gate` / `vector-dogleg-wall` portals, low-poly marble busts. | `chrono-*`, `castle-chrono-*` · tags: `vaporwave`, `wireframe-grid`, `glitch-slice`, `vaporwave-plinth`, `up-blink-balcony`, `vector-dogleg-wall`, `window-gate`, `broken-gallery`, `mirror-corridor` |
| **`momentum-orb`** (10) | Spin-Dash & Rails | **Low-Poly 90s Arcade / Dreamcast:** Crisp cobalt/white & black/white checkerboard `CanvasTexture` on `checkerboard-island`s, start stadium & `rampart`, arcade-red speed chevrons, low-poly palm trees & spinning golden star totems, bronze Castle chimes. | `momentum-*`, `castle-momentum-*` · tags: `dreamcast`, `checkerboard`, `checkerboard-island`, `rampart` |
| **`mechanomancy`** (11) | Arkham Batmobile | **Dieselpunk / Retro-Industrial:** Riveted olive-drab steel plates, hazard chevrons on `blast-barrier`s, `ram-hop-hurdle`s & `mega-ramp`s, timber trestle X-bracing under `shunt-lane`s & `banked-bowl` circuit, tungsten floodlights & smokestacks. | `mechano-*`, `bridge-mechano-grand-causeway`, `castle-mechano-*`, `castle-vance-*` · tags: `foundry-pit`, `shunt-lane`, `blast-barrier`, `ram-hop-hurdle`, `speedway`, `banked-bowl`, `wall-ride`, `trestle`, `mega-ramp`, `causeway`, `sub-tunnel` |
| **`astrosophy`** (12) | 3D Gravity Shift | **Liminal Space / Escher-ian Surrealism:** Veined alabaster marble `CanvasTexture` on 6-face `escher-cube` citadels & `zero-g-planetoid`s, concentric celestial brass astrolabe gimbal rings, upside-down balustrades & star-lanterns on `inverted-arch` & `inverted-staircase`. | `astro-*`, `castle-astro-*` · tags: `escher`, `escher-cube`, `escher-pier`, `zero-g-planetoid`, `marble`, `inverted-arch`, `sideways-tree`, `upside-down-tree`, `inverted-staircase` |
