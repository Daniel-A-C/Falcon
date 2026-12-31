export interface EngineStats {
  fps: number;
  simHz: number;
  frameTimeMs: number;
  timeScale: number;
}

export interface EngineCallbacks {
  /**
   * Fixed-timestep tick.
   * - `simDt`: scaled by current `timeScale` (use for physics & movement).
   * - `realDt`: unscaled fixed step (use for camera, slow-mo & radial wheel UI).
   */
  onFixedUpdate: (simDt: number, realDt: number) => void;
  onRender: (alpha: number, frameDt: number) => void;
  onStats?: (stats: EngineStats) => void;
}

/**
 * Deterministic fixed-timestep game loop with smooth time-dilation support
 * and variable-rate rendering with interpolation alpha.
 */
export class Engine {
  public readonly fixedDt: number;
  private readonly maxFrameDt = 0.1;
  private readonly callbacks: EngineCallbacks;

  private running = false;
  private rafId = 0;
  private lastTimeMs = 0;
  private accumulator = 0;

  private targetTimeScale = 1;
  private currentTimeScale = 1;

  private fpsFrames = 0;
  private fpsAccumMs = 0;
  private lastFrameMs = 16.67;

  constructor(callbacks: EngineCallbacks, simHz = 60) {
    this.callbacks = callbacks;
    this.fixedDt = 1 / simHz;
  }

  public setTargetTimeScale(scale: number): void {
    this.targetTimeScale = Math.max(0.05, Math.min(2.0, scale));
  }

  public getTimeScale(): number {
    return this.currentTimeScale;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running) return;

    const rawFrameMs = Math.max(0, nowMs - this.lastTimeMs);
    this.lastTimeMs = nowMs;
    this.lastFrameMs = rawFrameMs;

    const frameDt = Math.min(rawFrameMs / 1000, this.maxFrameDt);
    this.accumulator += frameDt;

    while (this.accumulator >= this.fixedDt) {
      // Smoothly ease timeScale in real time so slow-mo transitions feel crisp
      const ease = 1 - Math.exp(-18 * this.fixedDt);
      this.currentTimeScale += (this.targetTimeScale - this.currentTimeScale) * ease;
      if (Math.abs(this.targetTimeScale - this.currentTimeScale) < 0.005) {
        this.currentTimeScale = this.targetTimeScale;
      }

      this.callbacks.onFixedUpdate(this.fixedDt * this.currentTimeScale, this.fixedDt);
      this.accumulator -= this.fixedDt;
    }

    const alpha = this.accumulator / this.fixedDt;
    this.callbacks.onRender(alpha, frameDt);

    this.fpsFrames += 1;
    this.fpsAccumMs += rawFrameMs;
    if (this.fpsAccumMs >= 500) {
      const fps = Math.round((this.fpsFrames * 1000) / this.fpsAccumMs);
      this.callbacks.onStats?.({
        fps,
        simHz: Math.round(1 / this.fixedDt),
        frameTimeMs: Number(this.lastFrameMs.toFixed(1)),
        timeScale: Number(this.currentTimeScale.toFixed(2)),
      });
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
