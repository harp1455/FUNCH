// UnitFigure: one unit on the battle field (docs/ui/ui-direction.md §3.8) — AllyFigure, a card with
// his picture, name, hp, ultimate gauge and stance, and FoeFigure, the enemy itself standing free.
// Bodies are textures shown as images (battle feel findings P4: a Graphics is re-triangulated every
// frame), so a hit can flash the body white with a tint fill. Each has a tap zone over its body.
// The figure stands on its feet: its container sits at the middle of the slot's bottom edge, so
// the "ready" pose grows it upward and a fallen unit sinks into the ground.
// Reactions (§3.3, durations already at the battle's speed via `ms`): ready (motion ready, to
// config fxReadyScale), knockback (knockback out, recover back), KO (koSink: sinks config
// fxKoSinkPx and fades to frameLineAlpha).
import * as Phaser from 'phaser';
import type { Unit } from '../core/battle';
import { bake, drawCover, drawFigure, EARED, headroom, pictureOf } from '../ui/bake';
import { faceArt, textureResolver } from '../ui/art';
import { hexToInt, rgba } from '../ui/color';
import { vecs } from '../ui/draw';
import type { Rect } from '../ui/layout';
import { drawIcon, type LineIcon } from '../ui/marks';
import { light, vgrad, type Ctx } from '../ui/paint';
import { insetPolygon, platePoints } from '../ui/shapes';
import { foeLook, stageTexture } from '../ui/stage';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { CARD_FRAME_H, cardFrame } from './battleLayout';
import { HpMeter, type MeterPace } from './HpMeter';

/** A point in world px. */
type Pt = { x: number; y: number };

/** One unit's figure on the field. */
export abstract class UnitFigure {
  /** The figure: moves (lunge, knockback), scales (ready) and fades (KO). Its origin is the feet. */
  readonly box: Phaser.GameObjects.Container;
  /** The body: the picture or its stand-in (flashes white on a hit). */
  abstract readonly body: Phaser.GameObjects.Image;
  /** What a hit flashes: the picture on screen now. */
  get face(): Phaser.GameObjects.Image { return this.body; }
  /** Every picture a hit's colour washes over. */
  get washed(): Phaser.GameObjects.Image[] { return [this.face]; }
  /** Gives the body its colours back after a flash. */
  restTint(): void { this.body.clearTint(); }
  /** The picture the body shows, or null for a drawn stand-in. */
  abstract readonly art: string | null;
  /** True once the unit has fallen and its figure has sunk. */
  down = false;

  protected constructor(
    protected readonly scene: Phaser.Scene,
    protected readonly theme: Theme,
    readonly uid: string,
    readonly side: 'ally' | 'enemy',
    readonly slot: Rect,
    parent: Phaser.GameObjects.Container,
  ) {
    this.box = scene.add.container(slot.x + slot.w / 2, slot.y + slot.h);
    parent.add(this.box);
  }

  /** Adds the tap zone over the slot (last, so it is on top). */
  protected addTap(onTap: () => void): Phaser.GameObjects.Zone {
    const hit = this.scene.add.zone(0, -this.slot.h / 2, this.slot.w, this.slot.h).setInteractive({ useHandCursor: true });
    hit.on('pointerup', onTap);
    this.box.add(hit);
    return hit;
  }

  /** Where the figure stands at rest: the middle of the slot's bottom edge (world px). */
  get home(): Pt {
    return { x: this.slot.x + this.slot.w / 2, y: this.slot.y + this.slot.h };
  }

  /** The middle of the slot (world px): where its number popups and sparks start. */
  get center(): Pt {
    return { x: this.slot.x + this.slot.w / 2, y: this.slot.y + this.slot.h / 2 };
  }

  /** Shows the unit fallen at once (a unit that starts the fight at 0 hp). */
  setDown(): void {
    this.down = true;
    this.box.setAlpha(this.theme.shape.frameLineAlpha);
  }

  /** The ready pose before acting: the figure grows to `scale` over motion ready (`on` false: back to 1). */
  ready(on: boolean, scale: number, ms: (ms: number) => number): void {
    const m = this.theme.motion.ready;
    this.scene.tweens.add({ targets: this.box, scale: on ? scale : 1, duration: ms(m.ms), ease: m.ease });
  }

