// The augment description popup shared by the run screens (docs/ui/ui-direction.md §3.7 "탭하면
// 설명 팝업", §3.8 "탭하면 설명", §3.9 보유 증강 보기): one row per augment — its crest in the
// rarity colour, the name, the description and the stat changes in verdigris.
import type * as Phaser from 'phaser';
import { modsLine } from '../core/labels';
import type { AugmentDef } from '../core/types';
import { SAFE } from '../ui/layout';
import { drawCrest } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { rarityColor } from './AllyCard';

/** The popup's width: eight grid columns (§3.1), centred. */
const POPUP_W = 1176;

/**
 * Opens a popup listing `augs` (an empty list says there are none yet). `onClose` runs once it
 * has closed.
 * @example this.modal = openAugmentInfo(this, theme, '보유 증강', owned.map(id => pack.augments[id]), () => { this.modal = null; });
 */
export function openAugmentInfo(scene: Phaser.Scene, theme: Theme, title: string, augs: readonly AugmentDef[], onClose: () => void): Modal {
  const t = theme, col = t.colors, sp = t.space;
  const line = (k: 'labelSmall' | 'caption' | 'numberSmall' | 'subheading' | 'body'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
  const crest = sp[7];
  const rowH = Math.max(crest, line('labelSmall') + sp[1] + line('caption') + sp[1] + line('numberSmall')) + sp[5];
  const head = 2 * sp[6] + line('subheading') + sp[5];
  const h = head + Math.max(1, augs.length) * rowH;
  const modal = new Modal(scene, { x: (SAFE.w - POPUP_W) / 2, y: Math.round((SAFE.h - h) / 2), w: POPUP_W, h }, { title, theme: t, onClose });
  const b = modal.contentRect();
  const g = scene.add.graphics();
  modal.panel.add(g);
  if (augs.length === 0) {
    modal.panel.add(addText(scene, t, 'body', '아직 얻은 증강이 없습니다', col.textDim).setPosition(b.x, b.y));
    return modal;
  }
  augs.forEach((a, i) => {
    const y = b.y + i * rowH, x = b.x + crest + sp[5];
    drawCrest(g, t, b.x, y, crest, rarityColor(t, a.rarity));
    const name = addText(scene, t, 'labelSmall', a.name, col.text).setPosition(x, y);
    const text = addText(scene, t, 'caption', a.text, col.textDim).setPosition(x, name.y + name.height + sp[1]);
    const mods = addText(scene, t, 'numberSmall', modsLine(a), col.accent2).setPosition(x, text.y + text.height + sp[1]);
    modal.panel.add([name, text, mods]);
  });
  return modal;
}
