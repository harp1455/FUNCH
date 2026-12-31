// Playwright: the battle's effects (통합 할 일 13 PR 3, spec docs/superpowers/specs/2026-12-30-sound-design.md
// rule 12 and its PR 3 table; src/scenes/BattleScene.ts, battleSound.ts, CutIn.ts, Rally.ts, BlockRing.ts).
// A battle on AUTO at 1x sounds 전투 개시, its turn bands, its blows, the fall and 승리; a cut-in played
// through rings out, and the screen's end cuts it; a cut-in or a 전원 협공 cut skipped by a tap cuts
// its sound short while its blows still sound; the 막기 ring sounds as it closes, and its miss only
// when it ends as one; 토벌 포기 while an action is under way leaves its later falls silent. A tap the
// battle refuses is silent: 안내 끄기 within skipGuard of its guide card, 일시정지 while the 승리 band plays.
// What the screens asked is state.sound.cues (asked, sounded or not); what sounded is state.sound.plays
// (by file name) and the stand-in device's voices (audio.ts: by mp3(n)'s n). The sounds are bytes made
// in the check (contentServer.ts mp3): no sound file is in the repository.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EVIDENCE, arrive, open, seed, seedPack, seedSave, state, tap } from './game';
import type { Rect } from './game';
import { emptyPack, mp3 } from './contentServer';
import { battle, leave } from './play';
import type { BattleView, Screens } from './screens';
import { LONG, fakeAudio, voices } from './audio';
import { SFX_KEYS, SOUND_TABLE, type SfxKey } from '../../src/core/sound';
import { GUIDES } from '../../src/core/battleGuide';
import { CARE_GUIDE } from '../../src/core/careLead';
import { AUG_ROW } from '../../src/scenes/battleLayout';

/** The battle's moments (data/sounds.json `battle.*`). */
const BATTLE_KEYS = SFX_KEYS.filter(k => k.startsWith('battle.'));
/** The moments whose effect rings long (a cut-in's), so a skip can cut it short while it sounds. */
const RINGING = new Set<SfxKey>(['battle.ult', 'battle.ult.out', 'battle.rally']);
/** The file name of each moment's effect. */
const NAME = (key: SfxKey): string => SOUND_TABLE.sfx[key];
/** Each battle effect's mp3(n) n, one each: the ringing ones from LONG up, the rest from 30. */
const ID: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  let short = 30, long = LONG;
  for (const key of BATTLE_KEYS) {
    const name = NAME(key);
    if (out[name] === undefined) out[name] = RINGING.has(key) ? long++ : short++;
  }
  return out;
})();
/** Every battle effect installed, by file name. */
const SOUNDS: Record<string, Buffer> = Object.fromEntries(Object.entries(ID).map(([name, n]) => [`${name}.mp3`, mp3(n)]));

/** The landed blows' moments. */
const HITS = BATTLE_KEYS.filter(k => k.startsWith('battle.hit.'));

/**
 * A test-only pack (seedPack): a slow post that bites back and stands a few strikes, so turns pass
 * and taeho's gauge fills (config ultGainAct 12, ultGainHit 38: two strikes and two bites), a
 * one-hp dummy one strike fells (two of them for a strike that reaches every enemy), and a brittle
 * post weak to grips with one 자세, that a grip breaks and does not fell. Dummy text only.
 */
