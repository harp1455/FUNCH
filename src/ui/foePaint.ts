// The enemies, drawn (spec 2026-12-22-battle-break §9): each a figure of its own on a 2D canvas,
// facing left toward the party — iron that has come alive around the 염 inside it, a lump of 염, and
// 무진 in his rampage. They stand in until art keyed `enemy_<id>` is loaded (UnitFigure picks that
// first). Drawn in a 100 x 100 box standing on y = 100; the caller scales the context. Pure canvas.
import { crack, fill, fur, glow, light, line, noise, smooth, vgrad, within, type Ctx } from './paint';
import type { Pt } from './shapes';

/** The 염's colours: the white-hot core, the flame, the ember, and the soot round it. */
const HOT = { core: '#FFF1C4', flame: '#FFB03B', ember: '#F2572B', deep: '#A32318', soot: '#1A1210' };
/** Iron: from the lit edge to the shade. */
const IRON = { rim: '#C9C2B4', light: '#77736C', mid: '#4B4844', dark: '#2C2A29', deep: '#171616' };

const P = (x: number, y: number): Pt => ({ x, y });
const poly = (cx: number, cy: number, r: number, n: number, turn = 0, squash = 1): Pt[] =>
  Array.from({ length: n }, (_, i) => P(cx + r * squash * Math.cos(turn + (i * 2 * Math.PI) / n), cy + r * Math.sin(turn + (i * 2 * Math.PI) / n)));
const move = (pts: readonly Pt[], dx: number, dy: number): Pt[] => pts.map((p) => P(p.x + dx, p.y + dy));
const box = (x: number, y: number, w: number, h: number): Pt[] => [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)];

/** A burning slanted eye: `w` long from (x, y), its inner corner lower by `drop`. */
function eye(c: Ctx, x: number, y: number, w: number, h: number, drop: number): void {
  const pts = [P(x, y), P(x + w, y + drop), P(x + w * 0.72, y + drop + h * 0.72), P(x + w * 0.18, y + h)];
  glow(c, HOT.ember, 5, () => fill(c, pts, HOT.flame));
  fill(c, [P(x + w * 0.2, y + h * 0.28), P(x + w * 0.82, y + drop * 0.9 + h * 0.2), P(x + w * 0.62, y + drop + h * 0.45), P(x + w * 0.28, y + h * 0.7)], HOT.core);
}

/** A jagged molten mouth between two edges. */
function maw(c: Ctx, top: readonly Pt[], bottom: readonly Pt[]): void {
  const pts = [...top, ...[...bottom].reverse()];
  glow(c, HOT.ember, 6, () => fill(c, pts, vgrad(c, top[0].y - 3, bottom[0].y + 4, [[0, HOT.deep], [0.45, HOT.ember], [1, HOT.flame]])));
}

/** Rises of heat off a hot thing: thin tapering flames. */
function licks(c: Ctx, spots: readonly (readonly [number, number, number, number])[], alpha = 0.9): void {
  c.save();
  c.globalAlpha *= alpha;
  for (const [x, y, w, h] of spots) {
    const f = (k: number): Pt[] => smooth([P(x - w * k, y), P(x - w * 0.5 * k, y - h * 0.45 * k), P(x + w * 0.25 * k, y - h * k), P(x + w * 0.45 * k, y - h * 0.4 * k), P(x + w * k, y)], 6);
    glow(c, HOT.ember, 4, () => fill(c, f(1), HOT.ember));
    fill(c, f(0.6), HOT.flame);
  }
  c.restore();
}

