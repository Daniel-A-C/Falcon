# Falcon — Ready-to-Paste Codex Prompts (Wave 2: `FLC-36`–`FLC-43`)

> Each prompt below is **self-contained and token-scoped (~2–3k tokens of repo context)** and synced to the **2,105-anchor GPU-Batched High-Density Layout**.
> **Important Batching Rule for Codex:** Hero landmarks have `a.visualGroup.children[0]` (`THREE.Mesh`), whereas high-density course blocks (`a.visualGroup.children.length === 0`) are GPU-instanced! Always guard `const baseMesh = a.visualGroup.children[0] as THREE.Mesh | undefined; if (baseMesh?.isMesh) ...` and prefer school-wide `THREE.InstancedMesh`es on `scene` for repeated props across hundreds of course blocks so total draw calls stay `< 320` at 60+ FPS!

---

## Prompt 1 — `FLC-36`: Giant Redwoods, Canopy Foliage, Sky Atmosphere & Base Castle Masonry

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-36 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT read or modify `src/physics/*` or `src/movement/*`.

Task (FLC-36):
Create `src/world/aesthetics/RedwoodCastleEnvArt.ts` exporting `decorateRedwoodAndCastleEnv: SchoolDecoratorFn` and register it in `SCHOOL_DECORATORS` inside `src/world/aesthetics/index.ts`.

What to build procedurally (100% Three.js MIT, zero external assets, 60+ FPS):
1. Titan & Elder Redwoods (`a.school === 'conservatory'` with tag `'titan-trunk'` or `'elder-trunk'`):
   - Guard `const baseMesh = a.visualGroup.children[0] as THREE.Mesh | undefined;` — on Hero Titan Redwoods (`baseMesh?.isMesh`), apply a procedural fluted-redwood-bark `CanvasTexture` (vertical warm umber/cinnamon bark grooves) and add flared buttress root ribs around the base (`-a.size.y * 0.5`). For batched Elder Redwoods, emit a shared `InstancedMesh` of mossy bark collar rings around their bases using `a.center` and `a.size`.
2. Redwood Canopy Crowns, Bark Shelves & Giant Boughs (tags `'canopy'`, `'foliage'`, `'foliage-crown'`, `'bough'`, `'bark-shelf'`):
   - Add layered low-poly emerald/pine needle frond clusters (`InstancedMesh`) around outer rims and undersides, keeping walkable top centers clear.
3. Conservatory Stone Architecture (`initiation-overlook-deck`, `castle-south-gatehouse`, `castle-monumental-gate-arch`, `castle-conservatory-apex-crown-dais`, plus batched `'curtain-wall'` & `'guard-turret'` anchors):
   - Apply crisp procedural cut-ashlar stone masonry `CanvasTexture`, crenellated battlements along outer terrace edges (leaving ramp entrances & walkable centers clear!), glowing golden rune-lanterns on gatehouse corners, and a grand 12-point compass sunburst inlay (`+0.09m` above deck to prevent Z-fighting) on the `+460m` Conservatory Apex Dais.
