// The places, drawn (spec 2026-12-22-battle-break §9): the backdrops of the battles and the lobby,
// painted once on a 2D canvas and shown as one picture (ui/stage.ts). They stand in until art keyed
// `bg_<place>` is loaded. The floor starts at HORIZON; the enemies' side (the right) is lit by the
// 염, the party's side by the place's own lamps. Pure canvas.
import { crack, fill, glow, light, line, noise, vgrad, within, type Ctx } from './paint';
import type { Pt } from './shapes';

/** Where the floor meets the back wall (world y). */
export const HORIZON = 560;

const P = (x: number, y: number): Pt => ({ x, y });
const box = (x: number, y: number, w: number, h: number): Pt[] => [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)];
const lamp = 'rgba(255,214,150,';
const ember = 'rgba(242,96,43,';

/** A cone of light falling from (x, y) to the floor, `spread` wide at `to`. */
function cone(c: Ctx, x: number, y: number, to: number, top: number, spread: number, alpha: number, tint = lamp): void {
  const pts = [P(x - top / 2, y), P(x + top / 2, y), P(x + spread / 2, to), P(x - spread / 2, to)];
  fill(c, pts, vgrad(c, y, to, [[0, `${tint}${alpha})`], [1, `${tint}0)`]]));
}

/** A floor in perspective: boards or tiles running to the vanishing point, with a sheen. */
function floor(c: Ctx, w: number, h: number, near: string, far: string, seam: string, gap: number): void {
  c.fillStyle = vgrad(c, HORIZON, h, [[0, far], [1, near]]);
  c.fillRect(0, HORIZON, w, h - HORIZON);
  within(c, box(0, HORIZON, w, h - HORIZON), () => {
    const vx = w / 2, vy = HORIZON - 260;
    for (let x = -w; x < 2 * w; x += gap) line(c, [P(vx + (x - vx) * 0.36, HORIZON), P(vx + (x - vx) * 1.45, h + (h - vy) * 0.2)], seam, 1.6);
    for (let k = 0, y = HORIZON; y < h; k++, y += 14 + k * 13) line(c, [P(0, y), P(w, y)], seam, 1.2);
  });
}

/** Drifting sparks, fixed in place (the live ones are the scene's). */
function sparks(c: Ctx, x0: number, x1: number, y0: number, y1: number, n: number, seed: number): void {
  const r = noise(seed);
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), s = 1 + r() * 2.6;
    c.globalAlpha = 0.35 + r() * 0.6;
    glow(c, '#F2602B', 8, () => fill(c, [P(x, y - s), P(x + s, y), P(x, y + s), P(x - s, y)], '#FFB868'));
  }
  c.globalAlpha = 1;
}

/** Corners and top darkened a little, so the figures and the HUD stand out. */
function vignette(c: Ctx, w: number, h: number, top: number, bottom: number): void {
  c.fillStyle = vgrad(c, 0, 220, [[0, `rgba(12,9,8,${top})`], [1, 'rgba(12,9,8,0)']]);
  c.fillRect(0, 0, w, 220);
  c.fillStyle = vgrad(c, h - 400, h, [[0, 'rgba(12,9,8,0)'], [1, `rgba(12,9,8,${bottom})`]]);
  c.fillRect(0, h - 400, w, 400);
}

