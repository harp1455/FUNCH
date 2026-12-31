// Playwright: the augment pick's effects and the button tap on the screens' own tap places (통합 할 일
// 13 PR 3, spec docs/superpowers/specs/2026-12-30-sound-design.md rule 12 and its PR 3 section;
// data/sounds.json sfx, src/ui/soundCue.ts). The pick sounds each card as its deal starts
// (augment.deal), the take (augment.take; 획득 sounds no tap as well) and the tap a card select, 다시
// 뽑기, a 「누구의 몸에」 change or 보유 증강 보기 takes (ui.tap); a tap it ignores (the cards still
// dealing, the companion chosen already, 보유 증강 보기 in the take's fly-off) is silent, and it takes taps and
// says ready only once every card has started dealing, by the tweens' clock its cards deal on, even
// with its scene clock running ahead (as a stalling phone's does), and on long (33 ms) frames in the
// frame its last card lands, every card at rest. A story's choice sounds
// the tap it takes, never one before the choices take taps (skipGuard) or after the pick. The party screen's chips,
// slots and detail tabs sound the tap they take, never a drag, an empty slot or the tab shown already.
// The lobby's 이야기 tile sounds the tap when it opens the chapter list, none for a tap the lobby
// refuses (the list still closing).
// What is checked is what each screen asks of the player (state.sound.cues, sounded or not) and
// what the stand-in device started: the sounds are bytes made in the check (contentServer.ts mp3),
// no sound file is in the repository.
import { expect, test, type Page } from '@playwright/test';
import { arrive as arriveAt, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap, tapsAtOnce, type Rect } from './game';
import { emptyPack, mp3 } from './contentServer';
import { choicesUp, next, settle, story } from './play';
import type { Screen, Screens } from './screens';
import { fakeAudio, voices } from './audio';
import { SOUND_TABLE } from '../../src/core/sound';
import { SOUND_CUE } from '../../src/ui/soundCue';

// Every check here opens the game, decodes the effects and walks two or three screens: four at once
// on a loaded four-core machine took 25-30 s each, the game right and only slow (same times before
// and after the pick's arming moved to the tweens' clock), so 30 s was too tight.
test.describe.configure({ timeout: 60_000 });

const state = (page: Page): Promise<Screens> => stateOf<Screens>(page);
const arrive = (page: Page, scene: Screen): Promise<Screens> => arriveAt<Screens>(page, scene);
/** How many times moment `key` asked for its effect so far (state.sound.cues; 0 for none). */
const cues = async (page: Page, key: string): Promise<number> => (await state(page)).sound?.cues[key] ?? 0;
/** How many times effect `name` started so far (state.sound.plays; 0 for none). */
const plays = async (page: Page, name: string): Promise<number> => (await state(page)).sound?.plays[name] ?? 0;

const TAP = SOUND_TABLE.sfx['ui.tap'], DEAL = SOUND_TABLE.sfx['augment.deal'], TAKE = SOUND_TABLE.sfx['augment.take'];
/** The three effects, by mp3(n)'s n (what the stand-in device records). */
const IDS = { tap: 31, deal: 32, take: 33 } as const;
const SOUNDS = { [`${TAP}.mp3`]: mp3(IDS.tap), [`${DEAL}.mp3`]: mp3(IDS.deal), [`${TAKE}.mp3`]: mp3(IDS.take) };

/** A save past the opening and the first hunt's intro (ch1_amp), so the hunt opens on its pick. */
const PAST_INTRO = ['prologue_world', 'ch1_intro', 'ch1_amp'];
const RUN = 'ch1_hunt1';

/**
 * A test-only story whose second page asks a choice of two (the first is a plain one, so a check
 * can put its look on before the choices come: a loaded browser can carry a first page's short
 * line and the choices' guard past in a few frames).
 */
