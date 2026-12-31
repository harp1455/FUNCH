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
// refuses (the list still closing). Every screen's Button sounds no tap where its screen refuses it
// (its onTap returns false): the screen still coming in, a list, menu or popup of its own still closing
// (a popup's own button tapped again as it closes too), the tab or setting already shown, 스킵 at a
// choice; the blocks at the end check the lobby, the title, the event hub and the menu, then the party,
// run and battle screens, then the care room, the story, 회상 and 앨범.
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
import { defaultTuning } from '../../src/core/tuning';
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
/** The rect of the button named `name` (state.bounds, `button:<name>`). */
const named = async (page: Page, name: string): Promise<Rect> => (await state(page)).bounds!.find(b => b.name === `button:${name}`)!.rect;
/**
 * The part of rect `r` outside panel `p` (its largest side strip, 4 px clear of the panel), so a
 * tap there reaches the button under a closing popup and no button of the popup can take it.
 */
const beside = (r: Rect, p: Rect): Rect => {
  const m = 4, x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  const parts: Rect[] = [
    { x: x0, y: y0, w: Math.min(x1, p.x - m) - x0, h: r.h },
    { x: Math.max(x0, p.x + p.w + m), y: y0, w: x1 - Math.max(x0, p.x + p.w + m), h: r.h },
    { x: x0, y: y0, w: r.w, h: Math.min(y1, p.y - m) - y0 },
    { x: x0, y: Math.max(y0, p.y + p.h + m), w: r.w, h: y1 - Math.max(y0, p.y + p.h + m) },
  ].filter(q => q.w >= 8 && q.h >= 8);
  expect(parts.length, `${JSON.stringify(r)} has no strip outside ${JSON.stringify(p)}`).toBeGreaterThan(0);
  return parts.sort((a, b) => b.w * b.h - a.w * a.h)[0];
};
/**
 * How many popups (src/ui/Modal.ts, at depth 1000) scene `key` holds now. A check that a refused tap
 * opened no popup counts these, not the scene's published field: the closing popup's onClose clears
 * that field whatever opened meanwhile.
 */
const popups = (page: Page, key: string): Promise<number> => page.evaluate(k =>
  window.__phaserGame!.scene.getScene(k)!.children.list.filter(o => (o as unknown as { depth: number }).depth === 1000).length, key);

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


