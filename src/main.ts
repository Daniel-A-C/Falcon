import * as THREE from 'three';
import './style.css';
import { SoundEngine } from './audio/SoundEngine';
import { MomentumCamera } from './camera/MomentumCamera';
import { Engine } from './core/Engine';
import { SceneShell } from './core/SceneShell';
import { InputManager } from './input/InputManager';
import { createDefaultModes } from './movement/ModeRegistry';
import { MovementController } from './movement/MovementController';
import { PlayerState } from './movement/PlayerState';
import { InputHud } from './ui/InputHud';
import { DialogueBannerHud } from './ui/DialogueBannerHud';
import { ModeSelectorHud } from './ui/ModeSelectorHud';
import { INITIATION_SPAWN } from './world/ConservatoryWorld';

const canvas = document.querySelector<HTMLCanvasElement>('#falcon-canvas');
if (!canvas) {
  throw new Error('Falcon canvas element #falcon-canvas not found');
}

const statsEl = document.querySelector<HTMLElement>('#hud-stats');
const shell = new SceneShell(canvas);
const inputManager = new InputManager(canvas);
const inputHud = new InputHud();
const dialogueHud = new DialogueBannerHud();
const modeSelectorHud = new ModeSelectorHud();
const soundEngine = new SoundEngine();
const momentumCam = new MomentumCamera(shell.camera);

const SPAWN_POS = INITIATION_SPAWN.clone();
const playerState = new PlayerState(SPAWN_POS);
const modes = createDefaultModes();

const controller = new MovementController(playerState, modes, 'web-swing', {
  onModeChanged(next) {
    shell.setPlayerTheme(next.color, next.accentColor);
    modeSelectorHud.triggerColorBurst(next);
    const idx = modes.findIndex((m) => m.id === next.id);
    soundEngine.playModeSwitch(idx >= 0 ? idx : 0);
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

      // Unlock Web Audio on first gamepad interaction too (not just mouse/keyboard)
      if (input.activeDevice === 'gamepad' && (input.faceJustPressed !== -1 || input.actions.jump.justPressed || input.actions.primary.justPressed)) {
        soundEngine.unlock();
      }

      if (input.actions.reset.justPressed) {
        playerState.reset(SPAWN_POS);
        shell.clearTrail();
        momentumCam.snapBehind(playerState.position, playerState.facingYaw);
      }

      shell.updateDynamicWorld(simDt, playerState.gravityDir, playerState.gravityScale);
      const conservatoryFrame = shell.conservatory.update(
        simDt,
        playerState,
        momentumCam,
        (pos, colorHex, scale) => shell.spawnBurst(pos, colorHex, scale),
        soundEngine,
      );
      dialogueHud.update(
        conservatoryFrame.dialogue,
        conservatoryFrame.sealsCollected,
        conservatoryFrame.sealsTotal,
        conservatoryFrame.motesCollected,
        conservatoryFrame.landmarkLabel,
        conservatoryFrame.sealToast,
      );
      controller.fixedUpdate(simDt, realDt, input, momentumCam, shell.world, soundEngine);
      if (playerState.burstPending) {
        shell.spawnBurst(playerState.burstPos, playerState.burstColor, playerState.burstScale);
        playerState.burstPending = false;
      }
      engine.setTargetTimeScale(controller.getDesiredTimeScale());
      soundEngine.updateContinuous(
        playerState.speed,
        playerState.isSkiing,
        engine.getTimeScale(),
      );

      // Pause camera orbit while Mode Selector is open so Right Stick aims the bank cleanly
      if (!controller.isSelectorOpen()) {
        const camBank =
          playerState.wingsOpen || playerState.kartActive
            ? THREE.MathUtils.clamp(playerState.visualLean * 0.55, -1, 1)
            : 0;
        momentumCam.update(
          realDt,
          input,
          {
            position: playerState.position,
            velocity: playerState.velocity,
            facingYaw: playerState.facingYaw,
            bankFactor: camBank,
            gravityDir: playerState.gravityDir,
            gravityScale: playerState.gravityScale,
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
        playerState.subStateLabel,
        playerState.grappleTargetInRange,
        playerState.tetherActive || playerState.leftTetherActive,
        momentumCam.getZoomKick(),
      );
    },

    onRender(alpha) {
      renderPos.lerpVectors(playerState.prevPosition, playerState.position, alpha);
      momentumCam.syncRenderPosition(renderPos);
      const emitTrail = playerState.isSkiing && playerState.speed > 6;
      shell.updatePlayerPose(
        renderPos,
        playerState.facingYaw,
        playerState.visualLean,
        playerState.visualCrouch,
        playerState.pushKickPulse,
        emitTrail,
        playerState.tetherActive,
        playerState.tetherAnchor,
        playerState.tetherColor,
        playerState.leftTetherActive,
        playerState.leftTetherAnchor,
        playerState.leftTetherColor,
        controller.getActiveMode().color,
        playerState.wingsOpen,
        playerState.chuteOpen,
        playerState.flightPitch,
        playerState.homingTargetActive,
        playerState.homingTargetPos,
        playerState.blinkMarkerActive,
        playerState.blinkMarkerPos,
        playerState.blinkMarkerIsPrecision,
        playerState.blinkMarkerLedgeSnap,
        playerState.blinkVectorAimActive,
        playerState.blinkLaunchDir,
        playerState.warpAnchorActive,
        playerState.warpAnchorPos,
        playerState.gravityAimActive,
        playerState.gravityAimDir,
        playerState.gravityDir,
        playerState.gravityScale,
        playerState.kartActive,
        playerState.kartDriftTier,
        playerState.jetThrusting,
        playerState.burrowing,
        playerState.projectileActive,
        playerState.projectilePos,
        playerState.projectileColor,
      );
      shell.syncOverhaulVisuals(playerState, renderPos);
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
