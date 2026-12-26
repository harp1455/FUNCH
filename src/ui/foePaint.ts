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

/** The two burning eyes of a face, the far one mirrored about x = `axis`. */
function eyes(c: Ctx, x: number, y: number, w: number, h: number, drop: number, axis: number): void {
  eye(c, x, y, w, h, drop);
  c.save();
  c.translate(2 * axis, 0);
  c.scale(-1, 1);
  eye(c, x, y, w, h, drop);
  c.restore();
}

/** 달궈진 맥반석: a lump of speckled bath stone baked red-hot, split along its seams, puffing steam. */
function hotStone(c: Ctx): void {
  light(c, 50, 78, 54, [[0, 'rgba(242,87,43,0.45)'], [1, 'rgba(242,87,43,0)']]);
  // Pebbles at its feet, glowing where they touch it.
  for (const [x, y, r] of [[12, 96, 6], [86, 95, 7], [24, 99, 4], [76, 99, 4]] as const) {
    fill(c, poly(x, y, r, 9, 0.4, 1.3), vgrad(c, y - r, y + r, [[0, '#7A6658'], [1, '#2E2420']]));
    glow(c, HOT.ember, 4, () => line(c, [P(x - r, y + r * 0.4), P(x + r, y + r * 0.3)], HOT.ember, 0.9));
  }
  const body = smooth([P(50, 28), P(68, 31), P(84, 44), P(90, 64), P(84, 86), P(66, 97), P(36, 98), P(16, 88), P(9, 68), P(16, 46), P(32, 32)], 10);
  fill(c, body, vgrad(c, 28, 98, [[0, '#9A8574'], [0.45, '#6A574A'], [1, '#2E2320']]));
  within(c, body, () => {
    // The speckles of 맥반석, and its belly lit from inside.
    const r = noise(41);
    for (let i = 0; i < 70; i++) {
      const x = 8 + r() * 84, y = 28 + r() * 70, s = 0.6 + r() * 1.4;
      fill(c, poly(x, y, s, 6, r()), r() > 0.45 ? 'rgba(230,214,196,0.55)' : 'rgba(26,18,14,0.6)');
    }
    light(c, 50, 96, 46, [[0, 'rgba(255,120,50,0.8)'], [0.5, 'rgba(242,87,43,0.4)'], [1, 'rgba(242,87,43,0)']]);
    fill(c, smooth([P(30, 34), P(52, 30), P(70, 36), P(56, 40), P(36, 42)], 6), 'rgba(255,240,220,0.18)');
  });
  line(c, body, HOT.soot, 1.4, true);
  for (const [a, b, s] of [[P(20, 50), P(36, 70), 3], [P(70, 36), P(84, 60), 5], [P(60, 92), P(74, 76), 7], [P(14, 80), P(28, 92), 9]] as const) crack(c, a, b, 5, 2.4, 1.1, HOT.ember, HOT.core, s);
  // Brows of stone, the eyes and a split mouth.
  fill(c, [P(19, 52), P(40, 57), P(39, 61), P(19, 57)], HOT.soot);
  fill(c, [P(66, 52), P(46, 57), P(47, 61), P(66, 57)], HOT.soot);
  eyes(c, 21, 57, 15, 6.5, 4, 42.5);
  maw(c, [P(24, 72), P(30, 75), P(35, 71), P(41, 76), P(47, 71), P(53, 76), P(58, 71), P(63, 74)],
    [P(26, 79), P(31, 86), P(37, 81), P(42, 88), P(48, 81), P(54, 87), P(59, 80), P(62, 77)]);
  // Steam off its top, and the shimmer of heat.
  for (const [x, y, s] of [[40, 18, 9], [56, 12, 11], [70, 22, 8]] as const) light(c, x, y, s, [[0, 'rgba(255,246,236,0.5)'], [1, 'rgba(255,246,236,0)']]);
  licks(c, [[42, 32, 4, 12], [58, 31, 5, 15], [74, 38, 3.4, 10]], 0.85);
}