/** 폭주 덤벨: a hex dumbbell standing on its edge, its near face split open. */
function dumbbell(c: Ctx): void {
  licks(c, [[70, 34, 5, 17], [79, 38, 4, 12], [60, 30, 4, 13]]);
  // The far head and the knurled handle.
  const far = poly(80, 63, 25, 6, Math.PI / 6, 0.62);
  fill(c, move(far, 6, 2), IRON.deep);
  fill(c, far, vgrad(c, 38, 88, [[0, IRON.mid], [1, IRON.deep]]));
  line(c, far, IRON.deep, 1.2, true);
  const bar = [P(48, 55), P(78, 57), P(78, 70), P(48, 71)];
  fill(c, bar, vgrad(c, 55, 71, [[0, IRON.rim], [0.35, IRON.light], [1, IRON.deep]]));
  within(c, bar, () => { for (let x = 46; x < 84; x += 2.6) { line(c, [P(x, 54), P(x + 5, 72)], IRON.dark, 0.5); line(c, [P(x + 5, 54), P(x, 72)], IRON.dark, 0.5); } });
  // The near head: its thickness, then the face.
  const face = poly(37, 61, 36, 6, Math.PI / 6 + 0.06, 0.93), back = move(face, 13, -2);
  fill(c, [face[5], back[5], back[0], back[1], face[1], face[0]], vgrad(c, 28, 96, [[0, IRON.light], [0.5, IRON.dark], [1, IRON.deep]]));
  line(c, [face[5], back[5], back[0], back[1], face[1]], IRON.deep, 1);
  line(c, [face[0], back[0]], IRON.deep, 1);
  fill(c, face, vgrad(c, 26, 96, [[0, IRON.light], [0.5, IRON.mid], [1, IRON.dark]]));
  within(c, face, () => light(c, 30, 74, 36, [[0, 'rgba(242,87,43,0.55)'], [1, 'rgba(242,87,43,0)']]));
  const inner = poly(37, 61, 29, 6, Math.PI / 6 + 0.06, 0.93);
  line(c, inner, IRON.deep, 1.6, true);
  line(c, move(inner, -0.7, 0.9), IRON.light, 0.6, true);
  // The weight, stamped on the brow.
  c.save();
  c.translate(37, 41.5);
  c.rotate(0.05);
  c.fillStyle = IRON.deep;
  c.font = "900 9px 'Big Shoulders', sans-serif";
  c.textAlign = 'center';
  c.fillText('40KG', 0.5, 3.6);
  c.fillStyle = IRON.rim;
  c.fillText('40KG', 0, 3);
  c.restore();
  // Brows, eyes, the split.
  fill(c, [P(15, 46), P(32, 53), P(31, 57), P(15, 52)], IRON.deep);
  fill(c, [P(58, 46), P(42, 53), P(43, 57), P(58, 52)], IRON.deep);
  eye(c, 17, 52, 13, 6, 4);
  c.save();
  c.translate(74, 0);
  c.scale(-1, 1);
  eye(c, 17, 52, 13, 6, 4);
  c.restore();
  maw(c, [P(14, 68), P(20, 71), P(24, 67), P(30, 72), P(36, 68), P(42, 72), P(48, 67), P(53, 71), P(59, 67)],
    [P(17, 74), P(22, 82), P(27, 77), P(33, 86), P(38, 79), P(44, 85), P(49, 77), P(53, 81), P(57, 73)]);
  crack(c, P(56, 48), P(66, 34), 4, 1.6, 0.9, HOT.ember, HOT.core, 4);
  crack(c, P(14, 66), P(5, 56), 3, 1.4, 0.8, HOT.ember, HOT.core, 9);
  line(c, [face[3], face[4], face[5]], IRON.rim, 1.3);
  // Its feet: two stubs of dripping iron.
  fill(c, smooth([P(18, 92), P(28, 90), P(33, 100), P(12, 100)], 6), IRON.dark);
  fill(c, smooth([P(44, 91), P(56, 91), P(62, 100), P(40, 100)], 6), IRON.dark);
}

