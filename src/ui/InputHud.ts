import {
  type ActionName,
  type InputProfile,
  type InputSnapshot,
  getActionGlyph,
} from '../input/InputState';
import type { MovementMode } from '../movement/MovementMode';

interface HudSlotDef {
  action: ActionName;
  defaultLabel: string;
}

const HUD_SLOTS: HudSlotDef[] = [
  { action: 'primary', defaultLabel: 'Primary' },
  { action: 'secondary', defaultLabel: 'Secondary' },
  { action: 'jump', defaultLabel: 'Jump' },
  { action: 'utility', defaultLabel: 'Utility' },
  { action: 'modeWheel', defaultLabel: 'Modes' },
  { action: 'slowMo', defaultLabel: 'Slow-Mo' },
];

/**
 * Clean, high-contrast game HUD with mode indicator, speed, slow-mo state,
 * device tag, and dynamic mode-specific control glyphs.
 */
export class InputHud {
  private readonly deviceEl: HTMLElement | null;
  private readonly modeEl: HTMLElement | null;
  private readonly subStateEl: HTMLElement | null;
  private readonly reticleEl: HTMLElement | null;
  private readonly speedLinesEl: HTMLElement | null;
  private readonly speedEl: HTMLElement | null;
  private readonly slowMoEl: HTMLElement | null;
  private readonly hintEl: HTMLElement | null;
  private readonly actionPills = new Map<
    ActionName,
    { root: HTMLElement; glyph: HTMLElement; label: HTMLElement }
  >();

  private lastProfile: InputProfile | null = null;
  private lastModeId = '';
  private lastSubState = '';
  private lastDeviceText = '';
  private lastHintVisible = true;
  private lastSlowMo = false;

  constructor() {
    this.deviceEl = document.querySelector<HTMLElement>('#hud-device');
    this.modeEl = document.querySelector<HTMLElement>('#hud-mode-name');
    this.subStateEl = document.querySelector<HTMLElement>('#hud-substate');
    this.reticleEl = document.querySelector<HTMLElement>('#reticle');
    this.speedLinesEl = document.querySelector<HTMLElement>('#speed-lines');
    this.speedEl = document.querySelector<HTMLElement>('#hud-speed');
    this.slowMoEl = document.querySelector<HTMLElement>('#hud-slowmo');
    this.hintEl = document.querySelector<HTMLElement>('#hud-hint');

    const bar = document.querySelector<HTMLElement>('#hud-actions');
    if (bar) {
      bar.replaceChildren();
      for (const slot of HUD_SLOTS) {
        const pill = document.createElement('div');
        pill.className = 'action-pill';

        const glyph = document.createElement('kbd');
        glyph.className = 'action-glyph';
        glyph.textContent = getActionGlyph(slot.action, 'kbm');

        const text = document.createElement('span');
        text.className = 'action-label';
        text.textContent = slot.defaultLabel;

        pill.append(glyph, text);
        bar.append(pill);
        this.actionPills.set(slot.action, { root: pill, glyph, label: text });
      }
    }
  }

  public update(
    input: Readonly<InputSnapshot>,
    mode: MovementMode,
    speedMetersPerSec: number,
    timeScale: number,
    slowMoActive: boolean,
    subStateLabel = '',
    grappleReady = false,
    tetherActive = false,
    zoomKick = 0,
  ): void {
    // 1. Active mode block & dynamic control labels
    if (mode.id !== this.lastModeId) {
      this.lastModeId = mode.id;
      if (this.modeEl) {
        this.modeEl.textContent = mode.name;
      }
      document.documentElement.style.setProperty('--mode-color', mode.color);
      document.documentElement.style.setProperty('--mode-accent', mode.accentColor);

      const p = this.actionPills.get('primary');
      if (p) p.label.textContent = mode.controls.primary;
      const s = this.actionPills.get('secondary');
      if (s) s.label.textContent = mode.controls.secondary;
      const u = this.actionPills.get('utility');
      if (u) u.label.textContent = mode.controls.utility;
    }

    if (subStateLabel !== this.lastSubState && this.subStateEl) {
      this.lastSubState = subStateLabel;
      this.subStateEl.textContent = subStateLabel;
      this.subStateEl.hidden = subStateLabel.length === 0;
    }

    if (this.reticleEl) {
      this.reticleEl.classList.toggle('is-ready', grappleReady && !tetherActive);
      this.reticleEl.classList.toggle('is-tethered', tetherActive);
    }

    // 2. Speedometer + kinetic speed lines
    if (this.speedEl) {
      const kmh = Math.round(speedMetersPerSec * 3.6);
      this.speedEl.textContent = `${kmh} KM/H`;
    }
    if (this.speedLinesEl) {
      const speedAlpha = Math.min(0.65, Math.max(0, (speedMetersPerSec - 24) / 30));
      const kickAlpha = Math.min(0.55, zoomKick * 0.45);
      this.speedLinesEl.style.opacity = Math.max(speedAlpha, kickAlpha).toFixed(2);
    }

    // 3. Slow-Mo badge
    if (slowMoActive !== this.lastSlowMo || (slowMoActive && this.slowMoEl)) {
      this.lastSlowMo = slowMoActive;
      if (this.slowMoEl) {
        this.slowMoEl.hidden = !slowMoActive;
        if (slowMoActive) {
          this.slowMoEl.textContent = `SLOW-MO ${timeScale.toFixed(2)}×`;
        }
      }
      document.body.classList.toggle('is-slowmo', slowMoActive);
    }

    // 4. Device tag
    let deviceText = 'KB + MOUSE';
    if (input.profile === 'playstation') {
      deviceText = 'PLAYSTATION';
    } else if (input.profile === 'xbox') {
      deviceText = 'XBOX';
    } else if (input.profile === 'switch-pro') {
      deviceText = 'SWITCH PRO';
    } else if (input.profile === 'generic-gamepad') {
      deviceText = 'GAMEPAD';
    }

    if (this.deviceEl && deviceText !== this.lastDeviceText) {
      this.deviceEl.textContent = deviceText;
      this.lastDeviceText = deviceText;
    }

    // 5. Show minimal pointer-lock hint only when needed in KB+M
    const showHint = input.activeDevice === 'kbm' && !input.pointerLocked;
    if (this.hintEl && showHint !== this.lastHintVisible) {
      this.hintEl.hidden = !showHint;
      this.lastHintVisible = showHint;
    }

    // 6. Action glyphs on profile switch
    if (input.profile !== this.lastProfile) {
      for (const [action, els] of this.actionPills) {
        els.glyph.textContent = getActionGlyph(action, input.profile);
      }
      this.lastProfile = input.profile;
    }

    // 7. Pressed highlight
    for (const [action, els] of this.actionPills) {
      els.root.classList.toggle('is-active', input.actions[action].pressed);
    }
  }
}