  /** Pushed `px` away from its attacker (`dir` -1 left, 1 right) over motion knockback, then back over recover. */
  knockback(dir: number, px: number, ms: (ms: number) => number): void {
    const m = this.theme.motion, home = this.home;
    this.scene.tweens.killTweensOf(this.box);
    this.scene.tweens.chain({
      targets: this.box,
      tweens: [
        { x: home.x + dir * px, duration: ms(m.knockback.ms), ease: m.knockback.ease },
        { x: home.x, y: home.y, scale: 1, duration: ms(m.recover.ms), ease: m.recover.ease },
      ],
    });
  }

  /** The unit falls: it sinks `px` and fades to frameLineAlpha over motion koSink. */
  fall(px: number, ms: (ms: number) => number): void {
    const m = this.theme.motion.koSink, home = this.home;
    this.down = true;
    this.scene.tweens.killTweensOf(this.box);
    this.scene.tweens.add({
      targets: this.box, x: home.x, y: home.y + px, scale: 1, alpha: this.theme.shape.frameLineAlpha, duration: ms(m.ms), ease: m.ease,
    });
  }
}

/** What an ally's stance shows on his card. */
export type Stance = 'guard' | 'cover' | 'counter' | null;

/** A stance's mark: a shield; covering the others or striking back, the shield in the stance's colour. */
const STANCE_ICON: Record<Exclude<Stance, null>, LineIcon> = { guard: 'shield', cover: 'shield', counter: 'sword' };

/** The corner of a card's frame. */
const CARD_RADIUS = 12;
/**
 * His picture on the full card: its height by the slot's, the share of it kept clear over his hair, and
 * the most of its empty top that may go above the slot (more would lift its bottom off the card).
 */
const CARD_PICTURE = { scale: 1.07, clear: 0.008, lift: 0.065 } as const;
/** How far the drawn stand-in is raised, so his head (or his ears) reaches the slot's top. */
const STAND_IN_LIFT = { plain: 80, eared: 17 } as const;
/** The gold outline of a skill's target: this far outside the frame. */
const SIGHT_GAP = 8;

/** An ally on the field: his card with his name, hp, gauge and stance on it; on the full card (2:3) he stands out over the frame's top edge. */
export class AllyFigure extends UnitFigure {
  readonly body: Phaser.GameObjects.Image;
  readonly art: string | null;
  private readonly meter: HpMeter;
  /** The gauge on the full card and on the small one: its fills, its ready tags, and the full card's glow. */
  private readonly gauge: { fills: Phaser.GameObjects.Rectangle[]; glow: Phaser.GameObjects.Graphics; tags: Phaser.GameObjects.Container[] } | null = null;
  private readonly edge: Phaser.GameObjects.Graphics;
  private readonly aim: Phaser.GameObjects.Graphics;
  /** The place and the frame, behind him on the full card. */
  private readonly back: Phaser.GameObjects.Image;
  private readonly stanceBox: Phaser.GameObjects.Container;
  private readonly stanceMark: Phaser.GameObjects.Graphics;
  private stance: Stance = null;
  private ratio = -1;
  private breathing: Phaser.Tweens.Tween | null = null;
  private acting = false;
  private readonly portrait: Phaser.GameObjects.Container;
  private readonly mini: Phaser.GameObjects.Image;
  private readonly reserve: Phaser.GameObjects.Container;
  private readonly smallBar: Phaser.GameObjects.Rectangle;
  private readonly hp: Phaser.GameObjects.Text;
  private readonly tap: Phaser.GameObjects.Zone;
  private readonly turn: Phaser.GameObjects.Text;
  private readonly next: Phaser.GameObjects.Text;

