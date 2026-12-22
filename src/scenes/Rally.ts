// 전원 협공 on the battle screen (spec 2026-12-22-battle-break §1, §9): the button that takes the hint
// line's place while an enemy is broken, and the cut-in it plays — every standing ally's picture
// slams in side by side on slanted panels, the words land across them, and the panels part as the
// blows start. Everything is made once; the pictures are baked a step a frame after the battle
// opens (prepare / update), so a cut-in starting makes and renders nothing new.
import * as Phaser from 'phaser';
import { battleArt, faceArt, type ArtResolver } from '../ui/art';
import { bake, paintFace, pictureOf } from '../ui/bake';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { viewArea, type Rect } from '../ui/layout';
import { line } from '../ui/paint';
import { bladePoints, insetPolygon, slantOffset } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import { setInMotion } from './uiBounds';

/** The 전원 협공 button at `rect` (world px), hidden until show(true). */
export class RallyButton {
  private readonly box: Phaser.GameObjects.Container;
  private readonly glow: Phaser.GameObjects.Graphics;
  private readonly hit: Phaser.GameObjects.Zone;
  private on = false;
  private beat: Phaser.Tweens.Tween | null = null;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, readonly rect: Rect, depth: number, onTap: () => void) {
    const t = theme, col = t.colors, { w, h } = rect, lean = slantOffset(h, t.shape.slantDeg);
    const pts = bladePoints(w, h, lean).map(p => ({ x: p.x - w / 2, y: p.y - h / 2 }));
    this.glow = scene.add.graphics();
    for (const [d, a] of [[-14, 0.14], [-9, 0.22], [-4, 0.4]] as const) this.glow.fillStyle(hexToInt(col.accent), a).fillPoints(vecs(insetPolygon(pts, d)), true);
    const g = scene.add.graphics();
    g.fillStyle(hexToInt(col.accent)).fillPoints(vecs(pts), true);
    g.lineStyle(3, hexToInt(col.gold)).strokePoints(vecs(insetPolygon(pts, 5)), true, true);
    // Three slashes at each end: everyone at once.
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const x = s * (w / 2 - 54 - i * 20);
      g.fillStyle(hexToInt(col.bg), 0.55 - i * 0.14).fillPoints(vecs([{ x: x + 10, y: -h / 2 + 12 }, { x: x + 20, y: -h / 2 + 12 }, { x: x - 2, y: h / 2 - 12 }, { x: x - 12, y: h / 2 - 12 }]), true);
    }
    const word = addText(scene, t, 'subheading', '전원 협공', col.bg).setOrigin(0.5);
    const note = addText(scene, t, 'caption', '차례를 쓰지 않는다', col.bg).setOrigin(0, 0.5);
    const total = word.width + t.space[4] + note.width;
    word.setX(-total / 2 + word.width / 2);
    note.setX(total / 2 - note.width);
    this.hit = scene.add.zone(0, 0, w, h + 12).setInteractive({ useHandCursor: true });
    this.hit.input!.enabled = false;
    this.hit.on('pointerup', () => { if (this.on) onTap(); });
    this.box = scene.add.container(rect.x + w / 2, rect.y + h / 2, [this.glow, g, word, note, this.hit]).setDepth(depth).setVisible(false);
  }

  /** True while it takes taps. */
  get shown(): boolean {
    return this.on;
  }

  /** Slams in, or goes. */
  show(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.hit.input!.enabled = on;
    const tw = this.scene.tweens, m = this.theme.motion, box = this.box;
    tw.killTweensOf(box);
    this.beat?.remove();
    this.beat = null;
    if (!on) {
      tw.add({ targets: box, alpha: 0, duration: m.panelOut.ms, ease: m.panelOut.ease, onComplete: () => box.setVisible(false) });
      return;
    }
    box.setVisible(true).setAlpha(0).setScale(1.5);
    tw.add({ targets: box, alpha: 1, scale: 1, duration: m.breakSlam.ms, ease: m.breakSlam.ease });
    this.beat = tw.add({ targets: this.glow, alpha: { from: 0.4, to: 1 }, duration: m.turnPulse.ms / 2, ease: m.turnPulse.ease, yoyo: true, repeat: -1 });
  }
}

/** The panels' top and height (world px). */
const CUT = { y: 214, h: 560 } as const;

