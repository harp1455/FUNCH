// Battle frame-time measurement (tools/perf/README.md): plays the same hunt in the single-file
// build at each CPU throttle, with instrument.js injected, and writes one raw recording and one
// summary per throttle, then prints the summary table.
//
//   npm run build:single
//   node tools/perf/battle-perf.cjs --label after --rates 1,4,6
//   node tools/perf/analyze.cjs --table tools/perf/out/base-6x.summary.json tools/perf/out/after-6x.summary.json
//
// Options (all optional):
//   --label <name>     file name prefix                                  (run)
//   --rates 1,4,6      CDP CPU throttling rates, one browser per rate     (1,4,6)
//   --clamp <n>        GPU-light: canvas backing store 1/n per axis, 0 = full size (4)
//   --vp phone|literal|desktop  phone = CSS 923x415 @2.6 touch (a 2400x1080 phone) (phone)
//   --manual <n>       player turns per battle before AUTO goes on      (3)
//   --battles <n>      battles of the hunt to play                       (3)
//   --speed 1|2        the battle speed AUTO plays at (2 = the 2x plate) (1)
//   --party <n>        the first n characters of the roster in the party (5; 2 = the starting
//                      pair taeho and ijun; 1 = taeho alone, for the most cut-ins per battle)
//   --build <file>     the single-file build to open                     (dist-single/index.html)
//   --out <dir>        where recordings go (git-ignored)                 (tools/perf/out)
//   --browser <exe>    Chromium to use; else PAGE_SHOT_BROWSER, else .claude/scripts/page-shot.sh --which
//
// The scenario: a v3 save in which every character has joined (their join flags set), with the first
// five (--party) in the party; ?scene=Lobby&seed=1; 출격 →
// 출격 → 다음 전투; in each battle, <manual> player turns (wait 600 ms, tap the first usable skill,
// then the first living enemy), then AUTO at 1x from the next player turn; the first augment card between battles. The seed
// fixes every roll, so every build and throttle plays the same fight.
'use strict';
const { chromium } = require('playwright');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { summarize, table } = require('./analyze.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const opt = (() => {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
  return {
    label: o.label || 'run', rates: (o.rates || '1,4,6').split(',').map(Number), clamp: Number(o.clamp ?? 4), vp: o.vp || 'phone',
    manual: Number(o.manual ?? 3), battles: Number(o.battles ?? 3), speed: Number(o.speed ?? 1), party: Number(o.party ?? 5), build: path.resolve(ROOT, o.build || 'dist-single/index.html'),
    out: path.resolve(ROOT, o.out || 'tools/perf/out'), browser: o.browser,
  };
})();
const VP = {
  phone: { viewport: { width: 923, height: 415 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true },
  literal: { viewport: { width: 2400, height: 1080 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
}[opt.vp];

function browserPath() {
  if (opt.browser) return opt.browser;
  if (process.env.PAGE_SHOT_BROWSER) return process.env.PAGE_SHOT_BROWSER;
  const script = path.join(ROOT, '.claude/scripts/page-shot.sh');
  if (!fs.existsSync(script)) return undefined;
  const r = spawnSync('bash', [script, '--which'], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : undefined;
}

const characters = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/base/characters.json'), 'utf8'));
const roster = Object.keys(characters);
const zero = Object.fromEntries(roster.map(id => [id, 0]));
// Every join flag the cast waits on, so the save's roster is not cut back to the starting pair: a
// v2 save, or a v3 one without these flags, keeps only the characters who have joined (perf
// review F-03: --party 5 measured two).
const joinFlags = [...new Set(Object.values(characters).flatMap(c => (c.joins || []).filter(j => j.kind === 'flag').map(j => j.id)))];
const SAVE = JSON.stringify({
  version: 3, chapter: 'ch1', questsDone: [], flags: joinFlags, seenScenes: ['prologue_world', 'ch1_intro'], affection: { ...zero },
  upgradeLevels: {}, sceneBonuses: {}, outfit: {}, party: roster.slice(0, opt.party), roster, exp: { ...zero }, currency: 0, playerName: '한결',
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The few fields of window.game.state the driver reads (a small read keeps the poll's own cost low). */
function pollState() {
  const P = window.__perf, t = performance.now();
  if (!window.game || !window.game.state) return null;
  const s = window.game.state;
  const b = s.battle, a = s.augment;
  const out = {
    scene: s.scene, view: s.view,
    lobby: s.lobby && { ready: s.lobby.ready, sortie: s.lobby.buttons.sortie.rect },
    party: s.party && { ready: s.party.ready, cta: s.party.cta.rect },
    run: s.run && { ready: s.run.ready, cta: s.run.cta.rect },
    result: s.result && { ready: s.result.ready },
    augment: a && { ready: a.ready, cards: a.cards, selected: a.selected, cta: a.cta.rect },
    battle: b && {
      ready: b.ready, awaiting: b.awaiting, armed: b.armed, result: b.result, auto: b.auto,
      units: b.units.map(u => ({ uid: u.uid, side: u.side, hp: u.hp })),
      skills: b.targets.skills, enemies: b.targets.enemies, allies: b.targets.allies, autoBtn: b.targets.auto.rect,
      speed: b.speed, fastBtn: b.targets.fast.rect,
    },
  };
  if (P && P.recording) P.marks.push({ n: 'driver.poll', t, d: performance.now() - t, f: P.frameNo, ph: P.phase });
  return out;
}

async function runAt(rate, exe) {
  const label = `${opt.label}-${rate}x`;
  const log = (...a) => console.log(`[${label}]`, ...a);
  const browser = await chromium.launch({
    executablePath: exe, headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const ctx = await browser.newContext(VP);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  // The save goes in from another page of the same file:// origin (tests/integration/game.ts seed()).
  await page.goto(pathToFileURL(path.join(ROOT, 'data/config.json')).href);
  await page.evaluate(s => localStorage.setItem('funch.save', s), SAVE);
  await page.addInitScript({ path: path.join(__dirname, 'instrument.js') });
  // Past the 19+ question (the seam src/core/adultCheck.ts reads; tests/integration/game.ts adult()).
  await page.addInitScript(() => { window.__funchAdult = true; });
  // No battle guides (the seam window.__funchGuide, BattleScene): the measured battles do not hold.
  await page.addInitScript(() => { window.__funchGuide = false; });
  await page.goto(`${pathToFileURL(opt.build).href}?scene=Lobby&seed=1${opt.clamp > 1 ? `&perfclamp=${opt.clamp}` : ''}`);
  const cdp = await ctx.newCDPSession(page);

  const state = () => page.evaluate(pollState);
  const until = async (fn, timeout, what, every = 120) => {
    const t0 = Date.now();
    for (;;) {
      const s = await state().catch(() => null);
      if (s && fn(s)) return s;
      if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${what}: scene=${s && s.scene}`);
      await sleep(every);
    }
  };
  const ready = (s, scene) => s.scene === scene && s[scene.toLowerCase()] && s[scene.toLowerCase()].ready === true;
  const tap = async r => {
    const s = await state();
    const box = await page.locator('#game').boundingBox();
    const k = box.width / s.view.w;
    const x = box.x + (r.x + r.w / 2 - s.view.x) * k, y = box.y + (r.y + r.h / 2 - s.view.y) * k;
    if (VP.hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  };
  const phase = p => page.evaluate(p => { window.__perf.phase = p; window.__perf.mark('phase', p); }, p);
  const mark = (n, a) => page.evaluate(([n, a]) => window.__perf.mark(n, a), [n, a]);

  let s = await until(st => ready(st, 'Lobby'), 60000, 'the lobby');
  await page.evaluate(() => window.__perf.reset());
  if (rate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await phase('lobby-idle');
  await sleep(1500);
  await tap(s.lobby.sortie);
  s = await until(st => ready(st, 'Party'), 60000, 'the party screen');
  await tap(s.party.cta);
  s = await until(st => ready(st, 'Run'), 60000, 'the run hub');
  await sleep(800);
  let battleNo = 0, allies = null;
  for (;;) {
    battleNo++;
    await phase(`b${battleNo}-enter`);
    await tap(s.run.cta);
    s = await until(st => ready(st, 'Battle'), 60000, 'the battle');
    if (allies === null) allies = s.battle.units.filter(u => u.side === 'ally').length;
    let acts = 0;
    while (acts < opt.manual) {
      s = await until(st => st.scene !== 'Battle' || (st.battle && (st.battle.awaiting || st.battle.result !== 'ongoing')), 120000, 'the player turn');
      if (s.scene !== 'Battle' || s.battle.result !== 'ongoing') break;
      await phase(`b${battleNo}-manual-${acts}-wait`);
      await sleep(600); // a player reads the board
      await phase(`b${battleNo}-manual-${acts}`);
      s = await state();
      const skill = s.battle.skills.find(c => c.enabled);
      if (!skill) { log('no usable skill'); break; }
      await mark('driver.tapSkill', skill.id);
      await tap(skill.rect);
      s = await until(st => st.battle && (st.battle.armed !== null || !st.battle.awaiting), 20000, 'the armed skill');
      if (s.battle.armed) {
        const enemy = s.battle.units.find(u => u.side === 'enemy' && u.hp > 0 && s.battle.enemies[u.uid]);
        const ally = s.battle.units.find(u => u.side === 'ally' && u.hp > 0);
        await sleep(300);
        await mark('driver.tapTarget', enemy ? enemy.uid : ally.uid);
        await tap(enemy ? s.battle.enemies[enemy.uid] : s.battle.allies[ally.uid]);
      }
      s = await until(st => st.battle && !st.battle.awaiting, 20000, 'the action');
      acts++;
    }
    // The last manual action plays out first: AUTO goes on at the next player turn, or not at all
    // when that action won (its result shows only once its hit lands; without this wait AUTO was
    // sometimes tapped in a won battle's last moment and stayed on into the next battle).
    s = await until(st => st.scene !== 'Battle' || (st.battle && (st.battle.awaiting || st.battle.result !== 'ongoing')), 120000, 'the next player turn');
    if (s.scene === 'Battle' && s.battle.result === 'ongoing') {
      await phase(`b${battleNo}-auto`);
      // Tap until the published state shows AUTO on: a safety net for a tap the driver may miss.
      // The game takes AUTO at any moment (during the 전투 개시 band too: AUTO is on at once and
      // its first action waits for the band to pass), so one tap normally does it.
      for (let tries = 0; s.scene === 'Battle' && s.battle.result === 'ongoing' && !s.battle.auto && tries < 20; tries++) {
        await tap(s.battle.autoBtn);
        await sleep(250);
        s = await state();
      }
      if (opt.speed > 1 && s.battle && s.battle.speed === 1) await tap(s.battle.fastBtn);
    }
    s = await until(st => st.scene !== 'Battle' || (st.battle && st.battle.result !== 'ongoing'), 400000, 'the battle end', 500);
    await phase(`b${battleNo}-end`);
    s = await until(st => (st.scene === 'Augment' && st.augment && st.augment.ready) || ready(st, 'Run') || ready(st, 'Result'), 60000, 'the next screen');
    if (s.scene === 'Augment') {
      await sleep(500);
      await phase(`b${battleNo}-augment`);
      await tap(s.augment.cards[0]);
      s = await until(st => st.augment && st.augment.selected, 20000, 'the augment pick');
      await sleep(300);
      await tap(s.augment.cta);
      s = await until(st => ready(st, 'Run') || ready(st, 'Result'), 60000, 'the run hub');
    }
    log(`battle ${battleNo} done`);
    if (s.scene !== 'Run' || battleNo >= opt.battles) break;
    await sleep(800);
  }
  await phase('done');
  const data = await page.evaluate(() => {
    const P = window.__perf;
    return { track: P.track, frames: P.frames, steps: P.steps, marks: P.marks, counts: P.counts, times: P.times, gl: P.gl, cmdSamples: P.cmdSamples, renderer: P.renderer };
  });
  Object.assign(data, { label, rate, vp: opt.vp, clamp: opt.clamp, battles: battleNo, allies, errors, build: path.relative(ROOT, opt.build) });
  if (allies !== opt.party) log(`asked for a party of ${opt.party}, the battle had ${allies}`);
  await browser.close();
  fs.writeFileSync(path.join(opt.out, `${label}.json`), JSON.stringify(data));
  const sum = summarize(data);
  fs.writeFileSync(path.join(opt.out, `${label}.summary.json`), JSON.stringify(sum, null, 2));
  if (sum.errors.length) log('page errors:', sum.errors.slice(0, 5).join(' | '));
  return sum;
}

(async () => {
  fs.mkdirSync(opt.out, { recursive: true });
  const exe = browserPath();
  console.log(`browser ${exe || '(Playwright default)'}; build ${path.relative(ROOT, opt.build)}; clamp ${opt.clamp}; viewport ${opt.vp}`);
  // F-03: say plainly what these numbers are not.
  if (opt.clamp > 1) {
    console.log(`GPU-light mode: the canvas backing store is 1/${opt.clamp} per axis (${opt.clamp * opt.clamp}x fewer pixels). ` +
      'This compares main-thread cost between builds; it is not a phone\'s frame rate. On a device, use the in-game meter (README).');
  }
  const sums = [];
  for (const rate of opt.rates) sums.push(await runAt(rate, exe));
  console.log(table(sums));
})().catch(e => { console.error(e); process.exit(1); });
