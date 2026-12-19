// Boot: the first scene. It will load data and assets (later tasks), then starts the first screen.
import * as Phaser from 'phaser';
import { startSceneFromAddress } from '../startup';

/** Loads what the game needs, then hands over to the scene `?scene=` asked for (Title by default). */
export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  create(): void {
    this.scene.start(startSceneFromAddress());
  }
}
