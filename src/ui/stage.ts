// Backdrops and foes as textures: the picture art keys `bg_<place>` and `enemy_<id>` name when they
// are loaded, else the drawings of ui/stagePaint.ts and ui/foePaint.ts, each painted once per game.
import * as Phaser from 'phaser';
import { coverScale } from './art';
import { hexToInt } from './color';
import { artScale, foeSource, SHEET_CELLS } from './foeArt';
import { FOE_MARGIN, foeSize, paintFoe } from './foePaint';
import { SAFE, viewArea, type Rect } from './layout';
import { paintStage, stageLook } from './stagePaint';
import { loadTheme, type Theme } from './theme';

/** The painted backdrop's size: a 20:9 phone's view, the safe area in its middle. */
const STAGE = { w: 2400, h: 1080 } as const;

/** Paints `key` once on a `w` x `h` canvas texture. */
function painted(scene: Phaser.Scene, key: string, w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): string {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return '__WHITE';
  paint(tex.getContext());
  tex.refresh();
  return key;
}

/**
 * The texture of place `name`: the loaded picture `bg_<name>`, else the bundled picture of the
 * place it is drawn as (its own, or stagePaint.ts stageLook's: 닫힌 체육관 the gym's, any name with
 * no drawing 재개발 구역's street), else its drawing, painted once per game.
 */
export function stageTexture(scene: Phaser.Scene, name: string): string {
  const art = `bg_${name}`;
  const places: Record<string, string> = { garage: 'city_bay', dorm: 'city_lounge', gym: 'city_gym', redevelopment: 'city_run' };
  if (scene.textures.exists(art)) return art;
  // garage has a picture but no drawing, so a name with a picture of its own keeps it before stageLook.
  const look = Object.hasOwn(places, name) ? name : stageLook(name);
  if (Object.hasOwn(places, look) && scene.textures.exists(places[look])) return places[look];
  return painted(scene, `stage-${name}`, STAGE.w, STAGE.h, c => paintStage(c, name, STAGE.w, STAGE.h));
}

/**
 * Adds place `name` as a full-view backdrop at depth -2, kept covering the view on every resize.
 * @example addStage(this, 'gym')
 */
export function addStage(scene: Phaser.Scene, name: string): Phaser.GameObjects.Image {
  const img = scene.add.image(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h / 2, stageTexture(scene, name)).setDepth(-2);
  const fit = (): void => { img.setScale(coverScale(img.width, img.height, viewArea(scene))); };
  fit();
  scene.scale.on('resize', fit);
  scene.events.once('shutdown', () => scene.scale.off('resize', fit));
  return img;
}

/**
 * Place `name` behind a menu screen: the backdrop under a veil of the night colour, `dim` strong at
 * the bottom where the panels lie and lighter at the top, so the place still shows between them.
 * @example addVeiledStage(this, theme, 'gym', 0.8)
 */
export function addVeiledStage(scene: Phaser.Scene, theme: Theme, name: string, dim: number): Phaser.GameObjects.Image {
  const img = addStage(scene, name), veil = scene.add.graphics().setDepth(-1.5), night = hexToInt(theme.colors.bg);
  const draw = (): void => {
    const v = viewArea(scene);
    veil.clear().fillGradientStyle(night, night, night, night, dim * 0.72, dim * 0.72, dim, dim).fillRect(v.x, v.y, v.w, v.h);
  };
  draw();
  scene.scale.on('resize', draw);
  scene.events.once('shutdown', () => scene.scale.off('resize', draw));
  return img;
}

/** How much bigger 거대 염 덩어리 stands than the lump's picture in a boss's slot: theme shape.giantScale, read once. */
let giantScale: number | undefined;
const giant = (): number => (giantScale ??= loadTheme().shape.giantScale);

/** A foe's texture and how to stand it in `slot`: the image's scale, and its origin at the figure's feet. */
export type FoeLook = { key: string; art: boolean; scale: number; originX: number; originY: number };

/**
 * Enemy `id` standing in `slot` (its feet on the slot's bottom edge): the loaded picture
 * `enemy_<id>` fitted inside, else the bundled sheet's cell, else the drawing. 거대 염 덩어리 (the
 * rematch boss) stands as the 염 덩어리's picture, loaded or bundled, bigger in a boss's slot
 * (ui/foeArt.ts foeSource); a loaded picture grows no taller than the slot (artScale).
 */
export function foeLook(scene: Phaser.Scene, id: string, slot: Rect): FoeLook {
  const from = foeSource(id, slot.h, k => scene.textures.exists(k), giant());
  if (from.kind === 'art') {
    // Grown (a stand-in in a boss's slot) no taller than the slot: the intent badge stands over it.
    const art = `enemy_${from.id}`, src = scene.textures.get(art).getSourceImage();
    return { key: art, art: true, scale: artScale({ w: src.width, h: src.height }, slot, from.grow), originX: 0.5, originY: 1 };
  }
  if (from.kind === 'sheet') {
    const cell = from.id, enemy = (SHEET_CELLS as readonly string[]).indexOf(cell);
    const key = painted(scene, 'city-foe-' + cell, 600, 600, c => {
      const src = scene.textures.get('city_foes').getSourceImage() as HTMLImageElement;
      const w = src.width / 2, h = src.height / 2;
      c.drawImage(src, (enemy % 2) * w, enemy < 2 ? 0 : h - 16, w, h - 16, 0, 0, 600, 600);
    });
    return { key, art: false, scale: (Math.min(slot.w, slot.h) / 600) * from.grow, originX: 0.5, originY: cell === 'heat_lump' ? 0.88 : 0.98 };
  }
  const side = Math.min(slot.w, slot.h) * foeSize(id), px = slot.h > 400 ? 1024 : 720, whole = 100 + 2 * FOE_MARGIN;
  const key = painted(scene, `foe-${id}-${px}`, px, px, c => paintFoe(c, id, px));
  return { key, art: false, scale: (side * whole) / 100 / px, originX: 0.5, originY: (100 + FOE_MARGIN) / whole };
}

/** The slow embers over a stage: `n` sparks rising and fading, over and over, from the right side. */
export function addEmbers(scene: Phaser.Scene, n: number, color: number, depth = -1): void {
  const key = 'stage-ember';
  if (!scene.textures.exists(key)) {
    painted(scene, key, 16, 16, c => {
      const g = c.createRadialGradient(8, 8, 0, 8, 8, 8);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.75)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 16, 16);
    });
  }
  const v = viewArea(scene);
  for (let i = 0; i < n; i++) {
    // Fixed, uneven places and paces: nothing here draws on the game's dice.
    const f = (i * 0.618) % 1, x = v.x + v.w * (0.3 + 0.68 * f), y = 780 - ((i * 97) % 260);
    const e = scene.add.image(x, y, key).setTint(color).setAlpha(0).setDepth(depth).setScale(0.45 + ((i * 37) % 60) / 90);
    scene.tweens.add({ targets: e, y: y - 300 - ((i * 53) % 200), x: x - 60 + ((i * 71) % 130), duration: 4200 + ((i * 613) % 3600), delay: (i * 420) % 3800, repeat: -1, ease: 'Sine.easeOut' });
    scene.tweens.add({ targets: e, alpha: { from: 0, to: 0.85 }, duration: 1300 + ((i * 331) % 900), delay: (i * 420) % 3800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }
}