/** 폭주 안마의자: a reclining massage chair come alive; its armrest reaches out with kneading rollers. */
function massageChair(c: Ctx): void {
  const hide = { rim: '#8C7A80', light: '#55464C', mid: '#3A2F35', dark: '#241D22', deep: '#120E11' };
  light(c, 56, 56, 56, [[0, 'rgba(242,87,43,0.3)'], [1, 'rgba(242,87,43,0)']]);
  licks(c, [[76, 8, 4, 13], [86, 12, 3.4, 10]], 0.8);
  // The base and the leg rest, swung down like a jaw.
  fill(c, box(40, 78, 30, 14), vgrad(c, 78, 92, [[0, IRON.dark], [1, IRON.deep]]));
  fill(c, [P(30, 90), P(84, 90), P(90, 100), P(24, 100)], vgrad(c, 90, 100, [[0, IRON.mid], [1, IRON.deep]]));
  const legRest = smooth([P(14, 70), P(28, 72), P(24, 88), P(16, 99), P(4, 99), P(6, 84)], 8);
  fill(c, legRest, vgrad(c, 70, 99, [[0, hide.light], [1, hide.dark]]));
  for (const y of [78, 86, 93]) line(c, [P(9, y), P(23, y + 1)], hide.deep, 1.2);
  glow(c, HOT.ember, 5, () => line(c, smooth([P(18, 73), P(20, 86), P(14, 97)], 6, false), HOT.ember, 0.9));
  // The backrest, leaning back to the right, its rollers showing hot through the seams.
  const back = smooth([P(54, 80), P(57, 50), P(63, 26), P(72, 14), P(90, 16), P(95, 30), P(89, 58), P(82, 84)], 10);
  fill(c, back, vgrad(c, 14, 84, [[0, hide.light], [0.5, hide.mid], [1, hide.dark]]));
  within(c, back, () => {
    for (let i = 0; i < 5; i++) {
      const y = 28 + i * 11, x = 80 - i * 3;
      glow(c, HOT.ember, 6, () => fill(c, poly(x, y, 3.6, 12), HOT.ember));
      fill(c, poly(x, y, 1.8, 12), HOT.flame);
    }
    for (let i = 0; i < 6; i++) line(c, [P(58, 30 + i * 10), P(94, 26 + i * 10)], hide.deep, 1);
  });
  line(c, back, hide.deep, 1.4, true);
  // The headrest: a padded pillow wearing its face.
  const head = smooth([P(62, 10), P(76, 3), P(94, 6), P(98, 18), P(90, 28), P(70, 28), P(60, 22)], 8);
  fill(c, head, vgrad(c, 3, 28, [[0, hide.rim], [0.4, hide.light], [1, hide.mid]]));
  line(c, head, hide.deep, 1.2, true);
  fill(c, [P(64, 12), P(76, 15), P(76, 18), P(64, 16)], hide.deep);
  fill(c, [P(92, 12), P(80, 15), P(80, 18), P(92, 16)], hide.deep);
  eyes(c, 65, 15, 10, 4.4, 2.8, 78);
  maw(c, [P(68, 21), P(71, 22.5), P(74, 20.6), P(77, 23), P(80, 20.6), P(83, 22.5), P(87, 21)], [P(69, 23.6), P(72, 26.4), P(75, 24), P(78, 27), P(81, 24), P(84, 26), P(86, 23)]);
  // The seat cushion.
  const seat = smooth([P(16, 66), P(40, 62), P(62, 64), P(66, 76), P(58, 84), P(28, 84), P(14, 76)], 8);
  fill(c, seat, vgrad(c, 62, 84, [[0, hide.rim], [0.3, hide.light], [1, hide.dark]]));
  line(c, seat, hide.deep, 1.2, true);
  line(c, smooth([P(22, 72), P(40, 69), P(58, 71)], 6, false), hide.deep, 1);
  // The near armrest, thrown forward as an arm, the rollers for fists.
  const arm = smooth([P(66, 52), P(48, 46), P(30, 44), P(18, 40), P(14, 48), P(28, 54), P(46, 58), P(64, 62)], 8);
  fill(c, arm, vgrad(c, 40, 62, [[0, hide.light], [1, hide.dark]]));
  line(c, arm, hide.deep, 1.2, true);
  line(c, smooth([P(62, 54), P(44, 50), P(24, 46)], 6, false), hide.rim, 0.8);
  for (const [x, y] of [[10, 38], [8, 50]] as const) {
    fill(c, poly(x, y, 6.4, 16), vgrad(c, y - 6, y + 6, [[0, IRON.rim], [0.5, IRON.mid], [1, IRON.deep]]));
    for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; fill(c, poly(x + Math.cos(a) * 4.6, y + Math.sin(a) * 4.6, 1.5, 6), IRON.light); }
    glow(c, HOT.ember, 5, () => fill(c, poly(x, y, 2.2, 10), HOT.flame));
  }
  // The remote, dangling on its cord.
  line(c, smooth([P(64, 60), P(70, 72), P(66, 84)], 6, false), hide.deep, 1);
  fill(c, box(62, 84, 7, 12), IRON.dark);
  for (let i = 0; i < 3; i++) fill(c, box(63.6, 86 + i * 3.2, 3.8, 1.8), i ? IRON.light : HOT.ember);
}

