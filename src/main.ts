// The page: loads the bundled fonts, then boots Phaser in landscape (Boot -> Title -> Lobby, Story, Party -> Run ->
// Battle -> Augment -> Result, Gallery -> Album). The rules live in core/;
// what the checks drive is in hook.ts. With ?manual=1 Phaser's loop sleeps and
// window.game.step() moves it one step at a time.

import * as Phaser from 'phaser';
import themeData from '../data/theme.json';
import { AlbumScene } from './scenes/AlbumScene';
import { AugmentScene } from './scenes/AugmentScene';
import { BattleScene } from './scenes/BattleScene';
import { BootScene } from './scenes/BootScene';
import { GalleryScene } from './scenes/GalleryScene';
import { LobbyScene } from './scenes/LobbyScene';
import { GreetScene } from './scenes/GreetScene';
import { CareScene } from './scenes/CareScene';
import { EventScene } from './scenes/EventScene';
import { PartyScene } from './scenes/PartyScene';
import { ResultScene } from './scenes/ResultScene';
import { RunScene } from './scenes/RunScene';
import { StoryScene } from './scenes/StoryScene';
import { TitleScene } from './scenes/TitleScene';
import { UiKitScene } from './scenes/UiKitScene';
import { progressSummary, seedOf } from './scenes/ctx';
import { readHookState } from './scenes/hookState';
import { clock, install, manual } from './hook';
import { defaultTuning } from './core/tuning';
import { SAFE, computeViewArea } from './ui/layout';
import { loadFonts } from './ui/fonts';
import { lockLandscape } from './platform/orientation';
import { watchBack } from './platform/backButton';
import { routeBack } from './scenes/backRoute';
import { paceLoop } from './platform/framePace';
import { meterStep, startMeter } from './platform/frameMeter';
import { DIAG_REGISTRY_KEY, readDiag, type DiagRun, type DiagSettings } from './platform/diag';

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

// The bundled fonts go into document.fonts before Phaser exists, so no scene can draw a Text in
// a fallback face (docs/ui/ui-direction.md §4.5). The wait is bounded: boot never hangs on it.
void loadFonts(defaultTuning.fontLoadTimeoutMs).then(start);

/** The game's own settings, which the diagnostics panel can change on a device (platform/diag.ts). */
const DIAG_DEFAULTS: DiagSettings = { msaa: defaultTuning.msaa, cap: defaultTuning.frameCap };