/** 머슬팩토리: a neighbourhood gym at night, its sign still on, the back of the hall glowing with 염. */
function gym(c: Ctx, w: number, h: number): void {
  const mid = w / 2;
  c.fillStyle = vgrad(c, 0, HORIZON, [[0, '#3A2E28'], [0.55, '#5B4638'], [1, '#6B5140']]);
  c.fillRect(0, 0, w, HORIZON);
  // Brickwork, uneven.
  const r = noise(5);
  for (let y = 0, row = 0; y < HORIZON; y += 26, row++) {
    for (let x = -60 + (row % 2) * 38; x < w; x += 76) {
      const v = r();
      c.fillStyle = v > 0.8 ? 'rgba(255,214,170,0.07)' : v < 0.25 ? 'rgba(0,0,0,0.13)' : 'rgba(0,0,0,0.05)';
      c.fillRect(x + 1.5, y + 1.5, 73, 23);
    }
  }
  // The windows on the party's side: the city's night behind them.
  for (let i = 0; i < 3; i++) {
    const x = mid - 1130 + i * 330, y = 130, ww = 280, hh = 300;
    c.fillStyle = vgrad(c, y, y + hh, [[0, '#1E3F48'], [0.6, '#3E6C70'], [1, '#8A7A5C']]);
    c.fillRect(x, y, ww, hh);
    within(c, box(x, y, ww, hh), () => {
      const b = noise(20 + i);
      for (let k = 0; k < 9; k++) {
        const bx = x + k * 34 - 8, bh = 60 + b() * 130;
        c.fillStyle = '#16282E';
        c.fillRect(bx, y + hh - bh, 32, bh);
        for (let wy = y + hh - bh + 10; wy < y + hh - 8; wy += 15) for (const wx of [6, 18]) if (b() > 0.55) { c.fillStyle = b() > 0.5 ? '#FFD58F' : '#9ED0C8'; c.fillRect(bx + wx, wy, 6, 8); }
      }
    });
    line(c, [P(x + ww / 2, y), P(x + ww / 2, y + hh)], '#241C18', 9);
    line(c, [P(x, y + hh * 0.46), P(x + ww, y + hh * 0.46)], '#241C18', 9);
    line(c, box(x, y, ww, hh), '#241C18', 14, true);
    line(c, [P(x - 6, y + hh + 9), P(x + ww + 6, y + hh + 9)], '#8D7058', 5);
  }
  // Pillars.
  for (const x of [mid - 160, mid + 640]) {
    c.fillStyle = vgrad(c, 0, HORIZON, [[0, '#4A3A30'], [1, '#7A5C48']]);
    c.fillRect(x, 0, 74, HORIZON);
    c.fillStyle = 'rgba(0,0,0,0.28)';
    c.fillRect(x + 52, 0, 22, HORIZON);
  }
  // The neon sign.
  c.save();
  c.font = "900 92px 'Big Shoulders', 'Asta Sans', sans-serif";
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  light(c, mid - 10, 215, 420, [[0, `${ember}0.42)`], [1, `${ember}0)`]]);
  glow(c, '#F2572B', 34, () => { c.fillStyle = '#F2703F'; c.fillText('MUSCLE', mid - 10, 170); c.fillText('FACTORY', mid - 10, 262); });
  c.fillStyle = '#FFE6CF';
  c.fillText('MUSCLE', mid - 10, 170);
  c.fillText('FACTORY', mid - 10, 262);
  line(c, [P(mid - 180, 318), P(mid + 160, 318)], '#FFD9B8', 4);
  c.restore();
  // The mirror wall on the far right, lit by what is behind the party's enemies.
  const mx = mid + 760;
  c.fillStyle = vgrad(c, 110, 500, [[0, '#3B3A3B'], [1, '#8C4A30']]);
  c.fillRect(mx, 110, 460, 390);
  for (let i = 0; i < 3; i++) fill(c, [P(mx + 40 + i * 150, 110), P(mx + 90 + i * 150, 110), P(mx - 20 + i * 150, 500), P(mx - 70 + i * 150, 500)].map((q) => P(Math.max(mx, q.x), q.y)), 'rgba(255,240,220,0.07)');
  line(c, box(mx, 110, 460, 390), '#2A1F1A', 10, true);
  // The dumbbell rack along the wall, and hanging bags.
  for (const [rx, n] of [[mid - 1080, 9], [mid + 760, 6]] as const) {
    for (const y of [470, 520]) {
      c.fillStyle = '#1D1715';
      c.fillRect(rx, y + 18, n * 74, 9);
      for (let i = 0; i < n; i++) {
        const x = rx + 12 + i * 74;
        c.fillStyle = '#2A2422';
        c.fillRect(x + 10, y + 3, 34, 9);
        for (const e of [x, x + 40]) { c.fillStyle = '#15110F'; c.fillRect(e, y - 5, 15, 25); c.fillStyle = '#6E5B4C'; c.fillRect(e, y - 5, 15, 3); }
      }
    }
    c.fillStyle = '#1D1715';
    for (const x of [rx, rx + n * 74 - 10]) c.fillRect(x, 440, 10, 128);
  }
  for (const [x, len, red] of [[mid - 235, 250, true], [mid + 560, 205, false]] as const) {
    line(c, [P(x, 0), P(x, len - 40)], '#1A1412', 5);
    line(c, [P(x, len - 40), P(x - 24, len)], '#1A1412', 3);
    line(c, [P(x, len - 40), P(x + 24, len)], '#1A1412', 3);
    c.fillStyle = red ? '#8C3526' : '#33425A';
    c.beginPath();
    c.roundRect(x - 34, len, 68, 210, 20);
    c.fill();
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.beginPath();
    c.roundRect(x + 8, len, 26, 210, 20);
    c.fill();
    c.fillStyle = 'rgba(255,232,200,0.22)';
    c.fillRect(x - 26, len + 14, 7, 180);
    c.fillStyle = '#E8DCC6';
    c.fillRect(x - 34, len + 34, 68, 7);
  }
  floor(c, w, h, '#2B221D', '#7A5E49', 'rgba(24,16,12,0.34)', 210);
  // Mats and a wet shine on the rubber.
  for (const [x, ww] of [[mid - 1000, 620], [mid - 60, 520]] as const) fill(c, [P(x + 80, 590), P(x + ww - 60, 590), P(x + ww, 690), P(x - 20, 690)], 'rgba(30,58,62,0.4)');
  // The ceiling lamps and their light.
  for (const x of [mid - 820, mid - 330, mid + 160]) {
    c.fillStyle = '#1A1412';
    c.fillRect(x - 118, 34, 236, 15);
    glow(c, '#FFD9A0', 26, () => { c.fillStyle = '#FFF2D8'; c.fillRect(x - 106, 49, 212, 9); });
    cone(c, x, 58, 780, 230, 760, 0.22);
    light(c, x, 670, 330, [[0, `${lamp}0.2)`], [1, `${lamp}0)`]]);
  }
  // 염 at the back of the hall.
  light(c, mid + 640, 560, 760, [[0, `${ember}0.5)`], [0.5, `${ember}0.18)`], [1, `${ember}0)`]]);
  for (const [a, b, s] of [[P(mid + 420, 690), P(mid + 700, 610), 3], [P(mid + 700, 610), P(mid + 960, 650), 4], [P(mid + 640, 740), P(mid + 1010, 720), 8]] as const) crack(c, a, b, 9, 15, 3.4, '#F2572B', '#FFE0A8', s);
  sparks(c, mid + 100, w - 20, 120, 740, 60, 9);
  vignette(c, w, h, 0.62, 0.72);
}