/** 불가마: the kiln itself, a clay dome come alive; its arched mouth is full of fire. */
function kiln(c: Ctx): void {
  light(c, 46, 70, 70, [[0, 'rgba(242,87,43,0.5)'], [1, 'rgba(242,87,43,0)']]);
  // The chimney on its crown, throwing flame and smoke.
  for (const [x, y, s] of [[86, 0, 10], [92, -6, 8], [82, -8, 7]] as const) light(c, x, y, s, [[0, 'rgba(60,40,36,0.55)'], [1, 'rgba(60,40,36,0)']]);
  fill(c, box(78, 10, 13, 20), vgrad(c, 10, 30, [[0, '#8A5236'], [1, '#4A2A1A']]));
  for (let y = 14; y < 30; y += 5) line(c, [P(78, y), P(91, y)], 'rgba(30,14,8,0.5)', 0.8);
  line(c, box(78, 10, 13, 20), HOT.soot, 1.2, true);
  licks(c, [[85, 11, 5, 14], [82, 10, 3, 9]], 0.95);
  // The dome: rows of clay brick, darker round its edge.
  const dome = smooth([P(4, 100), P(6, 70), P(16, 40), P(34, 18), P(54, 12), P(74, 18), P(90, 38), P(98, 68), P(98, 100)], 10);
  fill(c, dome, vgrad(c, 12, 100, [[0, '#A8683E'], [0.55, '#7E4628'], [1, '#4A2616']]));
  within(c, dome, () => {
    const b = noise(61);
    for (let y = 96, row = 0; y > 8; y -= 6, row++) {
      for (let x = (row % 2) * 5; x < 100; x += 10) {
        const v = b();
        c.fillStyle = v > 0.78 ? 'rgba(255,200,150,0.16)' : v < 0.3 ? 'rgba(30,12,6,0.26)' : 'rgba(30,12,6,0.1)';
        c.fillRect(x + 0.5, y + 0.5, 9, 5);
      }
    }
    light(c, 40, 82, 40, [[0, 'rgba(255,150,70,0.6)'], [1, 'rgba(255,150,70,0)']]);
    const side = c.createLinearGradient(0, 0, 100, 0);
    side.addColorStop(0, 'rgba(20,8,4,0.3)');
    side.addColorStop(0.35, 'rgba(20,8,4,0)');
    side.addColorStop(0.75, 'rgba(20,8,4,0.12)');
    side.addColorStop(1, 'rgba(20,8,4,0.55)');
    c.fillStyle = side;
    c.fillRect(0, 0, 100, 100);
  });
  line(c, dome, HOT.soot, 1.6, true);
  for (const [a, b, s] of [[P(58, 16), P(66, 40), 3], [P(88, 44), P(76, 64), 5], [P(20, 40), P(28, 56), 7], [P(84, 80), P(92, 96), 9]] as const) crack(c, a, b, 5, 2.4, 1.1, HOT.ember, HOT.core, s);
  // The eyes: two vents above the mouth, white-hot.
  fill(c, [P(16, 42), P(36, 48), P(35, 54), P(16, 49)], HOT.soot);
  fill(c, [P(66, 42), P(46, 48), P(47, 54), P(66, 49)], HOT.soot);
  eyes(c, 18, 47, 15, 6.6, 4.4, 41);
  // The mouth: the arched door of the kiln, teeth of broken brick, coals and fire inside.
  const mouth = smooth([P(20, 100), P(20, 76), P(26, 64), P(41, 58), P(56, 64), P(62, 76), P(62, 100)], 10);
  fill(c, mouth.map((p) => P(41 + (p.x - 41) * 1.18, 100 + (p.y - 100) * 1.12)), '#3A1A0E');
  glow(c, HOT.ember, 12, () => fill(c, mouth, vgrad(c, 58, 100, [[0, HOT.deep], [0.35, HOT.ember], [0.7, HOT.flame], [1, HOT.core]])));
  within(c, mouth, () => {
    const r = noise(67);
    for (let i = 0; i < 14; i++) {
      const x = 22 + r() * 38, y = 92 + r() * 8, s = 2 + r() * 3;
      fill(c, [P(x, y - s), P(x + s * 1.4, y - s * 0.4), P(x + s, y + s), P(x - s * 0.6, y + s * 0.5)], r() > 0.5 ? '#C8401E' : '#7A1C12');
    }
    licks(c, [[32, 92, 5, 18], [44, 94, 6, 24], [54, 92, 4, 16]], 1);
  });
  for (const [x, w, h] of [[24, 5, 7], [31, 5, 6], [38, 6, 8], [45, 5, 6], [52, 5, 7]] as const) {
    fill(c, [P(x, 62 + (x === 38 ? -3 : 0)), P(x + w, 62 + (x === 38 ? -3 : 0)), P(x + w / 2, 62 + h)], '#C9A27A');
  }
  // Stubby arms of brick, the near one with a stone held up to throw.
  for (const s of [-1, 1]) {
    const x = (v: number): number => 50 + (v - 50) * s;
    const arm = smooth([P(x(8), 66), P(x(-6), 64), P(x(-10), 76), P(x(-4), 86), P(x(6), 84)], 8);
    fill(c, arm, vgrad(c, 62, 88, [[0, '#8A5236'], [1, '#4A2616']]));
    line(c, arm, HOT.soot, 1.1, true);
  }
  fill(c, poly(-9, 60, 6, 9, 0.3, 1.2), vgrad(c, 54, 66, [[0, '#9A8574'], [1, '#3A2E28']]));
  glow(c, HOT.ember, 6, () => crack(c, P(-13, 58), P(-5, 63), 3, 1, 0.7, HOT.ember, HOT.core, 11));
}

