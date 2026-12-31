// DialogueBox: the story / visual-novel text window of docs/ui/ui-direction.md §3.11.
//   frame      Full-width gradient behind the name and lines of dialogue.
//   text       (200, 808, 1440, 170): `dialogue` 34/1.6, word-wrapped, left aligned, typed out
//              at config textSpeed chars/s (UTF-16 code units).
//   next mark  (1740, 996): a gold down-chevron, blinking (motion blink) once the line is out.
//   controls   four ghost Buttons, top-right (1288, 24) unless placed elsewhere: 로그 (backlog
//              callback), 오토 and 스킵 (toggles), 숨김 (hides everything; a tap anywhere returns).
//              A control's tap that changes nothing (스킵 at a choice, 로그 or 스킵 the screen refuses)
//              sounds no tap.
// A tap on the window — or advance() from a scene's own full-screen tap zone — completes a line
// that is still typing; on a complete line it calls onNext, and the caller show()s the next one.
// Auto waits autoWaitBaseMs + autoWaitPerCharMs x length after a line completes, then moves on;
// skip shows each line whole and moves on every skipIntervalMs until toggled off or a tap.
// Choices are drawn by the story screen (Task 13): a line with `choice` calls onChoices once it
// is out and then waits — no next mark, no auto, no skip, taps ignored — until show() is called.
// setPaused(true) holds the box while an overlay (the backlog) covers it: typing, the auto wait
// and skip stand still and taps are ignored until setPaused(false).
// setSheer(true) while a CG is up: the window's night thins from dialogueAlpha to cgVeilAlpha so the
// picture shows through; the name and the lines carry a shadow, so they read on it either way.
// lower() (CG 감상, spec 2026-12-28-cg-viewing-design §2): hidden as 숨김 hides it, the line waiting untyped, until
// a tap brings it back, or under auto by itself after tuning cgViewMs.
// confirmSkip (spec 2026-12-28-cg-viewing-design §1): the 스킵 control asks the screen before skip goes on.
// Large type (tuning largeDialogue, 메뉴 › 설정 대사 글자 크기 크게; critique 31, 통합 할 일 10): the lines
// take `dialogueLarge` (40/1.6) and the text block, name plate and frame rise by theme sizes
// dialogueLargeLift, so a long line still fits above the next mark; setTuning switches it on an open
// window and the line on screen is wrapped again.
import * as Phaser from 'phaser';
import { vecs } from './draw';
import { defaultTuning, type Tuning } from '../core/tuning';
import type { ScriptLine } from '../core/types';
import { Button } from './Button';
import { hexToInt } from './color';
import { slots, viewArea, type Point, type Rect, type Slots } from './layout';
import { chevronPoints, type Pt } from './shapes';
import { addText, letterSpacingFor, textStyle } from './text';
import { autoWaitMs, charsShown, revealLines, revealTotal } from './timing';
import type { Theme } from './theme';

/** One choice of a script line. */
export type Choice = NonNullable<ScriptLine['choice']>[number];

/** Callbacks and placement for a DialogueBox. All optional; the callbacks can also be set later. */
export type DialogueBoxOptions = {
  /** Called when the player asks for the next line (tap on a complete line, auto, skip). */
  onNext?: () => void;
  /**
   * Called by the 로그 control. The caller opens a Backlog with the lines it has shown; false when
   * it did not (e.g. the scene has ended, or its backlog is up already): the control then sounds no tap.
   */
  onBacklog?: () => void | boolean;
  /** Called once a line with choices is out. The box then waits until the next show(). */
  onChoices?: (choices: readonly Choice[], line: ScriptLine) => void;
  /** The title shown after a speaker's name ("토벌대 선봉"), or undefined for none. */
  titleOf?: (speaker: string) => string | undefined;
  /** Top-left of the controls row. Defaults to the doc's (1288, 24). */
  controlsAt?: Point;
  /** Text speed, auto and skip timing. Defaults to data/config.json. */
  tuning?: Tuning;
  /** False: no 로그 / 오토 / 스킵 / 숨김 row (a single line, e.g. the greeting or a care reaction). Default true. */
  controls?: boolean;
  /**
   * Asked when the 스킵 control would turn skip on (not when it turns it off, nor by setSkip): skip
   * goes on only once `go` is called. Absent, it goes on at once. False when the screen neither
   * asked nor called `go` (it refused the tap, e.g. a popup of its own still up or closing, the
   * screen not yet in or already over): the control then sounds no tap.
   */
  confirmSkip?: (go: () => void) => void | boolean;
};

