// The body an augment grows (spec 2026-12-22-battle-break §4, §9): a heavy, broad figure built of
// separate muscles, drawn close up round the part the augment works on, with that part lit. Painted
// on a 2D canvas once per augment; `aug_<id>` pictures take its place when they are loaded.
import { mix, rgba } from './color';
import { fill, glow, light, line, smooth, vgrad, type Ctx } from './paint';
import type { Pt } from './shapes';
import type { Theme } from './theme';

/** A part of the figure that can be lit. */
export type BodyPart = 'head' | 'neck' | 'trap' | 'chest' | 'shoulder' | 'arm' | 'forearm' | 'lat' | 'abs' | 'waist' | 'pelvis' | 'glute' | 'thigh' | 'knee' | 'calf' | 'spine';

/** What goes over the figure besides the lit muscles. */
type Extra = 'heart' | 'steam' | 'sweat' | 'mark';

/** One picture: the lit parts, the height the view is centred on (figure units, 0 top to 212 feet), and the extras. */
type BodyShot = { parts: readonly BodyPart[]; at: number; extra?: readonly Extra[] };

const SHOTS: Record<string, BodyShot> = {
  chest_up: { parts: ['chest'], at: 52 }, shoulder_up: { parts: ['shoulder'], at: 50 }, arm_up: { parts: ['arm', 'forearm'], at: 74 },
  back_up: { parts: ['lat', 'trap'], at: 54 }, neck_up: { parts: ['neck', 'trap'], at: 38 }, glute_up: { parts: ['glute', 'pelvis'], at: 104 },
  thigh_up: { parts: ['thigh'], at: 130 }, calf_up: { parts: ['calf'], at: 172 }, pelvis_up: { parts: ['pelvis', 'waist'], at: 100 },
  stride_up: { parts: ['thigh', 'knee', 'calf'], at: 152 }, abs_up: { parts: ['abs'], at: 74 }, waist_up: { parts: ['waist'], at: 76 },
  spine_up: { parts: ['spine', 'lat'], at: 66 }, breath_up: { parts: ['chest', 'abs'], at: 60 }, grit_up: { parts: ['head', 'neck'], at: 34 },
  sweat_up: { parts: [], at: 56, extra: ['sweat'] }, blood_up: { parts: ['arm', 'forearm'], at: 62, extra: ['heart'] },
  steam_up: { parts: ['trap', 'shoulder'], at: 40, extra: ['steam'] }, flush_up: { parts: ['head', 'neck', 'chest'], at: 42 },
  mark_up: { parts: [], at: 52, extra: ['mark'] }, fever_up: { parts: ['forearm', 'chest', 'abs'], at: 74, extra: ['steam'] },
  last_up: { parts: ['knee', 'thigh', 'calf'], at: 154 },
};

/** An augment the table above does not name is lit by its first tag. */
const BY_TAG: Record<string, BodyShot> = {
  upper: { parts: ['chest', 'shoulder'], at: 52 }, lower: { parts: ['thigh'], at: 132 }, core: { parts: ['abs', 'waist'], at: 74 },
  heat: { parts: ['chest'], at: 52, extra: ['steam'] },
};

