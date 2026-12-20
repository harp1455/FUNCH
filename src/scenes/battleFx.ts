// The battle's hit effects (docs/ui/ui-direction.md §3.3, §3.8, spec §5 "타격감"): the field the
// hits shake, number popups, spark bursts, the hit-stop freeze and the slanted banner band. Every
// size and time comes from the theme (motion damagePunch, popupRise, hitStop, bandIn, text
// numberHero…) or config battle/fx knobs (Tuning.battle: shake, popup rise and tilt, punch
// scale, particle count / life / speed); every duration is divided by the battle's current speed
// (1 or config battleFastScale), so 2× plays them at half time. The sparks fly out evenly round a
// circle and the shake swings on a fixed curve (battleRhythm shakeOffset), so nothing here draws on
// randomness. It also counts what it showed, for the checks.
//
// Built for reuse (the ultimate cut-in, CutIn.ts, builds on it): everything is made once and kept — the
// popups are a pool per style, the band is one object — so a hit, a band or a cut-in starting
// makes no new game objects in the frame it starts (battle feel findings P3). Every wait runs on
// the scene's tween clock (wait()), the same clock as the motion it waits for.
import * as Phaser from 'phaser';
import type { Popup, PopupStyle } from '../core/battleView';
import type { BattleTuning } from '../core/tuning';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { viewArea } from '../ui/layout';
import { slantOffset } from '../ui/shapes';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { shakeOffset } from './battleRhythm';
import { setInMotion } from './uiBounds';

/** Draw order: the field (units) under the HUD; popups and sparks over it; the banner over them. */
const FIELD_DEPTH = 0;
const POPUP_DEPTH = 50;
const BANNER_DEPTH = 60;
/** The spark texture's key (made once per game from a small diamond). */
const SPARK = 'fx-spark';
/** §3.8: the banner band's top and height in the safe area. */
const BANNER = { y: 456, h: 120 } as const;
/** Popups made up front per style (more are made if a hit ever needs them). */
const POOL: Record<PopupStyle, number> = { normal: 3, crit: 2, heal: 2, reflect: 1 };

/**
 * What the effects have shown so far (published for the checks): popups by style, the popups on
 * screen now (`live`), shakes, spark bursts, and the text of every band shown, in order.
 */
export type FxCounts = { popups: Record<PopupStyle, number>; live: number; shakes: number; bursts: number; banners: string[] };

/** One pooled number popup: a tilted container with the number and, for crit / reflect, its tag. */
type PopupView = { box: Phaser.GameObjects.Container; num: Phaser.GameObjects.Text; tag: Phaser.GameObjects.Text | null; busy: boolean };

/** How a band plays: a turn band is quick (bandIn, bandHold); a result band (승리 / 패배) slower (bannerSlash, held as long). */
export type BandKind = 'turn' | 'result';

/** The battle's effects, bound to one scene. */
export class BattleFx {
  /** What has been shown; `live` is the number of popups on screen now. */
  readonly counts: FxCounts = { popups: { normal: 0, crit: 0, heal: 0, reflect: 0 }, live: 0, shakes: 0, bursts: 0, banners: [] };
  /** The text of the band on screen now, or null. */
  band: string | null = null;
  /**
   * The field: what a landed hit shakes — the units (the scene adds their figures here), under
   * the HUD. The HUD stays still.
   */
  readonly field: Phaser.GameObjects.Container;
  /** Over the HUD and shaken with the field: the number popups and the sparks. */
  private readonly over: Phaser.GameObjects.Container;
  private readonly emitter: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly popups: Record<PopupStyle, PopupView[]> = { normal: [], crit: [], heal: [], reflect: [] };
  private readonly bandBox: Phaser.GameObjects.Container;
  private readonly bandG: Phaser.GameObjects.Graphics;
  private readonly bandLabel: Phaser.GameObjects.Text;
  private bandColor = '';
  private shaking: Phaser.Tweens.Tween | null = null;
  private sparkIndex = 0;