/** 폭주 피칭머신: a two-wheel pitching machine on its tripod; the wheels are its eyes, a burning ball in its mouth. */
function pitchingMachine(c: Ctx): void {
  light(c, 46, 44, 52, [[0, 'rgba(242,87,43,0.32)'], [1, 'rgba(242,87,43,0)']]);
  // The tripod and its trailing cable.
  for (const [x0, x1, shade] of [[54, 82, IRON.dark], [50, 22, IRON.mid], [52, 52, IRON.light]] as const) {
    line(c, [P(x0, 60), P(x1, 100)], IRON.deep, 5.4);
    line(c, [P(x0, 60), P(x1, 100)], shade, 3.4);
  }
  line(c, smooth([P(70, 58), P(88, 70), P(96, 92), P(104, 100)], 8, false), '#151515', 1.6);
  for (const [x, y] of [[101, 96], [104, 92]] as const) glow(c, HOT.flame, 4, () => fill(c, poly(x, y, 1.2, 4), HOT.core));
  // The hopper on top, a wire basket full of balls, and its feed tube.
  line(c, smooth([P(56, 22), P(52, 14), P(54, 6)], 6, false), IRON.deep, 4);
  line(c, smooth([P(56, 22), P(52, 14), P(54, 6)], 6, false), IRON.light, 2.4);
  const basket = [P(44, -6), P(82, -6), P(76, 10), P(50, 10)];
  for (const [x, y] of [[50, -6], [58, -8], [66, -7], [74, -6], [54, -1], [62, -2], [70, -1], [58, 4], [66, 4]] as const) {
    fill(c, poly(x, y, 4.2, 14), '#ECE6DA');
    line(c, smooth([P(x - 2.6, y - 2.6), P(x - 1, y), P(x - 2.6, y + 2.6)], 4, false), '#C2402A', 0.6);
  }
  line(c, basket, IRON.rim, 1, true);
  for (let x = 48; x < 82; x += 5) line(c, [P(x, -6), P(x - 1 + (x - 63) * -0.2, 10)], 'rgba(200,194,180,0.5)', 0.5);
  // The head: a casing striped like a warning sign, two wheels for eyes.
  const head = [P(12, 22), P(74, 20), P(80, 28), P(78, 58), P(70, 64), P(14, 62), P(8, 54), P(8, 30)];
  fill(c, move(head, 3, 2), IRON.deep);
  fill(c, head, vgrad(c, 20, 64, [[0, IRON.light], [0.5, IRON.mid], [1, IRON.dark]]));
  within(c, head, () => {
    for (let x = 0; x < 90; x += 9) fill(c, [P(x, 56), P(x + 4.5, 56), P(x + 0.5, 66), P(x - 4, 66)], '#E2B23A');
    fill(c, box(0, 53, 90, 3), IRON.deep);
  });
  line(c, [P(12, 22), P(74, 20), P(80, 28)], IRON.rim, 1);
  line(c, head, IRON.deep, 1.3, true);
  for (const x of [26, 56]) {
    fill(c, poly(x, 38, 12, 24), vgrad(c, 26, 50, [[0, '#2E2C2B'], [1, '#121111']]));
    line(c, poly(x, 38, 12, 24), IRON.rim, 0.9, true);
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4 + 0.2; line(c, [P(x + Math.cos(a) * 4, 38 + Math.sin(a) * 4), P(x + Math.cos(a) * 10, 38 + Math.sin(a) * 10)], IRON.mid, 1.2); }
    glow(c, HOT.ember, 7, () => { line(c, poly(x, 38, 8.6, 24), HOT.ember, 1.6, true); });
    fill(c, poly(x, 38, 4.4, 12), HOT.flame);
    fill(c, poly(x, 38, 2, 10), HOT.core);
  }
  // The brows, and the mouth where the ball comes out.
  fill(c, [P(14, 24), P(36, 28), P(36, 31), P(14, 28)], IRON.deep);
  fill(c, [P(68, 24), P(46, 28), P(46, 31), P(68, 28)], IRON.deep);
  maw(c, [P(28, 50), P(33, 52), P(38, 49.5), P(43, 52.5), P(48, 49.5), P(53, 52)], [P(29, 54), P(34, 56.5), P(39, 54), P(44, 57), P(49, 54), P(52, 55)]);
  // A pitch on its way: a burning ball and its trail.
  fill(c, smooth([P(-7, 40), P(6, 36), P(18, 40), P(6, 44)], 6), 'rgba(242,87,43,0.45)');
  glow(c, HOT.ember, 8, () => fill(c, poly(-7, 40, 5, 16), '#F4EEE2'));
  line(c, smooth([P(-9, 36), P(-6, 40), P(-9, 44)], 4, false), '#C2402A', 0.8);
}