/** 재개발 구역: emptied apartment blocks at dusk, the ground split with 염. */
function redevelopment(c: Ctx, w: number, h: number): void {
  const mid = w / 2;
  c.fillStyle = vgrad(c, 0, HORIZON + 40, [[0, '#22353F'], [0.4, '#5B5A58'], [0.7, '#B4694A'], [1, '#F0A05C']]);
  c.fillRect(0, 0, w, HORIZON + 40);
  light(c, mid - 420, 470, 620, [[0, 'rgba(255,214,140,0.55)'], [1, 'rgba(255,214,140,0)']]);
  // Long bars of cloud.
  const r = noise(12);
  for (let i = 0; i < 16; i++) {
    const x = r() * w - 200, y = 60 + r() * 340, ww = 260 + r() * 520;
    c.fillStyle = `rgba(${y > 220 ? '255,178,120' : '32,40,46'},${0.1 + r() * 0.14})`;
    c.beginPath();
    c.ellipse(x + ww / 2, y, ww / 2, 7 + r() * 12, 0, 0, Math.PI * 2);
    c.fill();
  }
  // Blocks: the far row pale with haze, the near row dark and broken open.
  const block = (x: number, top: number, ww: number, wall: string, hole: string, seed: number, broken: boolean, num?: string): void => {
    const b = noise(seed), edge: Pt[] = [P(x, HORIZON + 30), P(x, top)];
    if (broken) for (let k = 1; k < 9; k++) edge.push(P(x + (ww * k) / 9, top + (k > 4 ? (k - 4) * 26 : 0) + b() * 34));
    edge.push(P(x + ww, top + (broken ? 130 : 0)), P(x + ww, HORIZON + 30));
    fill(c, edge, wall);
    within(c, edge, () => {
      for (let y = top + 30; y < HORIZON; y += 46) for (let k = x + 16; k < x + ww - 26; k += 48) {
        const v = b();
        c.fillStyle = v > 0.93 ? '#FFC878' : hole;
        c.fillRect(k, y, 28, 24);
        c.fillStyle = 'rgba(255,220,180,0.12)';
        c.fillRect(k - 3, y + 26, 34, 3);
      }
    });
    if (num) {
      c.fillStyle = 'rgba(240,226,200,0.55)';
      c.font = "800 54px 'Big Shoulders', sans-serif";
      c.textAlign = 'left';
      c.fillText(num, x + 26, top + 150);
    }
    if (broken) for (let k = 5; k < 9; k++) line(c, [P(x + (ww * k) / 9, top + (k - 4) * 26 + 16), P(x + (ww * k) / 9 + 8, top + (k - 4) * 26 - 26)], wall, 3);
  };
  for (const [x, top, ww, s] of [[-40, 260, 250, 1], [260, 220, 230, 2], [560, 300, 210, 3], [900, 250, 260, 4], [1290, 210, 220, 5], [1640, 280, 260, 6], [2000, 230, 240, 7], [2260, 290, 240, 8]] as const) {
    block(mid - 1200 + x, top, ww, '#8A6554', 'rgba(70,52,48,0.7)', s, false);
  }
  // The crane.
  line(c, [P(mid + 190, HORIZON + 20), P(mid + 190, 90)], '#3A302C', 12);
  line(c, [P(mid - 60, 118), P(mid + 560, 96)], '#3A302C', 8);
  line(c, [P(mid + 190, 60), P(mid + 520, 97)], '#3A302C', 3);
  line(c, [P(mid + 190, 60), P(mid - 40, 116)], '#3A302C', 3);
  line(c, [P(mid + 470, 99), P(mid + 470, 260)], '#3A302C', 3);
  for (let y = 100; y < HORIZON; y += 34) line(c, [P(mid + 184, y), P(mid + 196, y + 17), P(mid + 184, y + 34)], '#5A4A42', 2);
  block(mid - 1240, 130, 420, '#4B3A36', '#1E1817', 31, false, '103');
  block(mid - 700, 210, 330, '#54403A', '#211A18', 32, true, '104');
  block(mid + 640, 150, 400, '#4A342E', '#241613', 33, true, '107');
  block(mid + 1080, 240, 300, '#43302B', '#241613', 34, true);
  light(c, mid + 850, 480, 520, [[0, `${ember}0.6)`], [1, `${ember}0)`]]);
  // The hoarding along the site, its cloth torn, and the notice painted on it.
  for (let i = 0; i < 12; i++) {
    const x = mid - 1230 + i * 172;
    if (i === 7 || i === 8) continue;
    fill(c, [P(x, 470 + (i % 3) * 5), P(x + 164, 474), P(x + 164, 582), P(x, 582)], i % 2 ? '#7E8C84' : '#93A096');
    c.fillStyle = 'rgba(30,24,22,0.28)';
    c.fillRect(x, 552, 164, 30);
    line(c, [P(x + 166, 462), P(x + 166, 590)], '#2C2421', 6);
  }
  c.fillStyle = '#A8321F';
  c.font = "900 58px 'Asta Sans', sans-serif";
  c.fillText('철 거', mid - 1010, 540);
  c.fillText('출입금지', mid - 520, 540);
  floor(c, w, h, '#2A201C', '#9A6C50', 'rgba(30,18,14,0.16)', 420);
  // Rubble and slabs.
  const g = noise(41);
  for (let i = 0; i < 70; i++) {
    const x = g() * w, y = HORIZON + 14 + g() * 210, s = 8 + g() * 30 * ((y - HORIZON) / 160 + 0.3);
    const slab = [P(x, y), P(x + s * 0.7, y - s * 0.55), P(x + s * 1.7, y - s * 0.3), P(x + s * 1.9, y + s * 0.25), P(x + s * 0.4, y + s * 0.35)];
    fill(c, slab, g() > 0.5 ? '#4A3A33' : '#5E493E');
    line(c, slab.slice(0, 3), 'rgba(255,206,160,0.4)', 1.6);
  }
  light(c, mid - 420, 640, 520, [[0, 'rgba(255,206,140,0.28)'], [1, 'rgba(255,206,140,0)']]);
  light(c, mid + 620, 660, 720, [[0, `${ember}0.5)`], [0.6, `${ember}0.12)`], [1, `${ember}0)`]]);
  for (const [a, b, s] of [[P(mid + 240, 720), P(mid + 560, 620), 3], [P(mid + 560, 620), P(mid + 820, 690), 5], [P(mid + 820, 690), P(mid + 1150, 610), 4], [P(mid + 560, 620), P(mid + 700, 575), 7], [P(mid + 460, 760), P(mid + 1000, 744), 8]] as const) {
    crack(c, a, b, 10, 18, 5, '#F2572B', '#FFE0A8', s);
  }
  // Smoke off the split ground.
  for (let i = 0; i < 14; i++) {
    const x = mid + 330 + g() * 800, y = 120 + g() * 420, s = 70 + g() * 130;
    light(c, x, y, s, [[0, 'rgba(40,28,26,0.26)'], [1, 'rgba(40,28,26,0)']]);
  }
  sparks(c, mid, w - 10, 80, 740, 90, 6);
  vignette(c, w, h, 0.5, 0.72);
}