const PACK = {
  id: 'test_sfx', version: '0.1.6',
  characters: {}, skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
  enemies: {
    // Stands two strikes even if both crit (2 x 21), falls to the ultimate after them (2 x 14 + 36).
    test_sfx_post: { id: 'test_sfx_post', name: '[시험 기둥]', base: { hp: 45, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    // Stands the strikes until the gauge is full and the ultimate after them, so the fight goes on past the cut-in.
    test_sfx_wall: { id: 'test_sfx_wall', name: '[시험 벽]', base: { hp: 150, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    test_sfx_dummy: { id: 'test_sfx_dummy', name: '[시험 인형]', base: { hp: 1, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] },
    // 중압's grip (giseok_press: 0.9 x atk 15 x 1.25 for the weakness, about 17 a post, 25 with a crit) takes its one 자세 and leaves it standing.
    test_sfx_brittle: { id: 'test_sfx_brittle', name: '[시험 무른 기둥]', base: { hp: 80, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'], weak: ['grip'], posture: 1 },
  },
  runs: {
    test_sfx_win: { id: 'test_sfx_win', battles: [['test_sfx_post']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_sfx_long: { id: 'test_sfx_long', battles: [['test_sfx_wall']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_sfx_one: { id: 'test_sfx_one', battles: [['test_sfx_dummy']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_sfx_pair: { id: 'test_sfx_pair', battles: [['test_sfx_dummy', 'test_sfx_dummy']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
    test_sfx_brittle: { id: 'test_sfx_brittle', battles: [['test_sfx_brittle', 'test_sfx_brittle']], augmentChoices: 0, rewards: { exp: 10, currency: 10 } },
  },
};

/**
 * 기석 alone (joined), AUTO off as a new save starts: he acts first (spd 7 to the pack's 1), and his
 * 중압 (giseok_press, data/base/skills.json: a grip on every enemy, 1 열기 of the 2 a battle starts with)
 * strikes both of a pair at once.
 */
const GISEOK = seedSave({ flags: ['join_giseok'], roster: ['taeho', 'ijun', 'giseok'], party: ['giseok'] });
const PRESS = 'giseok_press';

const sound = async (page: Page): Promise<NonNullable<Screens['sound']>> => (await state<Screens>(page)).sound!;
/** How many times the screens asked for moment `key`'s effect. */
const asked = (s: NonNullable<Screens['sound']>, key: SfxKey): number => s.cues[key] ?? 0;
/** How many times the screens asked for any of `keys`. */
const askedAll = (s: NonNullable<Screens['sound']>, keys: readonly SfxKey[]): number => keys.reduce((n, k) => n + asked(s, k), 0);
/** A spot on the field that is no button: the middle of the view. */
const MIDDLE: Rect = { x: 959, y: 539, w: 2, h: 2 };
/**
 * How long the result's reveal may take to say ready. Each of its parts ends on the tween clock
 * (ResultScene play()), and a frame longer than config fxTweenMaxLagMs moves the tweens only
 * fxTweenLagSkipMs (33 ms): a lost run's 2.25 s reveal is about 70 frames, so 30 s holds up to a
 * mean frame of 400 ms (sfxResult.spec.ts waits as long).
 */
const REVEAL_WAIT = 30_000;

/** Installs every battle effect (with the base content and `pack` over it), seeds the save and opens `query`; waits for the effects to be decoded. */
async function battleWithSounds(page: Page, query: string, save: string, pack: { version: string } = PACK, settings?: object): Promise<string[]> {
  await fakeAudio(page);
  await seedPack(page, pack, {}, SOUNDS);
  await seed(page, save);
  if (settings) await page.evaluate(v => localStorage.setItem('funch.settings', JSON.stringify(v)), settings);
  const errors = await open(page, query);
  await arrive<Screens>(page, 'Battle');
  await expect.poll(async () => (await voices(page)).decoded.length).toBeGreaterThanOrEqual(Object.keys(ID).length);
  return errors;
}

/** Turns AUTO on (and 2x with `fast`). */
async function auto(page: Page, fast = false): Promise<void> {
  const b = await battle(page);
  await tap(page, b.targets.auto.rect);
  await expect.poll(async () => (await battle(page)).auto).toBe(true);
  if (fast) {
    await tap(page, b.targets.fast.rect);
    await expect.poll(async () => (await battle(page)).speed).toBeGreaterThan(1);
  }
}

/**
 * Polls the battle every 16 ms until one published summary meets `pick` and returns that one, so the
 * checks on it read the same frame.
 */
async function battleWhen(page: Page, pick: (b: BattleView) => boolean, timeout = 30_000): Promise<BattleView> {
  const got: { b: BattleView | null } = { b: null };
  await expect.poll(async () => {
    const b = (await state<Screens>(page)).battle;
    if (b && pick(b)) got.b = b;
    return got.b !== null;
  }, { intervals: [16], timeout }).toBe(true);
  return got.b!;
}

/**
 * Starts keeping, in the page, every moment the screens ask for, in order, and `stop:<key>` each
 * time a screen cuts a started one short (heard after the game's own hearer, which hands back the
 * started effect: its stop is wrapped). The stops are logged whether or not the effect still rang:
 * the stand-in's effects end by the wall clock, and the game's can run slower than it here.
 */
async function logCues(page: Page): Promise<void> {
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __cueLog: string[] }).__cueLog = log;
    type Out = { handle: { stop: (fadeMs?: number) => void } | null };
    window.__phaserGame!.events.on('funch-sound-cue', (key: string, out: Out) => {
      log.push(key);
      const h = out.handle;
      if (!h) return;
      const stop = h.stop;
      h.stop = (fadeMs?: number) => {
        log.push(`stop:${key}`);
        stop(fadeMs);
      };
    });
  });
}
const cueLog = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __cueLog: string[] }).__cueLog);

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

test('@sound a battle on AUTO at 1x sounds 전투 개시, its turn bands, its blows, the fall and 승리; its cut-in rings out until the screen ends', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_win&seed=1', seedSave({ party: ['taeho'] }));

  // Act: AUTO at 1x plays it all (its full gauge's ultimate too, config ultAuto) to the result.
  await logCues(page);
  await auto(page);
  const hit = await battleWhen(page, b => b.ultimate.hits === 1 && b.ultimate.cutin === null);

  // Assert: the cut-in played through sounded its effect and its strike's, and neither was cut short.
  expect(hit.ultimate).toMatchObject({ played: 1, skipped: 0 });
  const v = await voices(page);
  expect(v.started).toEqual(expect.arrayContaining([ID[NAME('battle.ult')], ID[NAME('battle.ult.out')]]));
  expect(v.stopped).not.toContain(ID[NAME('battle.ult')]);
  let log = await cueLog(page);
  expect(log.filter(k => k.startsWith('battle.ult'))).toEqual(['battle.ult', 'battle.ult.out']);
  expect(log.filter(k => k.startsWith('stop:'))).toEqual([]);

  // Act
  await leave(page, 'Battle', 60_000);

  // Assert: each band once (at 1x no gate drops one), several blows, the finishing one, one fall.
  const s = await sound(page);
  expect(asked(s, 'battle.start')).toBe(1);
  expect(asked(s, 'battle.turn.enemy')).toBeGreaterThanOrEqual(1);
  expect(asked(s, 'battle.turn.ally')).toBeGreaterThanOrEqual(1);
  expect(askedAll(s, HITS)).toBeGreaterThanOrEqual(3);
  expect(asked(s, 'battle.hit.finish')).toBe(1);
  expect(asked(s, 'battle.ko')).toBe(1);
  expect(asked(s, 'battle.win')).toBe(1);
  expect(asked(s, 'battle.lose')).toBe(0);
  // ...and they sounded: the bands and the fall as often as asked, the blows at least once each kind asked.
  expect(s.plays[NAME('battle.start')]).toBe(1);
  expect(s.plays[NAME('battle.turn.ally')]).toBe(asked(s, 'battle.turn.ally') + asked(s, 'battle.turn.enemy'));
  expect(s.plays[NAME('battle.hit.finish')]).toBe(1);
  expect(s.plays[NAME('battle.ko')]).toBe(1);
  expect(s.plays[NAME('battle.win')]).toBe(1);
  for (const key of HITS) if (asked(s, key) > 0) expect(s.plays[NAME(key)] ?? 0, key).toBeGreaterThanOrEqual(1);
  // The screen's end cut the cut-in's effects short (they may ring on past its end).
  log = await cueLog(page);
  expect(log.filter(k => k.startsWith('stop:'))).toEqual(['stop:battle.ult', 'stop:battle.ult.out']);
  expect(log.indexOf('stop:battle.ult')).toBeGreaterThan(log.indexOf('battle.win'));
  expect(errors).toEqual([]);
});

test('@sound a cut-in skipped by a tap cuts its sound short, and its hit still sounds', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: AUTO at 1x fills taeho's gauge and starts the cut-in by itself.
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_long&seed=1', seedSave({ party: ['taeho'] }));
  await logCues(page);
  await auto(page);
  await battleWhen(page, b => b.ultimate.cutin?.skippable === true);

  // Act: a tap on the cut-in.
  await tap(page, MIDDLE);
  const b = await battleWhen(page, x => x.ultimate.hits === 1, 10_000);

  // Assert: skipped; its effect was cut short while it still rang; the hit landed and sounded.
  expect(b.ultimate).toMatchObject({ played: 1, skipped: 1, cutin: null });
  const v = await voices(page);
  expect(v.started).toContain(ID[NAME('battle.ult')]);
  expect(v.stopped).toContain(ID[NAME('battle.ult')]);
  // Cut before the hit sounded (and the strike's, had it started: a skip this early comes before it).
  const log = await cueLog(page);
  expect(log.indexOf('stop:battle.ult')).toBeGreaterThan(-1);
  expect(log.indexOf('stop:battle.ult')).toBeLessThan(log.indexOf('battle.hit.finish'));
  if (log.includes('battle.ult.out')) expect(log).toContain('stop:battle.ult.out');
  const s = await sound(page);
  expect(asked(s, 'battle.ult')).toBe(1);
  expect(asked(s, 'battle.hit.finish')).toBe(1);
  expect(s.plays[NAME('battle.hit.finish')]).toBe(1);
  expect(b.result).toBe('ongoing');
  expect(errors).toEqual([]);
});

test('@sound a 전원 협공 cut skipped by a tap cuts its sound short, and its blows still sound', async ({ page }) => {
  test.setTimeout(150_000);
  // Arrange: the first hunt's second battle, where AUTO breaks a dumbbell and calls 전원 협공
  // (guide.spec.ts); at 2x. In the page, a tap on the field every 30 ms while a 협공 cut is up:
  // those before it takes taps (skipGuard) do nothing, the first after skips it.
  const errors = await battleWithSounds(page, 'scene=Battle&seed=1&battle=2', seedSave({ seenScenes: ['ch1_intro'], party: ['taeho', 'ijun'] }), emptyPack('1.0.1') as { version: string });
  await logCues(page);
  await page.evaluate((r) => {
    setInterval(() => {
      const s = window.game?.state as { view: Rect; battle?: BattleView } | undefined;
      if (!s?.battle?.rally.cutin) return;
      const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / s.view.w;
      const x = box.x + (r.x + r.w / 2 - s.view.x) * k, y = box.y + (r.y + r.h / 2 - s.view.y) * k;
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
      }
    }, 30);
  }, MIDDLE);

  // Act
  await auto(page, true);
  const b = await battleWhen(page, x => x.rally.skipped >= 1, 100_000);

  // Assert: its effect was cut short while it still rang (read at once: the screen's end would cut it too).
  const v = await voices(page);
  expect(b.rally.played).toBeGreaterThanOrEqual(1);
  expect(v.started).toContain(ID[NAME('battle.rally')]);
  expect(v.stopped).toContain(ID[NAME('battle.rally')]);
  // Its blows came after the cut, the last of them the finishing one, and sounded.
  await expect.poll(async () => {
    const log = await cueLog(page);
    const cut = log.indexOf('stop:battle.rally');
    return cut > log.indexOf('battle.rally') && log.slice(cut + 1).includes('battle.hit.finish');
  }).toBe(true);
  await expect.poll(async () => (await sound(page)).plays[NAME('battle.hit.finish')] ?? 0).toBeGreaterThanOrEqual(1);
  // A break (the one that opened it, perhaps others before) sounded before its cut. Once an action
  // is checked with two posts broken by one action (below).
  const log = await cueLog(page);
  expect(log.slice(0, log.indexOf('battle.rally')).filter(k => k === 'battle.break').length).toBeGreaterThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('@sound a tap on the battle\'s augment row sounds the tap once the list opens', async ({ page }) => {
  // Arrange: the first hunt's second battle carries the opening pick's augment (its row's crest).
  const errors = await battleWithSounds(page, 'scene=Battle&seed=1&battle=2', seedSave({ seenScenes: ['ch1_intro'], party: ['taeho', 'ijun'] }), emptyPack('1.0.1') as { version: string });
  const before = asked(await sound(page), 'ui.tap');

  // Act: a tap on the row's first crest (a zone of its own, no Button).
  await tap(page, { x: AUG_ROW.x, y: AUG_ROW.y, w: AUG_ROW.icon, h: AUG_ROW.icon });
  await expect.poll(async () => (await battle(page)).popup).toBe(true);

  // Assert
  expect(asked(await sound(page), 'ui.tap')).toBe(before + 1);
  expect(errors).toEqual([]);
});

/** Waits for the player's turn with skill `id`'s cell usable and returns that summary. */
const playerTurn = (page: Page, id: string): Promise<BattleView> =>
  battleWhen(page, b => b.awaiting && b.targets.skills.some(c => c.id === id && c.enabled));

/** On the player's turn (AUTO off), arms skill `id` with a tap on its cell and uses it with a second. */
async function useSkill(page: Page, id: string): Promise<void> {
  const turn = await playerTurn(page, id);
  const cell = turn.targets.skills.find(c => c.id === id)!;
  await tap(page, cell.rect);
  await battleWhen(page, b => b.armed === id, 10_000);
  await tap(page, cell.rect);
}

test('@sound a tap that arms a skill cell sounds the tap; a tap on the armed cell uses it and sounds its blows, not the tap', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: 기석 alone against two one-hp dummies, AUTO off; on his turn his basic attack is armed.
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_pair&seed=1', GISEOK);
  const turn = await playerTurn(page, PRESS);
  expect(turn.armed).not.toBe(PRESS);
  const cell = turn.targets.skills.find(c => c.id === PRESS)!;
  const taps = asked(await sound(page), 'ui.tap');

  // Act: a tap on 중압's cell (a zone of the board, no Button).
  await tap(page, cell.rect);
  await battleWhen(page, b => b.armed === PRESS, 10_000);

  // Assert: it armed 중압 and sounded the tap, once.
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 1);

  // Act: a tap on the armed cell.
  const blows = askedAll(await sound(page), HITS);
  await tap(page, cell.rect);
  await expect.poll(async () => askedAll(await sound(page), HITS), { timeout: 30_000 }).toBe(blows + 2);

  // Assert: it acted (a blow on each dummy) and sounded no tap.
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 1);
  expect(errors).toEqual([]);
});

test('@sound a tap on the armed cell of a guard, which strikes no blow, sounds the tap', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: 태호 alone against the wall, AUTO off; on his turn 방벽 (taeho_wall: a guard on himself) is armed with a tap.
  const WALL = 'taeho_wall';
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_long&seed=1', seedSave({ party: ['taeho'] }));
  const turn = await playerTurn(page, WALL);
  const cell = turn.targets.skills.find(c => c.id === WALL)!;
  const taps = asked(await sound(page), 'ui.tap');
  await tap(page, cell.rect);
  await battleWhen(page, b => b.armed === WALL, 10_000);
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 1);

  // Act: a tap on the armed cell.
  await tap(page, cell.rect);

  // Assert: he guards, and that tap sounded the tap (a guard has no blow to sound instead).
  await battleWhen(page, b => b.units.some(u => u.defId === 'taeho' && u.guard), 30_000);
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 2);
  expect(errors).toEqual([]);
});