4. Sky Dome & Distant Horizon Silhouette (`scene`):
   - Add a lightweight procedural gradient sky-dome (`radius = 6800m`, `depthWrite: false`, `BackSide`) with warm golden-hour horizon haze transitioning into deep twilight zenith + subtle floating atmospheric dust/pollen motes or distant mountain ring silhouette outside `r = 3800m`.

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) and fix any TypeScript or build warnings.
- Run `~/go/bin/kf move FLC-36 done -note "Implemented RedwoodCastleEnvArt.ts procedural redwood bark/foliage, castle masonry, apex compass & sky dome"` if `~/go/bin/kf` is available.
```

---

## Prompt 2 — `FLC-37`: Art Nouveau (`01 Arachnomancy`) & Solarpunk (`03 Aeromancy`)

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-37 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT modify physics colliders or `a.visualGroup` transforms.

Task (FLC-37):
Create `src/world/aesthetics/ArachnomancyAeroArt.ts` exporting `decorateArachnomancyAndAeromancy: SchoolDecoratorFn` and register it in `src/world/aesthetics/index.ts`.

What to build procedurally (60+ FPS, shared materials/textures, `>=0.08m` surface offsets to prevent Z-fighting):
1. 01 Arachnomancy — Art Nouveau (`a.school === 'arachnomancy'` or `a.secondarySchool === 'arachnomancy'`):
   - `stained-glass-hoop` / `arch-hoop` & `clock-face`: Add Alphonse Mucha-inspired oxidized-bronze whiplash vine scrollwork framing the arches, glowing translucent stained-glass rosette quadrants/spokes along the inner arch rim (leaving the fly-through center open!), and ornate golden clock hands + Roman numeral ticks on `castle-clocktower-south-dial` & `castle-clocktower-north-dial`.
   - `npc-terrace` (`arachno-sylvie-pavilion`, `arachno-pippa-loom-bough`) & `castle-arachno-clocktower-shaft`: Add emerald-and-antique-gold botanical greenhouse ribs, curved wrought-iron corner lampposts with ivory moth-wing glass lanterns, and shimmering golden catenary silk-thread garlands hung beneath boughs and `swing-spine`.
2. 03 Aeromancy — Solarpunk (`a.school === 'aeromancy'` or `a.secondarySchool === 'aeromancy'`):
   - `sky-dock` (`aero-zephyr-bow-dock`, `aero-mira-wind-pier`): Add curved warm-cedar airship hull ribs along deck undersides, projecting bowsprit spars, copper railing posts around safe outer edges, and brass wind-vane / anemometer masts.
   - `linen-sail` & `windmill-blade`: Upgrade sail slabs with procedural stitched bleached-linen `CanvasTexture`, curved cedar batten ribs across the sail faces (`±0.12m` offset), copper rigging cables, and a grand Solarpunk timber-and-copper hub cap on `castle-aeromancy-windmill-keep`.

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) with 0 errors.
- Mark `~/go/bin/kf move FLC-37 done -note "Implemented ArachnomancyAeroArt.ts Art Nouveau stained-glass/ironwork & Solarpunk sails/sky-docks"` if `~/go/bin/kf` is available.
```

---

## Prompt 3 — `FLC-38`: Brutalist Skate-Zine (`02 Kinesis`) & Frutiger Aero (`04 Cryo-Hydro`)

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-38 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT modify physics colliders or `a.visualGroup` transforms.

Task (FLC-38):
Create `src/world/aesthetics/KinesisCryoArt.ts` exporting `decorateKinesisAndCryo: SchoolDecoratorFn` and register it in `src/world/aesthetics/index.ts`.

What to build procedurally (60+ FPS, shared `CanvasTexture`s, `>=0.08m` decal offsets):
1. 02 Kinesis — Brutalism + Skate-Punk / Zine (`a.school === 'kinesis'` or `a.secondarySchool === 'kinesis'`):
   - Apply a procedural board-formed raw concrete `CanvasTexture` (formwork seams + tie-rod holes) to Brutalist blocks, tilted monolith slabs (`diagonal-monolith`), and Castle West Bastion (`battlements`).
   - Add bold high-vis safety-orange (`#f97316`) directional parkour arrow/chevron panels (`+0.09m` off walls, batched via `InstancedMesh`) on `'wall-run'` canyons, `'vault-barrier'`s & `'slide-duct'`s, black-and-white hazard-tape edge strips, wheatpaste zine flyers near `npc-terrace` walls, and steel truss lattice under `blend-kinesis-to-aeromancy-crane`.
