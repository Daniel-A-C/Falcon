export type InputDeviceType = 'kbm' | 'gamepad';

export type InputProfile = 'kbm' | 'switch-pro' | 'generic-gamepad';

export const ACTION_NAMES = [
  'jump',
  'swing',
  'slide',
  'zip',
  'boost',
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

  activeDevice: InputDeviceType;
  profile: InputProfile;
  gamepadConnected: boolean;
  gamepadName: string;
  pointerLocked: boolean;

  actions: Record<ActionName, ActionState>;
}

const GLYPHS: Record<InputProfile, Record<ActionName, string>> = {
  'switch-pro': {
    jump: 'B',
    swing: 'ZR',
    slide: 'ZL / A',
    zip: 'R',
    boost: 'L',
    recenter: 'Y',
    reset: '−',
  },
  'generic-gamepad': {
    jump: 'A',
    swing: 'RT',
    slide: 'LT / B',
    zip: 'RB',
    boost: 'LB',
    recenter: 'X',
    reset: 'Back',
  },
  kbm: {
    jump: 'Space',
    swing: 'LMB / E',
    slide: 'Shift / C',
    zip: 'RMB / Q',
    boost: 'F',
    recenter: 'V',
    reset: 'R',
  },
};

export function getActionGlyph(action: ActionName, profile: InputProfile): string {
  return GLYPHS[profile][action];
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
    activeDevice: 'kbm',
    profile: 'kbm',
    gamepadConnected: false,
    gamepadName: '',
    pointerLocked: false,
    actions,
  };
}