test('@sound one action that fells two enemies together sounds one fall', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: 기석 alone against two one-hp dummies.
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_pair&seed=1', GISEOK);
  await logCues(page);

  // Act: 중압 on both; the battle is won with it (the 승리 band comes after the fall).
  await useSkill(page, PRESS);
  await expect.poll(async () => (await cueLog(page)).includes('battle.win'), { timeout: 60_000 }).toBe(true);

  // Assert: the one action struck and felled both, and its drop sounded one fall, before 승리.
  const b = await battle(page), log = await cueLog(page);
  expect(b.units.filter(u => u.side === 'enemy').map(u => u.hp)).toEqual([0, 0]);
  expect(log.filter(k => (HITS as readonly string[]).includes(k)).length).toBe(2);
  expect(log.filter(k => k === 'battle.ko')).toEqual(['battle.ko']);
  expect(log.indexOf('battle.ko')).toBeLessThan(log.indexOf('battle.win'));
  expect(errors).toEqual([]);
});

test('@sound one action that breaks two enemies together sounds one 자세 붕괴', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: 기석 alone against two brittle posts, each weak to his grip with one 자세.
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_brittle&seed=1', GISEOK);
  await logCues(page);
  const first = await playerTurn(page, PRESS);

  // Act: 중압 on both; the action has played out once his next turn comes (the broken posts lose theirs).
  await useSkill(page, PRESS);
  const b = await battleWhen(page, x => x.awaiting && x.round > first.round, 60_000);

  // Assert: the one action struck and broke both, and sounded one 자세 붕괴.
  const log = await cueLog(page);
  expect(b.units.filter(u => u.side === 'enemy').map(u => u.broken)).toEqual([true, true]);
  expect(log.filter(k => (HITS as readonly string[]).includes(k)).length).toBe(2);
  expect(log.filter(k => k === 'battle.break')).toEqual(['battle.break']);
  expect(errors).toEqual([]);
});

