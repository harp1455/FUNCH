// Playwright: the augment pick's effects and the button tap on the screens' own tap places (통합 할 일
// 13 PR 3, spec docs/superpowers/specs/2026-12-30-sound-design.md rule 12 and its PR 3 section;
// data/sounds.json sfx, src/ui/soundCue.ts). The pick sounds each card as its deal starts
// (augment.deal), the take (augment.take; 획득 sounds no tap as well) and the tap a card select, 다시
// 뽑기, a 「누구의 몸에」 change or 보유 증강 보기 takes (ui.tap); a tap it ignores (the cards still
// dealing, the companion chosen already, 보유 증강 보기 in the take's fly-off) is silent. A story's choice sounds
// the tap it takes, never one in the choices' fade-in or after the pick. The party screen's chips,
// slots and detail tabs sound the tap they take, never a drag, an empty slot or the tab shown already.
// What is checked is what each screen asks of the player (state.sound.cues, sounded or not) and
// what the stand-in device started: the sounds are bytes made in the check (contentServer.ts mp3),
// no sound file is in the repository.
import { expect, test, type Page } from '@playwright/test';
import { arrive as arriveAt, open, pagePoint, seed, seedPack, seedSave, state as stateOf, tap, tapsAtOnce, type Rect } from './game';
import { emptyPack, mp3 } from './contentServer';
import { choicesUp, settle, story } from './play';
import type { Screen, Screens } from './screens';
import { fakeAudio, voices } from './audio';
import { SOUND_TABLE } from '../../src/core/sound';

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

/** A test-only story whose first page asks a choice of two. */
const PICK = 'test_sfx_pick';
const PICK_PACK = {
  id: 'test_sfx_pick', version: '0.1.6',
  characters: {}, skills: {}, enemies: {}, augments: {}, runs: {}, chapters: {}, upgrades: [],
  scenes: { [PICK]: { id: PICK, kind: 'story', requires: [], script: PICK, onComplete: {} } },
  scripts: { [PICK]: [
    { text: '[탭 고르기]', bg: '지부 1층 사무실, 아침', choice: [{ text: '[하나]', goto: 1 }, { text: '[둘]', goto: 1 }] },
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
 * Taps, in the page itself, the augment pick's first card (`augment`) or the story's first choice
 * (`story`) at the first frame it is drawn at more than a third while the screen still ignores
 * taps (the cards dealing in; the choices fading in, before skipGuard). The look and the tap share
 * one page task, so the screen cannot arm in between. Resolves true when it was still unarmed.
 */
function tapWhileUnarmed(page: Page, which: 'augment' | 'story'): Promise<boolean> {
  return page.evaluate((w) => new Promise<boolean>((done, fail) => {
    type R = { x: number; y: number; w: number; h: number };
    const t0 = performance.now();
    const look = (): void => {
      const game = window.__phaserGame!;
      const st = window.game!.state as unknown as { view: R; augment?: { cards: R[] }; story?: { choices: { rect: R }[] | null } };
      let r: R | null = null, armed = true;
      if (w === 'augment') {
        const sc = game.scene.getScene('Augment') as unknown as { sys: { isActive(): boolean }; armed: boolean; cards: { box: { alpha: number } }[] };
        if (sc.sys.isActive() && sc.cards.length > 0 && sc.cards[0].box.alpha > 0.34 && st.augment) { r = st.augment.cards[0]; armed = sc.armed; }
      } else {
        const sc = game.scene.getScene('Story') as unknown as { sys: { isActive(): boolean }; choicesReady: boolean; choiceButtons: { alpha: number }[] };
        if (sc.sys.isActive() && sc.choiceButtons.length > 0 && sc.choiceButtons[0].alpha > 0.34 && st.story?.choices) { r = st.story.choices[0].rect; armed = sc.choicesReady; }
      }
      if (r) {
        const canvas = document.querySelector('#game')!, box = canvas.getBoundingClientRect(), k = box.width / st.view.w;
        const x = box.x + (r.x + r.w / 2 - st.view.x) * k, y = box.y + (r.y + r.h / 2 - st.view.y) * k;
        for (const type of ['mousemove', 'mousedown', 'mouseup']) {
          canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'mousedown' ? 1 : 0, bubbles: true }));
        }
        done(!armed);
      } else if (performance.now() - t0 > 15_000) fail(new Error(`never saw the ${w} come in`));
      else requestAnimationFrame(look);
    };
    look();
  }), which);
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

test('@sound a card tap while the cards still deal is silent; 다시 뽑기 taps and deals again; a second tap on the card takes it', async ({ page }) => {
  // Arrange
  const errors = await withSounds(page, `scene=Party&run=${RUN}&seed=1`, seedSave({ seenScenes: PAST_INTRO, party: ['taeho', 'ijun'] }));
  let s = await arrive(page, 'Party');
  await tap(page, s.party!.cta.rect);
  const before = 1; // 출격's tap

  // Act: a tap on the first card as it deals in, before the pick takes taps.
  const early = await tapWhileUnarmed(page, 'augment');
  s = await arrive(page, 'Augment');

  // Assert: the screen ignored it, and nothing sounded for it.
  expect(early).toBe(true);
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

test('@sound a story choice sounds the tap it takes, none in the fade-in and none after the pick', async ({ page }) => {
  // Arrange
  const errors = await withSounds(page, `scene=Story&script=${PICK}`, seedSave(), PICK_PACK);
  await arrive(page, 'Story');

  // Act: a tap on the first choice while the choices fade in.
  const early = await tapWhileUnarmed(page, 'story');

  // Assert: the story ignored it, silently.
  expect(early).toBe(true);
  const v = await choicesUp(page);
  expect(v.line).toBe(0);
  expect(await cues(page, 'ui.tap')).toBe(0);

  // Act: the first choice, and again in the same moment (the pick is under way).
  const r = v.choices![0].rect;
  await tapsAtOnce(page, [r, r]);
  await expect.poll(async () => (await story(page)).line).toBe(1);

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
