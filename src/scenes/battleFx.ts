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
import type { Popup, PopupStyle, WordView } from '../core/battleView';
import type { BattleTuning } from '../core/tuning';
import type { AttackType } from '../core/types';
import { bake } from '../ui/bake';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { viewArea } from '../ui/layout';
import { fill, glow, light } from '../ui/paint';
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
const POOL: Record<Look, number> = { normal: 4, weak: 4, eased: 3, crit: 3, heal: 3, reflect: 1 };

/**
 * What the effects have shown so far (published for the checks): popups by style, the popups on
 * screen now (`live`), shakes, spark bursts, and the text of every band and word shown, in order.
 */
export type FxCounts = { popups: Record<PopupStyle, number>; live: number; shakes: number; bursts: number; banners: string[]; words: string[] };

/** How a popup is drawn: its style, or a weak hit's gold number, or the smaller one of a hit turned away. */
type Look = PopupStyle | 'weak' | 'eased';

/** One pooled number popup: a tilted container with the number and, for crit / reflect / weak, its tag. */
type PopupView = { box: Phaser.GameObjects.Container; num: Phaser.GameObjects.Text; tag: Phaser.GameObjects.Text | null; busy: boolean };

/** How a band plays: a turn band is quick (bandIn, bandHold); a result band (승리 / 패배) slower (bannerSlash, held as long). */
export type BandKind = 'turn' | 'result';

/** A blow's mark: an attack type's, or an enemy's claws. */
export type MarkKind = AttackType | 'claw';

/** Hit marks kept, and the size (world px) one is painted at. */
const MARKS = 6, MARK_PX = 256;

/** A word's pool key: the same word can be said in another tone or size. */
const wordKey = (w: Pick<WordView, 'word' | 'tone' | 'big'>): string => `${w.word}|${w.tone}|${w.big}`;

/** Paints a hit mark once per game, in white (each use tints it); returns its key. */
function markTexture(scene: Phaser.Scene, kind: MarkKind): string {
  return bake(scene, `fx-mark-${kind}`, MARK_PX, MARK_PX, c => {
    const m = MARK_PX / 2, white = '#FFFFFF';
    const blade = (x0: number, y0: number, x1: number, y1: number, w: number): void => {
      const nx = -(y1 - y0), ny = x1 - x0, l = Math.hypot(nx, ny), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      glow(c, white, 10, () => fill(c, [{ x: x0, y: y0 }, { x: cx + (nx / l) * w, y: cy + (ny / l) * w }, { x: x1, y: y1 }, { x: cx - (nx / l) * w, y: cy - (ny / l) * w }], white));
    };
    if (kind === 'strike') {
      light(c, m, m, m * 0.6, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6 + 0.13, r = m * (i % 2 ? 0.62 : 0.95);
        blade(m + Math.cos(a) * m * 0.16, m + Math.sin(a) * m * 0.16, m + Math.cos(a) * r, m + Math.sin(a) * r, i % 2 ? 4 : 8);
      }
    } else if (kind === 'rush') {
      for (const [dy, w, s] of [[-52, 7, 0.86], [0, 11, 1], [52, 7, 0.86]] as const) blade(m - m * 0.9 * s, m + dy + 46, m + m * 0.9 * s, m + dy - 46, w);
    } else if (kind === 'claw') {
      for (const [dx, s] of [[-58, 0.8], [-20, 1], [20, 1], [58, 0.8]] as const) blade(m + dx + 34, m - m * 0.9 * s, m + dx - 34, m + m * 0.9 * s, 8);
    } else {
      // 제압: two hooks closing on the middle.
      for (const s of [1, -1]) glow(c, white, 10, () => {
        c.beginPath();
        c.arc(m, m, m * 0.72, s > 0 ? -0.95 : Math.PI - 0.95, s > 0 ? 0.95 : Math.PI + 0.95);
        c.lineWidth = 20;
        c.strokeStyle = white;
        c.stroke();
      });
      for (const s of [1, -1]) blade(m + s * m * 0.68, m, m + s * m * 0.16, m, 12);
    }
  }, 1);
}

