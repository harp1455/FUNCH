// Boot: the first scene. It loads what every screen shares (R10/R20, R24) and puts it in the
// registry as the GameCtx, then starts the first screen:
//   1. content — the base pack, merged with the installed pack only when the merge validates
//      (a bad or slow pack boots with the base pack and a console warning). With a content server,
//      the scenes this boot only has stand-ins for are marked so they are never recorded
//      (src/core/standIn.ts: dummy adult scenes, and on a fallback the scenes the last installed
//      pack gave otherwise than the repository's copy, by scriptHash); once per save, on a boot that used the installed pack, a dummy adult scene an older
//      build recorded is taken back (its bonus with it);
//   2. a background update check when there is a content server (the build's server root and
//      config meta.contentPath, or config meta.contentBaseUrl; src/core/distribution.ts) — never
//      awaited, never fatal, its result logged, and repeated every few minutes and on coming back
//      to the game (src/core/updateWatch.ts); a release it installs is shown in this launch as
//      soon as the title or the lobby is up with nothing open (ctx.content: save, then one page
//      reload; a note says so after it). The Android app fetches through its plugin (no CORS).
//      In the Android app, also a background check for a newer APK (config meta.appUpdateUrl),
//      repeated the same way, that the title or the lobby offers once per build (ctx.appUpdate).
//      The Android fetches tell the season events' clock the server's time (ctx.clock: their HTTP
//      Date; src/platform/serverClock.ts), which is kept apart from the save;
//   3. the save — an unreadable one is backed up and a new game starts (ctx.recovered); one that
//      cannot be read at all, or not backed up, is never written over this launch (ctx.saveLocked);
//   4. the character art as textures: the bundled pictures (assets/characters/) and the installed
//      pack's (checked against its manifest; a pack picture replaces a bundled one of the same
//      key), waited on at most config artLoadTimeoutMs; a picture that fails or is late shows its
//      placeholder (src/ui/artLoad.ts). A story's own pictures (CGs and backgrounds, 2560x1440
//      each) are only listed here: StoryScene reads the ones its script needs (ctx.storyArt);
//   5. the seeded random stream the game rules draw from: ?seed=<n>, else config seed, else (config
//      seed 0, as shipped) a fresh seed each launch (R30). The seed is kept in the ctx and shown in
//      window.game.state.seed.
// Nothing is drawn: the page is black until the first screen wipes in. If any of it throws, the
// error is logged and one plain line says the game could not start — never a silent black screen.
import * as Phaser from 'phaser';
import config from '../../data/config.json';
import { checkForUpdate } from '../core/appUpdate';
import { loadPlayingContent, packProblems, withTimeout } from '../core/boot';
import { loadBasePack } from '../core/content';
import { createContentApply, type SessionStore } from '../core/contentApply';
import { contentBaseUrl, installedArt, packArt } from '../core/distribution';
import { revealText } from '../core/obscure';
import { makeRng } from '../core/rng';
import { chooseSeed } from '../core/seed';
import { createSaver, loadSave, lockedSaver } from '../core/save';
import { repairOnBoot } from '../core/standIn';
import { SETTINGS_KEY, applySettings, parseSettings } from '../core/settings';
import { defaultTuning } from '../core/tuning';
import { checkContent, commitStaged, loadInstalledPack, readLocalManifest, readStagedManifest, stageUpdate, type FileStore, type UpdateResult } from '../core/update';
import { createAppOffers, releaseTries, repeatTask, type Repeater } from '../core/updateWatch';
import { appUpdater, nativeFetchBytes } from '../platform/appUpdate';
import { defaultFileStore } from '../platform/fileStore';
import { loadServerClock } from '../platform/serverClock';
import { defaultStore } from '../platform/storage';
import { params } from '../hook';
import { startSceneFromAddress } from '../startup';
import { BASE_ART } from '../ui/artFiles';
import { loadArt } from '../ui/artLoad';
import { isStoryPicture } from '../ui/storyArt';
import { SAFE, centerCamera } from '../ui/layout';
import { addText } from '../ui/text';
import { loadTheme } from '../ui/theme';
import { hideBootMark } from '../platform/bootMark';
import { showContentNote } from '../platform/contentNote';
import { setSaveNotice } from '../platform/saveNotice';
import { CTX_KEY, type GameCtx, type StoryArt } from './ctx';
import { publishGlobalState, publishState } from './hookState';