  /**
   * @param speed the battle's current speed factor (1, or config battleFastScale at 2×)
   * @param onChange called whenever the counts change
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly theme: Theme,
    private readonly knobs: BattleTuning,
    private readonly speed: () => number,
    private readonly onChange: () => void,
  ) {
    if (!scene.textures.exists(SPARK)) {
      const r = theme.space[2];
      const g = scene.add.graphics();
      // Pure white is the tint base, not a palette color: each burst tints it to a theme token.
      g.fillStyle(0xffffff).fillPoints(vecs([{ x: r, y: 0 }, { x: 2 * r, y: r }, { x: r, y: 2 * r }, { x: 0, y: r }]), true);
      g.generateTexture(SPARK, 2 * r, 2 * r);
      g.destroy();
    }
    // One clock for the whole battle: a long frame moves its tweens only so far (config
    // fxTweenMaxLagMs / fxTweenLagSkipMs), so a hitch slows a motion instead of making it jump.
    scene.tweens.setLagSmooth(knobs.tweenMaxLagMs, knobs.tweenLagSkipMs);
    this.field = scene.add.container(0, 0).setDepth(FIELD_DEPTH);
    this.over = scene.add.container(0, 0).setDepth(POPUP_DEPTH);
    // Sparks leave at even angles round the circle, every other one at half speed.
    this.emitter = scene.add.particles(0, 0, SPARK, {
      emitting: false,
      lifespan: { onEmit: () => this.ms(knobs.particleLifeMs) },
      angle: { onEmit: () => (this.sparkIndex * 360) / Math.max(1, knobs.particleCount) },
      speed: { onEmit: () => knobs.particleSpeed * (this.sparkIndex++ % 2 === 0 ? 1 : 0.5) },
      scale: { start: 1, end: 0 },
      alpha: { start: 1, end: 0 },
    });
    this.over.add(this.emitter);
    for (const style of Object.keys(POOL) as PopupStyle[]) for (let i = 0; i < POOL[style]; i++) this.popups[style].push(this.makePopup(style));
    const t = theme, v = viewArea(scene);
    this.bandG = scene.add.graphics();
    this.bandLabel = addText(scene, t, 'heading', '', t.colors.text).setOrigin(0.5).setPosition(v.x + v.w / 2, BANNER.y + BANNER.h / 2);
    this.bandBox = scene.add.container(0, 0, [this.bandG, this.bandLabel]).setDepth(BANNER_DEPTH).setVisible(false);
  }

  /** `ms` at the battle's current speed. */
  ms(ms: number): number {
    return ms / this.speed();
  }

  /**
   * Calls `done` after `ms` on the scene's tween clock (the clock every battle motion runs on, so
   * a wait never drifts from the motion it waits for). Returns the timer, which `remove()` cancels.
   */
  wait(ms: number, done: () => void): Phaser.Tweens.Tween {
    return this.scene.tweens.addCounter({ from: 0, to: 1, duration: Math.max(1, ms), onComplete: done });
  }