2. 04 Cryo-Hydro — Frutiger Aero (`a.school === 'cryo-hydro'` or `a.secondarySchool === 'cryo-hydro'`):
   - Dress `'grapple-pylon'` beacons and `'arch-hoop'` water-bubble sky-rings (`cryo-aero-bubble-ring-*`) with glossy translucent aqua shells, bright white specular highlight cores, and orbiting micro-droplets (`InstancedMesh`).
   - Dress `'aqua-flume'` / `'ski-flume'` (`cryo-*-flume`, `bridge-cryo-glacial-aqueduct`, `blend-pyro-to-cryo-aqueduct`, `cryo-glint-start-chalet`, `cryo-leo-basin-pavilion`) with sleek translucent cyan-acrylic side guide-fins and glowing lime-aqua curb strips.

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) with 0 errors.
- Mark `~/go/bin/kf move FLC-38 done -note "Implemented KinesisCryoArt.ts Brutalist concrete/zine decals & Frutiger Aero water orbs/aqueduct trim"` if `~/go/bin/kf` is available.
```

---

## Prompt 4 — `FLC-39`: Cottagecore/Goblincore (`05 Geomancy`) & Memphis Toybox (`06 Alchemy`)

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-39 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT modify physics colliders or `a.visualGroup` transforms.

Task (FLC-39):
Create `src/world/aesthetics/GeomancyAlchemyArt.ts` exporting `decorateGeomancyAndAlchemy: SchoolDecoratorFn` and register it in `src/world/aesthetics/index.ts`.

What to build procedurally (60+ FPS, shared materials/textures, `>=0.08m` surface offsets):
1. 05 Geomancy — Cottagecore / Goblincore (`a.school === 'geomancy'`):
   - Apply warm mossy-ochre loam & carved sandstone `CanvasTexture` to Hero terraces (`geomancy-bramble-terrace`, `geomancy-moss-cathedral-shelf`, `castle-hollis-crypt-shelf`, `castle-geomancy-curtain-buttress`).
   - Frame `'wave-fin'`, `'phase-dive-wall'`, `'bark-flume'`, and `'loam-buttress'` side edges (keep top/swim faces 100% smooth and unobstructed!) with instanced glowing amber bioluminescent shelf-mushrooms, copper-riveted timber bands, and vertical glowing crystal veins.
   - Dress `'mushroom-cap'` & `'fungi-pillar'` anchors with warm gill undersides and spore-speckle accents, and ring `geomancy-cathedral-root-arch` (`'root-tunnel'`) with gnarly bark collars & goblin copper lanterns.
2. 06 Alchemy — Memphis Design / 80s Toybox (`a.school === 'alchemy'` or `a.secondarySchool === 'alchemy'`):
   - Apply a vibrant procedural Memphis terrazzo + matte-black squiggle/confetti `CanvasTexture` to Hero decks (`alchemy-vat-pedestal-1`, `alchemy-tobi-bough-deck`, `castle-alchemy-lab-atrium`).
   - Dress `'alchemy-vat'` pedestals with wooden barrel-stave bands, brass rivets & overflowing neon slime drips, and frame `'pinball-bumper'`s, `'speed-runway'`s & `'ricochet-wall'`s with instanced 80s pastel geometric totems (cones, zigzags, spheres) along outer corners.

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) with 0 errors.
- Mark `~/go/bin/kf move FLC-39 done -note "Implemented GeomancyAlchemyArt.ts Goblincore loam/fungi/lanterns & Memphis terrazzo/alchemy vats"` if `~/go/bin/kf` is available.
```

---

## Prompt 5 — `FLC-40`: Art Deco (`07 Pyro-Acoustics`) & Cassette Futurism (`08 Astrolabe`)

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-40 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT modify physics colliders or `a.visualGroup` transforms.

Task (FLC-40):
Create `src/world/aesthetics/PyroAstrolabeArt.ts` exporting `decoratePyroAndAstrolabe: SchoolDecoratorFn` and register it in `src/world/aesthetics/index.ts`.

What to build procedurally (60+ FPS, shared materials/textures, `>=0.08m` surface offsets):
1. 07 Pyro-Acoustics — Art Deco (`a.school === 'pyro-acoustics'`):
   - Apply a sleek obsidian-marble + gilded-brass geometric chevron/fluting `CanvasTexture` to Hero landmarks (`pyro-thorne-sunburst-stage`, `pyro-spire-crown-belfry`, `pyro-catch-dish-*`, `castle-pyro-central-rotunda-floor`).
   - Dress `'shockwave-altar'` & `'catch-dish'` pads with concentric gilded-brass Art Deco sunburst fan reliefs (`+0.09m` above pad) and perimeter brass tuning-fork finials, and add instanced crimson-and-gold organ-pipe / sunburst crests along `'soundboard-wall'`, `'acoustic-backstop'` & `'pogo-tier'` outer edges.
