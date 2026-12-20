// CutIn: the ultimate's cut-in (spec 2026-12-20-battle-ultimate §2, docs/ui/ui-direction.md §3.8).
//   ① the whole view dims to `bg` at config fxCutinDim;
//   ② a band slanted at shape slantDeg (12°) comes in from the right over bandIn (motion cutin's
//      ease) with the character's cut-in picture — art key `cutin_<charId>` through ui/art — or,
//      until that art exists, the placeholder: the character's name in `title` and the ultimate's
//      name in `subheading` `gold` on the band;
//   ③ it holds;
//   ④ it leaves to the left over panelOut while the dim lifts and the actor strikes; the hit lands
//      as it has gone. All of it is motion cutin long (battleRhythm cutinBeats), half at 2×.
// A tap once skipGuard has passed (and not while paused: canSkip) skips straight to the hit.
// Pooled (battle feel findings P3): the dim, the band and the skip zone are made once; each ally's
// face (its picture or name lines) is built a step at a time after the battle opens (BuildQueue,
// config fxBuildBudgetMs a frame), so a cut-in starting makes and renders nothing new.
import * as Phaser from 'phaser';
import type { BattleTuning } from '../core/tuning';
import type { ArtResolver } from '../ui/art';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { SAFE, viewArea } from '../ui/layout';
import { slantOffset } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import type { CutinBeats } from './battleRhythm';
import { setInMotion } from './uiBounds';

/** §3.8: the cut-in band's top and height in the safe area (the picture's frame). */
export const CUTIN_BAND = { y: 330, h: 420 } as const;

/** One ally's cut-in: whose it is and what it says. */
export type CutinFace = { uid: string; charId: string; name: string; skillName: string };

/** Where the cut-in is: the band coming in, holding, or leaving as the actor strikes. */
export type CutinPhase = 'in' | 'hold' | 'out';

/** The cut-in on screen, as the checks read it. */
export type CutinNow = { actor: string; skill: string; phase: CutinPhase; skippable: boolean; art: boolean };

/** What a cut-in does at its two moments: `out` as the band leaves (the actor strikes), `hit` at its end (`skipped` by a tap). */
export type CutinCues = { out: () => void; hit: (skipped: boolean) => void };

/** The battle's ultimate cut-in, bound to one scene. */
export class CutIn {
  /** Cut-ins started, and how many of them a tap skipped. */
  played = 0;
  skipped = 0;
  private readonly dim: Phaser.GameObjects.Rectangle;
  private readonly band: Phaser.GameObjects.Container;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly faces = new Map<string, { box: Phaser.GameObjects.Container; art: boolean }>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private readonly view: { x: number; w: number };
  private now: (CutinNow & { cues: CutinCues }) | null = null;
  /** The cut-in's running tweens and timers (removed on a skip). */
  private running: Phaser.Tweens.Tween[] = [];

  /**
   * Makes the dim, the band and the skip zone at `depth` (hidden).
   * @param art resolves `cutin_<charId>` to a loaded picture, or null for the placeholder
   * @param canSkip whether a tap may skip now (not while the battle is paused)
   * @param onChange called when the cut-in starts, changes phase or ends (the battle publishes)
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly knobs: BattleTuning,
    depth: number,
    private readonly art: ArtResolver,
    private readonly canSkip: () => boolean,
    private readonly onChange: () => void,
  ) {
    const t = theme, col = t.colors, sp = t.space, v = viewArea(scene), B = CUTIN_BAND;
    this.view = { x: v.x, w: v.w };
    this.dim = scene.add.rectangle(v.x, v.y, v.w, v.h, hexToInt(col.bg), 1).setOrigin(0, 0).setAlpha(0).setDepth(depth).setVisible(false);
    // The band: a dark plate across the view leaning 12° at its ends, gold lines top and bottom, and
    // a few long slanted gold strokes for speed (fixed places: nothing here draws on randomness).
    const lean = slantOffset(B.h, t.shape.slantDeg), g = scene.add.graphics();
    const x0 = v.x - lean, x1 = v.x + v.w + lean;
    g.fillStyle(hexToInt(mix(col.bg, col.panel, 0.6)), t.shape.dialogueAlpha).fillPoints(vecs([
      { x: x0, y: B.y + B.h }, { x: v.x, y: B.y }, { x: x1, y: B.y }, { x: v.x + v.w, y: B.y + B.h },
    ]), true);
    for (const [f, wf] of [[0.06, 3], [0.14, 1], [0.24, 6], [0.71, 2], [0.8, 5], [0.93, 1]] as const) {
      const x = v.x + f * v.w, sw = wf * sp[2];
      g.fillStyle(hexToInt(col.gold), t.shape.frameLineAlpha / 2).fillPoints(vecs([
        { x: x - lean, y: B.y + B.h }, { x, y: B.y }, { x: x + sw, y: B.y }, { x: x + sw - lean, y: B.y + B.h },
      ]), true);
    }
    g.fillStyle(hexToInt(col.gold)).fillRect(x0, B.y, x1 - x0, sp[1]).fillRect(x0, B.y + B.h - sp[1], x1 - x0, sp[1]);
    this.band = scene.add.container(0, 0, [g]).setDepth(depth + 1).setVisible(false);
    // The skip tap: the whole view, over the field and the HUD, under the top-band controls.
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0, 0).setDepth(depth + 2).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerup', () => this.skip());
  }

  /** The cut-in on screen now (null between them). */
  get current(): CutinNow | null {
    if (!this.now) return null;
    const { actor, skill, phase, skippable, art } = this.now;
    return { actor, skill, phase, skippable, art };
  }

