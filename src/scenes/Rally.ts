import * as Phaser from 'phaser';
import { CutLight } from './CutLight';
import { faceArt, type ArtResolver } from '../ui/art';
import { bake, BAKE, drawCover, drawFigure, pictureOf } from '../ui/bake';
import { rgba } from '../ui/color';
import { viewArea, type Rect } from '../ui/layout';
import { line, vgrad } from '../ui/paint';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import { backdrop } from './callArt';
import { setInMotion } from './uiBounds';
import type { BattleCue } from './battleSound';
import type { CueHandle } from '../ui/soundCue';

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
      c.roundRect(0, 0, w, h, 12);
      c.fillStyle = col.paper;
      c.fill();
      c.clip();
      c.fillStyle = col.ink;
      c.fillRect(0, 0, 236, h);
      c.fillStyle = col.surge;
      c.fillRect(w - 102, 0, 102, h);
    });
    const plate = scene.add.image(0, 0, key).setScale(1 / BAKE);
    this.arrow = scene.add.image(276, 0, bake(scene, 'call-arrow', 64, 64, c => {
      for (const x of [11, 33]) line(c, [{x, y: 11}, {x: x + 19, y: 32}, {x, y: 53}], col.ink, 8);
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

/**
 * A shared stage. No reserved slot survives a knockout. It sounds battle.rally as it starts (spec
 * 2026-12-30-sound-design rule 12); a tap skip cuts that short, a natural end leaves it to ring out.
 */
export class RallyCut {
  /** Cut-ins started, and how many of them a tap skipped. */
  played = 0;
  skipped = 0;
  /** True while on screen. */
  active = false;
  private readonly stage: Phaser.GameObjects.Container;
  private readonly word: Phaser.GameObjects.Container;
  private readonly light: CutLight;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly cast = new Map<string, Phaser.GameObjects.Image>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private running: Phaser.Tweens.Tween[] = [];
  private done: (() => void) | null = null;
  private skippable = false;
  /** The effect the last cut started, held to cut it short. */
  private sound: CueHandle | null = null;

  /**
   * @param canSkip whether a tap may skip now (not while the battle is paused)
   * @param cue asks for a moment's effect (BattleScene: none once the battle is leaving)
   */
  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, depth: number,
    private readonly art: ArtResolver, private readonly canSkip: () => boolean, place: string, private readonly cue: BattleCue) {
    const v = viewArea(scene), col = theme.colors;
    this.stage = scene.add.container(0, 0).setDepth(depth).setVisible(false);
    this.queue.add(() => this.stage.add(backdrop(scene, true, place)));
    const shade = bake(scene, 'rally-shade', 8, 400, c => {
      c.fillStyle = vgrad(c, 0, 400, [[0, rgba(col.ink, 0)], [0.72, rgba(col.ink, 0.93)], [1, col.ink]]);
      c.fillRect(0, 0, 8, 400);
    }, 1);
    const title = addText(scene, theme, 'headline', '전원 협공', col.paper).setOrigin(0.5).setLetterSpacing(-3);
    const dash = bake(scene, 'team-sweep', 1060, 64, c => {
      const g = c.createLinearGradient(0, 0, 1060, 0);
      for (const p of [0, 0.47, 0.5, 0.53, 1]) g.addColorStop(p, p === 0.5 ? col.paper : rgba(col.surge, p === 0 || p === 1 ? 0 : 1));
      c.fillStyle = g;
      c.fillRect(0, 28, 1060, 6);
      c.fillRect(260, 43, 540, 2);
    }, 1);
    this.word = scene.add.container(960, 880, [scene.add.image(0, -40, shade).setDisplaySize(v.w, 500), title, scene.add.image(0, 80, dash)]).setDepth(depth + 1).setVisible(false);
    this.light = new CutLight(scene, theme, true);
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth + 2).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerup', () => { if (this.skippable && this.canSkip()) this.end(true); });
  }

  /** Crop each participant independently. A knockout can leave any number of columns. */
  prepare(allies: readonly Ally[]): void {
    allies.forEach(a => this.queue.add(() => {
      const scene = this.scene, t = this.theme, col = t.colors;
      const face = faceArt(this.art, a.defId), art = this.art(`rally_${a.defId}`) ?? face?.key;
      const pic = pictureOf(scene, art ?? null);
      const key = bake(scene, `team-close-${art ?? a.defId}`, 960, 820, c => {
        const rect = { x: 0, y: 0, w: 960, h: 900 };
        if (pic) drawCover(c, pic, rect, face && art === face.key ? Math.min(face.focusY, 0.12) : 0.3);
        else drawFigure(c, t, { ...rect, h: 1400 }, a.defId);
        c.fillStyle = vgrad(c, 0, 820, [[0, col.ink], [0.07, rgba(col.ink, 0)], [0.63, rgba(col.ink, 0)], [1, col.ink]]);
        c.fillRect(0, 0, 960, 820);
        c.globalCompositeOperation = 'destination-in';
        c.fillStyle = vgrad(c, 0, 820, [[0, rgba(col.ink, 0)], [0.035, col.ink], [0.86, col.ink], [1, rgba(col.ink, 0)]]);
        c.fillRect(0, 0, 960, 820);
        const rim = c.createLinearGradient(0, 0, 960, 0);
        for (const x of [0, 0.14, 0.86, 1]) rim.addColorStop(x, rgba(col.ink, x === 0 || x === 1 ? 0 : 1));
        c.fillStyle = rim;
        c.fillRect(0, 0, 960, 820);
      }, 1);
      const img = scene.add.image(0, 0, key).setVisible(false);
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
    // The last cut's effect, which it left to ring out, is let go (not cut).
    this.sound = this.cue('battle.rally');
    this.done = done;
    this.skippable = false;
    this.zone.input!.enabled = true;
    this.stage.setVisible(true).setAlpha(0);
    this.word.setVisible(true).setAlpha(0).setY(960);
    const n = uids.length, dx = Math.min(960, 1920 / n);
    this.running = [tw.add({ targets: this.stage, alpha: 1, duration: ms * 0.16, ease: m.cutin.ease })];
    this.light.mount(this.stage);
    this.running.push(this.light.play(ms, 1, this.theme.colors.surge));
    this.cast.forEach((img, uid) => {
      const i = uids.indexOf(uid);
      img.setVisible(i >= 0);
      if (i < 0) return;
      const side = i - (n - 1) / 2, x = 960 + side * dx, y = 536 + Math.abs(side) * 16;
      img.setCrop((960 - dx) / 2 + 4, 0, dx - 8, 820);
      img.setPosition(x + side * 95, y + (i % 2 ? -340 : 340)).setAlpha(0).setScale(1);
      this.running.push(
        tw.add({ targets: img, x, y, alpha: 1, duration: ms * 0.32, ease: m.cutin.ease, delay: ms * 0.14 * i / n }),
        tw.add({ targets: img, scaleY: 1.05, y: y - 26, duration: ms * 0.7, delay: ms * 0.3, ease: m.strike.ease }),
      );
    });
    setInMotion(this.word, true);
    this.running.push(
      tw.add({ targets: this.word, y: 880, alpha: 1, duration: ms * 0.19, delay: ms * 0.28, ease: m.cutin.ease, onComplete: () => setInMotion(this.word, false) }),
      tw.addCounter({ duration: Math.min(ms * 0.4, m.skipGuard.ms), onComplete: () => { this.skippable = true; } }),
      tw.add({ targets: [this.stage, this.word], alpha: 0, duration: ms * 0.13, delay: ms * 0.87, ease: m.panelOut.ease, onComplete: () => this.end() }),
    );
  }

  /** Cuts the effect the cut started short (a skip; the battle leaving its screen) and lets it go. */
  stopSounds(): void {
    this.sound?.stop();
    this.sound = null;
  }

  /** The cut is over, played through or (`skipped`) by a tap, which cuts its effect short: the strikes follow. */
  private end(skipped = false): void {
    if (!this.active) return;
    if (skipped) {
      this.skipped++;
      this.stopSounds();
    }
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