/** The next mark's dimmest point in its blink (motion `blink` is the round trip). */
const BLINK_LOW = 0.25;

/** The control labels, in one place for the localisation table to replace. */
export const DIALOGUE_CONTROL_LABELS = { log: '로그', auto: '오토', skip: '스킵', hide: '숨김' } as const;

/** What the box is doing, for checks and for the story screen. */
export type DialogueBoxState = {
  speaker: string | null;
  complete: boolean;
  waitingChoice: boolean;
  /** True while the blinking next mark shows (a complete line, no choices, not hidden). */
  nextMark: boolean;
  auto: boolean;
  skip: boolean;
  hidden: boolean;
  /** True while lower() keeps the window down over a new CG (CG 감상); hidden is true then too. */
  lowered: boolean;
  paused: boolean;
  /** How opaque the window's night is now: theme dialogueAlpha, or cgVeilAlpha while sheer. */
  veil: number;
  /** True in the large type (tuning largeDialogue), with its lines' size in px, the text block and the lines the line on screen wraps to. */
  large: boolean;
  fontSize: number;
  textRect: Rect;
  lines: number;
};

/**
 * The dialogue window. It sits at the doc's fixed position; make one per story screen.
 *
 * @example
 * const box = new DialogueBox(this, theme, { onNext: () => this.next(), onBacklog: () => this.log.open(this.seen) });
 * box.show({ speaker: '카이', text: '늦었군. 오늘 밤 토벌은 셋이서 간다.' });
 */
export class DialogueBox extends Phaser.GameObjects.Container {
  /** Next line wanted. */
  onNext?: () => void;
  /** Backlog wanted; false: the screen did not open it (the 로그 control sounds no tap). */
  onBacklog?: () => void | boolean;
  /** A line with choices is out. */
  onChoices?: (choices: readonly Choice[], line: ScriptLine) => void;

  private readonly theme: Theme;
  private tuning: Tuning;
  /** The fixed slots as the usual type has them. */
  private readonly base: Slots;
  /** The slots as the window stands now: the base, or risen by dialogueLargeLift in the large type. */
  private slot: Slots;
  /** True while the window is in its large type. */
  private large = false;
  private readonly titleOf?: (speaker: string) => string | undefined;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly plate: Phaser.GameObjects.Container;
  private readonly speakerName: Phaser.GameObjects.Text;
  private readonly title: Phaser.GameObjects.Text;
  private readonly lineText: Phaser.GameObjects.Text;
  private readonly mark: Phaser.GameObjects.Graphics;
  private readonly tapZone: Phaser.GameObjects.Zone;
  private readonly restore: Phaser.GameObjects.Zone;
  private readonly controls: { log: Button; auto: Button; skip: Button; hide: Button };

  private current: ScriptLine | null = null;
  private wrapped: string[] = [];
  private total = 0;
  private shown = 0;
  private elapsed = 0;
  private waited = 0;
  private isComplete = false;
  private waitingChoice = false;
  private autoOn = false;
  private skipOn = false;
  private hiddenOn = false;
  /** Hidden by lower() (CG 감상): under auto it comes back by itself after cgViewMs. */
  private loweredOn = false;
  private lowerWaited = 0;
  private pausedOn = false;
  private readonly confirmSkip?: (go: () => void) => void | boolean;
  /** 0: the usual window; 1: the sheer one over a CG (tweened between). */
  private readonly sheer = { v: 0 };