// The lobby, the title, the event hub, the menu and their popups: a Button whose screen refuses the
// tap (onTap returns false: the screen still coming in, a list, menu or popup still closing, the
// tab shown already, the lobby leaving) sounds nothing; the taps they take sound once each.
test.describe('@sound refused taps on the lobby, the title, the event hub, the menu and their popups', () => {
  /** On the event clock (KST): the season fixture's event "winter" is open (as events.spec.ts AT.open). */
  const WINTER_OPEN = Date.parse('2027-01-03T12:00:00+09:00');

  /**
   * The season fixture (tests/unit/fixtures/season/pack.json) over the base pack, as events.spec.ts
   * installs it: its hunt meets only its own enemy (a pack naming an enemy it lacks is not installed).
   */
  async function seasonPack(): Promise<{ version: string }> {
    const { readFileSync } = await import('node:fs');
    const pack = JSON.parse(readFileSync('tests/unit/fixtures/season/pack.json', 'utf8')) as { version: string; runs: Record<string, { battles: string[][] }> };
    pack.runs = Object.fromEntries(Object.entries(pack.runs).map(([id, r]) => [id, { ...r, battles: r.battles.map(b => b.map(() => 'snowman')) }]));
    return pack;
  }

  /**
   * As withSounds, with the seed optional (none: a first run, no name yet) and the event clock
   * pinned at `now` when given (the test seam window.__funchNow).
   */
  async function soundsAt(page: Page, query: string, opts: { save?: string; pack?: { version: string }; now?: number } = {}): Promise<string[]> {
    await fakeAudio(page);
    await seedPack(page, opts.pack ?? emptyPack('1.0.1') as { version: string }, {}, SOUNDS);
    if (opts.save !== undefined) await seed(page, opts.save);
    if (opts.now !== undefined) await page.addInitScript((at) => { window.__funchNow = () => at; }, opts.now);
    const errors = await open(page, query);
    await expect.poll(async () => (await voices(page)).decoded).toEqual(expect.arrayContaining(Object.values(IDS)));
    return errors;
  }


  /**
   * Puts on, in the page itself, a tap on the lobby's 메뉴 plate at the first of Phaser's frames the
   * lobby is up in (its create done), while it is still coming in (not ready: the wipe and the
   * column's entrance, input on). Put it on before the tap that brings the lobby. Returns a wait
   * that says whether the lobby was still coming in at the tap.
   */
  async function tapMenuWhileEntering(page: Page): Promise<() => Promise<boolean>> {
    await page.evaluate(() => {
      type R = { x: number; y: number; w: number; h: number };
      const game = window.__phaserGame!, t0 = performance.now();
      (window as unknown as { __menuTap: Promise<boolean> }).__menuTap = new Promise<boolean>((done, fail) => {
        const frame = (): void => {
          const sc = game.scene.getScene('Lobby') as unknown as { sys: { isActive(): boolean }; ready: boolean; menu?: { bounds(): R } };
          if (!sc.sys.isActive() || !sc.menu) {
            if (performance.now() - t0 > 15_000) { game.events.off('postrender', frame); fail(new Error('the lobby never came in')); }
            return;
          }
          game.events.off('postrender', frame);
          queueMicrotask(() => { // once Phaser's own frame is over
            const entering = !sc.ready, r = sc.menu!.bounds();
            const view = (window.game!.state as { view: R }).view;
            const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / view.w;
            const x = box.x + (r.x + r.w / 2 - view.x) * k, y = box.y + (r.y + r.h / 2 - view.y) * k;
            for (const type of ['mousemove', 'mousedown', 'mouseup']) {
              canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
            }
            done(entering);
          });
        };
        game.events.on('postrender', frame);
      });
    });
    return () => page.evaluate(() => (window as unknown as { __menuTap: Promise<boolean> }).__menuTap);
  }

  test('the chapter tab shown, the lobby\'s 메뉴 plate under the closing list and the closing menu\'s own buttons are silent', async ({ page }) => {
    // Arrange: a save in chapter 2, so the list has a tab per chapter; the 이야기 tile opens it, with the tap.
    const errors = await soundsAt(page, 'scene=Lobby', { save: seedSave({ chapter: 'ch2', seenScenes: PAST_INTRO }) });
    let s = await arrive(page, 'Lobby');
    await tap(page, s.lobby!.buttons.story.rect);
    await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(1);
    let list = (await state(page)).lobby!.chapterList!;
    const shown = list.chapter, other = Object.keys(list.tabs).find(id => id !== shown)!;
    expect(other).toBeDefined();

    // Act + Assert: the tab shown already does nothing, silently; another tab shows its chapter, with the tap.
    await tap(page, list.tabs[shown].rect);
    await settle(page);
    expect((await state(page)).lobby!.chapterList!.chapter).toBe(shown);
    expect(await cues(page, 'ui.tap')).toBe(1);
    await tap(page, list.tabs[other].rect);
    await expect.poll(async () => (await state(page)).lobby?.chapterList?.chapter).toBe(other);
    expect(await cues(page, 'ui.tap')).toBe(2);

    // Act: 닫기, then the 메뉴 plate (right of the list's panel) in the same page task: the list is
    // sliding out (its blocker off, the lobby still covered: openMenu refuses).
    s = await state(page);
    list = s.lobby!.chapterList!;
    await tapsAtOnce(page, [await named(page, 'chapter-close'), s.lobby!.buttons.menu.rect]);
    await expect.poll(async () => (await state(page)).lobby?.chapterList ?? null).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone; the menu did not open.
    expect((await state(page)).lobby!.modal).toBeNull();
    expect(await popups(page, 'Lobby')).toBe(0);
    expect(await cues(page, 'ui.tap')).toBe(3);

    // Act + Assert: the plate once the list has gone opens the menu, with the tap.
    await tap(page, s.lobby!.buttons.menu.rect);
    await expect.poll(async () => (await state(page)).lobby?.modal).toBe('menu');
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(4);

    // Act: the menu's 닫기, then its 도움말 tile, a 글자 속도 step not set, its 데이터 초기화 tile and
    // its 타이틀로 tile, in the same page task: the menu is closing, and all of them refuse.
    const m = (await state(page)).lobby!.gameMenu!;
    const step = Object.keys(m).find(k => k.startsWith('textSpeed-') && !m[k].selected)!;
    await tapsAtOnce(page, [m.close.rect, m.help.rect, m[step].rect, m.reset.rect, m.action.rect]);
    await expect.poll(async () => (await state(page)).lobby?.gameMenu ?? null).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone; no help or reset card over the lobby, and no wipe to the title.
    expect((await state(page)).lobby!.modal).toBeNull();
    expect(await popups(page, 'Lobby')).toBe(0);
    expect((await state(page)).scene).toBe('Lobby');
    expect(await cues(page, 'ui.tap')).toBe(5);
    expect(await plays(page, TAP)).toBe(5);
    expect(errors).toEqual([]);
  });

  test('the lobby\'s 메뉴 plate while it comes in and a second 확인 on the chapter-open card are silent', async ({ page }) => {
    // Arrange: the lobby, then the event hub (the 이벤트 plate, with the tap).
    const errors = await soundsAt(page, 'scene=Lobby', { save: seedSave({ seenScenes: PAST_INTRO }) });
    const chapter = (await arrive(page, 'Lobby')).lobby!.chapter.id;
    await tap(page, (await state(page)).lobby!.events.entry.rect);
    const e = (await arrive(page, 'Event')).event!;
    expect(await cues(page, 'ui.tap')).toBe(1);
    // A chapter move for the lobby to announce once it is ready (as a commit leaves it, ctx.ts CHAPTER_OPENED_KEY).
    await page.evaluate((to) => window.__phaserGame!.registry.set('chapterOpened', { from: to, to }), chapter);

    // Act: 뒤로 (its tap), and the 메뉴 plate at the lobby's first frame, while it comes in.
    const early = await tapMenuWhileEntering(page);
    await tap(page, e.targets.back);

    // Assert: the lobby took no tap while it came in (no menu), silently; the card came up once it was ready.
    expect(await early()).toBe(true);
    await expect.poll(async () => (await state(page)).lobby?.modal ?? null).toBe('chapterOpen');
    expect((await state(page)).lobby!.gameMenu).toBeNull();
    expect(await cues(page, 'ui.tap')).toBe(2);

    // Act: 확인 twice in one page task: the second lands on the closing card.
    await settle(page);
    const ok = (await state(page)).lobby!.chapterOpen!.ok.rect;
    await tapsAtOnce(page, [ok, ok]);
    await expect.poll(async () => (await state(page)).lobby?.chapterOpen ?? null).toBeNull();

    // Assert: one tap.
    expect(await cues(page, 'ui.tap')).toBe(3);
    expect(await plays(page, TAP)).toBe(3);
    expect(errors).toEqual([]);
  });

  test('the event hub\'s tab shown and its 메뉴 and 지난 이벤트 plates under a closing popup are silent', async ({ page }) => {
    // Arrange: the season's event open, its hub on the 이야기 tab; a closed autumn event besides, for 지난 이벤트.
    const pack = await seasonPack() as { version: string; events: Record<string, Record<string, unknown>> };
    pack.events.autumn = { ...JSON.parse(JSON.stringify(pack.events.winter)) as Record<string, unknown>, id: 'autumn', title: '가을 운동회', opens: '2026-11-01T05:00:00+09:00', closes: '2026-11-15T05:00:00+09:00' };
    const errors = await soundsAt(page, 'scene=Event', { pack, now: WINTER_OPEN, save: seedSave({ seenScenes: ['prologue_world'] }) });
    let e = (await arrive(page, 'Event')).event!;
    expect(e).toMatchObject({ eventId: 'winter', tab: 'story' });

    // Act + Assert: the tab shown does nothing, silently; 보상 shows its list, with the tap.
    await tap(page, e.tabs.story.rect);
    await settle(page);
    expect((await state(page)).event!.tab).toBe('story');
    expect(await cues(page, 'ui.tap')).toBe(0);
    await tap(page, e.tabs.rewards.rect);
    await expect.poll(async () => (await state(page)).event?.tab).toBe('rewards');
    expect(await cues(page, 'ui.tap')).toBe(1);

    // Act: the 메뉴 plate opens the menu, with the tap; then its 닫기 and the plate in one page task
    // (the menu is sliding out: the hub is still busy and refuses the plate).
    await tap(page, e.targets.menu.rect);
    await expect.poll(async () => (await state(page)).event?.modal).toBe('menu');
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(2);
    e = (await state(page)).event!;
    await tapsAtOnce(page, [e.gameMenu!.close.rect, e.targets.menu.rect]);
    await expect.poll(async () => (await state(page)).event?.gameMenu ?? null).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone; no menu again.
    expect((await state(page)).event!.modal).toBeNull();
    expect(await popups(page, 'Event')).toBe(0);
    expect(await cues(page, 'ui.tap')).toBe(3);

    // Act: 지난 이벤트 opens its list, with the tap; then the list's 닫기 and 지난 이벤트 again in one
    // page task (the list, centred, leaves the top band clear; it is sliding out and the hub refuses).
    await tap(page, e.targets.past.rect);
    await expect.poll(async () => (await state(page)).event?.modal).toBe('list');
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(4);
    e = (await state(page)).event!;
    await tapsAtOnce(page, [e.list!.close!.rect, e.targets.past.rect]);
    await expect.poll(async () => (await state(page)).event?.list ?? null).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone; no list again.
    expect((await state(page)).event!.modal).toBeNull();
    expect(await popups(page, 'Event')).toBe(0);
    expect(await cues(page, 'ui.tap')).toBe(5);
    expect(await plays(page, TAP)).toBe(5);
    expect(errors).toEqual([]);
  });

  test('the new-event notice\'s 보러 가기 and 닫기 on the closing notice are silent', async ({ page }) => {
    // Arrange: the season's event open and not yet announced on this device: the lobby shows the notice.
    const errors = await soundsAt(page, 'scene=Lobby', { pack: await seasonPack(), now: WINTER_OPEN, save: seedSave({ seenScenes: ['prologue_world'] }) });
    await arrive(page, 'Lobby');
    await expect.poll(async () => (await state(page)).lobby?.modal ?? null).toBe('notice');
    await settle(page);
    const n = (await state(page)).lobby!.notice!, before = await cues(page, 'ui.tap');

    // Act: 닫기, 보러 가기 and 닫기 again in one page task: the last two land on the closing notice.
    await tapsAtOnce(page, [n.close.rect, n.go.rect, n.close.rect]);
    await expect.poll(async () => (await state(page)).lobby?.notice ?? null).toBeNull();
    await settle(page);

    // Assert: the first 닫기's tap alone; 보러 가기 did not go to the hub.
    const s = await state(page);
    expect(s.scene).toBe('Lobby');
    expect(s.lobby!.modal).toBeNull();
    expect(await popups(page, 'Lobby')).toBe(0);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    expect(errors).toEqual([]);
  });

  test('결정 on the closing name entry is silent', async ({ page }) => {
    // Arrange: a first run (no save, no name): the screen tap opens the name entry, with the tap.
    const errors = await soundsAt(page, '');
    const t = (await arrive(page, 'Title')).title!;
    await tap(page, t.targets.start);
    await expect.poll(async () => (await state(page)).title?.modal).toBe('name');
    await page.locator('#player-name').fill('한결');
    await expect.poll(async () => (await state(page)).title?.confirm?.enabled).toBe(true);
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(1);

    // Act: the entry's 닫기, then 결정 in the same page task: the entry is closing (its input gone).
    await tapsAtOnce(page, [await named(page, 'close'), (await state(page)).title!.confirm!.rect]);
    await expect.poll(async () => (await state(page)).title?.modal ?? null).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone; the title stays, no name saved.
    const s = await state(page);
    expect(s.scene).toBe('Title');
    expect(s.progress!.playerName).toBe('');
    expect(await cues(page, 'ui.tap')).toBe(2);
    expect(errors).toEqual([]);
  });
  test('a tap on the featured companion sounds the tap when he speaks, none under the closing chapter list', async ({ page }) => {
    // Arrange: the lobby, with nothing open.
    const errors = await soundsAt(page, 'scene=Lobby', { save: seedSave({ seenScenes: PAST_INTRO }) });
    let s = await arrive(page, 'Lobby');
    const target = s.lobby!.talkTargets[0];

    // Act: a tap on him.
    await tap(page, target);

    // Assert: he speaks, with the tap.
    await expect.poll(async () => (await state(page)).lobby?.talk ?? null).not.toBeNull();
    expect(await cues(page, 'ui.tap')).toBe(1);

    // Act: 이야기 opens the chapter list; then its 닫기 and a tap on him beside the list, in one page task.
    await tap(page, s.lobby!.buttons.story.rect);
    await expect.poll(async () => (await state(page)).lobby?.chapterList?.settled ?? false).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(2);
    s = await state(page);
    const list = await page.evaluate(() => (window.__phaserGame!.scene.getScene('Lobby') as unknown as { list: { rect: { x: number; y: number; w: number; h: number } } }).list.rect);
    await tapsAtOnce(page, [await named(page, 'chapter-close'), beside(target, list)]);
    await expect.poll(async () => (await state(page)).lobby?.chapterList ?? null).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone.
    expect(await cues(page, 'ui.tap')).toBe(3);
    expect(errors).toEqual([]);
  });
});

