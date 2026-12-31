import { type InputProfile, getFaceDiamondGlyphs } from '../input/InputState';
import type { SelectorUiState } from '../movement/MovementController';
import type { ModeBank, MovementMode } from '../movement/MovementMode';

const BANK_ORDER: readonly ModeBank[] = [-1, 0, 1];
const BANK_TAGS: Record<ModeBank, string> = {
  [-1]: '← R-STICK',
  [0]: 'NEUTRAL',
  [1]: 'R-STICK →',
};

const SLOT_CLASSES = ['slot-top', 'slot-right', 'slot-bottom', 'slot-left'] as const;

interface SlotDom {
  root: HTMLElement;
  glyph: HTMLElement;
  name: HTMLElement;
}

interface BankDom {
  root: HTMLElement;
  slots: SlotDom[];
}

/**
 * 3-Bank (Right Stick Left / Neutral / Right) x 4-Face-Button Diamond Mode Selector
 * with controller-aware glyphs (PlayStation / Xbox / Switch Pro / Generic / KB+M)
 * and a subtle positional diamond pip so every viewer reads the layout instantly.
 */
export class ModeSelectorHud {
  private readonly rootEl: HTMLElement | null;
  private readonly burstEl: HTMLElement | null;
  private readonly bankDoms = new Map<ModeBank, BankDom>();

  private lastOpen = false;
  private lastBank: ModeBank | null = null;
  private lastActiveId = '';
  private lastProfile: InputProfile | null = null;
  private burstTimer = 0;

  constructor() {
    this.rootEl = document.querySelector<HTMLElement>('#mode-selector');
    this.burstEl = document.querySelector<HTMLElement>('#mode-burst');

    const row = document.querySelector<HTMLElement>('#selector-banks');
    if (row) {
      row.replaceChildren();
      for (const bank of BANK_ORDER) {
        const bankEl = document.createElement('div');
        bankEl.className = 'bank-cluster';

        const tagEl = document.createElement('div');
        tagEl.className = 'bank-tag';
        tagEl.textContent = BANK_TAGS[bank];

        const diamond = document.createElement('div');
        diamond.className = 'bank-diamond';

        const slots: SlotDom[] = [];
        for (let i = 0; i < 4; i++) {
          const slotEl = document.createElement('div');
          slotEl.className = `diamond-slot ${SLOT_CLASSES[i]}`;

          const glyphEl = document.createElement('kbd');
          glyphEl.className = 'slot-glyph';

          const nameEl = document.createElement('span');
          nameEl.className = 'slot-name';

          slotEl.append(glyphEl, nameEl);
          diamond.append(slotEl);
          slots.push({ root: slotEl, glyph: glyphEl, name: nameEl });
        }

        bankEl.append(tagEl, diamond);
        row.append(bankEl);
        this.bankDoms.set(bank, { root: bankEl, slots });
      }
    }
  }

  public triggerColorBurst(mode: MovementMode): void {
    if (!this.burstEl) return;
    this.burstEl.style.setProperty('--burst-color', mode.color);
    this.burstEl.classList.remove('is-bursting');
    void this.burstEl.offsetWidth;
    this.burstEl.classList.add('is-bursting');

    window.clearTimeout(this.burstTimer);
    this.burstTimer = window.setTimeout(() => {
      this.burstEl?.classList.remove('is-bursting');
    }, 340);
  }

  public update(state: SelectorUiState, profile: InputProfile): void {
    if (!this.rootEl) return;

    if (state.open !== this.lastOpen) {
      this.rootEl.hidden = !state.open;
      this.lastOpen = state.open;
    }

    if (!state.open) return;

    const dirty =
      state.activeBank !== this.lastBank ||
      state.activeMode.id !== this.lastActiveId ||
      profile !== this.lastProfile;

    if (!dirty) return;

    this.lastBank = state.activeBank;
    this.lastActiveId = state.activeMode.id;
    this.lastProfile = profile;

    const glyphs = getFaceDiamondGlyphs(profile);

    for (const bank of BANK_ORDER) {
      const dom = this.bankDoms.get(bank);
      if (!dom) continue;

      const isSelectedBank = bank === state.activeBank;
      dom.root.classList.toggle('is-active-bank', isSelectedBank);

      const bankModes = state.banks[bank];
      for (let i = 0; i < 4; i++) {
        const mode = bankModes[i];
        const slot = dom.slots[i];
        if (!mode || !slot) continue;

        const isCurrent = mode.id === state.activeMode.id;
        slot.root.classList.toggle('is-current', isCurrent);
        slot.root.style.setProperty('--slot-color', mode.color);
        slot.root.style.setProperty('--slot-accent', mode.accentColor);

        slot.glyph.textContent = glyphs[i];
        slot.name.textContent = mode.name;
      }
    }
  }
}