  /**
   * Makes the card of `char` in `slot`; `art` is a loaded texture (null: the drawn stand-in). With
   * `gauge` it carries the ultimate gauge under the hp bar. `place` (stageTexture) is behind him.
   */
  constructor(
    scene: Phaser.Scene, theme: Theme, uid: string, slot: Rect, char: string, name: string, art: string | null, gauge: boolean,
    private readonly lowRatio: number, parent: Phaser.GameObjects.Container, onTap: () => void, place: string,
  ) {
    super(scene, theme, uid, 'ally', slot, parent);
    const t = theme, col = t.colors, sp = t.space, w = 380, h = 570, pad = sp[4];
    const pic = pictureOf(scene, art);
    this.art = pic ? art : null;
    const face = faceArt(textureResolver(scene.textures), char);
    const round = (c: Ctx, r: Rect): void => {
      c.beginPath();
      c.roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, CARD_RADIUS);
    };
    // One layer of a card, `cw` x `ch` and standing on its bottom edge: what `paint` draws, the fade
    // the words sit on (from `fade` of the height down), then the line round `frame` when it has one.
    const layer = (name: string, cw: number, ch: number, fade: number, frame: Rect | null, paint: (c: Ctx) => void) => {
      const key = bake(scene, `cast-${name}-${cw}`, cw, ch, c => {
        c.save();
        paint(c);
        c.restore();
        c.globalCompositeOperation = 'source-atop';
        c.fillStyle = vgrad(c, 0, ch, [[0, rgba(col.ink, 0)], [fade, rgba(col.ink, 0)], [0.96, col.ink]]);
        c.fillRect(0, 0, cw, ch);
        c.globalCompositeOperation = 'source-over';
        if (!frame) return;
        round(c, frame);
        c.lineWidth = 3;
        c.strokeStyle = rgba(col.paper, 0.7);
        c.stroke();
      }, 1.5);
      return scene.add.image(0, 0, key).setOrigin(0.5, 1).setDisplaySize(cw, ch);
    };
    // The place behind him, inside the rounded frame `r` (what is drawn next stays inside it too).
    const behind = (c: Ctx, r: Rect): void => {
      round(c, r);
      c.clip();
      const pic = pictureOf(scene, stageTexture(scene, place));
      if (pic) drawCover(c, pic, r, 0.5);
      c.fillStyle = rgba(col.ink, 0.32);
      c.fillRect(r.x, r.y, r.w, r.h);
    };
    // The full card is two layers, so he stands in front of its frame: the place with the frame's
    // line, then he himself, held inside the frame at its sides and rising over its top edge.
    const frame = { x: 0, y: h - CARD_FRAME_H, w, h: CARD_FRAME_H };
    this.back = layer('back-' + place, w, h, 0.58, frame, c => behind(c, frame));
    this.body = layer(`out-${art}-${char}`, w, h, 0.58, null, c => {
      const side = 3, bend = frame.y + CARD_RADIUS;
      c.beginPath();
      c.rect(0, 0, w, bend);
      c.roundRect(side, bend, w - 2 * side, h - bend - side, [0, 0, CARD_RADIUS, CARD_RADIUS]);
      c.clip();
      if (!pic) {
        const lift = EARED.has(char) ? STAND_IN_LIFT.eared : STAND_IN_LIFT.plain;
        drawFigure(c, t, { x: 0, y: -lift, w, h: h + lift }, char);
        return;
      }
      c.shadowColor = rgba(col.ink, 0.85);
      c.shadowBlur = 26;
      const tall = h * CARD_PICTURE.scale, wide = (tall * 2) / 3;
      const air = Math.max(0, Math.min(CARD_PICTURE.lift, headroom(pic) - CARD_PICTURE.clear));
      drawCover(c, pic, { x: (w - wide) / 2, y: -tall * air, w: wide, h: tall }, 0);
    });
    const tile = { x: 0, y: 0, w: 200, h: 180 };
    this.mini = layer(`mini-${face?.key}-${place}-${char}`, tile.w, tile.h, 0.34, tile, c => {
      const source = face ? pictureOf(scene, face.key) : pic;
      behind(c, tile);
      if (source) drawCover(c, source, tile, face?.focusY ?? 0);
      else drawFigure(c, t, { ...tile, h: tile.h * 1.75 }, char);
    });
    const short = addText(scene, t, 'caption', name, col.paper).setOrigin(0, 1).setPosition(-88, -26);
    short.setScale(Math.min(1, 114 / short.width));
    this.hp = addText(scene, t, 'numberSmall', '', col.paper).setOrigin(1, 1).setPosition(88, -26);
    this.smallBar = scene.add.rectangle(-88, -16, 176, 7, hexToInt(col.ice)).setOrigin(0, 0.5);
    const track = scene.add.rectangle(0, -16, 176, 7, hexToInt(col.paper), 0.3);
    this.reserve = scene.add.container(0, 0, [this.mini, track, this.smallBar, short, this.hp]);
    const glow = (color: string): Phaser.GameObjects.Graphics => {
      const g = scene.add.graphics().setAlpha(0);
      g.lineStyle(5, hexToInt(color)).strokeRoundedRect(-w / 2, -frame.h, w, frame.h, CARD_RADIUS);
      return g;
    };
    this.edge = glow(col.surge);
    this.aim = scene.add.graphics();
    // From the bottom: the gauge, the hp bar over it, then the name and the number on one line.
    const barX = -w / 2 + pad, barW = w - 2 * pad, gaugeH = sp[2], hpH = sp[3];
    const gaugeY = -pad - gaugeH, hpY = (gauge ? gaugeY - sp[1] : -pad) - hpH;
    const label = addText(scene, t, 'cue', name, col.paper).setOrigin(0, 1).setPosition(barX, hpY - (sp[2]));
    label.setScale(Math.min(1, (barW - 100) / label.width));
    const num = addText(scene, t, 'numberStat', '', col.paper).setOrigin(1, 1).setPosition(barX + barW, hpY - (sp[1]));
    this.meter = new HpMeter(scene, t, { x: barX, y: hpY, w: barW, h: hpH }, num, null, 0, false);
    this.stanceMark = scene.add.graphics();
    this.stanceBox = scene.add.container(0, 0, [this.stanceMark]).setVisible(false);
    const extra: Phaser.GameObjects.GameObject[] = [], rims: Phaser.GameObjects.GameObject[] = [this.aim, this.edge];
    if (gauge) {
      const bar = (color: string, alpha: number): Phaser.GameObjects.Rectangle =>
        scene.add.rectangle(barX, gaugeY, barW, gaugeH, hexToInt(color), alpha).setOrigin(0, 0);
      const track = bar(col.text, t.shape.frameLineAlpha), gfill = bar(col.surge, 1).setScale(0, 1);
      const word = addText(scene, t, 'caption', '필살', col.bg).setOrigin(0.5), tw = word.width + 2 * sp[3], th = 34;
      const tg = scene.add.graphics().fillStyle(hexToInt(col.gold)).fillPoints(vecs(platePoints(tw, th, 6).map(p => ({ x: p.x - tw / 2, y: p.y - th / 2 }))), true);
      const tag = scene.add.container(w / 2 - pad - tw / 2 - sp[2], -frame.h + pad + th / 2, [tg, word]).setVisible(false);
      // The small card: the same gauge as a thin line under its hp bar, the tag in its corner.
      const thin = (color: string, alpha: number): Phaser.GameObjects.Rectangle => scene.add.rectangle(-88, -8, 176, 4, hexToInt(color), alpha).setOrigin(0, 0.5);
      const small = thin(col.surge, 1).setScale(0, 1);
      const ready = addText(scene, t, 'caption', '필살', col.bg).setOrigin(0.5);
      const plate = scene.add.rectangle(0, 0, ready.width + 2 * sp[2], 30, hexToInt(col.gold));
      const corner = scene.add.container(92 - plate.width / 2, -157, [plate, ready]).setVisible(false);
      this.reserve.add([thin(col.paper, 0.3), small, corner]);
      this.gauge = { fills: [gfill, small], glow: glow(col.gold), tags: [tag, corner] };
      extra.push(track, gfill, tag);
      rims.push(this.gauge.glow);
    }
    const badge = (label: string, on: boolean) => addText(scene, t, 'caption', label, on ? col.ink : col.paper)
      .setBackgroundColor(on ? col.surge : col.ink).setPadding(10, 4, 10, 4).setPosition(-w / 2 + 12, -frame.h + 12).setVisible(false);
    this.turn = badge('행동 중', true);
    this.next = badge('다음 아군', false);
    this.portrait = scene.add.container(0, 0, [this.back, ...rims, this.body, ...this.meter.parts, ...extra, label, num, this.turn, this.next]);
    this.box.add([this.portrait, this.reserve, this.stanceBox]);
    this.tap = this.addTap(onTap);
    this.place(slot, false, false, v => v);
  }

  get face(): Phaser.GameObjects.Image { return this.reserve.visible ? this.mini : this.body; }

  get washed(): Phaser.GameObjects.Image[] { return this.reserve.visible ? [this.mini] : [this.back, this.body]; }

  /**
   * The gold outline of a skill's target round the full card's frame, behind him (`level` 0 none, 1 it
   * can go to him, 2 it will). Returns what it drew, or null on a small card, which shows none.
   */
  sight(level: 0 | 1 | 2): Phaser.GameObjects.Graphics | null {
    this.aim.clear();
    if (level === 0 || this.reserve.visible) return null;
    const f = cardFrame(this.slot), on = level === 2, gap = SIGHT_GAP;
    return this.aim.lineStyle(on ? 6 : 3, hexToInt(this.theme.colors.gold), on ? 1 : 0.6)
      .strokeRoundedRect(-f.w / 2 - gap, -f.h - gap, f.w + 2 * gap, f.h + 2 * gap, CARD_RADIUS + gap);
  }

  /** Switch focus only between actions. Keep the input zone on the published slot throughout. */
  place(slot: Rect, next: boolean, animate: boolean, pace: (ms: number) => number): boolean {
    const changed = slot.x !== this.slot.x || slot.y !== this.slot.y;
    const small = slot.w < 280;
    this.next.setVisible(next);
    this.portrait.setVisible(!small);
    this.reserve.setVisible(small);
    this.stanceBox.setPosition(-slot.w / 2 + 32, small ? -slot.h + 28 : -CARD_FRAME_H + 88);
    if (changed || !animate) {
      Object.assign(this.slot, slot);
      this.box.setPosition(this.home.x, this.home.y);
      this.tap.setY(-slot.h / 2).setSize(slot.w, slot.h);
      (this.tap.input!.hitArea as Phaser.Geom.Rectangle).setSize(slot.w, slot.h);
      if (animate) {
        const m = this.theme.motion.panelIn, face = small ? this.reserve : this.portrait;
        this.scene.tweens.killTweensOf(face);
        face.setY(30).setAlpha(0);
        this.scene.tweens.add({ targets: face, y: 0, alpha: 1, duration: pace(m.ms), ease: m.ease });
      }
    }
    return changed;
  }

  /** Shows his hp (played with `how`), the gauge's `ratio` (0..1) and the stance he keeps. */
  show(u: Pick<Unit, 'hp' | 'guard' | 'cover' | 'counter'> & { stats: { hp: number } }, ratio: number, how: MeterPace | null): void {
    const col = this.theme.colors, m = this.theme.motion;
    const color = u.hp <= u.stats.hp * this.lowRatio ? col.shock : col.ice;
    this.smallBar.setScale(u.hp / u.stats.hp, 1).setFillStyle(hexToInt(color));
    this.hp.setText(String(u.hp));
    this.meter.set(u.hp, u.stats.hp, color, how);
    this.setStance(u.hp <= 0 || !u.guard ? null : u.cover ? 'cover' : u.counter > 0 ? 'counter' : 'guard');
    const g = this.gauge, k = Math.max(0, Math.min(1, ratio));
    if (!g || k === this.ratio) return;
    this.ratio = k;
    this.scene.tweens.killTweensOf(g.fills);
    if (how) this.scene.tweens.add({ targets: g.fills, scaleX: k, duration: how.pace(m.hpDrain.ms), ease: m.hpDrain.ease });
    else g.fills.forEach(f => f.setScale(k, 1));
    const full = k >= 1 && u.hp > 0;
    g.tags.forEach(x => x.setVisible(full));
    this.breathing?.remove();
    this.breathing = null;
    g.glow.setAlpha(0);
    if (full) this.breathing = this.scene.tweens.add({ targets: g.glow, alpha: { from: 0.25, to: 1 }, duration: m.blink.ms / 2, ease: m.blink.ease, yoyo: true, repeat: -1 });
  }

  /** His card is the one acting: a bright edge. */
  setActing(on: boolean): void {
    if (on === this.acting) return;
    this.acting = on;
    this.turn.setVisible(on);
    this.scene.tweens.killTweensOf(this.edge);
    this.scene.tweens.add({ targets: this.edge, alpha: on ? 1 : 0, duration: this.theme.motion.dim.ms, ease: this.theme.motion.dim.ease });
  }

  private setStance(s: Stance): void {
    if (s === this.stance) return;
    this.stance = s;
    this.stanceBox.setVisible(s !== null);
    if (!s) return;
    const t = this.theme, col = t.colors, g = this.stanceMark, color = s === 'guard' ? col.text : s === 'cover' ? col.gold : col.accent;
    const pts = platePoints(44, 44, 9).map(p => ({ x: p.x - 22, y: p.y - 22 }));
    g.clear().fillStyle(hexToInt(color)).fillPoints(vecs(pts), true).fillStyle(hexToInt(col.bg)).fillPoints(vecs(insetPolygon(pts, 2)), true);
    drawIcon(g, t, STANCE_ICON[s], 0, 0, 24, color);
  }
}

