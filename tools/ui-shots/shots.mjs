// Screenshots of every screen and of the battle's big moments, the same frames every time: for
// comparing the look before and after a change (docs/handoff/07-gpt-ui.md).
//
//   npm run build:single
//   node tools/ui-shots/shots.mjs before                  # everything, into .scratch/ui-shots/before/
//   node tools/ui-shots/shots.mjs after --only battle     # screens | events | battle | result
//   node tools/ui-shots/shots.mjs now --only events       # the season event screens (the season fixture)
//   node tools/ui-shots/shots.mjs art --only traits       # the 스킬 and 특성 tabs of all five
//   node tools/ui-shots/shots.mjs art --only augments     # all the augment cards, three to a shot
//
// Options: --size 2400x1080 (the phone's shape; 1920x1080 is the safe area alone), --build <file>
// (dist-single/index.html), --browser <exe> (else the one the e2e checks use: PAGE_SHOT_BROWSER, what
// .claude/scripts/page-shot.sh finds, or Playwright's own Chromium).
//
// The game runs with ?manual=1 on a clock of this script's own, so nothing depends on how fast the
// computer is. It reads what the scenes publish in window.game.state, never the words on screen, so
// a changed text or colour does not stop it; a changed state field does. The season event shots
// install the season fixture (tests/unit/fixtures/season/pack.json, plain words) as a downloaded
// content pack and pin the event clock with window.__funchNow, as tests/integration/events.spec.ts does.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const label = args[0] && !args[0].startsWith('--') ? args[0] : 'now';
if (!/^[\w.-]+$/.test(label) || /^\.+$/.test(label)) throw new Error(`the label is a folder name (letters, digits, - _ .), not "${label}"`);
const only = opt('only', 'screens,events,battle,result').split(',');
const [width, height] = opt('size', '2400x1080').split('x').map(Number);
const build = pathToFileURL(resolve(ROOT, opt('build', 'dist-single/index.html'))).href;
const out = resolve(ROOT, '.scratch/ui-shots', label);
const skills = read('data/base/skills.json'), enemies = read('data/base/enemies.json'), augments = read('data/base/augments.json');
const everyone = Object.keys(read('data/base/characters.json'));

/** A save past the first hunt: `party` stands ready with `exp` each; `more` replaces fields of it. */
const saveOf = (party, exp, more = {}) => JSON.stringify({
  version: 4, chapter: 'ch1', questsDone: ['q_ch1_hunt1'], flags: party.map(id => `join_${id}`), seenScenes: ['prologue_world', 'ch1_intro', 'ch1_mujin'],
  affection: Object.fromEntries(party.map(id => [id, 10])), upgradeLevels: {}, sceneBonuses: {}, outfit: {}, party, roster: party,
  exp: Object.fromEntries(party.map(id => [id, exp])), currency: 240, playerName: '한결', fatigue: {}, careLeft: 3, ...more,
});

const meta = read('data/config.json').meta;
const sha = b => createHash('sha256').update(b).digest('hex');
/**
 * The season fixture as an installed content pack: the web file store's entries (IndexedDB
 * `funch-files`, src/platform/fileStore.ts) where a content update leaves the manifest, the pack
 * and its pictures (src/core/distribution.ts). Its hunt meets only its own enemy (the fixture's
 * second one is not in the base pack, and a pack that names an unknown enemy is not installed),
 * and a shipped city picture stands in for the event's art (the fixture ships none).
 */
function seasonFiles() {
  const pack = read('tests/unit/fixtures/season/pack.json');
  for (const r of Object.values(pack.runs)) r.battles = r.battles.map(b => b.map(() => 'snowman'));
  const art = readFileSync(resolve(ROOT, 'assets/ui/city_lounge.webp')), json = Buffer.from(JSON.stringify(pack), 'utf8');
  const entries = [['pack.json', json], [`art/${sha(art).slice(0, 12)}/${pack.events.winter.art}.webp`, art]];
  const manifest = { packId: meta.contentPackId, version: pack.version, minAppVersion: meta.appVersion, files: entries.map(([path, b]) => ({ path, sha256: sha(b), size: b.length })) };
  return [
    ...entries.map(([path, b]) => [`packs/${meta.contentPackId}/${pack.version}/${path}`, [...b]]),
    [`packs/${meta.contentPackId}/manifest.json`, [...Buffer.from(JSON.stringify(manifest), 'utf8')]],
  ];
}