test('@sound an untapped 막기 ring sounds as it starts to close and sounds its miss as it ends', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: the first hunt's third battle, whose enemy gathers for a big attack (guide.spec.ts); 막기 판정 직접 (the default).
  const errors = await battleWithSounds(page, 'scene=Battle&seed=1&battle=3', seedSave({ seenScenes: ['ch1_intro'], party: ['taeho', 'ijun'] }), emptyPack('1.0.1') as { version: string });

  // Act: AUTO at 2x; nobody taps the ring.
  await auto(page, true);
  await battleWhen(page, x => x.block.met.length >= 1, 90_000);

  // Assert
  const s = await sound(page);
  expect(asked(s, 'battle.ring')).toBeGreaterThanOrEqual(1);
  expect(asked(s, 'battle.ring.miss')).toBe(asked(s, 'battle.ring'));
  expect(s.plays[NAME('battle.ring')]).toBeGreaterThanOrEqual(1);
  expect(s.plays[NAME('battle.ring.miss')]).toBeGreaterThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('@sound under 막기 판정 자동 a mistimed tap on the ring ends it as a block: the ring sounds, its miss does not', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: the same battle under 자동: a ring ends no worse than 'good'.
  const errors = await battleWithSounds(page, 'scene=Battle&seed=1&battle=3', seedSave({ seenScenes: ['ch1_intro'], party: ['taeho', 'ijun'] }),
    emptyPack('1.0.1') as { version: string }, { block: 'auto' });
  await auto(page, true);
  const ring = await battleWhen(page, x => (x.block.ring?.at ?? 0) > 260, 90_000);
  expect(ring.block.ring!.at).toBeLessThan(ring.block.ring!.closes / 2);

  // Act: a tap far before the ring meets its mark (judged a miss: the dial turns red).
  await tap(page, MIDDLE);
  const b = await battleWhen(page, x => x.block.met.length >= 1, 10_000);

  // Assert: it ended as a block, so no miss sounded.
  expect(b.block.met[0]).toBe('good');
  const s = await sound(page);
  expect(asked(s, 'battle.ring')).toBe(1);
  expect(asked(s, 'battle.ring.miss')).toBe(0);
  expect(s.plays[NAME('battle.ring')]).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound 토벌 포기 while an action is under way: the fall it still plays out sounds nothing', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: one strike fells the dummy. The moment its blow sounds, the battle is paused and given
  // up (the pause plate's and 토벌 포기's own calls, made from the page: a real 토벌 포기 is held
  // config dangerHoldMs, longer than this action has left), so the fall after the hit-stop comes
  // while the screen leaves.
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_one&seed=1', seedSave({ party: ['taeho'] }));
  await page.evaluate(() => {
    const game = window.__phaserGame!;
    const scene = game.scene.getScene('Battle') as unknown as { setPaused(on: boolean): void; forfeit(): void };
    const off = (key: string): void => {
      if (!key.startsWith('battle.hit.')) return;
      game.events.off('funch-sound-cue', off);
      queueMicrotask(() => {
        scene.setPaused(true);
        scene.forfeit();
        const now = (window.game!.state as { sound: { cues: Record<string, number> } }).sound.cues;
        (window as unknown as { __atForfeit: Record<string, number> }).__atForfeit = { ...now };
      });
    };
    game.events.on('funch-sound-cue', off);
  });

  // Act. On a loaded machine (frames of 50-110 ms in software WebGL) the tweens go by frames, so do
  // the waits: the band, the strike and the wipe out (13 frames from the forfeit) up to 60 s; then
  // the result's reveal (55-80 frames, up to 8.3 s measured with 4 workers: too near arrive's 10 s)
  // up to REVEAL_WAIT.
  await auto(page);
  await leave(page, 'Battle', 60_000);
  await expect.poll(async () => (await state<Screens>(page)).result?.ready ?? false, { timeout: REVEAL_WAIT }).toBe(true);
  const s = await arrive<Screens>(page, 'Result');

  // Assert: given up (토벌 실패); the fall, and the 승리 band it would have led to, sounded nothing:
  // no battle moment was asked after the forfeit.
  expect(s.result).toMatchObject({ outcome: 'lost' });
  const at = await page.evaluate(() => (window as unknown as { __atForfeit: Record<string, number> }).__atForfeit);
  expect(askedAll({ cues: at } as NonNullable<Screens['sound']>, HITS)).toBe(1);
  const after = Object.fromEntries(BATTLE_KEYS.map(k => [k, s.sound!.cues[k] ?? 0]).filter(([, n]) => n));
  const before = Object.fromEntries(BATTLE_KEYS.map(k => [k, at[k] ?? 0]).filter(([, n]) => n));
  expect(after).toEqual(before);
  expect(asked(s.sound!, 'battle.ko')).toBe(0);
  expect(asked(s.sound!, 'battle.win')).toBe(0);
  expect(errors).toEqual([]);
});

