import type { SoundEngine } from '../audio/SoundEngine';
import type { MomentumCamera } from '../camera/MomentumCamera';
import type { InputSnapshot } from '../input/InputState';
import type { CollisionWorld } from '../physics/CollisionWorld';
import type { PlayerState } from './PlayerState';

export type ModeId =
  // Center Bank (Stick Neutral)
  | 'web-swing'
  | 'skate-ski'
  | 'wingsuit'
  | 'parkour'
  // Left Bank (Stick Left)
  | 'sonic-rail'
  | 'blink'
  | 'gravity-shift'
  | 'summon-kart'
  // Right Bank (Stick Right)
  | 'bounce-gel'
  | 'impulse-rocket'
  | 'jet-boost'
  | 'burrow-dig';

/** -1 = Left Stick Bank, 0 = Center Bank (Neutral), 1 = Right Stick Bank */
export type ModeBank = -1 | 0 | 1;

/** 0 = Top (X), 1 = Right (A), 2 = Bottom (B), 3 = Left (Y) */
export type FaceSlot = 0 | 1 | 2 | 3;

export interface ModeControlLabels {
  primary: string;
  secondary: string;
  utility: string;
}

export interface ModeContext {
  readonly state: PlayerState;
  readonly input: Readonly<InputSnapshot>;
  readonly camera: MomentumCamera;
  readonly world: CollisionWorld;
  readonly realDt: number;
  readonly audio?: SoundEngine;
}

export interface MovementMode {
  readonly id: ModeId;
  readonly name: string;
  readonly shortName: string;
  readonly bank: ModeBank;
  readonly faceSlot: FaceSlot;
  readonly color: string;
  readonly accentColor: string;
  readonly controls: ModeControlLabels;
  readonly implemented: boolean;

  onEnter(ctx: ModeContext): void;
  onExit(ctx: ModeContext): void;
  fixedUpdate(simDt: number, ctx: ModeContext): void;
}