/** Creates the game and installs window.game. */
function start(): void {
  const diag = readDiag(DIAG_DEFAULTS);
  const game = new Phaser.Game({
    // Given the page's canvas, Phaser needs its renderer named: WebGL where the browser has it.
    type: hasWebGL() ? Phaser.WEBGL : Phaser.CANVAS,
    canvas: document.querySelector<HTMLCanvasElement>('#game')!,
    width: SAFE.w,
    height: SAFE.h,
    // The theme's navy, as the page and the boot mark over it (index.html): the frames before the
    // first screen wipes in are that one colour, never black. Read from the file as it is, so a
    // theme that does not validate still fails in Boot, where the player is told.
    backgroundColor: themeData.colors.bg,
    scale: { mode: Phaser.Scale.EXPAND, autoCenter: Phaser.Scale.CENTER_BOTH },
    input: { keyboard: false },
    // No browser menu on a right-click over the game (PC and web): it would keep the release from
    // the game, which would then take the mouse button as still down (backRoute.ts ignores the back
    // button, Escape, while a pointer is down).
    disableContextMenu: true,
    audio: { noAudio: true },
    // MSAA of the WebGL canvas: on unless a device experiment turned it off (diagnostics panel).
    render: { antialiasGL: diag.msaa },
    banner: false,
    // Keep in step with IMPLEMENTED_SCENES (src/startup.ts).
    scene: [
      BootScene, TitleScene, GreetScene, LobbyScene, CareScene, StoryScene, PartyScene, RunScene, BattleScene, AugmentScene, ResultScene, GalleryScene, AlbumScene, EventScene, UiKitScene,
    ],
  });

  game.registry.set(DIAG_REGISTRY_KEY, { running: diag, defaults: DIAG_DEFAULTS } satisfies DiagRun);
  // The Android back button, and Escape in a browser: the screen on top answers it (backRoute.ts).
  // @capacitor/app keeps the app from closing by itself on it, so it is watched from the start:
  // until a screen past Boot is up, it quits as before.
  watchBack(() => routeBack(game));
  // For the frame-time instrument pasted into a device's console after the game started (F-02).
  window.__phaserGame = game;

  /** The scene the player is looking at: the first active scene that is not Boot, else Boot. */
  function activeScene(): string {
    const active = game.scene.getScenes(true).map(s => s.scene.key);
    return active.find(k => k !== 'Boot') ?? active[0] ?? 'Boot';
  }

  let phaserTime = 0, lastFrame = clock.now();
  game.events.on('step', () => { lastFrame = clock.now(); meterStep(); });
  startMeter(() => meterInfo(game, diag, activeScene()));


  // Phaser starts its loop only once it has booted (Game.start, right after READY), and a
  // sleep() before that does nothing. So the hook goes in, and ?manual=1 puts the loop to sleep,
  // in the microtask after start: window.game appears only once the game can be driven, and in
  // manual mode no frame runs except through window.game.step().
  game.events.once(Phaser.Core.Events.READY, () => queueMicrotask(() => {
    if (manual) game.loop.sleep();
    else paceLoop(game.loop, diag.cap);
    // Every screen's tween clock (the scenes exist from READY on): a frame longer than config
    // fxTweenMaxLagMs moves the tweens only fxTweenLagSkipMs, so a screen whose create() takes long
    // (more so on a phone) plays its entrance from the start instead of jumping into the middle.
    const lag = defaultTuning.battle;
    for (const scene of game.scene.scenes) {
      scene.events.on(Phaser.Scenes.Events.CREATE, () => scene.tweens.setLagSmooth(lag.tweenMaxLagMs, lag.tweenLagSkipMs));
    }
    // window.game: Phaser's own frame, with Phaser's time moved on by exactly one STEP.
    install({
      get scene() { return activeScene(); },
      get state() {
        const s = game.scale.gameSize;
        return {
          ...readHookState(game.registry), scene: activeScene(), view: computeViewArea(s.width, s.height),
          progress: progressSummary(game.registry), seed: seedOf(game.registry),
        };
      },
      press(code: string) { hit.add(code); },
      hold(code: string, on: boolean) { if (on) down.add(code); else down.delete(code); },
      step(n = 1) { for (let i = 0; i < n; i++) { phaserTime += STEP * 1000; game.step(phaserTime, STEP * 1000); } },
    });
  }));

  // A headless browser on a time budget runs timers but almost no animation frames, so a
  // screenshot after its wait would show the first frame. A timer runs one of Phaser's frames
  // when none has come for 100 ms on a visible page; a hidden tab stays paused. Only an automated
  // or headless browser gets it: on a phone a long frame (a scene being built) would otherwise be
  // followed by a second, stacked step (battle feel findings P9).
  const automated = navigator.webdriver || /Headless/.test(navigator.userAgent);
  if (!manual && automated) setInterval(() => {
    const now = clock.now();
    if (game.isBooted && document.visibilityState === 'visible' && now - lastFrame > 0.1) {
      game.step(now * 1000, (now - lastFrame) * 1000);
    }
  }, 50);
}

/** The GPU's name and whether the canvas has MSAA, read once from the WebGL context ('Canvas' without one). */
let gpu: { name: string; msaa: string } | null = null;

/**
 * The frame meter's second line: what is being measured, so results from different builds,
 * devices and settings are not mixed (perf review: build, renderer, canvas size, settings, screen).
 */
function meterInfo(game: Phaser.Game, diag: DiagSettings, scene: string): string {
  if (!gpu) {
    const gl = (game.renderer as { gl?: WebGLRenderingContext }).gl;
    if (!gl) gpu = { name: 'Canvas', msaa: '-' };
    else {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '?');
      // The context's own attribute: gl.SAMPLES reads whatever framebuffer is bound at that moment.
      const msaa = gl.getContextAttributes()?.antialias ? '켬' : '끔';
      gpu = { name: name.length > 36 ? `${name.slice(0, 35)}…` : name, msaa };
    }
  }
  const st = readHookState(game.registry) as { battle?: { units: { side: string }[]; speed: number; auto: boolean } };
  const b = scene === 'Battle' ? st.battle : undefined;
  const where = b ? `전투 ${b.units.filter(u => u.side === 'ally').length}인 ${b.speed}배속${b.auto ? ' AUTO' : ''}` : scene;
  const cap = diag.cap === 0 ? '없음' : String(diag.cap);
  return `빌드 ${__FUNCH_BUILD__} · ${gpu.name} · 캔버스 ${game.canvas.width}×${game.canvas.height} · MSAA ${gpu.msaa} · 제한 ${cap} · ${where}`;
}

