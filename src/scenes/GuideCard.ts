// The battle guide card (spec docs/superpowers/specs/2026-12-26-battle-teaching-design.md §1): the
// fight holds, the screen darkens but for the places the guide points at (each lit, with a pulsing
// gold edge), and a card says the rule: the guide's name, the companion who says it (his face, his
// name and his line) and the rule in one line. A tap anywhere closes it, and '안내 끄기' on the card
// turns every guide off (either only after skipGuard, so the tap that was already on its way does not;
// 안내 끄기 sounds the button tap only for the tap it takes, a tap anywhere sounds nothing).
// Built once, hidden, with the battle (prepare() bakes the faces ahead); show() only lays out text
// and redraws two Graphics. The card stays inside SAFE (0..1920) on any screen; only the scrim bleeds.
import * as Phaser from 'phaser';
import { bake, BAKE, drawCover, drawFigure, pictureOf } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { faceArt, type ArtResolver } from '../ui/art';
import { SAFE, viewArea, type Rect } from '../ui/layout';
import { soundCue } from '../ui/soundCue';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { around } from './battleLayout';

/** What a card shows. */
export type GuideView = {
  /** The guide's name over the card (battleGuide GuideDef title). */
  title: string;
  /** Who says the line: his character id (his face) and name; null when there is no line. */
  speaker: { id: string; name: string } | null;
  /** The companion's line ('' for none: the rule alone). */
  line: string;
  /** The rule in one line (battleGuide GuideDef rule; '' for none: the line alone, as the care room's card may have). */
  rule: string;
  /** The places it points at (world px): left lit, edged in gold. */
  focus: readonly Rect[];
};

/** The card's size and places (world px): its width, padding, the face's size and the gap round a lit place. */
const CARD = { w: 880, pad: 32, face: 144, gap: 24, top: 112, margin: 96, hole: 12 } as const;

/** The guide card over the battle. */
export class GuideCard {
  private readonly scrim: Phaser.GameObjects.Graphics;
  private readonly edges: Phaser.GameObjects.Graphics;
  private readonly box: Phaser.GameObjects.Container;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly face: Phaser.GameObjects.Image;
  private readonly heading: Phaser.GameObjects.Text;
  private readonly who: Phaser.GameObjects.Text;
  private readonly said: Phaser.GameObjects.Text;
  private readonly rule: Phaser.GameObjects.Text;
  private readonly more: Phaser.GameObjects.Text;
  private readonly off: Button;
  private readonly zone: Phaser.GameObjects.Zone;
  private closing: (() => void) | null = null;
  private turnOff: (() => void) | null = null;
  private openedAt = 0;
  /** The card's rect where it stands (world px), for the checks; null while hidden. */
  rect: Rect | null = null;
  /** The places lit, as last shown. */
  lit: Rect[] = [];

  constructor(private readonly scene: Phaser.Scene, private readonly theme: Theme, private readonly art: ArtResolver, private readonly depth: number) {
    const t = theme, col = t.colors, textW = CARD.w - CARD.pad * 2 - CARD.face - CARD.gap;
    this.scrim = scene.add.graphics().setDepth(depth).setVisible(false);
    this.edges = scene.add.graphics().setDepth(depth).setVisible(false);
    const v = viewArea(scene);
    // Over the whole view, under the card: a tap anywhere closes it.
    this.zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(depth).setInteractive();
    this.zone.input!.enabled = false;
    this.zone.on('pointerup', () => this.tapped());
    this.frame = scene.add.graphics();
    this.face = scene.add.image(CARD.pad + CARD.face / 2, CARD.pad + CARD.face / 2, '__DEFAULT').setScale(1 / BAKE);
    const x = CARD.pad + CARD.face + CARD.gap;
    this.heading = addText(scene, t, 'cue', '', col.gold).setPosition(x, CARD.pad);
    this.who = addText(scene, t, 'labelSmall', '', col.textDim).setPosition(x, CARD.pad + 48);
    this.said = addText(scene, t, 'body', '', col.text).setPosition(x, CARD.pad + 86).setWordWrapWidth(textW, true);
    this.rule = addText(scene, t, 'body', '', col.ice).setWordWrapWidth(textW, true).setX(x);
    this.more = addText(scene, t, 'caption', '화면을 누르면 이어집니다', col.textDim).setOrigin(0, 0.5).setX(CARD.pad);
    // cue: null: offTapped sounds the tap once it takes it (not one within skipGuard).
    this.off = new Button(scene, 0, 0, { label: '안내 끄기', variant: 'ghost', width: 176, theme: t, cue: null, onTap: () => this.offTapped() });
    this.box = scene.add.container(0, 0, [this.frame, this.face, this.heading, this.who, this.said, this.rule, this.more, this.off]).setDepth(depth + 1).setVisible(false);
  }

  /** True while it is up. */
  get shown(): boolean { return this.closing !== null; }

  /** The 안내 끄기 button's rect (world px), for the checks; null while hidden. */
  get offRect(): Rect | null {
    return this.rect ? this.off.bounds() : null;
  }