/** The guard a screen keeps after something comes up, before it takes a tap (data/theme.json motion.skipGuard). */
const SKIP_GUARD = (JSON.parse(readFileSync(resolve('data/theme.json'), 'utf8')) as { motion: { skipGuard: { ms: number } } }).motion.skipGuard.ms;
/** What 안내 끄기 stores: every guide, the battle's and the care room's (src/scenes/seenGuides.ts EVERY_GUIDE). */
const EVERY_GUIDE = [...GUIDES.map(g => g.id), CARE_GUIDE];
/** The guides this device has seen, as the game stored them (localStorage funch.guides.seen). */
const storedGuides = (page: Page): Promise<string[]> => page.evaluate(() => JSON.parse(localStorage.getItem('funch.guides.seen') ?? '[]') as string[]);

/** What the page saw at a tap it made itself: the battle as the tap left it, and how many ui.tap cues the tap asked. */
type PageTap = { taps: number; sinceCard: number; up: boolean; paused: boolean; veil: boolean; ended: boolean; leaving: boolean };

/**
 * Puts on, in the page itself, one tap on the battle guide card's 안내 끄기 at the first frame the
 * card is drawn (alpha above 0: Phaser hands the tap to its button), within skipGuard of its
 * showing, when the card does not take it yet. As sfxUi.spec's tapWhileUnarmed does for the augment
 * pick, it looks after each of Phaser's own frames (postrender) and, from the frame the card is up,
 * steps the game by hand in one page task, each step a 60th of a second of the scene clock and at
 * least as much of the tweens' (which time by the wall clock), so no stalled frame carries the card
 * past its guard unseen. Put it on before the card comes. Returns a wait for what the page saw.
 */