/** 폭주 러닝머신: reared up on its frame, the belt running out like a tongue. */
function treadmill(c: Ctx): void {
  licks(c, [[84, 78, 5, 16], [92, 84, 4, 12]]);
  // The deck, lifted at the back, and its running belt.
  const deck = [P(4, 92), P(12, 82), P(96, 66), P(98, 80), P(18, 100), P(4, 100)];
  fill(c, deck, vgrad(c, 66, 100, [[0, IRON.light], [0.4, IRON.dark], [1, IRON.deep]]));
  const belt = [P(9, 89), P(16, 82.5), P(92, 68), P(93, 76), P(20, 94), P(9, 95)];
  fill(c, belt, HOT.soot);
  within(c, belt, () => {
    for (let i = 0; i < 9; i++) {
      const x = 8 + i * 10.5;
      glow(c, HOT.ember, 4, () => fill(c, [P(x, 98), P(x + 5, 98), P(x + 10, 62), P(x + 5, 62)], i % 2 ? HOT.deep : HOT.ember));
    }
  });
  line(c, [deck[0], deck[1], deck[2]], IRON.rim, 1);
  line(c, deck, IRON.deep, 1.4, true);
  // The two uprights, bent forward like a neck.
  const post = (dx: number, shade: string): void => {
    const p = smooth([P(74 + dx, 80), P(80 + dx, 58), P(70 + dx, 36), P(54 + dx, 22)], 10, false);
    line(c, p, IRON.deep, 9);
    line(c, p, shade, 6.4);
    line(c, move(p, -1.6, -0.8), IRON.rim, 1);
  };
  post(10, IRON.dark);
  post(0, IRON.mid);
  // The far handrail, an arm drawn back; the near one reaching, with a hooked grip.
  line(c, smooth([P(74, 40), P(88, 44), P(95, 56)], 8, false), IRON.deep, 6);
  line(c, smooth([P(74, 40), P(88, 44), P(95, 56)], 8, false), IRON.dark, 4);
  const arm = smooth([P(68, 42), P(48, 52), P(30, 50), P(16, 60)], 10, false);
  line(c, arm, IRON.deep, 8.4);
  line(c, arm, IRON.mid, 6);
  line(c, move(arm, 0, -1.7), IRON.rim, 1);
  line(c, smooth([P(34, 50.5), P(26, 52), P(16, 60)], 8, false), '#3B1D18', 7);
  for (const [x, y] of [[13, 57], [17, 62], [21, 63]] as const) fill(c, [P(x, y), P(x + 4, y + 1), P(x - 4, y + 11)], IRON.rim);
  // The console: a head with a cracked screen.
  c.save();
  c.translate(48, 22);
  c.rotate(-0.16);
  const head = [P(-26, -13), P(18, -17), P(27, -6), P(25, 12), P(-16, 17), P(-29, 6)];
  fill(c, move(head, 3, 2), IRON.deep);
  fill(c, head, vgrad(c, -17, 17, [[0, IRON.light], [0.5, IRON.mid], [1, IRON.dark]]));
  const screen = [P(-22, -9), P(14, -12), P(21, -4), P(19, 8), P(-13, 12), P(-24, 4)];
  fill(c, screen, HOT.soot);
  within(c, screen, () => {
    light(c, -4, 2, 26, [[0, 'rgba(242,87,43,0.5)'], [1, 'rgba(242,87,43,0)']]);
    for (let y = -12; y < 13; y += 2) line(c, [P(-26, y), P(24, y - 1.5)], 'rgba(0,0,0,0.35)', 0.6);
  });
  eye(c, -18, -5, 12, 5.5, 3.5);
  c.save();
  c.translate(8, 0);
  c.scale(-1, 1);
  eye(c, -9, -6, 11, 5.5, 3.5);
  c.restore();
  maw(c, [P(-15, 5), P(-10, 7), P(-6, 4), P(-1, 7), P(4, 3.5), P(9, 6), P(13, 3)], [P(-13, 8), P(-9, 10.5), P(-5, 7.5), P(0, 11), P(5, 7), P(9, 9.5), P(12, 5.5)]);
  line(c, [P(-26, -13), P(18, -17), P(27, -6)], IRON.rim, 1.2);
  line(c, head, IRON.deep, 1.2, true);
  crack(c, P(14, -12), P(6, -2), 4, 1.4, 0.7, HOT.ember, HOT.core, 5);
  c.restore();
}