2. 08 Astrolabe — Cassette Futurism / Retro-NASA (`a.school === 'astrolabe'`):
   - Apply a procedural 1970s beige molded-enamel panel `CanvasTexture` (seams, orange warning stripes, stencil serial codes) to Hero decks (`astrolabe-hal-flight-deck`, `astrolabe-nora-radar-gantry`, `astrolabe-radar-dish-bowl`, `castle-astrolabe-observatory-tower`).
   - Add instanced matte-charcoal X-brace trusses & orange aviation beacons under `'refuel-skim-pad'`s & `'airlock-duct'`s, plus chunky analog Mission-Control CRT-amber console banks along the rear edge of Hal's & Nora's decks and parabolic ribs on the radar/observatory domes.

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) with 0 errors.
- Mark `~/go/bin/kf move FLC-40 done -note "Implemented PyroAstrolabeArt.ts Art Deco obsidian/brass sunbursts & Retro-NASA flight decks/CRT consoles"` if `~/go/bin/kf` is available.
```

---

## Prompt 6 — `FLC-41`: Y2K Vaporwave (`09 Chrono-Spatial`) & 90s Dreamcast (`10 Momentum-Orb`)

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-41 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT modify physics colliders or `a.visualGroup` transforms.

Task (FLC-41):
Create `src/world/aesthetics/ChronoMomentumArt.ts` exporting `decorateChronoAndMomentum: SchoolDecoratorFn` and register it in `src/world/aesthetics/index.ts`.

What to build procedurally (60+ FPS, shared materials/textures, `>=0.08m` surface offsets):
1. 09 Chrono-Spatial — Y2K / Vaporwave (`a.school === 'chrono-spatial'`):
   - Apply a glowing neon-cyan & hot-magenta perspective wireframe grid `CanvasTexture` (over deep purple void) onto `wireframe-grid` decks, `glitch-slice` trunk cross-sections, and `broken-gallery` shards.
   - Dress `glitch-slice` cylinders with floating displaced holographic wireframe scan-rings above/below the cut planes, add high-reflectivity iridescent chrome bevel frames & floating Y2K UI corner brackets on `window-gate` / `mirror-corridor` portals, and place low-poly classical white-marble Ionic columns & geometric busts along safe perimeter corners.
2. 10 Momentum-Orb — Low-Poly 90s Arcade / Dreamcast (`a.school === 'momentum-orb'`):
   - Apply a crisp, high-saturation cobalt-blue/white & black/white arcade checkerboard `CanvasTexture` with glossy red speed-chevron borders to `checkerboard` / `rampart` decks and entry ramps.
   - Add low-poly 90s Dreamcast stage props along deck corners: stylized geometric low-poly palm trees, spinning golden star-emblem totems on `momentum-start-gate`, and hanging bronze/gold Castle chimes inside `castle-momentum-bell-rampart`.

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) with 0 errors.
- Mark `~/go/bin/kf move FLC-41 done -note "Implemented ChronoMomentumArt.ts Vaporwave wireframe/chrome/marble & 90s Dreamcast checkerboards/arcade totems"` if `~/go/bin/kf` is available.
```

---

## Prompt 7 — `FLC-42`: Dieselpunk (`11 Mechanomancy`), Escher Liminal (`12 Astrosophy`) & Blend Corridors

```text
We are executing Wave 2 3D Aesthetic Ticket FLC-42 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Token-discipline rule: Read ONLY `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`. Do NOT modify physics colliders or `a.visualGroup` transforms.

Task (FLC-42):
Create `src/world/aesthetics/MechanoAstrosophyArt.ts` exporting `decorateMechanoAndAstrosophy: SchoolDecoratorFn` and register it in `src/world/aesthetics/index.ts`.

What to build procedurally (60+ FPS, shared materials/textures, `>=0.08m` surface offsets):
1. 11 Mechanomancy — Dieselpunk / Retro-Industrial (`a.school === 'mechanomancy'`):
   - Apply a riveted olive-drab steel plate + tarnished-brass center-stripe `CanvasTexture` to `foundry-pit`, `speedway`, `causeway`, and `sub-tunnel` anchors, plus bold tungsten-amber chevron launch stripes on `mega-ramp`.
   - Add heavy timber trestle support bents & steel I-beam girders underneath `trestle` & `causeway` spans, warm tungsten floodlight masts & smokestack exhaust pipes with brass pressure-gauge dials around `mechano-pit-garage-pad` & `mechano-sam-trestle-deck`, and heavy drawbridge chains on `bridge-mechano-grand-causeway`.
2. 12 Astrosophy — Liminal Space / Escher-ian Surrealism (`a.school === 'astrosophy'`):
   - Apply a soft veined alabaster marble + twilight-indigo trim `CanvasTexture` to `marble` islands, `inverted-arch`, `inverted-staircase`, and `castle-floating-keep-*`.
   - Encircle the Inverted Grove, Escher Gimbal Cube, and Castle Floating Keep with giant tilted concentric celestial-gold astrolabe rings (with degree tick-marks & star nodes), and add surreal upside-down classical marble balustrades & hanging golden star-lanterns pointing *upward* on `inverted-arch` and `inverted-staircase` soffits!
3. Dual-School Blend Corridors (`a.kind === 'blend-corridor'`):
   - Add unmistakable split/gradient dual-school gateway markers and transitional trim blending `a.school` into `a.secondarySchool` so players visually read every cross-school combo junction in the Castle!

Verification:
- Run `npm run build` (`tsc --noEmit && vite build`) with 0 errors.
- Mark `~/go/bin/kf move FLC-42 done -note "Implemented MechanoAstrosophyArt.ts Dieselpunk trestles/steel, Escher astrolabe rings/marble & Blend Corridors"` if `~/go/bin/kf` is available.
```

