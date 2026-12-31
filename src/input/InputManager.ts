import {
  ACTION_NAMES,
  type ActionName,
  type InputDeviceType,
  type InputProfile,
  type InputSnapshot,
  createEmptySnapshot,
} from './InputState';

export interface InputManagerOptions {
  stickDeadzoneInner?: number;
  stickDeadzoneOuter?: number;
  moveCurve?: number;
  lookCurve?: number;
  triggerThreshold?: number;
  mouseSensitivity?: number;
  invertLookY?: boolean;
}

const SWITCH_PRO_REGEX = /pro controller|nintendo|057e|joy-con/i;
const PLAYSTATION_REGEX = /dualsense|dualshock|sony|054c|wireless controller|ps4|ps5/i;
const XBOX_REGEX = /xbox|xinput|045e|microsoft/i;

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /mac/i.test(navigator.platform || navigator.userAgent);

const QUICK_MODE_KEYS: Record<string, number> = {
  Digit1: 0,
  Digit2: 1,
  Digit3: 2,
  Digit4: 3,
  Digit5: 4,
  Digit6: 5,
  Digit7: 6,
  Digit8: 7,
  Digit9: 8,
  Digit0: 9,
  Minus: 10,
  Equal: 11,
};

function detectGamepadProfile(id: string): Exclude<InputProfile, 'kbm'> {
  if (SWITCH_PRO_REGEX.test(id)) return 'switch-pro';
  if (PLAYSTATION_REGEX.test(id)) return 'playstation';
  if (XBOX_REGEX.test(id)) return 'xbox';
  return 'generic-gamepad';
}

/**
 * Returns the Web Gamepad button indices for physical diamond positions
 * [Top, Right, Bottom, Left].
 *
 * Standard mapping (PlayStation / Xbox / Windows): [3, 1, 0, 2].
 * macOS Nintendo Switch Pro HID/GameController layer swaps A/B (0<->1) and X/Y (2<->3),
 * so physical [Top=X, Right=A, Bottom=B, Left=Y] maps to [2, 0, 1, 3].
 */
function getPhysicalFaceIndices(
  profile: Exclude<InputProfile, 'kbm'>,
): readonly [number, number, number, number] {
  if (profile === 'switch-pro' && IS_MAC) {
    return [2, 0, 1, 3];
  }
  return [3, 1, 0, 2];
}

function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  inner: number,
  outer: number,
  curve: number,
  out: { x: number; y: number },
): void {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= inner || mag === 0) {
    out.x = 0;
    out.y = 0;
    return;
  }

  const clamped = Math.min(mag, outer);
  const normalized = (clamped - inner) / Math.max(0.0001, outer - inner);
  const curved = Math.pow(Math.min(1, Math.max(0, normalized)), curve);
  const scale = curved / mag;

  out.x = rawX * scale;
  out.y = rawY * scale;
}

/**
 * Unified dual-input manager supporting PlayStation, Xbox, Nintendo Switch Pro,
 * generic gamepads, and Pointer Lock Keyboard & Mouse.
 */
