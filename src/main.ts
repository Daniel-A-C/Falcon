import './style.css';
import { Engine } from './core/Engine';
import { SceneShell } from './core/SceneShell';
import { InputManager } from './input/InputManager';
import { InputHud } from './ui/InputHud';

const canvas = document.querySelector<HTMLCanvasElement>('#falcon-canvas');
if (!canvas) {
  throw new Error('Falcon canvas element #falcon-canvas not found');
}

const statsEl = document.querySelector<HTMLElement>('#hud-stats');
const shell = new SceneShell(canvas);
const inputManager = new InputManager(canvas);
const inputHud = new InputHud();

const engine = new Engine(
  {
    onFixedUpdate(dt) {
      const input = inputManager.poll();
      inputHud.update(input);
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