/** 스미스 머신: the rack is its bones, the loaded bar its arms, molten plates its body. */
function smith(c: Ctx): void {
  licks(c, [[36, 20, 5, 15], [50, 15, 7, 19], [63, 20, 5, 14]]);
  const post = (x: number, w: number, top: number, shade: [string, string]): void => {
    const p = box(x, top, w, 100 - top);
    fill(c, p, vgrad(c, top, 100, [[0, shade[0]], [1, shade[1]]]));
    for (let y = top + 6; y < 96; y += 6) { c.fillStyle = IRON.deep; c.fillRect(x + w * 0.35, y, w * 0.3, 2.6); }
    line(c, [P(x + 0.5, top), P(x + 0.5, 100)], IRON.rim, 0.8);
    line(c, p, IRON.deep, 1, true);
  };
  // The far frame.
  post(26, 4, 10, [IRON.mid, IRON.deep]);
  post(72, 4, 10, [IRON.mid, IRON.deep]);
  // The body: a slumped mass of plates fused by heat.
  const body = smooth([P(50, 18), P(66, 26), P(76, 44), P(72, 66), P(78, 88), P(66, 97), P(50, 92), P(34, 97), P(22, 88), P(28, 66), P(24, 44), P(34, 26)], 10);
  fill(c, body, vgrad(c, 18, 97, [[0, '#4A3F39'], [0.5, '#2B2321'], [1, '#141010']]));
  within(c, body, () => {
    light(c, 50, 60, 34, [[0, 'rgba(255,176,59,0.75)'], [0.4, 'rgba(242,87,43,0.55)'], [1, 'rgba(242,87,43,0)']]);
    for (const [x, y, r] of [[30, 74, 15], [70, 76, 15], [34, 44, 12], [67, 42, 12], [50, 86, 13]] as const) {
      fill(c, poly(x, y, r, 24), vgrad(c, y - r, y + r, [[0, IRON.mid], [1, IRON.deep]]));
      line(c, poly(x, y, r, 24), IRON.deep, 1.4, true);
      line(c, poly(x, y, r * 0.72, 24), IRON.light, 0.6, true);
      fill(c, poly(x, y, r * 0.2, 16), IRON.deep);
    }
  });
  // The molten chest.
  const core = [P(50, 47), P(59, 54), P(57, 66), P(50, 72), P(43, 66), P(41, 54)];
  glow(c, HOT.ember, 12, () => fill(c, core, HOT.ember));
  fill(c, poly(50, 59, 8.5, 6, 0, 0.9), HOT.flame);
  fill(c, poly(50, 59, 4.6, 6, 0, 0.9), HOT.core);
  for (const [a, b, s] of [[P(43, 52), P(31, 34), 1], [P(57, 52), P(70, 32), 2], [P(44, 67), P(35, 88), 3], [P(56, 67), P(66, 90), 4]] as const) crack(c, a, b, 5, 2.2, 1.1, HOT.ember, HOT.core, s);
  // The head: a collar of small plates with burning eyes.
  fill(c, [P(35, 31), P(39, 17), P(50, 11), P(61, 17), P(65, 31), P(57, 40), P(43, 40)], vgrad(c, 11, 40, [[0, IRON.light], [0.6, IRON.dark], [1, IRON.deep]]));
  line(c, [P(35, 31), P(39, 17), P(50, 11), P(61, 17), P(65, 31)], IRON.rim, 1);
  fill(c, [P(38, 23), P(49, 27), P(49, 30), P(38, 27)], IRON.deep);
  fill(c, [P(62, 23), P(51, 27), P(51, 30), P(62, 27)], IRON.deep);
  eye(c, 39, 26, 9, 4.4, 2.6);
  c.save();
  c.translate(100, 0);
  c.scale(-1, 1);
  eye(c, 39, 26, 9, 4.4, 2.6);
  c.restore();
  maw(c, [P(43, 34), P(46, 35.5), P(48, 33.5), P(50, 36), P(52, 33.5), P(54, 35.5), P(57, 34)], [P(44, 36), P(46, 39), P(48, 36.5), P(50, 39.5), P(52, 36.5), P(54, 39), P(56, 36)]);
  // The near frame and its beams.
  post(10, 6, 4, [IRON.light, IRON.dark]);
  post(84, 6, 4, [IRON.light, IRON.dark]);
  const beam = (y: number, h: number): void => {
    const p = box(8, y, 84, h);
    fill(c, p, vgrad(c, y, y + h, [[0, IRON.rim], [0.25, IRON.light], [1, IRON.dark]]));
    line(c, p, IRON.deep, 1, true);
  };
  beam(2, 6);
  // The loaded bar across its shoulders, gripped by iron fists.
  const bar = box(-6, 44, 112, 3.4);
  fill(c, bar, vgrad(c, 44, 47.4, [[0, '#EEE8DC'], [0.5, IRON.light], [1, IRON.dark]]));
  for (const [x, w, r] of [[-4, 4, 21], [1, 3.4, 17], [101, 4, 21], [96, 3.4, 17]] as const) {
    const pl = box(x - w / 2, 45.7 - r, w, 2 * r);
    fill(c, pl, vgrad(c, 45.7 - r, 45.7 + r, [[0, '#8C3A2B'], [0.4, '#5A231B'], [1, '#221010']]));
    line(c, pl, IRON.deep, 1, true);
    line(c, [P(x - w / 2 + 0.5, 46 - r), P(x - w / 2 + 0.5, 45 + r)], '#D98A6A', 0.6);
  }
  for (const x of [22, 78]) {
    const s = x < 50 ? 1 : -1;
    line(c, smooth([P(x + 12 * s, 38), P(x + 3 * s, 33), P(x - 1 * s, 42)], 8, false), IRON.deep, 9);
    line(c, smooth([P(x + 12 * s, 38), P(x + 3 * s, 33), P(x - 1 * s, 42)], 8, false), '#463C37', 6.6);
    fill(c, [P(x - 6, 41), P(x + 5, 41), P(x + 6, 50), P(x - 6, 50)], IRON.dark);
    for (let i = 0; i < 4; i++) fill(c, box(x - 5.6 + i * 2.8, 42, 2.2, 7.4), IRON.mid);
    line(c, [P(x - 6, 41), P(x + 5, 41)], IRON.rim, 0.8);
  }
}

