// The 과열 진정 choice (통합 할 일 5; the user's 2026-12-24 rule "다시 보기를 넣되 스킵하기, 빨리 보기를
// 같이 넣어요"): when an overheated member has no new 결속 장면 but has seen one, the care room asks
// how to calm him. A popup over the room:
//   chips     with more than one scene to play again, one chip a scene, labelled by its stage
//             ("1단계"), the one he saw last picked first; with one, its title on a line instead.
//   buttons   다시 보기 (the scene again), 빨리 보기 (the same with the window's skip on) and 스킵하기
//             (the calm at once, his calm line shown); all three release his 히트 the same way.
//   note      one line saying so: 히트 0 (released) and the affection tuning overheatAffection adds.
// 닫기 closes it and nothing happens. What a pick does is the care room's (CareScene.calmDown). A tap
// the choice does not take (any of its buttons once it is closing or picked, the chip picked
// already) does nothing and sounds no tap.
import type * as Phaser from 'phaser';
import { BOND_TEXT, calmNote, stageLabel } from '../core/bondView';
import { sceneTitle } from '../core/labels';
import type { ContentPack, SceneDef } from '../core/types';
import { Button } from '../ui/Button';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The popup's width (world px); it is centred on the safe area. */
const BOX_W = 1000;
/** 다시 보기's width; 빨리 보기 and 스킵하기 take the theme's secondary width. */
const REPLAY_W = 300;
/** A chip's widest face (they narrow to share the row, never under the touch minimum). */
const CHIP_W = 168;

/** What the player picked: a scene to play again (fast: with skip on), or the calm at once. */
export type CalmPick = { kind: 'replay' | 'fast'; sceneId: string } | { kind: 'skip' };

/** A button as the checks read it: where it is at rest and whether it takes taps. */
type BtnView = { rect: Rect; enabled: boolean };

/** What the care room publishes about the choice (window.game.state.care.calmChoice). */
export type CalmChoiceView = {
  /** Every scene he may play again, last seen first; `rect` is its chip (null when there is one scene and no chips). */
  scenes: { id: string; title: string; rect: Rect | null; selected: boolean }[];
  /** The scene 다시 보기 and 빨리 보기 play. */
  picked: string;
  replay: BtnView;
  fast: BtnView;
  skip: BtnView;
  close: BtnView | null;
  /** The note under the buttons. */
  note: string;
};

/** What the choice needs from the care room. */
export type CalmChoiceOptions = {
  /** The scenes he may play again (core/bond.ts replayable), last seen first; at least one. */
  scenes: readonly SceneDef[];
  /** The affection a calm adds (tuning overheatAffection), for the note. */
  affection: number;
  /** Called once, with the player's pick; the popup takes no more taps after it. */
  onPick: (pick: CalmPick) => void;
  /** Called when the picked scene changes (the room publishes). */
  onChange: () => void;
  /** Called once the popup has closed, by 닫기 or after a pick. */
  onClose: () => void;
};

/** The 과열 진정 choice over the care room. */
export class CalmChoice {
  /** The popup. */
  readonly modal: Modal;
  private readonly theme: Theme;
  private readonly pack: ContentPack;
  private readonly scenes: readonly SceneDef[];
  private readonly chips: { id: string; button: Button }[] = [];
  private readonly replay: Button;
  private readonly fast: Button;
  private readonly skip: Button;
  private readonly note: string;
  private readonly onChange: () => void;
  private picked: string;
  /** True once a pick was made: the buttons take no more taps. */
  private done = false;

