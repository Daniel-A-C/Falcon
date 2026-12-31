import * as THREE from 'three';
import './style.css';
import { MomentumCamera } from './camera/MomentumCamera';
import { Engine } from './core/Engine';
import { SceneShell } from './core/SceneShell';
import { InputManager } from './input/InputManager';
import { createDefaultModes } from './movement/ModeRegistry';
import { MovementController } from './movement/MovementController';
import { PlayerState } from './movement/PlayerState';
import { InputHud } from './ui/InputHud';
import { ModeSelectorHud } from './ui/ModeSelectorHud';

const canvas = document.querySelector<HTMLCanvasElement>('#falcon-canvas');
if (!canvas) {
  throw new Error('Falcon canvas element #falcon-canvas not found');
}

const statsEl = document.querySelector<HTMLElement>('#hud-stats');
const shell = new SceneShell(canvas);
const inputManager = new InputManager(canvas);
const inputHud = new InputHud();
const modeSelectorHud = new ModeSelectorHud();
const momentumCam = new MomentumCamera(shell.camera);

const SPAWN_POS = new THREE.Vector3(0, 1.2, 6);
const playerState = new PlayerState(SPAWN_POS);
const modes = createDefaultModes();

const controller = new MovementController(playerState, modes, 'web-swing', {
  onModeChanged(next) {
    shell.setPlayerTheme(next.color, next.accentColor);
    modeSelectorHud.triggerColorBurst(next);
  },
});

const initialMode = controller.getActiveMode();
shell.setPlayerTheme(initialMode.color, initialMode.accentColor);
momentumCam.snapBehind(playerState.position, playerState.facingYaw);

const renderPos = new THREE.Vector3();

const engine = new Engine(
  {
    onFixedUpdate(simDt, realDt) {
      const input = inputManager.poll();

      if (input.actions.reset.justPressed) {
        playerState.reset(SPAWN_POS);
        momentumCam.snapBehind(playerState.position, playerState.facingYaw);
      }

      controller.fixedUpdate(simDt, realDt, input, momentumCam, shell.world);
      engine.setTargetTimeScale(controller.getDesiredTimeScale());

      // Pause camera orbit while Mode Selector is open so Right Stick aims the bank cleanly
      if (!controller.isSelectorOpen()) {
        momentumCam.update(
          realDt,
          input,
          {
            position: playerState.position,
            velocity: playerState.velocity,
            facingYaw: playerState.facingYaw,
            bankFactor: 0,
          },
          shell.world,
        );
      }

      modeSelectorHud.update(controller.getSelectorUiState(), input.profile);
      inputHud.update(
        input,
        controller.getActiveMode(),
        playerState.speed,
        engine.getTimeScale(),
        controller.isSlowMoActive(),
      );
    },

    onRender(alpha) {
      renderPos.lerpVectors(playerState.prevPosition, playerState.position, alpha);
      shell.playerMesh.position.copy(renderPos);
      shell.playerMesh.rotation.y = playerState.facingYaw;
      shell.render();
    },

    onStats({ fps }) {
      if (statsEl) {
        statsEl.textContent = `${fps} FPS`;
      }
    },
  },
  60,
);

engine.start();