async function tapOffEarly(page: Page): Promise<() => Promise<PageTap>> {
  await page.evaluate(() => {
    type R = { x: number; y: number; w: number; h: number };
    type Card = { shown: boolean; offRect: R | null; openedAt: number; box: { alpha: number } };
    type Scene = { sys: { isActive(): boolean }; time: { now: number }; guideCard?: Card; paused: boolean; veil: { visible: boolean }; ended: boolean; leaving: boolean };
    const game = window.__phaserGame!;
    // The player's count of ui.tap asks (state.sound.cues; Boot drops every earlier hearer of the cue event).
    const taps = (): number => (window.game!.state as unknown as { sound?: { cues: Record<string, number> } }).sound?.cues['ui.tap'] ?? 0;
    const scene = (): Scene => game.scene.getScene('Battle') as unknown as Scene;
    const card = (): Card | null => {
      const sc = scene();
      return sc?.sys.isActive() && sc.guideCard?.shown ? sc.guideCard : null;
    };
    const tapAt = (r: R): void => {
      const view = (window.game!.state as { view: R }).view;
      const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / view.w;
      const x = box.x + (r.x + r.w / 2 - view.x) * k, y = box.y + (r.y + r.h / 2 - view.y) * k;
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
      }
    };
    const STEP = 1000 / 60, t0 = performance.now();
    (window as unknown as { __offTap: Promise<PageTap> }).__offTap = new Promise<PageTap>((done, fail) => {
      const byHand = (): void => {
        let c = card(), at = performance.now();
        for (let i = 0; i < 240 && c && c.box.alpha <= 0; i++) {
          while (performance.now() < at + STEP) { /* the tweens' share of the step */ }
          at = performance.now();
          game.step(at, STEP);
          c = card();
        }
        if (!c || c.box.alpha <= 0 || !c.offRect) return fail(new Error('the guide card did not come in'));
        const sc = scene(), sinceCard = sc.time.now - c.openedAt, before = taps();
        tapAt(c.offRect);
        done({ taps: taps() - before, sinceCard, up: card() !== null, paused: sc.paused, veil: sc.veil.visible, ended: sc.ended, leaving: sc.leaving });
      };
      const frame = (): void => {
        if (!card()) {
          if (performance.now() - t0 > 30_000) { game.events.off('postrender', frame); fail(new Error('never saw the guide card come in')); }
          return;
        }
        game.events.off('postrender', frame);
        queueMicrotask(byHand); // once Phaser's own frame is over
      };
      game.events.on('postrender', frame);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __offTap: Promise<PageTap> }).__offTap);
}

