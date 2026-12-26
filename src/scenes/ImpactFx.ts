import * as Phaser from 'phaser';
import type { BattleTuning } from '../core/tuning';
import type { AttackType, Element } from '../core/types';
import { hexToInt } from '../ui/color';
import { noise } from '../ui/paint';
import type { Theme } from '../ui/theme';
import { impactAtlas, type Stamp } from './impactArt';

type Hit = AttackType | Element | 'block' | 'perfect' | 'finish';
type Aid = 'heal' | 'guard' | 'charge';
type Image = Phaser.GameObjects.Image;
const { ADD, NORMAL } = Phaser.BlendModes;

/** A single sprite track. Distance is in world pixels. Gravity is drop at the end of its life. */
class Track {
  age = 0;
  life = 0;
  delay = 0;
  x = 0; y = 0; dx = 0; dy = 0;
  width = 0; height = 0; endW = 0; endH = 0;
  alpha = 1; angle = 0; spin = 0; drop = 0;
  constructor(readonly image: Image) {}

  play(stamp: Stamp, color: string, mode: number, life: number, x: number, y: number,
    width: number, height: number, angle: number, alpha: number): this {
    this.age = this.delay = this.dx = this.dy = this.spin = this.drop = 0;
    this.life = Math.max(1, life);
    this.x = x; this.y = y;
    this.width = this.endW = width;
    this.height = this.endH = height;
    this.angle = angle;
    this.alpha = alpha;
    this.image.setFrame(stamp).setBlendMode(mode).setTint(hexToInt(color));
    this.draw(0);
    return this;
  }

  from(delay: number): this {
    this.delay = delay;
    if (delay > 0) this.image.setVisible(false);
    return this;
  }

  to(w: number, h: number, dx = 0, dy = 0, spin = 0, drop = 0): void {
    this.endW = w; this.endH = h;
    this.dx = dx; this.dy = dy; this.spin = spin; this.drop = drop;
  }

  draw(delta: number): void {
    this.age += delta;
    const t = (this.age - this.delay) / this.life;
    if (t < 0) return;
    if (t >= 1) {
      this.image.setVisible(false);
      this.life = 0;
      return;
    }
    // Ballistic fragments retain more lateral velocity than the rapidly opening light fronts.
    const motion = 1 - (1 - t) ** (this.drop ? 2 : 3);
    this.image.setVisible(true).setPosition(this.x + motion * this.dx, this.y + motion * this.dy + t * t * this.drop)
      .setDisplaySize(this.width + motion * (this.endW - this.width), this.height + motion * (this.endH - this.height))
      .setAngle(this.angle + this.spin * motion).setAlpha(this.alpha * (1 - t * t) ** 2);
  }
}

/** Reusable tracks, grouped by depth. A long particle tail cannot evict a fresh hit. */
class Tracks {
  private readonly slots: Track[] = [];
  private next = 0;

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Container, atlas: string, count: number) {
    for (let i = 0; i < count; i++) {
      const img = scene.add.image(0, 0, atlas, 'glint').setVisible(false);
      layer.add(img);
      this.slots.push(new Track(img));
    }
  }

  take(): Track {
    return this.slots[this.next++ % this.slots.length];
  }

  tick(delta: number): void {
    for (const slot of this.slots) if (slot.life) slot.draw(delta);
  }
}

/** Directional contact animation. All tracks use the battle clock and live behind damage numbers. */
export class ImpactFx {
  private readonly ink: Tracks;
  private readonly light: Tracks;
  private readonly debris: Tracks;
  private readonly rand = noise(913);
  private serial = 0;
  private stop = 0;

  constructor(scene: Phaser.Scene, layer: Phaser.GameObjects.Container, private readonly theme: Theme, private readonly k: BattleTuning) {
    const atlas = impactAtlas(scene);
    this.ink = new Tracks(scene, layer, atlas, 48);
    this.light = new Tracks(scene, layer, atlas, 64);
    this.debris = new Tracks(scene, layer, atlas, 96);
  }

  /** Light continues to propagate during hit-stop. Fragments hang, then fall as the target recoils. */
  tick(delta: number): void {
    this.ink.tick(delta);
    this.light.tick(delta);
    this.debris.tick(Math.max(0, delta - this.stop));
    this.stop = Math.max(0, this.stop - delta);
  }