---

## Prompt 8 — `FLC-43`: Wizard Player Rig (School-Shifting Robes & Casting Hand), 37 NPC Hats/Props & VFX

```text
We are executing Wave 2 Character & Juice Ticket FLC-43 in `/Users/danielcarroll/Documents/Programs/Falcon`.

Context files to read: `docs/CODEX_3D_ART_SPEC.md`, `src/world/SchoolPalettes.ts`, `src/world/npcs/ConservatoryRoster.ts`, `src/world/npcs/NpcSystem.ts`, and `src/core/SceneShell.ts` (player rig section around `this.playerMesh`). Do NOT alter physics capsule dimensions (`radius = 0.42`, `halfHeight = 0.48`) or movement physics.

Task (FLC-43):
1. Player Arcane Wizard Outfit (`SceneShell.ts`):
   - Upgrade the player Pill stand-in inside `this.playerMesh` into a sleek, stylized **Locomotion Wizard** silhouette: wide-brimmed pointed wizard hat (tilts back dynamically with speed/lean!), layered flowing robe hem/cloak collar, glowing arcane eyes under the hat brim, and articulated left/right casting hands/sleeves.
   - Preserve our core color rule: when switching movement modes, the wizard's hat & robes shift to the active mode's color (`setPlayerTheme`), while cross-mode hybrid abilities (like firing a crimson/golden grapple tether in Skate or Wingsuit mode) shift **only the active casting hand/sleeve** to that ability's signature color!
2. 37 Conservatory Pill-NPC Character Props (`NpcSystem.ts`):
   - Give each of the 12 Schools' Teachers, Students, Castle Rivals, and Arch-Chancellor Solis recognizable procedural wizard hats/accessories matching their Master Design Doc persona (e.g., Sylvie's moth-wing mantle, Vex's glowing visor-hood, Zephyr's brass forehead goggles, Pip's striped apron & wild hair tufts, Thorne's regal gold collar, Clara's tuning-fork staff, Hal's headset & coffee mug, Gears's wrench, Lyra's celestial halo, Solis's grand twin-ring crown!).
3. Verify `npm run build` passes with 0 errors and mark `~/go/bin/kf move FLC-43 done -note "Implemented procedural Locomotion Wizard player rig, 37 school-styled NPC hats/props, and spell accents"` if `~/go/bin/kf` is available.
```

---

## Optional All-in-One Autonomous Batch Prompt (`FLC-36` through `FLC-42`)

If you want Codex to execute **all 7 3D Environment & School Art Passes in one autonomous run**, paste this single prompt:

```text
Work inside `/Users/danielcarroll/Documents/Programs/Falcon`. Read `docs/CODEX_3D_ART_SPEC.md` and `docs/CODEX_PROMPTS.md` first.
Execute Wave 2 3D Aesthetic Tickets FLC-36, FLC-37, FLC-38, FLC-39, FLC-40, FLC-41, and FLC-42 sequentially:
1. Create each of the 7 procedural Three.js decorator modules in `src/world/aesthetics/` (`RedwoodCastleEnvArt.ts`, `ArachnomancyAeroArt.ts`, `KinesisCryoArt.ts`, `GeomancyAlchemyArt.ts`, `PyroAstrolabeArt.ts`, `ChronoMomentumArt.ts`, `MechanoAstrosophyArt.ts`) following every rule in `docs/CODEX_3D_ART_SPEC.md` (100% MIT procedural Three.js + CanvasTexture + InstancedMesh, zero physics collider changes, clear walkable top centers, >=0.08m offsets for zero Z-fighting, 60+ FPS material sharing).
2. Register all 7 decorators in `SCHOOL_DECORATORS` inside `src/world/aesthetics/index.ts`.
3. Run `npm run build` after each module to guarantee zero TypeScript or Vite errors, and update each ticket (`FLC-36`..`FLC-42`) to `done` via `~/go/bin/kf move <ID> done -note "..."`.
```
