// The first-view reward panel (통합 할 일 5; critique 22): when a 결속 장면 ends and its play gave
// something (core/bondView.ts bondReward: a first view's gains, or a 과열 진정), a small panel over
// the last frame says what: the scene's title, 처음 본 보상 with the gains, 과열 진정 with the calm,
// and the next goal on the progress just made. It comes in (rewardReveal), holds for motion
// bondReward and goes on by itself; a tap after skipGuard goes on at once. It never blocks: the
// story screen goes back or on (StoryScene finish) when it is done.
import * as Phaser from 'phaser';
import { BOND_TEXT, type BondReward } from '../core/bondView';
import { hexToInt } from '../ui/color';
import { SAFE, viewArea, type Rect } from '../ui/layout';
import { Panel } from '../ui/Panel';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';

/** The panel's width (world px); it is centred on the safe area. */
const BOX_W = 720;
/** The row labels' column (처음 본 보상, 과열 진정): the values start this far in. */
const LABEL_W = 200;

/** What the story screen publishes while the panel shows (window.game.state.story.reward). */
export type BondRewardView = BondReward & {
  /** The panel's world rect at rest. */
  rect: Rect;
};

/** The reward panel over the story's last frame. */
export class BondRewardPanel {
  private readonly reward: BondReward;
  private readonly rect: Rect;
  private readonly box: Phaser.GameObjects.Container;
  private readonly zone: Phaser.GameObjects.Zone;
  private readonly onDone: () => void;
  private readonly fit: () => void;
  private tappable = false;
  private over = false;

  /**
   * Shows `reward` at `depth` over the scene, then calls `onDone` once: after motion rewardReveal
   * plus bondReward, or at a tap once skipGuard has passed.
   * @example this.reward = new BondRewardPanel(this, theme, reward, DEPTH.reward, () => this.goOn(next));
   */
  constructor(scene: Phaser.Scene, theme: Theme, reward: BondReward, depth: number, onDone: () => void) {
    const t = theme, col = t.colors, sp = t.space, m = t.motion;
    this.reward = reward;
    this.onDone = onDone;
    const line = (k: keyof Theme['text']): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    const row = line('labelSmall') + sp[3];
    const rows = reward.gains.length + (reward.calm === null ? 0 : 1);
    const h = sp[6] + line('subheading') + sp[5] + rows * row + sp[4] + sp[4] + line('body') + sp[6];
    this.rect = { x: Math.round((SAFE.w - BOX_W) / 2), y: Math.round((SAFE.h - h) / 2), w: BOX_W, h };

    // The last frame dims a little under the panel; the zone takes every tap meant for the story.
    const scrim = scene.add.graphics();
    this.zone = scene.add.zone(0, 0, 1, 1).setOrigin(0).setInteractive();
    this.fit = (): void => {
      const v = viewArea(scene);
      scrim.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha / 2).fillRect(v.x, v.y, v.w, v.h);
      this.zone.setPosition(v.x, v.y).setSize(v.w, v.h);
    };
    this.fit();
    scene.scale.on('resize', this.fit);
    scene.events.once('shutdown', () => scene.scale.off('resize', this.fit));
    this.zone.on('pointerdown', () => { if (this.tappable) this.done(); });

    const panel = new Panel(scene, this.rect.x, this.rect.y, BOX_W, h, { variant: 'default', theme: t });
    const c = panel.content();
    const title = addText(scene, t, 'subheading', '', col.paper).setPosition(c.x, c.y);
    fitText(title, reward.title, { w: c.w, h: title.height }, 1);
    panel.add(title);
    let y = c.y + line('subheading') + sp[5];
    const addRow = (label: string | null, value: string, color: string): void => {
      if (label !== null) panel.add(addText(scene, t, 'caption', label, col.textDim).setOrigin(0, 0.5).setPosition(c.x, y + line('labelSmall') / 2));
      const v = addText(scene, t, 'labelSmall', '', color).setOrigin(0, 0.5).setPosition(c.x + LABEL_W, y + line('labelSmall') / 2);
      fitText(v, value, { w: c.w - LABEL_W, h: v.height }, 1);
      panel.add(v);
      y += row;
    };
    reward.gains.forEach((g, i) => addRow(i === 0 ? BOND_TEXT.gains : null, g, col.accent2));
    if (reward.calm !== null) addRow(BOND_TEXT.calm, reward.calm, col.gold);
    y += sp[4];
    const rule = scene.add.graphics().fillStyle(hexToInt(col.text), t.shape.frameLineAlpha).fillRect(c.x, y - sp[4] / 2, c.w, 1);
    const next = addText(scene, t, 'body', '', col.text).setPosition(c.x, y + sp[4] / 2);
    fitText(next, reward.next, { w: c.w, h: next.height }, 1);
    panel.add([rule, next]);

    this.box = scene.add.container(0, 0, [scrim, this.zone, panel]).setDepth(depth);
    scene.add.existing(this.box);
    // In: the scrim fades, the panel rises a little and settles (rewardReveal).
    scrim.setAlpha(0);
    panel.setAlpha(0).setY(this.rect.y + sp[5]);
    scene.tweens.add({ targets: scrim, alpha: 1, duration: m.panelIn.ms, ease: m.panelIn.ease });
    scene.tweens.add({ targets: panel, alpha: 1, y: this.rect.y, duration: m.rewardReveal.ms, ease: m.rewardReveal.ease });
    // The timers set their own flags: a delayed call may fire before the scene clock has moved.
    scene.time.delayedCall(m.skipGuard.ms, () => { this.tappable = true; });
    scene.time.delayedCall(m.rewardReveal.ms + m.bondReward.ms, () => this.done());
  }

  /** True once it has gone on (by itself or at a tap). */
  get finished(): boolean {
    return this.over;
  }

  /** What the story screen publishes. */
  view(): BondRewardView {
    return { ...this.reward, gains: [...this.reward.gains], rect: { ...this.rect } };
  }

  /** Goes on, once; the panel stays under the screen wipe that follows. */
  private done(): void {
    if (this.over) return;
    this.over = true;
    this.zone.disableInteractive();
    this.onDone();
  }
}