const PICK = 'test_sfx_pick';
const PICK_PACK = {
  id: 'test_sfx_pick', version: '0.1.6',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [PICK]: { id: PICK, kind: 'story', requires: [], script: PICK, onComplete: {} } },
  scripts: { [PICK]: [
    { text: '[탭 앞]', bg: '지부 1층 사무실, 아침' },
    { text: '[탭 고르기]', choice: [{ text: '[하나]', goto: 2 }, { text: '[둘]', goto: 2 }] },
    { text: '[탭 고른 뒤]' },
  ] },
};

/**
 * Installs the tap's, the deal's and the take's effects with `pack` (default an empty one), seeds
 * `save` and opens the build at `query`; resolves once boot has decoded the three.
 */
async function withSounds(page: Page, query: string, save: string, pack: { version: string } = emptyPack('1.0.1') as { version: string }): Promise<string[]> {
  await fakeAudio(page);
  await seedPack(page, pack, {}, SOUNDS);
  await seed(page, save);
  const errors = await open(page, query);
  await expect.poll(async () => (await voices(page)).decoded).toEqual(expect.arrayContaining(Object.values(IDS)));
  return errors;
}

/**
 * Puts on, in the page itself, a tap on the augment pick's first card (`augment`) or the story's
 * first choice (`story`) at the first frame it is drawn (alpha above 0: Phaser hands the tap to
 * the screen) while the screen still ignores taps (the cards dealing in; the choices fading in,
 * before skipGuard). Put it on before the tap that brings them. It looks after each of Phaser's
 * own frames (postrender), not on animation frames: a loaded headless browser runs few of those,
 * and the timer that steps the game in their place (main.ts) runs frames no animation frame sees.
 * From the frame the screen first has them, the game is stepped by hand in one page task, each
 * step a 60th of a second of the scene clock and at least as much of the tweens' (which time by the
 * wall clock), so no stalled frame (the scene clock running ahead, the tweens' lag smoothing) can
 * carry them past arming unseen. Returns a wait that says whether the screen was still unarmed at the tap.
 */
async function tapWhileUnarmed(page: Page, which: 'augment' | 'story'): Promise<() => Promise<boolean>> {
  await page.evaluate((w) => {
    type R = { x: number; y: number; w: number; h: number };
    type Seen = { r: R; alpha: number; armed: boolean };
    const game = window.__phaserGame!;
    /** Taps world rect `r`'s centre: synthetic mouse events on the canvas, which Phaser handles as they arrive. */
    const tapAt = (r: R): void => {
      const view = (window.game!.state as { view: R }).view;
      const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / view.w;
      const x = box.x + (r.x + r.w / 2 - view.x) * k, y = box.y + (r.y + r.h / 2 - view.y) * k;
      for (const type of ['mousemove', 'mousedown', 'mouseup']) {
        canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
      }
    };
    /** The first card or choice as it stands, or null while the screen has none. */
    const look = (): Seen | null => {
      const st = window.game!.state as unknown as { augment?: { cards: R[] }; story?: { choices: { rect: R }[] | null } };
      if (w === 'augment') {
        const sc = game.scene.getScene('Augment') as unknown as { sys: { isActive(): boolean }; armed: boolean; cards: { box: { alpha: number } }[] };
        return sc.sys.isActive() && sc.cards.length > 0 && st.augment ? { r: st.augment.cards[0], alpha: sc.cards[0].box.alpha, armed: sc.armed } : null;
      }
      const sc = game.scene.getScene('Story') as unknown as { sys: { isActive(): boolean }; choicesReady: boolean; choiceButtons: { alpha: number }[] };
      return sc.sys.isActive() && sc.choiceButtons.length > 0 && st.story?.choices ? { r: st.story.choices[0].rect, alpha: sc.choiceButtons[0].alpha, armed: sc.choicesReady } : null;
    };
    const STEP = 1000 / 60, t0 = performance.now();
    (window as unknown as { __earlyTap: Promise<boolean> }).__earlyTap = new Promise<boolean>((done, fail) => {
      const byHand = (): void => {
        let seen = look(), at = performance.now();
        for (let i = 0; i < 240 && seen && seen.alpha <= 0; i++) {
          while (performance.now() < at + STEP) { /* the tweens' share of the step */ }
          at = performance.now();
          game.step(at, STEP);
          seen = look();
        }
        if (!seen || seen.alpha <= 0) fail(new Error(`the ${w} did not come in: ${JSON.stringify(seen)}`));
        else {
          const unarmed = !seen.armed;
          tapAt(seen.r);
          done(unarmed);
        }
      };
      const frame = (): void => {
        if (!look()) {
          if (performance.now() - t0 > 15_000) { game.events.off('postrender', frame); fail(new Error(`never saw the ${w} come in`)); }
          return;
        }
        game.events.off('postrender', frame);
        queueMicrotask(byHand); // once Phaser's own frame is over
      };
      game.events.on('postrender', frame);
    });
  }, which);
  return () => page.evaluate(() => (window as unknown as { __earlyTap: Promise<boolean> }).__earlyTap);
}

