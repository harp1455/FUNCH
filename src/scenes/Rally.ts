import * as Phaser from 'phaser';
import { faceArt, type ArtResolver } from '../ui/art';
import { bake, BAKE, drawCover, drawFigure, pictureOf } from '../ui/bake';
import { rgba } from '../ui/color';
import { viewArea, type Rect } from '../ui/layout';
import { line, vgrad } from '../ui/paint';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import { backdrop, pose } from './callArt';
import { setInMotion } from './uiBounds';

type Ally = { uid: string; defId: string };

/** The faces on the button are the same standing allies that will enter the cut-in. */
export class RallyButton {
  private readonly box: Phaser.GameObjects.Container;
  private readonly arrow: Phaser.GameObjects.Image;
  private readonly hit: Phaser.GameObjects.Zone;
  private readonly heads = new Map<string, Phaser.GameObjects.Image>();
  private on = false;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, readonly rect: Rect, depth: number,
    onTap: () => void, allies: readonly Ally[], art: ArtResolver, private readonly pace: (ms: number) => number) {
    const col = theme.colors, { w, h } = rect;
    const key = bake(scene, 'rally-call', w, h, c => {
      c.beginPath();
      c.roundRect(0, 0, w, h, h / 2);
      c.fillStyle = col.surge;
      c.fill();
      c.clip();
      c.fillStyle = col.ink;
      c.beginPath();
      c.ellipse(72, h / 2, 160, 86, 0, 0, 2 * Math.PI);
      c.fill();
      for (let i = 0; i < 11; i++) for (let j = 0; j < 9; j++) {
        c.beginPath();
        c.arc(w - 190 + i * 10, j * 10 + 4, i * 0.34, 0, 2 * Math.PI);
        c.fillStyle = rgba(col.ink, 0.45);
        c.fill();
      }
    });
    const plate = scene.add.image(0, 0, key).setScale(1 / BAKE);
    this.arrow = scene.add.image(276, 0, bake(scene, 'call-arrow', 64, 64, c => {
      c.beginPath();
      c.arc(32, 32, 32, 0, 2 * Math.PI);
      c.fillStyle = col.ink;
      c.fill();
      line(c, [{x: 17, y: 32}, {x: 47, y: 32}], col.surge, 6);
      line(c, [{x: 34, y: 18}, {x: 48, y: 32}, {x: 34, y: 46}], col.surge, 6);
    })).setScale(1 / BAKE);
    const word = addText(scene, theme, 'call', '전원 협공', col.ink).setOrigin(0.5).setX(54);
    this.box = scene.add.container(rect.x + w / 2, rect.y + h / 2, [plate, word, this.arrow]).setDepth(depth).setVisible(false);
    for (const a of allies) {
      const face = faceArt(art, a.defId), pic = pictureOf(scene, face?.key ?? null);
      const tex = bake(scene, `call-head-${face?.key ?? a.defId}`, 76, 76, c => {
        const r = { x: 0, y: 0, w: 76, h: 76 };
        c.beginPath();
        c.arc(38, 38, 36, 0, 2 * Math.PI);
        c.fillStyle = col.blue;
        c.fill();
        c.clip();
        if (pic) drawCover(c, pic, r, face!.focusY);
        else drawFigure(c, theme, r, a.defId);
        c.strokeStyle = col.ink;
        c.lineWidth = 5;
        c.stroke();
      });
      const head = scene.add.image(0, 0, tex).setScale(1 / BAKE);
      this.heads.set(a.uid, head);
      this.box.add(head);
    }
    this.hit = scene.add.zone(rect.x + w / 2, rect.y + h / 2, w, h).setDepth(depth).setInteractive({ useHandCursor: true });
    this.hit.input!.enabled = false;
    this.hit.on('pointerup', () => { if (this.on) onTap(); });
  }

  /** True while it takes taps. */
  get shown(): boolean { return this.on; }

  /** Keep the hit zone still while the arrow beckons. */
  show(on: boolean, standing: readonly string[]): void {
    if (on === this.on) return;
    this.on = this.hit.input!.enabled = on;
    const tw = this.scene.tweens, m = this.theme.motion, box = this.box;
    tw.killTweensOf([box, this.arrow]);
    box.setVisible(on);
    if (!on) return;
    this.heads.forEach((head, id) => {
      const i = standing.indexOf(id);
      head.setVisible(i >= 0).setX(-218 + (i - (standing.length - 1) / 2) * Math.min(58, 144 / Math.max(1, standing.length - 1)));
    });
    box.setAlpha(0).setY(this.rect.y + this.rect.h / 2 + 12);
    tw.add({ targets: box, alpha: 1, y: this.rect.y + this.rect.h / 2, duration: this.pace(m.aimIn.ms), ease: m.aimIn.ease });
    tw.add({ targets: this.arrow, x: { from: 276, to: 290 }, duration: this.pace(m.turnPulse.ms / 2), ease: m.turnPulse.ease, yoyo: true, repeat: -1 });
  }
}