/** 함성 덩어리: years of crowd noise soaked in 염, a screaming cloud waving thunder sticks. */
function roarLump(c: Ctx): void {
  const smoke = { light: '#8A3A52', mid: '#5E1E36', dark: '#3A1024', deep: '#1E0812' };
  light(c, 52, 60, 60, [[0, 'rgba(242,87,43,0.36)'], [1, 'rgba(242,87,43,0)']]);
  // The roar itself, rings of sound thrown to the left.
  for (const [r, a] of [[22, 0.7], [30, 0.5], [38, 0.3]] as const) {
    c.save();
    c.globalAlpha *= a;
    glow(c, HOT.ember, 6, () => line(c, Array.from({ length: 13 }, (_, i) => { const t = Math.PI * (0.72 + (i / 12) * 0.56); return P(36 + Math.cos(t) * r, 62 + Math.sin(t) * r); }), HOT.flame, 1.6));
    c.restore();
  }
  // The body: a churning cloud.
  const body = smooth([P(50, 22), P(64, 18), P(78, 28), P(90, 44), P(92, 64), P(86, 84), P(72, 98), P(44, 99), P(26, 92), P(14, 76), P(14, 54), P(24, 34), P(36, 24)], 10);
  fill(c, fur(body, 4, 5, 0.6, 7), vgrad(c, 18, 99, [[0, smoke.light], [0.5, smoke.mid], [1, smoke.dark]]));
  within(c, body, () => {
    const r = noise(73);
    for (let i = 0; i < 10; i++) {
      const x = 20 + r() * 70, y = 30 + r() * 64, s = 6 + r() * 12;
      light(c, x, y, s, [[0, 'rgba(255,140,90,0.22)'], [1, 'rgba(255,140,90,0)']]);
    }
    for (let i = 0; i < 6; i++) line(c, smooth([P(20 + i * 12, 96), P(26 + i * 12, 70), P(18 + i * 12, 44)], 6, false), 'rgba(30,6,16,0.35)', 1.2);
    // Faces in the crowd: small open mouths and eyes inside the cloud.
    for (const [x, y] of [[74, 36], [82, 60], [70, 84], [24, 82]] as const) {
      fill(c, poly(x, y, 2.4, 10, 0, 0.8), 'rgba(255,170,90,0.6)');
      fill(c, poly(x - 2, y - 4, 0.8, 6), 'rgba(255,220,170,0.7)');
      fill(c, poly(x + 2, y - 4, 0.8, 6), 'rgba(255,220,170,0.7)');
    }
  });
  // Its face: eyes squeezed with shouting, a huge open mouth.
  fill(c, [P(26, 40), P(44, 46), P(43, 50), P(26, 45)], smoke.deep);
  fill(c, [P(66, 40), P(50, 46), P(51, 50), P(66, 45)], smoke.deep);
  eyes(c, 28, 45, 13, 5.4, 3.6, 47);
  const mouth = smooth([P(30, 58), P(46, 54), P(62, 58), P(62, 72), P(48, 84), P(32, 76)], 10);
  glow(c, HOT.ember, 10, () => fill(c, mouth, vgrad(c, 54, 84, [[0, HOT.deep], [0.5, HOT.ember], [1, HOT.flame]])));
  fill(c, smooth([P(36, 74), P(46, 70), P(56, 74), P(48, 80)], 6), '#FFB0A0');
  for (const x of [34, 40, 46, 52, 58]) fill(c, [P(x, 57), P(x + 4, 56.5), P(x + 2, 61)], '#F4EEDF');
  // Two thunder sticks waved overhead.
  for (const [x0, y0, x1, y1, col] of [[18, 40, 4, 8, '#E2552B'], [86, 40, 98, 6, '#3E9EB8']] as const) {
    line(c, [P(x0, y0), P(x1, y1)], smoke.deep, 7.4);
    line(c, [P(x0, y0), P(x1, y1)], col, 5.6);
    line(c, [P(x0 + 1, y0 - 2), P(x1 + 1, y1 + 2)], 'rgba(255,255,255,0.35)', 1);
  }
}