  /**
   * A number popup over (x, y): `numberHero`, tilted, with a hard shadow, shown on the frame of
   * the hit. It punches in from config fxPunchScale (a crit from fxPunchCritScale, with a white
   * flash) over motion damagePunch while the hit holds for `holdMs`, then rises config
   * fxPopupRise over popupRise and fades over panelOut. `delayMs` staggers several popups of one
   * action. Crit is ember with "CRIT", heal verdigris with "+", reflect brass with "반사" (§3.8).
   * `punch` overrides the scale it lands from (an ultimate's big number: config fxCutinPunchScale).
   * Every time here is already at the battle's speed except `delayMs` and `holdMs`, which are too.
   */
  popup(x: number, y: number, p: Popup, delayMs = 0, holdMs = 0, punch?: number): void {
    const t = this.theme, m = t.motion, crit = p.style === 'crit';
    const view = this.popups[p.style].find(v => !v.busy) ?? this.grow(p.style);
    const { box, num, tag } = view;
    view.busy = true;
    num.setText(`${p.style === 'heal' ? '+' : ''}${formatNumber(p.amount)}`);
    tag?.setX(num.width / 2 + t.space[1]);
    this.scene.tweens.killTweensOf(box);
    box.setPosition(x, y).setScale(punch ?? (crit ? this.knobs.punchCritScale : this.knobs.punchScale)).setAlpha(1).setVisible(delayMs <= 0);
    this.counts.popups[p.style] += 1;
    this.counts.live += 1;
    this.onChange();
    const delay = this.ms(delayMs);
    this.scene.tweens.add({
      targets: box, scale: 1, duration: this.ms(m.damagePunch.ms), ease: m.damagePunch.ease, delay,
      onStart: () => {
        box.setVisible(true);
        if (crit) this.flash(num, this.ms(m.hitFlash.ms));
      },
    });
    const rise = delay + this.ms(holdMs);
    this.scene.tweens.add({ targets: box, y: y - this.knobs.popupRise, duration: this.ms(m.popupRise.ms), ease: m.popupRise.ease, delay: rise });
    this.scene.tweens.add({
      targets: box, alpha: 0, duration: this.ms(m.panelOut.ms), ease: m.panelOut.ease, delay: rise + this.ms(m.popupRise.ms - m.panelOut.ms),
      onComplete: () => {
        box.setVisible(false);
        view.busy = false;
        this.counts.live -= 1;
        this.onChange();
      },
    });
  }

  /** A ring of config fxParticleCount sparks in `color` from (x, y). */
  burst(x: number, y: number, color: string): void {
    if (this.knobs.particleCount <= 0) return;
    this.sparkIndex = 0;
    this.emitter.setParticleTint(hexToInt(color));
    this.emitter.explode(this.knobs.particleCount, x, y);
    this.counts.bursts += 1;
    this.onChange();
  }

  /**
   * The field's shake on a landed hit (config fxShakeMs / fxShakePx, a crit fxShakeCritMs /
   * fxShakeCritPx, an ultimate's hit fxCutinShakeMs / fxCutinShakePx): the units, popups and sparks
   * swing and settle; the HUD stays still.
   */
  shake(kind: 'hit' | 'crit' | 'ultimate' = 'hit'): void {
    const k = this.knobs;
    const [ms, px] = kind === 'ultimate' ? [k.cutinShakeMs, k.cutinShakePx] : kind === 'crit' ? [k.shakeCritMs, k.shakeCritPx] : [k.shakeMs, k.shakePx];
    if (ms <= 0 || px <= 0) return;
    this.shaking?.remove();
    const swing = (k: number): void => {
      const o = shakeOffset(k, px, this.knobs.shakeSwings);
      this.field.setPosition(o.x, o.y);
      this.over.setPosition(o.x, o.y);
    };
    this.shaking = this.scene.tweens.addCounter({
      from: 0, to: 1, duration: this.ms(ms),
      onUpdate: tw => swing(tw.getValue() ?? 1),
      onComplete: () => { swing(1); this.shaking = null; },
    });
    this.counts.shakes += 1;
    this.onChange();
  }

  /**
   * The true hit-stop: every tween on `targets` and the sparks stop for `ms` (already at the
   * battle's speed), then go on; then `done`. What is not listed (the shake, the popups' punch,
   * the HUD) keeps moving.
   */
  freeze(targets: readonly Phaser.GameObjects.GameObject[], ms: number, done: () => void): void {
    const held = targets.flatMap(o => this.scene.tweens.getTweensOf(o)).filter(tw => tw.isPlaying());
    held.forEach(tw => tw.pause());
    this.emitter.pause();
    this.wait(ms, () => {
      held.forEach(tw => tw.resume());
      this.emitter.resume();
      done();
    });
  }

