// ActorPanel: who acts now, at the HUD's left end — his face large, his name and level. While the
// enemies act it stays on the ally the board shows, dimmed with it. The faces are baked and the
// names built once, so a turn passing on only swaps which one shows.
import type * as Phaser from 'phaser';
import { faceArt, type ArtResolver } from '../ui/art';
import { BAKE, bake, paintFace, pictureOf } from '../ui/bake';
import { mix, rgba } from '../ui/color';
import type { Rect } from '../ui/layout';
import { fill, line, vgrad, within } from '../ui/paint';
import { framePoints, insetPolygon } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** One ally the panel can show. */
export type ActorFace = { uid: string; char: string; name: string; level: number };

/** The acting ally's panel at `rect` (world px). */
export class ActorPanel {
  private readonly faces = new Map<string, Phaser.GameObjects.Container>();
  private readonly box: Phaser.GameObjects.Container;
  /** The loaded picture each ally's face shows, by uid (null: the stand-in). */
  readonly art: Record<string, string | null> = {};
  private shown: string | null = null;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, readonly rect: Rect, faces: readonly ActorFace[], resolve: ArtResolver, depth: number) {
    this.box = scene.add.container(rect.x, rect.y).setDepth(depth);
    const t = theme, col = t.colors, sp = t.space, { w, h } = rect;
    for (const f of faces) {
      const pick = faceArt(resolve, f.char), pic = pictureOf(scene, pick?.key ?? null);
      this.art[f.uid] = pic ? pick!.key : null;
      const key = bake(scene, `actor-${f.char}-${pic ? pick!.key : 'figure'}`, w, h, c => {
        const outer = framePoints(w, h, t.shape.frameCut), face = insetPolygon(outer, 3);
        fill(c, outer, vgrad(c, 0, h, [[0, col.gold], [1, mix(col.panelEdge, col.accent, 0.4)]]));
        paintFace(c, t, face, { x: 0, y: 0, w, h }, { char: f.char, pic, focusY: pick?.focusY ?? 0 });
        within(c, face, () => {
          c.fillStyle = vgrad(c, h * 0.58, h, [[0, rgba(col.bg, 0)], [1, rgba(col.bg, 0.95)]]);
          c.fillRect(0, h * 0.58, w, h * 0.42);
        });
        line(c, insetPolygon(outer, 9), rgba(col.gold, 0.35), 1, true);
      });
      const name = addText(scene, t, 'label', f.name, col.text).setOrigin(0, 1).setPosition(sp[5], h - sp[4]);
      const level = addText(scene, t, 'numberStat', `LV ${f.level}`, col.gold).setOrigin(1, 1).setPosition(w - sp[4], h - sp[4]);
      const box = scene.add.container(0, 0, [scene.add.image(0, 0, key).setOrigin(0).setScale(1 / BAKE), name, level]).setVisible(false);
      this.faces.set(f.uid, box);
      this.box.add(box);
    }
  }

  /** Shows ally `uid` (null: nobody), dimmed unless it is his turn. */
  show(uid: string | null, mine: boolean, ms: (ms: number) => number, animate: boolean): void {
    const m = this.theme.motion, tw = this.scene.tweens;
    if (uid !== this.shown) {
      this.shown = uid;
      this.faces.forEach((f, id) => f.setVisible(id === uid));
      const face = uid !== null ? this.faces.get(uid) : undefined;
      if (face) {
        tw.killTweensOf(face);
        face.setX(0).setAlpha(1);
        if (animate) {
          face.setX(-this.theme.space[6]).setAlpha(0);
          tw.add({ targets: face, x: 0, alpha: 1, duration: ms(m.panelIn.ms), ease: m.panelIn.ease });
        }
      }
    }
    const alpha = mine ? 1 : 0.6;
    if (this.box.alpha !== alpha) {
      tw.killTweensOf(this.box);
      tw.add({ targets: this.box, alpha, duration: ms(m.dim.ms), ease: m.dim.ease });
    }
  }
}