/** 염 덩어리: a crouching flame with a hollow face. */
function heatLump(c: Ctx): void {
  const flame = (k: number, dy: number): Pt[] => smooth([
    P(50, 8 + dy), P(58, 26), P(70, 20 + dy), P(72, 38), P(86, 38 + dy), P(84, 58), P(94, 72), P(86, 92), P(66, 99), P(34, 99), P(14, 92), P(7, 72),
    P(16, 58), P(13, 42 + dy), P(28, 42), P(28, 24 + dy), P(41, 30),
  ].map((p) => P(50 + (p.x - 50) * k, 99 + (p.y - 99) * k)), 8);
  light(c, 50, 62, 62, [[0, 'rgba(242,87,43,0.5)'], [1, 'rgba(242,87,43,0)']]);
  glow(c, HOT.ember, 9, () => fill(c, flame(1, 0), vgrad(c, 5, 99, [[0, '#7A1C16'], [0.45, HOT.deep], [1, '#3A0F0D']])));
  fill(c, flame(0.86, 4), vgrad(c, 18, 99, [[0, HOT.ember], [0.6, '#D8431F'], [1, HOT.deep]]));
  fill(c, flame(0.68, 8), vgrad(c, 34, 99, [[0, HOT.flame], [0.7, '#F4752A'], [1, HOT.ember]]));
  fill(c, flame(0.44, 6), vgrad(c, 55, 99, [[0, HOT.core], [1, HOT.flame]]));
  // The hollow face: two slashed eyes and a wide torn mouth.
  const soot = '#2A0C0A';
  fill(c, [P(24, 56), P(44, 65), P(43, 72), P(30, 69)], soot);
  fill(c, [P(75, 55), P(56, 65), P(57, 72), P(70, 68)], soot);
  fill(c, poly(37, 67.4, 2.2, 10), HOT.core);
  fill(c, poly(63, 67, 2.2, 10), HOT.core);
  fill(c, [P(27, 79), P(34, 82), P(39, 78), P(45, 83), P(51, 79), P(57, 83), P(63, 78), P(68, 81), P(74, 77), P(69, 88), P(63, 86), P(57, 92), P(50, 87), P(44, 92), P(38, 87), P(32, 88)], soot);
  // Stubby arms and thrown sparks.
  for (const s of [1, -1]) {
    const x = (v: number): number => 50 + (v - 50) * s;
    const arm = smooth([P(x(16), 70), P(x(3), 74), P(x(-2), 86), P(x(6), 96), P(x(15), 88), P(x(22), 84)], 8);
    glow(c, HOT.ember, 5, () => fill(c, arm, HOT.deep));
    fill(c, arm.map((p) => P(x(9) + (p.x - x(9)) * 0.62, 82 + (p.y - 82) * 0.62)), HOT.ember);
  }
  const rnd = noise(11);
  for (let i = 0; i < 16; i++) {
    const x = 8 + rnd() * 84, y = 2 + rnd() * 40, r = 0.5 + rnd() * 1.3;
    glow(c, HOT.ember, 4, () => fill(c, poly(x, y, r, 4), HOT.flame));
  }
}

