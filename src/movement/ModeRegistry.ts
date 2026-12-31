import { stepBaseLocomotion } from './BaseLocomotion';
import type {
  FaceSlot,
  ModeBank,
  ModeContext,
  ModeControlLabels,
  ModeId,
  MovementMode,
} from './MovementMode';

interface PlaceholderSpec {
  id: ModeId;
  name: string;
  shortName: string;
  bank: ModeBank;
  faceSlot: FaceSlot;
  color: string;
  accentColor: string;
  controls: ModeControlLabels;
}

function createPlaceholderMode(spec: PlaceholderSpec): MovementMode {
  return {
    ...spec,
    implemented: false,
    onEnter() {},
    onExit() {},
    fixedUpdate(simDt: number, ctx: ModeContext) {
      stepBaseLocomotion(simDt, ctx);
    },
  };
}

/**
 * 12-mode roster mapped to 3 stick banks (Left / Center / Right) x 4 face buttons (X / A / B / Y).
 * - Center (Neutral): Web Swing (X), Skate/Ski (A), Wingsuit (B), Parkour (Y)
 * - Left (Stick ←):   Spin/Rail (X), Blink (A),     Gravity (B),  Kart (Y)
 * - Right (Stick →):  Bounce Gel (X), Rocket (A),   Jet-Boost (B), Burrow (Y)
 */
export function createDefaultModes(): MovementMode[] {
  return [
    // --- CENTER BANK (Stick Neutral) ---
    createPlaceholderMode({
      id: 'web-swing',
      name: 'Web Swing',
      shortName: 'Swing',
      bank: 0,
      faceSlot: 0,
      color: '#ef4444',
      accentColor: '#fca5a5',
      controls: { primary: 'Swing', secondary: 'Dive', utility: 'Zip' },
    }),
    createPlaceholderMode({
      id: 'skate-ski',
      name: 'Skate / Ski',
      shortName: 'Skate',
      bank: 0,
      faceSlot: 1,
      color: '#06b6d4',
      accentColor: '#67e8f9',
      controls: { primary: 'Push', secondary: 'Ski', utility: 'Slide' },
    }),
    createPlaceholderMode({
      id: 'wingsuit',
      name: 'Wingsuit',
      shortName: 'Wingsuit',
      bank: 0,
      faceSlot: 2,
      color: '#3b82f6',
      accentColor: '#93c5fd',
      controls: { primary: 'Boost', secondary: 'Chute', utility: 'Dive' },
    }),
    createPlaceholderMode({
      id: 'parkour',
      name: 'Parkour',
      shortName: 'Parkour',
      bank: 0,
      faceSlot: 3,
      color: '#f97316',
      accentColor: '#fdba74',
      controls: { primary: 'Vault', secondary: 'Slide', utility: 'Turn' },
    }),

    // --- LEFT BANK (Stick Left) ---
    createPlaceholderMode({
      id: 'sonic-rail',
      name: 'Spin / Rail',
      shortName: 'Spin',
      bank: -1,
      faceSlot: 0,
      color: '#6366f1',
      accentColor: '#a5b4fc',
      controls: { primary: 'Spin', secondary: 'Grind', utility: 'Boost' },
    }),
    createPlaceholderMode({
      id: 'blink',
      name: 'Blink',
      shortName: 'Blink',
      bank: -1,
      faceSlot: 1,
      color: '#a855f7',
      accentColor: '#d8b4fe',
      controls: { primary: 'Blink', secondary: 'Redirect', utility: 'Warp' },
    }),
    createPlaceholderMode({
      id: 'gravity-shift',
      name: 'Gravity',
      shortName: 'Gravity',
      bank: -1,
      faceSlot: 2,
      color: '#ec4899',
      accentColor: '#f9a8d4',
      controls: { primary: 'Shift', secondary: 'Zero-G', utility: 'Reset' },
    }),
    createPlaceholderMode({
      id: 'summon-kart',
      name: 'Kart',
      shortName: 'Kart',
      bank: -1,
      faceSlot: 3,
      color: '#f59e0b',
      accentColor: '#fcd34d',
      controls: { primary: 'Drive', secondary: 'Drift', utility: 'Turbo' },
    }),

    // --- RIGHT BANK (Stick Right) ---
    createPlaceholderMode({
      id: 'bounce-gel',
      name: 'Bounce Gel',
      shortName: 'Gel',
      bank: 1,
      faceSlot: 0,
      color: '#84cc16',
      accentColor: '#bef264',
      controls: { primary: 'Gel', secondary: 'Pound', utility: 'Clear' },
    }),
    createPlaceholderMode({
      id: 'impulse-rocket',
      name: 'Rocket',
      shortName: 'Rocket',
      bank: 1,
      faceSlot: 1,
      color: '#eab308',
      accentColor: '#fde047',
      controls: { primary: 'Rocket', secondary: 'Impulse', utility: 'Detonate' },
    }),
    createPlaceholderMode({
      id: 'jet-boost',
      name: 'Jet-Boost',
      shortName: 'Jet',
      bank: 1,
      faceSlot: 2,
      color: '#14b8a6',
      accentColor: '#5eead4',
      controls: { primary: 'Thrust', secondary: 'Hover', utility: 'Dash' },
    }),
    createPlaceholderMode({
      id: 'burrow-dig',
      name: 'Burrow Dig',
      shortName: 'Burrow',
      bank: 1,
      faceSlot: 3,
      color: '#d97706',
      accentColor: '#fbbf24',
      controls: { primary: 'Drill', secondary: 'Boost', utility: 'Pop' },
    }),
  ];
}
