import './style.css';
import { Engine } from './core/Engine';
import { SceneShell } from './core/SceneShell';

const canvas = document.querySelector<HTMLCanvasElement>('#falcon-canvas');
if (!canvas) {
  throw new Error('Falcon canvas element #falcon-canvas not found');
}

const statsEl = document.querySelector<HTMLElement>('#hud-stats');
const shell = new SceneShell(canvas);

const engine = new Engine(
  {
    onFixedUpdate(dt) {
      shell.fixedUpdate(dt);
    },
    onRender() {
      shell.render();
    },
    onStats({ fps, simHz, frameTimeMs }) {
      if (statsEl) {
        statsEl.textContent = `${fps} FPS · ${simHz} Hz sim · ${frameTimeMs} ms`;
      }
    },
  },
  60,
);

engine.start();