// Refused taps on the party, run and battle screens' buttons (spec PR 3, the 버튼 bullet: a Button
// whose work is blocked returns false from onTap and sounds no tap). Each refusal is a tap in the same
// page task as a popup's 닫기 or 취소 (tapsAtOnce): the popup's blocker goes at once, the screen's
// field only once it has slid out, so the screen still refuses the button. The tap lands on a part of
// the button outside the popup's panel where there is one. (A tap after a button that starts a wipe
// never reaches a button: wipeTo turns input off at once.)
test.describe('@sound refused button taps: party, run, battle', () => {
  /**
   * A test-only pack: a post that stands many strikes, a one-battle hunt against it with no augment
   * pick (with a par, so all three medals are on its board and a record holding them can sweep it).
   * Dummy text only.
   */
  const HUNT = 'test_sfx_refuse';
  const REFUSE_PACK = {
    id: 'test_sfx_refuse', version: '0.1.6',
    characters: {}, skills: {}, augments: {}, scenes: {}, scripts: {}, chapters: {}, upgrades: [],
    enemies: { test_sfx_refuse_post: { id: 'test_sfx_refuse_post', name: '[시험 기둥]', base: { hp: 900, atk: 1, def: 0, spd: 1, crit: 0, reflect: 0 }, pattern: ['e_bite'] } },
    runs: { [HUNT]: { id: HUNT, name: '[시험 거절 소리]', battles: [['test_sfx_refuse_post']], augmentChoices: 0, par: 4, rewards: { exp: 10, currency: 10 } } },
  };

  /** The largest part of rect `r` that rect `p` (a popup's panel) leaves uncovered (w or h 0: none). */
  const outside = (r: Rect, p: Rect): Rect => {
    const right = Math.max(r.x, p.x + p.w), below = Math.max(r.y, p.y + p.h);
    const parts: Rect[] = [
      { x: r.x, y: r.y, w: Math.min(r.w, p.x - r.x), h: r.h },
      { x: right, y: r.y, w: r.x + r.w - right, h: r.h },
      { x: r.x, y: r.y, w: r.w, h: Math.min(r.h, p.y - r.y) },
      { x: r.x, y: below, w: r.w, h: r.y + r.h - below },
    ].filter(q => q.w > 0 && q.h > 0);
    return parts.sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? { x: r.x, y: r.y, w: 0, h: 0 };
  };
  /** `r` uncovered by `p`, checked to be big enough to tap. */
  const clear = (r: Rect, p: Rect): Rect => {
    const q = outside(r, p);
    expect(Math.min(q.w, q.h), `a part of ${JSON.stringify(r)} outside ${JSON.stringify(p)}`).toBeGreaterThan(8);
    return q;
  };

  /**
   * The popup scene `key` holds in its `modal` field once it has come to rest (slid in, fully drawn):
   * its panel's rect and its close button's touch rect.
   */
  async function restingPopup(page: Page, key: string): Promise<{ panel: Rect; close: Rect }> {
    let seen: { panel: Rect; close: Rect } | null = null;
    await expect.poll(async () => {
      seen = await page.evaluate((k) => {
        type M = { closing: boolean; panel: { y: number; alpha: number }; bounds(): Rect; closeButton?: { bounds(): Rect } };
        const m = (window.__phaserGame!.scene.getScene(k) as unknown as { modal: M | null }).modal;
        if (!m || m.closing || !m.closeButton) return null;
        const panel = m.bounds();
        return m.panel.y === panel.y && m.panel.alpha === 1 ? { panel, close: m.closeButton.bounds() } : null;
      }, key);
      return seen !== null;
    }, { timeout: 10_000 }).toBe(true);
    return seen!;
  }

  test('the party screen\'s 메뉴, 강화 and 편성 완료 under a closing 강화 popup sound nothing; 메뉴 once it has gone sounds', async ({ page }) => {
    // Arrange: the party screen (편성 완료) with money for every 강화.
    const errors = await withSounds(page, 'scene=Party', seedSave({ party: ['taeho'], currency: 999_999 }));
    const p = (await arrive(page, 'Party')).party!;
    const sold = Object.values(p.stats).map(v => v.buy).filter(b => b?.enabled).map(b => b!.rect);
    expect(sold.length).toBeGreaterThanOrEqual(2);
    const party = async (): Promise<NonNullable<Screens['party']>> => (await state(page)).party!;
    /** Opens the 강화 popup on the first row (its tap sounds) and returns it at rest. */
    const upgrade = async (): Promise<{ panel: Rect; close: Rect }> => {
      const before = await cues(page, 'ui.tap');
      await tap(page, sold[0]);
      await expect.poll(async () => (await party()).modal).toBe('upgrade');
      expect(await cues(page, 'ui.tap')).toBe(before + 1);
      return restingPopup(page, 'Party');
    };
    /** 취소 and `r` (outside the popup) in one task; returns once the popup has gone. */
    const cancelThen = async (popup: { panel: Rect; close: Rect }, r: Rect): Promise<number> => {
      const before = await cues(page, 'ui.tap');
      await tapsAtOnce(page, [popup.close, clear(r, popup.panel)]);
      const after = await cues(page, 'ui.tap');
      await expect.poll(async () => (await party()).modal).toBeNull();
      return after - before;
    };

    // Act + Assert: 메뉴 while the popup slides out: 취소's tap alone, and no menu.
    expect(await cancelThen(await upgrade(), p.targets.menu.rect)).toBe(1);
    await settle(page);
    expect((await party()).modal).toBeNull();
    expect(await popups(page, 'Party')).toBe(0);

    // Act + Assert: another row's 강화: no second popup, no tap.
    expect(await cancelThen(await upgrade(), sold[1])).toBe(1);
    await settle(page);
    expect((await party()).modal).toBeNull();
    expect(await popups(page, 'Party')).toBe(0);

    // Act + Assert: 편성 완료: the screen stays, no tap.
    expect(await cancelThen(await upgrade(), p.cta.rect)).toBe(1);
    await settle(page);
    expect((await state(page)).scene).toBe('Party');
    expect((await party()).ready).toBe(true);

    // Act + Assert: the popup's own 강화 as it slides out (a Panel takes no taps): nothing bought, no tap.
    const popup = await upgrade(), wallet = (await party()).currency, buy = (await party()).confirm!.rect;
    let before = await cues(page, 'ui.tap');
    await tapsAtOnce(page, [popup.close, buy]);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    await expect.poll(async () => (await party()).modal).toBeNull();
    expect((await party()).currency).toBe(wallet);

    // Act + Assert: 메뉴 once nothing closes opens the menu, with the tap.
    before = await cues(page, 'ui.tap');
    await tap(page, p.targets.menu.rect);
    await expect.poll(async () => (await party()).modal).toBe('menu');
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    expect(errors).toEqual([]);
  });

  test('the party screen\'s 소탕 and its popup\'s 소탕 under the closing 소탕 popup sound nothing', async ({ page }) => {
    // Arrange: the party screen headed for a hunt whose record holds every medal (소탕 opens its confirm).
    const save = seedSave({ party: ['taeho'], hunts: { [HUNT]: { lost: 0, clears: 1, best: 3, medals: ['safe', 'swift', 'rally'] } } });
    const errors = await withSounds(page, `scene=Party&run=${HUNT}`, save, REFUSE_PACK);
    const p = (await arrive(page, 'Party')).party!;
    expect(p.sweep).toMatchObject({ enabled: true, open: true });
    const party = async (): Promise<NonNullable<Screens['party']>> => (await state(page)).party!;
    /** Opens the 소탕 popup (its tap sounds) and returns it at rest. */
    const sweepPopup = async (): Promise<{ panel: Rect; close: Rect }> => {
      const before = await cues(page, 'ui.tap');
      await tap(page, p.sweep!.rect);
      await expect.poll(async () => (await party()).modal).toBe('sweep');
      expect(await cues(page, 'ui.tap')).toBe(before + 1);
      return restingPopup(page, 'Party');
    };

    // Act + Assert: 취소, then the popup's 소탕 in the same task: no sweep, 취소's tap alone.
    let popup = await sweepPopup();
    const confirm = (await party()).confirm!.rect;
    let before = await cues(page, 'ui.tap');
    await tapsAtOnce(page, [popup.close, confirm]);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    await expect.poll(async () => (await party()).modal).toBeNull();
    await settle(page);
    expect((await state(page)).scene).toBe('Party');

    // Act + Assert: 취소, then the screen's 소탕: no second popup, 취소's tap alone.
    popup = await sweepPopup();
    before = await cues(page, 'ui.tap');
    await tapsAtOnce(page, [popup.close, clear(p.sweep!.rect, popup.panel)]);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    await expect.poll(async () => (await party()).modal).toBeNull();
    await settle(page);
    expect((await party()).modal).toBeNull();
    expect(await popups(page, 'Party')).toBe(0);
    expect(errors).toEqual([]);
  });

  test('the run hub\'s 전투 시작 under its closing augment list sounds nothing; once the list has gone it sounds and starts the battle', async ({ page }) => {
    // Arrange: the first hunt's opening pick taken, on the run hub with its augment.
    const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
    await tap(page, (await arrive(page, 'Party')).party!.cta.rect);
    let s = await arrive(page, 'Augment');
    await tap(page, s.augment!.cards[0]);
    await expect.poll(async () => (await state(page)).augment!.selected).toBe(s.augment!.candidates[0]);
    await tap(page, (await state(page)).augment!.cta.rect);
    s = await arrive(page, 'Run');
    const run = s.run!;
    /** The run hub's open popup ('augments': the augment list), as RunScene publishes it. */
    const popupOpen = async (): Promise<string | null> => ((await state(page)).run as unknown as { modal: string | null }).modal;
    expect(run.targets.augments.length).toBeGreaterThan(0);
    await tap(page, run.targets.augments[0]);
    await expect.poll(popupOpen).toBe('augments');
    const popup = await restingPopup(page, 'Run');
    const before = await cues(page, 'ui.tap');

    // Act: 닫기, then 전투 시작 in the same task (the list still sliding out).
    await tapsAtOnce(page, [popup.close, clear(run.cta.rect, popup.panel)]);
    const after = await cues(page, 'ui.tap');
    await expect.poll(popupOpen).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone, and the hub stays.
    expect(after).toBe(before + 1);
    expect((await state(page)).scene).toBe('Run');
    expect((await state(page)).run!.ready).toBe(true);

    // Act + Assert: 전투 시작 now: its tap, and the battle.
    await tap(page, run.cta.rect);
    await arrive(page, 'Battle');
    expect(await cues(page, 'ui.tap')).toBe(before + 2);
    expect(errors).toEqual([]);
  });

  test('the pause panel\'s 막기 판정 in use, and 전투 도움말 under the closing augment list, sound nothing', async ({ page }) => {
    // Arrange: 태호 against a post that stands, AUTO off; paused on his turn (the plate's tap).
    const errors = await withSounds(page, `scene=Battle&run=${HUNT}&seed=1`, seedSave({ party: ['taeho'] }), REFUSE_PACK);
    await arrive(page, 'Battle');
    await expect.poll(async () => (await state(page)).battle!.awaiting, { timeout: 20_000 }).toBe(true);
    let before = await cues(page, 'ui.tap');
    await tap(page, (await state(page)).battle!.targets.pause.rect);
    await expect.poll(async () => (await state(page)).battle!.pausePanel).not.toBeNull();
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    const panel = (await state(page)).battle!.pausePanel!;
    const assists = (['block-tap', 'block-easy', 'block-auto'] as const);
    const inUse = assists.find(k => panel[k].selected)!, other = assists.find(k => !panel[k].selected)!;

    // Act + Assert: the 막기 판정 in use: nothing changes, silently.
    before = await cues(page, 'ui.tap');
    await tap(page, panel[inUse].rect);
    await settle(page);
    expect((await state(page)).battle!.pausePanel![inUse].selected).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(before);

    // Act + Assert: another: it is chosen, with the tap.
    before = await cues(page, 'ui.tap');
    await tap(page, panel[other].rect);
    await expect.poll(async () => (await state(page)).battle!.pausePanel![other].selected).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);

    // Arrange: 이번 토벌 증강 opens the augment list (with the tap).
    before = await cues(page, 'ui.tap');
    await tap(page, panel.augments.rect);
    await expect.poll(async () => (await state(page)).battle!.popup).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    const popup = await restingPopup(page, 'Battle');

    // Act: 닫기, then 전투 도움말 in the same task (the list still sliding out). The list covers all but
    // a sliver of it, so the tap lands on its centre, under the list's panel: a Panel takes no taps,
    // and the list (no augment yet) has no button there but 닫기.
    const help = panel.help.rect, at = { x: help.x + help.w / 2, y: help.y + help.h / 2 }, c = popup.close;
    expect(at.x >= c.x && at.x <= c.x + c.w && at.y >= c.y && at.y <= c.y + c.h).toBe(false);
    before = await cues(page, 'ui.tap');
    await tapsAtOnce(page, [popup.close, help]);
    const after = await cues(page, 'ui.tap');
    await expect.poll(async () => (await state(page)).battle!.popup).toBe(false);
    await settle(page);

    // Assert: 닫기's tap alone, and no help opened.
    expect(after).toBe(before + 1);
    expect((await state(page)).battle!.popup).toBe(false);
    expect(await popups(page, 'Battle')).toBe(0);

    // Act + Assert: 전투 도움말 now opens, with the tap.
    before = await cues(page, 'ui.tap');
    await tap(page, panel.help.rect);
    await expect.poll(async () => (await state(page)).battle!.popup).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    expect(errors).toEqual([]);
  });
});