  /** Makes the box (empty until show()) and adds it to the scene. */
  constructor(scene: Phaser.Scene, theme: Theme, opts: DialogueBoxOptions = {}) {
    super(scene, 0, 0);
    this.theme = theme;
    this.tuning = opts.tuning ?? defaultTuning;
    this.base = this.slot = slots(theme);
    this.titleOf = opts.titleOf;
    this.onNext = opts.onNext;
    this.onBacklog = opts.onBacklog;
    this.onChoices = opts.onChoices;
    this.confirmSkip = opts.confirmSkip;
    const s = this.slot, col = theme.colors, sp = theme.space;

    // The window takes taps over the frame and the name plate band above it.
    const tap: Rect = { x: s.dialogue.x, y: s.nameplate.y, w: s.dialogue.w, h: s.dialogue.y + s.dialogue.h - s.nameplate.y };
    this.tapZone = scene.add.zone(tap.x, tap.y, tap.w, tap.h).setOrigin(0).setInteractive();
    this.tapZone.on('pointerdown', () => this.advance());

    this.frame = scene.add.graphics();
    this.drawFrame();
    scene.scale.on('resize', this.drawFrame, this);
    this.once('destroy', () => { scene.scale.off('resize', this.drawFrame, this); scene.tweens.killTweensOf(this.sheer); });

    const p = s.nameplate;
    const plateG = scene.add.graphics();
    plateG.lineStyle(5, hexToInt(col.surge)).lineBetween(sp[4], p.h / 2 + 14, sp[4] + 8, p.h / 2 - 14);
    this.speakerName = addText(scene, theme, 'nameplate', '', col.flare).setOrigin(0, 0.5).setPosition(sp[6], p.h / 2)
      .setShadow(1, 2, col.ink, 6);
    this.title = addText(scene, theme, 'caption', '', col.textDim).setOrigin(0, 0.5);
    this.plate = scene.add.container(p.x, p.y, [plateG, this.speakerName, this.title]).setVisible(false);

    const tx = s.dialogueText;
    this.lineText = addText(scene, theme, 'dialogue', '', col.text, { wrapWidth: tx.w }).setPosition(tx.x, tx.y)
      .setShadow(1, 2, col.ink, 6);

    this.mark = scene.add.graphics();
    const m = s.nextMark, cx = m.x + m.w / 2, cy = m.y + m.h / 2, arm = m.w;
    const pts: Pt[] = chevronPoints(cx, cy + arm / Math.SQRT2 / 2, arm, 'down');
    this.mark.lineStyle(theme.shape.chevronStroke, hexToInt(col.gold)).strokePoints(vecs(pts), false);
    this.mark.setVisible(false);
    const blink = theme.motion.blink;
    scene.tweens.add({ targets: this.mark, alpha: BLINK_LOW, duration: blink.ms / 2, ease: blink.ease, yoyo: true, repeat: -1 });
    this.once('destroy', () => scene.tweens.killTweensOf(this.mark));

    const at = opts.controlsAt ?? { x: s.dialogueControls.x, y: s.dialogueControls.y };
    const pitch = (s.dialogueControls.w - theme.sizes.ghostW) / 3;
    // A control's onTap returns false where its tap does nothing (Button: then it sounds no tap).
    const ghost = (i: number, label: string, onTap: () => void | boolean): Button =>
      new Button(scene, at.x + i * pitch, at.y, { label, variant: 'ghost', onTap, theme, tuning: this.tuning });
    const L = DIALOGUE_CONTROL_LABELS;
    this.controls = {
      // False with no onBacklog, or one that did not open the backlog.
      log: ghost(0, L.log, () => (this.onBacklog ? this.onBacklog() : false)),
      auto: ghost(1, L.auto, () => { this.setAuto(!this.autoOn); }),
      // False where skip stays as it was: at a choice it cannot start (setSkip), so there is nothing
      // to ask about either; and when the screen refused to ask (confirmSkip false).
      skip: ghost(2, L.skip, () => {
        if (this.skipOn || !this.confirmSkip || this.waitingChoice) {
          const was = this.skipOn;
          this.setSkip(!was);
          return this.skipOn !== was;
        }
        return this.confirmSkip(() => this.setSkip(true));
      }),
      hide: ghost(3, L.hide, () => { this.setHidden(true); }),
    };

    // While hidden, a tap anywhere brings the box back.
    const v = viewArea(scene);
    this.restore = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setInteractive().setVisible(false);
    this.restore.input!.enabled = false;
    this.restore.on('pointerdown', () => this.setHidden(false));

    if (opts.controls === false) for (const b of Object.values(this.controls)) b.setVisible(false).setDisabled(true);
    if (this.tuning.largeDialogue) this.applyType(true);
    this.add([this.tapZone, this.frame, this.plate, this.lineText, this.mark, ...Object.values(this.controls), this.restore]);
    scene.add.existing(this);
    scene.events.on('update', this.tick, this);
    this.once('destroy', () => scene.events.off('update', this.tick, this));
  }

