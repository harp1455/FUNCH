// Solo entrance and camera push. Timed by cutinBeats, skipped as a single unit. It sounds its own
// effects (spec 2026-12-30-sound-design rule 12): battle.ult as it starts, battle.ult.out as the
// actor strikes; a skip cuts both short, a natural end leaves them to ring out.
import * as Phaser from 'phaser';
import { CutLight } from './CutLight';
import type { BattleTuning } from '../core/tuning';
import type { ArtResolver } from '../ui/art';
import { hexToInt, rgba } from '../ui/color';
import { bake } from '../ui/bake';
import { viewArea } from '../ui/layout';
import { backdrop, pose } from './callArt';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { BuildQueue } from './buildQueue';
import type { CutinBeats } from './battleRhythm';
import { setInMotion } from './uiBounds';
import type { BattleCue } from './battleSound';
import type { CueHandle } from '../ui/soundCue';

/** One ally's cut-in: whose it is and what it says. */
export type CutinFace = { uid: string; charId: string; name: string; skillName: string; color: string };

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
  private readonly light: CutLight;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly faces = new Map<string, { box: Phaser.GameObjects.Container; color: string; art: boolean; img: Phaser.GameObjects.Image; copy: Phaser.GameObjects.Container }>();
  private readonly queue = new BuildQueue<string>(() => performance.now());
  private readonly sky: Phaser.GameObjects.Image;
  private now: (CutinNow & { cues: CutinCues }) | null = null;
  /** The cut-in's running tweens and timers (removed on a skip). */
  private running: Phaser.Tweens.Tween[] = [];
  /** The effects the last cut-in started (its own, its strike's), held to cut them short. */
  private sounds: CueHandle[] = [];

  /**
   * Makes the dim, the band and the skip zone at `depth` (hidden).
   * @param art resolves `cutin_<charId>` to a loaded picture, or null for the placeholder
   * @param canSkip whether a tap may skip now (not while the battle is paused)
   * @param onChange called when the cut-in starts, changes phase or ends (the battle publishes)
   * @param place where the battle is fought (stageTexture), behind the figure
   * @param cue asks for a moment's effect (BattleScene: none once the battle is leaving)
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly knobs: BattleTuning,
    depth: number,
    private readonly art: ArtResolver,
    private readonly canSkip: () => boolean,
    private readonly onChange: () => void,
    place: string,
    private readonly cue: BattleCue,
  ) {
    const v = viewArea(scene);
    this.dim = scene.add.rectangle(v.x, v.y, v.w, v.h, hexToInt(theme.colors.ink)).setOrigin(0).setDepth(depth).setVisible(false);
    this.sky = backdrop(scene, false, place);
    this.band = scene.add.container(0, 0, [this.sky]).setDepth(depth + 1).setVisible(false);
    // The skip tap: the whole view, over the field and the HUD, under the top-band controls.
    this.light = new CutLight(scene, theme, false);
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
    const t = this.theme, col = t.colors, v = viewArea(this.scene);
    const key = bake(this.scene, 'solo-shade', 480, 4, c => {
      const fade = c.createLinearGradient(0, 0, 480, 0);
      fade.addColorStop(0, col.ink);
      fade.addColorStop(0.34, rgba(col.ink, 0.85));
      fade.addColorStop(0.65, rgba(col.ink, 0));
      c.fillStyle = fade;
      c.fillRect(0, 0, 480, 4);
    }, 1);
    for (const f of faces) this.queue.add(() => {
      const img = pose(this.scene, t, this.art, f.charId), left = img.originX < 0.5;
      const shade = this.scene.add.image(960, 540, key).setDisplaySize(v.w, v.h).setFlipX(left);
      const name = addText(this.scene, t, 'call', f.name, col.flare).setOrigin(+left, 1).setLetterSpacing(5);
      const title = addText(this.scene, t, 'solo', f.skillName, col.paper).setOrigin(+left, 0).setLetterSpacing(-4);
      for (const text of [name, title]) text.setScale(Math.min(1, 850 / text.width));
      const bar = this.scene.add.rectangle(0, title.displayHeight + 20, 124, 9, hexToInt(col.surge)).setOrigin(+left, 0);
      const copy = this.scene.add.container(left ? 1820 : 100, 535, [name, title, bar]);
      const box = this.scene.add.container(0, 0, [img, shade, copy]).setVisible(false);
      this.band.add(box);
      this.faces.set(f.uid, { box, color: f.color, art: this.art(`cutin_${f.charId}`) !== null, img, copy });
    }, f.uid);
  }

  /** Builds the next faces within `budgetMs` (call once a frame, not in the frame the battle opens in). */
  update(budgetMs: number): void {
    if (this.queue.left > 0) this.queue.run(budgetMs);
  }

  /**
   * Plays `actor`'s cut-in for its ultimate `skill` over `beats` (cutinBeats, at the battle's speed):
   * `cues.out` as the band leaves, `cues.hit` at the end — or at once on a skip. It sounds
   * battle.ult now and battle.ult.out with `cues.out`.
   */
  play(actor: string, skill: string, beats: CutinBeats, cues: CutinCues): void {
    const m = this.theme.motion, tw = this.scene.tweens, band = this.band;
    const face = this.faces.get(actor);
    this.faces.forEach(f => f.box.setVisible(f === face));
    this.now = { actor, skill, phase: 'in', skippable: false, art: face?.art ?? false, cues };
    this.played += 1;
    // The last cut-in's effects, which it left to ring out, are let go (not cut).
    this.sounds = [];
    this.keep(this.cue('battle.ult'));
    this.dim.setVisible(true).setAlpha(0);
    band.setVisible(true).setAlpha(0);
    setInMotion(band, true);
    this.zone.input!.enabled = true;
    this.running = [
      tw.add({ targets: this.dim, alpha: this.knobs.cutinDim, duration: Math.max(1, beats.in), ease: m.cutin.ease }),
      tw.add({
        targets: band, alpha: 1, duration: Math.max(1, beats.in), ease: m.cutin.ease,
        onComplete: () => this.phase('hold'),
      }),
      tw.addCounter({ from: 0, to: 1, duration: m.skipGuard.ms, onComplete: () => { if (this.now) this.now.skippable = true; this.onChange(); } }),
      tw.addCounter({
        from: 0, to: 1, duration: Math.max(1, beats.in + beats.hold),
        onComplete: () => {
          this.phase('out');
          this.keep(this.cue('battle.ult.out'));
          cues.out();
          this.running.push(
            tw.add({ targets: this.dim, alpha: 0, duration: Math.max(1, beats.out), ease: m.panelOut.ease }),
            tw.add({ targets: band, alpha: 0, duration: Math.max(1, beats.out), ease: m.panelOut.ease, onComplete: () => this.end(false) }),
          );
        },
      }),
    ];
    if (face) {
      const { img, copy } = face, left = img.originX < 0.5, dir = left ? -1 : 1;
      const scale = viewArea(this.scene).h / img.height;
      this.light.mount(band);
      this.running.push(this.light.play(beats.total, dir, face.color));
      this.sky.setFlipX(left).setX(960 - dir * 56);
      this.running.push(tw.add({ targets: this.sky, x: 960 + dir * 56, duration: beats.total, ease: m.recover.ease }));
      img.setPosition(960 + dir * 740, viewArea(this.scene).y + 52).setScale(scale);
      copy.setY(620).setAlpha(0);
      this.running.push(
        tw.add({ targets: img, x: 960 + dir * 446, duration: beats.in, ease: m.cutin.ease }),
        tw.add({ targets: img, scale: scale * 1.12, duration: beats.total, ease: m.strike.ease }),
        tw.add({ targets: copy, y: 535, alpha: 1, duration: beats.in * 0.76, delay: beats.in * 0.24, ease: m.bandIn.ease }),
      );
    }
    this.onChange();
  }

  /** Cuts the effects the cut-in started short (a skip; the battle leaving its screen) and lets them go. */
  stopSounds(): void {
    for (const s of this.sounds) s.stop();
    this.sounds = [];
  }

  private keep(sound: CueHandle | null): void {
    if (sound) this.sounds.push(sound);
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

  /**
   * The cut-in is over (played through, or skipped): everything hides at once and the hit lands.
   * A skip cuts its effects short first (the hit sounds its own).
   */
  private end(skipped: boolean): void {
    const now = this.now;
    if (!now) return;
    this.now = null;
    if (skipped) this.stopSounds();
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