/** Half the figure, from its middle line out (x is the distance from the middle); each part is mirrored. */
const HALF: Record<Exclude<BodyPart, 'head' | 'spine'>, readonly (readonly (readonly [number, number])[])[]> = {
  neck: [[[0.4, 23], [6.5, 21], [8.5, 30], [5, 35], [0.4, 37]]],
  trap: [[[8, 27], [12, 31], [25, 35.5], [20, 38], [8, 37], [6, 34]]],
  chest: [[[0.7, 40], [11, 38], [21, 39.5], [25.5, 45], [24, 53], [16, 59], [6, 59], [0.7, 55]]],
  shoulder: [[[24, 37], [32, 36.5], [38.5, 43], [39.5, 52], [35, 59], [29, 55], [26.5, 46]]],
  arm: [[[29.5, 57.5], [34.5, 60.5], [40.5, 55], [43.5, 66], [41.5, 79], [36, 83], [31.5, 76], [28.5, 66]]],
  forearm: [[[32, 80], [37, 84.5], [42.5, 80], [46, 91], [43.5, 107], [38, 111], [34.5, 98]], [[38, 112.5], [44, 109.5], [46.5, 118], [43, 126], [37.5, 122]]],
  lat: [[[26, 52], [29, 59], [28, 69], [22.5, 80], [21.5, 68], [22.5, 58]]],
  abs: [[[0.7, 61], [8.6, 60.8], [9, 68], [0.7, 68.6]], [[0.7, 70], [9, 69.6], [9, 77], [0.7, 77.8]], [[0.7, 79.2], [8.8, 78.6], [8.4, 87.5], [0.7, 91]]],
  waist: [[[10.4, 60.5], [18, 59.5], [20.5, 68], [20.5, 80], [22, 91], [16, 93], [10.2, 87], [10.4, 73]]],
  pelvis: [[[0.6, 92.5], [8.5, 89.5], [16, 94.5], [21, 97], [13, 107], [5, 113], [0.6, 114]]],
  glute: [[[22, 93], [27.5, 101], [30, 113], [27, 117], [23, 107], [21, 98.5]]],
  thigh: [[[2, 116], [8, 112], [14.5, 108], [19, 121], [18.5, 140], [14.5, 153], [9.5, 151], [4, 134]], [[16, 106.5], [22, 100.5], [26, 115], [29, 121], [28.5, 137], [23.5, 153], [17, 154], [20.5, 139], [20.5, 121]]],
  knee: [[[11, 155], [16.5, 153.5], [22.5, 155.5], [22, 164.5], [16.5, 168], [11.5, 164.5]]],
  calf: [[[10.5, 167.5], [15.5, 170], [16, 187], [13.5, 199], [9.5, 185]], [[17.5, 170], [23, 166.5], [26.5, 178], [24, 192], [19.5, 201], [16.5, 197], [18, 186]], [[13, 202], [20.5, 203], [27.5, 210], [26, 213.5], [12.5, 213.5]]],
};

/** The shot for augment `id` with `tags` (the table's, else its first known tag's, else the chest). */
export function bodyShot(id: string, tags: readonly string[]): BodyShot {
  return SHOTS[id] ?? BY_TAG[tags.find((t) => BY_TAG[t]) ?? 'upper'];
}

/**
 * Paints the augment's shot over `w` x `h`: the figure about 3.2 px a unit for a 456 px window, dark
 * iron-warm muscles, the lit ones burning.
 * @example paintBody(c, theme, 456, 212, bodyShot('chest_up', ['upper']))
 */