  /** Swaps the text speed, auto timing and type size (a change in 메뉴 › 설정 while the window is open). */
  setTuning(tuning: Tuning): this {
    this.tuning = tuning;
    if (tuning.largeDialogue !== this.large) this.applyType(tuning.largeDialogue);
    return this;
  }

  /** The line on screen, or null before the first show(). */
  get line(): ScriptLine | null { return this.current; }

  /** True once the whole line is out. */
  get complete(): boolean { return this.isComplete; }

  /** True while auto mode is on. */
  get auto(): boolean { return this.autoOn; }

  /** True while skip mode is on. */
  get skip(): boolean { return this.skipOn; }

  /** True while the box and its controls are hidden. */
  get hidden(): boolean { return this.hiddenOn; }

  /** True while lower() keeps the box down over a new CG (it is hidden then too). */
  get lowered(): boolean { return this.loweredOn; }

  /** True while setPaused(true) holds the box. */
  get paused(): boolean { return this.pausedOn; }

  /** How opaque the window's night is now (dialogueAlpha, or cgVeilAlpha while sheer). */
  get veil(): number {
    const sh = this.theme.shape;
    return sh.dialogueAlpha + (sh.cgVeilAlpha - sh.dialogueAlpha) * this.sheer.v;
  }

  /** True while the line's choices are up and the box waits for one to be picked. */
  get waiting(): boolean { return this.waitingChoice; }

  /** A plain summary (for window.game.state and the story screen). */
  status(): DialogueBoxState {
    return {
      speaker: this.current?.speaker ?? null,
      complete: this.isComplete,
      waitingChoice: this.waitingChoice,
      nextMark: this.mark.visible,
      auto: this.autoOn,
      skip: this.skipOn,
      hidden: this.hiddenOn,
      lowered: this.loweredOn,
      paused: this.pausedOn,
      veil: this.veil,
      large: this.large,
      fontSize: this.theme.text[this.large ? 'dialogueLarge' : 'dialogue'].size,
      textRect: { ...this.slot.dialogueText },
      lines: this.wrapped.length,
    };
  }

  /**
   * Starts a line: name plate (hidden for narration), then the text types out. Wrapping is
   * worked out once for the whole line, so words never jump to the next line mid-type.
   */
  show(line: ScriptLine): this {
    this.current = line;
    this.elapsed = 0;
    this.waited = 0;
    this.shown = -1;
    this.isComplete = false;
    this.waitingChoice = false;
    this.mark.setVisible(false);
    this.setSpeaker(line.speaker);
    this.wrapped = this.lineText.getWrappedText(line.text);
    this.total = revealTotal(this.wrapped);
    this.render(this.skipOn ? this.total : charsShown(0, this.tuning.textSpeed, this.total));
    return this;
  }

  /**
   * What a tap does: brings a hidden box back; stops skip; completes a typing line; otherwise
   * asks for the next line. Ignored while waiting on choices or paused.
   */
  advance(): void {
    if (this.pausedOn) return;
    if (this.hiddenOn) { this.setHidden(false); return; }
    if (this.skipOn) { this.setSkip(false); return; }
    if (!this.current || this.waitingChoice) return;
    if (!this.isComplete) { this.completeLine(); return; }
    this.onNext?.();
  }

  /** Shows the rest of the line at once. */
  completeLine(): void {
    if (this.current && !this.isComplete) this.render(this.total);
  }

