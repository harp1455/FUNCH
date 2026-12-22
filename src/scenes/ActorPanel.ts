import type * as Phaser from 'phaser';
import { faceArt, type ArtResolver } from '../ui/art';
import { pictureOf } from '../ui/bake';
import type { Rect } from '../ui/layout';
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
    const t = theme, col = t.colors, { w, h } = rect;
    for (const f of faces) {
      const pick = faceArt(resolve, f.char), pic = pictureOf(scene, pick?.key ?? null);
      this.art[f.uid] = pic ? pick!.key : null;
      const name = addText(scene, t, 'call', f.name, col.paper).setOrigin(0, 0.5).setPosition(0, h / 2);
      name.setScale(Math.min(1, (w - 80) / name.width));
      const level = addText(scene, t, 'caption', 'Lv.' + f.level, col.ice).setOrigin(1, 0.5).setPosition(w - 4, h / 2 + 4);
      const box = scene.add.container(0, 0, [name, level]).setVisible(false);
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
