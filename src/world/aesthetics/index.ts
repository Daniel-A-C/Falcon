import type { SchoolDecoratorFn } from '../WorldTypes';

/**
 * Wave 2 (`[Codex 3D]`) Plug-and-Play School Aesthetic Decorator Registry!
 *
 * Each Wave 2 ticket (`FLC-36`..`FLC-42`) creates ONE isolated `< 250`-line decorator file
 * in `src/world/aesthetics/` and appends its `SchoolDecoratorFn` here:
 * - `FLC-36`: `RedwoodCastleEnvArt.ts` (Giant Redwood bark/foliage, sky atmosphere & base Castle stone)
 * - `FLC-37`: `ArachnomancyAeroArt.ts` (Art Nouveau & Solarpunk)
 * - `FLC-38`: `KinesisCryoArt.ts` (Brutalist Skate-Zine & Frutiger Aero)
 * - `FLC-39`: `GeomancyAlchemyArt.ts` (Cottagecore/Goblincore & Memphis 80s Toybox)
 * - `FLC-40`: `PyroAstrolabeArt.ts` (Art Deco & Cassette Futurism / Retro-NASA)
 * - `FLC-41`: `ChronoMomentumArt.ts` (Y2K Vaporwave & 90s Dreamcast Arcade)
 * - `FLC-42`: `MechanoAstrosophyArt.ts` (Dieselpunk, Escher Liminal & Dual-School Blend Corridors)
 */
export const SCHOOL_DECORATORS: readonly SchoolDecoratorFn[] = [];