test('@sound 안내 끄기 within skipGuard of its guide card is silent and leaves the card up; after skipGuard it sounds the tap once and turns the guides off', async ({ page }) => {
  test.setTimeout(90_000);
  // Arrange: a new player's first battle with the guides on: the weakness card holds its first turn.
  // The page's tap is put on before the card comes.
  await seed(page, seedSave({ seenScenes: ['ch1_intro'], party: ['taeho', 'ijun'] }));
  const errors = await open(page, 'scene=Battle&seed=1', 1920, 1080, { guides: true });
  const early = await tapOffEarly(page);
  await arrive<Screens>(page, 'Battle');

  // Act: 안내 끄기 at the card's first drawn frame.
  const at = await early();

  // Assert: it came within skipGuard, asked no tap sound, and the card stayed up with the guides on.
  expect(at.sinceCard).toBeLessThan(SKIP_GUARD);
  expect(at.taps).toBe(0);
  expect(at.up).toBe(true);
  await expect.poll(async () => (await battle(page)).guide?.id).toBe('weak');
  expect(await storedGuides(page)).toEqual(['weak']);

  // Act: 안내 끄기 again once the scene clock is past skipGuard (it can run slower than the wall clock).
  await expect.poll(() => page.evaluate(() => {
    const sc = window.__phaserGame!.scene.getScene('Battle') as unknown as { time: { now: number }; guideCard: { openedAt: number } };
    return sc.time.now - sc.guideCard.openedAt;
  }), { timeout: 15_000 }).toBeGreaterThan(SKIP_GUARD);
  const taps = asked(await sound(page), 'ui.tap');
  await tap(page, (await battle(page)).guide!.off);
  await expect.poll(async () => (await battle(page)).guide).toBeNull();

  // Assert: that tap was taken: it sounded the tap once and turned every guide off on this device.
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 1);
  expect([...await storedGuides(page)].sort()).toEqual([...EVERY_GUIDE].sort());
  expect(errors).toEqual([]);
});

