import { BlinkMode } from './modes/BlinkMode';
import { BounceGelMode } from './modes/BounceGelMode';
import { BurrowDigMode } from './modes/BurrowDigMode';
import { GravityShiftMode } from './modes/GravityShiftMode';
import { ImpulseRocketMode } from './modes/ImpulseRocketMode';
import { JetBoostMode } from './modes/JetBoostMode';
import { ParkourMode } from './modes/ParkourMode';
import { SkateSkiMode } from './modes/SkateSkiMode';
import { SonicRailMode } from './modes/SonicRailMode';
import { SummonKartMode } from './modes/SummonKartMode';
import { WebSwingMode } from './modes/WebSwingMode';
import { WingsuitMode } from './modes/WingsuitMode';
import type { MovementMode } from './MovementMode';

/**
 * Complete 12-mode roster mapped to 3 stick banks (Left / Center / Right) x 4 face buttons.
 * - Center (Neutral): Web Swing (△), Float/Ski (◯), Wingsuit (✕), Parkour (◻)
 * - Left (Stick ←):   Spin/Rail (△), Blink (◯),     Gravity (✕),  Kart (◻)
 * - Right (Stick →):  Bounce Gel (△), Rocket (◯),   Jet-Boost (✕), Burrow (◻)
 */
export function createDefaultModes(): MovementMode[] {
  return [
    // --- CENTER BANK (Stick Neutral) ---
    new WebSwingMode(),
    new SkateSkiMode(),
    new WingsuitMode(),
    new ParkourMode(),

    // --- LEFT BANK (Stick Left) ---
    new SonicRailMode(),
    new BlinkMode(),
    new GravityShiftMode(),
    new SummonKartMode(),

    // --- RIGHT BANK (Stick Right) ---
    new BounceGelMode(),
    new ImpulseRocketMode(),
    new JetBoostMode(),
    new BurrowDigMode(),
  ];
}
