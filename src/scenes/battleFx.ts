// Pooled effects. All clocks follow battle speed, including the tails left by the previous hit.
import * as Phaser from 'phaser';
import type { Popup, PopupStyle, WordView } from '../core/battleView';
import type { BattleTuning } from '../core/tuning';
import type { AttackType } from '../core/types';
import { bake } from '../ui/bake';
import { hexToInt, rgba } from '../ui/color';
import { BattleCalls } from './BattleCalls';
import { SAFE, viewArea } from '../ui/layout';
import { fill, glow, light, line } from '../ui/paint';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { shakeOffset } from './battleRhythm';
import { setInMotion } from './uiBounds';

/** Draw order: the field (units) under the HUD; popups and sparks over it; the banner over them. */
const FIELD_DEPTH = 0;
const POPUP_DEPTH = 50;
const BANNER_DEPTH = 60;
const SPARK = 'fx-spark';
const BANDS = ['전투 개시', '적의 차례', '아군의 차례', '승리', '패배'] as const;
type Band = typeof BANDS[number];
// Up to three targets hit five times, or five allies reacting to an attack.
const POOL: Record<Look, number> = { normal: 15, weak: 15, eased: 5, crit: 15, heal: 5, reflect: 5 };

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
  private readonly calls: BattleCalls;
  private readonly marks: Phaser.GameObjects.Image[] = [];
  private markIndex = 0;
  private readonly white: Phaser.GameObjects.Rectangle;
  private readonly bands = new Map<Band, Phaser.GameObjects.Container>();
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
    bake(scene, SPARK, 16, 8, c => {
      c.fillStyle = theme.colors.paper;
      c.fillRect(0, 2, 16, 4);
    }, 1);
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
    const v = viewArea(scene);
    for (const kind of ['strike', 'rush', 'grip', 'claw'] as const) markTexture(scene, kind);
    for (let i = 0; i < MARKS; i++) this.marks.push(scene.add.image(0, 0, markTexture(scene, 'strike')).setVisible(false).setBlendMode(Phaser.BlendModes.ADD));
    this.over.add(this.marks);
    for (const look of Object.keys(POOL) as Look[]) for (let i = 0; i < POOL[look]; i++) this.popups[look].push(this.makePopup(look));
    this.calls = new BattleCalls(scene, theme, this.over, knobs, ms => this.ms(ms));
    // Pure white is the flash itself, not a palette colour.
    this.white = scene.add.rectangle(v.x, v.y, v.w, v.h, 0xffffff, 1).setOrigin(0).setAlpha(0).setDepth(POPUP_DEPTH - 1);
    for (const text of BANDS) this.bands.set(text, this.makeBand(text));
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

  /** Separate the final hit's caption from its digits. All delays are in 1× time. */
  popup(x: number, y: number, p: Popup, delayMs = 0, holdMs = 0, { punch, tagged = true }: { punch?: number; tagged?: boolean } = {}): void {
    const t = this.theme, m = t.motion, crit = p.style === 'crit';
    const look: Look = p.style !== 'normal' ? p.style : p.weak ? 'weak' : p.eased ? 'eased' : 'normal';
    const view = this.popups[look].find(v => !v.busy);
    if (!view) return;
    const { box, num, tag } = view;
    view.busy = true;
    num.setText(`${p.style === 'heal' ? '+' : ''}${formatNumber(p.amount)}`);
    tag?.setVisible(tagged);
    const scale = Math.min(1, 178 / num.width);
    const start = scale * (punch ?? (crit || look === 'weak' ? this.knobs.punchCritScale : this.knobs.punchScale));
    const margin = Math.max(num.width, tag?.width ?? 0) * start / 2 + 36;
    const cx = Math.max(margin, Math.min(SAFE.w - margin, x));
    const drift = look === 'heal' || look === 'eased' ? 0 : (x < SAFE.w / 2 ? -1 : 1) * t.space[5];
    const lift = look === 'eased' ? 0 : this.knobs.popupRise;
    this.scene.tweens.killTweensOf(box);
    box.setPosition(cx, y).setScale(start).setAlpha(1).setVisible(delayMs <= 0);
    this.counts.popups[p.style] += 1;
    this.counts.live += 1;
    this.onChange();
    const delay = this.ms(delayMs);
    this.scene.tweens.add({
      targets: box, scale, duration: this.ms(m.damagePunch.ms), ease: m.damagePunch.ease, delay,
      onStart: () => {
        box.setVisible(true);
        if (crit) this.flash(num, this.ms(m.hitFlash.ms));
      },
    });
    const rise = delay + this.ms(holdMs);
    this.scene.tweens.add({ targets: box, x: cx + drift, y: y - lift, duration: this.ms(m.popupRise.ms), ease: m.popupRise.ease, delay: rise });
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

  /** How long (ms, at the battle's speed) a popup given `delayMs` and `holdMs` shows, from its call. */
  popupMs(delayMs = 0, holdMs = 0): number {
    return this.ms(delayMs + holdMs + this.theme.motion.popupRise.ms);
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

  /** A white flash over a textured object (a baked figure, a number) for `ms` (WebGL tint fill); then `rest` gives it its own colours back (none: untinted). */
  flash(o: Phaser.GameObjects.Components.Tint, ms: number, rest: () => void = () => o.clearTint()): void {
    // Pure white is the flash itself, not a palette colour.
    o.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.wait(ms, rest);
  }

  /** `color` washes over a picture (an ally's card: a whole white card would glare) and goes after `ms`. */
  wash(o: Phaser.GameObjects.Components.Tint, color: string, ms: number): void {
    o.setTint(hexToInt(color)).setTintMode(Phaser.TintModes.MULTIPLY);
    this.wait(ms, () => o.clearTint());
  }

  private makeBand(text: Band): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, scene = this.scene;
    const result = text === '승리' || text === '패배', open = text === '전투 개시';
    const color = text === '적의 차례' || text === '패배' ? col.shock : text === '아군의 차례' ? col.ice : col.surge;
    const key = bake(scene, `phase-${text}`, 1040, 320, c => {
      c.translate(520, 160);
      c.save();
      c.scale(1, result ? 0.39 : 0.2);
      light(c, 0, 0, 510, [[0, col.ink], [0.42, rgba(col.ink, 0.92)], [1, rgba(col.ink, 0)]]);
      c.restore();
      for (const sign of [-1, 1]) {
        c.save();
        c.scale(sign, 1);
        const start = result ? 185 : open ? 235 : 156;
        if (open || result) {
          const g = c.createLinearGradient(start, 0, 520, 0);
          g.addColorStop(0, color);
          g.addColorStop(1, rgba(color, 0));
          c.fillStyle = g;
          c.fillRect(start, 0, 320, 4);
          if (result) {
            for (let i = 0; i < 9; i++) {
              const x = start + i * 16;
              c.fillRect(x, 10, 6, (9 - i) * (text === '승리' ? -6 : 6));
            }
          }
        } else {
          const dir = sign * (text === '적의 차례' ? -1 : 1);
          line(c, [{x: start, y: -12}, {x: start + dir * 12, y: 0}, {x: start, y: 12}], color, 5);
        }
        c.restore();
      }
    }, 1);
    const label = addText(scene, t, result ? 'headline' : open ? 'impact' : 'call', text, result || !open ? color : col.paper)
      .setLetterSpacing(result ? 14 : 6).setOrigin(0.5);
    return scene.add.container(960, 530, [scene.add.image(0, 0, key), label]).setDepth(BANNER_DEPTH).setVisible(false);
  }

  /** Turn cues travel from the acting side. The opening expands, the result rises. */
  banner(text: Band, done: () => void, kind: BandKind = 'turn', onLeave?: () => void): void {
    const m = this.theme.motion, box = this.bands.get(text)!;
    const dir = text === '적의 차례' ? 1 : text === '아군의 차례' ? -1 : 0;
    const y = kind === 'result' ? 540 : dir ? 135 : 540;
    this.counts.banners.push(text);
    this.band = text;
    this.onChange();
    const inn = kind === 'turn' ? m.bandIn : m.bannerSlash, hold = kind === 'turn' ? m.bandHold.ms : m.bannerSlash.ms, out = m.panelOut;
    this.scene.tweens.killTweensOf(box);
    box.setVisible(true).setAlpha(0).setPosition(960 + dir * 540, y + (kind === 'result' ? 104 : 0))
      .setScale(text === '전투 개시' ? 0.35 : 1, 1);
    setInMotion(box, true);
    this.scene.tweens.add({
      targets: box, x: 960, y, alpha: 1, scaleX: 1, duration: this.ms(inn.ms), ease: inn.ease,
      onComplete: () => {
        setInMotion(box, false);
        this.onChange();
        this.scene.tweens.add({
          targets: box, x: 960 - dir * 320, alpha: 0, duration: this.ms(out.ms), ease: out.ease, delay: this.ms(hold),
          onStart: () => { setInMotion(box, true); onLeave?.(); },
          onComplete: () => { box.setVisible(false); setInMotion(box, false); this.band = null; this.onChange(); done(); },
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

  /** Prepare the calls a battle can make, including simultaneous copies. */
  prepareWord(w: WordView, count: number): void {
    this.calls.prepare(w, count);
  }

  /** The call is already in the pool, so even a multi-target break draws nothing new. */
  word(x: number, y: number, w: WordView, delayMs = 0): void {
    this.counts.words.push(w.word);
    this.calls.show(x, y, w, delayMs);
  }

  /** How long (ms, at the battle's speed) a word given `delayMs` shows, from its call. */
  wordMs(w: WordView, delayMs = 0): number {
    return this.calls.lasts(w, delayMs);
  }

  private makePopup(style: Look): PopupView {
    const t = this.theme, col = t.colors;
    const color = { normal: col.paper, weak: col.flare, eased: col.ice, crit: col.shock, heal: col.ice, reflect: col.ice }[style];
    const num = addText(this.scene, t, style === 'eased' ? 'numberLarge' : 'numberHero', '0', color).setOrigin(0.5);
    num.setPadding(5, 4, 9, 9).setShadow(2, 4, col.ink, 0, false, true);
    const word = style === 'crit' ? 'CRIT' : style === 'reflect' ? '반격' : style === 'weak' ? '약점' : '';
    const tag = word ? addText(this.scene, t, style === 'crit' ? 'numberStat' : 'cue', word, col.ink)
      .setBackgroundColor(color).setPadding(9, 1, 9, 1).setOrigin(0.5, 1).setY(-num.height * 0.46) : null;
    const box = this.scene.add.container(0, 0, tag ? [num, tag] : [num]).setAngle(style === 'crit' ? this.knobs.popupTiltDeg : 0).setVisible(false);
    this.over.add(box);
    return { box, num, tag, busy: false };
  }
}
