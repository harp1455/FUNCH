// The stat glyphs (docs/ui/ui-direction.md §3.6): solid one-colour marks for the six stats and for a
// skill board row that has no picture yet, painted from outlines in a 24 x 24 box and baked once.
import type * as Phaser from 'phaser';
import type { StatBlock } from '../core/types';
import { BAKE, bake } from './bake';
import { rgba } from './color';
import type { Theme } from './theme';

/** A glyph: a stat's, or the skill board's stand-in for an ultimate or a trait. */
export type Glyph = keyof StatBlock | 'ultimate' | 'trait';

/** Outlines in a 24 x 24 box: what is filled, and what is stroked 2.4 wide. */
const SHAPES: Record<Glyph, { fill?: string; line?: string }> = {
  hp: { fill: 'M12 21.4C5 16.1 1.8 12.3 1.8 8.1C1.8 4.9 4.2 2.6 7.1 2.6C9.1 2.6 11 3.7 12 5.5C13 3.7 14.9 2.6 16.9 2.6C19.8 2.6 22.2 4.9 22.2 8.1C22.2 12.3 19 16.1 12 21.4Z' },
  atk: { fill: 'M21.9 2.1L21.2 7.4L11.4 17.2L6.8 12.6L16.6 2.8ZM4.4 11.6L12.4 19.6L10.6 21.4L8 18.8L4.6 22.2L1.8 19.4L5.2 16L2.6 13.4Z' },
  def: { fill: 'M12 1.6L21 4.6V11.4C21 16.7 17.4 20.7 12 22.6C6.6 20.7 3 16.7 3 11.4V4.6ZM12 5V19C15.7 17.4 17.8 14.8 17.8 11.3V6.9Z' },
  spd: { fill: 'M14.8 1.2L4 13.6H10.6L8.4 22.8L20 9.8H13.2Z' },
  crit: { fill: 'M12 8.4L13.1 10.9L15.6 12L13.1 13.1L12 15.6L10.9 13.1L8.4 12L10.9 10.9Z', line: 'M12 4.8A7.2 7.2 0 1 0 12 19.2A7.2 7.2 0 1 0 12 4.8M12 1V6.2M12 17.8V23M1 12H6.2M17.8 12H23' },
  reflect: { fill: 'M10.2 1.6V11.2L2.4 6.4Z', line: 'M9 6.4H14.2A6.6 6.6 0 0 1 14.2 19.6H5' },
  ultimate: { fill: 'M2 6L7.2 10L12 2.6L16.8 10L22 6L20 17.4H4ZM4 19.2H20V21.6H4Z' },
  trait: { line: 'M4 12L12 4.4L20 12M4 19.6L12 12L20 19.6' },
};

/**
 * An image of `glyph` in `color`, `size` world px square and centred at (x, y); with `tile` it sits
 * on a dark rounded square that wide.
 * @example box.add(addGlyph(this, theme, 'hp', 44, 40, 28, theme.colors.flare, 52))
 */
export function addGlyph(scene: Phaser.Scene, theme: Theme, glyph: Glyph, x: number, y: number, size: number, color: string, tile = 0): Phaser.GameObjects.Image {
  const col = theme.colors, w = Math.max(size, tile);
  const key = bake(scene, `glyph-${glyph}-${size}-${tile}-${color}`, w, w, c => {
    if (tile) {
      c.beginPath();
      c.roundRect(0, 0, tile, tile, theme.radius);
      c.fillStyle = rgba(col.blue, 0.72);
      c.fill();
    }
    c.translate((w - size) / 2, (w - size) / 2);
    c.scale(size / 24, size / 24);
    const s = SHAPES[glyph];
    c.fillStyle = c.strokeStyle = color;
    c.lineWidth = 2.4;
    c.lineCap = c.lineJoin = 'round';
    if (s.fill) c.fill(new Path2D(s.fill), 'evenodd');
    if (s.line) c.stroke(new Path2D(s.line));
  });
  return scene.add.image(x, y, key).setScale(1 / BAKE);
}