/** A shared stage. No reserved slot survives a knockout. */
export class RallyCut {
  /** Cut-ins started. */
  played = 0;
  /** True while on screen. */
  active = false;
  private readonly stage: Phaser.GameObjects.Container;
  private readonly word: Phaser.GameObjects.Container;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly cast = new Map<string, Phaser.GameObjects.Image>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private running: Phaser.Tweens.Tween[] = [];
  private done: (() => void) | null = null;
  private skippable = false;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, depth: number,
    private readonly art: ArtResolver, private readonly canSkip: () => boolean) {
    const v = viewArea(scene), col = theme.colors;
    this.stage = scene.add.container(0, 0).setDepth(depth).setVisible(false);
    this.queue.add(() => this.stage.add(backdrop(scene, theme, true)));
    const shade = bake(scene, 'rally-shade', 8, 400, c => {
      c.fillStyle = vgrad(c, 0, 400, [[0, rgba(col.ink, 0)], [0.72, rgba(col.ink, 0.93)], [1, col.ink]]);
      c.fillRect(0, 0, 8, 400);
    }, 1);
    const left = addText(scene, theme, 'impact', '전원', col.paper).setOrigin(1, 0.5).setPosition(-100, 14);
    const right = addText(scene, theme, 'headline', '협공', col.surge).setOrigin(0, 0.5).setX(-80);
    this.word = scene.add.container(960, 880, [scene.add.image(0, 0, shade).setDisplaySize(v.w, 400), left, right]).setDepth(depth + 1).setVisible(false);
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth + 2).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerup', () => { if (this.skippable && this.canSkip()) this.end(); });
  }

  /** Use tall poses for larger parties so the hands of wide poses never cover another face. */
  prepare(allies: readonly Ally[]): void {
    allies.forEach(a => this.queue.add(() => {
      const img = pose(this.scene, this.theme, this.art, a.defId, allies.length > 2);
      this.cast.set(a.uid, img);
      this.stage.add(img);
    }, a.uid));
  }

  /** Builds the next poses within the frame budget. */
  update(budgetMs: number): void {
    if (this.queue.left > 0) this.queue.run(budgetMs);
  }

  /** Enter from both wings, then advance together. A tap skips to the strikes. */
  play(uids: readonly string[], ms: number, done: () => void): void {
    const m = this.theme.motion, tw = this.scene.tweens;
    this.played++;
    this.active = true;
    this.done = done;
    this.skippable = false;
    this.zone.input!.enabled = true;
    this.stage.setVisible(true).setAlpha(0);
    this.word.setVisible(true).setAlpha(0).setY(960);
    const n = uids.length, dx = Math.min(790, 1920 / n);
    this.running = [tw.add({ targets: this.stage, alpha: 1, duration: ms * 0.16, ease: m.cutin.ease })];
    this.cast.forEach((img, uid) => {
      const i = uids.indexOf(uid);
      img.setVisible(i >= 0);
      if (i < 0) return;
      const side = i - (n - 1) / 2, x = 960 + side * dx, y = 90 + Math.abs(side) * 46;
      const zoom = Math.min(1080, dx * 1.75) / img.height;
      img.setPosition(x + Math.sign(side) * dx, y + 110).setAlpha(0).setScale(zoom);
      this.running.push(
        tw.add({ targets: img, x, y, alpha: 1, duration: ms * 0.32, ease: m.cutin.ease, delay: ms * 0.14 * i / n }),
        tw.add({ targets: img, scale: zoom * 1.14, duration: ms * 0.7, delay: ms * 0.3, ease: m.strike.ease }),
      );
    });
    setInMotion(this.word, true);
    this.running.push(
      tw.add({ targets: this.word, y: 880, alpha: 1, duration: ms * 0.19, delay: ms * 0.28, ease: m.cutin.ease, onComplete: () => setInMotion(this.word, false) }),
      tw.addCounter({ duration: Math.min(ms * 0.4, m.skipGuard.ms), onComplete: () => { this.skippable = true; } }),
      tw.add({ targets: [this.stage, this.word], alpha: 0, duration: ms * 0.13, delay: ms * 0.87, ease: m.panelOut.ease, onComplete: () => this.end() }),
    );
  }

  private end(): void {
    if (!this.active) return;
    this.active = this.skippable = this.zone.input!.enabled = false;
    this.running.forEach(r => r.remove());
    this.running = [];
    this.stage.setVisible(false);
    this.word.setVisible(false);
    setInMotion(this.word, false);
    const done = this.done;
    this.done = null;
    done?.();
  }
}