/** Presses the centre of world rect `r`, slides `dx` world px along before letting go: a drag, not a tap. */
async function drag(page: Page, r: Rect, dx: number): Promise<void> {
  const p = await pagePoint(page, r), k = (await page.locator('#game').boundingBox())!.width / (await state(page)).view.w;
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + dx * k, p.y, { steps: 6 });
  await page.mouse.up();
}

test('@sound the augment pick sounds each card as it deals, a tap once for the select, and the take without a tap', async ({ page }) => {
  // Arrange: the party screen headed for the first hunt, the three effects decoded.
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  let s = await arrive(page, 'Party');

  // Act: 출격 (a button: its tap), and the hunt opens on its pick, alone.
  await tap(page, s.party!.cta.rect);
  s = await arrive(page, 'Augment');

  // Assert: one deal asked per card; the stand-in device started one or more (two cards starting in
  // one frame share a moment, and the gap keeps the second silent: fewer, never late); one tap so far.
  const n = s.augment!.candidates.length;
  expect(s.augment!.over).toBeNull();
  expect(n).toBeGreaterThan(0);
  expect(await cues(page, 'augment.deal')).toBe(n);
  const dealt = await plays(page, DEAL);
  expect(dealt).toBeGreaterThanOrEqual(1);
  expect(dealt).toBeLessThanOrEqual(n);
  expect(await cues(page, 'ui.tap')).toBe(1);

  // Act: the first card.
  await tap(page, s.augment!.cards[0]);
  await expect.poll(async () => (await state(page)).augment!.selected).toBe(s.augment!.candidates[0]);

  // Assert: the select sounded the tap once.
  await expect.poll(() => cues(page, 'ui.tap')).toBe(2);
  expect(await plays(page, TAP)).toBe(2);

  // Act: 획득.
  await tap(page, (await state(page)).augment!.cta.rect);
  await arrive(page, 'Run');

  // Assert: the take once, and 획득 sounded no tap of its own.
  expect(await cues(page, 'augment.take')).toBe(1);
  expect(await plays(page, TAKE)).toBe(1);
  expect(await cues(page, 'ui.tap')).toBe(2);
  expect(await cues(page, 'augment.deal')).toBe(n);
  expect(errors).toEqual([]);
});

