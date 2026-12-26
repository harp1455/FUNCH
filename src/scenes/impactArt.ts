// White mattes for the battle compositor. Paint once, including the soft edges. All light
// and pigment layers then share one atlas, including the much smaller ballistic debris.
import type * as Phaser from 'phaser';
import { bake } from '../ui/bake';
import { rgba } from '../ui/color';
import { glow, light, noise, type Ctx } from '../ui/paint';

const white = '#FFFFFF';
const w = (a: number) => rgba(white, a);
const cell = 384;
const tau = Math.PI * 2;

function brush(c: Ctx, path: string, alpha = 1): void {
  c.fillStyle = w(alpha);
  c.fill(new Path2D(path));
}

// A thin outer lip and a broken, dry inner edge. The caller turns the two halves independently.
function crescent(c: Ctx): void {
  glow(c, white, 7, () => brush(c, 'M-174 59 Q-98 -49 179 -51 Q-43 -34 -131 32 L-85 2 Q-130 24 -174 59'));
  brush(c, 'M-155 58 Q-45 -30 123 -38 Q-29 -23 -155 58 M-127 44 Q-54 -1 22 -17 L-14 -6 L-4 -11 Z');
  brush(c, 'M-164 29 Q-26 -70 143 -58 Q-26 -65 -164 29 M-64 -16 L55 -50 L5 -33 Z', 0.65);
  const rand = noise(24);
  for (let i = 0; i < 44; i++) {
    const x = rand() * 265 - 145, y = (x - 146) ** 2 * 0.001 - 47 + (rand() - 0.5) * 65;
    c.save();
    c.translate(x, y);
    c.rotate((x - 146) * 0.002);
    c.scale(0.2 + rand(), 0.2 + rand());
    brush(c, 'M-12 1 L6 -2 L14 -2 L2 2 Z', 0.75);
    c.restore();
  }
}

function pulse(c: Ctx): void {
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 184);
  for (const [r, a] of [[0, 0], [0.6, 0.05], [0.83, 0.36], [0.87, 0.95], [0.89, 0.14], [1, 0]]) g.addColorStop(r, w(a));
  c.fillStyle = g;
  c.fillRect(-184, -184, 368, 368);
  for (let i = 0; i < 3; i++) {
    c.rotate(2.1);
    brush(c, 'M-154 -26 C-143 -138 -22 -192 71 -143 Q-44 -182 -119 -86 L-96 -124 Q-147 -79 -154 -26');
    brush(c, 'M-174 -18 Q-162 -129 -50 -168 Q-159 -126 -174 -18');
  }
}

function blast(c: Ctx): void {
  const rand = noise(812);
  for (let i = 0; i < 31; i++) {
    c.save();
    c.rotate((i + rand()) * tau / 31);
    c.scale(i % 4 ? 0.18 + rand() * 0.57 : 0.79 + rand() * 0.2, i % 3 ? 0.2 + rand() * 0.5 : 1);
    brush(c, 'M0 -23 L66 -5 L50 -13 L178 1 L81 3 L107 8 L41 8 L0 24 Z');
    c.restore();
  }
  light(c, 0, 0, 141, [[0, white], [0.24, w(0.92)], [0.52, w(0.32)], [1, w(0)]]);
}

function claw(c: Ctx): void {
  for (let i = -1; i <= 1; i++) {
    c.save();
    c.translate(i * 49, i * 9);
    c.rotate(i * 0.08);
    c.scale(1, i ? 0.81 : 1);
    glow(c, white, 6, () => brush(c, 'M55 -164 C-1 -90 -29 28 -40 166 L-46 62 L-42 75 L-28 -46 L-31 -19 Q3 -110 55 -164'));
    brush(c, 'M-48 77 L-42 -23 L-25 -80 L-36 -25 Z M-20 12 L-11 -62 L3 -80 Z');
    c.restore();
  }
}

function flame(c: Ctx): void {
  glow(c, white, 11, () => {
    for (let i = 0; i < 6; i++) {
      c.rotate(tau / 6);
      brush(c, 'M-48 -12 Q-100 -53 -52 -112 L-53 -84 Q-27 -105 -41 -165 C10 -129 -29 -91 15 -77 L7 -104 Q72 -56 20 4 L-9 17 Q32 -43 -29 -76 Q-13 -42 -48 -12');
      brush(c, 'M-72 -129 Q-68 -158 -85 -162 Q-58 -158 -72 -129');
    }
  });
}