/**
 * Puts on, in the page itself, one tap on the 일시정지 plate the moment the 승리 band sounds (its
 * cue; after that frame's work, once the page's task is free), while the band plays: the battle has
 * ended and is not leaving yet. Returns a wait for what the page saw.
 */
async function tapPauseOnWin(page: Page): Promise<() => Promise<PageTap>> {
  await page.evaluate(() => {
    type R = { x: number; y: number; w: number; h: number };
    type Scene = { paused: boolean; veil: { visible: boolean }; ended: boolean; leaving: boolean };
    const game = window.__phaserGame!;
    // The player's count of ui.tap asks (state.sound.cues; Boot drops every earlier hearer of the cue event).
    const taps = (): number => (window.game!.state as unknown as { sound?: { cues: Record<string, number> } }).sound?.cues['ui.tap'] ?? 0;
    const tapAt = (r: R): void => {
      const view = (window.game!.state as { view: R }).view;
      const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / view.w;
      const x = box.x + (r.x + r.w / 2 - view.x) * k, y = box.y + (r.y + r.h / 2 - view.y) * k;
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
      }
    };
    (window as unknown as { __pauseTap: Promise<PageTap> }).__pauseTap = new Promise<PageTap>((done) => {
      const on = (key: string): void => {
        if (key !== 'battle.win') return;
        game.events.off('funch-sound-cue', on);
        queueMicrotask(() => {
          const sc = game.scene.getScene('Battle') as unknown as Scene;
          const r = (window.game!.state as unknown as { battle: { targets: { pause: { rect: R } } } }).battle.targets.pause.rect;
          const before = taps();
          tapAt(r);
          done({ taps: taps() - before, sinceCard: 0, up: false, paused: sc.paused, veil: sc.veil.visible, ended: sc.ended, leaving: sc.leaving });
        });
      };
      game.events.on('funch-sound-cue', on);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __pauseTap: Promise<PageTap> }).__pauseTap);
}

test('@sound 일시정지 mid-fight sounds the tap once and pauses; while the 승리 band plays it sounds nothing and opens no pause panel', async ({ page }) => {
  test.setTimeout(120_000);
  // Arrange: taeho alone against a one-hp dummy, AUTO off: his turn waits for the player.
  const errors = await battleWithSounds(page, 'scene=Battle&run=test_sfx_one&seed=1', seedSave({ party: ['taeho'] }));
  const turn = await battleWhen(page, b => b.awaiting);
  let taps = asked(await sound(page), 'ui.tap');

  // Act: 일시정지 on his turn.
  await tap(page, turn.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).pausePanel).not.toBeNull();

  // Assert: it paused and sounded the tap once.
  expect((await battle(page)).paused).toBe(true);
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 1);

  // Act: the plate again goes on (its tap sounds too).
  await tap(page, turn.targets.pause.rect);
  await expect.poll(async () => (await battle(page)).paused).toBe(false);
  expect(asked(await sound(page), 'ui.tap')).toBe(taps + 2);

  // Act: the page taps 일시정지 as the 승리 band sounds; AUTO wins the battle.
  const onWin = await tapPauseOnWin(page);
  await auto(page);
  taps = asked(await sound(page), 'ui.tap');
  const at = await onWin();

  // Assert: the tap came while the band played (ended, not leaving), asked no tap sound and did not pause.
  expect({ ended: at.ended, leaving: at.leaving }).toEqual({ ended: true, leaving: false });
  expect(at.taps).toBe(0);
  expect({ paused: at.paused, veil: at.veil }).toEqual({ paused: false, veil: false });
  await leave(page, 'Battle', 60_000);
  expect(asked(await sound(page), 'ui.tap')).toBe(taps);
  expect(errors).toEqual([]);
});
