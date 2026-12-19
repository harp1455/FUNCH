// The page: boots Phaser in landscape (Boot -> Title). The rules live in core/ (later tasks);
// what the checks drive is in hook.ts. With ?manual=1 Phaser's loop sleeps and
// window.game.step() moves it one step at a time.

import * as Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { TitleScene } from './scenes/TitleScene';
import { clock, install, manual } from './hook';
import { SAFE, computeViewArea } from './ui/layout';
import { lockLandscape } from './platform/orientation';

void lockLandscape();

const STEP = 1 / 60;
const down = new Set<string>(), hit = new Set<string>();
addEventListener('keydown', e => { if (!e.repeat) { down.add(e.code); hit.add(e.code); } });
addEventListener('keyup', e => down.delete(e.code));
addEventListener('blur', () => down.clear());

function hasWebGL(): boolean {
  const c = document.createElement('canvas');
  return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
}

const game = new Phaser.Game({
  // Given the page's canvas, Phaser needs its renderer named: WebGL where the browser has it.
  type: hasWebGL() ? Phaser.WEBGL : Phaser.CANVAS,
  canvas: document.querySelector<HTMLCanvasElement>('#game')!,
  width: SAFE.w,
  height: SAFE.h,
  backgroundColor: '#000000',
  scale: { mode: Phaser.Scale.EXPAND, autoCenter: Phaser.Scale.CENTER_BOTH },
  input: { keyboard: false },
  audio: { noAudio: true },
  banner: false,
  scene: [BootScene, TitleScene],
});

/** The scene the player is looking at: the first active scene that is not Boot, else Boot. */
function activeScene(): string {
  const active = game.scene.getScenes(true).map(s => s.scene.key);
  return active.find(k => k !== 'Boot') ?? active[0] ?? 'Boot';
}

let phaserTime = 0, lastFrame = clock.now();
game.events.on('step', () => { lastFrame = clock.now(); });

// window.game: Phaser's own frame, with Phaser's time moved on by exactly one STEP.
install({
  get scene() { return activeScene(); },
  get state() {
    const s = game.scale.gameSize;
    return { scene: activeScene(), view: computeViewArea(s.width, s.height) };
  },
  press(code: string) { hit.add(code); },
  hold(code: string, on: boolean) { if (on) down.add(code); else down.delete(code); },
  step(n = 1) { for (let i = 0; i < n; i++) { phaserTime += STEP * 1000; game.step(phaserTime, STEP * 1000); } },
});
if (manual) game.loop.sleep(); // ?manual=1: only window.game.step() moves the game

// A headless browser on a time budget runs timers but almost no animation frames, so a
// screenshot after its wait would show the first frame. A timer runs one of Phaser's frames
// when none has come for 100 ms on a visible page; a hidden tab stays paused.
if (!manual) setInterval(() => {
  const now = clock.now();
  if (game.isBooted && document.visibilityState === 'visible' && now - lastFrame > 0.1) {
    game.step(now * 1000, (now - lastFrame) * 1000);
  }
}, 50);
