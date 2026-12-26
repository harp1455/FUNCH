# 첫 실행과 콘텐츠 받기 Implementation Plan (통합 4)

> **For agentic workers:** work task by task. Each task is owned by one worker, test-first, and ends in one commit on its own branch. Steps use checkbox (`- [ ]`) syntax.

**Goal:** No black screen from the icon to the title, a 19+ question once, a first content download the player sees and agrees to, later releases that ask before they change the screen, an app update that downloads only on 받기, only changed files written, and story pictures that wait longer, say so and retry once.

**Spec:** `docs/superpowers/specs/2026-12-26-first-run-and-content-download-design.md` (sections cited below as §n). The spec decides behaviour and copy; this plan decides who touches what and how each part is proven.

**Tech stack:** Phaser 4.2.1, TypeScript 7.0.2, Vite 8.3.4, Vitest 5.0.5, Playwright 1.64.1, Capacitor 9.1 (Android, minSdk 26).

**Already in the base branch:** the six config knobs and their `Tuning` fields (§4), `src/core/format.ts` (`formatBytes`, `formatProgress`, `percent`), the test seams `window.__funchAdult` and `window.__funchArtDelay` (declared in `src/env.d.ts`).

## Rules for every task

- Read the spec section and the code you change before writing. Check `docs/engine-reference/` before using a Phaser API you have not seen used in this repository.
- Test first: write the failing test, run it, see it fail for the right reason, then make it pass. A behaviour changed on purpose keeps its test, rewritten for the new behaviour; never delete or skip a test to get green.
- Public functions get doc comments with an `@example` (the repository's style). Values a designer would tune come from `data/config.json` through `Tuning`.
- Player-facing copy is Korean, 합니다체, exactly as the spec gives it. No long dashes, no middle-dot lists, no small eyebrow line in new popups.
- Every Text and Button stays inside the 1920×1080 safe area (`uiBounds`), scenes reset their fields in `create()`.
- Do not touch: `src/core/save.ts`, `src/core/progress.ts`, `src/core/standIn.ts`, `src/ui/StoryStage.ts`, `data/base/**`, `design/**`, `tools/script-editor/**`, `data/config.json` `meta.appVersion`. Another thread is working in those.
- The repository is public: no character pictures, no server address, no keys in code, tests, logs or screenshots.
- Verify before you commit: `npm run test:unit` (all green), `npx tsc --noEmit`, and the Playwright specs you touched: `npm run build:single` once, then `npx playwright test <spec files> --trace off`. CI runs unit tests only and `tsc` checks only `src/`, so the specs must be run here.
- Evidence screenshots (`production/qa/evidence/`): keep only the screens your task changed or added, reduced to 128 colours, no character art. Restore the others (`git checkout -- production/qa/evidence`) before committing.
- Commit message: Conventional Commits in Korean, body names the spec section, e.g. `feat: 바뀐 파일만 받아 쓰기 (통합 4, 설계 §3.4)`.

## T1. Content store: staged releases, changed files only (§3.4)

**Owns:** `src/core/update.ts`, `src/core/distribution.ts` (`installedArt` only), `src/platform/fileStore.ts`, `tests/unit/update/*.test.ts`, and the smallest change to `src/scenes/BootScene.ts` that keeps today's behaviour on the new store (below). `docs/handoff/03-content-pack-format.md` line about the device layout, `docs/handoff/06-distribution.md` §5.

- [ ] `FileStore.size(path): Promise<number | null>` on both stores (IndexedDB: the stored value's length; native: `Filesystem.stat`), and on the test stores.
- [ ] `ManifestFile.at?: string`; `isManifest` accepts an `at` only when it is a safe path under `packs/<packId>/`; `blobPath(packId, sha256)`, `fileAt(manifest, entry)`; a manifest from the server has every `at` dropped.
- [ ] `checkContent(opts): Promise<ContentCheck>` (the union in §3.4): reads the server's list only, writes nothing.
- [ ] `stageUpdate(opts)`: `pack.json` first with the content check at once; reuse by sha256 (size check only); resume from `files/<sha256>` after a full verify; fetch, verify, write the rest; `onProgress(done, total)` per finished file; `cancelled()` between files; `parallel`; on failure keep verified files; write `next.json` last; `partial.json` bookkeeping and orphan removal as in §3.4.
- [ ] `commitStaged(opts)`: the four steps of §3.4, the pointer write being the switch; P-02 holds (an invalid staged pack is dropped, the installed one stays).
- [ ] `loadInstalledPack` and `installedArt` find files through `fileAt`; a pointer in the old layout (no `at`) still reads from `packs/<packId>/<version>/<path>` and is never copied.
- [ ] Remove `applyUpdate` and `updateContent`; rewrite their unit tests case by case for the new behaviour (tests/unit/update/update.test.ts 106–246 pin the old one). Keep `planUpdate`, `isManifest`, `verified`, `compareVersions` and their tests.
- [ ] BootScene, behaviour unchanged for now: call `commitStaged` before `loadPlayingContent`; the repeated check runs `checkContent` and, on `update`, `stageUpdate` at once (parallel 1), then `content.installed(version)`; on `staged` also `content.installed(version)`. The title or lobby then reloads as today and the reloaded Boot commits. Keep the log line `content update: <result>` with the results the specs read (`updated` for a staged release).
- [ ] Unit tests to add: only changed files are written (count the writes); the old layout is read and carried without a copy; an interrupted run resumes without fetching what it has; `pack.json` is checked before any picture is fetched; a failed run leaves verified files and the pointer untouched; the pointer changes only in `commitStaged`; commit re-checks the pack and drops an invalid one; files no list points at are removed; progress sums to the total; `cancelled` stops between files; two versions staged one after the other leave no orphan.
- [ ] Playwright: `contentApply.spec.ts` and `distribution.spec.ts` still pass unchanged (today's flow on the new store). Add one spec: an installed pack in the old layout (`seedPack`) is updated by a release that changes one picture; after the reload the unchanged picture still shows and only the changed file was fetched (count the stand-in server's fetches).

## T2. App update popup asks first (§3.7)

**Owns:** `src/scenes/updatePopup.ts`, `src/platform/appUpdate.ts`, `android/app/src/main/java/com/funch/game/AppUpdatePlugin.java`, `tests/integration/update.spec.ts`, `tests/integration/screens.ts` (the update view), `docs/handoff/05-app-update.md`, the popup's entry in `tools/ui-shots/shots.mjs` if it has one.

- [ ] New first phase `offer`: nothing is downloaded when the popup opens; copy and size as in §3.7 (`formatBytes(latest.size)`).
- [ ] 받기 starts the download; the downloading line adds `formatProgress`.
- [ ] 나중에 while downloading calls `updater.cancel?.()`; a cancelled download is not shown as a failure.
- [ ] Plugin: `cancel` method (bumps the download counter and disconnects the connection in flight so a blocked read stops at once); the JS `Updater.cancel` is optional so stand-ins without it still work.
- [ ] Rewrite the flows of `update.spec.ts` for the new order (all assume the download starts at open); add: no download before 받기, the size is shown, 나중에 during a download calls cancel and a later offer downloads again.
- [ ] Evidence: the popup in `offer`.

## T3. Story pictures wait, say so, retry once (§3.8)

**Owns:** `src/scenes/StoryScene.ts` (only `create()`'s picture gate and `loadPictures`, about lines 160–187, plus `publish()` for the new fields), new `src/ui/storyArtLoad.ts`, `tests/unit/ui/storyArtLoad.test.ts`, `src/hook.ts` (the `?artWait=` note), a new `tests/integration/storyArt.spec.ts`, `tests/integration/screens.ts` (the story view's `loading`, `retry`).

- [ ] `storyArtLoad.ts`: a function that takes injected `read(keys)`, `load(urls)` (what `loadArt` gives), `has(key)`, the two waits and a clock, and returns which keys came, which did not, and whether it retried. First wait `storyArtTimeoutMs`; then one more round of `storyArtRetryMs` in which what is still being read keeps being waited for (not restarted) and what failed is read again once. Never rejects.
- [ ] StoryScene: the waits come from `tuning.storyArtTimeoutMs` / `storyArtRetryMs` (or `?artWait=<ms>` for both); `그림 불러오는 중` appears centred after `storyArtMarkMs`, inside the safe area, and goes when the stage is built; `window.__funchArtDelay?.(keys)` is awaited before reading; while waiting the scene publishes `{ ready: false, loading: true, retry }`. The Boot art wait (`artLoadTimeoutMs`) is not changed.
- [ ] Check Phaser 4.2.1's loader before re-queueing (`node_modules/phaser/src/loader/LoaderPlugin.js`: a key already in the list is not added; `start()` returns unless the loader is ready). Do not edit `src/ui/StoryStage.ts`.
- [ ] Unit tests: all in time; slow read that comes in the second round; a key that fails once and comes on the retry; a key that never comes (placeholder, named in the warning); nothing is read twice while its first read is still running.
- [ ] Playwright (a seeded test pack with its own tiny pictures, not base scenes): a delayed read shows the mark, then the picture; a read slower than both waits starts the story with the placeholder.
- [ ] Evidence: the waiting screen with `그림 불러오는 중`.

## T4. Boot mark, navy everywhere, icon resources (§3.1, §3.2, §3.9)

**Owns:** `index.html`, `src/main.ts` (background colour only), new `src/platform/bootMark.ts`, `capacitor.config.ts`, everything under `android/app/src/main/res/`, `android/app/src/main/AndroidManifest.xml` (backup attributes only), new `tools/icon/**`, `package.json` (`icon` script), `tests/unit/platform/` (new tests), `tests/integration/boot.spec.ts`, new `docs/handoff/10-app-icon.md`. In `src/scenes/BootScene.ts` only: `hideBootMark()` right before `this.scene.start(...)` and at the top of `showError`.

- [ ] `index.html`: page background `#080E1C`; `#boot-mark` (fixed, above the canvas) with the FUNCH wordmark as an inline SVG path, the orange slanted bar, `불러오는 중`; the 20 s message; reduced motion. The wordmark outline is in the scratch file named in the task brief.
- [ ] `bootMark.ts`: `hideBootMark()`, `showBootMark()` (restarts the 20 s timer); safe to call when the element is missing (unit tests, other pages).
- [ ] Phaser `backgroundColor` and Capacitor `backgroundColor` are the theme's `bg`.
- [ ] `tools/icon/src/{background,foreground,monochrome}.svg` (the temporary icon, files named in the task brief) and `tools/icon/build.mjs` writing every PNG of §3.2; `npm run icon`; commit the PNGs. Remove the Capacitor default icon drawables and the eleven `splash.png`.
- [ ] `ic_launcher.xml` and `ic_launcher_round.xml`: background, foreground, monochrome.
- [ ] `styles.xml`: the launch theme's splash attributes and the navy window background (§3.1). Read Capacitor's `BridgeActivity` in `node_modules/@capacitor/android` and the current Android documentation for the splash screen attributes before writing; say in the report what could not be checked without a device.
- [ ] Backup rules excluding `packs/` (§3.9).
- [ ] Unit tests: the navy value in `index.html`, `capacitor.config.ts`, the Android colour resource and `src/main.ts` equals `data/theme.json` `bg`; every drawable or mipmap an XML names exists at every density; `bootMark` hide and show.
- [ ] Playwright (`boot.spec.ts`): the mark is in the document and visible before `window.game` exists, hidden once the title is up, and the page never shows a black canvas in between (sample the page background and the mark's state).
- [ ] Evidence: the boot mark (a screenshot of the page taken before the game starts).

## T5. The 19+ question (§3.3), after T1–T4 are merged

**Owns:** new `src/core/adultCheck.ts`, new `src/scenes/adultGate.ts`, `src/scenes/BootScene.ts` (the first step of `boot()`), `src/scenes/TitleScene.ts` (the caption `19+`), the five openers (`tests/integration/game.ts` `open`, `boot.spec.ts`, `clock.spec.ts`, `ui-kit.spec.ts`, `tools/ui-shots/shots.mjs`), new `tests/unit/boot/adultCheck.test.ts`, new `tests/integration/adult.spec.ts`.

- [ ] `adultCheck.ts`: `ADULT_KEY`, `adultConfirmed(store, seam)`, `confirmAdult(store)` (awaited; a failing write is reported, not thrown).
- [ ] `adultGate.ts`: the panel of §3.3 drawn in Boot (question, 예 / 아니요, the refusal with 처음으로), publishing `boot: { step: 'adult', … rects }`; `hideBootMark()` before it shows, `showBootMark()` after 예.
- [ ] Boot asks before the server clock, the commit and every check. Nothing is fetched before 예 (a Playwright test counts the stand-in server's requests).
- [ ] The five openers set `window.__funchAdult = true` with `addInitScript`; `adult.spec.ts` leaves it unset.
- [ ] Playwright: first launch asks; 예 is remembered after a reload (poll, as `flow.spec.ts` does for its reload); 아니요 shows the refusal and 처음으로 returns to the question; nothing is requested from the server before 예.
- [ ] Evidence: the question and the refusal.

## T6. First download and the content popup (§3.5, §3.6), after T5

**Owns:** `src/core/contentApply.ts`, `src/scenes/contentWatch.ts`, new `src/scenes/firstDownload.ts`, new `src/scenes/contentPopup.ts`, `src/scenes/BootScene.ts`, the popup wiring in `src/scenes/TitleScene.ts` and `src/scenes/LobbyScene.ts`, `src/core/updateWatch.ts` (`releaseTries` moves into the content state), `src/platform/contentNote.ts` if needed, `tests/unit/update/contentApply.test.ts`, `tests/integration/contentApply.spec.ts`, `distribution.spec.ts`, `care.spec.ts` (its server-backed boot), `tests/integration/screens.ts`, `tools/ui-shots/shots.mjs`, `docs/handoff/06-distribution.md` §5.

- [ ] `contentApply.ts` as in §3.6 (`available`, `pending`, `downloading`, `due`, `found`, `staged`, `download`, `cancel`, `later`, `apply`, `takeNote`); the session key `funch.contentAsked`; `funch.contentApplied` is removed.
- [ ] Boot: after the 19+ question and the server clock, `commitStaged`; then, with a server and nothing installed, the first-run screen (§3.5 table) driving `checkContent` → `stageUpdate` (parallel `contentParallel`) → `commitStaged`; the longer read limits on that boot; `showBootMark()` while Boot waits without a screen of its own. The repeated check then only calls `checkContent` and tells the content state (`found` / `staged`).
- [ ] `contentWatch.ts`: on a safe title or lobby, `fetch` starts the quiet download, `offer` and `ready` open the content popup; the app update offer and the event notice wait while `due` is `offer` or `ready`.
- [ ] `contentPopup.ts` (§3.6 table) on the title and the lobby; the screens publish it (`title.content`, `lobby.content`, modal kind `content`) and count it as open in their `safe` / `busy` checks.
- [ ] The note after 지금 적용 shows only when the reloaded Boot really switched to that version.
- [ ] Unit tests: every row of the `due` rule; `later` silences that version for the session only; three failed downloads stop the tries, one `invalid` stops them at once; `download` runs one at a time; `apply` refuses when the save cannot be flushed.
- [ ] Playwright: first run (asks with the size; 받기 shows progress and arrives at the title with the release's picture and no reload; 나중에 arrives with the base content and does not ask again in that session; a failed download can be retried and fetches only what is missing; an unreachable server reaches the title through 나중에); later releases (a small one is fetched quietly and asks 지금 적용 / 다음에 켤 때; 지금 적용 reloads once and shows the note; 다음에 켤 때 changes nothing in that session and the next launch has it; a large one asks first with its size); the app update offer waits behind an open content question and follows once it is answered.
- [ ] Evidence: the first-run screen (ask, downloading, failed, no connection) and the content popup (ask, downloading, ready).

## T7. Whole-change review, full run, documents

- [ ] Review the merged change against the spec section by section (correctness of the store under interruption, the popups' order on one launch, every opener passing the 19+ question, no test deleted or skipped).
- [ ] `npm run test:unit`, `npx tsc --noEmit`, `npm run build:single`, the full Playwright suite locally.
- [ ] Documents: `docs/handoff/06-distribution.md` §5, `05-app-update.md`, `10-app-icon.md`, the BootScene header comment.
- [ ] Evidence kept only for the screens this work changed.
