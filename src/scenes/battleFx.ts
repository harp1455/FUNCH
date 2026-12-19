// The battle's hit effects (docs/ui/ui-direction.md §3.3, §3.8, spec §5 "타격감"): number popups,
// spark bursts, the camera shake and the slanted banner band. Every size and time comes from the
// theme (motion damagePop, bannerSlash, panelOut, text numberHero…) or config battle/fx knobs
// (Tuning.battle: shake, popup rise and tilt, particle count / life / speed); every duration is
// divided by the battle's current speed (1 or config battleFastScale), so 2× plays them at half
// time. The sparks fly out evenly round a circle (no random spread), so nothing here draws on
// randomness. It also counts what it showed, for the checks.
import type * as Phaser from 'phaser';
import type { Popup, PopupStyle } from '../core/battleView';
import type { BattleTuning } from '../core/tuning';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { viewArea } from '../ui/layout';
import { slantOffset } from '../ui/shapes';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';

/** Draw order: popups and sparks over the units, the banner over them. */
const POPUP_DEPTH = 50;
const BANNER_DEPTH = 60;
/** The spark texture's key (made once per game from a small diamond). */
const SPARK = 'fx-spark';
/** §3.8: the banner band's top and height in the safe area. */
const BANNER = { y: 456, h: 120 } as const;

/**
 * What the effects have shown so far (published for the checks): popups by style, the popups on
 * screen now (`live`), shakes, spark bursts, and the text of every band shown, in order.
 */
export type FxCounts = { popups: Record<PopupStyle, number>; live: number; shakes: number; bursts: number; banners: string[] };

/** The battle's effects, bound to one scene. */
export class BattleFx {
  /** What has been shown; `live` is the number of popups on screen now. */
  readonly counts: FxCounts = { popups: { normal: 0, crit: 0, heal: 0, reflect: 0 }, live: 0, shakes: 0, bursts: 0, banners: [] };
  /** The text of the band on screen now, or null. */
  band: string | null = null;
  private readonly emitter: Phaser.GameObjects.Particles.ParticleEmitter;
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
    // Sparks leave at even angles round the circle, every other one at half speed.
    this.emitter = scene.add.particles(0, 0, SPARK, {
      emitting: false,
      lifespan: { onEmit: () => this.ms(knobs.particleLifeMs) },
      angle: { onEmit: () => (this.sparkIndex * 360) / Math.max(1, knobs.particleCount) },
      speed: { onEmit: () => knobs.particleSpeed * (this.sparkIndex++ % 2 === 0 ? 1 : 0.5) },
      scale: { start: 1, end: 0 },
      alpha: { start: 1, end: 0 },
    }).setDepth(POPUP_DEPTH);
  }

  /** `ms` at the battle's current speed. */
  ms(ms: number): number {
    return ms / this.speed();
  }

  /**
   * A number popup over (x, y): `numberHero`, tilted, with a hard shadow; it rises config
   * fxPopupRise over motion damagePop and fades out over motion panelOut at the end. Crit is
   * ember with "CRIT", heal verdigris with "+", reflect brass with "반사" (§3.8).
   */
  popup(x: number, y: number, p: Popup, delayMs = 0): void {
    const t = this.theme, col = t.colors, sp = t.space;
    const color = { normal: col.text, crit: col.accent, heal: col.accent2, reflect: col.gold }[p.style];
    const box = this.scene.add.container(x, y).setDepth(POPUP_DEPTH).setAngle(this.knobs.popupTiltDeg).setAlpha(0);
    const num = addText(this.scene, t, 'numberHero', `${p.style === 'heal' ? '+' : ''}${formatNumber(p.amount)}`, color).setOrigin(0.5);
    num.setShadow(0, sp[1], col.bg, 0, false, true);
    box.add(num);
    const tag = p.style === 'crit' ? 'CRIT' : p.style === 'reflect' ? '반사' : '';
    if (tag) {
      const label = addText(this.scene, t, p.style === 'crit' ? 'numberStat' : 'caption', tag, color).setOrigin(0, 1)
        .setPosition(num.width / 2 + sp[1], -num.height / 4);
      label.setShadow(0, sp[1] / 2, col.bg, 0, false, true);
      box.add(label);
    }
    this.counts.popups[p.style] += 1;
    this.counts.live += 1;
    this.onChange();
    const pop = t.motion.damagePop, out = t.motion.panelOut;
    const done = (): void => { box.destroy(); this.counts.live -= 1; this.onChange(); };
    this.scene.tweens.add({ targets: box, alpha: 1, duration: 1, delay: this.ms(delayMs) });
    this.scene.tweens.add({ targets: box, y: y - this.knobs.popupRise, duration: this.ms(pop.ms), ease: pop.ease, delay: this.ms(delayMs) });
    this.scene.tweens.add({
      targets: box, alpha: 0, duration: this.ms(out.ms), ease: out.ease, delay: this.ms(delayMs + pop.ms), onComplete: done,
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

  /** The light camera shake of a landed hit (config fxShakeMs / fxShakeIntensity). */
  shake(): void {
    if (this.knobs.shakeMs <= 0) return;
    this.scene.cameras.main.shake(this.ms(this.knobs.shakeMs), this.knobs.shakeIntensity);
    this.counts.shakes += 1;
    this.onChange();
  }

  /**
   * The slanted band across the whole view at §3.8's line with `text` (heading) — the 턴 전환 띠
   * (전투 개시, 적의 차례, 아군의 차례) and the 승리 / 패배 band: it slides in over motion
   * bannerSlash, holds as long again, and leaves over motion panelOut; then `done`.
   */
  banner(text: string, color: string, done: () => void): void {
    const t = this.theme, v = viewArea(this.scene), lean = slantOffset(BANNER.h, t.shape.slantDeg);
    const band = this.scene.add.container(0, 0).setDepth(BANNER_DEPTH);
    const g = this.scene.add.graphics();
    g.fillStyle(hexToInt(t.colors.bg), t.shape.scrimAlpha).fillPoints(vecs([
      { x: v.x - lean, y: BANNER.y + BANNER.h }, { x: v.x, y: BANNER.y }, { x: v.x + v.w + lean, y: BANNER.y }, { x: v.x + v.w, y: BANNER.y + BANNER.h },
    ]), true);
    g.fillStyle(hexToInt(color)).fillRect(v.x, BANNER.y, v.w, t.space[1]).fillRect(v.x, BANNER.y + BANNER.h - t.space[1], v.w, t.space[1]);
    const label = addText(this.scene, t, 'heading', text, t.colors.text).setOrigin(0.5).setPosition(v.x + v.w / 2, BANNER.y + BANNER.h / 2);
    band.add([g, label]);
    this.counts.banners.push(text);
    this.band = text;
    this.onChange();
    const inn = t.motion.bannerSlash, out = t.motion.panelOut;
    band.x = -v.w;
    this.scene.tweens.add({
      targets: band, x: 0, duration: this.ms(inn.ms), ease: inn.ease,
      onComplete: () => this.scene.tweens.add({
        targets: band, x: v.w, alpha: 0, duration: this.ms(out.ms), ease: out.ease, delay: this.ms(inn.ms),
        onComplete: () => { band.destroy(); this.band = null; this.onChange(); done(); },
      }),
    });
  }
}
