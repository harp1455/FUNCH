// Boot: the first scene. It loads what every screen shares (R10/R20, R24) and puts it in the
// registry as the GameCtx, then starts the first screen:
//   1. content — the base pack, merged with the installed pack only when the merge validates
//      (a bad or slow pack boots with the base pack and a console warning);
//   2. a background update check when there is a content server (the build's server root and
//      config meta.contentPath, or config meta.contentBaseUrl; src/core/distribution.ts) — never
//      awaited, never fatal, its result logged; a new pack (pictures included) applies on the next
//      launch. The Android app fetches through its plugin (no CORS). In the Android app, also a
//      background check for a newer APK (config meta.appUpdateUrl) that the title offers (ctx.appUpdate);
//   3. the save — an unreadable one is backed up and a new game starts (ctx.recovered); one that
//      cannot be read at all, or not backed up, is never written over this launch (ctx.saveLocked);
//   4. the character art as textures: the bundled pictures (assets/characters/) and the installed
//      pack's (checked against its manifest; a pack picture replaces a bundled one of the same
//      key), waited on at most config artLoadTimeoutMs; a picture that fails or is late shows its
//      placeholder (src/ui/artLoad.ts);
//   5. the seeded random stream the game rules draw from: ?seed=<n>, else config seed, else (config
//      seed 0, as shipped) a fresh seed each launch (R30). The seed is kept in the ctx and shown in
//      window.game.state.seed.
// Nothing is drawn: the page is black until the first screen wipes in. If any of it throws, the
// error is logged and one plain line says the game could not start — never a silent black screen.
import * as Phaser from 'phaser';
import config from '../../data/config.json';
import { checkForUpdate } from '../core/appUpdate';
import { loadContent, packProblems, withTimeout } from '../core/boot';
import { loadBasePack } from '../core/content';
import { contentBaseUrl, installedArt } from '../core/distribution';
import { revealText } from '../core/obscure';
import { makeRng } from '../core/rng';
import { chooseSeed } from '../core/seed';
import { createSaver, loadSave, lockedSaver } from '../core/save';
import { defaultTuning } from '../core/tuning';
import { loadInstalledPack, updateContent, type FileStore } from '../core/update';
import { appUpdater, nativeFetchBytes } from '../platform/appUpdate';
import { defaultFileStore } from '../platform/fileStore';
import { defaultStore } from '../platform/storage';
import { params } from '../hook';
import { startSceneFromAddress } from '../startup';
import { BASE_ART } from '../ui/artFiles';
import { loadArt } from '../ui/artLoad';
import { SAFE, centerCamera } from '../ui/layout';
import { addText } from '../ui/text';
import { loadTheme } from '../ui/theme';
import { setSaveNotice } from '../platform/saveNotice';
import { CTX_KEY, type GameCtx } from './ctx';
import { publishState } from './hookState';

/** What the player reads when boot fails. */
const BOOT_ERROR = '게임을 시작하지 못했습니다. 앱을 다시 실행해 주세요.';

/** Fetches a URL's bytes for the update check; a non-2xx answer is an error. */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return new Uint8Array(await res.arrayBuffer());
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
    const server = contentBaseUrl(revealText(__FUNCH_CONTENT_ROOT__), config.meta.contentBaseUrl, contentPath);
    const files = defaultFileStore();
    const base = loadBasePack();
    const pack = await loadContent({
      base,
      loadInstalled: () => loadInstalledPack(files, contentPackId),
      timeoutMs: tuning.packLoadTimeoutMs,
      warn: (...args) => console.warn(...args),
    });
    if (server !== '') {
      // P-02: a new version replaces the installed one only if the game could boot with it.
      void updateContent({
        baseUrl: server, appVersion, fetchBytes: nativeFetchBytes() ?? fetchBytes, store: files, localPackId: contentPackId,
        check: installed => packProblems(base, installed),
      })
        .then(result => console.info(`content update: ${result}${result === 'updated' ? ' (applies on next launch)' : ''}`));
    }
    const updater = appUpdater();
    const appUpdate = updater && appUpdateUrl !== ''
      ? {
        updater, url: appUpdateUrl,
        offer: checkForUpdate({
          url: appUpdateUrl, installedBuild: () => updater.installedBuild(), fetchText: u => updater.fetchText(u),
          warn: (...args) => console.warn(...args),
        }),
      }
      : null;
    const store = defaultStore();
    const { progress, recovered, locked } = await loadSave(store, pack);
    if (locked) console.warn('save: the save could not be read or backed up; this launch starts a new game and never writes over it');
    else if (recovered) console.warn('save: the save could not be read; it was backed up and a new game started');
    const theme = loadTheme();
    // G-01: a save this launch could not read stays the only copy, so nothing is written over it.
    // G-02: while writes fail, a notice shows and the newest progress is written again until it works.
    const save = locked
      ? lockedSaver()
      : createSaver(store, (...args) => console.warn(...args), { onStatus: ok => setSaveNotice(ok ? null : 'failing', theme) });
    if (locked) setSaveNotice('locked', theme);
    if (BASE_ART.skipped.length) console.warn(`art: left out, their names are not lower-case words joined by _: ${BASE_ART.skipped.join(', ')}`);
    await this.loadArt(files, contentPackId, tuning.artLoadTimeoutMs);
    // crypto.getRandomValues only picks the seed (R30); every game roll comes from makeRng(seed).
    const seed = chooseSeed(params.get('seed'), config.seed.value, () => crypto.getRandomValues(new Uint32Array(1))[0]);
    const ctx: GameCtx = {
      pack, progress, store, save, theme, tuning,
      playerTitle, appVersion, recovered, saveLocked: locked, seed, rng: makeRng(seed), appUpdate,
    };
    this.registry.set(CTX_KEY, ctx);
    this.scene.start(startSceneFromAddress());
  }

  /**
   * The bundled pictures and the installed pack's, as textures (a pack picture wins over a bundled
   * one with its key). Reading the pack's pictures and loading them share the `timeoutMs` budget.
   */
  private async loadArt(files: FileStore, packId: string, timeoutMs: number): Promise<void> {
    const warn = (...args: unknown[]): void => console.warn(...args);
    const started = Date.now();
    const pack = await withTimeout(installedArt(files, packId), timeoutMs, null);
    if (pack === null) warn(`art: reading the installed pack's pictures took over ${timeoutMs} ms; they are left out this launch`);
    else if (pack.failed.length) warn(`art: these installed pictures did not match the pack's manifest and are left out: ${pack.failed.join(', ')}`);
    const urls = Object.fromEntries([...(pack?.files ?? [])].map(([key, bytes]) => [key, URL.createObjectURL(new Blob([bytes as BlobPart]))]));
    const result = await loadArt(this.load, { ...BASE_ART.files, ...urls }, Math.max(0, timeoutMs - (Date.now() - started)), warn);
    // Loaded textures keep their own copy; a picture still loading after the wait needs its URL.
    if (!result.timedOut) for (const url of Object.values(urls)) URL.revokeObjectURL(url);
  }
}