export function paintBody(c: Ctx, theme: Theme, w: number, h: number, shot: BodyShot): void {
  const col = theme.colors, k = (w / 456) * 3.1, cx = w / 2, top = h / 2 - shot.at * k;
  const P = (x: number, y: number): Pt => ({ x: cx + x * k, y: top + y * k });
  c.fillStyle = vgrad(c, 0, h, [[0, mix(col.bg, col.panelEdge, 0.42)], [1, mix(col.bg, col.accent, 0.2)]]);
  c.fillRect(0, 0, w, h);
  light(c, cx, h / 2, w * 0.52, [[0, rgba(col.accent, 0.42)], [1, rgba(col.accent, 0)]]);
  const lit = new Set(shot.parts), rim = mix(col.accent, col.gold, 0.5);
  const paint = (pts: Pt[], on: boolean): void => {
    const ys = pts.map((p) => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (on) {
      glow(c, col.accent, 7 * k, () => fill(c, pts, vgrad(c, y0, y1, [[0, '#FFE3A6'], [0.45, mix(col.accent, col.gold, 0.45)], [1, col.accent]])));
      line(c, pts, rgba('#FFF1D0', 0.75), 0.45 * k, true);
      return;
    }
    fill(c, pts, vgrad(c, y0, y1, [[0, mix(col.panelEdge, rim, 0.24)], [0.6, mix(col.bg, col.panelEdge, 0.78)], [1, mix(col.bg, col.panelEdge, 0.5)]]));
    line(c, pts, mix(col.bg, col.panelEdge, 0.25), 0.4 * k, true);
  };
  // The dark body under the muscles, so the seams between them read as shadow.
  const under = [[0, 20], [8, 22], [10, 30], [25, 35], [37, 38], [42, 52], [46, 70], [47, 92], [47, 122], [38, 124], [32, 96], [27, 72], [23, 88], [30, 108], [30, 136], [25, 158], [27, 178], [22, 200], [28, 212], [11, 212], [8, 180], [9, 152], [1.5, 118], [0, 116]] as const;
  for (const s of [1, -1]) fill(c, under.map(([x, y]) => P(x * s, y)), mix(col.bg, '#000000', 0.35));
  const order: (Exclude<BodyPart, 'head' | 'spine'>)[] = ['neck', 'trap', 'lat', 'waist', 'abs', 'pelvis', 'glute', 'thigh', 'knee', 'calf', 'forearm', 'arm', 'chest', 'shoulder'];
  const each = (part: Exclude<BodyPart, 'head' | 'spine'>, on: boolean): void => {
    for (const shape of HALF[part]) for (const s of [1, -1]) paint(smooth(shape.map(([x, y]) => P(x * s, y)), 6), on);
  };
  for (const part of order) if (!lit.has(part)) each(part, false);
  const head = smooth([P(0, 1), P(7, 4), P(8.4, 12), P(6.4, 20), P(3, 25), P(-3, 25), P(-6.4, 20), P(-8.4, 12), P(-7, 4)], 6);
  paint(head, lit.has('head'));
  for (const part of order) if (lit.has(part)) each(part, true);
  if (lit.has('spine')) {
    glow(c, col.accent, 7 * k, () => {
      for (let y = 34; y < 92; y += 6) fill(c, [P(0, y), P(2.6, y + 2.6), P(0, y + 5.4), P(-2.6, y + 2.6)], '#FFD98F');
    });
  }
  for (const e of shot.extra ?? []) paintExtra(c, theme, e, P, k);
  // The window's edges fall into the dark, so a figure cut by it does not end in a line.
  c.fillStyle = vgrad(c, 0, h, [[0, rgba(col.bg, 0.55)], [0.2, rgba(col.bg, 0)], [0.72, rgba(col.bg, 0)], [1, rgba(col.panel, 0.95)]]);
  c.fillRect(0, 0, w, h);
}

/** What an augment of 열기 puts over the figure: the heart, rising steam, sweat, the brand. */
function paintExtra(c: Ctx, theme: Theme, e: Extra, P: (x: number, y: number) => Pt, k: number): void {
  const col = theme.colors;
  if (e === 'heart') {
    const o = P(5, 49);
    light(c, o.x, o.y, 22 * k, [[0, rgba(col.accent, 0.95)], [0.4, rgba(col.accent, 0.4)], [1, rgba(col.accent, 0)]]);
    glow(c, col.gold, 6 * k, () => fill(c, [P(5, 43.5), P(10, 48.5), P(5, 55.5), P(0, 48.5)], '#FFE3A6'));
    for (const s of [1, -1]) line(c, smooth([P(5, 49), P(16 * s, 43), P(31 * s, 47), P(36 * s, 66), P(38 * s, 88)], 8, false), rgba(col.gold, 0.8), 0.9 * k);
  } else if (e === 'steam') {
    for (const [x, y, l] of [[-30, 34, 26], [-14, 28, 34], [12, 28, 36], [31, 34, 28], [22, 30, 20], [-23, 31, 18]] as const) {
      glow(c, '#FFFFFF', 3 * k, () => line(c, smooth([P(x, y), P(x + 3, y - l * 0.3), P(x - 2.5, y - l * 0.62), P(x + 1.5, y - l)], 8, false), 'rgba(255,240,220,0.5)', 1.3 * k));
    }
  } else if (e === 'sweat') {
    for (const [x, y, r] of [[-15, 46, 2.2], [9, 50, 1.8], [18, 43, 1.5], [-6, 66, 1.8], [5, 74, 1.5], [-31, 47, 2], [33, 52, 1.7], [-3, 33, 1.5], [3, 86, 1.8], [-19, 56, 1.3], [14, 64, 1.4]] as const) {
      glow(c, col.gold, 3 * k, () => fill(c, smooth([P(x, y - r * 2), P(x + r, y), P(x, y + r), P(x - r, y)], 6), '#FFEBC4'));
    }
  } else {
    // The brand on the left breast: the association's diamond with its two bars.
    const ink = '#FFE3A6';
    light(c, P(12, 48).x, P(12, 48).y, 20 * k, [[0, rgba(col.accent, 0.85)], [1, rgba(col.accent, 0)]]);
    glow(c, col.gold, 5 * k, () => {
      line(c, [P(12, 40), P(19, 48), P(12, 56), P(5, 48)], ink, 1.3 * k, true);
      fill(c, [P(12, 44.5), P(15, 48), P(12, 51.5), P(9, 48)], ink);
      for (const y of [59, 62]) line(c, [P(8, y), P(16, y)], ink, 0.9 * k);
    });
  }
}