  /** Auto mode on or off (turns skip off). */
  setAuto(on: boolean): this {
    this.autoOn = on;
    if (on) this.skipOn = false;
    this.waited = 0;
    this.syncControls();
    return this;
  }

  /** Skip mode on or off (turns auto off). Lines with choices stop it. */
  setSkip(on: boolean): this {
    this.skipOn = on && !this.waitingChoice;
    if (this.skipOn) { this.autoOn = false; this.completeLine(); }
    this.waited = 0;
    this.syncControls();
    return this;
  }

  /**
   * Holds the box while an overlay covers it (the story screen pauses it while the backlog is
   * open): typing, the auto wait and skip stand still and taps are ignored; off, all carry on
   * from where they stopped.
   * @example box.setPaused(true); log.onClose = () => box.setPaused(false); log.open(lines);
   */
  setPaused(on: boolean): this {
    this.pausedOn = on;
    return this;
  }

  /**
   * The sheer window over a CG (on) or the usual one: with `animate` the night thins (panelIn) or
   * thickens (panelOut) as the picture fades; without it (skip, the first page) it changes at once.
   * @example box.setSheer(stage.view?.cg !== null, !box.skip);
   */
  setSheer(on: boolean, animate: boolean): this {
    const to = on ? 1 : 0, tw = this.scene.tweens, m = on ? this.theme.motion.panelIn : this.theme.motion.panelOut;
    tw.killTweensOf(this.sheer);
    if (this.sheer.v === to) return this;
    if (animate) tw.add({ targets: this.sheer, v: to, duration: m.ms, ease: m.ease, onUpdate: () => this.drawFrame() });
    else this.sheer.v = to;
    this.drawFrame();
    return this;
  }

  /**
   * Lowers the window over a new CG (CG 감상): hidden as by 숨김, the line not typing, until a tap brings
   * it back, or under auto by itself after tuning cgViewMs.
   * @example if (newCg && tuning.cgView && !box.skip) box.lower();
   */
  lower(): this {
    this.setHidden(true);
    this.loweredOn = true;
    this.lowerWaited = 0;
    return this;
  }

  /** Hides the window and controls (CG viewing); any tap shows them again. */
  setHidden(on: boolean): this {
    this.hiddenOn = on;
    this.loweredOn = false;
    for (const o of [this.frame, this.lineText, ...Object.values(this.controls)]) o.setVisible(!on);
    this.plate.setVisible(!on && !!this.current?.speaker);
    this.mark.setVisible(!on && this.isComplete && !this.waitingChoice);
    this.tapZone.input!.enabled = !on;
    this.restore.setVisible(on);
    this.restore.input!.enabled = on;
    if (on) {
      const v = viewArea(this.scene);
      this.restore.setPosition(v.x, v.y).setSize(v.w, v.h);
    }
    return this;
  }

