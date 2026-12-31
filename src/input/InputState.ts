export type InputDeviceType = 'kbm' | 'gamepad';

export type InputProfile =
  | 'kbm'
  | 'playstation'
  | 'xbox'
  | 'switch-pro'
  | 'generic-gamepad';

export const ACTION_NAMES = [
  'jump',
  'primary',
  'secondary',
  'utility',
  'dive',
  'faceLeft',
  'faceRight',
  'modeWheel',
  'slowMo',
  'recenter',
  'reset',
] as const;

export type ActionName = (typeof ACTION_NAMES)[number];

export interface ActionState {
  /** Currently held down during this simulation tick. */
  pressed: boolean;
  /** Transitioned from up -> down since the previous simulation tick. */
  justPressed: boolean;
  /** Transitioned from down -> up since the previous simulation tick. */
  justReleased: boolean;
  /** Analog pressure [0..1] (digital buttons report 0 or 1). */
  value: number;
}

export interface InputSnapshot {
  /** Movement X [-1..1] (left = -1, right = +1). */
  moveX: number;
  /** Movement Y [-1..1] (forward = +1, backward = -1). */
  moveY: number;
  /** Look X delta/rate (right = +). Normalized stick [-1..1] or scaled mouse delta. */
  lookX: number;
  /** Look Y delta/rate (up = +). Normalized stick [-1..1] or scaled mouse delta. */
  lookY: number;
  /** True when lookX/lookY came from mouse delta this tick rather than continuous stick rate. */
  lookIsDelta: boolean;

  /** Direct keyboard mode quick-select index [0..11], or -1 if none pressed this tick. */
  quickModeIndex: number;
  /**
   * Face button pressed this tick in physical diamond order:
   * 0 = Top (△ / Y / X), 1 = Right (◯ / B / A), 2 = Bottom (✕ / A / B), 3 = Left (◻ / X / Y), -1 = none.
   */
  faceJustPressed: -1 | 0 | 1 | 2 | 3;

  activeDevice: InputDeviceType;
  profile: InputProfile;
  gamepadConnected: boolean;
  gamepadName: string;
  pointerLocked: boolean;

  actions: Record<ActionName, ActionState>;
}

const GLYPHS: Record<InputProfile, Record<ActionName, string>> = {
  playstation: {
    jump: '✕',
    primary: 'R2',
    secondary: 'L2',
    utility: 'R1',
    dive: 'L3',
    faceLeft: '◻',
    faceRight: '◯',
    modeWheel: 'L1',
    slowMo: '△',
    recenter: 'R3',
    reset: 'Share',
  },
  xbox: {
    jump: 'A',
    primary: 'RT',
    secondary: 'LT',
    utility: 'RB',
    dive: 'LS',
    faceLeft: 'X',
    faceRight: 'B',
    modeWheel: 'LB',
    slowMo: 'Y',
    recenter: 'RS',
    reset: 'View',
  },
  'switch-pro': {
    jump: 'B',
    primary: 'ZR',
    secondary: 'ZL',
    utility: 'R',
    dive: 'L3',
    faceLeft: 'Y',
    faceRight: 'A',
    modeWheel: 'L',
    slowMo: 'X',
    recenter: 'R3',
    reset: '−',
  },
  'generic-gamepad': {
    jump: '▼',
    primary: 'R2',
    secondary: 'L2',
    utility: 'R1',
    dive: 'L3',
    faceLeft: '◀',
    faceRight: '▶',
    modeWheel: 'L1',
    slowMo: '▲',
    recenter: 'R3',
    reset: 'Back',
  },
  kbm: {
    jump: 'Space',
    primary: 'LMB / E',
    secondary: 'RMB',
    utility: 'Q',
    dive: 'Shift / C',
    faceLeft: 'Z',
    faceRight: 'X',
    modeWheel: 'Tab',
    slowMo: 'F / Alt',
    recenter: 'V',
    reset: 'R',
  },
};

/** Physical diamond face-button labels [Top, Right, Bottom, Left] per controller family. */
const FACE_DIAMOND_GLYPHS: Record<InputProfile, readonly [string, string, string, string]> = {
  playstation: ['△', '◯', '✕', '◻'],
  xbox: ['Y', 'B', 'A', 'X'],
  'switch-pro': ['X', 'A', 'B', 'Y'],
  'generic-gamepad': ['▲', '▶', '▼', '◀'],
  kbm: ['I', 'L', 'K', 'J'],
};

export function getActionGlyph(action: ActionName, profile: InputProfile): string {
  return GLYPHS[profile][action];
}

export function getFaceDiamondGlyphs(
  profile: InputProfile,
): readonly [string, string, string, string] {
  return FACE_DIAMOND_GLYPHS[profile];
}

export function createEmptySnapshot(): InputSnapshot {
  const actions = {} as Record<ActionName, ActionState>;
  for (const name of ACTION_NAMES) {
    actions[name] = {
      pressed: false,
      justPressed: false,
      justReleased: false,
      value: 0,
    };
  }

  return {
    moveX: 0,
    moveY: 0,
    lookX: 0,
    lookY: 0,
    lookIsDelta: false,
    quickModeIndex: -1,
    faceJustPressed: -1,
    activeDevice: 'kbm',
    profile: 'kbm',
    gamepadConnected: false,
    gamepadName: '',
    pointerLocked: false,
    actions,
  };
}