  /** Suspend only the ballistic layer, in normal-speed milliseconds. */
  freeze(ms: number): void {
    this.stop = ms;
  }

  /** A drawn-out smear following the leading edge of the actor's lunge. */
  drive(x: number, y: number, dir: number, color: string, power: boolean): void {
    const span = power ? 650 : 390, m = this.theme.motion, angle = dir === 1 ? -6 : 186;
    this.light.take().play('wake', color, ADD, m.strike.ms + m.hitStop.ms, x, y, span * 0.32, 245, angle, 0.67)
      .to(span, 154, dir * this.k.lungePx);
  }

  /** A single blow. Combo hits alternate their cutting angle, with a separate final release. */
  hit(kind: Hit, x: number, y: number, size: number, color: string, dir: number, heavy: boolean, index: number, fracture: boolean, ultimate?: string): void {
    const { colors: c, motion: m } = this.theme;
    const block = kind === 'perfect' || kind === 'block';
    const axis = dir > 0 ? 0 : 180;
    const tilt = (index % 2 ? 1 : -1) * (17 + (this.serial++ * 7) % 15);
    const d = m.slash.ms, s = size * (heavy ? 1.19 : 1);
    const hue = block ? c.ice : color;
    const a = kind === 'rush' ? tilt : axis - 7;
    const power = heavy || kind === 'perfect' || kind === 'finish';
    this.ink.take().play('glint', c.ink, NORMAL, d * 1.45, x, y, s * 1.52, s * 1.22, 0, 0.86).to(s * 1.9, s * 1.5);
    const field = ultimate === 'doyun_ult' || ultimate === 'giseok_ult';
    if (block) {
      // The red attack becomes an outward-facing, mint parry. The reflected flare leaves to the right.
      const h = s * (power ? 1.15 : 1.02);
      this.ink.take().play('shield', c.accent2, NORMAL, d * 1.65, x - s * 0.08, y, s * 0.76, h, -9, 0.9).to(s, h * 1.08);
      this.light.take().play('shield', hue, ADD, d * 1.36, x - s * 0.08, y, s * 0.72, h, -9, 1).to(s, h * 1.08);
      if (power) {
        this.light.take().play('pulse', c.ice, ADD, d * 1.58, x + s * 0.07, y, s * 0.14, s * 0.55, -8, 1)
          .to(s * 0.68, h * 1.35, s * 0.19, 0, 12);
        this.light.take().play('streak', c.ice, ADD, d, x, y, s * 0.46, 100, -16, 1)
          .to(s * 1.4, 5, s * 0.96, -s * 0.27);
      }
    } else if (field) {
      // Area finishers span adjacent targets. Leave room for the wave or implosion
      // in release() instead of layering a second set of opposing hooks over it.
      this.light.take().play('star', hue, ADD, d, x, y, s * 0.6, s * 0.42, 0, 1).to(s * 0.25, s * 0.25);
    } else if (kind === 'grip') {
      // Two opposing hooks collapse to a narrow point.
      for (const sign of [-1, 1]) {
        this.light.take().play('crescent', hue, ADD, d * 1.25, x, y + sign * s * 0.24, s * 1.45, s, sign > 0 ? 146 : -34, 1)
          .to(s * 0.48, s, 0, -sign * s * 0.24, 105);
      }
      this.light.take().play('pulse', hue, ADD, d, x, y, s * 1.44, s, -22, 0.92).to(s * 0.12, s * 0.12, 0, 0, 50);
    } else if (kind === 'rush' || kind === 'claw') {
      const cut = kind === 'rush' ? 'crescent' : 'claw';
      const angle = cut === 'claw' ? 15 : tilt + 16;
      const dx = cut === 'claw' ? -0.15 : 0.39 * dir, dy = cut === 'claw' ? 0.4 : dx * Math.tan(tilt * Math.PI / 180);
      this.ink.take().play(cut, hue, NORMAL, d, x, y, s * 1.6, s * 1.28, angle, 1).to(s * 1.84, s, s * dx, s * dy);
      this.light.take().play(cut, c.paper, ADD, d * 0.73, x, y, s * 1.12, s * 0.82, angle, 1).to(s * 2, s * 0.75, s * dx, s * dy);
    } else if (kind === 'fire') {
      this.ink.take().play('flame', c.shock, NORMAL, d * 1.55, x, y, s * 0.5, s * 0.48, tilt, 1).to(s * 1.3, s * 1.3, 0, -s * 0.16, 38);
      this.light.take().play('flame', c.gold, ADD, d * 1.35, x, y, s * 0.28, s * 0.36, -tilt, 1).to(s, s, 0, -s * 0.12, -23);
    } else {
      this.light.take().play('blast', hue, ADD, d, x, y, s * 0.69, s * 0.56, tilt, 0.87).to(s * 1.85, s * 1.5, dir * s * 0.1);
      this.light.take().play('pulse', hue, ADD, d * 1.18, x, y, s * 0.24, s * 0.6, 17, 0.86).to(s * 0.76, s * 1.62, dir * s * 0.16);
    }

    if (ultimate && !block) this.release(ultimate, x, y, s, hue);
    if (fracture) {
      this.ink.take().play('fault', c.ink, NORMAL, m.breakSlam.ms * 1.5, x, y, s, s, 18, 1).to(s * 1.68, s * 1.5);
      this.light.take().play('fault', c.shock, ADD, m.breakSlam.ms * 1.26, x + 3, y, s, s, 18, 1).to(s * 1.68, s * 1.5);
    }
    if (power && !block && !field) {
      this.light.take().play('pulse', hue, ADD, d * 1.48, x, y, s * 0.4, s * 0.28, tilt, 0.9).to(s * 1.8, s * 1.22, 0, 0, 45);
      if (kind === 'finish') {
        for (const angle of [37, 162]) this.light.take().play('crescent', c.gold, ADD, d * 1.32, x, y, s, s, angle, 1)
          .to(s * 2.2, s * 1.66, 0, 0, 12);
      }
    }
    this.light.take().play('glint', hue, ADD, d, x, y, s, s * 0.72, a, power ? 0.65 : 0.83).to(s * 1.36, s * 0.47);
    this.light.take().play('star', c.paper, ADD, m.damagePunch.ms, x, y, s * 0.94, s * 0.62, a, 1).to(s * 1.8, s * 0.04);
    if (power && !block && kind !== 'grip') {
      const length = s * (ultimate ? 2.25 : 1.62);
      this.light.take().play('streak', hue, ADD, d * 1.16, x - s * 0.4, y + s * 0.04, length, 128, -6, 0.93)
        .to(length * 1.3, 16, s * 0.32, -s * 0.03);
    }
    this.scatter(x, y, s, block ? 1 : dir, hue, fracture, power);
  }