/** 구장의 주인: a great beast grown out of years of crowd roar soaked in 염; floodlights for horns, rows of seats down its back. */
function ballparkOwner(c: Ctx): void {
  const hide = { rim: '#7F92B8', light: '#3A4766', mid: '#24304A', dark: '#151C30', deep: '#0A0E1A' };
  light(c, 50, 50, 62, [[0, 'rgba(255,72,48,0.36)'], [1, 'rgba(255,72,48,0)']]);
  // The roar, thrown from its jaws.
  for (const [r, a] of [[16, 0.7], [24, 0.45], [32, 0.25]] as const) {
    c.save();
    c.globalAlpha *= a;
    glow(c, HOT.ember, 6, () => line(c, Array.from({ length: 11 }, (_, i) => { const t = Math.PI * (0.75 + (i / 10) * 0.5); return P(10 + Math.cos(t) * r, 44 + Math.sin(t) * r); }), HOT.flame, 1.6));
    c.restore();
  }
  // The hind leg and the far arm, behind.
  const hind = smooth([P(66, 56), P(88, 60), P(96, 80), P(92, 99), P(70, 99), P(72, 84), P(62, 72)], 8);
  fill(c, fur(hind, 2.6, 3.6, 0.5, 9), hide.dark);
  const farArm = smooth([P(52, 36), P(60, 54), P(58, 78), P(62, 99), P(48, 99), P(48, 80), P(44, 56)], 8);
  fill(c, fur(farArm, 2.4, 3.6, 0.5, 13), hide.dark);
  // The body: a hunched mass rising to great shoulders, seats in rows down its back.
  const body = smooth([P(26, 28), P(40, 12), P(60, 6), P(80, 14), P(94, 34), P(96, 56), P(86, 72), P(62, 76), P(42, 68), P(28, 50)], 10);
  fill(c, fur(body, 3.4, 3.6, 0.5, 17), vgrad(c, 6, 76, [[0, hide.light], [0.5, hide.mid], [1, hide.dark]]));
  within(c, body, () => {
    for (let row = 0; row < 5; row++) {
      for (let k = 0; k < 9; k++) {
        const t = (k + (row % 2) * 0.5) / 9, x = 44 + t * 50 + row * 2, y = 12 + row * 6 + Math.pow(t - 0.4, 2) * 34;
        fill(c, box(x, y, 3.6, 2.6), row === 2 ? '#B4562E' : '#2E5E76');
        fill(c, box(x, y + 2.6, 3.6, 0.9), hide.deep);
      }
    }
    light(c, 46, 50, 20, [[0, 'rgba(255,72,48,0.4)'], [1, 'rgba(255,72,48,0)']]);
  });
  // A torn pennant caught on a shoulder.
  fill(c, [P(78, 12), P(96, 4), P(90, 12), P(98, 18)], '#C23A2E');
  line(c, [P(78, 12), P(80, 26)], hide.deep, 1);
  // The chest: bare, scored with 염 like a scoreboard's grid.
  const chest = smooth([P(32, 40), P(46, 36), P(56, 46), P(54, 62), P(42, 66), P(32, 56)], 8);
  fill(c, chest, vgrad(c, 36, 66, [[0, '#4A5878'], [1, '#26304A']]));
  for (const [a, b, s] of [[P(36, 44), P(50, 60), 3], [P(52, 42), P(40, 62), 5], [P(66, 20), P(80, 40), 7], [P(84, 40), P(90, 62), 9]] as const) crack(c, a, b, 5, 1.8, 1, HOT.ember, HOT.core, s);
  // The near arm planted on its knuckles.
  const arm = smooth([P(36, 30), P(26, 44), P(22, 62), P(18, 82), P(12, 96), P(30, 99), P(34, 84), P(40, 64), P(46, 44)], 10);
  fill(c, fur(arm, 3, 3.4, 0.45, 21), vgrad(c, 30, 99, [[0, hide.light], [0.6, hide.mid], [1, hide.dark]]));
  line(c, smooth([P(34, 38), P(28, 56), P(24, 76)], 8, false), hide.rim, 0.9);
  for (const [x, y] of [[10, 97], [16, 99], [22, 99.4]] as const) fill(c, [P(x, y - 3), P(x + 4, y - 3), P(x - 2, y + 1.6)], '#E9E3D4');
  // The head, low and forward, jaws wide.
  const skull = smooth([P(36, 22), P(30, 14), P(18, 16), P(8, 24), P(4, 34), P(12, 38), P(24, 36), P(36, 34)], 8);
  fill(c, fur(skull, 2.4, 3, 0.5, 31), vgrad(c, 14, 38, [[0, hide.light], [1, hide.mid]]));
  const jaw = smooth([P(32, 38), P(22, 46), P(10, 52), P(4, 50), P(10, 44), P(22, 40)], 8);
  fill(c, jaw, hide.dark);
  maw(c, [P(4, 36), P(12, 38), P(22, 38), P(32, 37)], [P(6, 48), P(14, 45), P(24, 42), P(32, 39)]);
  for (const [x, y, h] of [[6, 36, 4], [11, 37.4, 3], [16, 38, 3.4], [22, 38, 2.6]] as const) fill(c, [P(x, y), P(x + 2.2, y + 0.2), P(x + 1, y + h)], '#F4EEDF');
  for (const [x, y, h] of [[8, 47.6, 3.6], [13, 45.6, 2.8], [18, 44, 2.6]] as const) fill(c, [P(x, y), P(x + 2.2, y - 0.6), P(x + 0.8, y - h)], '#F4EEDF');
  fill(c, [P(10, 23), P(24, 25), P(23, 28), P(10, 27)], hide.deep);
  eye(c, 12, 26, 9, 3.8, 2.4);
  // Floodlights for horns: banks of lamps on bent poles, burning cold.
  for (const [x0, y0, x1, y1] of [[18, 17, 6, 1], [28, 15, 20, -4]] as const) {
    line(c, [P(x0, y0), P(x1, y1)], hide.deep, 3.4);
    line(c, [P(x0, y0), P(x1, y1)], IRON.mid, 1.8);
    fill(c, box(x1 - 7, y1 - 9, 14, 9), IRON.deep);
    glow(c, '#BFE6FF', 8, () => { for (let k = 0; k < 3; k++) for (let j = 0; j < 2; j++) fill(c, box(x1 - 6 + k * 4.4, y1 - 8 + j * 4.2, 3.4, 3.2), '#F4FAFF'); });
  }
  licks(c, [[62, 8, 4, 12], [76, 12, 4, 12], [88, 24, 3, 10]], 0.8);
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

const FOES: Record<string, (c: Ctx) => void> = {
  dumbbell, treadmill, smith, heat_lump: heatLump, mujin_rampage: mujinRampage,
  hot_stone: hotStone, massage_chair: massageChair, kiln, pitching_machine: pitchingMachine, roar_lump: roarLump, ballpark_owner: ballparkOwner,
};

/** How big each foe stands, times its slot: a boss fills the slot, a lump does not. */
const SIZE: Record<string, number> = {
  dumbbell: 0.86, treadmill: 1, smith: 1, heat_lump: 0.84, mujin_rampage: 1,
  hot_stone: 0.74, massage_chair: 1, kiln: 1, pitching_machine: 0.94, roar_lump: 0.86, ballpark_owner: 1,
};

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
