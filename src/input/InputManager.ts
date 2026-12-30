import {
  ACTION_NAMES,
  type ActionName,
  type InputDeviceType,
  type InputProfile,
  type InputSnapshot,
  createEmptySnapshot,
} from './InputState';

export interface InputManagerOptions {
  /** Inner radial stick deadzone (default 0.14 — filters Switch Pro center drift). */
  stickDeadzoneInner?: number;
  /** Outer radial stick deadzone (default 0.95 — ensures full 1.0 reach on diagonals). */
  stickDeadzoneOuter?: number;
  /** Move stick response exponent (default 1.15). */
  moveCurve?: number;
  /** Look stick response exponent (default 1.35). */
  lookCurve?: number;
  /** Analog trigger activation threshold (default 0.15). */
  triggerThreshold?: number;
  /** Mouse look sensitivity multiplier (default 0.0022 rad/px equivalent). */
  mouseSensitivity?: number;
  /** Invert Y look axis (default false). */
  invertLookY?: boolean;
}

const SWITCH_PRO_REGEX = /pro controller|nintendo|057e/i;

/**
 * Applies a scaled radial deadzone + exponential response curve to a 2D stick vector.
 * Eliminates axial snapping and handles Switch Pro Controller center drift cleanly.
 */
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
 * Unified dual-input manager supporting:
 * 1. Nintendo Switch Pro Controller (and any standard Web Gamepad) on macOS/desktop
 * 2. Pointer Lock Keyboard & Mouse
 *
 * Designed for deterministic fixed-timestep polling: mouse deltas and quick key/button
 * presses are latched between ticks and consumed cleanly on each `poll()` call.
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

  private activeDevice: InputDeviceType = 'kbm';
  private activeGamepadIndex: number | null = null;
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;

  // Scratch vectors to keep poll() zero-allocation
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

  /** Request Pointer Lock on the canvas for Keyboard & Mouse look control. */
  public requestPointerLock(): void {
    if (document.pointerLockElement !== this.canvas) {
      this.canvas.requestPointerLock?.();
    }
  }

  /** Poll all devices and return the latest zero-allocation InputSnapshot for this fixed tick. */
  public poll(): Readonly<InputSnapshot> {
    const gp = this.getActiveGamepad();
    const gpConnected = gp !== null;
    const isSwitchPro = gpConnected && SWITCH_PRO_REGEX.test(gp.id);

    // 1. Sample Gamepad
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
        -rawLY, // Web Gamepad Y is down = +1; convert to forward = +1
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
      const gpVal = gp ? this.readGamepadAction(gp, action) : 0;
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

    // 5. Merge Move & Look axes cleanly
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
    let profile: InputProfile = 'kbm';
    if (this.activeDevice === 'gamepad' && gpConnected) {
      profile = isSwitchPro ? 'switch-pro' : 'generic-gamepad';
    }

    this.snapshot.activeDevice = this.activeDevice;
    this.snapshot.profile = profile;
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
   * Standard Web Gamepad mapping tailored for Nintendo Switch Pro Controller:
   *  buttons[0] = Bottom face (Switch B) -> Jump
   *  buttons[1] = Right face  (Switch A) -> Slide / Crouch (alt)
   *  buttons[2] = Left face   (Switch Y) -> Recenter Camera
   *  buttons[4] = Left bumper (Switch L) -> Boost / Skate Push
   *  buttons[5] = Right bumper(Switch R) -> Web-Zip / Point Launch
   *  buttons[6] = Left trigger(Switch ZL)-> Slide / Crouch
   *  buttons[7] = Right trigger(Switch ZR)-> Swing / Grapple
   *  buttons[8] = Select/Minus           -> Reset Position
   *  buttons[10]= L3                     -> Boost / Skate Push (alt)
   */
  private readGamepadAction(gp: Gamepad, action: ActionName): number {
    const btn = (index: number): number => {
      const b = gp.buttons[index];
      if (!b) return 0;
      return b.pressed ? Math.max(b.value, 1) : b.value;
    };

    switch (action) {
      case 'jump':
        return btn(0);
      case 'swing':
        return btn(7);
      case 'slide':
        return Math.max(btn(6), btn(1));
      case 'zip':
        return btn(5);
      case 'boost':
        return Math.max(btn(4), btn(10));
      case 'recenter':
        return btn(2);
      case 'reset':
        return btn(8);
    }
  }

  private readKbmAction(action: ActionName): number {
    switch (action) {
      case 'jump':
        return this.keysDown.has('Space') ? 1 : 0;
      case 'swing':
        return this.mouseButtonsDown.has(0) || this.keysDown.has('KeyE') ? 1 : 0;
      case 'slide':
        return this.keysDown.has('ShiftLeft') ||
          this.keysDown.has('ShiftRight') ||
          this.keysDown.has('KeyC') ||
          this.keysDown.has('ControlLeft')
          ? 1
          : 0;
      case 'zip':
        return this.mouseButtonsDown.has(2) || this.keysDown.has('KeyQ') ? 1 : 0;
      case 'boost':
        return this.keysDown.has('KeyF') ? 1 : 0;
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
        return 'swing';
      case 'ShiftLeft':
      case 'ShiftRight':
      case 'KeyC':
      case 'ControlLeft':
        return 'slide';
      case 'KeyQ':
        return 'zip';
      case 'KeyF':
        return 'boost';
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
    // Clamp absurd spikes that occasionally happen on pointer lock acquisition
    const dx = Math.max(-250, Math.min(250, event.movementX));
    const dy = Math.max(-250, Math.min(250, event.movementY));
    this.mouseDeltaX += dx;
    this.mouseDeltaY += dy;
    this.activeDevice = 'kbm';
  };

  private readonly onMouseDown = (event: MouseEvent): void => {
    if (document.pointerLockElement !== this.canvas) return;
    if (!this.mouseButtonsDown.has(event.button)) {
      if (event.button === 0) this.latchedPresses.add('swing');
      if (event.button === 2) this.latchedPresses.add('zip');
    }
    this.mouseButtonsDown.add(event.button);
    this.activeDevice = 'kbm';
  };

  private readonly onMouseUp = (event: MouseEvent): void => {
    this.mouseButtonsDown.delete(event.button);
  };
}