/** The battle's effects, bound to one scene. */
export class BattleFx {
  /** What has been shown; `live` is the number of popups on screen now. */
  readonly counts: FxCounts = { popups: { normal: 0, crit: 0, heal: 0, reflect: 0 }, live: 0, shakes: 0, bursts: 0, banners: [], words: [] };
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
  private readonly popups: Record<Look, PopupView[]> = { normal: [], weak: [], eased: [], crit: [], heal: [], reflect: [] };
  /** The words over units (word()), by what they say and how; and the hit marks (mark()), taken in turn. */
  private readonly words = new Map<string, { text: Phaser.GameObjects.Text; busy: boolean }[]>();
  private readonly marks: Phaser.GameObjects.Image[] = [];
  private markIndex = 0;
  private readonly white: Phaser.GameObjects.Rectangle;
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
    for (const look of Object.keys(POOL) as Look[]) for (let i = 0; i < POOL[look]; i++) this.popups[look].push(this.makePopup(look));
    const t = theme, v = viewArea(scene);
    for (let i = 0; i < MARKS; i++) this.marks.push(scene.add.image(0, 0, markTexture(scene, 'strike')).setVisible(false).setBlendMode(Phaser.BlendModes.ADD));
    this.over.add(this.marks);
    // Pure white is the flash itself, not a palette colour.
    this.white = scene.add.rectangle(v.x, v.y, v.w, v.h, 0xffffff, 1).setOrigin(0).setAlpha(0).setDepth(POPUP_DEPTH - 1);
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
   * `punch` overrides the scale it lands from (an ultimate's big number: config fxCutinPunchScale);
   * `tagged` false leaves its word off (all but the last blow of a skill of several).
   * Every time here is already at the battle's speed except `delayMs` and `holdMs`, which are too.
   */
  popup(x: number, y: number, p: Popup, delayMs = 0, holdMs = 0, { punch, tagged = true }: { punch?: number; tagged?: boolean } = {}): void {
    const t = this.theme, m = t.motion, crit = p.style === 'crit';
    const look: Look = p.style !== 'normal' ? p.style : p.weak ? 'weak' : p.eased ? 'eased' : 'normal';
    const view = this.popups[look].find(v => !v.busy) ?? this.grow(look);
    const { box, num, tag } = view;
    view.busy = true;
    num.setText(`${p.style === 'heal' ? '+' : ''}${formatNumber(p.amount)}`);
    tag?.setX(num.width / 2 + t.space[1]).setVisible(tagged);
    this.scene.tweens.killTweensOf(box);
    box.setPosition(x, y).setScale(punch ?? (crit || look === 'weak' ? this.knobs.punchCritScale : this.knobs.punchScale)).setAlpha(1).setVisible(delayMs <= 0);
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

  /** `color` washes over a picture (an ally's card: a whole white card would glare) and goes after `ms`. */
  wash(o: Phaser.GameObjects.Components.Tint, color: string, ms: number): void {
    o.setTint(hexToInt(color)).setTintMode(Phaser.TintModes.MULTIPLY);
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

  /** A light over the whole view that fades at once: an enemy breaks, a perfect 막기. */
  flashView(alpha: number): void {
    const m = this.theme.motion.slash;
    this.scene.tweens.killTweensOf(this.white);
    this.white.setAlpha(alpha);
    this.scene.tweens.add({ targets: this.white, alpha: 0, duration: this.ms(m.ms), ease: m.ease });
  }

  /** The blow itself: a burst, slashes or closing hooks by the attack's type, in `color`, `size` px across. */
  mark(kind: MarkKind, x: number, y: number, size: number, color: string): void {
    const m = this.theme.motion.slash, img = this.marks[this.markIndex++ % this.marks.length], to = size / MARK_PX;
    this.scene.tweens.killTweensOf(img);
    // Each blow turns a little from the last; nothing here draws on randomness.
    img.setTexture(markTexture(this.scene, kind)).setPosition(x, y).setTint(hexToInt(color)).setAngle(((this.markIndex * 47) % 60) - 30).setScale(to * 0.45).setAlpha(1).setVisible(true);
    this.scene.tweens.add({ targets: img, scale: to, duration: this.ms(m.ms), ease: m.ease });
    this.scene.tweens.add({ targets: img, alpha: 0, duration: this.ms(m.ms * 0.8), ease: 'Quad.easeIn', delay: this.ms(m.ms * 0.35), onComplete: () => img.setVisible(false) });
  }

  /** Makes the text of `w` ahead of time (battle feel findings P3), so saying it renders nothing. */
  prepareWord(w: Pick<WordView, 'word' | 'tone' | 'big'>): void {
    const key = wordKey(w);
    if (!this.words.has(key)) this.words.set(key, [this.makeWord(w)]);
  }

  /** A word over (x, y): it lands, holds and rises away. `delayMs` staggers several. */
  word(x: number, y: number, w: Pick<WordView, 'word' | 'tone' | 'big'>, delayMs = 0): void {
    const m = this.theme.motion, key = wordKey(w);
    const pool = this.words.get(key) ?? [];
    this.words.set(key, pool);
    let v = pool.find(p => !p.busy);
    if (!v) pool.push(v = this.makeWord(w));
    const { text } = v, view = v;
    v.busy = true;
    const half = text.width / 2 + this.theme.space[3], a = viewArea(this.scene);
    this.scene.tweens.killTweensOf(text);
    text.setPosition(Math.max(a.x + half, Math.min(a.x + a.w - half, x)), y).setScale(w.big ? this.knobs.wordPunch : 1).setAlpha(0);
    this.counts.words.push(w.word);
    const land = w.big ? m.breakSlam : m.badgeIn, delay = this.ms(delayMs), hold = delay + this.ms(land.ms + m.wordHold.ms * (w.big ? 1.4 : 1));
    this.scene.tweens.add({ targets: text, alpha: 1, scale: 1, duration: this.ms(land.ms), ease: land.ease, delay, onStart: () => text.setVisible(true) });
    this.scene.tweens.add({
      targets: text, y: y - this.knobs.wordRise, alpha: 0, duration: this.ms(m.panelOut.ms * 1.6), ease: m.panelOut.ease, delay: hold,
      onComplete: () => { text.setVisible(false); view.busy = false; },
    });
  }

  private makeWord(w: Pick<WordView, 'word' | 'tone' | 'big'>): { text: Phaser.GameObjects.Text; busy: boolean } {
    const t = this.theme, col = t.colors, color = w.tone === 'bad' ? col.danger : w.tone === 'good' ? col.gold : col.text;
    const text = addText(this.scene, t, w.big ? 'heading' : 'label', w.word, w.tone === 'bad' ? col.text : color).setOrigin(0.5).setVisible(false);
    text.setStroke(w.tone === 'bad' ? col.danger : col.bg, w.big ? 14 : 9);
    this.over.add(text);
    return { text, busy: false };
  }

  // --- the pool ------------------------------------------------------------------------------

  private makePopup(style: Look): PopupView {
    const t = this.theme, col = t.colors, sp = t.space;
    const color = { normal: col.text, weak: col.gold, eased: col.textDim, crit: col.accent, heal: col.accent2, reflect: col.gold }[style];
    const num = addText(this.scene, t, style === 'eased' ? 'numberLarge' : 'numberHero', '0', color).setOrigin(0.5);
    num.setStroke(col.bg, 8).setShadow(0, sp[1], col.bg, 0, true, true);
    const word = style === 'crit' ? 'CRIT' : style === 'reflect' ? '반격' : style === 'weak' ? '약점' : '';
    let tag: Phaser.GameObjects.Text | null = null;
    if (word) {
      tag = addText(this.scene, t, style === 'crit' ? 'numberStat' : style === 'weak' ? 'labelSmall' : 'caption', word, color).setOrigin(0, 1).setY(-num.height / 4);
      tag.setStroke(col.bg, 6);
    }
    const box = this.scene.add.container(0, 0, tag ? [num, tag] : [num]).setAngle(this.knobs.popupTiltDeg).setVisible(false);
    this.over.add(box);
    return { box, num, tag, busy: false };
  }

  /** One more popup of look `style` when all of them are on screen (rare: many hits in one action). */
  private grow(style: Look): PopupView {
    const v = this.makePopup(style);
    this.popups[style].push(v);
    return v;
  }
}