/** The branch's dormitory: a lived-in common room, a lamp on, rain on the window. */
function dorm(c: Ctx, w: number, h: number): void {
  const mid = w / 2;
  c.fillStyle = vgrad(c, 0, HORIZON + 120, [[0, '#4A3A30'], [1, '#8A6A52']]);
  c.fillRect(0, 0, w, HORIZON + 120);
  // Panelling below, plain wall above.
  c.fillStyle = '#5E4636';
  c.fillRect(0, 470, w, 220);
  for (let x = 0; x < w; x += 92) line(c, [P(x, 476), P(x, 690)], 'rgba(30,20,14,0.35)', 3);
  line(c, [P(0, 470), P(w, 470)], '#A88465', 7);
  // The big window: the city after rain.
  const wx = mid - 760, wy = 96, ww = 560, wh = 340;
  c.fillStyle = vgrad(c, wy, wy + wh, [[0, '#1F4048'], [0.7, '#457579'], [1, '#C08A5E']]);
  c.fillRect(wx, wy, ww, wh);
  within(c, box(wx, wy, ww, wh), () => {
    const b = noise(3);
    for (let k = 0; k < 14; k++) {
      const x = wx + k * 42 - 10, bh = 70 + b() * 170;
      c.fillStyle = k % 3 ? '#1A3036' : '#24434A';
      c.fillRect(x, wy + wh - bh, 40, bh);
      for (let y = wy + wh - bh + 12; y < wy + wh - 6; y += 17) for (const o of [7, 22]) if (b() > 0.5) { c.fillStyle = b() > 0.4 ? '#FFD58F' : '#9ED0C8'; c.fillRect(x + o, y, 8, 9); }
    }
    for (let i = 0; i < 60; i++) { const x = wx + b() * ww, y = wy + b() * wh; line(c, [P(x, y), P(x - 5, y + 16 + b() * 26)], 'rgba(220,240,240,0.22)', 1.6); }
  });
  for (const x of [wx + ww / 3, wx + (2 * ww) / 3]) line(c, [P(x, wy), P(x, wy + wh)], '#2E221B', 9);
  line(c, box(wx, wy, ww, wh), '#2E221B', 16, true);
  line(c, [P(wx - 14, wy + wh + 12), P(wx + ww + 14, wy + wh + 12)], '#B08C6C', 9);
  // Curtains.
  for (const [x, s] of [[wx - 12, 1], [wx + ww + 12, -1]] as const) for (let i = 0; i < 5; i++) fill(c, [P(x - 34 * s + i * 18 * s, 78), P(x - 14 * s + i * 18 * s, 78), P(x - 26 * s + i * 13 * s, 520), P(x - 46 * s + i * 13 * s, 520)], i % 2 ? '#7E3A2A' : '#92472F');
  // A whiteboard with the month's hunts, a shelf of trophies and jars, towels on hooks.
  c.fillStyle = '#E6DCC8';
  c.fillRect(mid - 100, 150, 330, 210);
  line(c, box(mid - 100, 150, 330, 210), '#3A2C22', 9, true);
  c.fillStyle = '#A8321F';
  c.font = "800 30px 'Asta Sans', sans-serif";
  c.fillText('이번 달 출동', mid - 78, 192);
  for (let i = 0; i < 4; i++) { line(c, [P(mid - 76, 222 + i * 32), P(mid + 60 + ((i * 53) % 90), 222 + i * 32)], '#6A5B4C', 5); line(c, [P(mid + 178, 214 + i * 32), P(mid + 186, 224 + i * 32), P(mid + 204, 204 + i * 32)], i < 2 ? '#A8321F' : 'rgba(0,0,0,0.12)', 5); }
  c.fillStyle = '#3A2C22';
  c.fillRect(mid + 330, 300, 380, 13);
  for (const [x, hh, col] of [[350, 56, '#CFA54E'], [410, 40, '#8C3526'], [456, 66, '#CFA54E'], [530, 46, '#3E6C70'], [585, 34, '#E6DCC8'], [636, 58, '#33425A']] as const) { c.fillStyle = col; c.fillRect(mid + x, 300 - hh, 34, hh); c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(mid + x + 4, 304 - hh, 5, hh - 8); }
  for (const [x, col] of [[790, '#E6DCC8'], [880, '#3E9E8F'], [970, '#E2552B']] as const) { line(c, [P(mid + x + 26, 210), P(mid + x + 26, 226)], '#2E221B', 6); fill(c, [P(mid + x, 224), P(mid + x + 52, 224), P(mid + x + 56, 410), P(mid + x - 4, 402)], col); fill(c, [P(mid + x + 32, 224), P(mid + x + 52, 224), P(mid + x + 56, 410), P(mid + x + 34, 406)], 'rgba(0,0,0,0.2)'); }
  floor(c, w, h, '#3A2A20', '#A67C5C', 'rgba(40,24,16,0.3)', 150);
  // The sofa, a low table and a bench with a barbell.
  c.fillStyle = '#3E5B5A';
  c.beginPath(); c.roundRect(mid - 1000, 520, 560, 150, 22); c.fill();
  c.fillStyle = '#4F716E';
  c.beginPath(); c.roundRect(mid - 976, 596, 512, 80, 18); c.fill();
  c.fillStyle = '#32494A';
  for (const x of [mid - 1030, mid - 470]) { c.beginPath(); c.roundRect(x, 566, 62, 128, 18); c.fill(); }
  fill(c, [P(mid - 780, 560), P(mid - 700, 548), P(mid - 684, 622), P(mid - 766, 634)], '#CFA54E');
  c.fillStyle = '#1E1916';
  c.fillRect(mid + 560, 596, 430, 12);
  for (const x of [mid + 540, mid + 566, mid + 960, mid + 986]) { c.beginPath(); c.roundRect(x, 548, 18, 108, 6); c.fill(); }
  fill(c, [P(mid + 640, 640), P(mid + 900, 640), P(mid + 920, 672), P(mid + 620, 672)], '#8C3526');
  c.fillStyle = '#2A211C';
  for (const x of [mid + 660, mid + 870]) c.fillRect(x, 672, 14, 60);
  // Lamp light.
  light(c, mid - 380, 330, 700, [[0, `${lamp}0.42)`], [1, `${lamp}0)`]]);
  light(c, mid + 520, 260, 620, [[0, `${lamp}0.3)`], [1, `${lamp}0)`]]);
  light(c, mid - 250, 760, 620, [[0, `${lamp}0.2)`], [1, `${lamp}0)`]]);
  vignette(c, w, h, 0.35, 0.55);
}

/** A round paper lantern hanging from the ceiling at (x, y), `r` wide. */
function lantern(c: Ctx, x: number, y: number, r: number): void {
  line(c, [P(x, 0), P(x, y - r)], '#1A110C', 3);
  light(c, x, y, r * 4.2, [[0, `${lamp}0.26)`], [1, `${lamp}0)`]]);
  glow(c, '#FFC27A', 30, () => {
    c.fillStyle = '#FFD9A0';
    c.beginPath();
    c.ellipse(x, y, r, r * 1.12, 0, 0, Math.PI * 2);
    c.fill();
  });
  for (const k of [-0.55, 0, 0.55]) {
    c.strokeStyle = 'rgba(150,90,50,0.45)';
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(x, y, r * Math.abs(k || 0.02), r * 1.12, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.fillStyle = '#3A2418';
  c.fillRect(x - r * 0.42, y - r * 1.2, r * 0.84, 7);
  c.fillRect(x - r * 0.42, y + r * 1.08, r * 0.84, 7);
}

/** Soft puffs of steam: `n` pale clouds between x0..x1 and y0..y1, fixed in place. */
function steam(c: Ctx, x0: number, x1: number, y0: number, y1: number, n: number, seed: number, alpha: number): void {
  const r = noise(seed);
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), s = 60 + r() * 150;
    light(c, x, y, s, [[0, `rgba(255,240,226,${alpha * (0.5 + r() * 0.5)})`], [1, 'rgba(255,240,226,0)']]);
  }
}