  /** The world rects the box covers: frame with name plate, and the controls row. */
  bounds(): Rect {
    const rects = [this.slot.dialogue, this.slot.nameplate, ...Object.values(this.controls).map(b => b.bounds())];
    const x0 = Math.min(...rects.map(r => r.x)), y0 = Math.min(...rects.map(r => r.y));
    const x1 = Math.max(...rects.map(r => r.x + r.w)), y1 = Math.max(...rects.map(r => r.y + r.h));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /** The world rect of a control (for checks that tap it). */
  controlBounds(which: keyof typeof DIALOGUE_CONTROL_LABELS): Rect {
    return this.controls[which].bounds();
  }

  // --- internals -----------------------------------------------------------------------------

  private tick(_time: number, delta: number): void {
    if (this.loweredOn && this.autoOn && !this.pausedOn) {
      this.lowerWaited += delta;
      if (this.lowerWaited >= this.tuning.cgViewMs) this.setHidden(false);
      return;
    }
    if (!this.current || this.hiddenOn || this.pausedOn) return;
    if (!this.isComplete) {
      this.elapsed += delta;
      this.render(this.skipOn ? this.total : charsShown(this.elapsed, this.tuning.textSpeed, this.total));
      return;
    }
    if (this.waitingChoice || !(this.autoOn || this.skipOn)) return;
    this.waited += delta;
    const wait = this.skipOn
      ? this.tuning.skipIntervalMs
      : autoWaitMs(this.current.text.length, this.tuning.autoWaitBaseMs, this.tuning.autoWaitPerCharMs);
    if (this.waited >= wait) {
      this.waited = 0;
      this.onNext?.();
    }
  }

  /** Puts `count` characters on screen; on the last one the line completes. */
  private render(count: number): void {
    if (count !== this.shown) {
      this.shown = count;
      this.lineText.setText(revealLines(this.wrapped, count));
    }
    if (count >= this.total && !this.isComplete) this.onLineComplete();
  }

  private onLineComplete(): void {
    this.isComplete = true;
    this.waited = 0;
    const line = this.current!;
    if (line.choice?.length && this.onChoices) {
      this.waitingChoice = true;
      if (this.skipOn) this.setSkip(false);
      this.onChoices(line.choice, line);
    }
    this.mark.setVisible(!this.hiddenOn && !this.waitingChoice);
  }

  private setSpeaker(speaker: string | undefined): void {
    if (!speaker) { this.plate.setVisible(false); return; }
    this.plate.setVisible(!this.hiddenOn);
    this.speakerName.setText(speaker);
    const title = this.titleOf?.(speaker) ?? '';
    const sp = this.theme.space, p = this.slot.nameplate;
    this.title.setText(title).setPosition(this.speakerName.x + this.speakerName.width + sp[4], p.h / 2);
    // A title that would run past the plate's padding is dropped rather than clipped.
    this.title.setVisible(title !== '' && this.title.x + this.title.width <= p.w - sp[5]);
  }

  /**
   * The usual or the large type: the lines' style, and the text block, name plate, tap area and frame
   * at the base slots or risen by dialogueLargeLift. A line on screen is wrapped again for the new
   * size and keeps as much of itself shown as before.
   */
  private applyType(large: boolean): void {
    const t = this.theme, b = this.base, lift = large ? t.sizes.dialogueLargeLift : 0;
    const up = (r: Rect, grow = false): Rect => ({ ...r, y: r.y - lift, h: r.h + (grow ? lift : 0) });
    this.large = large;
    this.slot = { ...b, dialogue: up(b.dialogue, true), nameplate: up(b.nameplate), dialogueRule: up(b.dialogueRule), dialogueText: up(b.dialogueText, true) };
    const s = this.slot, token = large ? 'dialogueLarge' : 'dialogue';
    this.lineText.setStyle(textStyle(t, token, t.colors.text, { wrapWidth: s.dialogueText.w }))
      .setLetterSpacing(letterSpacingFor(t.text[token])).setShadow(1, 2, t.colors.ink, 6)
      .setPosition(s.dialogueText.x, s.dialogueText.y);
    this.plate.setPosition(s.nameplate.x, s.nameplate.y);
    const top = s.nameplate.y;
    this.tapZone.setPosition(s.dialogue.x, top).setSize(s.dialogue.w, s.dialogue.y + s.dialogue.h - top);
    this.drawFrame();
    if (!this.current) return;
    const shown = this.isComplete ? Infinity : this.shown;
    this.wrapped = this.lineText.getWrappedText(this.current.text);
    this.total = revealTotal(this.wrapped);
    this.shown = -1;
    this.render(Math.min(shown, this.total));
  }

  private syncControls(): void {
    this.controls.auto.setSelected(this.autoOn);
    this.controls.skip.setSelected(this.skipOn);
  }

  private drawFrame(): void {
    const col = this.theme.colors, a = this.veil;
    const v = viewArea(this.scene), d = this.slot.dialogue;
    const night = hexToInt(col.bg), y = d.y - 204;
    this.frame.clear().fillGradientStyle(night, night, night, night, 0, 0, a, a)
      .fillRect(v.x, y, v.w, 260).fillStyle(night, a).fillRect(v.x, y + 260, v.w, v.h + v.y - y - 260);
  }
}
