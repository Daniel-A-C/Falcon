/**
 * Zero-dependency procedural lo-fi retro Web Audio synthesizer.
 * Unlocks automatically on the first pointer, keyboard, or gamepad interaction.
 * Provides continuous speed wind, frictionless ski carve, slow-mo pitch drop,
 * and crisp retro synth one-shots for jumps, landings, pushes, bursts, and mode switches.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Continuous filtered-noise beds (wind + ski carve)
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private skiFilter: BiquadFilterNode | null = null;
  private skiGain: GainNode | null = null;

  private muted = false;
  private unlocked = false;

  constructor() {
    window.addEventListener('pointerdown', this.unlock, { passive: true });
    window.addEventListener('keydown', this.unlock, { passive: true });
    window.addEventListener('keydown', this.onKeyMute);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.32,
        this.ctx.currentTime,
        0.03,
      );
    }
  }

  /** Safe to call repeatedly (e.g., on first gamepad press) to resume AudioContext. */
  public readonly unlock = (): void => {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.32;
    this.masterGain.connect(this.ctx.destination);

    // Create 2-second looping noise buffer for wind & ski carve
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish tilt so wind sounds warm instead of harsh static
      lastOut = (lastOut + 0.06 * white) / 1.06;
      data[i] = lastOut * 2.4;
    }

    // Wind bed
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 0.85;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    // Frictionless ski / blade carve bed
    const skiSrc = this.ctx.createBufferSource();
    skiSrc.buffer = noiseBuffer;
    skiSrc.loop = true;
    this.skiFilter = this.ctx.createBiquadFilter();
    this.skiFilter.type = 'bandpass';
    this.skiFilter.frequency.value = 1100;
    this.skiFilter.Q.value = 3.2;
    this.skiGain = this.ctx.createGain();
    this.skiGain.gain.value = 0;
    skiSrc.connect(this.skiFilter);
    this.skiFilter.connect(this.skiGain);
    this.skiGain.connect(this.masterGain);
    skiSrc.start();

    this.unlocked = true;
  };

  /** Update continuous wind & ski carve loops every tick. */
  public updateContinuous(
    speed: number,
    isSkiing: boolean,
    timeScale: number,
  ): void {
    if (!this.ctx || !this.windGain || !this.windFilter || !this.skiGain || !this.skiFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    const speedRatio = Math.min(1, Math.max(0, (speed - 5) / 38));
    const slowMult = 0.35 + 0.65 * timeScale;

    // Wind rises smoothly with velocity and deepens in slow-mo
    const targetWindGain = speedRatio * speedRatio * 0.24 * slowMult;
    const targetWindFreq = (220 + speedRatio * 1150) * slowMult;
    this.windGain.gain.setTargetAtTime(targetWindGain, now, 0.06);
    this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.06);

    // Ski carve shimmer when sliding frictionless on ground
    const skiActive = isSkiing && speed > 4;
    const targetSkiGain = skiActive ? Math.min(0.22, 0.04 + speedRatio * 0.18) * slowMult : 0;
    const targetSkiFreq = (850 + speedRatio * 1400) * slowMult;
    this.skiGain.gain.setTargetAtTime(targetSkiGain, now, 0.04);
    this.skiFilter.frequency.setTargetAtTime(targetSkiFreq, now, 0.04);
  }

  public playJump(uphillBonus = false): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = uphillBonus ? 280 : 220;
    const peak = uphillBonus ? 660 : 520;
    this.tone(ctx, 'triangle', base, peak, 0.13, 0.22, now);
    this.tone(ctx, 'square', base * 0.5, peak * 0.5, 0.09, 0.06, now);
  }

  public playLand(impactSpeed: number, perfectDownslope = false): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.min(0.28, 0.07 + impactSpeed * 0.01);
    // Retro low thud
    this.tone(ctx, 'triangle', 120, 42, 0.09, vol, now);

    if (perfectDownslope) {
      // Sparkling 2-note retro chime for Haste-style Perfect Downslope Landing!
      this.tone(ctx, 'triangle', 523.25, 523.25, 0.09, 0.18, now);
      this.tone(ctx, 'triangle', 783.99, 880, 0.16, 0.2, now + 0.06);
    }
  }

  public playSkatePush(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'triangle', 190, 310, 0.08, 0.13, now);
    this.noiseBurst(ctx, 1600, 0.065, 0.12, now);
  }

  public playSlideBurst(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 160, 420, 0.16, 0.14, now);
    this.tone(ctx, 'triangle', 95, 55, 0.18, 0.22, now);
    this.noiseBurst(ctx, 2200, 0.14, 0.16, now);
  }

  public playModeSwitch(slotIndex = 0): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Pentatonic retro chime pitched cleanly per mode
    const scale = [330, 370, 415, 494, 554, 659, 440, 494, 554, 659, 740, 880];
    const freq = scale[slotIndex % scale.length];
    this.tone(ctx, 'triangle', freq * 0.75, freq, 0.11, 0.2, now);
    this.tone(ctx, 'square', freq * 1.5, freq * 1.5, 0.08, 0.05, now + 0.03);
  }

  public playSelectorToggle(open: boolean): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (open) {
      this.tone(ctx, 'sine', 340, 210, 0.11, 0.14, now);
    } else {
      this.tone(ctx, 'sine', 240, 380, 0.08, 0.1, now);
    }
  }

  public playBankTick(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    this.tone(ctx, 'square', 520, 620, 0.035, 0.06, ctx.currentTime);
  }

  public playSlowMo(entering: boolean): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (entering) {
      this.tone(ctx, 'sine', 280, 85, 0.22, 0.22, now);
    } else {
      this.tone(ctx, 'sine', 95, 300, 0.16, 0.16, now);
    }
  }

  public playGrappleFire(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 620, 240, 0.11, 0.14, now);
    this.tone(ctx, 'triangle', 920, 1320, 0.07, 0.12, now + 0.03);
  }

  public playGrappleRelease(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    this.tone(ctx, 'triangle', 380, 180, 0.07, 0.1, ctx.currentTime);
  }

  public playWebShoot(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Retro "thwip" noise snap + taut line pitch pull
    this.noiseBurst(ctx, 2600, 0.075, 0.18, now);
    this.tone(ctx, 'triangle', 520, 220, 0.09, 0.16, now);
  }

  public playSwingLaunch(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'triangle', 260, 740, 0.16, 0.22, now);
    this.tone(ctx, 'square', 390, 980, 0.11, 0.06, now + 0.02);
  }

  public playWebZip(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, 3000, 0.11, 0.16, now);
    this.tone(ctx, 'sawtooth', 320, 860, 0.13, 0.14, now);
  }

  public playWebSnap(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Sharp percussive whip-snap when a web clips a building and breaks
    this.noiseBurst(ctx, 3400, 0.06, 0.24, now);
    this.tone(ctx, 'sawtooth', 420, 95, 0.09, 0.16, now);
  }

  public playReelTick(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Aggressive ratcheting retro reel-in pulse while holding R1
    this.tone(ctx, 'square', 460, 740, 0.045, 0.09, now);
    this.noiseBurst(ctx, 2100, 0.035, 0.08, now);
  }

  public playGroundCatch(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Tight dual-web ground snag brake thud
    this.noiseBurst(ctx, 1800, 0.08, 0.18, now);
    this.tone(ctx, 'triangle', 160, 55, 0.12, 0.24, now);
  }

  public playWhoosh(intensity = 1.0): void {
    const ctx = this.readyCtx();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const dur = 0.22;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1600 * Math.min(1.5, intensity), now + dur * 0.45);
    filter.frequency.exponentialRampToValueAtTime(260, now + dur);

    const gain = ctx.createGain();
    const peak = Math.min(0.28, 0.16 * intensity);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  public playWallKick(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'triangle', 150, 52, 0.11, 0.26, now);
    this.tone(ctx, 'triangle', 260, 620, 0.13, 0.18, now + 0.02);
    this.playWhoosh(1.1);
  }

  public playWallStep(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'triangle', 135, 70, 0.045, 0.09, now);
    this.noiseBurst(ctx, 1400, 0.035, 0.05, now);
  }

  public playWingSnap(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp fabric snap + soft low air-catch bloom
    this.noiseBurst(ctx, 1900, 0.09, 0.22, now);
    this.tone(ctx, 'triangle', 180, 320, 0.14, 0.16, now + 0.01);
  }

  public playThermalLift(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Shimmering rising synth harmonic when riding an updraft
    this.tone(ctx, 'sine', 330, 523.25, 0.22, 0.1, now);
    this.tone(ctx, 'triangle', 494, 784, 0.22, 0.07, now + 0.03);
  }

  public playVault(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp Mirror's Edge hand-plant + upward spring whoosh
    this.tone(ctx, 'triangle', 170, 90, 0.06, 0.18, now);
    this.tone(ctx, 'triangle', 310, 640, 0.11, 0.16, now + 0.02);
    this.noiseBurst(ctx, 2000, 0.09, 0.12, now + 0.01);
  }

  public playDash(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Punchy Ghostrunner micro-dash burst
    this.tone(ctx, 'sawtooth', 240, 680, 0.12, 0.14, now);
    this.noiseBurst(ctx, 2800, 0.12, 0.18, now);
  }

  public playSpinCharge(charge01: number): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = 180 + Math.min(1, charge01) * 420;
    this.tone(ctx, 'sawtooth', base, base * 1.25, 0.08, 0.12, now);
  }

  public playSpinRelease(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Classic supersonic spin-dash peel-out burst
    this.tone(ctx, 'sawtooth', 220, 880, 0.16, 0.18, now);
    this.tone(ctx, 'triangle', 120, 440, 0.14, 0.16, now + 0.02);
    this.noiseBurst(ctx, 3200, 0.16, 0.2, now);
  }

  public playSonicBoom(charge01 = 1): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const c = Math.max(0.2, Math.min(1, charge01));
    // Sub-bass shockwave thump + harmonic supersonic roar + crisp air crack
    this.tone(ctx, 'sine', 150 + c * 40, 42, 0.24, 0.26 * c + 0.08, now);
    this.tone(ctx, 'sawtooth', 260, 920 + c * 420, 0.2, 0.16 * c + 0.06, now);
    this.tone(ctx, 'triangle', 520, 1480 + c * 360, 0.16, 0.12 * c, now + 0.015);
    this.noiseBurst(ctx, 3600, 0.22, 0.24 * c + 0.08, now);
  }

  public playHomingBounce(combo = 1): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const mult = 1 + Math.min(8, Math.max(0, combo - 1)) * 0.08;
    // Juicy trampoline boing + arcade rising combo ping + mini pop
    this.tone(ctx, 'sine', 160 * mult, 540 * mult, 0.16, 0.22, now);
    this.tone(ctx, 'square', 340 * mult, 980 * mult, 0.11, 0.14, now + 0.01);
    this.tone(ctx, 'sine', 580 * mult, 1320 * mult, 0.15, 0.14, now + 0.025);
    this.noiseBurst(ctx, 2600, 0.11, 0.16, now);
  }

  public playRailBoost(combo = 1): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const mult = 1 + Math.min(8, Math.max(0, combo - 1)) * 0.07;
    // High-energy turbo strip zip!
    this.tone(ctx, 'sawtooth', 320 * mult, 1180 * mult, 0.16, 0.16, now);
    this.tone(ctx, 'triangle', 640 * mult, 1560 * mult, 0.14, 0.12, now + 0.02);
    this.noiseBurst(ctx, 4200, 0.14, 0.18, now);
  }

  public playBounceSlam(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Punchy SA2 bounce-bracelet impact + elastic boing
    this.tone(ctx, 'triangle', 110, 480, 0.16, 0.22, now);
    this.tone(ctx, 'sine', 240, 720, 0.18, 0.16, now + 0.02);
  }

  public playRailSwitch(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Metallic spark clank + crisp hop
    this.tone(ctx, 'triangle', 640, 1180, 0.08, 0.14, now);
    this.noiseBurst(ctx, 3800, 0.07, 0.14, now);
  }

  public playBlink(isRedirect = false): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Dishonored crystalline phase-snap + spectral harmonic chime
    if (isRedirect) {
      this.tone(ctx, 'sawtooth', 180, 960, 0.15, 0.16, now);
      this.tone(ctx, 'sine', 620, 1480, 0.18, 0.15, now + 0.015);
      this.noiseBurst(ctx, 3400, 0.14, 0.2, now);
    } else {
      this.tone(ctx, 'triangle', 260, 820, 0.12, 0.16, now);
      this.tone(ctx, 'sine', 520, 1040, 0.14, 0.12, now + 0.015);
      this.noiseBurst(ctx, 2800, 0.1, 0.16, now);
    }
  }

  public playWarpDrop(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Resonant low-to-mid beacon anchor hum
    this.tone(ctx, 'sine', 420, 260, 0.18, 0.16, now);
    this.tone(ctx, 'triangle', 630, 520, 0.16, 0.1, now + 0.02);
  }

  public playWarpRecall(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Reverse-vacuum phase pull + crystalline snap
    this.tone(ctx, 'sine', 160, 1180, 0.18, 0.18, now);
    this.tone(ctx, 'sawtooth', 320, 1340, 0.14, 0.13, now + 0.02);
    this.noiseBurst(ctx, 3800, 0.15, 0.18, now);
  }

  public playGravityShift(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Deep cosmic bass bend + resonant magenta shimmer
    this.tone(ctx, 'sine', 140, 48, 0.28, 0.26, now);
    this.tone(ctx, 'triangle', 220, 440, 0.24, 0.14, now + 0.02);
    this.tone(ctx, 'sine', 660, 880, 0.2, 0.09, now + 0.04);
    this.noiseBurst(ctx, 1400, 0.16, 0.14, now);
  }

  public playZeroGToggle(zeroGOn: boolean): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (zeroGOn) {
      // Weightless upward ethereal chime
      this.tone(ctx, 'sine', 340, 760, 0.26, 0.16, now);
      this.tone(ctx, 'triangle', 510, 1020, 0.22, 0.1, now + 0.03);
    } else {
      // Heavy gravity re-engagement thump
      this.tone(ctx, 'sine', 420, 95, 0.22, 0.22, now);
      this.tone(ctx, 'triangle', 180, 68, 0.18, 0.16, now + 0.02);
    }
  }

  public playGravityReset(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'triangle', 520, 260, 0.16, 0.16, now);
    this.tone(ctx, 'sine', 260, 130, 0.18, 0.18, now + 0.03);
  }

  public playKartBoost(tier = 1): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitch = 1 + Math.min(3, tier) * 0.14;
    this.tone(ctx, 'sawtooth', 140 * pitch, 420 * pitch, 0.22, 0.18, now);
    this.tone(ctx, 'triangle', 280 * pitch, 720 * pitch, 0.18, 0.14, now + 0.02);
    this.noiseBurst(ctx, 2600, 0.2, 0.2, now);
  }

  public playKartEject(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Mechanical spring eject + high-altitude air launch
    this.tone(ctx, 'square', 220, 880, 0.16, 0.18, now);
    this.tone(ctx, 'sine', 440, 1280, 0.2, 0.15, now + 0.02);
    this.noiseBurst(ctx, 3200, 0.18, 0.22, now);
  }

  public playGelSplatter(isSpeed = false): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sine', isSpeed ? 480 : 320, isSpeed ? 220 : 140, 0.1, 0.16, now);
    this.noiseBurst(ctx, isSpeed ? 2400 : 1500, 0.08, 0.14, now);
  }

  public playGelBounce(mega = false): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sine', mega ? 140 : 190, mega ? 880 : 620, mega ? 0.24 : 0.16, 0.24, now);
    this.tone(ctx, 'triangle', mega ? 320 : 400, mega ? 1240 : 880, 0.18, 0.14, now + 0.02);
  }

  public playRocketFire(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 180, 90, 0.12, 0.16, now);
    this.noiseBurst(ctx, 2200, 0.14, 0.18, now);
  }

  public playExplosion(isImpulse = false): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sine', isImpulse ? 220 : 130, 36, 0.28, 0.28, now);
    this.tone(ctx, 'sawtooth', isImpulse ? 420 : 160, 48, 0.22, 0.16, now);
    this.noiseBurst(ctx, isImpulse ? 2800 : 1200, 0.24, 0.26, now);
  }

  public playJetSurge(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 260, 640, 0.16, 0.15, now);
    this.noiseBurst(ctx, 3400, 0.18, 0.2, now);
  }

  public playDrillBreach(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.tone(ctx, 'sawtooth', 110, 460, 0.2, 0.2, now);
    this.tone(ctx, 'triangle', 220, 680, 0.18, 0.14, now + 0.02);
    this.noiseBurst(ctx, 1800, 0.22, 0.24, now);
  }

  public playPhaseSwimEnter(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Liquid earthen plunge + warm sub-octave shimmer
    this.tone(ctx, 'sine', 340, 115, 0.15, 0.22, now);
    this.tone(ctx, 'triangle', 510, 195, 0.13, 0.14, now + 0.015);
    this.noiseBurst(ctx, 1200, 0.14, 0.18, now);
  }

  public playStickyPlant(stackCount = 1): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(1, Math.min(3, stackCount));
    const notes = [440, 587.33, 880];
    const freq = notes[clamped - 1];
    // Magnetic surface latch + escalating harmonic charge ping (1x -> 2x -> 3x!)
    this.tone(ctx, 'triangle', 165, 82, 0.08, 0.18, now);
    this.tone(ctx, 'sine', freq * 0.85, freq, 0.14, 0.18, now + 0.02);
    this.tone(ctx, 'square', freq * 1.5, freq * 1.5, 0.08, 0.06, now + 0.035);
  }

  public playClusterDetonate(stackCount = 1): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const c = Math.max(1, Math.min(3, stackCount));
    const gainBoost = 0.85 + c * 0.18;
    // Massive layered shockwave cannonball blast scaled by 1x / 2x / 3x stack!
    this.tone(ctx, 'sine', 150 + c * 35, 32, 0.34, Math.min(0.36, 0.24 * gainBoost), now);
    this.tone(ctx, 'sawtooth', 260 + c * 80, 48, 0.26, Math.min(0.24, 0.15 * gainBoost), now);
    if (c >= 2) {
      this.tone(ctx, 'triangle', 520 + c * 140, 1180 + c * 220, 0.2, 0.15, now + 0.015);
    }
    this.noiseBurst(ctx, 1800 + c * 550, 0.28 + c * 0.04, Math.min(0.34, 0.22 * gainBoost), now);
  }

  public playThrusterShunt(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Hydraulic pneumatic lateral slam + short turbine roar
    this.tone(ctx, 'sawtooth', 195, 520, 0.13, 0.18, now);
    this.tone(ctx, 'triangle', 120, 58, 0.14, 0.22, now);
    this.noiseBurst(ctx, 2900, 0.14, 0.22, now);
  }

  public playCanopySwoop(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp JC3 canopy bloom + rising air-catch lift swell
    this.noiseBurst(ctx, 1750, 0.12, 0.22, now);
    this.tone(ctx, 'sine', 210, 440, 0.2, 0.16, now + 0.01);
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.unlock);
    window.removeEventListener('keydown', this.unlock);
    window.removeEventListener('keydown', this.onKeyMute);
    void this.ctx?.close();
  }

  private readyCtx(): AudioContext | null {
    if (!this.ctx || !this.masterGain || this.muted) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    peakGain: number,
    startTime: number,
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        startTime + duration,
      );
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  private noiseBurst(
    ctx: AudioContext,
    centerFreq: number,
    duration: number,
    peakGain: number,
    startTime: number,
  ): void {
    if (!this.masterGain) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = centerFreq;
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  private readonly onKeyMute = (event: KeyboardEvent): void => {
    if (event.code === 'KeyM' && !event.repeat) {
      this.toggleMute();
    }
  };
}