  /**
   * Shows `view` over the battle. `onClose` runs when it is tapped away; `onOff` (then onClose)
   * when 안내 끄기 is pressed. One at a time: a card already up is replaced.
   */
  show(view: GuideView, onClose: () => void, onOff: () => void): void {
    const t = this.theme, col = t.colors, m = t.motion, v = viewArea(this.scene);
    this.closing = onClose;
    this.turnOff = onOff;
    this.openedAt = this.scene.time.now;
    // The scrim round the lit places, and their edges.
    const holes = view.focus.map(r => ({ x: r.x - CARD.hole, y: r.y - CARD.hole, w: r.w + 2 * CARD.hole, h: r.h + 2 * CARD.hole }));
    this.lit = holes;
    this.scrim.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha);
    for (const r of around(v, holes)) this.scrim.fillRect(r.x, r.y, r.w, r.h);
    this.edges.clear().lineStyle(4, hexToInt(col.gold), 1);
    for (const r of holes) this.edges.strokeRoundedRect(r.x, r.y, r.w, r.h, t.radius);
    // The card: the face (or none), the texts, then its height from them.
    const speaker = view.speaker;
    this.face.setVisible(speaker !== null);
    if (speaker) this.face.setTexture(this.faceTexture(speaker.id));
    this.heading.setText(view.title);
    this.who.setText(speaker?.name ?? '').setVisible(speaker !== null);
    this.said.setText(view.line).setVisible(view.line !== '');
    const ruleY = view.line !== '' ? this.said.y + this.said.height + t.space[3] : speaker ? this.who.y + this.who.height + t.space[4] : this.heading.y + this.heading.height + t.space[3];
    this.rule.setText(view.rule).setY(ruleY).setVisible(view.rule !== '');
    const last = view.rule !== '' ? this.rule : view.line !== '' ? this.said : speaker ? this.who : this.heading;
    const textEnd = last.y + last.height, faceEnd = speaker ? CARD.pad + CARD.face : 0;
    const rowY = Math.max(textEnd, faceEnd) + t.space[4], offH = this.off.faceH;
    const h = rowY + offH + t.space[3];
    this.off.setPosition(CARD.w - CARD.pad - this.off.faceW, rowY);
    this.more.setY(rowY + offH / 2);
    this.frame.clear().fillStyle(hexToInt(col.panel), 0.97).fillRoundedRect(0, 0, CARD.w, h, t.radius)
      .lineStyle(t.shape.edge, hexToInt(col.accent2), 0.7).strokeRoundedRect(0, 0, CARD.w, h, t.radius);
    // Where it stands: at the top, on the side away from what it points at, inside SAFE (text and
    // buttons stay in 0..1920 on a 20:9 phone too: docs/handoff/07-gpt-ui.md §5.1).
    const sides = [SAFE.x + CARD.margin, SAFE.x + SAFE.w - CARD.margin - CARD.w];
    const clear = (x: number): boolean => !holes.some(r => r.x < x + CARD.w && x < r.x + r.w && r.y < CARD.top + h && CARD.top < r.y + r.h);
    const x = sides.find(clear) ?? sides[0];
    this.rect = { x, y: CARD.top, w: CARD.w, h };
    this.box.setPosition(x, CARD.top).setVisible(true).setAlpha(0);
    for (const o of [this.scrim, this.edges]) o.setVisible(true).setAlpha(0);
    this.zone.input!.enabled = true;
    const tw = this.scene.tweens;
    tw.killTweensOf([this.box, this.scrim, this.edges]);
    tw.add({ targets: [this.box, this.scrim], alpha: 1, duration: m.panelIn.ms, ease: m.panelIn.ease });
    tw.add({ targets: this.edges, alpha: { from: 1, to: 0.35 }, duration: m.panelIn.ms * 2, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });
  }

  /**
   * Bakes the faces of characters `ids` for the card now, so show() makes no texture on the frame a
   * turn band leaves (07-gpt-ui §5.4). Faces baked before are kept.
   */
  prepare(ids: readonly string[]): void {
    for (const id of ids) this.faceTexture(id);
  }

  /** Takes it away at once (the battle is leaving, or it was closed). */
  hide(): void {
    this.closing = this.turnOff = null;
    this.rect = null;
    this.lit = [];
    this.zone.input!.enabled = false;
    this.scene.tweens.killTweensOf([this.box, this.scrim, this.edges]);
    for (const o of [this.box, this.scrim, this.edges]) o.setVisible(false);
  }

  /** The card came up within skipGuard: a tap now was already on its way, and is not for it. */
  private early(): boolean {
    return this.scene.time.now - this.openedAt < this.theme.motion.skipGuard.ms;
  }

  /** A tap anywhere: closes it, unless it came within skipGuard of its showing. */
  private tapped(): void {
    if (!this.closing || this.early()) return;
    const done = this.closing;
    this.hide();
    done();
  }

  /**
   * 안내 끄기: sounds the button tap, then every guide off, then closed; nothing, and no sound, within
   * skipGuard of its showing (as tapped()) or once it is hidden.
   */
  private offTapped(): void {
    if (!this.closing || this.early()) return;
    soundCue(this.scene, 'ui.tap');
    const off = this.turnOff, done = this.closing;
    this.hide();
    off?.();
    done();
  }

  /** Character `id`'s round face for the card, baked the first time it is asked for. */
  private faceTexture(id: string): string {
    const col = this.theme.colors, pick = faceArt(this.art, id), pic = pictureOf(this.scene, pick?.key ?? null), d = CARD.face;
    return bake(this.scene, `guide-face-${pick?.key ?? id}`, d, d, c => {
      const r = { x: 0, y: 0, w: d, h: d };
      c.beginPath();
      c.arc(d / 2, d / 2, d / 2 - 3, 0, 2 * Math.PI);
      c.fillStyle = col.blue;
      c.fill();
      c.save();
      c.clip();
      if (pic) drawCover(c, pic, r, pick!.focusY);
      else drawFigure(c, this.theme, r, id);
      c.restore();
      c.strokeStyle = col.gold;
      c.lineWidth = 5;
      c.stroke();
    });
  }
}
