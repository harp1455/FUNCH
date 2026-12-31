// Album — 기억 앨범 (통합 할 일 9, spec docs/superpowers/specs/2026-12-28-cg-viewing-design.md §3): the
// CGs of every scene the save has seen to its end (core/album.ts), in the order they were seen,
// reached from 회상's 앨범 plate and back to it.
//   pages   PAGE (4 x 2) cards a page, 이전 / 다음 under them with "n / m" between (only with more
//           than one page). A card shows a small copy of its CG, cut to the card's shape, and under
//           it the scene's title (and "n / m" when the scene has more than one CG there).
//   copies  a story's pictures are 2560x1440 each (ui/storyArt.ts), so none is loaded at boot and a
//           page never holds them all. One whole CG is read at a time (ui/storyArtLoad.ts, the
//           story's two waits): the viewer's first, else the next card of the page without its
//           copy. Each is painted small into `<key>~album` (ui/bake.ts, ALBUM_TEXELS) and let go
//           unless the viewer shows it, so the album holds the CG shown and the one being read, no
//           more. A read that outlasts both waits is given up: its picture stops decoding, what the
//           device still brings for it is let go, and the next read starts. A card waits under
//           "불러오는 중"; one whose picture did not come says "그림 없음".
//           The small copies stay while the album is open and leave with it.
//   viewer  a tap on a card shows its CG whole over the dark, with no window, laid out again when
//           the view changes size. The title and 닫기 on top, 이전 / 다음 at the bottom with "n / m"
//           between them; they (and a swipe, also one that ends on a bar's button) go through the
//           whole album, and 닫기 (or the back button) goes back to the page of the CG it ended on. A
//           tap on the picture hides the bars and shows them again. 배경으로 on the top bar makes the
//           CG shown the lobby's and care room's backdrop (stageBackdrop.ts: its copy is drawn from
//           the CG there and then); on the CG that is the backdrop it is 배경 해제, back to the rooms'
//           own place. The backdrop's card carries "배경".
//   cover   under 공공장소 가리기 (메뉴 › 설정, spec §4) every card is "가려 둠", nothing is read (a read
//           under way when it is turned on stops at its next step and makes nothing), and a tap on a
//           card says how to see them instead of opening the viewer; turned off under the menu, the
//           page is drawn again and its copies come back.
// A visit's reads carry the visit (Visit): one that comes back after the album was left, or from an
// earlier visit, makes nothing a texture, and the album only lets go the textures it made itself.
// The top band holds the back plate, the title, "모은 CG n" and the menu plate (GameMenu: settings and help).
// A button's tap the album does not take (the menu up or sliding out, the viewer up, leaving, no page
// or CG further that way) does nothing and sounds no tap.
import * as Phaser from 'phaser';
import { albumEntries, albumPage, type AlbumEntry } from '../core/album';
import { params } from '../hook';
import { coverCrop, containRect } from '../ui/art';
import type { ArtLoadResult } from '../ui/artLoad';
import { bake, pictureOf } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { SAFE, centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { drawHatch } from '../ui/marks';
import { soundCue } from '../ui/soundCue';
import { showToast, toastLines } from '../ui/Toast';
import { addPill } from './eventLook';
import { addVeiledStage } from '../ui/stage';
import { loadStoryArt, wallClock } from '../ui/storyArtLoad';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { closeOnBack } from './backRoute';
import { commitSettings, getCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { GameMenu } from './GameMenu';
import { publishState } from './hookState';
import { STAGE_COPY, bakeStageCopy } from './stageBackdrop';
import { uiBounds } from './uiBounds';

// Layout (world px), §3.1's top band and 회상's cards.
const BACK = { x: 72, y: 16 } as const;
const TITLE = { x: 184, cy: 48 } as const;
const GRID = { x: 72, y: 152, pitchX: 456, pitchY: 332, cols: 4 } as const;
const CARD = { w: 408, h: 300, thumbH: 230 } as const;
/** Cards a page holds. */
export const ALBUM_PAGE = 8;
/** The page bar under the cards: 이전 and 다음 (secondary, this wide) round "n / m". */
const PAGER = { y: 840, w: 220, gap: 200 } as const;
/** Texels per world px of a card's small copy: enough for a 408 px card, little memory for many. */
const ALBUM_TEXELS = 1;
/** Where a card's crop of its CG sits (coverCrop focusY). */
const THUMB_FOCUS = 0.4;
/** The viewer's bars: their height and how far a swipe must go to turn the page. */
const VIEWER = { bar: 112, swipe: 120 } as const;
/** What the screen says. */
export const ALBUM_TEXT = {
  title: '기억 앨범',
  count: '모은 CG',
  loading: '불러오는 중',
  missing: '그림 없음',
  failed: '그림을 불러오지 못했어요',
  empty: '아직 모은 CG가 없어요. 이야기에서 CG가 나온 장면을 끝까지 보면 여기에 모여요.',
  prev: '이전',
  next: '다음',
  close: '닫기',
  covered: '가려 둠',
  coverNote: '공공장소 가리기를 켜 두었어요. 메뉴 › 설정에서 끌 수 있어요.',
  stage: '배경으로',
  unstage: '배경 해제',
  stageMark: '배경',
  staged: '로비와 케어 방의 배경으로 정했어요',
  unstaged: '로비와 케어 방을 원래 배경으로 돌렸어요',
} as const;
/** Draw order: the cards, the page bar, the header, the viewer over all. */
const DEPTH = { grid: 1, header: 6, viewer: 20 } as const;

/** The key of `key`'s small copy. */
const copyOf = (key: string): string => `${key}~album`;

/** True for a touch or the mouse's main button: the other buttons (and their stale press points) are not taps or swipes. */
const primary = (p: Phaser.Input.Pointer): boolean => !(p.event instanceof MouseEvent) || p.event.button === 0;
/** How far `p` is now from `from` (game px, as Phaser's own press points). */
const moved = (p: Phaser.Input.Pointer, from: { x: number; y: number }): { dx: number; dy: number; d: number } => {
  const dx = p.x - from.x, dy = p.y - from.y;
  return { dx, dy, d: Math.hypot(dx, dy) };
};

/** What a card's picture area shows ('covered': 공공장소 가리기 is on). */
type Face = 'copy' | 'missing' | 'loading' | 'covered';

/** One visit of the album: open until it is left, and the whole CGs it made textures (the ones it may let go). */
type Visit = { open: boolean; owned: Set<string> };

/** What the viewer shows now. */
type Viewer = {
  root: Phaser.GameObjects.Container;
  /** The dark under the picture, over the whole view. */
  dark: Phaser.GameObjects.Rectangle;
  chrome: Phaser.GameObjects.Container;
  picture: Phaser.GameObjects.Image | null;
  note: Phaser.GameObjects.Text;
  title: Phaser.GameObjects.Text;
  counter: Phaser.GameObjects.Text;
  close: Button;
  /** 배경으로, or 배경 해제 on the CG that is the backdrop; it takes taps once the CG is shown. */
  stage: Button;
  prev: Button;
  next: Button;
  at: number;
  chromeOn: boolean;
  /** Where a press that began on the view (not on a bar's button) went down, until it is let go. */
  from: { x: number; y: number } | null;
  /** Takes the viewer's scene-wide pointer and resize listeners off. */
  offInput: () => void;
  /** The backdrop pick (Settings.stageCg) as the viewer opened: the page's "배경" mark is drawn again on close when it changed. */
  stageAtOpen: string | null;
};

/** The memory album. */
export class AlbumScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private entries: AlbumEntry[] = [];
  private page = 0;
  private grid!: Phaser.GameObjects.Container;
  /** The cards of the page shown, by CG key: where each is, its picture area and what that shows. */
  private cards = new Map<string, { rect: Rect; face: Phaser.GameObjects.Container; shows: Face; mark: Phaser.GameObjects.GameObject | null }>();
  private pagePrev: Button | null = null;
  private pageNext: Button | null = null;
  private pageLabel: Phaser.GameObjects.Text | null = null;
  private back!: Button;
  private menu!: Button;
  private gameMenu: GameMenu | null = null;
  private viewer: Viewer | null = null;
  /** This visit; a new one each time the album opens. */
  private visit: Visit = { open: false, owned: new Set() };
  /** CGs whose picture did not come this visit: their cards say so, and they are not read again. */
  private failed = new Set<string>();
  /** The whole CG being read now (one at a time), or null. */
  private reading: string | null = null;

  constructor() { super('Album'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    screenMusic(this, 'album');
    this.ready = false;
    this.leaving = false;
    this.page = 0;
    this.cards = new Map();
    this.pagePrev = this.pageNext = null;
    this.pageLabel = null;
    this.gameMenu = null;
    this.viewer = null;
    this.failed = new Set();
    this.reading = null;
    const visit: Visit = this.visit = { open: true, owned: new Set() };
    this.input.enabled = true;
    this.entries = albumEntries(ctx.pack, ctx.progress.seenScenes, key => ctx.storyArt.keys.includes(key));
    this.events.once('shutdown', () => {
      visit.open = false;
      this.viewer?.offInput();
      this.viewer = null;
      for (const key of [...visit.owned, ...this.entries.map(e => copyOf(e.key))]) if (this.textures.exists(key)) this.textures.remove(key);
      visit.owned.clear();
    });
    centerCamera(this);
    addVeiledStage(this, t, this.textures.exists('bg_gallery') ? 'gallery' : 'dorm', 0.68);
    this.grid = this.add.container(0, 0).setDepth(DEPTH.grid);

    // Top band (§3.1): back plate, title, "모은 CG n", menu plate.
    this.back = new Button(this, BACK.x, BACK.y, { label: '뒤로', variant: 'plate', icon: 'back', theme: t, onTap: () => this.leave() })
      .setName('back').setDepth(DEPTH.header);
    addText(this, t, 'subheading', ALBUM_TEXT.title, col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy).setDepth(DEPTH.header);
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu').setDepth(DEPTH.header);
    const n = addText(this, t, 'numberStat', String(this.entries.length), col.text).setOrigin(1, 0.5)
      .setPosition(m.x - sp[6], TITLE.cy).setDepth(DEPTH.header);
    addText(this, t, 'caption', ALBUM_TEXT.count, col.textDim).setOrigin(1, 0.5).setPosition(n.x - n.width - sp[3], TITLE.cy).setDepth(DEPTH.header);

    this.drawPage(true);
    wipeIn(this, t, () => { this.ready = true; this.publish(); });
  }

  // --- pages ---------------------------------------------------------------------------------

  /** Draws page `this.page` again (dealt in when `deal`), and starts its cards' small copies. */
  private drawPage(deal: boolean): void {
    const t = this.theme, col = t.colors, sp = t.space;
    this.grid.removeAll(true);
    this.cards.clear();
    for (const b of [this.pagePrev, this.pageNext]) b?.destroy();
    this.pageLabel?.destroy();
    this.pagePrev = this.pageNext = null;
    this.pageLabel = null;
    const { page, pages, items } = albumPage(this.entries, this.page, ALBUM_PAGE);
    this.page = page;
    if (items.length === 0) {
      const line = addText(this, t, 'body', '', col.textDim).setOrigin(0.5, 0).setPosition(SAFE.x + SAFE.w / 2, GRID.y + sp[9]);
      fitText(line, ALBUM_TEXT.empty, { w: 1200, h: 160 }, 1, { breakWords: true });
      this.grid.add(line);
    }
    items.forEach((e, i) => {
      const x = GRID.x + (i % GRID.cols) * GRID.pitchX, y = GRID.y + Math.floor(i / GRID.cols) * GRID.pitchY;
      const card = this.makeCard(e, x, y);
      if (deal) {
        card.setAlpha(0).setY(y + sp[5]);
        this.tweens.add({ targets: card, alpha: 1, y, duration: t.motion.cardDeal.ms, ease: t.motion.cardDeal.ease, delay: i * t.motion.stagger.ms });
      }
    });
    if (pages > 1) {
      const cx = SAFE.x + SAFE.w / 2, h = t.sizes.secondaryH;
      this.pagePrev = new Button(this, cx - PAGER.gap / 2 - PAGER.w, PAGER.y, {
        label: ALBUM_TEXT.prev, variant: 'secondary', width: PAGER.w, height: h, theme: t, disabled: page === 0, onTap: () => this.turn(-1),
      }).setName('page-prev').setDepth(DEPTH.header);
      this.pageNext = new Button(this, cx + PAGER.gap / 2, PAGER.y, {
        label: ALBUM_TEXT.next, variant: 'secondary', width: PAGER.w, height: h, theme: t, disabled: page === pages - 1, onTap: () => this.turn(1),
      }).setName('page-next').setDepth(DEPTH.header);
      this.pageLabel = addText(this, t, 'numberStat', `${page + 1} / ${pages}`, col.text).setOrigin(0.5).setPosition(cx, PAGER.y + h / 2).setDepth(DEPTH.header);
    }
    this.pump();
    this.publish();
  }

  /**
   * One page on (`step` 1) or back (-1); false when it does not turn (the viewer or the menu up or
   * sliding out, leaving, no page that way): nothing happens, and 이전 / 다음 sound no tap.
   */
  private turn(step: number): boolean {
    if (this.viewer || this.gameMenu || this.leaving) return false;
    const { pages } = albumPage(this.entries, this.page, ALBUM_PAGE);
    const to = Math.max(0, Math.min(pages - 1, this.page + step));
    if (to === this.page) return false;
    this.page = to;
    this.drawPage(false);
    return true;
  }

  /** A card: its picture area (the small copy, or what waits for it) and the title row; a tap opens the viewer. */
  private makeCard(e: AlbumEntry, x: number, y: number): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space;
    const card = this.add.container(x, y);
    this.grid.add(card);
    const g = this.add.graphics().fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.3))).fillRect(0, 0, CARD.w, CARD.h);
    card.add(g);
    const face = this.add.container(0, 0);
    card.add(face);
    const nameY = CARD.thumbH + (CARD.h - CARD.thumbH) / 2;
    const count = e.of > 1 ? addText(this, t, 'numberSmall', `${e.nth} / ${e.of}`, col.textDim).setOrigin(1, 0.5).setPosition(CARD.w - sp[4], nameY) : null;
    const title = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(sp[4], nameY);
    fitText(title, e.title, { w: (count ? count.x - count.width - sp[4] : CARD.w - sp[4]) - sp[4], h: CARD.h - CARD.thumbH }, 1);
    card.add(count ? [title, count] : [title]);
    // A tap: pressed on the card and let go there without a drag (a press that slid off 다음 or another card is not one).
    // One the screen takes (the note under 공공장소 가리기, the viewer opening) sounds the button tap.
    const hit = this.add.zone(0, 0, CARD.w, CARD.h).setOrigin(0).setInteractive({ useHandCursor: true });
    let from: { x: number; y: number } | null = null;
    hit.on('pointerdown', (p: Phaser.Input.Pointer) => { from = primary(p) ? { x: p.x, y: p.y } : null; })
      .on('pointerout', () => { from = null; });
    hit.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (!primary(p)) return;
      const at = from;
      from = null;
      if (!at || moved(p, at).d > sp[4]) return;
      if (this.covered()) {
        this.say(ALBUM_TEXT.coverNote);
        soundCue(this, 'ui.tap');
      } else if (this.openViewer(this.entries.indexOf(e))) soundCue(this, 'ui.tap');
    });
    card.add(hit);
    // The CG the rooms stand on (Settings.stageCg) says so on its picture's corner.
    const mark = getCtx(this).settings.stageCg === e.key ? addPill(this, t, sp[5], sp[5], ALBUM_TEXT.stageMark, col.text, 'line') : null;
    if (mark) card.add(mark);
    this.cards.set(e.key, { rect: { x, y, w: CARD.w, h: CARD.h }, face, shows: 'loading', mark });
    this.paintFace(e.key);
    return card;
  }

  /**
   * Fills card `key`'s picture area: "가려 둠" under 공공장소 가리기, its small copy, "그림 없음" when its
   * picture did not come, else "불러오는 중".
   */
  private paintFace(key: string): void {
    const card = this.cards.get(key);
    if (!card) return;
    const t = this.theme, col = t.colors, sp = t.space;
    card.face.removeAll(true);
    if (!this.covered() && this.textures.exists(copyOf(key))) {
      card.face.add(this.add.image(0, 0, copyOf(key)).setOrigin(0).setScale(1 / ALBUM_TEXELS));
      card.shows = 'copy';
      return;
    }
    const g = this.add.graphics().fillStyle(hexToInt(col.panel)).fillRect(0, 0, CARD.w, CARD.thumbH);
    drawHatch(g, t, { x: 0, y: 0, w: CARD.w, h: CARD.thumbH }, sp[3] + sp[1] / 2);
    card.shows = this.covered() ? 'covered' : this.failed.has(key) ? 'missing' : 'loading';
    const word = card.shows === 'covered' ? ALBUM_TEXT.covered : card.shows === 'missing' ? ALBUM_TEXT.missing : ALBUM_TEXT.loading;
    card.face.add([g, addText(this, t, 'caption', word, col.textDim).setOrigin(0.5).setPosition(CARD.w / 2, CARD.thumbH / 2)]);
  }

  /**
   * Starts the next whole-CG read when none is running: the viewer's CG when it waits for it, else
   * the next card of the page without its small copy. One at a time, so the phone holds the CG shown
   * and the one being read, never more (a read given up after both waits is dropped as it ends, see
   * loadWhole and readWhole); a CG that is already a texture is painted at once.
   */
  private pump(): void {
    const visit = this.visit;
    if (!visit.open || this.reading !== null) return;
    // Under 공공장소 가리기 nothing is read or painted (the cards say "가려 둠"); see readWhole for a read under way.
    if (this.covered()) { this.publish(); return; }
    for (const key of this.cards.keys()) {
      if (!this.textures.exists(copyOf(key)) && this.textures.exists(key)) { this.paintCopy(key); this.release(key); }
    }
    const key = this.nextRead();
    if (key === null) { this.publish(); return; }
    this.reading = key;
    this.publish();
    void this.readWhole(key, visit).then(() => {
      if (!visit.open) return;
      this.reading = null;
      this.landed(key);
      this.pump();
    });
  }

  /** The CG to read next (see pump), or null when nothing waits for one. */
  private nextRead(): string | null {
    const vw = this.viewer, shown = vw ? this.entries[vw.at]?.key : undefined;
    const due = (key: string): boolean => !this.textures.exists(key) && !this.failed.has(key);
    if (shown !== undefined && due(shown)) return shown;
    for (const key of this.cards.keys()) if (!this.textures.exists(copyOf(key)) && due(key)) return key;
    return null;
  }

  /** After CG `key`'s read: its small copy, the viewer when it shows it, its card when it did not come; then it is let go. */
  private landed(key: string): void {
    const vw = this.viewer, shown = vw !== null && this.entries[vw.at]?.key === key;
    if (this.textures.exists(key)) {
      this.paintCopy(key);
      if (shown && vw.picture === null) this.place(key);
    } else if (this.covered()) {
      this.paintFace(key); // cut short by 공공장소 가리기: read again once it is off
    } else {
      this.failed.add(key);
      this.paintFace(key);
      if (shown) vw.note.setText(ALBUM_TEXT.failed).setVisible(true);
    }
    this.release(key);
    this.publish();
  }

  /** Paints CG `key`'s small copy from its whole texture (once), and its card when it is on the page. */
  private paintCopy(key: string): void {
    if (!this.textures.exists(copyOf(key))) {
      const pic = pictureOf(this, key);
      try {
        if (!pic || pic.w <= 0 || pic.h <= 0) throw new Error('no picture');
        bake(this, copyOf(key), CARD.w, CARD.thumbH, c => {
          const cr = coverCrop(pic.w, pic.h, { w: CARD.w, h: CARD.thumbH }, THUMB_FOCUS);
          c.drawImage(pic.src, cr.x, cr.y, cr.w, cr.h, 0, 0, CARD.w, CARD.thumbH);
        }, ALBUM_TEXELS);
      } catch (e: unknown) {
        console.warn(`album: no small copy of '${key}':`, e);
        this.failed.add(key);
      }
    }
    this.paintFace(key);
  }

  /**
   * Reads CG `key` from ctx.storyArt into a texture, with the story's two waits (config
   * storyArtTimeoutMs and storyArtRetryMs; the address's ?artWait=<ms> replaces both). Never rejects;
   * a CG that did not come is in `failed`. Nothing is read or made a texture once `visit` has ended
   * or 공공장소 가리기 is on (a read cut short by it is not a failure: it is read again once 가리기 is
   * off), and every address read is let go (URL.revokeObjectURL) whether or not its picture is used.
   */
  private async readWhole(key: string, visit: Visit): Promise<void> {
    const { storyArt, tuning } = getCtx(this);
    const artWait = Number(params.get('artWait')) || 0;
    const warn = (...args: unknown[]): void => console.warn(...args);
    let waiting = true;
    const wanted = (): boolean => waiting && visit.open && !this.covered();
    try {
      const result = await loadStoryArt({
        keys: [key], clock: wallClock, warn,
        timeoutMs: artWait > 0 ? artWait : tuning.storyArtTimeoutMs,
        retryMs: artWait > 0 ? artWait : tuning.storyArtRetryMs,
        has: k => this.textures.exists(k),
        read: async some => {
          // The test seam for a slow device (src/env.d.ts); players have none.
          await window.__funchArtDelay?.(some);
          if (!wanted()) return {};
          const urls = await storyArt.read(some), keep: Record<string, string> = {};
          for (const [k, url] of Object.entries(urls)) {
            if (wanted() && !this.textures.exists(k)) keep[k] = url;
            else URL.revokeObjectURL(url); // too late, or already in
          }
          return keep;
        },
        load: (files, waitMs) => this.loadWhole(files, waitMs, wanted, visit),
        drop: url => URL.revokeObjectURL(url),
      });
      if (visit.open && !this.covered()) for (const k of result.missing) this.failed.add(k);
    } catch (e: unknown) {
      console.warn('album: the wait for its pictures stopped:', e);
      if (visit.open && !this.covered()) this.failed.add(key);
    } finally {
      waiting = false;
    }
  }

  /**
   * Makes `files` (key to address) textures, waited on at most `waitMs`. Not on the scene's loader:
   * a picture that comes once `wanted` says no (the visit ended) is dropped rather than made a texture
   * nobody lets go, and one still decoding when the wait runs out is stopped there. Each address is
   * let go once its picture is in, has failed or was given up.
   */
  private loadWhole(files: Record<string, string>, waitMs: number, wanted: () => boolean, visit: Visit): Promise<ArtLoadResult> {
    const keys = Object.keys(files);
    if (keys.length === 0) return Promise.resolve({ loaded: [], failed: [], timedOut: false });
    return new Promise(resolve => {
      const loaded: string[] = [], failed: string[] = [];
      /** The pictures still decoding, by key. */
      const decoding = new Map<string, HTMLImageElement>();
      let left = keys.length, over = false;
      const finish = (timedOut: boolean): void => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        // Given up: stop each picture still decoding and let its bytes go, so the next read never runs beside it.
        for (const [key, img] of decoding) {
          img.onload = img.onerror = null;
          img.src = '';
          URL.revokeObjectURL(files[key]);
        }
        decoding.clear();
        resolve({ loaded: [...loaded], failed: [...failed], timedOut });
      };
      const timer = setTimeout(() => finish(true), waitMs);
      for (const key of keys) {
        const img = new Image();
        decoding.set(key, img);
        const end = (ok: boolean): void => {
          decoding.delete(key);
          img.onload = img.onerror = null;
          if (!ok) {
            failed.push(key);
            console.warn(`album: '${key}' did not become a picture`);
          } else if (!over && wanted() && !this.textures.exists(key) && this.textures.addImage(key, img)) {
            visit.owned.add(key);
            loaded.push(key);
          }
          URL.revokeObjectURL(files[key]);
          if (--left === 0) finish(false);
        };
        img.onload = () => end(true);
        img.onerror = () => end(false);
        img.src = files[key];
      }
    });
  }

  /** Lets whole CG `key` go when this visit made it a texture and neither the viewer nor the reader holds it. */
  private release(key: string): void {
    const vw = this.viewer, shown = vw !== null && this.entries[vw.at]?.key === key;
    if (!this.visit.owned.has(key) || this.reading === key || shown) return;
    this.visit.owned.delete(key);
    if (this.textures.exists(key)) this.textures.remove(key);
  }

  // --- viewer --------------------------------------------------------------------------------

  /** Shows CG `at` of the album whole, over the dark; false when it cannot open now (nothing happens). */
  private openViewer(at: number): boolean {
    if (this.viewer || this.gameMenu || this.leaving || !this.ready || this.covered() || at < 0 || at >= this.entries.length) return false;
    const t = this.theme, col = t.colors, sp = t.space, v = viewArea(this);
    const root = this.add.container(0, 0).setDepth(DEPTH.viewer);
    const dark = this.add.rectangle(v.x, v.y, v.w, v.h, hexToInt(col.ink)).setOrigin(0);
    // The whole view takes the presses under the bars' buttons: a tap shows or hides the bars, a swipe turns the CG.
    const pad = this.add.zone(v.x, v.y, v.w, v.h).setOrigin(0).setInteractive();
    const note = addText(this, t, 'body', '', col.textDim).setOrigin(0.5).setPosition(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h / 2);
    root.add([dark, pad, note]);

    const chrome = this.add.container(0, 0);
    // The bars' shade, under the rows of the controls (which keep to the safe area), across the view.
    const shade = this.add.graphics();
    const paintShade = (a: Rect): void => {
      shade.clear().fillStyle(hexToInt(col.ink), 0.6)
        .fillRect(a.x, SAFE.y, a.w, VIEWER.bar).fillRect(a.x, SAFE.y + SAFE.h - VIEWER.bar, a.w, VIEWER.bar);
    };
    paintShade(v);
    const title = addText(this, t, 'labelSmall', '', col.text).setOrigin(0, 0.5).setPosition(SAFE.x + GRID.x, SAFE.y + VIEWER.bar / 2);
    const counter = addText(this, t, 'numberStat', '', col.text).setOrigin(0.5).setPosition(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h - VIEWER.bar / 2);
    const h = t.sizes.secondaryH, low = SAFE.y + SAFE.h - VIEWER.bar / 2 - h / 2;
    const close = new Button(this, SAFE.x + SAFE.w - GRID.x - PAGER.w, SAFE.y + VIEWER.bar / 2 - h / 2, {
      label: ALBUM_TEXT.close, variant: 'secondary', width: PAGER.w, height: h, theme: t, onTap: () => this.closeViewer(),
    }).setName('viewer-close');
    const stage = new Button(this, close.x - sp[4] - PAGER.w, close.y, {
      label: ALBUM_TEXT.stage, variant: 'secondary', width: PAGER.w, height: h, theme: t, disabled: true, onTap: () => this.pickStage(),
    }).setName('viewer-stage');
    const prev = new Button(this, SAFE.x + GRID.x, low, {
      label: ALBUM_TEXT.prev, variant: 'secondary', width: PAGER.w, height: h, theme: t, onTap: () => this.step(-1),
    }).setName('viewer-prev');
    const next = new Button(this, SAFE.x + SAFE.w - GRID.x - PAGER.w, low, {
      label: ALBUM_TEXT.next, variant: 'secondary', width: PAGER.w, height: h, theme: t, onTap: () => this.step(1),
    }).setName('viewer-next');
    chrome.add([shade, title, counter, stage, close, prev, next]);
    root.add(chrome);
    const vw: Viewer = { root, dark, chrome, picture: null, note, title, counter, close, stage, prev, next, at, chromeOn: true, from: null, offInput: () => {}, stageAtOpen: getCtx(this).settings.stageCg ?? null };
    pad.on('pointerup', (p: Phaser.Input.Pointer) => { if (vw.from && primary(p) && moved(p, vw.from).d <= sp[4]) this.toggleChrome(); });
    // The swipe is read on the scene, so one that ends on 이전, 다음 or 닫기 (on top of the view) still turns.
    const down = (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]): void => {
      if (primary(p)) vw.from = over.includes(pad) ? { x: p.x, y: p.y } : null;
    };
    const up = (p: Phaser.Input.Pointer): void => {
      if (!vw.from || !primary(p)) return;
      const { dx, dy } = moved(p, vw.from);
      vw.from = null;
      if (Math.abs(dx) >= VIEWER.swipe && Math.abs(dx) > Math.abs(dy)) this.step(dx < 0 ? 1 : -1);
    };
    const outside = (): void => { vw.from = null; };
    this.input.on('pointerdown', down).on('pointerup', up).on('pointerupoutside', outside);
    // A new window size (a phone turned, split screen, a resized browser): the dark, the pad, the shade and the picture follow the view.
    const fit = (): void => {
      const a = viewArea(this);
      dark.setPosition(a.x, a.y).setSize(a.w, a.h);
      pad.setPosition(a.x, a.y).setSize(a.w, a.h);
      paintShade(a);
      if (vw.picture) this.place(vw.picture.texture.key);
      this.publish();
    };
    this.scale.on('resize', fit);
    vw.offInput = () => {
      this.input.off('pointerdown', down).off('pointerup', up).off('pointerupoutside', outside);
      this.scale.off('resize', fit);
    };
    this.viewer = vw;
    closeOnBack(root, () => this.closeViewer());
    this.show(at);
    return true;
  }

  /** Shows album CG `at` in the open viewer: at once when it is a texture, else once read (landed). */
  private show(at: number): void {
    const vw = this.viewer;
    if (!vw) return;
    const before = this.entries[vw.at]?.key;
    vw.at = at;
    const e = this.entries[at];
    vw.picture?.destroy();
    vw.picture = null;
    if (before !== undefined && before !== e.key) this.release(before);
    fitText(vw.title, e.of > 1 ? `${e.title} · ${e.nth} / ${e.of}` : e.title, { w: vw.stage.x - SAFE.x - GRID.x - this.theme.space[6], h: VIEWER.bar }, 1);
    vw.counter.setText(`${at + 1} / ${this.entries.length}`);
    vw.prev.setDisabled(at === 0);
    vw.next.setDisabled(at === this.entries.length - 1);
    this.paintStageButton();
    if (this.textures.exists(e.key)) this.place(e.key);
    else if (this.failed.has(e.key)) vw.note.setText(ALBUM_TEXT.failed).setVisible(true);
    else {
      // Read next (pump): at once, or as soon as the read running now has ended.
      vw.note.setText(ALBUM_TEXT.loading).setVisible(true);
      this.pump();
    }
    this.publish();
  }

  /** Puts whole CG `key` in the viewer, as large as the view takes it whole, under the bars. */
  private place(key: string): void {
    const vw = this.viewer;
    if (!vw) return;
    const v = viewArea(this), frame = this.textures.get(key).getSourceImage() as { width: number; height: number };
    const r = containRect(frame.width, frame.height, v);
    vw.picture?.destroy();
    vw.picture = this.add.image(r.x, r.y, key).setOrigin(0).setDisplaySize(r.w, r.h);
    vw.root.addAt(vw.picture, 2); // over the dark and the tap pad, under the note and the bars
    vw.note.setVisible(false);
    this.paintStageButton();
  }

  /** The viewer's 배경으로 / 배경 해제 for the CG it is on: it takes taps once that CG is shown. */
  private paintStageButton(): void {
    const vw = this.viewer;
    if (!vw) return;
    const key = this.entries[vw.at]?.key;
    vw.stage.setLabel(key !== undefined && getCtx(this).settings.stageCg === key ? ALBUM_TEXT.unstage : ALBUM_TEXT.stage);
    vw.stage.setDisabled(vw.picture === null);
  }

  /**
   * 배경으로: the CG shown becomes the lobby's and care room's backdrop, its copy drawn from it now
   * (stageBackdrop.ts); on the CG that is the backdrop, 배경 해제 puts the rooms back on their place
   * and lets the copy go (no room is up to show it). False when there is no CG shown to pick, or the
   * album is leaving (nothing happens, no tap sound).
   */
  private pickStage(): boolean {
    const vw = this.viewer;
    if (!vw || vw.picture === null || this.leaving) return false;
    const key = this.entries[vw.at]?.key;
    if (key === undefined) return false;
    const ctx = getCtx(this), was = ctx.settings.stageCg === key;
    const next = { ...ctx.settings };
    if (was) delete next.stageCg;
    else next.stageCg = key;
    commitSettings(this, next);
    if (was) {
      if (this.textures.exists(STAGE_COPY)) this.textures.remove(STAGE_COPY);
    } else if (!bakeStageCopy(this.textures, key, this.textures.get(key).getSourceImage() as HTMLImageElement)) {
      console.warn(`album: no backdrop copy of '${key}' yet; the rooms read it as they open`);
    }
    this.paintStageButton();
    this.say(was ? ALBUM_TEXT.unstaged : ALBUM_TEXT.staged);
    this.publish();
    return true;
  }

  /** A short note over everything (a toast); the checks see it go, too. */
  private say(text: string): void {
    const box = showToast(this, this.theme, [{ text }], getCtx(this).tuning.eventToastMs);
    box.once(Phaser.GameObjects.Events.DESTROY, () => { if (this.sys.settings.status === Phaser.Scenes.RUNNING) this.publish(); });
    this.publish();
  }

  /** True while 공공장소 가리기 is on (메뉴 › 설정): no CG shows (spec 2026-12-28-cg-viewing-design §4). */
  private covered(): boolean {
    return getCtx(this).settings.cover === 'on';
  }

  /**
   * The viewer one CG on (`by` 1) or back (-1) through the whole album; false when it does not move
   * (no viewer, no CG that way): nothing happens, and 이전 / 다음 sound no tap.
   */
  private step(by: number): boolean {
    const vw = this.viewer;
    if (!vw) return false;
    const to = vw.at + by;
    if (to < 0 || to >= this.entries.length) return false;
    this.show(to);
    return true;
  }

  /** Hides the viewer's bars, or shows them again. */
  private toggleChrome(): void {
    const vw = this.viewer;
    if (!vw) return;
    vw.chromeOn = !vw.chromeOn;
    vw.chrome.setVisible(vw.chromeOn);
    this.publish();
  }

  /** Closes the viewer and shows the page of the CG it ended on; false with no viewer up (nothing happens, no tap sound). */
  private closeViewer(): boolean {
    const vw = this.viewer;
    if (!vw) return false;
    const key = this.entries[vw.at]?.key;
    this.viewer = null;
    vw.offInput();
    vw.root.destroy();
    if (key !== undefined) this.release(key);
    const page = Math.floor(vw.at / ALBUM_PAGE), restaged = (getCtx(this).settings.stageCg ?? null) !== vw.stageAtOpen;
    if (page !== this.page || restaged) { this.page = page; this.drawPage(false); } else this.publish();
    return true;
  }

  // --- menu and leaving ----------------------------------------------------------------------

  /**
   * The menu popup; false when it does not open (the menu up or sliding out, the viewer up, leaving):
   * nothing happens, and the 메뉴 plate sounds no tap.
   */
  private openMenu(): boolean {
    if (this.gameMenu || this.viewer || this.leaving) return false;
    this.gameMenu = new GameMenu(this, this.theme, {
      // 공공장소 가리기 on or off: the page's faces again (and its copies read again once it is off).
      onSettings: () => this.drawPage(false),
      onChange: () => this.publish(),
      onClose: () => { this.gameMenu = null; this.publish(); },
    });
    this.publish();
    return true;
  }

  /** Back to 회상; false when the album is leaving already (nothing happens, no tap sound). */
  private leave(): boolean {
    if (this.leaving) return false;
    this.leaving = true;
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, 'Gallery');
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    const vw = this.viewer;
    const { pages } = albumPage(this.entries, this.page, ALBUM_PAGE);
    publishState(this, 'album', {
      ready: this.ready && !this.leaving,
      entries: this.entries.map(e => ({ ...e })),
      page: this.page,
      pages,
      // Each card of the page shown: where it is and what its picture area shows.
      cards: Object.fromEntries([...this.cards].map(([key, c]) => [key, { rect: c.rect, face: c.shows, stage: c.mark?.active === true }])),
      // A read is running, or a card of the page still waits for its copy (none does under 공공장소 가리기).
      painting: this.reading !== null || (!this.covered() && [...this.cards.keys()].some(k => !this.textures.exists(copyOf(k)) && !this.failed.has(k))),
      covered: this.covered(),
      stageCg: getCtx(this).settings.stageCg ?? null,
      toast: toastLines(this),
      reading: this.reading,
      // Every album CG that is a whole texture now (asked of the texture manager): the viewer's and the one being read, no more.
      whole: this.entries.map(e => e.key).filter(k => this.textures.exists(k)),
      viewer: vw ? {
        at: vw.at,
        key: this.entries[vw.at]?.key ?? null,
        shown: vw.picture !== null,
        // The pictures in the viewer (one at most), and the dark under them.
        pictures: vw.root.list.filter(o => o instanceof Phaser.GameObjects.Image).length,
        area: { x: vw.dark.x, y: vw.dark.y, w: vw.dark.width, h: vw.dark.height },
        picture: vw.picture ? { x: vw.picture.x, y: vw.picture.y, w: vw.picture.displayWidth, h: vw.picture.displayHeight } : null,
        note: vw.note.visible ? vw.note.text : null,
        chrome: vw.chromeOn,
        title: vw.title.text,
        counter: vw.counter.text,
        close: { rect: vw.close.bounds(), enabled: !vw.close.disabled },
        stage: { rect: vw.stage.bounds(), enabled: !vw.stage.disabled, label: vw.stage.labelText },
        prev: { rect: vw.prev.bounds(), enabled: !vw.prev.disabled },
        next: { rect: vw.next.bounds(), enabled: !vw.next.disabled },
      } : null,
      targets: {
        back: this.back.bounds(),
        menu: { rect: this.menu.bounds(), enabled: !this.menu.disabled },
        prev: this.pagePrev ? { rect: this.pagePrev.bounds(), enabled: !this.pagePrev.disabled } : null,
        next: this.pageNext ? { rect: this.pageNext.bounds(), enabled: !this.pageNext.disabled } : null,
      },
      modal: this.gameMenu ? 'menu' : null,
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