/** The browser playwright.config.ts would take; undefined: Playwright's own. */
function findBrowser() {
  const script = '.claude/scripts/page-shot.sh';
  if (process.env.PAGE_SHOT_BROWSER || process.platform === 'win32' || !existsSync(resolve(ROOT, script))) return process.env.PAGE_SHOT_BROWSER || undefined;
  const r = spawnSync('bash', [script, '--which'], { cwd: ROOT, encoding: 'utf8' });
  return (r.status === 0 && r.stdout.trim()) || undefined;
}

const browser = await chromium.launch({
  executablePath: opt('browser', findBrowser()),
  args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'],
});

/**
 * Opens the build at `query` with a save, and returns the hands that play it. `extra`: `save`
 * fields to replace, `files` to put in the web file store first (seasonFiles), `now` to pin the
 * event clock at (window.__funchNow), `seen` for the events the new-event notice has announced
 * on this device already (localStorage funch.events.seen, src/platform/eventsSeen.ts), `guides`
 * true to keep the battle guides (off otherwise: window.__funchGuide).
 */
async function play(query, party = ['taeho', 'ijun'], exp = 160, seed = 1, extra = {}) {
  const context = await browser.newContext({ viewport: { width, height } }), page = await context.newPage();
  page.on('pageerror', e => { console.error(`error in the page (${query}): ${e.message}`); process.exitCode = 1; });
  await page.addInitScript(() => {
    let at = 0;
    Date.now = () => 1.7e12 + at;
    performance.now = () => at + 1;
    window.__steps = (n, ms) => { for (let i = 0; i < n; i++) { at += ms; window.game.step(1); } };
    // Only a frame that is shot is drawn on the canvas (`shot` lifts the blindfold): without a GPU
    // each costs a tenth of a second. Drawing into textures always runs.
    window.__blind = true;
    for (const { prototype: gl } of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const { bindFramebuffer } = gl;
      let onCanvas = true;
      gl.bindFramebuffer = function (target, buffer) { onCanvas = !buffer; return bindFramebuffer.call(this, target, buffer); };
      for (const name of ['drawArrays', 'drawElements']) {
        const draw = gl[name];
        gl[name] = function (...a) { if (!window.__blind || !onCanvas) draw.apply(this, a); };
      }
    }
  });
  // The 19+ question counts as answered (the seam window.__funchAdult): the shots start past it.
  await page.addInitScript(() => { window.__funchAdult = true; });
  // No battle guides (the seam window.__funchGuide, BattleScene) unless a shot is of one (extra.guides).
  if (!extra.guides) await page.addInitScript(() => { window.__funchGuide = false; });
  if (extra.now !== undefined) await page.addInitScript(at => { window.__funchNow = () => at; }, extra.now);
  await page.goto(pathToFileURL(resolve(ROOT, 'data/config.json')).href); // the build's origin (file://)
  await page.evaluate(s => localStorage.setItem('funch.save', s), saveOf(party, exp, extra.save));
  if (extra.seen) await page.evaluate(ids => localStorage.setItem('funch.events.seen', JSON.stringify(ids)), extra.seen);
  if (extra.files) await page.evaluate(files => new Promise((done, fail) => {
    const req = indexedDB.open('funch-files', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onerror = () => fail(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('files', 'readwrite');
      for (const [path, data] of files) tx.objectStore('files').put(new Uint8Array(data), path);
      tx.oncomplete = () => { req.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }), extra.files);
  await page.goto(`${build}?manual=1&seed=${seed}&${query}`);
  await page.waitForFunction(() => window.game?.step);
  const h = {
    state: () => page.evaluate(() => window.game.state),
    step: (n, ms = 16) => page.evaluate(([n, ms]) => window.__steps(n, ms), [n, ms]),
    /** Draws one frame more and saves it as <name>.png. */
    shot: async name => { await page.evaluate(() => { window.__blind = false; window.__steps(1, 16); window.__blind = true; }); await page.screenshot({ path: `${out}/${name}.png` }); console.log(name); },
    /** Steps until `test(state)` holds (it runs in the page); the state then, or null after `max` steps. */
    within: (test, max, ms = 16) => page.evaluate(([src, max, ms]) => {
      const f = (0, eval)(`(${src})`);
      for (let i = 0; i < max; i++) { const s = window.game.state; if (s && f(s)) return s; window.__steps(1, ms); }
      return null;
    }, [test.toString(), max, ms]),
    /** `within`, but it must come. */
    until: async (test, what, max = 6000, ms = 16) => {
      const s = await h.within(test, max, ms);
      if (!s) throw new Error(`${what}: never came (${query}, on ${(await h.state())?.scene})`);
      return s;
    },
    /**
     * Waits until `scene` is ready, then `settle` frames more. Boot loads pictures and fonts in
     * real time, so it gets real time between its steps.
     */
    arrive: async (scene, settle = 40) => {
      await h.wait(new Function('s', `return s.scene === '${scene}' && s.${scene.toLowerCase()}?.ready`), `${scene} ready`);
      await h.step(settle);
      return h.state();
    },
    /** `until`, with real time between its steps: for what waits on storage or a picture as well as frames. */
    wait: async (test, what) => {
      for (let i = 0; i < 400; i++) {
        const s = await h.within(test, 8);
        if (s) return s;
        await page.waitForTimeout(5);
      }
      throw new Error(`${what}: never came (${query}, on ${(await h.state())?.scene})`);
    },
    tap: async r => {
      const { view } = await h.state(), k = width / view.w;
      await page.mouse.move((r.x + r.w / 2 - view.x) * k, (r.y + r.h / 2 - view.y) * k);
      await page.mouse.down();
      await h.step(2);
      await page.mouse.up();
      await h.step(1);
    },
    /** One shot after each of `steps` (frames at 60 a second): <name>-1, <name>-2, … */
    burst: async (name, steps) => { for (const [i, n] of steps.entries()) { await h.step(n - 1); await h.shot(`${name}-${i + 1}`); } },
    close: () => context.close(),
  };
  return h;
}

/** The stories seen up to 무진's (his hunt next): saveOf's, with the bridge scenes 「첫 출동」 and 「첫 과열」. */
const PAST_MUJIN_STORY = ['prologue_world', 'ch1_intro', 'ch1_amp', 'ch1_firstheat', 'ch1_mujin'];

/** Title, greeting, lobby, party, care, gallery, story; the way into a hunt with its pick and hub. */
async function screens() {
  for (const [name, scene, query] of [
    ['01-title', 'Title', 'scene=Title'], ['02-greeting', 'Greet', 'scene=Greet'], ['04-party-stats', 'Party', 'scene=Party'],
    ['11-care', 'Care', 'scene=Care'], ['12-gallery', 'Gallery', 'scene=Gallery'], ['12b-album', 'Album', 'scene=Album'], ['13-story', 'Story', 'scene=Story&script=ch1_mujin'],
  ]) {
    const h = await play(query);
    const s = await h.arrive(scene);
    if (scene === 'Greet' || scene === 'Story') await h.step(120);
    await h.shot(name);
    if (scene === 'Party') {
      await h.tap(s.party.detail.tabs.learn); await h.step(20); await h.shot('05-party-skills');
      await h.tap(s.party.detail.tabs.traits); await h.step(20); await h.shot('05-party-traits');
    }
    await h.close();
  }
  // Through the bridge scenes too, so the lobby's primary button (core nextStep) is 출격 to 무진's hunt.
  const h = await play('scene=Lobby', undefined, undefined, undefined, { save: { seenScenes: PAST_MUJIN_STORY } });
  await h.tap((await h.arrive('Lobby')).lobby.buttons.sortie.rect);
  await h.shot('03-lobby');
  let s = await h.arrive('Party');
  await h.shot('06-party-sortie');
  await h.tap(s.party.cta.rect);
  s = await h.arrive('Augment');
  await h.shot('07-augment');
  await h.tap(s.augment.cards[1]);
  await h.step(20);
  await h.shot('08-augment-picked');
  await h.tap((await h.state()).augment.cta.rect);
  await h.arrive('Run');
  await h.shot('09-hunt-hub');
  await h.close();
}

/** Times on the season fixture's event clock (winter: 2027-01-01 05:00 to 01-15 05:00 KST, reward days to 01-22). */
const SEASON_AT = { open: Date.parse('2027-01-03T12:00:00+09:00'), closed: Date.parse('2027-02-01T12:00:00+09:00') };
/**
 * Partway through the season: the first story seen and the hunt won, its reward (a title) claimed
 * and that title on the name plate. So the hub has a row done, one to replay, one to play next and
 * one locked; a reward claimed, one to claim and one waiting.
 */
const SEASON_SAVE = {
  seenScenes: ['prologue_world', 'ch1_intro', 'ch1_mujin', 'winter_story_1'], questsDone: ['q_ch1_hunt1', 'q_winter_hunt'],
  eventClaims: ['winter:r2'], titles: ['눈길 개척자'], title: '눈길 개척자',
};

/**
 * The season event screens: the hub with no event (what the base pack shows), the new-event
 * notice, the lobby's banner and title chip, the title picker, the hub's two tabs, and the empty
 * hub after the season with its list of past events.
 */
async function events() {
  const none = await play('scene=Event');
  await none.arrive('Event');
  await none.shot('14-event-none');
  await none.close();
  const files = seasonFiles(), mid = { files, now: SEASON_AT.open, save: SEASON_SAVE };

  const notice = await play('scene=Lobby', undefined, undefined, undefined, mid);
  await notice.arrive('Lobby');
  await notice.wait(s => s.lobby?.modal === 'notice', 'the new-event notice');
  await notice.step(40);
  await notice.shot('15-event-notice');
  await notice.close();

  const lobby = await play('scene=Lobby', undefined, undefined, undefined, { ...mid, seen: ['winter'] });
  let s = await lobby.arrive('Lobby');
  if (!s.lobby.events.banner || !s.lobby.player?.chip) throw new Error('the lobby shows no season banner or title chip');
  await lobby.shot('16-lobby-event');
  await lobby.tap(s.lobby.player.rect);
  await lobby.wait(s => s.lobby?.titlePicker, 'the title picker');
  await lobby.step(30);
  await lobby.shot('17-title-picker');
  await lobby.close();

  const hub = await play('scene=Event', undefined, undefined, undefined, mid);
  s = await hub.arrive('Event');
  await hub.wait(s => s.event?.art === 'art', 'the event art');
  await hub.step(20);
  await hub.shot('18-event-story');
  await hub.tap(s.event.tabs.rewards.rect);
  await hub.until(s => s.event?.tab === 'rewards', 'the rewards tab');
  await hub.step(20);
  await hub.shot('18-event-rewards');
  await hub.close();

  const past = await play('scene=Event', undefined, undefined, undefined, { ...mid, now: SEASON_AT.closed });
  s = await past.arrive('Event');
  await past.tap(s.event.targets.past.rect);
  await past.until(s => s.event?.list?.rows.length, 'the past events');
  await past.step(30);
  await past.shot('19-event-past');
  await past.close();
}

/** The skill that takes the most posture off someone's weakness, else the first that can be used. */
function choose(b) {
  const foes = b.units.filter(u => u.side === 'enemy' && u.hp > 0 && !u.broken);
  const weight = k => (foes.some(f => enemies[f.defId].weak?.includes(skills[k.id].type)) ? skills[k.id].breaks ?? 1 : 0);
  return b.targets.skills.filter(k => k.enabled).sort((x, y) => weight(y) - weight(x))[0];
}

/** The next time the battle asks something of the player: his turn, or a 막기 ring closing; null once it is over. */
async function nextAsk(h) {
  const s = await h.until(s => s.scene !== 'Battle' || s.battle.awaiting || s.battle.block.ring || s.battle.result !== 'ongoing', 'the next turn');
  return s.scene === 'Battle' && s.battle.result === 'ongoing' ? s.battle : null;
}

/** Meets the ring that is closing at the right moment (a tap anywhere counts). */
async function meetRing(h) {
  await h.until(s => !s.battle.block.ring || s.battle.block.ring.at >= s.battle.block.ring.closes - 10, 'the ring to close', 400, 8);
  await h.tap(Object.values((await h.state()).battle.targets.enemies)[0]);
}

/** Says so when a moment never came: its shots are missing. */
function report(seen, wanted) {
  const missing = wanted.filter(k => !seen.has(k));
  if (missing.length) { console.error(`never came: ${missing.join(', ')}`); process.exitCode = 1; }
}

/** A battle played well: the opening, a break, 전원 협공, the ultimate and the win. */
async function battle() {
  const h = await play('scene=Battle&run=ch1_mujin'), seen = new Set();
  const once = async (name, shoot) => { if (!seen.has(name)) { seen.add(name); await shoot(); } };
  await h.arrive('Battle', 14); // its opening band is up
  await h.shot('20-battle-open');
  for (let b = await nextAsk(h); b; b = await nextAsk(h)) {
    if (b.block.ring) await meetRing(h);
    else if (b.rally.ready) {
      await once('rally button', async () => { await h.step(24); await h.shot('23-rally-button'); });
      await h.tap(b.rally.rect);
      await once('rally', () => h.burst('24-rally', [6, 8, 12, 14, 16, 10, 10]));
    } else if (b.targets.ult?.enabled) {
      if (b.armed !== b.targets.ult.id) await h.tap(b.targets.ult.rect);
      await once('ultimate button', async () => { await h.step(16); await h.shot('27-ultimate-ready'); });
      await h.tap(b.targets.ult.rect);
      await once('ultimate', () => h.burst('28-ultimate', [8, 14, 30, 16, 10]));
    } else {
      await once('turn', async () => { await h.step(20); await h.shot('21-your-turn'); });
      const k = choose(b);
      if (b.armed !== k.id) await h.tap(k.rect);
      await h.tap(k.rect);
      if (await h.within(s => s.battle?.units.some(u => u.broken), 60)) await once('break', () => h.burst('22-break', [2, 6, 8, 14]));
    }
  }
  if ((await h.state()).battle?.result === 'win') await once('win', async () => { await h.step(20); await h.shot('29-win'); });
  report(seen, ['turn', 'break', 'rally', 'ultimate', 'win']);
  await h.close();
}

/** The same battle on basic attacks alone, which lets the enemies gather for their big attack: the 막기 ring. */
async function block() {
  const h = await play('scene=Battle&run=ch1_mujin'), seen = new Set();
  await h.arrive('Battle');
  for (let b = await nextAsk(h); b; b = await nextAsk(h)) {
    if (b.block.ring) {
      await h.burst('25-block-ring', [10, 26]);
      await meetRing(h);
      await h.burst('26-block-perfect', [1, 4, 8, 14]);
      seen.add('block');
      break;
    }
    if (b.awaiting) await h.tap(b.targets.skills[0].rect); // it is armed as his turn opens
  }
  report(seen, ['block']);
  await h.close();
}

/**
 * The first battle on a new device (spec 2026-12-26-battle-teaching §1, §4): the weakness guide over
 * the first turn, then the pause panel.
 */
async function guides() {
  const h = await play('scene=Battle&seed=1', ['taeho', 'ijun'], 0, 1, { guides: true, save: { questsDone: [], seenScenes: ['prologue_world', 'ch1_intro'] } }), seen = new Set();
  await h.arrive('Battle');
  if (await h.within(s => s.battle?.guide, 2000)) {
    await h.step(30); // its fade in
    await h.shot('2a-guide-weak');
    seen.add('guide');
    await h.step(30);
    await h.tap({ x: 940, y: 60, w: 40, h: 40 });
  }
  const { battle: b } = await h.until(s => s.battle?.awaiting && !s.battle.guide, 'the first turn');
  await h.tap(b.targets.pause.rect);
  if (await h.within(s => s.battle?.pausePanel, 60)) {
    await h.step(10);
    await h.shot('2b-pause-panel');
    seen.add('pause');
  }
  report(seen, ['guide', 'pause']);
  await h.close();
}

/** The first hunt on AUTO by a trained party, for the result screen. */
async function result() {
  const h = await play('scene=Run&run=ch1_hunt1', ['taeho', 'ijun', 'doyun'], 2000);
  await h.arrive('Augment'); // a hunt opens with a pick
  for (let i = 0; i < 20; i++) {
    const s = await h.until(s => s[s.scene.toLowerCase()]?.ready, 'the next screen');
    if (s.scene === 'Result') {
      await h.step(30);
      await h.shot('30-result');
      return h.close();
    }
    if (s.scene === 'Run') await h.tap(s.run.cta.rect);
    if (s.scene === 'Augment') { await h.step(30); await h.tap(s.augment.cards[0]); await h.tap((await h.state()).augment.cta.rect); }
    if (s.scene === 'Battle') { if (!s.battle.auto) await h.tap(s.battle.targets.auto.rect); await h.tap(s.battle.targets.fast.rect); }
    await h.until(new Function('s', `return s.scene !== '${s.scene}'`), `leaving ${s.scene}`, 9000, 40);
  }
  throw new Error('the hunt never reached the result');
}

/** Each member's 스킬 and 특성 tabs, everything learned: the check of the skill and trait icon sheets. */
async function traits() {
  const h = await play('scene=Party', everyone, 99999);
  let s = await h.arrive('Party');
  for (const [i, id] of s.party.slots.entries()) {
    if (s.party.selected !== id) await h.tap(s.party.targets.slots[i]);
    for (const tab of ['learn', 'traits']) {
      await h.tap(s.party.detail.tabs[tab]);
      await h.step(20);
      s = await h.state();
      if (s.party.selected !== id || s.party.detail.tab !== tab) throw new Error(`the ${tab} tab of ${id} is not up`);
      await h.shot(`40-${tab === 'learn' ? 'skills' : 'traits'}-${id}`);
    }
  }
  await h.close();
}

/** Every augment on a card: the opening picks of a few seeds, each dealt twice. The first one has the three samples of docs/handoff/08 §4.2. */
async function augmentCards() {
  const seen = new Set();
  await Promise.all([16, 1, 5, 8, 114, 36].map(async seed => {
    const h = await play('scene=Run&run=ch1_hunt1', undefined, undefined, seed);
    for (const deal of ['a', 'b']) {
      const s = await h.arrive('Augment');
      s.augment.candidates.forEach(id => seen.add(id));
      await h.shot(`41-augments-${String(seed).padStart(3, '0')}${deal}`);
      if (deal === 'a') { await h.tap(s.augment.reroll.rect); await h.step(60); }
    }
    await h.close();
  }));
  report(seen, Object.keys(augments));
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
try {
  await Promise.all([['screens', screens], ['events', events], ['battle', battle], ['battle', block], ['battle', guides], ['result', result], ['traits', traits], ['augments', augmentCards]].filter(([name]) => only.includes(name)).map(([, run]) => run()));
} finally {
  await browser.close();
}
console.log(`in ${out}`);
