import { describe, expect, it, vi } from 'vitest';
import type * as Phaser from 'phaser';
import { defaultTuning } from '../../../src/core/tuning';
import { loadTheme } from '../../../src/ui/theme';
import { ImpactFx } from '../../../src/scenes/ImpactFx';

vi.mock('phaser', () => ({ BlendModes: { ADD: 1, NORMAL: 0 } }));
vi.mock('../../../src/scenes/impactArt', () => ({ impactAtlas: () => 'atlas' }));

// Only the sprite sinks are doubles. Exercise the real pool, dispatch, delays and ballistic clock.
function setup() {
  const images: ReturnType<typeof image>[] = [];
  function image() {
    return {
      visible: false, frame: '', x: 0, y: 0, alpha: 0, width: 0, height: 0, angle: 0,
      setFrame(k: string) { this.frame = k; return this; },
      setVisible(v: boolean) { this.visible = v; return this; },
      setPosition(x: number, y: number) { this.x = x; this.y = y; return this; },
      setDisplaySize(w: number, h: number) { this.width = w; this.height = h; return this; },
      setAngle(a: number) { this.angle = a; return this; },
      setAlpha(a: number) { this.alpha = a; return this; },
      setTint() { return this; },
      setBlendMode() { return this; },
    };
  }
  const scene = { add: { image: vi.fn(image) } };
  const layer = { add: (i: ReturnType<typeof image>) => images.push(i) };
  const fx = new ImpactFx(scene as unknown as Phaser.Scene, layer as unknown as Phaser.GameObjects.Container, loadTheme(), defaultTuning.battle);
  const live = () => images.filter(i => i.visible);
  const frames = () => live().map(i => i.frame);
  scene.add.image.mockClear();
  return { fx, live, frames, create: scene.add.image };
}

describe('battle impact tracks', () => {
  it('animates light while hit-stop suspends debris, then clears both layers', () => {
    const { fx, live } = setup();
    fx.hit('strike', 500, 450, 340, '#FFFFFF', 1, false, 0, false);
    const streak = live().find(i => i.frame === 'streak')!;
    const ring = live().find(i => i.frame === 'pulse')!;
    const x = streak.x, w = ring.width;
    fx.freeze(70);
    fx.tick(70);
    expect(streak.x).toBe(x);
    expect(ring.width).toBeGreaterThan(w);
    fx.tick(16);
    expect(streak.x).not.toBe(x);
    fx.tick(1000);
    expect(live()).toHaveLength(0);
  });

  it('distinguishes a parry from a break, without borrowing an attack mark', () => {
    const { fx, frames, live } = setup();
    fx.hit('perfect', 300, 460, 330, '#FFFFFF', -1, false, 0, false);
    expect(frames()).toContain('shield');
    expect(frames()).not.toContain('blast');
    fx.tick(1000);
    fx.hit('rush', 1400, 450, 380, '#FFFFFF', 1, true, 2, true);
    expect(frames()).toEqual(expect.arrayContaining(['fault', 'shard', 'crescent']));
    expect(frames()).not.toContain('shield');
    const shard = live().find(i => i.frame === 'shard')!;
    const start = shard.y;
    fx.freeze(80);
    fx.tick(80);
    expect(shard.y).toBe(start);
    fx.tick(16);
    expect(shard.y).not.toBe(start);
  });

  it('reuses all sprites over five targets, delayed aid and overlapping finishers', () => {
    const { fx, live, create } = setup();
    expect(live()).toHaveLength(0);
    for (const kind of ['charge', 'heal', 'guard'] as const) {
      for (let i = 0; i < 5; i++) fx.aid(kind, 110 + i * 228, 500, 200, 1);
      fx.tick(48);
    }
    for (const id of ['taeho', 'ijun', 'doyun', 'mujin', 'giseok']) {
      for (let i = 0; i < 3; i++) fx.hit('grip', 1300 + i * 240, 480, 250, '#FFFFFF', 1, true, i, false, id + '_ult');
      fx.tick(32);
      expect(live().every(i => [i.x, i.y, i.width, i.height, i.alpha, i.angle].every(Number.isFinite))).toBe(true);
    }
    expect(create).not.toHaveBeenCalled();
    fx.tick(2000);
    expect(live()).toHaveLength(0);
  });
});
