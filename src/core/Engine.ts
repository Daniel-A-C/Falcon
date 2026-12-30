export interface EngineStats {
  fps: number;
  simHz: number;
  frameTimeMs: number;
}

export interface EngineCallbacks {
  onFixedUpdate: (dt: number) => void;
  onRender: (alpha: number, frameDt: number) => void;
  onStats?: (stats: EngineStats) => void;
}

/**
 * Deterministic fixed-timestep game loop with variable-rate rendering
 * and interpolation alpha for smooth motion across 60Hz / 120Hz+ displays.
 */
export class Engine {
  public readonly fixedDt: number;
  private readonly maxFrameDt = 0.1;
  private readonly callbacks: EngineCallbacks;

  private running = false;
  private rafId = 0;
  private lastTimeMs = 0;
  private accumulator = 0;

  private fpsFrames = 0;
  private fpsAccumMs = 0;
  private lastFrameMs = 16.67;

  constructor(callbacks: EngineCallbacks, simHz = 60) {
    this.callbacks = callbacks;
    this.fixedDt = 1 / simHz;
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
      this.callbacks.onFixedUpdate(this.fixedDt);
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
      });
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;
    }

    this.rafId = requestAnimationFrame(this.tick);
  };
}
