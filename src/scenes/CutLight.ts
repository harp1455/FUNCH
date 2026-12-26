import * as Phaser from 'phaser';
import { hexToInt } from '../ui/color';
import { viewArea } from '../ui/layout';
import type { Theme } from '../ui/theme';
import { impactAtlas, type Stamp } from './impactArt';

type Image = Phaser.GameObjects.Image;

/** Light behind the portraits and sparks in front. The cut-in owns the clock and its skip. */
export class CutLight {
  private readonly back: Phaser.GameObjects.Container;
  private readonly front: Phaser.GameObjects.Container;
  private readonly rays: Image[] = [];
  private readonly edges: Image[] = [];
  private readonly ribbons: Image[] = [];
  private readonly flecks: Image[] = [];
  private readonly width: number;

  constructor(private readonly scene: Phaser.Scene, private readonly t: Theme, private readonly team: boolean) {
    const atlas = impactAtlas(scene);
    this.width = viewArea(scene).w;
    this.back = scene.add.container(0, 0).setVisible(false);
    this.front = scene.add.container(0, 0).setVisible(false);
    const sprite = (layer: Phaser.GameObjects.Container, frame: Stamp): Image => {
      const img = scene.add.image(0, 0, atlas, frame).setBlendMode(Phaser.BlendModes.ADD);
      layer.add(img);
      return img;
    };
    for (let i = 0; i < 2; i++) {
      this.rays.push(sprite(this.back, 'wake'));
      this.edges.push(sprite(this.back, 'glint'));
      this.ribbons.push(sprite(this.front, 'crescent'));
    }
    for (let i = 0; i < 32; i++) this.flecks.push(sprite(this.front, i % 4 ? 'streak' : 'star'));
  }

  /** Slot between the city and the cast once both are ready. */
  mount(stage: Phaser.GameObjects.Container): void {
    if (this.back.parentContainer === stage) return;
    stage.addAt(this.back.setVisible(true), 1);
    stage.add(this.front.setVisible(true));
  }

  /** A solo accelerates toward the actor's strike. A team converges from both wings. */
  play(ms: number, dir: number, color: string): Phaser.Tweens.Tween {
    const half = this.width / 2;
    for (let i = 0; i < 2; i++) {
      const tint = hexToInt(this.team && i ? this.t.colors.ice : color);
      this.rays[i].setTint(tint);
      this.edges[i].setTint(tint);
      this.ribbons[i].setTint(tint);
    }
    this.flecks.forEach((img, i) => img.setTint(hexToInt(i % 3 ? color : this.t.colors.paper)));

    const frame = (t: number): void => {
      const enter = 1 - (1 - Math.min(1, t * 3)) ** 3, exit = Math.max(0, (t - 0.71) / 0.29) ** 2;
      const travel = 0.35 * enter + t * 0.29 + 0.36 * exit;
      for (let i = 0; i < 2; i++) {
        const sign = i ? 1 : -1;
        const side = this.team ? sign : dir;
        const x = 960 + side * half * (0.81 - travel * 0.46);
        this.edges[i].setPosition(x, 475 + sign * 255).setDisplaySize(1690, 1240)
          .setAlpha(0.88 - 0.48 * enter + 0.42 * exit);
        this.rays[i].setPosition(x, this.team ? 500 : 530 + sign * 325).setFlipX(side === 1)
          .setDisplaySize(half * 1.66, this.team ? 1380 : 710).setAngle(this.team ? sign * 13 : -dir * 12)
          .setAlpha(0.84 - 0.36 * enter + 0.48 * exit);
        // Skim below the eyes and clear the title before it settles.
        const y = this.team ? 992 - enter * 214 : 1040 + i * 130 - enter * 116;
        this.ribbons[i].setFlipX(side === -1).setPosition(960 + side * (half * 0.97 - travel * 910), y - exit * (this.team ? 130 : 240))
          .setDisplaySize(half * (1.55 + t), 820 + i * 120).setAngle(side * (this.team ? 4 : i * 8 + 13))
          .setAlpha(0.84 - enter * 0.54 + 0.38 * exit);
      }
      for (let i = 0; i < this.flecks.length; i++) {
        const side = this.team ? (i % 2 ? 1 : -1) : dir;
        const u = (i * 0.618 + travel * (0.54 + (i % 7) / 8)) % 1;
        const y = (i % 3 ? 735 : 82) + (i * 157 % 369) - u * 236;
        const size = i % 4 ? 18 + (i % 6) * 14 + exit * 270 : 22 + (i % 7) * 4;
        this.flecks[i].setPosition(960 + side * half * (1.06 - 2.1 * u), y)
          .setDisplaySize(size, i % 4 ? 41 : size).setAngle(side * 10 + (side > 0 ? 180 : 0))
          .setAlpha(Math.sin(Math.PI * u) * (i % 5 ? 0.87 : 0.52));
      }
    };
    frame(0);
    return this.scene.tweens.addCounter({ from: 0, to: 1, duration: Math.max(1, ms), onUpdate: tw => frame(tw.getValue() ?? 1) });
  }
}