/** The 협공 cut-in, bound to one scene. */
export class RallyCut {
  /** Cut-ins started. */
  played = 0;
  /** True while it is on screen. */
  active = false;
  private readonly dim: Phaser.GameObjects.Rectangle;
  private readonly word: Phaser.GameObjects.Container;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly panels = new Map<string, { img: Phaser.GameObjects.Image; at: number }>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private readonly view: Rect;
  private readonly band: Phaser.GameObjects.Container;
  private running: Phaser.Tweens.Tween[] = [];
  private done: (() => void) | null = null;
  private skippable = false;

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, depth: number, private readonly art: ArtResolver) {
    const t = theme, col = t.colors, v = this.view = viewArea(scene);
    this.dim = scene.add.rectangle(v.x, v.y, v.w, v.h, hexToInt(col.bg), 1).setOrigin(0).setAlpha(0).setDepth(depth).setVisible(false);
    this.band = scene.add.container(0, 0).setDepth(depth + 1).setVisible(false);
    const text = addText(scene, t, 'title', '전원 협공', col.text).setOrigin(0.5);
    text.setStroke(col.accent, 14);
    this.word = scene.add.container(v.x + v.w / 2, CUT.y + CUT.h - 64, [text]).setDepth(depth + 2).setVisible(false);
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth + 3).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerup', () => { if (this.skippable) this.end(); });
  }

  /** Queues the panels of this party (each ally keeps his place), to be baked a step at a time. */
  prepare(allies: readonly { uid: string; char: string }[]): void {
    const t = this.theme, v = this.view, n = Math.max(1, allies.length), lean = slantOffset(CUT.h, t.shape.slantDeg);
    const w = v.w / n + lean;
    allies.forEach((a, i) => this.queue.add(() => {
      const wide = w > CUT.h * 1.3;
      const cutin = wide ? this.art(`cutin_${a.char}`) : null, face = faceArt(this.art, a.char);
      const tall = battleArt(this.art, a.char) ?? face?.key ?? null;
      const key = cutin ?? tall, pic = pictureOf(this.scene, key);
      const tex = bake(this.scene, `rally-${a.char}-${pic ? key : 'figure'}-${Math.round(w)}`, w, CUT.h, c => {
        const pts = bladePoints(w, CUT.h, lean);
        paintFace(c, t, insetPolygon(pts, 5), { x: 0, y: 0, w, h: CUT.h }, { char: a.char, pic, focusY: cutin ? 0.3 : 0 });
        line(c, insetPolygon(pts, 5), t.colors.gold, 5, true);
      }, 1);
      const at = v.x + (v.w * i) / n + w / 2 - lean / 2;
      const img = this.scene.add.image(at, CUT.y + CUT.h / 2, tex).setVisible(false);
      this.band.add(img);
      this.panels.set(a.uid, { img, at });
    }, a.uid));
  }

  /** Builds the next panels within `budgetMs`. */
  update(budgetMs: number): void {
    if (this.queue.left > 0) this.queue.run(budgetMs);
  }

  /** Plays it over `ms` for the allies still standing; a tap skips it. `done` runs as the panels part. */
  play(uids: readonly string[], ms: number, done: () => void): void {
    const m = this.theme.motion, tw = this.scene.tweens;
    this.queue.finish();
    this.played += 1;
    this.active = true;
    this.done = done;
    this.skippable = false;
    this.zone.input!.enabled = true;
    this.dim.setVisible(true).setAlpha(0);
    this.band.setVisible(true);
    this.word.setVisible(false);
    setInMotion(this.word, true);
    const step = Math.min(90, (ms * 0.3) / Math.max(1, uids.length)), H = this.view.h;
    let i = 0;
    this.running = [tw.add({ targets: this.dim, alpha: 0.78, duration: ms * 0.16, ease: m.cutin.ease })];
    this.panels.forEach((p, uid) => {
      const on = uids.includes(uid);
      p.img.setVisible(on);
      if (!on) return;
      const from = i % 2 ? H : -H, lean = slantOffset(H, this.theme.shape.slantDeg);
      p.img.setPosition(p.at - Math.sign(from) * lean, CUT.y + CUT.h / 2 + from);
      this.running.push(tw.add({ targets: p.img, x: p.at, y: CUT.y + CUT.h / 2, duration: ms * 0.34, ease: m.cutin.ease, delay: i * step }));
      i += 1;
    });
    const wait = (at: number, run: () => void): void => { this.running.push(tw.addCounter({ from: 0, to: 1, duration: Math.max(1, at), onComplete: run })); };
    wait(Math.min(ms * 0.4, m.skipGuard.ms + 80), () => { this.skippable = true; });
    wait(ms * 0.34, () => {
      this.word.setVisible(true).setAlpha(0).setScale(2.2);
      this.running.push(tw.add({ targets: this.word, alpha: 1, scale: 1, duration: m.breakSlam.ms, ease: m.breakSlam.ease, onComplete: () => setInMotion(this.word, false) }));
    });
    wait(ms, () => this.end());
  }

  private end(): void {
    if (!this.active) return;
    this.active = false;
    this.skippable = false;
    this.running.forEach(r => r.remove());
    this.running = [];
    this.zone.input!.enabled = false;
    const m = this.theme.motion.panelOut, tw = this.scene.tweens;
    tw.add({ targets: this.dim, alpha: 0, duration: m.ms, ease: m.ease, onComplete: () => this.dim.setVisible(false) });
    tw.add({ targets: this.word, alpha: 0, scale: 1.3, duration: m.ms, ease: m.ease, onComplete: () => this.word.setVisible(false) });
    let i = 0;
    this.panels.forEach(p => {
      if (!p.img.visible) return;
      const to = i++ % 2 ? this.view.h : -this.view.h, lean = slantOffset(this.view.h, this.theme.shape.slantDeg);
      tw.add({ targets: p.img, x: p.at - Math.sign(to) * lean, y: CUT.y + CUT.h / 2 + to, duration: m.ms, ease: m.ease, onComplete: () => p.img.setVisible(false) });
    });
    const done = this.done;
    this.done = null;
    done?.();
  }
}
