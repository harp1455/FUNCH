// Boot: the first scene. It loads what every screen shares (R10/R20, R24) and puts it in the
// registry as the GameCtx, then starts the first screen. In order:
//   1. the 19+ question, once on a device and before anything is asked of a server
//      (src/core/adultCheck.ts, src/scenes/adultGate.ts);
//   2. the season events' clock (ctx.clock: the HTTP Date of the Android fetches;
//      src/platform/serverClock.ts), kept apart from the save;
//   3. content. With a content server (the build's server root and config meta.contentPath, or
//      config meta.contentBaseUrl; src/core/distribution.ts):
//      - a release fetched earlier becomes the installed one (src/core/update.ts commitStaged).
//        This is the only place the installed release changes, so a running game never has its
//        files swapped under it;
//      - with nothing installed, the first-run screen asks before it fetches, shows the progress
//        and can be put off (src/core/firstRun.ts, src/scenes/firstDownload.ts); what it fetched
//        is switched in at once, without a reload, and read with the longest waits the config
//        allows;
//      - the base pack, merged with the installed pack only when the merge validates (a bad or
//        slow pack boots with the base pack and a console warning). The scenes this boot only has
//        stand-ins for are marked so they are never recorded (src/core/standIn.ts: dummy adult
//        scenes, and on a fallback the scenes the last installed pack gave otherwise than the
//        repository's copy, by scriptHash); once per save, on a boot that used the installed pack,
//        a dummy adult scene an older build recorded is taken back (its bonus with it);
//      - a background check, never awaited and never fatal, repeated every few minutes and on
//        coming back to the game (src/core/updateWatch.ts). It reads the server's list only and
//        tells ctx.content what it found (src/core/contentApply.ts); fetching and asking happen on
//        the title and the lobby (src/scenes/contentWatch.ts). The Android app fetches through
//        its plugin (no CORS).
//      In the Android app, also a background check for a newer APK (config meta.appUpdateUrl),
//      repeated the same way, that the title or the lobby offers once per build (ctx.appUpdate);
//   4. the save — an unreadable one is backed up and a new game starts (ctx.recovered); one that
//      cannot be read at all, or not backed up, is never written over this launch (ctx.saveLocked);
//   5. the character art as textures: the bundled pictures (assets/characters/) and the installed
//      pack's (checked against its manifest; a pack picture replaces a bundled one of the same
//      key), waited on at most config artLoadTimeoutMs; a picture that fails or is late shows its
//      placeholder (src/ui/artLoad.ts). A story's own pictures (CGs and backgrounds, 2560x1440
//      each) are only listed here: StoryScene reads the ones its script needs (ctx.storyArt);
//   6. the seeded random stream the game rules draw from: ?seed=<n>, else config seed, else (config
//      seed 0, as shipped) a fresh seed each launch (R30). The seed is kept in the ctx and shown in
//      window.game.state.seed.
// The ctx also carries the menu's 데이터 초기화 (ctx.resetData, src/platform/resetData.ts): it wipes
// the save and the records kept beside it, then reloads the page, so the next start is Boot again.
// While Boot waits, the page's boot mark (index.html, src/platform/bootMark.ts) shows the logo and
// 불러오는 중 on the navy; Boot hides it under its own card (src/scenes/bootCard.ts) and before the
// first screen. If any of it throws, the error is logged and one plain line says the game could
// not start: never a silent empty screen.
import { Capacitor } from '@capacitor/core';
import * as Phaser from 'phaser';
import config from '../../data/config.json';
import { checkForUpdate } from '../core/appUpdate';
import { loadPlayingContent, packProblems, withTimeout } from '../core/boot';
import { loadBasePack } from '../core/content';
import { adultConfirmed, confirmAdult } from '../core/adultCheck';
import { createContentApply, type SessionStore } from '../core/contentApply';
import { startFirstRun, type FirstRun, type FirstRunOutcome } from '../core/firstRun';
import { contentBaseUrl, installedArt, installedSound, packArt, packSound } from '../core/distribution';
import { revealText } from '../core/obscure';
import { makeRng } from '../core/rng';
import { chooseSeed } from '../core/seed';
import { createSaver, loadSave, lockedSaver } from '../core/save';
import { repairOnBoot } from '../core/standIn';
import { SETTINGS_KEY, applySettings, parseSettings, type Sound } from '../core/settings';
import { SOUND_TABLE, cueNames, type SoundKnobs } from '../core/sound';
import { defaultTuning } from '../core/tuning';
import {
  checkContent, commitStaged, loadInstalledPack, readLocalManifest, readStagedManifest, stageUpdate,
  type ContentCheck, type FileStore, type Manifest, type PackCheck, type StageResult,
} from '../core/update';
import { createAppOffers, repeatTask, type Repeater } from '../core/updateWatch';
import { BulletinFeed } from '../platform/bulletinFeed';
import { appUpdater, nativeFetchBytes } from '../platform/appUpdate';
import { defaultFileStore } from '../platform/fileStore';
import { resetDeviceData } from '../platform/resetData';
import { loadServerClock } from '../platform/serverClock';
import { defaultStore } from '../platform/storage';
import { audioContext, params } from '../hook';
import { watchAppPause } from '../platform/appPause';
import { SoundPlayer, type InstalledSound } from '../platform/sound';
import { SOUND_CUE, type CueOut } from '../ui/soundCue';
import { startSceneFromAddress } from '../startup';
import { BASE_ART } from '../ui/artFiles';
import { loadArt } from '../ui/artLoad';
import { isStoryPicture } from '../ui/storyArt';
import { SAFE, centerCamera } from '../ui/layout';
import { addText } from '../ui/text';
import { loadTheme } from '../ui/theme';
import { hideBootMark, showBootMark } from '../platform/bootMark';
import { showContentNote } from '../platform/contentNote';
import { setSaveNotice } from '../platform/saveNotice';
import { askAdult } from './adultGate';
import { BootCard } from './bootCard';
import { uiBounds } from './uiBounds';
import { CTX_KEY, type GameCtx, type StoryArt } from './ctx';
import { firstDownloadCard } from './firstDownload';
import { preloadLineRecall } from './lineRecall';
import { publishGlobalState, publishState } from './hookState';