/** 폭주한 무진: the wolf, hunched to spring, 염 burning along his marks. */
function mujinRampage(c: Ctx): void {
  const coat = { rim: '#8FA0C2', light: '#4B5878', mid: '#2E3650', dark: '#1B2033', deep: '#0E101B' };
  light(c, 50, 46, 58, [[0, 'rgba(242,87,43,0.34)'], [1, 'rgba(242,87,43,0)']]);
  // The tail, lashing up behind him.
  const tail = smooth([P(78, 66), P(90, 62), P(97, 48), P(94, 30), P(101, 22), P(104, 40), P(101, 60), P(90, 76), P(78, 78)], 10);
  fill(c, fur(tail, 4, 3.4, 0.4, 3), coat.dark);
  fill(c, fur(tail.map((p) => P(93 + (p.x - 93) * 0.6, 52 + (p.y - 52) * 0.72)), 2.4, 3, 0.4, 5), coat.mid);
  // The far arm, back, and the far leg.
  const farArm = smooth([P(70, 34), P(84, 42), P(88, 58), P(82, 70), P(74, 68), P(77, 56), P(66, 48)], 8);
  fill(c, fur(farArm, 2.6, 3.6, 0.5, 8), coat.dark);
  const farLeg = smooth([P(66, 62), P(82, 68), P(84, 82), P(78, 90), P(86, 99), P(66, 99), P(66, 86), P(60, 74)], 8);
  fill(c, fur(farLeg, 2.4, 3.6, 0.5, 9), coat.dark);
  // The torso: a great hunched back tapering to the hips.
  const torso = smooth([P(34, 24), P(48, 15), P(64, 16), P(77, 27), P(80, 44), P(74, 60), P(70, 72), P(54, 74), P(46, 62), P(36, 52), P(28, 38)], 10);
  fill(c, fur(torso, 3.6, 3.4, 0.5, 12), vgrad(c, 14, 74, [[0, coat.light], [0.45, coat.mid], [1, coat.dark]]));
  // The chest and stomach: bare planes of muscle under the coat.
  const chest = smooth([P(34, 36), P(45, 33), P(57, 38), P(58, 50), P(47, 55), P(36, 50)], 8);
  fill(c, chest, vgrad(c, 33, 55, [[0, '#6A7694'], [1, '#3A4462']]));
  line(c, smooth([P(46, 34), P(46, 44), P(48, 54)], 6, false), coat.dark, 1);
  line(c, smooth([P(35, 48), P(41, 52), P(48, 51), P(57, 48)], 6, false), coat.dark, 1);
  for (const [y, w] of [[58, 13], [63, 12], [68, 10]] as const) line(c, smooth([P(58 - w / 2, y), P(58, y + 1.6), P(58 + w / 2, y)], 6, false), coat.dark, 0.9);
  // Torn trousers and the near leg, planted.
  const leg = smooth([P(50, 68), P(68, 68), P(68, 80), P(60, 88), P(64, 99), P(40, 99), P(42, 92), P(46, 84), P(44, 74)], 8);
  fill(c, fur(leg, 2, 4, 0.5, 15), coat.mid);
  const cloth = [P(45, 67), P(72, 65), P(71, 78), P(67, 75), P(64, 83), P(59, 77), P(54, 84), P(51, 77), P(46, 81)];
  fill(c, cloth, '#23232B');
  line(c, [P(45, 67), P(72, 65)], '#4A4A58', 1);
  for (const x of [41, 46, 51]) fill(c, [P(x, 96), P(x + 3.4, 95.4), P(x - 2.6, 101)], '#E9E3D4');
  // The near arm, thrown forward, claws open.
  const arm = smooth([P(38, 26), P(28, 34), P(20, 47), P(10, 54), P(4, 64), P(12, 70), P(22, 64), P(32, 58), P(42, 46), P(48, 34)], 10);
  fill(c, fur(arm, 3, 3.4, 0.45, 21), vgrad(c, 26, 70, [[0, coat.light], [0.6, coat.mid], [1, coat.dark]]));
  line(c, smooth([P(37, 34), P(30, 44), P(22, 55)], 8, false), coat.rim, 0.9);
  for (const [x, y, dx, dy] of [[4, 60, -9, 5], [5, 65, -8, 10], [9, 69, -4, 12], [14, 69, 1, 11]] as const) {
    fill(c, [P(x, y - 1.6), P(x + 3, y + 1.4), P(x + dx, y + dy)], '#E9E3D4');
    line(c, [P(x, y - 1.6), P(x + dx, y + dy)], '#8D8778', 0.4);
  }
  // The head, low, jaws open to the left.
  const mane = smooth([P(20, 16), P(30, 8), P(44, 10), P(54, 20), P(52, 34), P(40, 40), P(28, 36), P(20, 28)], 10);
  fill(c, fur(mane, 4.4, 3, 0.55, 31), coat.mid);
  fill(c, [P(38, 13), P(45, -3), P(50, 15)], coat.dark);
  fill(c, [P(41, 12), P(45, 2), P(47.6, 13)], '#5A2F2C');
  fill(c, [P(27, 12), P(30, -4), P(39, 11)], coat.light);
  fill(c, [P(30, 10), P(31.4, 1), P(36, 10)], '#7A3B34');
  const skull = smooth([P(30, 11), P(41, 13), P(45, 22), P(40, 30), P(31, 28), P(20, 26), P(10, 25), P(6, 21), P(12, 18), P(21, 16)], 8);
  fill(c, skull, vgrad(c, 10, 30, [[0, coat.light], [1, coat.mid]]));
  const jaw = smooth([P(38, 29), P(30, 32), P(20, 36), P(11, 38), P(10, 35), P(18, 31), P(28, 27)], 8);
  fill(c, jaw, coat.dark);
  maw(c, [P(9, 25), P(18, 26), P(28, 27), P(35, 28)], [P(12, 34), P(19, 31), P(28, 30), P(35, 29)]);
  for (const [x, y, h] of [[10, 25, 5], [14, 25.6, 3.6], [18, 26, 4], [22, 26.4, 3]] as const) fill(c, [P(x, y), P(x + 2.4, y + 0.2), P(x + 1, y + h)], '#F4EEDF');
  for (const [x, y, h] of [[13, 34.6, 4.4], [17, 33, 3.2], [21, 31.6, 3]] as const) fill(c, [P(x, y), P(x + 2.4, y - 0.6), P(x + 0.8, y - h)], '#F4EEDF');
  fill(c, smooth([P(5, 20), P(9, 18), P(11, 21), P(7, 23)], 6), coat.deep);
  fill(c, [P(20, 15), P(34, 18), P(33, 21), P(20, 18)], coat.deep);
  eye(c, 22, 17, 9, 3.6, 2.4);
  line(c, [P(24, 14), P(29, 24)], '#A9736A', 0.8); // the old scar by his eye
  line(c, smooth([P(31, 11), P(21, 15.6), P(12, 17.6), P(7, 19.6)], 8, false), coat.rim, 0.9);
  // 염 along his marks.
  crack(c, P(52, 22), P(66, 40), 6, 2.4, 1.1, HOT.ember, HOT.core, 14);
  crack(c, P(62, 24), P(74, 44), 5, 2, 0.9, HOT.ember, HOT.core, 17);
  crack(c, P(34, 30), P(20, 50), 6, 1.8, 1, HOT.ember, HOT.core, 19);
  crack(c, P(42, 40), P(52, 48), 4, 1.8, 0.8, HOT.ember, HOT.core, 23);
  licks(c, [[58, 17, 4, 13], [70, 22, 4, 13], [78, 34, 3, 10]], 0.85);
  line(c, smooth([P(48, 15.4), P(64, 16.4), P(77, 27.4), P(80, 42)], 8, false), 'rgba(255,176,59,0.75)', 1);
}