/** What the player reads when boot fails. */
const BOOT_ERROR = '게임을 시작하지 못했습니다. 앱을 다시 실행해 주세요.';

/** Fetches a URL's bytes for the update check; a non-2xx answer is an error. */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** How many times one content release may fail to download in a launch before it waits for the next. */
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
    // Saving state the content applier needs before it reloads (set once the save is made below).
    let saver: { flush: () => Promise<void> } | null = null;
    let saveFailing = false, saveLocked = true;
    const content = createContentApply({
      session: sessionStore(),
      reload: () => window.location.reload(),
      flush: () => saver?.flush() ?? Promise.resolve(),
      canReload: () => saver !== null && !saveLocked && !saveFailing,
    });
    const showContent = (): void => publishGlobalState(this.registry, 'content', { pending: content.pending });
    content.onChange(showContent);
    const store = defaultStore();
    // Before the first check below: the fetches report the server's Date to it.
    const clock = await loadServerClock({
      store, saveDriftMs: tuning.clockSaveDriftMs, saveFloorMs: tuning.clockSaveFloorMs,
      pinned: () => window.__funchNow?.(), warn: (...args) => console.warn(...args),
    });
    const base = loadBasePack();
    // P-02: a new version replaces the installed one only if the game could boot with it.
    const bootable = (installed: unknown): string[] => packProblems(base, installed);
    // A release downloaded earlier (by the last launch, or by this one before a reload) becomes the
    // installed one here, before anything reads the content: the installed list never changes while
    // the game runs (spec 2026-12-26-first-run-and-content-download §3.4). Only the first look is
    // limited in time (a store that does not answer must not stop the game); a switch that has
    // started is waited for to its end.
    const waiting = await withTimeout<{ version: string } | null | 'late'>(readStagedManifest(files, contentPackId), tuning.packLoadTimeoutMs, 'late');
    if (waiting === 'late') console.warn(`content: the file store took over ${tuning.packLoadTimeoutMs} ms to answer; a downloaded release waits for the next start`);
    const switched = waiting === null || waiting === 'late' ? { kind: 'none' as const } : await commitStaged({ store: files, packId: contentPackId, check: bootable });
    if (switched.kind === 'committed') console.info(`content: release ${switched.version} is now the installed one`);
    else if (switched.kind === 'dropped') console.warn(`content: the downloaded release ${switched.version} was left out (${switched.why}); the installed one stays`);
    else if (switched.kind === 'failed') console.warn(`content: the downloaded release ${switched.version} could not be switched to; it is tried again at the next start`);
    // The scenes this boot only has stand-ins for are marked (critique 새1: never recorded).
    const { pack, source } = await loadPlayingContent({
      base,
      loadInstalled: () => loadInstalledPack(files, contentPackId),
      timeoutMs: tuning.packLoadTimeoutMs,
      warn: (...args) => console.warn(...args),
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
      const tries = releaseTries(RELEASE_TRIES);
      const fetchFile = seam?.fetchBytes ?? nativeFetchBytes(clock.observe) ?? fetchBytes;
      // Behaviour as before on the new store: a newer release is downloaded at once, quietly and one
      // file at a time, and the title or the lobby then reloads; the reloaded Boot switches to it above.
      const lookForContent = async (): Promise<UpdateResult> => {
        const found = await checkContent({ baseUrl: server, appVersion, fetchBytes: fetchFile, store: files, localPackId: contentPackId });
        if (found.kind === 'staged') {
          content.installed(found.version);
          return 'staged';
        }
        if (found.kind !== 'update') return found.kind;
        const { version } = found.remote;
        if (!tries.allowed(version)) return 'skipped';
        const staged = await stageUpdate({ baseUrl: server, remote: found.remote, fetchBytes: fetchFile, store: files, check: bootable, parallel: 1 });
        if (staged !== 'staged') {
          const result = staged === 'invalid' ? 'invalid' : 'failed';
          tries.failed(version, result);
          return result;
        }
        content.installed(version);
        return 'updated';
      };
      const checkContentNow = async (): Promise<void> => {
        const result = await lookForContent();
        console.info(`content update: ${result}${result === 'updated' || result === 'staged' ? ' (shown on the title or the lobby)' : ''}`);
      };
      repeats.push(repeat(checkContentNow, tuning.contentCheckMs));
    }
    const updater = appUpdater(clock.observe);
    let appUpdate: GameCtx['appUpdate'] = null;
    if (updater && appUpdateUrl !== '') {
      const offers = createAppOffers(sessionStore());
      const checkApp = async (): Promise<void> => offers.set(await checkForUpdate({
        url: appUpdateUrl, installedBuild: () => updater.installedBuild(), fetchText: u => updater.fetchText(u),
        warn: (...args) => console.warn(...args),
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
    const theme = loadTheme();
    // G-01: a save this launch could not read stays the only copy, so nothing is written over it.
    // G-02: while writes fail, a notice shows and the newest progress is written again until it works.
    const save = locked
      ? lockedSaver()
      : createSaver(store, (...args) => console.warn(...args), {
        onStatus: ok => {
          saveFailing = !ok;
          setSaveNotice(ok ? null : 'failing', theme);
        },
      });
    saver = save;
    saveLocked = locked;
    // Once per save, on a boot that used the installed pack: what an older build recorded for a
    // dummy adult scene is taken back, so the real scene shows NEW and gives its bonus (standIn.ts).
    const repaired = repairOnBoot(progress, pack, { source, locked });
    if (repaired) {
      const undone = progress.seenScenes.filter(id => !repaired.seenScenes.includes(id));
      if (undone.length > 0) console.info(`save: dummy scenes taken back: ${undone.join(', ')}`);
      progress = repaired;
      void save(repaired);
    }
    if (locked) setSaveNotice('locked', theme);
    if (BASE_ART.skipped.length) console.warn(`art: left out, their names are not lower-case words joined by _: ${BASE_ART.skipped.join(', ')}`);
    await this.loadArt(files, contentPackId, tuning.artLoadTimeoutMs);
    const storyArt = await this.storyArt(files, contentPackId, tuning.packLoadTimeoutMs);
    // crypto.getRandomValues only picks the seed (R30); every game roll comes from makeRng(seed).
    const seed = chooseSeed(params.get('seed'), config.seed.value, () => crypto.getRandomValues(new Uint32Array(1))[0]);
    // The player's settings (메뉴 › 설정) live beside the save; unreadable ones are the defaults.
    const settings = parseSettings(await store.get(SETTINGS_KEY).catch(() => null));
    const ctx: GameCtx = {
      pack, progress, store, save, theme, tuning: applySettings(tuning, settings), baseTuning: tuning, settings,
      playerTitle, appVersion, recovered, saveLocked: locked, seed, rng: makeRng(seed), appUpdate, content, storyArt, clock,
    };
    this.registry.set(CTX_KEY, ctx);
    // After a reload for a new content release: say so, and come back to the screen it left.
    const note = content.takeNote();
    if (note !== null) showContentNote(theme);
    publishGlobalState(this.registry, 'contentNote', note?.version ?? null);
    showContent();
    hideBootMark();
    this.scene.start(note?.resume === 'Lobby' || note?.resume === 'Title' ? note.resume : startSceneFromAddress());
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
   * asks. They are read from the pack installed at that moment, as an update may have replaced it.
   */
  private async storyArt(files: FileStore, packId: string, timeoutMs: number): Promise<StoryArt> {
    const manifest = await withTimeout(readLocalManifest(files, packId).catch(() => null), timeoutMs, null);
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
}

/** A URL for each picture's bytes. */
function blobUrls(files: ReadonlyMap<string, Uint8Array>): Record<string, string> {
  return Object.fromEntries([...files].map(([key, bytes]) => [key, URL.createObjectURL(new Blob([bytes as BlobPart]))]));
}

/** Says which installed pictures were left out because they are missing or changed. */
function warnFailed(failed: readonly string[]): void {
  if (failed.length) console.warn(`art: these installed pictures did not match the pack's manifest and are left out: ${failed.join(', ')}`);
}