/** What the player reads when boot fails. */
const BOOT_ERROR = '게임을 시작하지 못했습니다. 앱을 다시 실행해 주세요.';

/** Fetches a URL's bytes for the update check; a non-2xx answer is an error. */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** How many times one content release may fail to download in a launch before it waits for the next launch. */
const RELEASE_TRIES = 3;

/** Calls `fn` every `ms` until the returned function is called. */
function every(fn: () => void, ms: number): () => void {
  const id = window.setInterval(fn, ms);
  return () => window.clearInterval(id);
}

/** The page's sessionStorage, or null where it cannot be used. */
function sessionStore(): SessionStore | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Loads the shared game context, then hands over to the scene `?scene=` asked for (Title by default). */
export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  create(): void {
    this.boot().catch((e: unknown) => this.showError(e));
  }

  /**
   * Boot failed: logged, and one plain line on the black screen in the theme's body text — or, if
   * the theme itself will not load, in a plain fallback style (the only style not from theme.json).
   */
  private showError(e: unknown): void {
    hideBootMark();
    console.error(`boot: the game could not start: ${e instanceof Error ? e.message : String(e)}`);
    try {
      centerCamera(this);
      let line: Phaser.GameObjects.Text;
      try {
        const t = loadTheme();
        line = addText(this, t, 'body', BOOT_ERROR, t.colors.text);
      } catch {
        line = this.add.text(0, 0, BOOT_ERROR, { fontFamily: 'sans-serif', fontSize: '32px', color: '#ffffff' });
      }
      line.setOrigin(0.5).setPosition(SAFE.w / 2, SAFE.h / 2);
      publishState(this, 'boot', { error: BOOT_ERROR });
    } catch {
      /* nothing more can be shown; the error is logged */
    }
  }

  private async boot(): Promise<void> {
    const tuning = defaultTuning;
    const { appVersion, appUpdateUrl, contentPackId, contentPath, playerTitle } = config.meta;
    // The test seam stands in for the server (and its fetch) in the checks; never set by the game.
    const seam = window.__funchContent;
    const server = seam?.baseUrl ?? contentBaseUrl(revealText(__FUNCH_CONTENT_ROOT__), config.meta.contentBaseUrl, contentPath);
    const files = defaultFileStore();
    const store = defaultStore();
    const theme = loadTheme();
    const warn = (...args: unknown[]): void => console.warn(...args);
    centerCamera(this);
    // Boot's own card hides the page's boot mark while it is up; the mark comes back when it goes.
    // Once a card just shown takes taps, what Boot published about it is published again.
    const card: BootCard = new BootCard(this, theme, {
      shown: hideBootMark, cleared: showBootMark,
      settled: () => {
        const last = this.lastView;
        if (last !== null && typeof last === 'object' && 'card' in last) this.step({ ...last, card: card.view() });
      },
    });
    const step = (view: unknown): void => this.step(view);

    // 1. The 19+ question (critique 45): nothing is asked of a server before the answer, and the
    // answer is on the device before Boot goes on (a reload right after must not ask again).
    if (!(await adultConfirmed(store, window.__funchAdult))) {
      await askAdult(card, step);
      await confirmAdult(store, warn);
      card.clear();
    }
    step({ step: 'loading' });

    // Saving state the content applier needs before it reloads (set once the save is made below).
    let saver: { flush: () => Promise<void> } | null = null;
    let saveFailing = false, saveLocked = true;
    const content = createContentApply({
      session: sessionStore(),
      reload: () => window.location.reload(),
      flush: () => saver?.flush() ?? Promise.resolve(),
      canReload: () => saver !== null && !saveLocked && !saveFailing,
      // ?contentAsk=<bytes> (checks and development only) replaces the size from which a fetch is asked about first.
      askBytes: params.has('contentAsk') ? Number(params.get('contentAsk')) || 0 : tuning.contentAskBytes,
      maxTries: RELEASE_TRIES,
    });
    const showContent = (): void => publishGlobalState(this.registry, 'content', {
      pending: content.pending, available: content.available, due: content.due, downloading: content.downloading,
    });
    content.onChange(showContent);
    // Before the first check below: the fetches report the server's Date to it.
    const clock = await loadServerClock({
      store, saveDriftMs: tuning.clockSaveDriftMs, saveFloorMs: tuning.clockSaveFloorMs,
      pinned: () => window.__funchNow?.(), warn,
    });
    const base = loadBasePack();
    const fetcher = seam?.fetchBytes ?? nativeFetchBytes(clock.observe) ?? fetchBytes;
    // P-02: a release replaces the installed one only if the game could boot with it.
    const check: PackCheck = installed => packProblems(base, installed);
    const look = (): Promise<ContentCheck> => checkContent({ baseUrl: server, appVersion, fetchBytes: fetcher, store: files, localPackId: contentPackId });
    const stage = async (remote: Manifest, o: { onProgress: (done: number, total: number) => void; cancelled: () => boolean }, parallel: number): Promise<StageResult> => {
      // A big file (a sound) goes alone, after the rest: two at once could pass the bridge's memory.
      const result = await stageUpdate({ baseUrl: server, remote, fetchBytes: fetcher, store: files, check, parallel, bigBytes: tuning.bigFileBytes, ...o });
      console.info(`content download: ${result} ${remote.version}`);
      return result;
    };
    // The release this start switched to, if any (the note after 지금 적용 is shown only for it).
    let switched: string | null = null;
    // True when this start fetched its content on the first-run screen: it is read with the longest waits.
    let fresh = false;
    if (server !== '') {
      // 3a. A release fetched earlier becomes the installed one, before anything reads the content:
      // the installed list never changes while the game runs. Only the first look is limited in time
      // (a store that does not answer must not stop the game); a switch that has started is waited for.
      const waiting = await withTimeout<{ version: string } | null | 'late'>(readStagedManifest(files, contentPackId).catch(() => null), tuning.packLoadTimeoutMs, 'late');
      if (waiting === 'late') console.warn(`content: the file store took over ${tuning.packLoadTimeoutMs} ms to answer; a downloaded release waits for the next start`);
      if (waiting !== null && waiting !== 'late') {
        const committed = await commitStaged({ store: files, packId: contentPackId, check });
        if (committed.kind !== 'none') console.info(`content commit: ${committed.kind} ${committed.version}`);
        if (committed.kind === 'dropped') console.warn(`content: the downloaded release ${committed.version} was left out (${committed.why}); the installed one stays`);
        if (committed.kind === 'committed') switched = committed.version;
      }
      // 3b. Nothing installed: the first-run screen (critique 34). It is over before the repeated check
      // starts. A store too slow to say counts as having content (the start is not held).
      const local = waiting === 'late' ? 'late' : await withTimeout<Manifest | null | 'late'>(readLocalManifest(files, contentPackId).catch(() => null), tuning.packLoadTimeoutMs, 'late');
      if (local === null) {
        const outcome = await this.firstDownload(card, {
          check: look, stage: (remote, o) => stage(remote, o, tuning.contentParallel), checkTimeoutMs: tuning.contentFirstCheckMs,
          putOff: version => content.putOff(version),
        });
        console.info(`content first run: ${outcome.kind}`);
        if (outcome.kind === 'staged') {
          // The card stays (받았습니다. 시작하는 중입니다.) until the first screen.
          const now = await commitStaged({ store: files, packId: contentPackId, check });
          console.info(`content commit: ${now.kind}${now.kind === 'none' ? '' : ` ${now.version}`}`);
          fresh = now.kind === 'committed';
        } else {
          card.clear();
          // 나중에, 그만 받기, 계속: that release is not asked about again in this session.
          if (outcome.kind === 'skipped' && outcome.version !== null) content.later(outcome.version);
        }
        step({ step: 'loading' });
      }
    }
    // A short wait keeps a slow store from holding the start; what was fetched just now is waited for.
    const packWait = fresh ? config.packLoadTimeoutMs.max : tuning.packLoadTimeoutMs;
    const artWait = fresh ? config.artLoadTimeoutMs.max : tuning.artLoadTimeoutMs;
    // The scenes this boot only has stand-ins for are marked (critique 새1: never recorded).
    const { pack, source } = await loadPlayingContent({
      base,
      loadInstalled: () => loadInstalledPack(files, contentPackId),
      timeoutMs: packWait,
      warn,
      hasServer: server !== '',
      store,
    });
    // Checked at launch, then every few minutes and on coming back to the game (src/core/updateWatch.ts).
    // ?updateEvery=<ms> and ?updateGap=<ms> (checks and development only) replace the intervals.
    const updateEvery = Number(params.get('updateEvery')) || 0, updateGap = Number(params.get('updateGap')) || 0;
    const repeat = (task: () => Promise<void>, everyMs: number): Repeater => repeatTask({
      task, everyMs: updateEvery || everyMs, gapMs: updateGap || updateEvery || tuning.resumeCheckGapMs, now: () => Date.now(), every,
    });
    const repeats: Repeater[] = [];
    if (server !== '') {
      // The check reads the server's list only. What it finds goes to ctx.content: the title and
      // the lobby fetch a small release quietly and ask about a large or a fetched one.
      const checkNow = async (): Promise<void> => {
        const found = await look();
        console.info(`content check: ${found.kind}${found.kind === 'update' || found.kind === 'staged' ? ` ${found.kind === 'update' ? found.remote.version : found.version}` : ''}`);
        if (found.kind === 'staged') content.staged(found.version);
        else if (found.kind === 'update') {
          const { remote } = found;
          content.found({ version: remote.version, bytes: found.bytes, count: found.count }, o => stage(remote, o, 1));
        }
      };
      repeats.push(repeat(checkNow, tuning.contentCheckMs));
    }
    const updater = appUpdater(clock.observe);
    let appUpdate: GameCtx['appUpdate'] = null;
    if (updater && appUpdateUrl !== '') {
      const offers = createAppOffers(sessionStore());
      const checkApp = async (): Promise<void> => offers.set(await checkForUpdate({
        url: appUpdateUrl, installedBuild: () => updater.installedBuild(), fetchText: u => updater.fetchText(u),
        warn,
      }));
      repeats.push(repeat(checkApp, tuning.appCheckMs));
      appUpdate = { updater, url: appUpdateUrl, offers };
    }
    // Coming back to the game (the Android app resumes, the browser tab shows again) checks at once.
    const back = (): void => {
      if (document.visibilityState !== 'hidden') for (const r of repeats) r.poke();
    };
    document.addEventListener('visibilitychange', back);
    document.addEventListener('resume', back);
    const loaded = await loadSave(store, pack);
    const { recovered, locked } = loaded;
    let progress = loaded.progress;
    if (locked) console.warn('save: the save could not be read or backed up; this launch starts a new game and never writes over it');
    else if (recovered) console.warn('save: the save could not be read; it was backed up and a new game started');
    // G-01: a save this launch could not read stays the only copy, so nothing is written over it.
    // G-02: while writes fail, a notice shows and the newest progress is written again until it works.
    const save = locked
      ? lockedSaver()
      : createSaver(store, warn, {
        onStatus: ok => {
          saveFailing = !ok;
          setSaveNotice(ok ? null : 'failing', theme);
        },
      });
    saver = save;
    saveLocked = locked;
    // Retire the old repair without inferring past viewing from the installed files.
    const repaired = repairOnBoot(progress, pack, { source, locked });
    if (repaired) {
      progress = repaired;
      void save(repaired);
    }
    if (locked) setSaveNotice('locked', theme);
    if (BASE_ART.skipped.length) console.warn(`art: left out, their names are not lower-case words joined by _: ${BASE_ART.skipped.join(', ')}`);
    await this.loadArt(files, contentPackId, artWait);
    const installedList = await withTimeout(readLocalManifest(files, contentPackId).catch(() => null), packWait, null);
    const storyArt = this.storyArt(files, contentPackId, installedList);
    // crypto.getRandomValues only picks the seed (R30); every game roll comes from makeRng(seed).
    const seed = chooseSeed(params.get('seed'), config.seed.value, () => crypto.getRandomValues(new Uint32Array(1))[0]);
    // Missing is a first launch. On a failed read, protect pictures and preserve the original settings.
    let settingsUnreadable = false;
    const failed = () => { settingsUnreadable = true; };
    const rawSettings = await store.get(SETTINGS_KEY).catch(() => { failed(); return null; });
    const settings = parseSettings(rawSettings, failed);
    if (settingsUnreadable) settings.cover = 'on';
    const sound = this.soundPlayer(files, contentPackId, installedList, tuning.sound, settings.sound);
    // Every screen's and part's effect cue (ui/soundCue.ts) comes to this player; all the moments'
    // effects are kept for the launch (SoundPlayer.keep): read and decoded now, or under 끄기 when
    // 소리 comes on, on whatever screen that is, so the first of each (전투 개시, the result's band,
    // the first card dealt) is ready when it comes. Each screen prepares its own as well, which never
    // replaces this list.
    this.game.events.off(SOUND_CUE);
    this.game.events.on(SOUND_CUE, (key: string, out: CueOut) => { out.handle = sound.cue(key); });
    sound.keep(cueNames(['battle', 'result', 'augment', 'ui']));
    const board = new BulletinFeed(store, server ? () => fetcher(server.replace(/\/$/, '') + '/notices.json') : null,
      () => clock.now(), tuning.storyArtTimeoutMs);
    const ctx: GameCtx = {
      board,
      pack, progress, store, save, theme, tuning: applySettings(tuning, settings), baseTuning: tuning, settings, settingsUnreadable,
      playerTitle, appVersion, recovered, saveLocked: locked, saveTrouble: () => (locked ? 'locked' : saveFailing ? 'failing' : null), seed, rng: makeRng(seed), appUpdate, content, storyArt, sound, clock,
      resetData: async () => {
        const ok = await resetDeviceData(store, () => save.seal(), warn);
        if (ok) window.location.reload();
        else save.unseal();
        return ok;
      },
    };
    this.registry.set(CTX_KEY, ctx);
    // The care room's lines keep away from the ones this device showed before (funch.lines).
    await preloadLineRecall(this);
    // After the reload 지금 적용 made: come back to the screen it left, and say the content changed
    // when this start really switched to that release (a release dropped at the switch says nothing).
    const note = content.takeNote();
    const applied = note !== null && note.version === switched ? note.version : null;
    if (applied !== null) showContentNote(theme);
    publishGlobalState(this.registry, 'contentNote', applied);
    showContent();
    hideBootMark();
    this.scene.start(note?.resume === 'Lobby' || note?.resume === 'Title' ? note.resume : startSceneFromAddress());
  }

  /** What Boot last published as window.game.state.boot. */
  private lastView: unknown = null;

  /** Publishes what Boot shows (window.game.state.boot) and where its words and buttons are (.bounds). */
  private step(view: unknown): void {
    this.lastView = view;
    publishState(this, 'boot', view);
    publishState(this, 'bounds', uiBounds(this));
  }

  /**
   * The first launch's content download on Boot's card: resolves with how it ended (fetched and
   * staged, put off, or nothing to fetch). Never rejects.
   */
  private firstDownload(card: BootCard, o: {
    check: () => Promise<ContentCheck>;
    stage: (remote: Manifest, o: { onProgress: (done: number, total: number) => void; cancelled: () => boolean }) => Promise<StageResult>;
    checkTimeoutMs: number;
    putOff: (version: string) => boolean;
  }): Promise<FirstRunOutcome> {
    // The run is made with the card's drawing as its listener, which asks for the run when a button is built.
    const holder: { run: FirstRun | null } = { run: null };
    const render = firstDownloadCard(card, () => holder.run!, view => this.step(view));
    const run = holder.run = startFirstRun<Manifest>({ ...o, onChange: render });
    return run.done;
  }

  /**
   * The bundled pictures and the installed pack's, as textures (a pack picture wins over a bundled
   * one with its key). Reading the pack's pictures and loading them share the `timeoutMs` budget.
   * A story's pictures are not among them (storyArt), so more scenes never make the start longer.
   */
  private async loadArt(files: FileStore, packId: string, timeoutMs: number): Promise<void> {
    const warn = (...args: unknown[]): void => console.warn(...args);
    const started = Date.now();
    const now = (key: string): boolean => !isStoryPicture(key);
    const pack = await withTimeout(installedArt(files, packId, now), timeoutMs, null);
    if (pack === null) warn(`art: reading the installed pack's pictures took over ${timeoutMs} ms; they are left out this launch`);
    else warnFailed(pack.failed);
    const urls = blobUrls(pack?.files ?? new Map());
    const bundled = Object.fromEntries(Object.entries(BASE_ART.files).filter(([key]) => now(key)));
    const result = await loadArt(this.load, { ...bundled, ...urls }, Math.max(0, timeoutMs - (Date.now() - started)), warn);
    // Loaded textures keep their own copy; a picture still loading after the wait needs its URL.
    if (!result.timedOut) for (const url of Object.values(urls)) URL.revokeObjectURL(url);
  }

  /**
   * The pictures only a story shows, bundled and installed: their keys now, their bytes when a story
   * asks. The installed list does not change while the game runs (a fetched release is switched in
   * at the next start, src/core/update.ts commitStaged), so they always come from this start's pack.
   */
  private storyArt(files: FileStore, packId: string, manifest: Manifest | null): StoryArt {
    const keys = [...new Set([...Object.keys(BASE_ART.files), ...(manifest ? packArt(manifest).keys() : [])])].filter(isStoryPicture);
    return {
      keys,
      read: async wanted => {
        const pack = await installedArt(files, packId, key => wanted.includes(key));
        warnFailed(pack.failed);
        const bundled = Object.entries(BASE_ART.files).filter(([key]) => wanted.includes(key));
        return { ...Object.fromEntries(bundled), ...blobUrls(pack.files) };
      },
    };
  }

  /**
   * The game's sound player over the installed pack's sounds: it is given their names and sizes and
   * reads the bytes itself (the sound table's effects once Boot keeps them, right after this or when
   * 소리 comes on from 끄기; a screen's own effects, such as a script's, when it prepares them; music
   * when a screen asks), publishing its state as window.game.state.sound. With none installed it
   * never makes an audio device. As with storyArt, the installed list holds for the whole launch.
   */
  private soundPlayer(files: FileStore, packId: string, manifest: Manifest | null, knobs: SoundKnobs, level: Sound): SoundPlayer {
    const installed = new Map<string, InstalledSound>();
    for (const [key, f] of manifest ? packSound(manifest) : []) installed.set(key, { size: f.size, type: f.path.slice(f.path.lastIndexOf('.') + 1) });
    return new SoundPlayer({
      makeContext: audioContext,
      makeMedia: () => new Audio(),
      installed,
      cues: SOUND_TABLE.sfx,
      read: async name => {
        const got = await installedSound(files, packId, key => key === name);
        if (got.failed.length) console.warn(`sound: these installed sounds did not match the pack's manifest and are left out: ${got.failed.join(', ')}`);
        return got.files.get(name) ?? null;
      },
      url: (bytes, mime) => URL.createObjectURL(new Blob([bytes as BlobPart], mime === '' ? {} : { type: mime })),
      revoke: url => URL.revokeObjectURL(url),
      publish: state => publishGlobalState(this.registry, 'sound', state),
      doc: document,
      watchApp: Capacitor.isNativePlatform() ? watchAppPause : undefined,
      knobs,
      level,
      now: () => performance.now(),
      later: (fn, ms) => { window.setTimeout(fn, ms); },
      warn: (...args) => console.warn(...args),
    });
  }
}

/** A URL for each picture's bytes. */
function blobUrls(files: ReadonlyMap<string, Uint8Array>): Record<string, string> {
  return Object.fromEntries([...files].map(([key, bytes]) => [key, URL.createObjectURL(new Blob([bytes as BlobPart]))]));
}

/** Says which installed pictures were left out because they are missing or changed. */
function warnFailed(failed: readonly string[]): void {
  if (failed.length) console.warn(`art: these installed pictures did not match the pack's manifest and are left out: ${failed.join(', ')}`);
}