  // Individual finishers use the same small set of mattes. New skills still get their type's
  // normal contact plus the common high-speed release.
  private release(id: string, x: number, y: number, s: number, hue: string): void {
    const { colors: c, motion: m } = this.theme, d = m.slash.ms;
    if (id === 'taeho_ult') {
      this.light.take().play('shield', hue, ADD, d * 1.3, x - s * 0.4, y, s * 0.7, s, 12, 1)
        .to(s, s * 1.4, s * 0.72);
    } else if (id === 'doyun_ult') {
      for (const side of [-1, 1]) {
        this.light.take().play('crescent', c.ice, ADD, d * 1.68, x, y + s * 0.33, s * 1.2, s, side * 52, 1)
          .to(s * 1.53, s * 1.1, s * side * 0.12, -s * 0.79, -side * 94);
      }
    } else if (id === 'mujin_ult') {
      for (const side of [-1, 1]) this.light.take().play('claw', hue, ADD, d * 1.32, x, y - s * 0.12, s * 0.65, s, side * 38 - 16, 1)
        .to(s * 0.88, s * 1.46, -side * s * 0.14, s * 0.26);
      this.light.take().play('pulse', hue, ADD, d * 1.7, x, y + s * 0.36, s * 0.39, s * 0.15, -12, 1)
        .to(s * 0.97, s * 1.55, 0, -s * 0.5, 42);
      this.light.take().play('wake', c.ice, ADD, d * 1.32, x, y + s * 0.24, s * 0.43, s, -86, 0.86)
        .to(s * 1.63, s * 0.55, 0, -s * 0.62, 26);
    } else if (id === 'giseok_ult') {
      this.ink.take().play('glint', c.ink, NORMAL, d * 1.4, x, y, s * 2, s * 2, 0, 1).to(s * 0.3, s * 0.3);
      for (const offset of [-0.52, -0.27, 0.28]) {
        this.light.take().play('pulse', offset > 0 ? c.paper : hue, ADD, d * 1.35,
          x, y + s * offset, s * (1.36 + offset), s * 0.28, -6, 1)
          .to(s * 0.32, s * 0.03, 0, -s * offset);
      }
      this.light.take().play('streak', c.paper, ADD, d, x, y - s * 0.35, s * 1.56, s * 0.7, 92, 1)
        .to(s * 0.15, s * 0.32, 0, s * 0.35);
      this.light.take().play('pulse', hue, ADD, d * 1.4, x, y, s * 0.35, s * 0.08, -6, 1)
        .from(m.hitStop.ms).to(s * 1.7, s * 0.37);
      this.light.take().play('blast', hue, ADD, d, x, y, s * 0.3, s * 0.4, 10, 1).from(m.hitStop.ms).to(s * 1.64, s * 0.53);
    } else {
      this.light.take().play('wake', hue, ADD, d, x - s * 0.62, y, s * 2.35, s * 0.88, -8, 0.88)
        .to(s * 2.8, s * 0.31, s * 0.85, -s * 0.12);
      this.light.take().play('blast', c.paper, ADD, d, x, y, s * 0.42, s * 0.42, 6, 0.77).to(s * 1.42, s * 1.19);
    }
  }