/** What stands in for an enemy with no figure of its own: a shade with burning eyes. */
function shade(c: Ctx): void {
  const body = smooth([P(50, 12), P(66, 22), P(72, 40), P(88, 58), P(84, 82), P(74, 99), P(26, 99), P(16, 82), P(12, 58), P(28, 40), P(34, 22)], 10);
  light(c, 50, 55, 55, [[0, 'rgba(196,37,55,0.35)'], [1, 'rgba(196,37,55,0)']]);
  fill(c, fur(body, 3, 4, 0.4, 2), vgrad(c, 10, 99, [[0, '#4A2026'], [1, '#170C0E']]));
  eye(c, 34, 32, 12, 5, 3);
  c.save();
  c.translate(100, 0);
  c.scale(-1, 1);
  eye(c, 34, 32, 12, 5, 3);
  c.restore();
}

const FOES: Record<string, (c: Ctx) => void> = { dumbbell, treadmill, smith, heat_lump: heatLump, mujin_rampage: mujinRampage };

/** How big each foe stands, times its slot: a boss fills the slot, a lump does not. */
const SIZE: Record<string, number> = { dumbbell: 0.86, treadmill: 1, smith: 1, heat_lump: 0.84, mujin_rampage: 1 };

/** A foe's size in its slot (1 fills it). */
export function foeSize(id: string): number {
  return SIZE[id] ?? 1;
}

/** Room left round the 100 x 100 figure for glows, claws and tails. */
export const FOE_MARGIN = 16;

/**
 * Paints enemy `id` in a `px` x `px` canvas: the figure's 100 x 100 box with FOE_MARGIN round it.
 * @example paintFoe(canvas.getContext('2d')!, 'smith', 1024)
 */
export function paintFoe(c: Ctx, id: string, px: number): void {
  c.save();
  const k = px / (100 + 2 * FOE_MARGIN);
  c.scale(k, k);
  c.translate(FOE_MARGIN, FOE_MARGIN);
  (FOES[id] ?? shade)(c);
  c.restore();
}
