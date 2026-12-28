// LearnCall: the band that says what a 강화 (or a level) has just taught (spec 2026-12-22-battle-
// break §5, §9). A night-colour slab sweeps across the view, its mark lights, and it names the
// skill or trait and says what it does; it leaves by itself, or at a tap.
import * as Phaser from 'phaser';
import type { LearnView } from '../core/growth';
import type { ContentPack } from '../core/types';
import { drawTypeMark, typeColor } from '../ui/battleMarks';
import { hexToInt } from '../ui/color';
import { vecs } from '../ui/draw';
import { SAFE, viewArea } from '../ui/layout';
import { drawIcon } from '../ui/marks';
import { slantOffset } from '../ui/shapes';
import { skillIcon } from '../ui/skillIcons';
import { addGlyph } from '../ui/statIcons';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { closeOnBack } from './backRoute';
import { setInMotion } from './uiBounds';

/** The slab's height and the side of the mark's tile (world px). */
const BAND_H = 260, MARK = 168;

/** Above popups (1000), under the screen wipe (2000). */
const DEPTH = 1500;

/**
 * A learned thing's mark centred at (x, y): its illustrated icon, else the attack type of a skill, a
 * shield or a cross for one without, the climbing marks for a trait.
 */
function addLearnMark(scene: Phaser.Scene, theme: Theme, l: Pick<LearnView, 'kind' | 'id'>, pack: ContentPack, x: number, y: number, color: string): Phaser.GameObjects.GameObject {
  const icon = skillIcon(scene, l.id), s = l.kind === 'skill' ? pack.skills[l.id] : null;
  if (icon) return scene.add.image(x, y, icon).setDisplaySize(MARK - 20, MARK - 20);
  if (!s) return addGlyph(scene, theme, 'trait', x, y, 84, color);
  const g = scene.add.graphics();
  if (s.type) drawTypeMark(g, s.type, x, y, 84, color);
  else drawIcon(g, theme, s.kind === 'heal' ? 'cross' : 'shield', x, y, 76, color);
  return g;
}

/** The colour a learned thing is shown in. */
export function learnColor(theme: Theme, l: Pick<LearnView, 'kind' | 'id'>, pack: ContentPack): string {
  const type = l.kind === 'skill' ? pack.skills[l.id]?.type : undefined;
  return type ? typeColor(theme, type) : theme.colors.gold;
}

/**
 * Plays the band for each of `learns` in turn (each stays motion learnHold), then `done`.
 * @example callLearned(this, theme, pack, '강태호', newlyLearned('taeho', before, after, pack, tuning), () => this.publish())
 */
export function callLearned(scene: Phaser.Scene, theme: Theme, pack: ContentPack, who: string, learns: readonly LearnView[], done: () => void): void {
  const [l, ...rest] = learns;
  if (!l) return done();
  const t = theme, col = t.colors, sp = t.space, m = t.motion, v = viewArea(scene), hue = learnColor(t, l, pack);
  const y = SAFE.y + SAFE.h / 2, lean = slantOffset(BAND_H, t.shape.slantDeg), g = scene.add.graphics(), night = hexToInt(col.bg);
  g.fillStyle(night, 0.94).fillPoints(vecs([{ x: v.x - 2 * lean, y: -BAND_H / 2 }, { x: v.x + v.w + 2 * lean, y: -BAND_H / 2 }, { x: v.x + v.w + lean, y: BAND_H / 2 }, { x: v.x - 3 * lean, y: BAND_H / 2 }]), true);
  g.fillStyle(hexToInt(hue)).fillRect(v.x - 2 * lean, -BAND_H / 2, v.w + 4 * lean, 4).fillRect(v.x - 2 * lean, BAND_H / 2 - 4, v.w + 4 * lean, 4);
  const x0 = SAFE.x + 420;
  const tile = (o: Phaser.GameObjects.Graphics, cy: number, size: number): void => { o.lineStyle(4, hexToInt(hue)).strokeRoundedRect(x0 - size / 2, cy - size / 2, size, size, t.radius * 2); };
  g.fillStyle(hexToInt(col.panel)).fillRoundedRect(x0 - MARK / 2, -MARK / 2, MARK, MARK, t.radius * 2);
  tile(g, 0, MARK);
  const mark = addLearnMark(scene, t, l, pack, x0, 0, hue), tx = x0 + MARK / 2 + sp[7];
  const eyebrow = addText(scene, t, 'label', `${who} · 새 ${l.kind === 'skill' ? '스킬' : '특성'}을 배웠다`, hue).setOrigin(0, 0.5).setPosition(tx, -72);
  const name = addText(scene, t, 'heading', l.name, col.text).setOrigin(0, 0.5).setPosition(tx, -10);
  const text = addText(scene, t, 'body', l.text, col.textDim, { wrapWidth: SAFE.x + SAFE.w - 72 - tx }).setOrigin(0, 0).setPosition(tx, 34);
  const band = scene.add.container(0, y, [g, mark, eyebrow, name, text]).setDepth(DEPTH);
  const zone = scene.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setDepth(DEPTH - 1).setInteractive();
  const spark = scene.add.graphics().setDepth(DEPTH + 1).setBlendMode(Phaser.BlendModes.ADD);
  const flash = { k: 0 };
  setInMotion(band, true);
  let gone = false, settled = false;
  const leave = (): void => {
    if (gone) return;
    gone = true;
    setInMotion(band, true);
    scene.tweens.add({ targets: band, x: v.w + 3 * lean, duration: m.sceneWipe.ms, ease: m.sceneWipe.ease, onComplete: () => {
      [band, zone, spark].forEach(o => o.destroy());
      callLearned(scene, theme, pack, who, rest, done);
    } });
  };
  // The back button does what a tap does: nothing while the band comes in, then it goes on.
  closeOnBack(zone, () => { if (settled) leave(); });
  band.setX(-v.w - 3 * lean);
  scene.tweens.add({ targets: band, x: 0, duration: m.sceneWipe.ms, ease: m.sceneWipe.ease, onComplete: () => {
    setInMotion(band, false);
    settled = true;
    zone.on('pointerup', leave);
    scene.time.delayedCall(m.learnHold.ms, leave);
    // The mark lights: a ring opening out from it.
    scene.tweens.add({ targets: flash, k: 1, duration: m.panelIn.ms * 2, ease: 'Cubic.easeOut', onUpdate: () => {
      spark.clear().setAlpha(1 - flash.k);
      tile(spark, y, MARK * (1 + 0.6 * flash.k));
    } });
  } });
}