/** An enemy on the field: its picture or drawing over a shadow, breathing; it swells as it gathers strength and slumps when broken. */
export class FoeFigure extends UnitFigure {
  readonly body: Phaser.GameObjects.Image;
  readonly art: string | null;
  /** The ember light behind it while it gathers strength (or has gone wild). */
  private readonly aura: Phaser.GameObjects.Image;
  private readonly rest: number;
  private state: 'calm' | 'gathered' | 'broken' = 'calm';
  private wild = false;
  private idle: Phaser.Tweens.Tween[] = [];

  /** Makes enemy `id` in `slot`; `swell` and `breath` are config fxGatherScale and fxBreathScale. */
  constructor(
    scene: Phaser.Scene, theme: Theme, uid: string, slot: Rect, id: string,
    private readonly swell: number, private readonly breath: number, parent: Phaser.GameObjects.Container, onTap: () => void,
  ) {
    super(scene, theme, uid, 'enemy', slot, parent);
    const col = theme.colors, look = foeLook(scene, id, slot), w = Math.min(slot.w, slot.h);
    this.art = look.art ? look.key : null;
    this.rest = look.scale;
    const shadow = scene.add.image(0, 0, bake(scene, 'battle-shadow', 256, 64, c => {
      c.scale(1, 0.25);
      light(c, 128, 128, 128, [[0, 'rgba(8,5,4,0.8)'], [0.6, 'rgba(8,5,4,0.45)'], [1, 'rgba(8,5,4,0)']]);
    })).setDisplaySize(w * 1.1, w * 0.2);
    this.aura = scene.add.image(0, -slot.h * 0.46, bake(scene, 'battle-aura', 256, 256, c => {
      light(c, 128, 128, 128, [[0, 'rgba(255,255,255,0.95)'], [0.4, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]);
    })).setDisplaySize(w * 1.5, w * 1.5).setTint(hexToInt(col.accent)).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
    this.body = scene.add.image(0, 0, look.key).setOrigin(look.originX, look.originY).setScale(look.scale);
    this.box.add([shadow, this.aura, this.body]);
    this.addTap(onTap);
    this.breathe();
  }

  /** Shows the state the rules give it: gathering strength, broken, gone wild. */
  show(u: Pick<Unit, 'hp' | 'gathered' | 'broken' | 'enraged'>): void {
    const next = u.hp <= 0 ? 'calm' : u.broken ? 'broken' : u.gathered ? 'gathered' : 'calm';
    if (next === this.state && u.enraged === this.wild) return;
    this.state = next;
    this.wild = u.enraged;
    this.breathe();
  }

  /** Broken, it stays dull until it stands up again. */
  restTint(): void {
    this.body.clearTint();
    if (this.state === 'broken') this.body.setTint(0x8f8078);
  }

  setDown(): void {
    super.setDown();
    this.still();
  }

  fall(px: number, ms: (ms: number) => number): void {
    this.still();
    super.fall(px, ms);
  }

  private still(): void {
    this.idle.forEach(tw => tw.remove());
    this.idle = [];
    this.scene.tweens.killTweensOf(this.aura);
    this.aura.setAlpha(0);
  }

  /** The idle motion of its state: a slow breath; faster and larger while it gathers; none while broken, slumped to one side. */
  private breathe(): void {
    this.still();
    const m = this.theme.motion, tw = this.scene.tweens, b = this.body, s = this.rest;
    this.restTint();
    if (this.state === 'broken') {
      tw.add({ targets: b, angle: 7, scaleX: s, scaleY: s * 0.93, duration: m.settle.ms, ease: m.settle.ease });
      return;
    }
    const gathered = this.state === 'gathered', k = gathered ? this.swell : 1, ms = gathered ? m.turnPulse.ms / 2 : m.idleBreath.ms / 2;
    tw.add({ targets: b, angle: 0, scaleX: s * k, scaleY: s * k, duration: m.settle.ms, ease: m.settle.ease });
    this.idle.push(tw.add({ targets: b, scaleY: s * k * this.breath, duration: ms, ease: m.idleBreath.ease, yoyo: true, repeat: -1, delay: m.settle.ms }));
    if (gathered || this.wild) {
      this.idle.push(tw.add({ targets: this.aura, alpha: { from: gathered ? 0.35 : 0.15, to: gathered ? 0.9 : 0.4 }, duration: ms, ease: m.idleBreath.ease, yoyo: true, repeat: -1 }));
    }
  }
}