function shield(c: Ctx): void {
  // A curved plate seen obliquely. The contact is on its outward-facing edge.
  const g = c.createLinearGradient(-128, 0, 72, 0);
  for (const [r, a] of [[0, 0], [0.6, 0.09], [0.9, 0.47], [1, 0.94]]) g.addColorStop(r, w(a));
  c.fillStyle = g;
  c.fill(new Path2D('M-127 -169 C128 -165 128 165 -127 169 Z'));
  glow(c, white, 9, () => brush(c, 'M-102 -168 C137 -149 137 149 -102 168 C104 133 104 -133 -102 -168'));
  brush(c, 'M-4 -158 C139 -108 139 108 -4 158 C129 106 129 -106 -4 -158 M-72 153 Q159 21 -9 -122 Q142 19 -72 153');
  for (let i = -2; i <= 2; i++) {
    c.save();
    c.translate(32 - i * i * 11, i * 48);
    c.rotate(i * 0.34);
    brush(c, 'M-37 -22 L0 -2 L-37 21 L-10 -2 Z', 0.69);
    c.restore();
  }
}

function fault(c: Ctx): void {
  const rand = noise(106);
  for (let i = 0; i < 7; i++) {
    c.rotate(0.63 + rand() * 0.52);
    c.save();
    c.scale(0.62 + 0.38 * rand(), rand() > 0.5 ? -1 : 1);
    brush(c, 'M0 -8 L47 5 L82 -23 L97 -13 L175 -24 L94 -8 L84 -15 L49 12 Z M45 6 L74 39 L113 41 L72 43 Z');
    c.restore();
  }
}

function wake(c: Ctx): void {
  const rand = noise(2703);
  for (let i = 0; i < 90; i++) {
    c.save();
    const y = (rand() - 0.5) * 336;
    c.translate(178 - rand() * 134, y);
    c.rotate(y * 0.00085);
    c.scale(rand() * 0.66 + 0.29, i % 6 ? 0.24 : 1.12);
    brush(c, 'M-220 0 L-22 -3 L0 0 L-48 2 Z', rand() * 0.86 + 0.12);
    c.restore();
  }
}

const art = {
  crescent, pulse, blast, claw, shield, fault, flame, wake,
  glint(c: Ctx) {
    light(c, 0, 0, 184, [[0, white], [0.085, white], [0.28, w(0.55)], [0.59, w(0.14)], [1, w(0)]]);
  },
  streak(c: Ctx) {
    const g = c.createLinearGradient(-187, 0, 187, 0);
    for (const [r, a] of [[0, 0], [0.64, 0.34], [0.94, 1], [1, 0]]) g.addColorStop(r, w(a));
    c.fillStyle = g;
    c.fill(new Path2D('M-187 -7 L122 -19 L187 -1 L134 19 L-187 8 Z'));
    brush(c, 'M-158 32 L101 23 L128 26 Z M-111 -28 L163 -23 L113 -20 Z', 0.65);
  },
  shard(c: Ctx) {
    brush(c, 'M-134 42 L27 -94 L142 -28 L20 96 Z');
    c.globalCompositeOperation = 'destination-out';
    brush(c, 'M-108 38 L22 -69 L119 -21 L17 89 Z', 0.34);
    brush(c, 'M-99 30 L66 48 L118 12 L20 105 Z', 0.85);
  },
  star(c: Ctx) {
    glow(c, white, 16, () => brush(c, 'M0 -171 Q9 -12 142 0 Q9 11 0 171 Q-8 11 -142 0 Q-8 -12 0 -171'));
  },
};

/** Texture names for white mattes that can be lit from different angles. */
export type Stamp = keyof typeof art;

/** The battle's shared atlas. One upload, no new canvases or paths during an action. */
export function impactAtlas(scene: Phaser.Scene): string {
  const key = bake(scene, 'impact-ink', 4 * cell, 3 * cell, c => {
    Object.values(art).forEach((paint, i) => {
      c.save();
      c.translate(cell * (i % 4 + 0.5), cell * (Math.floor(i / 4) + 0.5));
      paint(c);
      c.restore();
    });
  }, 1);
  const tex = scene.textures.get(key);
  if (!tex.has('pulse')) Object.keys(art).forEach((name, i) => tex.add(name, 0, i % 4 * cell, Math.floor(i / 4) * cell, cell, cell));
  return key;
}