  /**
   * Opens the choice over `scene`.
   * @example this.calmChoice = new CalmChoice(this, theme, ctx.pack, { scenes: replayable(ctx.pack, ctx.progress, id), affection: ctx.tuning.overheatAffection, onPick, onChange, onClose });
   */
  constructor(scene: Phaser.Scene, theme: Theme, pack: ContentPack, opts: CalmChoiceOptions) {
    const t = this.theme = theme, col = t.colors, sp = t.space, sz = t.sizes;
    this.pack = pack;
    this.scenes = opts.scenes;
    this.onChange = opts.onChange;
    this.picked = opts.scenes[0]?.id ?? '';
    this.note = calmNote(opts.affection);
    const line = (k: keyof Theme['text']): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    const many = opts.scenes.length > 1;
    // The modal's head (padding, title and the gap under it), the chips or the scene's title, the buttons and the note.
    const head = sp[6] + line('subheading') + sp[5];
    const first = many ? sz.touchMin : line('labelSmall');
    const h = head + first + sp[6] + sz.buttonH + sp[5] + line('body') + sp[6];
    const rect = { x: Math.round((SAFE.w - BOX_W) / 2), y: Math.round((SAFE.h - h) / 2), w: BOX_W, h };
    this.modal = new Modal(scene, rect, { title: BOND_TEXT.calm, theme: t, onClose: opts.onClose });
    this.modal.closeButton?.setName('calm-close');
    const c = this.modal.contentRect(), panel = this.modal.panel;

    if (many) {
      const n = opts.scenes.length;
      const w = Math.max(sz.touchMin, Math.min(CHIP_W, Math.floor((c.w - (n - 1) * sp[4]) / n)));
      opts.scenes.forEach((s, i) => {
        const b = new Button(scene, c.x + i * (w + sp[4]), c.y, {
          label: stageLabel(s), variant: 'secondary', width: w, height: sz.touchMin, theme: t,
          onTap: () => this.pick(s.id),
        }).setName(`calm-scene-${s.id}`);
        panel.add(b);
        this.chips.push({ id: s.id, button: b });
      });
    } else {
      const title = addText(scene, t, 'labelSmall', '', col.text).setPosition(c.x, c.y);
      fitText(title, sceneTitle(pack, this.picked), { w: c.w, h: title.height }, 1);
      panel.add(title);
    }

    const y = c.y + first + sp[6];
    const mid = y + sz.buttonH / 2;
    /** Hands `p` to the room; false (nothing, no tap sound) once a pick was made or the popup is closing. */
    const choose = (p: CalmPick): boolean => {
      if (this.done || this.modal.closing) return false;
      this.done = true;
      opts.onPick(p);
      return true;
    };
    this.replay = new Button(scene, c.x, y, {
      label: '다시 보기', variant: 'primary', width: REPLAY_W, theme: t, onTap: () => choose({ kind: 'replay', sceneId: this.picked }),
    }).setName('calm-replay');
    this.fast = new Button(scene, c.x + REPLAY_W + sp[5], mid - sz.secondaryH / 2, {
      label: '빨리 보기', variant: 'secondary', theme: t, onTap: () => choose({ kind: 'fast', sceneId: this.picked }),
    }).setName('calm-fast');
    this.skip = new Button(scene, c.x + REPLAY_W + sz.secondaryW + 2 * sp[5], mid - sz.secondaryH / 2, {
      label: '스킵하기', variant: 'secondary', theme: t, onTap: () => choose({ kind: 'skip' }),
    }).setName('calm-skip');
    const note = addText(scene, t, 'body', this.note, col.textDim, { wrapWidth: c.w }).setPosition(c.x, y + sz.buttonH + sp[5]);
    panel.add([this.replay, this.fast, this.skip, note]);
    this.paint();
  }

  /** Closes the popup (its exit motion, then onClose). Safe to call twice. */
  close(): void {
    this.modal.close();
  }

  /** What the care room publishes: every rect where it rests once the entrance is over. */
  view(): CalmChoiceView {
    const rest = this.modal.bounds(), dy = this.modal.panel.y - rest.y;
    const at = (b: Button): Rect => { const r = b.bounds(); return { ...r, y: r.y - dy }; };
    const live = !this.done && !this.modal.closing;
    const btn = (b: Button): BtnView => ({ rect: at(b), enabled: live && !b.disabled });
    const close = this.modal.closeButton;
    return {
      scenes: this.scenes.map(s => {
        const chip = this.chips.find(c => c.id === s.id);
        return { id: s.id, title: sceneTitle(this.pack, s.id), rect: chip ? at(chip.button) : null, selected: s.id === this.picked };
      }),
      picked: this.picked,
      replay: btn(this.replay), fast: btn(this.fast), skip: btn(this.skip),
      close: close ? btn(close) : null,
      note: this.note,
    };
  }

  /**
   * Picks the scene 다시 보기 and 빨리 보기 play; false when it changes nothing (the one picked already,
   * or a pick made or the popup closing): its chip then sounds no tap.
   */
  private pick(id: string): boolean {
    if (this.done || this.modal.closing || id === this.picked) return false;
    this.picked = id;
    this.paint();
    this.onChange();
    return true;
  }

  private paint(): void {
    for (const c of this.chips) c.button.setSelected(c.id === this.picked);
  }
}