  private scatter(x: number, y: number, s: number, dir: number, color: string, fracture: boolean, power: boolean): void {
    const r = this.rand, k = this.k, c = this.theme.colors;
    const reach = k.particleSpeed * k.particleLifeMs / 1000 * (power ? 1.45 : 1);
    for (let i = 0; i < k.particleCount; i++) {
      const shard = fracture && i % 3 !== 1;
      const angle = i * 2.4 + r() * 0.52;
      const vx = dir * (Math.cos(angle) + 0.35), vy = (Math.sin(angle) - 0.27) * 0.78;
      const dist = reach * (0.45 + r() * 0.76), start = s * (0.1 + r() * 0.16);
      const size = shard ? 49 + r() * 58 : 46 + r() * 136;
      const tint = shard ? (i % 2 ? c.ink : c.shock) : i % 3 ? color : c.paper;
      this.debris.take().play(shard ? 'shard' : 'streak', tint, shard ? NORMAL : ADD, k.particleLifeMs * (0.52 + r() * 0.48),
        x + vx * start, y + vy * start, size, shard ? size * 0.86 : 41 + r() * 62, Math.atan2(vy, vx) * 180 / Math.PI, 1)
        .to(shard ? size * 0.52 : 9, shard ? size * 0.42 : 21, vx * dist, vy * dist, shard ? vx * 205 : vx * 13, shard ? s * 0.63 : s * 0.12);
    }
  }

  /** Recovery rises from below. A guard forms in front. Enemy charge pulls light inward. */
  aid(kind: Aid, x: number, y: number, s: number, dir: number): void {
    const { colors: c, motion: m } = this.theme, d = m.wordHold.ms;
    const hue = kind === 'charge' ? c.shock : c.ice;
    if (kind === 'guard') {
      this.light.take().play('shield', hue, ADD, d, x, y, s * 0.25, s * 0.52, dir > 0 ? 0 : 180, 0.95)
        .to(s, s * 1.2, dir * s * 0.14);
      return;
    }
    const heal = kind === 'heal';
    this.light.take().play('pulse', hue, ADD, d, x, y + (heal ? s * 0.36 : 0), s, s * (heal ? 0.24 : 0.78), 0, 1)
      .to(heal ? s * 1.15 : 0, heal ? s * 0.31 : 0, 0, heal ? -s * 0.66 : 0);
    for (let i = 0; i < 8; i++) {
      const dx = Math.cos(i * 2.4) * s * 0.39, dy = heal ? s * 0.25 : Math.sin(i * 2.4) * s * 0.42;
      this.light.take().play(heal ? 'star' : 'streak', hue, ADD, d * 0.75, x + dx, y + dy, heal ? 42 : 156, 60, heal ? 0 : i * 137.5 + 180, 1)
        .from(i * m.staggerTight.ms).to(6, 8, heal ? 0 : -dx, heal ? -s * (0.43 + this.rand() * 0.36) : -dy);
    }
  }
}