/**
 * 찜질방: the 불가마 room of a bathhouse at night. Wooden walls, the clay dome of the kiln on the
 * enemies' side with its arched mouth glowing, mats and wooden pillows on the warm floor, steam.
 */
function sauna(c: Ctx, w: number, h: number): void {
  const mid = w / 2;
  // Walls of narrow pine boards, darker toward the low ceiling.
  c.fillStyle = vgrad(c, 0, HORIZON, [[0, '#24170F'], [0.3, '#4A3122'], [1, '#76523A']]);
  c.fillRect(0, 0, w, HORIZON);
  const r = noise(51);
  for (let x = -20; x < w; x += 56) {
    const v = r();
    c.fillStyle = v > 0.72 ? 'rgba(255,214,170,0.07)' : v < 0.3 ? 'rgba(0,0,0,0.13)' : 'rgba(0,0,0,0.04)';
    c.fillRect(x + 2, 92, 52, HORIZON - 92);
    line(c, [P(x, 92), P(x, HORIZON)], 'rgba(28,16,10,0.55)', 2.4);
    for (let k = 0; k < 3; k++) {
      const gx = x + 9 + r() * 36;
      line(c, [P(gx, 110 + r() * 90), P(gx + 5, 300 + r() * 80), P(gx - 3, HORIZON)], 'rgba(40,24,14,0.2)', 1.3);
    }
    if (r() > 0.6) {
      const ky = 160 + r() * 300;
      c.fillStyle = 'rgba(40,22,12,0.35)';
      c.beginPath();
      c.ellipse(x + 28, ky, 6, 9, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
  // The low ceiling: dark beams over the boards.
  c.fillStyle = '#1B120C';
  c.fillRect(0, 0, w, 92);
  for (let x = 40; x < w; x += 300) {
    c.fillStyle = '#2C1E15';
    c.fillRect(x, 0, 60, 92);
  }
  line(c, [P(0, 94), P(w, 94)], '#8C6646', 6);
  // A rail along the wall, and the shelf of towels rolled into lamb heads and baskets of baked eggs.
  line(c, [P(0, 420), P(w, 420)], '#9A7250', 7);
  line(c, [P(0, 427), P(w, 427)], 'rgba(20,12,8,0.5)', 3);
  const shelf = mid - 1060;
  c.fillStyle = '#3A271B';
  c.fillRect(shelf, 300, 420, 14);
  c.fillRect(shelf, 400, 420, 14);
  for (let i = 0; i < 5; i++) {
    const x = shelf + 30 + i * 78, col = i % 2 ? '#F2E6D6' : '#E8C9B0';
    for (const [y, s] of [[300, 1], [400, 1]] as const) {
      if (y === 400 && i > 2) continue;
      fill(c, [P(x - 30 * s, y), P(x - 26 * s, y - 34), P(x + 26 * s, y - 34), P(x + 30 * s, y)], col);
      c.fillStyle = col;
      for (const ex of [-18, 18]) { c.beginPath(); c.arc(x + ex, y - 34, 11, 0, Math.PI * 2); c.fill(); }
      line(c, [P(x - 20, y - 14), P(x + 20, y - 14)], 'rgba(120,80,60,0.35)', 2);
    }
  }
  for (const x of [shelf + 270, shelf + 350]) {
    fill(c, [P(x - 34, 400), P(x - 28, 364), P(x + 28, 364), P(x + 34, 400)], '#8A5A32');
    for (let k = 0; k < 4; k++) { c.fillStyle = k % 2 ? '#C79A6E' : '#A9784E'; c.beginPath(); c.ellipse(x - 18 + k * 12, 360, 9, 7, 0, 0, Math.PI * 2); c.fill(); }
    line(c, [P(x - 32, 380), P(x + 32, 380)], 'rgba(40,20,10,0.4)', 2);
  }
  // The temperature board by the kiln: a wooden plate, its words burned in.
  const bx = mid - 330, by = 150;
  c.fillStyle = '#C79A6A';
  c.fillRect(bx, by, 300, 150);
  line(c, box(bx, by, 300, 150), '#3A2418', 8, true);
  c.save();
  c.textAlign = 'center';
  c.fillStyle = '#4A2414';
  c.font = "900 52px 'Asta Sans', sans-serif";
  c.fillText('불가마', bx + 150, by + 66);
  c.fillStyle = '#A8321F';
  c.font = "800 44px 'Big Shoulders', sans-serif";
  c.fillText('88°C', bx + 150, by + 124);
  c.restore();
  // The kiln: a dome of clay and brick rising from the floor, its arched mouth white-hot.
  const kx = mid + 600, kw = 520, ktop = 150, base = HORIZON + 40;
  light(c, kx, 380, 760, [[0, `${ember}0.42)`], [0.5, `${ember}0.14)`], [1, `${ember}0)`]]);
  const dome: Pt[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = Math.PI + (i / 40) * Math.PI;
    dome.push(P(kx + Math.cos(a) * kw, base + Math.sin(a) * (base - ktop)));
  }
  fill(c, dome, vgrad(c, ktop, base, [[0, '#7A4A30'], [0.5, '#9A5E3A'], [1, '#6A3E26']]));
  within(c, dome, () => {
    const b = noise(53);
    for (let y = base - 22, row = 0; y > ktop - 10; y -= 26, row++) {
      const half = Math.sqrt(Math.max(0, 1 - ((base - y) / (base - ktop)) ** 2)) * kw;
      for (let x = kx - half - 40 + (row % 2) * 30; x < kx + half + 40; x += 60) {
        const v = b();
        c.fillStyle = v > 0.75 ? 'rgba(255,200,150,0.12)' : v < 0.3 ? 'rgba(30,12,6,0.22)' : 'rgba(30,12,6,0.08)';
        c.fillRect(x + 2, y + 2, 56, 22);
      }
      line(c, [P(kx - half, y), P(kx + half, y)], 'rgba(40,18,8,0.4)', 2);
    }
    // Lit from its own mouth, shaded at the far edges.
    light(c, kx, base - 60, 420, [[0, 'rgba(255,150,70,0.5)'], [1, 'rgba(255,150,70,0)']]);
    const side = c.createLinearGradient(kx - kw, 0, kx + kw, 0);
    side.addColorStop(0, 'rgba(20,10,6,0.5)');
    side.addColorStop(0.32, 'rgba(20,10,6,0)');
    side.addColorStop(0.68, 'rgba(20,10,6,0)');
    side.addColorStop(1, 'rgba(20,10,6,0.55)');
    c.fillStyle = side;
    c.fillRect(kx - kw, ktop, 2 * kw, base - ktop);
  });
  line(c, dome, '#3A1E12', 6);
  // The mouth: soot round the arch, burlap hung half across, the coals inside.
  const mw = 150, mtop = base - 300;
  const arch = (k: number): Pt[] => {
    const pts: Pt[] = [P(kx - mw * k, base)];
    for (let i = 0; i <= 24; i++) {
      const a = Math.PI + (i / 24) * Math.PI;
      pts.push(P(kx + Math.cos(a) * mw * k, mtop + mw * k * 0.9 + Math.sin(a) * mw * 0.9 * k));
    }
    pts.push(P(kx + mw * k, base));
    return pts;
  };
  fill(c, arch(1.28), 'rgba(26,12,8,0.55)');
  fill(c, arch(1.12), '#4A2414');
  glow(c, '#FF883E', 60, () => fill(c, arch(1), vgrad(c, mtop, base, [[0, '#FF7A30'], [0.45, '#FFB45E'], [1, '#FFF1C4']])));
  within(c, arch(1), () => {
    light(c, kx, base - 20, 160, [[0, 'rgba(255,255,236,0.9)'], [1, 'rgba(255,255,236,0)']]);
    const coal = noise(57);
    for (let i = 0; i < 26; i++) {
      const x = kx - mw + coal() * mw * 2, y = base - 10 - coal() * 46, s = 10 + coal() * 18;
      fill(c, [P(x, y - s * 0.5), P(x + s, y - s * 0.3), P(x + s * 0.8, y + s * 0.4), P(x - s * 0.2, y + s * 0.3)], coal() > 0.5 ? '#C8401E' : '#7A1C12');
    }
  });
  line(c, [P(kx - mw * 1.12, mtop + 46), P(kx + mw * 0.3, mtop + 30)], '#3A2418', 7);
  for (let i = 0; i < 4; i++) {
    const x = kx - mw * 1.05 + i * 42, len = 150 - i * 22;
    fill(c, [P(x, mtop + 50 - i * 6), P(x + 40, mtop + 44 - i * 6), P(x + 36 + (i % 2) * 6, mtop + 50 + len), P(x + 4, mtop + 56 + len)], i % 2 ? '#8C6A44' : '#A07C50');
    line(c, [P(x + 8, mtop + 60), P(x + 10, mtop + 40 + len)], 'rgba(60,40,20,0.35)', 2);
  }
  // The second, smaller kiln at the far right.
  const k2 = mid + 1150, k2w = 260, k2top = 330;
  const dome2: Pt[] = [];
  for (let i = 0; i <= 30; i++) { const a = Math.PI + (i / 30) * Math.PI; dome2.push(P(k2 + Math.cos(a) * k2w, base + Math.sin(a) * (base - k2top))); }
  fill(c, dome2, vgrad(c, k2top, base, [[0, '#5E3A26'], [1, '#4A2C1C']]));
  line(c, dome2, '#2E180E', 5);
  glow(c, '#FF883E', 30, () => { c.fillStyle = '#E8642C'; c.beginPath(); c.roundRect(k2 - 60, base - 120, 120, 120, [60, 60, 0, 0]); c.fill(); });
  // The floor: warm oiled paper over heated stone, with woven mats and wooden pillows.
  floor(c, w, h, '#3A2216', '#8E6242', 'rgba(40,22,12,0.22)', 260);
  const mats: [number, number, number][] = [[mid - 1080, 600, 380], [mid - 600, 612, 360], [mid - 130, 600, 300]];
  for (const [x, y, ww] of mats) {
    const mat = [P(x + 40, y), P(x + ww + 10, y), P(x + ww + 70, y + 120), P(x - 30, y + 120)];
    fill(c, mat, '#7A6A3A');
    within(c, mat, () => { for (let k = 0; k < 14; k++) line(c, [P(x - 40, y + k * 9), P(x + ww + 80, y + k * 9)], k % 2 ? 'rgba(60,46,20,0.5)' : 'rgba(200,180,110,0.25)', 3); });
    line(c, mat, '#4A3A1C', 4, true);
    fill(c, [P(x + 60, y + 18), P(x + 150, y + 18), P(x + 158, y + 48), P(x + 52, y + 48)], '#A8784A');
    fill(c, [P(x + 52, y + 48), P(x + 158, y + 48), P(x + 158, y + 60), P(x + 52, y + 60)], '#6E4A2C');
  }
  // Light: the lanterns over the party, the kiln's glow over the floor, steam over everything.
  for (const x of [mid - 900, mid - 420, mid + 40]) lantern(c, x, 190, 34);
  light(c, mid - 500, 700, 620, [[0, `${lamp}0.16)`], [1, `${lamp}0)`]]);
  light(c, kx, 700, 760, [[0, `${ember}0.45)`], [0.55, `${ember}0.12)`], [1, `${ember}0)`]]);
  steam(c, mid - 1100, mid + 300, 200, 560, 16, 61, 0.1);
  steam(c, mid + 200, w, 120, 640, 22, 67, 0.16);
  sparks(c, mid + 250, w - 40, 160, 720, 48, 71);
  vignette(c, w, h, 0.6, 0.7);
}

/**
 * 야구장: a closed ballpark at night. Empty stands and dark seats, the floodlights half on, the
 * outfield wall, mown grass and the mound, and a red haze of 염 over the enemies' side.
 */
function ballpark(c: Ctx, w: number, h: number): void {
  const mid = w / 2;
  c.fillStyle = vgrad(c, 0, HORIZON, [[0, '#050913'], [0.45, '#0B1730'], [1, '#1A2C48']]);
  c.fillRect(0, 0, w, HORIZON);
  const s = noise(81);
  for (let i = 0; i < 70; i++) {
    const x = s() * w, y = s() * 200, a = 0.2 + s() * 0.5;
    c.fillStyle = `rgba(220,232,255,${a})`;
    c.fillRect(x, y, 2, 2);
  }
  light(c, mid + 760, 420, 980, [[0, 'rgba(255,72,48,0.42)'], [0.5, 'rgba(255,72,48,0.12)'], [1, 'rgba(255,72,48,0)']]);
  // The stands: a bowl of rows rising behind the outfield, seats in blocks, aisles of steps.
  const top = (x: number): number => 214 + Math.abs(x - mid) * 0.05;
  const bowl: Pt[] = [P(0, 440)];
  for (let x = 0; x <= w; x += 40) bowl.push(P(x, top(x)));
  bowl.push(P(w, 440));
  fill(c, bowl, vgrad(c, 200, 440, [[0, '#0E1A2C'], [1, '#18283E']]));
  within(c, bowl, () => {
    const b = noise(83);
    for (let y = 226, row = 0; y < 440; y += 15, row++) {
      for (let x = (row % 2) * 9; x < w; x += 18) {
        const block = Math.floor((x + 90) / 300);
        const col = block === 5 ? '#B4562E' : block % 2 ? '#1F4E63' : '#24425E';
        c.fillStyle = b() > 0.96 ? '#5C7A90' : col;
        c.fillRect(x, y, 14, 8);
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.fillRect(x, y + 8, 14, 3);
      }
    }
    for (let x = 60; x < w; x += 300) {
      fill(c, [P(x - 14, 200), P(x + 14, 200), P(x + 20, 440), P(x - 20, 440)], '#0C1522');
      for (let y = 230; y < 440; y += 15) line(c, [P(x - 16, y), P(x + 16, y)], 'rgba(120,150,180,0.18)', 1.5);
    }
    // The upper deck's shadow and a cold sheen where the lights fall.
    c.fillStyle = vgrad(c, 200, 300, [[0, 'rgba(4,8,16,0.75)'], [1, 'rgba(4,8,16,0)']]);
    c.fillRect(0, 200, w, 100);
    light(c, mid - 640, 330, 520, [[0, 'rgba(190,220,255,0.16)'], [1, 'rgba(190,220,255,0)']]);
  });
  line(c, bowl.slice(1, -1), '#2E4560', 4);
  // The scoreboard, far off over the stands in the middle: low, small and dim, so it stays clear of
  // the HUD in the top-left corner and of the enemies' intent badges below it, and its figures never
  // read as the screen's own. It ends left of x 1180: 구장의 주인's floodlight horns rise over the
  // boss slot from about x 1200 (battleLayout ENEMY_SLOTS[1]), and the front card's head stops near
  // x 890, so it sits in the gap between them.
  const sx = mid - 30, sy = 98, sw = 244, sh = 66;
  c.fillStyle = '#060B14';
  c.fillRect(sx, sy, sw, sh);
  line(c, box(sx, sy, sw, sh), '#22354B', 4, true);
  c.fillStyle = '#0E1828';
  c.fillRect(sx + sw / 2 - 10, sy + sh, 20, 244 - sy - sh);
  c.save();
  c.font = "700 18px 'Big Shoulders', sans-serif";
  c.textAlign = 'center';
  for (let i = 0; i < 9; i++) {
    const x = sx + 70 + i * 19;
    for (const [row, y] of [[0, sy + 28], [1, sy + 55]] as const) {
      const lit = i < 7;
      c.fillStyle = lit ? 'rgba(255,180,98,0.42)' : 'rgba(255,180,98,0.1)';
      c.fillText(lit ? (row === 0 && i === 4 ? '1' : '0') : '-', x, y);
    }
  }
  c.textAlign = 'left';
  c.fillStyle = 'rgba(154,184,214,0.38)';
  c.fillText('HOME', sx + 10, sy + 28);
  c.fillText('AWAY', sx + 10, sy + 55);
  c.restore();
  // Floodlight towers: banks of lamps, most on and cold, the one over the enemies red with 염.
  const tower = (x: number, y: number, cols: number, tint: string, dead: number): void => {
    line(c, [P(x, y + 90), P(x - 10, 440)], '#0A1220', 16);
    line(c, [P(x - 6, y + 90), P(x - 14, 440)], 'rgba(120,150,190,0.25)', 2);
    const bw = cols * 34 + 16;
    c.fillStyle = '#0A1220';
    c.fillRect(x - bw / 2, y, bw, 100);
    for (let r2 = 0; r2 < 3; r2++) for (let k = 0; k < cols; k++) {
      const on = (r2 * cols + k) % 7 !== dead;
      const lx = x - bw / 2 + 10 + k * 34, ly = y + 8 + r2 * 31;
      if (on) glow(c, tint, 18, () => { c.fillStyle = '#F4FAFF'; c.fillRect(lx, ly, 26, 22); });
      else { c.fillStyle = '#1A2436'; c.fillRect(lx, ly, 26, 22); }
    }
    light(c, x, y + 50, 260, [[0, tint.replace('rgb(', 'rgba(').replace(')', ',0.35)')], [1, tint.replace('rgb(', 'rgba(').replace(')', ',0)')]]);
  };
  tower(mid - 380, 40, 5, 'rgb(190,225,255)', 3);
  tower(mid + 930, 30, 5, 'rgb(255,120,90)', 1);
  cone(c, mid - 380, 140, 900, 160, 900, 0.08, 'rgba(200,230,255,');
  // The outfield wall: dark padding, a yellow line on top, the distance to centre field marked faintly
  // (it stands behind the party's cards; a mark by the screen's left edge read as a HUD number).
  c.fillStyle = vgrad(c, 440, HORIZON, [[0, '#123A3A'], [1, '#0A2426']]);
  c.fillRect(0, 440, w, HORIZON - 440);
  for (let x = 0; x < w; x += 160) line(c, [P(x, 446), P(x, HORIZON)], 'rgba(0,0,0,0.35)', 3);
  line(c, [P(0, 442), P(w, 442)], '#E8C24A', 6);
  c.save();
  c.font = "800 46px 'Big Shoulders', sans-serif";
  c.textAlign = 'center';
  c.fillStyle = 'rgba(232,240,248,0.4)';
  c.fillText('122', mid - 60, 520);
  c.restore();
  // The field: mown stripes of cold grass running to the wall, the dirt of the infield, the mound.
  c.fillStyle = vgrad(c, HORIZON, h, [[0, '#123026'], [1, '#081A15']]);
  c.fillRect(0, HORIZON, w, h - HORIZON);
  within(c, box(0, HORIZON, w, h - HORIZON), () => {
    const vx = mid, vy = HORIZON - 300;
    for (let k = -12; k < 12; k += 2) {
      const a = vx + k * 170, b2 = vx + (k + 1) * 170;
      fill(c, [P(vx + (a - vx) * 0.4, HORIZON), P(vx + (b2 - vx) * 0.4, HORIZON), P(vx + (b2 - vx) * 1.9, h + (h - vy) * 0.1), P(vx + (a - vx) * 1.9, h + (h - vy) * 0.1)], 'rgba(120,200,160,0.06)');
    }
    const dirt: Pt[] = [];
    for (let i = 0; i <= 40; i++) { const a = Math.PI * (1 + i / 40); dirt.push(P(mid - 100 + Math.cos(a) * 1500, h + 360 + Math.sin(a) * 520)); }
    fill(c, dirt, vgrad(c, h - 160, h, [[0, '#4A3428'], [1, '#2A1C16']]));
    line(c, dirt, 'rgba(160,120,90,0.35)', 3);
    line(c, [P(mid - 1240, h + 40), P(mid - 380, HORIZON + 8)], 'rgba(236,240,244,0.55)', 5);
    const mx = mid + 140, my = 650;
    c.fillStyle = '#6A4A36';
    c.beginPath(); c.ellipse(mx, my, 220, 46, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(176,136,104,0.45)'; c.lineWidth = 4; c.stroke();
    c.fillStyle = 'rgba(255,220,190,0.14)';
    c.beginPath(); c.ellipse(mx - 20, my - 10, 150, 24, 0, 0, Math.PI * 2); c.fill();
    // The pitcher's plate, faint so it reads as part of the mound and not as a mark on the screen.
    c.fillStyle = 'rgba(237,239,242,0.28)';
    c.fillRect(mx - 22, my - 7, 44, 6);
    fill(c, [P(mid - 260, 600), P(mid - 226, 592), P(mid - 196, 600), P(mid - 228, 608)], '#E4E8EC');
  });
  // 염 creeping over the infield from the enemies' side.
  light(c, mid + 700, 640, 760, [[0, 'rgba(255,74,52,0.38)'], [0.6, 'rgba(255,74,52,0.1)'], [1, 'rgba(255,74,52,0)']]);
  for (const [a, b, sd] of [[P(mid + 260, 740), P(mid + 560, 660), 5], [P(mid + 560, 660), P(mid + 900, 700), 6], [P(mid + 520, 800), P(mid + 1040, 770), 7]] as const) {
    crack(c, a, b, 9, 15, 3.6, '#F2402B', '#FFD0A0', sd);
  }
  for (let i = 0; i < 12; i++) {
    const x = mid + 300 + s() * 900, y = 260 + s() * 380, rr = 90 + s() * 160;
    light(c, x, y, rr, [[0, 'rgba(120,20,24,0.2)'], [1, 'rgba(120,20,24,0)']]);
  }
  sparks(c, mid + 200, w - 20, 120, 740, 50, 87);
  vignette(c, w, h, 0.55, 0.72);
}

const STAGES: Record<string, (c: Ctx, w: number, h: number) => void> = { gym, redevelopment, dorm, sauna, ballpark };

/**
 * The courts and halls that end in 구장 but are no ballpark: 축구장, 농구장, 배구장, 족구장, 탁구장,
 * 당구장, 피구장, 정구장. The same letters as the story picture's row (data/backdrops.json
 * bg_ballpark_night), so the drawing and the picture agree on what is a ballpark.
 */
const NOT_BALLPARK = '[축농배족탁당피정]구장';
/** 구장 on its own: a ballpark, not one of NOT_BALLPARK. */
const BALLPARK = `(?<!${NOT_BALLPARK.slice(0, -2)})구장`;

/**
 * Words in a scene's background note, and the drawing that shows such a place (null: none does, and
 * the story shows the street); the first match wins. Outside a building, a dormitory, a gym or the
 * branch (its front, its door or entrance, its outside) there is no inside drawing: the street. The
 * jjimjilbang and the ballpark are drawn as a whole, their front and entrance too ('찜질방 입구, 낮',
 * '폐장한 야구장 앞, 밤'), as their story pictures stand for every part of them (data/backdrops.json
 * bg_jjimjilbang, bg_ballpark_night) and the drawing takes their place until those are installed
 * (spec 2026-12-26-chapter-advance-design §2). A rooftop is the open city under the sky: the street's drawing.
 */
const PLACE_WORDS: readonly (readonly [RegExp, string | null])[] = [
  [/재개발/, 'redevelopment'],
  [/옥상/, 'redevelopment'],
  [/찜질방|불가마|사우나|한증막/, 'sauna'],
  // As the picture's row: a note that names one of NOT_BALLPARK anywhere is no ballpark (its 관중석 neither).
  [new RegExp(`^(?!.*${NOT_BALLPARK}).*(야구장|${BALLPARK}|관중석|더그아웃|마운드)`), 'ballpark'],
  [/(건물|헬스장|숙소|지부)( 건물)? ?(앞|입구|정문|밖|바깥|외관)/, null],
  [/헬스장|머슬팩토리|훈련실|운동/, 'gym'],
  [/숙소|공용실|복도|사무실|지부/, 'dorm'],
];

/**
 * The drawing for a story background described in words ("숙소 공용실, 밤 11시"), or null when none fits.
 * @example placeOf('헬스장 내부. 붉은 아지랑이') // 'gym'
 */
export function placeOf(text: string): string | null {
  return PLACE_WORDS.find(([words]) => words.test(text))?.[1] ?? null;
}

/**
 * True when the background note asks for darkness, not a place.
 * @example isDark('검은 화면') // true
 */
export function isDark(text: string): boolean {
  return /검은 (화면|배경)|암전/.test(text);
}

/** The places there are drawings of. */
export const STAGE_NAMES: readonly string[] = Object.keys(STAGES);

/**
 * Stages drawn as another place until their own picture `bg_<stage>` comes: the 전담 의뢰 (통합 14)
 * at the old ring is fought in a gym.
 */
export const STAGE_LOOKS: Readonly<Record<string, string>> = { old_ring: 'gym' };

/**
 * The drawn place (STAGE_NAMES) that shows stage `name`: itself when there is a drawing of it, a
 * STAGE_LOOKS stand-in, else the street.
 * @example stageLook('old_ring') // 'gym'
 */
export function stageLook(name: string): string {
  if (Object.hasOwn(STAGES, name)) return name;
  return Object.hasOwn(STAGE_LOOKS, name) ? STAGE_LOOKS[name] : 'redevelopment';
}

/** Paints place `name` over `w` x `h` world px, the safe area in the middle (an unknown name: the street; stageLook). */
export function paintStage(c: Ctx, name: string, w: number, h: number): void {
  STAGES[stageLook(name)](c, w, h);
}