  /** Queues the faces of these allies, to be built a step at a time (update()). */
  prepare(faces: readonly CutinFace[]): void {
    const t = this.theme, col = t.colors, sp = t.space, B = CUTIN_BAND, mid = B.y + B.h / 2;
    for (const f of faces) {
      const box = this.scene.add.container(0, 0).setVisible(false);
      this.band.add(box);
      const key = this.art(`cutin_${f.charId}`);
      this.faces.set(f.uid, { box, art: key !== null });
      if (key) {
        // The picture fills the band's height, centred on the view (its face in the middle third).
        this.queue.add(() => {
          const img = this.scene.add.image(SAFE.x + SAFE.w / 2, mid, key);
          img.setScale(B.h / Math.max(1, img.height));
          box.addAt(img, 0);
        }, f.uid);
      }
      // The name lines: centred on the placeholder; at the right end beside a picture.
      const x = key ? SAFE.x + SAFE.w - sp[8] : SAFE.x + SAFE.w / 2, ox = key ? 1 : 0.5;
      this.queue.add(() => box.add(addText(this.scene, t, 'title', f.name, col.text).setOrigin(ox, 1).setPosition(x, mid + sp[3])), f.uid);
      this.queue.add(() => box.add(addText(this.scene, t, 'subheading', f.skillName, col.gold).setOrigin(ox, 0).setPosition(x, mid + sp[5])), f.uid);
    }
  }

  /** Builds the next faces within `budgetMs` (call once a frame, not in the frame the battle opens in). */
  update(budgetMs: number): void {
    if (this.queue.left > 0) this.queue.run(budgetMs);
  }

  /**
   * Plays `actor`'s cut-in for its ultimate `skill` over `beats` (cutinBeats, at the battle's speed):
   * `cues.out` as the band leaves, `cues.hit` at the end — or at once on a skip.
   */
  play(actor: string, skill: string, beats: CutinBeats, cues: CutinCues): void {
    const m = this.theme.motion, tw = this.scene.tweens, v = this.view, band = this.band;
    this.queue.finish(actor); // normally built long before
    const face = this.faces.get(actor);
    this.faces.forEach(f => f.box.setVisible(f === face));
    this.now = { actor, skill, phase: 'in', skippable: false, art: face?.art ?? false, cues };
    this.played += 1;
    this.dim.setVisible(true).setAlpha(0);
    band.setVisible(true).setX(v.w);
    setInMotion(band, true);
    this.zone.input!.enabled = true;
    this.running = [
      tw.add({ targets: this.dim, alpha: this.knobs.cutinDim, duration: Math.max(1, beats.in), ease: m.cutin.ease }),
      tw.add({
        targets: band, x: 0, duration: Math.max(1, beats.in), ease: m.cutin.ease,
        onComplete: () => this.phase('hold'),
      }),
      tw.addCounter({ from: 0, to: 1, duration: m.skipGuard.ms, onComplete: () => { if (this.now) this.now.skippable = true; this.onChange(); } }),
      tw.addCounter({
        from: 0, to: 1, duration: Math.max(1, beats.in + beats.hold),
        onComplete: () => {
          this.phase('out');
          cues.out();
          this.running.push(
            tw.add({ targets: this.dim, alpha: 0, duration: Math.max(1, beats.out), ease: m.panelOut.ease }),
            tw.add({ targets: band, x: -v.w, duration: Math.max(1, beats.out), ease: m.panelOut.ease, onComplete: () => this.end(false) }),
          );
        },
      }),
    ];
    this.onChange();
  }

  /** A tap on the cut-in: once skipGuard has passed (and the battle allows it), straight to the hit. */
  skip(): void {
    if (!this.now?.skippable || !this.canSkip()) return;
    this.skipped += 1;
    this.end(true);
  }

  private phase(p: CutinPhase): void {
    if (!this.now) return;
    this.now.phase = p;
    setInMotion(this.band, p !== 'hold');
    this.onChange();
  }

  /** The cut-in is over (played through, or skipped): everything hides at once and the hit lands. */
  private end(skipped: boolean): void {
    const now = this.now;
    if (!now) return;
    this.now = null;
    this.running.forEach(t => t.remove());
    this.running = [];
    this.dim.setVisible(false).setAlpha(0);
    this.band.setVisible(false);
    setInMotion(this.band, false);
    this.zone.input!.enabled = false;
    now.cues.hit(skipped);
    this.onChange();
  }
}
