# Falcon — Agent & Codex Operating Guide

**Falcon** is an MIT-licensed, zero-engine TypeScript + Three.js + Vite 3D movement sandbox featuring **12 Schools of Locomotion Magic** across the high-density **3.5 km Arcana Conservatory** (Giant Forest + 4 Cross-Valley Bridges + Grand Castle up to `+460m`).

## 1. Low-Token Context Discipline (Wave 2: `FLC-36`–`FLC-43` 3D Art Passes)
- **Start Here First:** Read `docs/CODEX_3D_ART_SPEC.md`, `src/world/WorldTypes.ts`, `src/world/SchoolPalettes.ts`, and `src/world/aesthetics/index.ts`.
- **Do NOT** read or modify `src/physics/*` or `src/movement/*` during 3D art passes — all `2,105` semantic `LandmarkAnchor`s and `3,445+` GPU-batched course blocks already have locked, physics-verified colliders in `CollisionWorld`.
- Only read `src/core/SceneShell.ts` and `src/world/npcs/NpcSystem.ts` when working on `FLC-43` (Player Locomotion Wizard Rig & 37 NPC Character Props).

## 2. Architecture & Performance Guardrails (60+ FPS, MIT Only)
- **100% Procedural Three.js (MIT/Apache-2.0 only):** Use `BufferGeometry`, `ExtrudeGeometry`, `LatheGeometry`, `TubeGeometry`, `THREE.CanvasTexture`, and `THREE.InstancedMesh`. Zero external 3D asset files, URLs, or non-MIT packages.
- **Hero vs. GPU-Batched `LandmarkAnchor`s:**
  - **Hero Landmarks (`a.visualGroup.children.length > 0`):** Guard `const baseMesh = a.visualGroup.children[0] as THREE.Mesh | undefined; if (baseMesh?.isMesh)` to apply procedural `CanvasTexture` materials, and append ornate child meshes to `a.visualGroup`.
  - **Batched Course Blocks (`a.visualGroup.children.length === 0`):** Base geometry is already in a fast GPU `InstancedMesh`. Do NOT add dozens of unbatched `THREE.Mesh` children to every small course block — emit school-wide `THREE.InstancedMesh`es onto `scene` (using `a.center`, `a.size`, `a.rotationY`) so total world draw calls stay `< 320`.
- **Never Transform `a.visualGroup`:** Never alter `a.visualGroup.position`, `quaternion`, or `scale`, keep walkable top decks/swim-fins/grapnel-lips clear, and offset decals/trim by `>= 0.08m` to prevent Z-fighting.

## 3. Build Gate, Kingfisher Board & Git Hygiene
- **Build Gate:** Always run `npm run build` (`tsc --noEmit && vite build`) and fix any TypeScript/Vite errors before finishing a task.
- **Kingfisher CLI (`~/go/bin/kf`):** Sync ticket state (`~/go/bin/kf move <ID> active -note "..."` -> `~/go/bin/kf move <ID> done -note "..."`; note Go CLI flags come *before* positional arguments).
- **Never Commit Local Excluded Files:** Never stage or commit `.kingfisher.yaml` or `research/`.
