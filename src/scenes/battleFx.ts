// Pooled effects. All clocks follow battle speed, including the tails left by the previous hit.
import * as Phaser from 'phaser';
import type { Popup, PopupStyle, WordView } from '../core/battleView';
import type { BattleTuning } from '../core/tuning';
import { ImpactFx } from './ImpactFx';
import { bake } from '../ui/bake';
import { hexToInt, rgba } from '../ui/color';
import { BattleCalls } from './BattleCalls';
import { SAFE } from '../ui/layout';
import { light, line } from '../ui/paint';
import { addText, formatNumber } from '../ui/text';
import type { Theme } from '../ui/theme';
import { shakeOffset } from './battleRhythm';
import { setInMotion } from './uiBounds';

/** Draw order: the field (units) under the HUD; light behind the HUD, popups over it; the banner over them. */
const FIELD_DEPTH = 0;
const POPUP_DEPTH = 50;
const BANNER_DEPTH = 60;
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
  /** Over the HUD and shaken with the field: the number popups. */
  private readonly over: Phaser.GameObjects.Container;
  /** Light, ink and fragments below the HUD. */
  readonly impacts: ImpactFx;
  private readonly effects: Phaser.GameObjects.Container;
  private readonly popups: Record<Look, PopupView[]> = { normal: [], weak: [], eased: [], crit: [], heal: [], reflect: [] };
  /** The words over units (word()), by what they say and how. */
  private readonly calls: BattleCalls;
  private readonly bands = new Map<Band, Phaser.GameObjects.Container>();
  private shaking: Phaser.Tweens.Tween | null = null;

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
    this.field = scene.add.container(0, 0).setDepth(FIELD_DEPTH);
    this.over = scene.add.container(0, 0).setDepth(POPUP_DEPTH);
    this.effects = scene.add.container(0, 0).setDepth(FIELD_DEPTH + 1);
    this.impacts = new ImpactFx(scene, this.effects, theme, knobs);
    for (const look of Object.keys(POOL) as Look[]) for (let i = 0; i < POOL[look]; i++) this.popups[look].push(this.makePopup(look));
    this.calls = new BattleCalls(scene, theme, this.over, knobs, ms => this.ms(ms));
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
  popup(x: number, y: number, p: Popup, delayMs = 0, holdMs = 0, { punch, tagged = true, combo = false }: { punch?: number; tagged?: boolean; combo?: boolean } = {}): void {
    const t = this.theme, m = t.motion, crit = p.style === 'crit';
    const look: Look = p.style !== 'normal' ? p.style : p.weak ? 'weak' : p.eased ? 'eased' : 'normal';
    const view = this.popups[look].find(v => !v.busy);
    if (!view) return;
    const { box, num, tag } = view;
    view.busy = true;
    num.setText(`${p.style === 'heal' ? '+' : ''}${formatNumber(p.amount)}`);
    tag?.setVisible(tagged);
    const scale = Math.min(combo ? 0.83 : 1, 178 / num.width);
    const start = scale * (punch ?? (crit || look === 'weak' ? this.knobs.punchCritScale : this.knobs.punchScale));
    // The right-hand bleed is available for light but digits stay inside the safe area.
    const margin = Math.max(num.width, tagged ? tag?.width ?? 0 : 0) * start / 2 + 24;
    const cx = Math.max(margin, Math.min(SAFE.w - margin, x));
    const drift = look === 'heal' || look === 'eased' ? 0 : (x < SAFE.w / 2 ? -1 : 1) * t.space[5];
    const lift = look === 'eased' ? 0 : this.knobs.popupRise * (combo ? 1.17 : 1);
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
    const life = combo ? Math.min(m.popupRise.ms, m.damagePunch.ms + this.knobs.splitMs) : m.popupRise.ms;
    const fade = Math.min(m.panelOut.ms, life);
    this.scene.tweens.add({ targets: box, x: cx + drift, y: y - lift, duration: this.ms(life), ease: m.popupRise.ease, delay: rise });
    this.scene.tweens.add({
      targets: box, alpha: 0, duration: this.ms(fade), ease: m.panelOut.ease, delay: rise + this.ms(life - fade),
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

  /** Show a blow from the shared pool, and count its particle burst. */
  hit(...args: Parameters<ImpactFx['hit']>): void {
    this.impacts.hit(...args);
    if (this.knobs.particleCount <= 0) return;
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
      this.effects.setPosition(o.x, o.y);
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
    this.impacts.freeze(ms * this.speed());
    this.wait(ms, () => {
      held.forEach(tw => tw.resume());
      done();
    });
  }

  /** A brief flash over a textured object (a baked figure, a number) for `ms` (WebGL tint fill); then `rest` gives it its own colours back (none: untinted). */
  flash(o: Phaser.GameObjects.Components.Tint, ms: number, rest: () => void = () => o.clearTint(), color = this.theme.colors.paper): void {
    o.setTint(hexToInt(color)).setTintMode(Phaser.TintModes.FILL);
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
    num.setPadding(5, 4, 9, 9).setShadow(2, 4, col.ink, 0, false, true).setStroke(col.ink, 3);
    const word = style === 'crit' ? 'CRIT' : style === 'reflect' ? '반격' : style === 'weak' ? '약점' : '';
    const tag = word ? addText(this.scene, t, style === 'crit' ? 'numberStat' : 'cue', word, col.ink)
      .setBackgroundColor(color).setPadding(9, 1, 9, 1).setOrigin(0.5, 1).setY(-num.height * 0.46) : null;
    const box = this.scene.add.container(0, 0, tag ? [num, tag] : [num]).setAngle(style === 'crit' ? this.knobs.popupTiltDeg : 0).setVisible(false);
    this.over.add(box);
    return { box, num, tag, busy: false };
  }
}
