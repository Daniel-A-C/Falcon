import * as THREE from 'three';
import './style.css';
import { MomentumCamera } from './camera/MomentumCamera';
import { Engine } from './core/Engine';
import { SceneShell } from './core/SceneShell';
import { InputManager } from './input/InputManager';
import { createCapsuleResult } from './physics/Collider';
import { InputHud } from './ui/InputHud';

const canvas = document.querySelector<HTMLCanvasElement>('#falcon-canvas');
if (!canvas) {
  throw new Error('Falcon canvas element #falcon-canvas not found');
}

const statsEl = document.querySelector<HTMLElement>('#hud-stats');
const shell = new SceneShell(canvas);
const inputManager = new InputManager(canvas);
const inputHud = new InputHud();
const momentumCam = new MomentumCamera(shell.camera);

// Temporary kinematics stand-in to verify collision & camera until FLC-6/FLC-7
const PLAYER_RADIUS = 0.42;
const PLAYER_HALF_HEIGHT = 0.48;
const SPAWN_POS = new THREE.Vector3(0, 1.2, 6);

const playerPos = SPAWN_POS.clone();
const prevPlayerPos = SPAWN_POS.clone();
const playerVel = new THREE.Vector3();
let playerYaw = 0;
let isGrounded = false;

const camForward = new THREE.Vector3();
const camRight = new THREE.Vector3();
const moveWish = new THREE.Vector3();
const renderPos = new THREE.Vector3();
const capsuleResult = createCapsuleResult();

momentumCam.snapBehind(playerPos, playerYaw);

const engine = new Engine(
  {
    onFixedUpdate(dt) {
      const input = inputManager.poll();
      inputHud.update(input);

      if (input.actions.reset.justPressed) {
        playerPos.copy(SPAWN_POS);
        prevPlayerPos.copy(SPAWN_POS);
        playerVel.set(0, 0, 0);
        playerYaw = 0;
        momentumCam.snapBehind(playerPos, playerYaw);
      }

      prevPlayerPos.copy(playerPos);

      // Camera-relative horizontal wish direction
      momentumCam.getForwardXZ(camForward);
      momentumCam.getRightXZ(camRight);
      moveWish
        .set(0, 0, 0)
        .addScaledVector(camForward, input.moveY)
        .addScaledVector(camRight, input.moveX);
      if (moveWish.lengthSq() > 1) moveWish.normalize();

      const maxSpeed = input.actions.boost.pressed ? 24 : 13;
      const accel = isGrounded ? 55 : 18;
      playerVel.x += (moveWish.x * maxSpeed - playerVel.x) * Math.min(1, accel * dt * 0.15);
      playerVel.z += (moveWish.z * maxSpeed - playerVel.z) * Math.min(1, accel * dt * 0.15);

      if (isGrounded && input.actions.jump.justPressed) {
        playerVel.y = 11.5;
        isGrounded = false;
      }

      // Gravity
      playerVel.y -= 28 * dt;

      // Integrate & resolve against CollisionWorld
      playerPos.addScaledVector(playerVel, dt);
      shell.world.resolveCapsule(playerPos, PLAYER_RADIUS, PLAYER_HALF_HEIGHT, capsuleResult);
      playerPos.copy(capsuleResult.position);
      isGrounded = capsuleResult.grounded;

      if (isGrounded && playerVel.y < 0) {
        playerVel.y = 0;
      }
      if (capsuleResult.ceilingHit && playerVel.y > 0) {
        playerVel.y = 0;
      }

      if (moveWish.lengthSq() > 0.04) {
        playerYaw = Math.atan2(-moveWish.x, -moveWish.z);
      }

      momentumCam.update(
        dt,
        input,
        {
          position: playerPos,
          velocity: playerVel,
          facingYaw: playerYaw,
          bankFactor: 0,
        },
        shell.world,
      );
    },

    onRender(alpha) {
      renderPos.lerpVectors(prevPlayerPos, playerPos, alpha);
      shell.playerMesh.position.copy(renderPos);
      shell.playerMesh.rotation.y = playerYaw;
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