export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private readonly deadzoneInner: number;
  private readonly deadzoneOuter: number;
  private readonly moveCurve: number;
  private readonly lookCurve: number;
  private readonly triggerThreshold: number;
  private readonly mouseSensitivity: number;
  private readonly invertLookY: boolean;

  private readonly snapshot: InputSnapshot = createEmptySnapshot();
  private readonly keysDown = new Set<string>();
  private readonly mouseButtonsDown = new Set<number>();
  private readonly latchedPresses = new Set<ActionName>();
  private latchedQuickMode = -1;
  private latchedFaceButton: -1 | 0 | 1 | 2 | 3 = -1;
  private readonly prevGpFace = [false, false, false, false];

  private activeDevice: InputDeviceType = 'kbm';
  private activeGamepadIndex: number | null = null;
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;

  private readonly stickLeft = { x: 0, y: 0 };
  private readonly stickRight = { x: 0, y: 0 };

  constructor(canvas: HTMLCanvasElement, options: InputManagerOptions = {}) {
    this.canvas = canvas;
    this.deadzoneInner = options.stickDeadzoneInner ?? 0.14;
    this.deadzoneOuter = options.stickDeadzoneOuter ?? 0.95;
    this.moveCurve = options.moveCurve ?? 1.15;
    this.lookCurve = options.lookCurve ?? 1.35;
    this.triggerThreshold = options.triggerThreshold ?? 0.15;
    this.mouseSensitivity = options.mouseSensitivity ?? 0.0022;
    this.invertLookY = options.invertLookY ?? false;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('gamepadconnected', this.onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);

    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('click', this.onCanvasClick);

    this.scanConnectedGamepads();
  }

  public requestPointerLock(): void {
    if (document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock?.();
    }
  }

  public poll(): Readonly<InputSnapshot> {
    const gp = this.getActiveGamepad();
    const gpConnected = gp !== null;
    const gpProfile: Exclude<InputProfile, 'kbm'> = gp
      ? detectGamepadProfile(gp.id)
      : 'generic-gamepad';
    const faceIndices = getPhysicalFaceIndices(gpProfile);

    // 1. Sample Gamepad sticks
    let gpMoveX = 0;
    let gpMoveY = 0;
    let gpLookX = 0;
    let gpLookY = 0;
    let gpAnyInput = false;

    if (gp) {
      const rawLX = gp.axes[0] ?? 0;
      const rawLY = gp.axes[1] ?? 0;
      const rawRX = gp.axes[2] ?? 0;
      const rawRY = gp.axes[3] ?? 0;

      applyRadialDeadzone(
        rawLX,
        -rawLY,
        this.deadzoneInner,
        this.deadzoneOuter,
        this.moveCurve,
        this.stickLeft,
      );
      applyRadialDeadzone(
        rawRX,
        -rawRY,
        this.deadzoneInner,
        this.deadzoneOuter,
        this.lookCurve,
        this.stickRight,
      );

      gpMoveX = this.stickLeft.x;
      gpMoveY = this.stickLeft.y;
      gpLookX = this.stickRight.x;
      gpLookY = this.invertLookY ? -this.stickRight.y : this.stickRight.y;

      if (
        Math.abs(gpMoveX) > 0 ||
        Math.abs(gpMoveY) > 0 ||
        Math.abs(gpLookX) > 0 ||
        Math.abs(gpLookY) > 0
      ) {
        gpAnyInput = true;
      }
    }

    // 2. Sample Keyboard & Mouse movement
    let kbMoveX = 0;
    let kbMoveY = 0;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) kbMoveX += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) kbMoveX -= 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) kbMoveY += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) kbMoveY -= 1;

    const kbLen = Math.hypot(kbMoveX, kbMoveY);
    if (kbLen > 1) {
      kbMoveX /= kbLen;
      kbMoveY /= kbLen;
    }

    const mouseDX = this.mouseDeltaX;
    const mouseDY = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;

    // 3. Evaluate Actions (union of Gamepad + KB/M)
    for (const action of ACTION_NAMES) {
      const gpVal = gp ? this.readGamepadAction(gp, action, faceIndices) : 0;
      const kbmVal = this.readKbmAction(action);

      if (gpVal >= this.triggerThreshold) {
        gpAnyInput = true;
      }

      const value = Math.max(gpVal, kbmVal);
      const isDown = value >= this.triggerThreshold;
      const latched = this.latchedPresses.has(action);

      const state = this.snapshot.actions[action];
      const wasPressed = state.pressed;
      const nowPressed = isDown || latched;

      state.pressed = nowPressed;
      state.justPressed = (!wasPressed && nowPressed) || latched;
      state.justReleased = wasPressed && !nowPressed;
      state.value = Math.max(value, latched ? 1 : 0);
    }
    this.latchedPresses.clear();

    this.snapshot.quickModeIndex = this.latchedQuickMode;
    this.latchedQuickMode = -1;

    // Physical diamond face-button edge detection: 0=Top, 1=Right, 2=Bottom, 3=Left
    let facePressed: -1 | 0 | 1 | 2 | 3 = this.latchedFaceButton;
    this.latchedFaceButton = -1;
    if (gp) {
      for (let slot = 0 as 0 | 1 | 2 | 3; slot < 4; slot = (slot + 1) as 0 | 1 | 2 | 3) {
        const b = gp.buttons[faceIndices[slot]];
        const down = Boolean(b && (b.pressed || b.value >= this.triggerThreshold));
        if (down && !this.prevGpFace[slot]) {
          facePressed = slot;
          gpAnyInput = true;
        }
        this.prevGpFace[slot] = down;
      }
    } else {
      this.prevGpFace[0] = false;
      this.prevGpFace[1] = false;
      this.prevGpFace[2] = false;
      this.prevGpFace[3] = false;
    }
    this.snapshot.faceJustPressed = facePressed;

    // 4. Hot-swap active device
    if (gpAnyInput) {
      this.activeDevice = 'gamepad';
    } else if (
      kbMoveX !== 0 ||
      kbMoveY !== 0 ||
      mouseDX !== 0 ||
      mouseDY !== 0
    ) {
      this.activeDevice = 'kbm';
    }

    // 5. Merge Move & Look axes
    const useGpMove = Math.abs(gpMoveX) > 0 || Math.abs(gpMoveY) > 0;
    this.snapshot.moveX = useGpMove ? gpMoveX : kbMoveX;
    this.snapshot.moveY = useGpMove ? gpMoveY : kbMoveY;

    if (mouseDX !== 0 || mouseDY !== 0) {
      this.snapshot.lookX = mouseDX * this.mouseSensitivity;
      this.snapshot.lookY =
        (this.invertLookY ? mouseDY : -mouseDY) * this.mouseSensitivity;
      this.snapshot.lookIsDelta = true;
    } else {
      this.snapshot.lookX = gpLookX;
      this.snapshot.lookY = gpLookY;
      this.snapshot.lookIsDelta = false;
    }

    // 6. Metadata & profile
    this.snapshot.activeDevice = this.activeDevice;
    this.snapshot.profile =
      this.activeDevice === 'gamepad' && gpConnected ? gpProfile : 'kbm';
    this.snapshot.gamepadConnected = gpConnected;
    this.snapshot.gamepadName = gp?.id ?? '';
    this.snapshot.pointerLocked = document.pointerLockElement === this.canvas;

    return this.snapshot;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('gamepadconnected', this.onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.onGamepadDisconnected);

    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('click', this.onCanvasClick);
  }

  /**
   * Consistent physical layout across PlayStation, Xbox, and Nintendo Switch Pro:
   *  faceIndices = [Top, Right, Bottom, Left]
   *   Bottom (✕ / A / B)  -> Jump
   *   Right  (◯ / B / A)  -> Secondary (alt)
   *   Left   (◻ / X / Y)  -> Recenter Camera
   *   Top    (△ / Y / X)  -> Focus Slow-Mo
   *   L1 / LB / L  (4)    -> Mode Selector (Hold) / Quick-Swap (Tap)
   *   R1 / RB / R  (5)    -> Utility
   *   L2 / LT / ZL (6)    -> Secondary
   *   R2 / RT / ZR (7)    -> Primary
   *   Select / −   (8)    -> Reset
   */
  private readGamepadAction(
    gp: Gamepad,
    action: ActionName,
    faceIndices: readonly [number, number, number, number],
  ): number {
    const btn = (index: number): number => {
      const b = gp.buttons[index];
      if (!b) return 0;
      return b.pressed ? Math.max(b.value, 1) : b.value;
    };

    const [topIdx, rightIdx, bottomIdx, leftIdx] = faceIndices;

    switch (action) {
      case 'jump':
        return btn(bottomIdx);
      case 'primary':
        return btn(7);
      case 'secondary':
        return btn(6);
      case 'utility':
        return btn(5);
      case 'dive':
        return btn(10);
      case 'faceLeft':
        return btn(leftIdx);
      case 'faceRight':
        return btn(rightIdx);
      case 'modeWheel':
        return btn(4);
      case 'slowMo':
        return btn(topIdx);
      case 'recenter':
        return btn(11);
      case 'reset':
        return btn(8);
    }
  }

  private readKbmAction(action: ActionName): number {
    switch (action) {
      case 'jump':
        return this.keysDown.has('Space') ? 1 : 0;
      case 'primary':
        return this.mouseButtonsDown.has(0) || this.keysDown.has('KeyE') ? 1 : 0;
      case 'secondary':
        return this.mouseButtonsDown.has(2) ? 1 : 0;
      case 'utility':
        return this.keysDown.has('KeyQ') ? 1 : 0;
      case 'dive':
        return this.keysDown.has('ShiftLeft') ||
          this.keysDown.has('ShiftRight') ||
          this.keysDown.has('KeyC')
          ? 1
          : 0;
      case 'faceLeft':
        return this.keysDown.has('KeyZ') ? 1 : 0;
      case 'faceRight':
        return this.keysDown.has('KeyX') ? 1 : 0;
      case 'modeWheel':
        return this.keysDown.has('Tab') ? 1 : 0;
      case 'slowMo':
        return this.keysDown.has('KeyF') ||
          this.keysDown.has('AltLeft') ||
          this.keysDown.has('AltRight')
          ? 1
          : 0;
      case 'recenter':
        return this.keysDown.has('KeyV') ? 1 : 0;
      case 'reset':
        return this.keysDown.has('KeyR') ? 1 : 0;
    }
  }

  private mapKeyToAction(code: string): ActionName | null {
    switch (code) {
      case 'Space':
        return 'jump';
      case 'KeyE':
        return 'primary';
      case 'KeyQ':
        return 'utility';
      case 'ShiftLeft':
      case 'ShiftRight':
      case 'KeyC':
        return 'dive';
      case 'KeyZ':
        return 'faceLeft';
      case 'KeyX':
        return 'faceRight';
      case 'Tab':
        return 'modeWheel';
      case 'KeyF':
      case 'AltLeft':
      case 'AltRight':
        return 'slowMo';
      case 'KeyV':
        return 'recenter';
      case 'KeyR':
        return 'reset';
      default:
        return null;
    }
  }

  private getActiveGamepad(): Gamepad | null {
    if (typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();

    if (this.activeGamepadIndex !== null) {
      const preferred = pads[this.activeGamepadIndex];
      if (preferred && preferred.connected) {
        return preferred;
      }
      this.activeGamepadIndex = null;
    }

    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (pad && pad.connected) {
        this.activeGamepadIndex = i;
        return pad;
      }
    }
    return null;
  }

  private scanConnectedGamepads(): void {
    const pad = this.getActiveGamepad();
    if (pad) {
      this.activeDevice = 'gamepad';
    }
  }

  private readonly onGamepadConnected = (event: GamepadEvent): void => {
    this.activeGamepadIndex = event.gamepad.index;
    this.activeDevice = 'gamepad';
  };

  private readonly onGamepadDisconnected = (event: GamepadEvent): void => {
    if (this.activeGamepadIndex === event.gamepad.index) {
      this.activeGamepadIndex = null;
      if (!this.getActiveGamepad()) {
        this.activeDevice = 'kbm';
      }
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (
      event.code === 'Space' ||
      event.code === 'Tab' ||
      event.code === 'AltLeft' ||
      event.code === 'AltRight' ||
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight'
    ) {
      event.preventDefault();
    }

    if (!this.keysDown.has(event.code)) {
      const action = this.mapKeyToAction(event.code);
      if (action) {
        this.latchedPresses.add(action);
      }
      const quickIdx = QUICK_MODE_KEYS[event.code];
      if (quickIdx !== undefined) {
        this.latchedQuickMode = quickIdx;
      }
      if (event.code === 'KeyI' || event.code === 'ArrowUp') this.latchedFaceButton = 0;
      else if (event.code === 'KeyL' || event.code === 'ArrowRight') this.latchedFaceButton = 1;
      else if (event.code === 'KeyK' || event.code === 'ArrowDown') this.latchedFaceButton = 2;
      else if (event.code === 'KeyJ' || event.code === 'ArrowLeft') this.latchedFaceButton = 3;
    }
    this.keysDown.add(event.code);
    this.activeDevice = 'kbm';
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.code);
  };

  private readonly onWindowBlur = (): void => {
    this.keysDown.clear();
    this.mouseButtonsDown.clear();
    this.latchedPresses.clear();
    this.latchedQuickMode = -1;
    this.latchedFaceButton = -1;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
  };

  private readonly onPointerLockChange = (): void => {
    if (document.pointerLockElement !== this.canvas) {
      this.mouseButtonsDown.clear();
      this.mouseDeltaX = 0;
      this.mouseDeltaY = 0;
    }
  };

  private readonly onCanvasClick = (): void => {
    this.requestPointerLock();
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return;
    const dx = Math.max(-250, Math.min(250, event.movementX));
    const dy = Math.max(-250, Math.min(250, event.movementY));
    this.mouseDeltaX += dx;
    this.mouseDeltaY += dy;
    this.activeDevice = 'kbm';
  };

  private readonly onMouseDown = (event: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return;
    if (!this.mouseButtonsDown.has(event.button)) {
      if (event.button === 0) this.latchedPresses.add('primary');
      if (event.button === 2) this.latchedPresses.add('secondary');
    }
    this.mouseButtonsDown.add(event.button);
    this.activeDevice = 'kbm';
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    this.mouseButtonsDown.delete(event.button);
  };
}