test('@sound the augment pick takes no tap and says ready only once every card has started dealing, its scene clock running ahead', async ({ page }) => {
  // Arrange: the party screen headed for the first hunt. The pick's scene clock runs eight times as
  // fast as its tweens, as a stalling phone's runs ahead of the lag-smoothed tweens (config
  // fxTweenMaxLagMs): the pick must count by the tweens' clock its cards deal on. After each of
  // Phaser's frames until the pick says ready, the page notes an armed pick with a card still to
  // deal, and taps the first card while it is drawn (Phaser hands it the tap) and one is still to deal.
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  let s = await arrive(page, 'Party');
  await page.evaluate((cue) => {
    type R = { x: number; y: number; w: number; h: number };
    const game = window.__phaserGame!;
    const sc = game.scene.getScene('Augment') as unknown as { sys: { isActive(): boolean }; time: { timeScale: number }; armed: boolean; cards: { box: { alpha: number } }[] };
    sc.time.timeScale = 8;
    const seen = { early: [] as string[], taps: 0, dealt: 0 };
    (window as unknown as { __dealt: Promise<typeof seen> }).__dealt = new Promise(done => {
      game.events.on(cue, (key: string) => { if (key === 'augment.deal') seen.dealt++; });
      const frame = (): void => {
        if (!sc.sys.isActive() || sc.cards.length === 0) return;
        const st = window.game!.state as unknown as { view: R; augment?: { ready: boolean; cards: R[] } };
        if (seen.dealt < sc.cards.length && (sc.armed || st.augment?.ready)) {
          seen.early.push(`${seen.dealt} of ${sc.cards.length} dealt: armed ${sc.armed}, ready ${st.augment?.ready}`);
        }
        if (st.augment?.ready) {
          game.events.off('postrender', frame);
          done(seen);
          return;
        }
        if (seen.dealt >= sc.cards.length || sc.cards[0].box.alpha <= 0 || !st.augment) return;
        seen.taps++;
        const r = st.augment.cards[0], canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / st.view.w;
        const x = box.x + (r.x + r.w / 2 - st.view.x) * k, y = box.y + (r.y + r.h / 2 - st.view.y) * k;
        queueMicrotask(() => { // once Phaser's own frame is over
          for (const type of ['mousemove', 'mousedown', 'mouseup']) {
            canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
          }
        });
      };
      game.events.on('postrender', frame);
    });
  }, SOUND_CUE);

  // Act: 출격, and the pick deals its cards.
  await tap(page, s.party!.cta.rect);
  const seen = await page.evaluate(() => (window as unknown as { __dealt: Promise<{ early: string[]; taps: number; dealt: number }> }).__dealt);
  s = await arrive(page, 'Augment');

  // Assert: never armed nor ready before the last card's deal was asked (as it said ready, every
  // card had asked its own); the first card was tapped while drawn, and the pick took none of those
  // taps, silently.
  const n = s.augment!.candidates.length;
  expect(seen.early).toEqual([]);
  expect(seen.dealt).toBe(n);
  expect(seen.taps).toBeGreaterThan(0);
  expect(s.augment!.selected).toBeNull();
  expect(await cues(page, 'augment.deal')).toBe(n);
  expect(await cues(page, 'ui.tap')).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound on 33 ms frames the augment pick takes taps from the frame its last card lands, every card at rest', async ({ page }) => {
  // Arrange: the party screen headed for the first hunt. From the frame the pick is created (its
  // scene's 'create', before that frame's tweens run), its tweens move a fixed 33.3 ms a step (its
  // tween clock pinned: Phaser times tweens by the wall clock) and the page steps the game by hand,
  // in one page task, until the pick is armed, noting each card's box against its resting place
  // after every step. A counter that armed a frame early let a tap in that frame (killTweensOf)
  // stop the last card short of rest: on frames this long, a tween's start delay costs it frames.
  type Box = { alpha: number; dy: number };
  type Seen = { steps: number; ready: boolean | undefined; cards: Box[]; before: Box[] };
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  const s = await arrive(page, 'Party');
  await page.evaluate(() => {
    type R = { x: number; y: number; w: number; h: number };
    type B = { alpha: number; dy: number };
    const game = window.__phaserGame!;
    const sc = game.scene.getScene('Augment') as unknown as {
      events: { once(e: string, f: () => void): void }; tweens: { getDelta?: () => number };
      armed: boolean; cards: { box: { alpha: number; y: number }; rect: R }[];
    };
    const boxes = (): B[] => sc.cards.map(c => ({ alpha: c.box.alpha, dy: c.box.y - (c.rect.y + c.rect.h / 2) }));
    const STEP = 100 / 3;
    (window as unknown as { __armedAt: Promise<unknown> }).__armedAt = new Promise((done, fail) => {
      sc.events.once('create', () => {
        sc.tweens.getDelta = () => STEP;
        queueMicrotask(() => { // once Phaser's own frame (the first STEP) is over
          let at = performance.now(), steps = 0, before = boxes();
          while (!sc.armed && steps < 120) {
            before = boxes();
            at += STEP;
            game.step(at, STEP);
            steps++;
          }
          delete sc.tweens.getDelta;
          const st = window.game!.state as unknown as { augment?: { ready: boolean } };
          if (!sc.armed) fail(new Error(`the pick was not armed after ${steps} steps`));
          else done({ steps, ready: st.augment?.ready, cards: boxes(), before });
        });
      });
    });
  });

  // Act: 출격, and the pick deals its cards on the fixed steps.
  await tap(page, s.party!.cta.rect);
  const seen = await page.evaluate(() => (window as unknown as { __armedAt: Promise<unknown> }).__armedAt) as Seen;
  const a = (await arrive(page, 'Augment')).augment!;

  // Assert: in the frame it first said ready, every card stood at rest (fully shown, at its place),
  // and in the frame before, the last had not landed yet (armed in the frame it lands, not later).
  expect(seen.ready).toBe(true);
  expect(seen.cards).toHaveLength(a.candidates.length);
  expect(seen.cards).toEqual(seen.cards.map(() => ({ alpha: 1, dy: expect.closeTo(0, 6) })));
  expect(seen.before.at(-1)!.alpha).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('@sound a card tap while the cards still deal is silent; 다시 뽑기 taps and deals again; a second tap on the card takes it', async ({ page }) => {
  // Arrange
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  let s = await arrive(page, 'Party');
  const before = 1; // 출격's tap

  // Act: 출격, and a tap on the first card as it deals in, before the pick takes taps.
  const early = await tapWhileUnarmed(page, 'augment');
  await tap(page, s.party!.cta.rect);
  s = await arrive(page, 'Augment');

  // Assert: the screen ignored it, and nothing sounded for it.
  expect(await early()).toBe(true);
  expect(s.augment!.selected).toBeNull();
  expect(await cues(page, 'ui.tap')).toBe(before);
  const n = s.augment!.candidates.length;
  expect(s.augment!.reroll?.enabled).toBe(true);

  // Act: 다시 뽑기 (a button that sounds the tap only when the pick takes it).
  await tap(page, s.augment!.reroll!.rect);

  // Assert: its tap once, and the new cards deal in with a sound each.
  await expect.poll(() => cues(page, 'augment.deal')).toBe(2 * n);
  expect(await cues(page, 'ui.tap')).toBe(before + 1);
  s = await arrive(page, 'Augment');

  // Act: the first new card, then the same card again.
  await tap(page, s.augment!.cards[0]);
  await expect.poll(async () => (await state(page)).augment!.selected).toBe(s.augment!.candidates[0]);
  await tap(page, s.augment!.cards[0]);
  await arrive(page, 'Run');

  // Assert: the select's tap, then the take, with no tap for the second.
  expect(await cues(page, 'ui.tap')).toBe(before + 2);
  expect(await cues(page, 'augment.take')).toBe(1);
  expect(await plays(page, TAKE)).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound a 「누구의 몸에」 tap on the one chosen already is silent; one on another member sounds the tap', async ({ page }) => {
  // Arrange: the opening pick of a two-member run, before its first card: 태호 lit as the party's
  // first member (chosen by default, core bodyOwner).
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  await tap(page, (await arrive(page, 'Party')).party!.cta.rect);
  const body = (await arrive(page, 'Augment')).augment!.body!;
  expect(body).toMatchObject({ chars: ['taeho', 'ijun'], chosen: 'taeho', locked: false, lit: [true, false] });
  const before = await cues(page, 'ui.tap');

  // Act: the lit 태호, then 이준.
  await tap(page, body.chips[0]);
  await settle(page);
  expect(await cues(page, 'ui.tap')).toBe(before);
  await tap(page, body.chips[1]);
  await expect.poll(async () => (await state(page)).augment!.body!.chosen).toBe('ijun');

  // Assert: 태호's tap changed nothing and sounded nothing; 이준's sounded the tap once (both taps
  // were taken in order, so a tap for 태호 would show here as a second).
  expect(await cues(page, 'ui.tap')).toBe(before + 1);
  expect((await state(page)).augment!.body!.lit).toEqual([false, true]);

  // Act: 이준 again (chosen now by a tap), then 태호.
  await tap(page, body.chips[1]);
  await settle(page);
  expect(await cues(page, 'ui.tap')).toBe(before + 1);
  await tap(page, body.chips[0]);
  await expect.poll(async () => (await state(page)).augment!.body!.chosen).toBe('taeho');

  // Assert: again one tap for the change, none for the one chosen already.
  expect(await cues(page, 'ui.tap')).toBe(before + 2);
  expect((await state(page)).augment!.body!.lit).toEqual([true, false]);
  expect(errors).toEqual([]);
});

test('@sound 보유 증강 보기 sounds the tap the pick takes, and none for one in the take\'s fly-off', async ({ page }) => {
  // Arrange: the opening pick.
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  await tap(page, (await arrive(page, 'Party')).party!.cta.rect);
  let s = await arrive(page, 'Augment');
  const before = await cues(page, 'ui.tap');

  // Act: 보유 증강 보기.
  await tap(page, s.augment!.ownedButton.rect);

  // Assert: the list opens, with the tap once.
  await expect.poll(async () => (await state(page)).augment!.modal).toBe('owned');
  expect(await cues(page, 'ui.tap')).toBe(before + 1);

  // Arrange: the back button closes the list; the first card is selected.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).augment!.modal).toBeNull();
  await tap(page, s.augment!.cards[0]);
  await expect.poll(async () => (await state(page)).augment!.selected).toBe(s.augment!.candidates[0]);
  const picked = await cues(page, 'ui.tap');
  s = await state(page);

  // Act: 획득, then 보유 증강 보기 in the same page task: the second lands while the taken card flies
  // off (the screen is leaving and ignores it), before the wipe turns input off.
  await tapsAtOnce(page, [s.augment!.cta.rect, s.augment!.ownedButton.rect]);
  expect((await state(page)).augment?.modal ?? null).toBeNull();
  await arrive(page, 'Run');

  // Assert: the take once, and no tap for the ignored 보유 증강 보기.
  expect(await cues(page, 'augment.take')).toBe(1);
  expect(await cues(page, 'ui.tap')).toBe(picked);
  expect(errors).toEqual([]);
});

test('@sound a story choice sounds the tap it takes, none before the choices take taps and none after the pick', async ({ page }) => {
  // Arrange
  const errors = await withSounds(page, `scene=Story&script=${PICK}`, seedSave(), PICK_PACK);
  await arrive(page, 'Story');

  // Act: on to the choice page, and a tap on the first choice while the choices fade in.
  const early = await tapWhileUnarmed(page, 'story');
  await next(page);

  // Assert: the story ignored it, silently (the line's own tap sounds nothing either).
  expect(await early()).toBe(true);
  const v = await choicesUp(page);
  expect(v.line).toBe(1);
  expect(await cues(page, 'ui.tap')).toBe(0);

  // Act: the first choice, and again in the same moment (the pick is under way).
  const r = v.choices![0].rect;
  await tapsAtOnce(page, [r, r]);
  await expect.poll(async () => (await story(page)).line).toBe(2);

  // Assert: one tap, sounded.
  expect(await cues(page, 'ui.tap')).toBe(1);
  expect(await plays(page, TAP)).toBe(1);
  expect(errors).toEqual([]);
});

test('@sound the party screen\'s chips, slots and tabs sound the tap they take, never a drag, an empty slot or the tab shown', async ({ page }) => {
  // Arrange: 태호 alone in the party; the others' chips in the owned row.
  const errors = await withSounds(page, 'scene=Party', seedSave({ party: ['taeho'] }));
  let p = (await arrive(page, 'Party')).party!;
  const other = Object.keys(p.targets.chips).find(id => id !== 'taeho')!;

  // Act + Assert: a tap on another's chip takes him in, with the tap.
  await tap(page, p.targets.chips[other]);
  await expect.poll(async () => (await state(page)).party!.selected).toBe(other);
  await expect.poll(() => cues(page, 'ui.tap')).toBe(1);

  // Act + Assert: a drag that starts and ends on 태호's chip is not a tap: nothing happens, silently.
  await drag(page, p.targets.chips.taeho, 48);
  await settle(page);
  expect((await state(page)).party!.selected).toBe(other);
  expect(await cues(page, 'ui.tap')).toBe(1);

  // Act + Assert: a filled slot shows its member, with the tap; an empty one does nothing, silently.
  p = (await state(page)).party!;
  await tap(page, p.targets.slots[0]);
  await expect.poll(async () => (await state(page)).party!.selected).toBe(p.slots[0]);
  await expect.poll(() => cues(page, 'ui.tap')).toBe(2);
  const empty = p.slots.indexOf(null);
  expect(empty).toBeGreaterThan(0);
  await tap(page, p.targets.slots[empty]);
  await settle(page);
  expect(await cues(page, 'ui.tap')).toBe(2);

  // Act + Assert: another detail tab, with the tap; the one shown, silently.
  await tap(page, p.detail.tabs.learn);
  await expect.poll(async () => (await state(page)).party!.detail.tab).toBe('learn');
  await expect.poll(() => cues(page, 'ui.tap')).toBe(3);
  await tap(page, p.detail.tabs.learn);
  await settle(page);
  expect(await cues(page, 'ui.tap')).toBe(3);
  expect(await plays(page, TAP)).toBe(3);
  expect(errors).toEqual([]);
});

test('@sound the lobby\'s 이야기 tile sounds the tap when it opens the list, none for a tap the closing list refuses', async ({ page }) => {
  // Arrange: the lobby; the 이야기 tile opens the chapter list, with the tap.
  const errors = await withSounds(page, 'scene=Lobby', seedSave({ seenScenes: PAST_INTRO }));
  let s = await arrive(page, 'Lobby');
  const tile = s.lobby!.buttons.story.rect;
  await tap(page, tile);
  await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
  expect(await cues(page, 'ui.tap')).toBe(1);
  s = await state(page);
  const close = s.bounds!.find(b => b.name === 'button:chapter-close')!.rect;
  // The tile's strip right of the list's panel, where none of the panel's own buttons can take the tap.
  const list = await page.evaluate(() => (window.__phaserGame!.scene.getScene('Lobby') as unknown as { list: { rect: Rect } | null }).list!.rect);
  const left = list.x + list.w + 4, strip = { x: left, y: tile.y, w: tile.x + tile.w - left, h: tile.h };
  expect(strip.w).toBeGreaterThan(8);

  // Act: 닫기, then the 이야기 tile in the same page task: the list's panel is sliding out (its blocker
  // off, the list not yet gone), and the lobby refuses to open it again (openChapter).
  await tapsAtOnce(page, [close, strip]);
  await expect.poll(async () => (await state(page)).lobby?.chapterList ?? null).toBeNull();
  await settle(page);

  // Assert: 닫기's tap alone; the refused tile tap sounded nothing and opened nothing.
  expect((await state(page)).lobby!.modal).toBeNull();
  expect(await cues(page, 'ui.tap')).toBe(2);

  // Act + Assert: the same strip once the list has gone opens it, with the tap (the strip is the tile's).
  await tap(page, strip);
  await expect.poll(async () => (await state(page)).lobby?.modal).toBe('chapter');
  expect(await cues(page, 'ui.tap')).toBe(3);
  expect(await plays(page, TAP)).toBe(3);
  expect(errors).toEqual([]);
});