// --- refused taps on the care room, the story, 회상 and 앨범 (통합 할 일 13 PR 3: a Button whose
// onTap returns false sounds no tap). Each screen refuses a tap while a popup of its own is still
// closing (its blocker is off at once, the screen's field is cleared only once it has gone), or
// before its entrance is over; such a tap does nothing and sounds nothing. A tap that lands on a
// popup's own button while it closes (닫기 again, 스킵, 다시 보기) is refused the same way.

test.describe('@sound refused taps: care room, story, 회상, 앨범', () => {
  /** The stories seen once 「첫 과열」 has been watched (taeho_adult_1 waits on it), and with 강태호 · 1단계 seen too. */
  const PAST_FIRSTHEAT = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat'];
  const PAST_TAEHO_1 = [...PAST_FIRSTHEAT, 'taeho_adult_1'];


  /**
   * The world rect popup `field` of scene `key` stands at once it has come to rest (a Modal, the
   * backlog, or a GameMenu / CalmChoice / SkipAsk holding a Modal), or null while it is not up or still moving.
   */
  const restRect = (page: Page, key: string, field: string): Promise<Rect | null> => page.evaluate(([k, f]) => {
    type Node = { alpha: number; y: number };
    type Pop = { panel?: Node; sheet?: Node; modal?: Pop; bounds(): { x: number; y: number; w: number; h: number } };
    const o = (window.__phaserGame!.scene.getScene(k) as unknown as Record<string, Pop | null | undefined>)[f];
    const pop = o?.modal ?? o;
    const node = pop?.panel ?? pop?.sheet;
    if (!pop || !node) return null;
    const rest = pop.bounds();
    return node.alpha === 1 && node.y === rest.y ? rest : null;
  }, [key, field] as const);
  /** Waits until that popup has come to rest; returns its rect. */
  async function rested(page: Page, key: string, field: string): Promise<Rect> {
    await expect.poll(() => restRect(page, key, field)).not.toBeNull();
    return (await restRect(page, key, field))!;
  }
  /** The world rect of the care room's 전체 명단 button (it has no name of its own). */
  const careRoster = (page: Page): Promise<Rect> => page.evaluate(() => {
    type B = { labelText?: string; bounds?(): { x: number; y: number; w: number; h: number } };
    const list = (window.__phaserGame!.scene.getScene('Care') as unknown as { children: { list: B[] } }).children.list;
    return list.find(o => typeof o.labelText === 'string' && o.labelText.startsWith('전체 명단'))!.bounds!();
  });

  test('@sound the care room\'s 메뉴, 전체 명단, care actions and 지금 보기 sound no tap while its menu closes', async ({ page }) => {
    // Arrange: 강태호 calm with 1단계 open and unseen: a care action and 지금 보기 take taps.
    const errors = await withSounds(page, 'scene=Care', seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT }));
    let c = (await arrive(page, 'Care')).care!;
    const action = Object.values(c.actions)[0];
    expect(action).toMatchObject({ visible: true, enabled: true });
    expect(c.play).toMatchObject({ visible: true, enabled: true });
    const roster = await careRoster(page);
    await tap(page, c.menu.rect);
    const panel = await rested(page, 'Care', 'gameMenu');
    c = (await state(page)).care!;
    expect(await cues(page, 'ui.tap')).toBe(1);

    // Act: 닫기, then in the same page task (the menu sliding out, its blocker off) a care action,
    // 지금 보기, 전체 명단 and 메뉴, each where the menu's panel is not: the room refuses them all.
    await tapsAtOnce(page, [c.gameMenu!.close.rect, beside(action.rect, panel), beside(c.play.rect, panel), beside(roster, panel), beside(c.menu.rect, panel)]);
    await expect.poll(async () => (await state(page)).care!.gameMenu).toBeNull();
    await settle(page);

    // Assert: 닫기's tap alone; nothing was spent, played, listed or opened.
    const s = await state(page);
    expect(await cues(page, 'ui.tap')).toBe(2);
    expect(s.scene).toBe('Care');
    expect(s.care!).toMatchObject({ careLeft: c.careLeft, answer: null, gameMenu: null });
    expect(s.roster ?? null).toBeNull();
    expect(errors).toEqual([]);
  });

  test('@sound 과열 진정 sounds no tap while the menu closes, nor the calm choice\'s buttons while it closes', async ({ page }) => {
    // Arrange: 강태호 overheated, with 1단계 seen and nothing new: 과열 진정 asks how.
    const errors = await withSounds(page, 'scene=Care', seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_TAEHO_1, fatigue: { taeho: defaultTuning.overheatAt } }));
    let c = (await arrive(page, 'Care')).care!;
    expect(c.calm).toMatchObject({ visible: true, enabled: true });
    await tap(page, c.menu.rect);
    const panel = await rested(page, 'Care', 'gameMenu');
    c = (await state(page)).care!;

    // Act: 닫기, then 과열 진정 as the menu slides out.
    await tapsAtOnce(page, [c.gameMenu!.close.rect, beside(c.calm.rect, panel)]);
    await expect.poll(async () => (await state(page)).care!.gameMenu).toBeNull();
    await settle(page);

    // Assert: 메뉴 and 닫기 sounded; the refused 과열 진정 neither asked nor sounded.
    let s = await state(page);
    expect(await cues(page, 'ui.tap')).toBe(2);
    expect(s.care!.calmChoice).toBeNull();
    expect(s.progress!.fatigue.taeho).toBe(defaultTuning.overheatAt);

    // Act: 과열 진정 opens the choice; then 닫기 twice, 스킵하기, 다시 보기 and 빨리 보기 in one page
    // task: the choice is closing from the first 닫기 on and takes none of the rest.
    await tap(page, c.calm.rect);
    await rested(page, 'Care', 'calmChoice');
    const v = (await state(page)).care!.calmChoice!;
    expect(await cues(page, 'ui.tap')).toBe(3);
    await tapsAtOnce(page, [v.close!.rect, v.close!.rect, v.skip.rect, v.replay.rect, v.fast.rect]);
    await expect.poll(async () => (await state(page)).care!.calmChoice).toBeNull();
    await settle(page);

    // Assert: the first 닫기 alone sounded; he is still overheated, no line, no story.
    s = await state(page);
    expect(await cues(page, 'ui.tap')).toBe(4);
    expect(s.scene).toBe('Care');
    expect(s.care!.answer).toBeNull();
    expect(s.progress!.fatigue.taeho).toBe(defaultTuning.overheatAt);
    expect(errors).toEqual([]);
  });

  test('@sound the calm choice\'s scene chip already picked sounds no tap, the other one does', async ({ page }) => {
    // Arrange: 강태호 overheated with 1단계 and 2단계 seen: the choice shows both as chips, the one seen last picked.
    const errors = await withSounds(page, 'scene=Care', seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: [...PAST_TAEHO_1, 'taeho_adult_2'], fatigue: { taeho: defaultTuning.overheatAt } }));
    const c = (await arrive(page, 'Care')).care!;
    await tap(page, c.calm.rect);
    await rested(page, 'Care', 'calmChoice');
    const v = (await state(page)).care!.calmChoice!;
    expect(v.scenes).toHaveLength(2);
    const picked = v.scenes.find(x => x.selected)!, other = v.scenes.find(x => !x.selected)!;
    const before = await cues(page, 'ui.tap');

    // Act + Assert: the chip picked already: nothing changes, silently.
    await tap(page, picked.rect!);
    await settle(page);
    expect((await state(page)).care!.calmChoice!.picked).toBe(picked.id);
    expect(await cues(page, 'ui.tap')).toBe(before);

    // Act + Assert: the other chip is picked, with the tap.
    await tap(page, other.rect!);
    await expect.poll(async () => (await state(page)).care!.calmChoice!.picked).toBe(other.id);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    expect(errors).toEqual([]);
  });

  test('@sound the member list\'s role tab shown on its first page sounds no tap, another tab does', async ({ page }) => {
    // Arrange: the care room's 전체 명단 opens on 전체, its first page.
    const errors = await withSounds(page, 'scene=Care', seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT }));
    await arrive(page, 'Care');
    await tap(page, await careRoster(page));
    await expect.poll(async () => (await state(page)).roster ?? null).not.toBeNull();
    await settle(page);
    const before = await cues(page, 'ui.tap');

    // The list's role tabs (in its box, which the bounds list does not walk into).
    const tab = (i: number): Promise<Rect> => page.evaluate(n => {
      type B = { name: string; bounds?(): { x: number; y: number; w: number; h: number } };
      const box = window.__phaserGame!.scene.getScene('Care')!.children.getByName('roster') as unknown as { list: B[] };
      return box.list.find(o => o.name === `roster-tab-${n}`)!.bounds!();
    }, i);

    // Act + Assert: 전체 again: nothing changes, silently.
    await tap(page, await tab(0));
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(before);

    // Act + Assert: 공격: its members, with the tap.
    await tap(page, await tab(1));
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(before + 1);
    expect(errors).toEqual([]);
  });

  test('@sound the care room sounds no tap for its buttons before its entrance is over', async ({ page }) => {
    // Arrange: the lobby; 강태호 calm with 1단계 ready. In the page, from the frame the care room is
    // created (its wipe still to uncover it, input already on), 메뉴, 전체 명단, a care action and 지금 보기 are tapped.
    const errors = await withSounds(page, 'scene=Lobby', seedSave({ questsDone: ['q_ch1_hunt1'], seenScenes: PAST_FIRSTHEAT }));
    const s = await arrive(page, 'Lobby');
    expect(s.lobby!.modal).toBeNull();
    await page.evaluate(() => {
      type R = { x: number; y: number; w: number; h: number };
      type B = { bounds(): R; visible: boolean; disabled: boolean; labelText: string };
      const game = window.__phaserGame!;
      const sc = game.scene.getScene('Care') as unknown as {
        events: { once(e: string, f: () => void): void }; ready: boolean; menu: B; actions: Map<string, B>; status: { play: B }; children: { list: Partial<B>[] };
      };
      const tapAt = (r: R): void => {
        const view = (window.game!.state as { view: R }).view;
        const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / view.w;
        const x = box.x + (r.x + r.w / 2 - view.x) * k, y = box.y + (r.y + r.h / 2 - view.y) * k;
        for (const type of ['mousemove', 'mousedown', 'mouseup']) {
          canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
        }
      };
      (window as unknown as { __careEarly: Promise<unknown> }).__careEarly = new Promise(done => {
        sc.events.once('create', () => queueMicrotask(() => { // once Phaser's own frame is over
          const roster = sc.children.list.find(o => typeof o.labelText === 'string' && o.labelText.startsWith('전체 명단')) as B;
          const buttons = [sc.menu, roster, [...sc.actions.values()][0], sc.status.play];
          const seen = buttons.map(b => ({ label: b.labelText, ready: sc.ready, live: b.visible && !b.disabled }));
          for (const b of buttons) tapAt(b.bounds());
          done(seen);
        }));
      });
    });

    // Act: the lobby's 케어 tile.
    await tap(page, s.lobby!.buttons.care.rect);
    const early = await page.evaluate(() => (window as unknown as { __careEarly: Promise<{ label: string; ready: boolean; live: boolean }[]> }).__careEarly);
    const c = (await arrive(page, 'Care')).care!;
    await settle(page);

    // Assert: the four were tapped while the room was not ready, each live; only the tile sounded,
    // and none of them did anything.
    expect(early).toHaveLength(4);
    expect(early.every(e => !e.ready && e.live)).toBe(true);
    expect(await cues(page, 'ui.tap')).toBe(1);
    const now = await state(page);
    expect(now.care!).toMatchObject({ careLeft: c.careLeft, answer: null, gameMenu: null });
    expect(now.scene).toBe('Care');
    expect(now.roster ?? null).toBeNull();
    expect(errors).toEqual([]);
  });

  test('@sound 회상\'s 메뉴 and 앨범 sound no tap while the menu or the conditions popup closes, nor the tab shown', async ({ page }) => {
    // Arrange: 회상 on 전체, with locked cards.
    const errors = await withSounds(page, 'scene=Gallery', seedSave({ seenScenes: PAST_FIRSTHEAT }));
    let g = (await arrive(page, 'Gallery')).gallery!;
    expect(g.filter).toBe('all');
    expect(g.targets.album.enabled).toBe(true);

    // Act + Assert: the tab shown already does nothing, silently.
    await tap(page, g.targets.tabs.all);
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(0);

    // Act: 메뉴, then 닫기 and, as the menu slides out, 메뉴 and 앨범 again.
    await tap(page, g.targets.menu.rect);
    let panel = await rested(page, 'Gallery', 'gameMenu');
    g = (await state(page)).gallery!;
    await tapsAtOnce(page, [g.gameMenu!.close.rect, beside(g.targets.menu.rect, panel), beside(g.targets.album.rect, panel)]);
    await expect.poll(async () => (await state(page)).gallery!.modal).toBeNull();
    await settle(page);

    // Assert: 메뉴 and 닫기 alone; 회상 is still up, nothing open.
    expect(await cues(page, 'ui.tap')).toBe(2);
    expect((await state(page)).scene).toBe('Gallery');

    // Act: a locked card's conditions, then 닫기 twice, 메뉴 and 앨범 in one page task.
    const locked = g.entries.filter(e => e.state === 'locked').map(e => g.targets.cards[e.id]).find(r => r && r.y + r.h < 1040)!;
    expect(locked).toBeDefined();
    await tap(page, locked);
    await expect.poll(async () => (await state(page)).gallery!.modal).toBe('conditions');
    panel = await rested(page, 'Gallery', 'modal');
    expect(await cues(page, 'ui.tap')).toBe(3);
    const close = await page.evaluate(() => (window.__phaserGame!.scene.getScene('Gallery') as unknown as { modal: { closeButton: { bounds(): Rect } } }).modal.closeButton.bounds());
    g = (await state(page)).gallery!;
    await tapsAtOnce(page, [close, close, beside(g.targets.menu.rect, panel), beside(g.targets.album.rect, panel)]);
    await expect.poll(async () => (await state(page)).gallery!.modal).toBeNull();
    await settle(page);

    // Assert: the first 닫기 alone sounded; still 회상, no menu.
    const s = await state(page);
    expect(await cues(page, 'ui.tap')).toBe(4);
    expect(s.scene).toBe('Gallery');
    expect(s.gallery!.gameMenu).toBeNull();
    expect(errors).toEqual([]);
  });

  test('@sound the story\'s 메뉴, 스킵 and its popups\' buttons sound no tap the story refuses', async ({ page }) => {
    // Arrange: a story not seen yet (its 스킵 asks first), on its first page.
    const errors = await withSounds(page, `scene=Story&script=${PICK}`, seedSave(), PICK_PACK);
    let v = (await arrive(page, 'Story')).story!;
    expect(v.asksSkip).toBe(true);

    // Act: 메뉴, then 닫기 and, as the menu slides out, 메뉴 and the window's 스킵.
    await tap(page, v.targets.menu.rect);
    const panel = await rested(page, 'Story', 'gameMenu');
    v = (await state(page)).story!;
    await tapsAtOnce(page, [v.gameMenu!.close.rect, beside(v.targets.menu.rect, panel), beside(v.targets.skip, panel)]);
    await expect.poll(async () => (await story(page)).gameMenu).toBeNull();
    await settle(page);

    // Assert: 메뉴 and 닫기 alone; no menu, no question, no skip.
    v = await story(page);
    expect(await cues(page, 'ui.tap')).toBe(2);
    expect(v).toMatchObject({ gameMenu: null, skipAsk: null, skip: false });

    // Act: 스킵 asks; then 계속 보기 twice, the question's 스킵 and the window's 스킵 in one page task.
    await tap(page, v.targets.skip);
    const ask = await rested(page, 'Story', 'skipAsk');
    v = await story(page);
    expect(await cues(page, 'ui.tap')).toBe(3);
    await tapsAtOnce(page, [v.skipAsk!.cancel.rect, v.skipAsk!.cancel.rect, v.skipAsk!.go.rect, beside(v.targets.skip, ask)]);
    await expect.poll(async () => (await story(page)).skipAsk).toBeNull();
    await settle(page);

    // Assert: the first 계속 보기 alone sounded; skip stayed off.
    v = await story(page);
    expect(await cues(page, 'ui.tap')).toBe(4);
    expect(v).toMatchObject({ skipAsk: null, skip: false, line: 0 });

    // Act: 로그, then its 닫기 twice in one page task.
    await tap(page, v.targets.log);
    await rested(page, 'Story', 'log');
    v = await story(page);
    expect(await cues(page, 'ui.tap')).toBe(5);
    await tapsAtOnce(page, [v.backlog.close, v.backlog.close]);
    await expect.poll(async () => (await story(page)).backlog.visible).toBe(false);

    // Assert: one 닫기.
    expect(await cues(page, 'ui.tap')).toBe(6);

    // Act + Assert: at the choice, the window's 스킵 cannot start skip: nothing, silently.
    await next(page);
    v = await choicesUp(page);
    await tap(page, v.targets.skip);
    await settle(page);
    expect(await cues(page, 'ui.tap')).toBe(6);
    expect((await story(page)).skip).toBe(false);
    expect(errors).toEqual([]);
  });

  test('@sound the story\'s 로그 under the closing menu, and 메뉴 over the closing backlog, open with the tap and keep the window paused', async ({ page }) => {
    // Arrange: a story on its first page.
    const errors = await withSounds(page, `scene=Story&script=${PICK}`, seedSave(), PICK_PACK);
    let v = (await arrive(page, 'Story')).story!;

    // Act: 메뉴, then 닫기 and, as the menu slides out, 로그.
    await tap(page, v.targets.menu.rect);
    let panel = await rested(page, 'Story', 'gameMenu');
    v = (await state(page)).story!;
    await tapsAtOnce(page, [v.gameMenu!.close.rect, beside(v.targets.log, panel)]);
    await expect.poll(async () => (await story(page)).gameMenu).toBeNull();
    await settle(page);

    // Assert: the backlog opened, with its tap, and the window stays paused under it.
    v = await story(page);
    expect(await cues(page, 'ui.tap')).toBe(3);
    expect(v.backlog.open).toBe(true);
    expect(v.paused).toBe(true);

    // Act: the backlog's 닫기 and, as it slides out, 메뉴.
    panel = await rested(page, 'Story', 'log');
    v = await story(page);
    await tapsAtOnce(page, [v.backlog.close, beside(v.targets.menu.rect, panel)]);
    await expect.poll(async () => (await story(page)).backlog.visible).toBe(false);
    await settle(page);

    // Assert: the menu opened, with its tap, and the window stays paused under it.
    v = await story(page);
    expect(await cues(page, 'ui.tap')).toBe(5);
    expect(v.gameMenu).not.toBeNull();
    expect(v.paused).toBe(true);
    expect(errors).toEqual([]);
  });

  test('@sound 앨범\'s 메뉴 sounds no tap while its menu closes', async ({ page }) => {
    // Arrange: the album (no CG seen).
    const errors = await withSounds(page, 'scene=Album', seedSave());
    let a = (await arrive(page, 'Album')).album!;
    await tap(page, a.targets.menu.rect);
    const panel = await rested(page, 'Album', 'gameMenu');
    a = (await state(page)).album!;

    // Act: 닫기, then 메뉴 as the menu slides out.
    await tapsAtOnce(page, [a.gameMenu!.close.rect, beside(a.targets.menu.rect, panel)]);
    await expect.poll(async () => (await state(page)).album!.modal).toBeNull();
    await settle(page);

    // Assert: 메뉴 and 닫기 alone; no menu.
    expect(await cues(page, 'ui.tap')).toBe(2);
    expect((await state(page)).album!.gameMenu).toBeNull();
    expect(errors).toEqual([]);
  });
});
