import type { ActiveNpcDialogue } from '../world/npcs/NpcSystem';

const ROLE_LABELS: Record<ActiveNpcDialogue['spec']['role'], string> = {
  teacher: 'MASTER TEACHER',
  student: 'INITIATE · COMBO TIP',
  'castle-rival': 'CASTLE RIVAL · ROUTE',
  chancellor: 'ARCH-CHANCELLOR',
};

/**
 * Non-interrupting Kinetic Conservatory HUD controller:
 * - Updates Top-Right Seal/Mote Collectible Counter & Current Landmark Waystone tag.
 * - Slides in a crisp, school-themed NPC Dialogue Card within ~12m of any Teacher,
 *   Student, Castle Rival, or the Arch-Chancellor without EVER stealing controls or
 *   slowing player momentum!
 */
export class DialogueBannerHud {
  private readonly bannerEl: HTMLElement | null;
  private readonly tagEl: HTMLElement | null;
  private readonly nameEl: HTMLElement | null;
  private readonly textEl: HTMLElement | null;
  private readonly collectiblesEl: HTMLElement | null;
  private readonly landmarkEl: HTMLElement | null;

  private lastNpcId = '';
  private lastNpcText = '';
  private lastStatsText = '';
  private lastLandmarkText = '';

  constructor() {
    this.bannerEl = document.querySelector<HTMLElement>('#npc-banner');
    this.tagEl = document.querySelector<HTMLElement>('#npc-school-tag');
    this.nameEl = document.querySelector<HTMLElement>('#npc-speaker-name');
    this.textEl = document.querySelector<HTMLElement>('#npc-dialogue-text');
    this.collectiblesEl = document.querySelector<HTMLElement>('#hud-collectibles');
    this.landmarkEl = document.querySelector<HTMLElement>('#hud-landmark');
  }

  public update(
    dialogue: ActiveNpcDialogue | null,
    sealsCollected: number,
    sealsTotal: number,
    motesCollected: number,
    landmarkLabel: string,
    sealEventToast: string,
  ): void {
    // 1. Update Conservatory Seals & Motes Counter
    const statsText = `✦ ${sealsCollected}/${sealsTotal} SEALS · ◆ ${motesCollected} MOTES`;
    if (this.collectiblesEl && statsText !== this.lastStatsText) {
      this.lastStatsText = statsText;
      this.collectiblesEl.textContent = statsText;
    }

    // 2. Update Current Landmark / Seal Toast
    const locText = sealEventToast || `${landmarkLabel}  ([ / ] WARP)`;
    if (this.landmarkEl && locText !== this.lastLandmarkText) {
      this.lastLandmarkText = locText;
      this.landmarkEl.textContent = locText;
    }

    // 3. Update Non-Interrupting NPC Proximity Dialogue Card
    if (!this.bannerEl) return;

    if (!dialogue) {
      if (this.lastNpcId !== '') {
        this.lastNpcId = '';
        this.lastNpcText = '';
        this.bannerEl.hidden = true;
      }
      return;
    }

    if (
      dialogue.spec.id !== this.lastNpcId ||
      dialogue.text !== this.lastNpcText
    ) {
      this.lastNpcId = dialogue.spec.id;
      this.lastNpcText = dialogue.text;
      this.bannerEl.hidden = false;
      this.bannerEl.style.setProperty('--npc-accent', dialogue.accentHex);

      if (this.tagEl) {
        const num =
          dialogue.schoolNumber > 0
            ? `${String(dialogue.schoolNumber).padStart(2, '0')} `
            : '';
        this.tagEl.textContent = `${num}${dialogue.schoolName.toUpperCase()} · ${ROLE_LABELS[dialogue.spec.role]}`;
      }
      if (this.nameEl) {
        this.nameEl.textContent = dialogue.spec.name;
      }
      if (this.textEl) {
        this.textEl.textContent = `"${dialogue.text}"`;
      }
    }
  }
}