  /** A white flash over a textured object (a baked figure, a number) for `ms` (WebGL tint fill). */
  flash(o: Phaser.GameObjects.Components.Tint, ms: number): void {
    // Pure white is the flash itself, not a palette colour.
    o.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.wait(ms, () => o.clearTint());
  }

  /**
   * The slanted band across the whole view at §3.8's line with `text` (heading) — the 턴 전환 띠
   * (전투 개시, 적의 차례, 아군의 차례) and the 승리 / 패배 band. A turn band slides in over
   * motion bandIn and holds bandHold; a result band slides in over bannerSlash and holds as long.
   * Then it leaves over panelOut: `onLeave` runs as it starts to leave (the next actor may move
   * under it), `done` once it is gone.
   */
  banner(text: string, color: string, done: () => void, kind: BandKind = 'turn', onLeave?: () => void): void {
    const t = this.theme, m = t.motion, v = viewArea(this.scene), box = this.bandBox;
    if (color !== this.bandColor) {
      const lean = slantOffset(BANNER.h, t.shape.slantDeg), g = this.bandG;
      this.bandColor = color;
      g.clear();
      g.fillStyle(hexToInt(t.colors.bg), t.shape.scrimAlpha).fillPoints(vecs([
        { x: v.x - lean, y: BANNER.y + BANNER.h }, { x: v.x, y: BANNER.y }, { x: v.x + v.w + lean, y: BANNER.y }, { x: v.x + v.w, y: BANNER.y + BANNER.h },
      ]), true);
      g.fillStyle(hexToInt(color)).fillRect(v.x, BANNER.y, v.w, t.space[1]).fillRect(v.x, BANNER.y + BANNER.h - t.space[1], v.w, t.space[1]);
    }
    this.bandLabel.setText(text);
    this.counts.banners.push(text);
    this.band = text;
    this.onChange();
    const inn = kind === 'turn' ? m.bandIn : m.bannerSlash, hold = kind === 'turn' ? m.bandHold.ms : m.bannerSlash.ms, out = m.panelOut;
    this.scene.tweens.killTweensOf(box);
    box.setVisible(true).setAlpha(1).setX(-v.w);
    setInMotion(box, true);
    this.scene.tweens.add({
      targets: box, x: 0, duration: this.ms(inn.ms), ease: inn.ease,
      onComplete: () => {
        setInMotion(box, false);
        this.onChange();
        this.scene.tweens.add({
          targets: box, x: v.w, alpha: 0, duration: this.ms(out.ms), ease: out.ease, delay: this.ms(hold),
          onStart: () => { setInMotion(box, true); onLeave?.(); },
          onComplete: () => { box.setVisible(false); this.band = null; this.onChange(); done(); },
        });
      },
    });
  }

  // --- the pool ------------------------------------------------------------------------------

  private makePopup(style: PopupStyle): PopupView {
    const t = this.theme, col = t.colors, sp = t.space;
    const color = { normal: col.text, crit: col.accent, heal: col.accent2, reflect: col.gold }[style];
    const num = addText(this.scene, t, 'numberHero', '0', color).setOrigin(0.5);
    num.setShadow(0, sp[1], col.bg, 0, false, true);
    const word = style === 'crit' ? 'CRIT' : style === 'reflect' ? '반사' : '';
    let tag: Phaser.GameObjects.Text | null = null;
    if (word) {
      tag = addText(this.scene, t, style === 'crit' ? 'numberStat' : 'caption', word, color).setOrigin(0, 1).setY(-num.height / 4);
      tag.setShadow(0, sp[1] / 2, col.bg, 0, false, true);
    }
    const box = this.scene.add.container(0, 0, tag ? [num, tag] : [num]).setAngle(this.knobs.popupTiltDeg).setVisible(false);
    this.over.add(box);
    return { box, num, tag, busy: false };
  }

  /** One more popup of `style` when all of them are on screen (rare: many hits in one action). */
  private grow(style: PopupStyle): PopupView {
    const v = this.makePopup(style);
    this.popups[style].push(v);
    return v;
  }
}
