import {
  type ActionName,
  type InputProfile,
  type InputSnapshot,
  getActionGlyph,
} from '../input/InputState';

const HUD_ACTIONS: Array<{ action: ActionName; label: string }> = [
  { action: 'swing', label: 'Swing' },
  { action: 'slide', label: 'Slide' },
  { action: 'jump', label: 'Jump' },
  { action: 'zip', label: 'Zip' },
  { action: 'boost', label: 'Boost' },
];

/**
 * Lightweight, DOM-minimal HUD displaying the active input device
 * (Switch Pro Controller / Gamepad / KB+M), pointer-lock hint, and live action glyphs.
 */
export class InputHud {
  private readonly deviceEl: HTMLElement | null;
  private readonly hintEl: HTMLElement | null;
  private readonly axesEl: HTMLElement | null;
  private readonly actionPills = new Map<
    ActionName,
    { root: HTMLElement; glyph: HTMLElement }
  >();

  private lastProfile: InputProfile | null = null;
  private lastDeviceText = '';
  private lastHintText = '';

  constructor() {
    this.deviceEl = document.querySelector<HTMLElement>('#hud-device');
    this.hintEl = document.querySelector<HTMLElement>('#hud-hint');
    this.axesEl = document.querySelector<HTMLElement>('#hud-axes');

    const bar = document.querySelector<HTMLElement>('#hud-actions');
    if (bar) {
      bar.replaceChildren();
      for (const { action, label } of HUD_ACTIONS) {
        const pill = document.createElement('div');
        pill.className = 'action-pill';

        const glyph = document.createElement('kbd');
        glyph.className = 'action-glyph';
        glyph.textContent = getActionGlyph(action, 'kbm');

        const text = document.createElement('span');
        text.className = 'action-label';
        text.textContent = label;

        pill.append(glyph, text);
        bar.append(pill);
        this.actionPills.set(action, { root: pill, glyph });
      }
    }
  }

  public update(input: Readonly<InputSnapshot>): void {
    // 1. Device badge
    let deviceText = 'Keyboard & Mouse';
    if (input.profile === 'switch-pro') {
      deviceText = 'Switch Pro Controller';
    } else if (input.profile === 'generic-gamepad') {
      deviceText = 'Gamepad';
    } else if (input.gamepadConnected) {
      deviceText = 'KB+M (Controller Ready)';
    }

    if (this.deviceEl && deviceText !== this.lastDeviceText) {
      this.deviceEl.textContent = deviceText;
      this.lastDeviceText = deviceText;
    }

    // 2. Pointer lock / controller hint
    let hintText = '';
    if (input.activeDevice === 'kbm' && !input.pointerLocked) {
      hintText = 'Click viewport to lock mouse · or press any controller button';
    } else if (input.activeDevice === 'kbm' && input.pointerLocked) {
      hintText = 'Esc to unlock mouse';
    }
    if (this.hintEl && hintText !== this.lastHintText) {
      this.hintEl.textContent = hintText;
      this.hintEl.hidden = hintText.length === 0;
      this.lastHintText = hintText;
    }

    // 3. Action glyphs on profile switch
    if (input.profile !== this.lastProfile) {
      for (const [action, els] of this.actionPills) {
        els.glyph.textContent = getActionGlyph(action, input.profile);
      }
      this.lastProfile = input.profile;
    }

    // 4. Active pressed highlight
    for (const [action, els] of this.actionPills) {
      els.root.classList.toggle('is-active', input.actions[action].pressed);
    }

    // 5. Compact live stick/axis telemetry
    if (this.axesEl) {
      const mx = input.moveX.toFixed(2);
      const my = input.moveY.toFixed(2);
      const lx = input.lookX.toFixed(2);
      const ly = input.lookY.toFixed(2);
      this.axesEl.textContent = `MOVE (${mx}, ${my}) · LOOK (${lx}, ${ly})`;
    }
  }
}
