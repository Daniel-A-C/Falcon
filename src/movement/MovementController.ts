import type { SoundEngine } from '../audio/SoundEngine';
import type { MomentumCamera } from '../camera/MomentumCamera';
import type { InputSnapshot } from '../input/InputState';
import type { CollisionWorld } from '../physics/CollisionWorld';
import type { ModeBank, ModeContext, ModeId, MovementMode } from './MovementMode';
import type { PlayerState } from './PlayerState';

export interface SelectorUiState {
  open: boolean;
  activeBank: ModeBank;
  activeMode: MovementMode;
  previousMode: MovementMode;
  banks: Record<ModeBank, MovementMode[]>;
}

export interface MovementControllerCallbacks {
  onModeChanged?: (next: MovementMode, prev: MovementMode) => void;
}

/**
 * Orchestrates all 12 MovementModes over a single persistent PlayerState:
 * - Hold L1 / LB / L / Tab: opens the 3-Bank x 4-Face-Button selector (0.15x slow-mo)
 *   - Right Stick Neutral = Center bank, Right Stick Left = Left bank, Right Stick Right = Right bank
 *   - Press Top / Right / Bottom / Left face button to immediately pick a mode
 *   - Player character is completely unaffected by selector inputs while choosing
 * - Quick Tap L1 / Tab (release without picking): instant swap to previous mode
 * - Hold Top face / F / Alt (when selector is closed): Focus Slow-Mo (0.25x)
 */
export class MovementController {
  public readonly state: PlayerState;
  private readonly modesById = new Map<ModeId, MovementMode>();
  private readonly allModes: MovementMode[];
  private readonly banks: Record<ModeBank, MovementMode[]>;
  private readonly callbacks: MovementControllerCallbacks;

  private activeMode: MovementMode;
  private previousMode: MovementMode;

  private selectorOpen = false;
  private activeBank: ModeBank = 0;
  private pickedWhileOpen = false;
  private slowMoActive = false;

  // Virtual horizontal nudge for KB+M mouse bank selection while holding Tab
  private mouseBankAccum = 0;

  constructor(
    state: PlayerState,
    modes: MovementMode[],
    initialModeId: ModeId = 'web-swing',
    callbacks: MovementControllerCallbacks = {},
  ) {
    this.state = state;
    this.allModes = modes;
    this.callbacks = callbacks;

    const banks: Record<ModeBank, MovementMode[]> = {
      [-1]: [],
      [0]: [],
      [1]: [],
    };
    for (const m of modes) {
      this.modesById.set(m.id, m);
      banks[m.bank][m.faceSlot] = m;
    }
    this.banks = banks;

    const initial = this.modesById.get(initialModeId) ?? modes[0];
    const fallbackPrev = this.modesById.get('skate-ski') ?? modes[1] ?? initial;
    this.activeMode = initial;
    this.previousMode = fallbackPrev;
  }

  public getActiveMode(): MovementMode {
    return this.activeMode;
  }

  public getPreviousMode(): MovementMode {
    return this.previousMode;
  }

  public isSelectorOpen(): boolean {
    return this.selectorOpen;
  }

  public isSlowMoActive(): boolean {
    return this.slowMoActive;
  }

  public getDesiredTimeScale(): number {
    if (this.selectorOpen) return 0.15;
    const focusScale = this.slowMoActive ? 0.25 : 1.0;
    return Math.min(focusScale, this.state.modeTimeScale);
  }

  public getSelectorUiState(): SelectorUiState {
    return {
      open: this.selectorOpen,
      activeBank: this.activeBank,
      activeMode: this.activeMode,
      previousMode: this.previousMode,
      banks: this.banks,
    };
  }

  public switchMode(id: ModeId, ctx: ModeContext): void {
    const next = this.modesById.get(id);
    if (!next || next.id === this.activeMode.id) return;

    const prev = this.activeMode;
    prev.onExit(ctx);
    this.state.modeTimeScale = 1.0;
    this.previousMode = prev;
    this.activeMode = next;
    next.onEnter(ctx);
    this.callbacks.onModeChanged?.(next, prev);
  }

  public fixedUpdate(
    simDt: number,
    realDt: number,
    input: Readonly<InputSnapshot>,
    camera: MomentumCamera,
    world: CollisionWorld,
    audio?: SoundEngine,
  ): void {
    const ctx: ModeContext = {
      state: this.state,
      input,
      camera,
      world,
      realDt,
      audio,
    };

    // 1. Direct keyboard quick-slot switch (1-0, -, =)
    if (input.quickModeIndex >= 0 && input.quickModeIndex < this.allModes.length) {
      const target = this.allModes[input.quickModeIndex];
      if (target) {
        this.switchMode(target.id, ctx);
      }
    }

    // 2. Hold L1 / Tab: 3-bank (Right Stick) x 4-face-button selector
    const wheelAction = input.actions.modeWheel;

    if (wheelAction.justPressed) {
      this.selectorOpen = true;
      this.pickedWhileOpen = false;
      this.activeBank = 0;
      this.mouseBankAccum = 0;
      audio?.playSelectorToggle(true);
    }

    if (wheelAction.pressed) {
      this.selectorOpen = true;
      const prevBank = this.activeBank;

      // Right stick (gamepad) or mouse horizontal nudge (KB+M) selects bank
      if (!input.lookIsDelta) {
        if (input.lookX < -0.4) this.activeBank = -1;
        else if (input.lookX > 0.4) this.activeBank = 1;
        else this.activeBank = 0;
      } else {
        this.mouseBankAccum = Math.max(
          -1,
          Math.min(1, this.mouseBankAccum + input.lookX * 2.2),
        );
        if (this.mouseBankAccum < -0.25) this.activeBank = -1;
        else if (this.mouseBankAccum > 0.25) this.activeBank = 1;
        else this.activeBank = 0;
      }

      if (this.activeBank !== prevBank) {
        audio?.playBankTick();
      }

      // Face button immediately selects that slot in the active bank
      if (input.faceJustPressed !== -1) {
        const chosen = this.banks[this.activeBank][input.faceJustPressed];
        if (chosen) {
          this.switchMode(chosen.id, ctx);
          this.pickedWhileOpen = true;
        }
      }
    }

    if (wheelAction.justReleased) {
      if (!this.pickedWhileOpen) {
        this.switchMode(this.previousMode.id, ctx);
      } else {
        audio?.playSelectorToggle(false);
      }
      this.selectorOpen = false;
      this.pickedWhileOpen = false;
    }

    // 3. Focus Slow-Mo (disabled while selector is open)
    const nextSlowMo = !this.selectorOpen && input.actions.slowMo.pressed;
    if (nextSlowMo !== this.slowMoActive) {
      audio?.playSlowMo(nextSlowMo);
    }
    this.slowMoActive = nextSlowMo;

    // 4. Tick active mode — while selector is open, do NOT apply inputs/physics to the player
    // so the player character is completely unaffected during mode selection.
    this.state.prevPosition.copy(this.state.position);
    if (!this.selectorOpen) {
      this.activeMode.fixedUpdate(simDt, ctx);
    }
  }
}
