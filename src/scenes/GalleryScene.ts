import { openRoster, rosterOpen } from './RosterPicker';
// Gallery — 회상 (docs/ui/ui-direction.md §3.12, R11). Every adult scene (결속 장면), grouped by character
// (filter tabs: 전체 + each character), as 408x300 cards in a four-column grid in one of three
// states: seen (thumbnail + gold check: replay), unlocked but unseen (NEW tag, gold frame that
// flashes once, "미열람": play), locked (hatched face, lock, "LOCKED · 조건 N" and up to two
// condition lines — missing ones with a blood dot, met ones with a verdigris dot, numbers with a
// bar — and a tap opens the full list). Playing goes to Story with { sceneId, from: 'Gallery' },
// which comes back here when the scene ends (a build without Story says "재생 준비 중"). The grid
// scrolls (drag or wheel) when a pack has more rows than fit; the band under y 1040 shows the next
// row is there. A card takes taps only where it shows (not under the header or the bottom band),
// and nothing scrolls while the condition popup is open. The top band holds the back plate, the title, 앨범 (the memory
// album of the CGs seen, AlbumScene, which comes back here), the wallet and the menu plate
// (GameMenu: settings and help; a change of 잠긴 장면 예고 or 공공장소 가리기 there draws the cards again
// at once, on the same tab and scroll). Under 공공장소 가리기 (spec 2026-12-28-cg-viewing-design §4) no
// scene thumbnail shows: an open card shows his bust, a locked card is the plain one. While that setting is on (the default, 통합 할 일 5) a locked card teases
// its scene: its picture area shows a soft, darkened copy (ui/softArt.ts) of the scene's thumbnail,
// else of the character's face, else keeps the hatch; under the count line the script's one-line
// teaser (pack.scriptTeasers) in quotes, on at most two lines; then only the first condition when a
// teaser takes the room. Off, the locked card is the plain one. Only members who have joined (the
// roster) get a tab and cards, so the gallery spoils no one before he arrives; an open card shows his bust where the scene's
// thumbnail will go (spec 2026-12-21-lobby-care-overheat §3). Season scenes (spec 2026-12-23 D9;
// those only events lead to, chained ones included, core/events.ts seasonContent): one the player
// has not seen is left out while its event is not open (core/eventViews.ts galleryVisible), and one
// whose event is open or in its reward days carries "기간 한정" after its title (core/eventViews.ts
// limitedScenes), as of ctx.clock.now() when the gallery opens.
// 이벤트 장면 (통합 할 일 8, spec 2026-12-26-hunt-episodes-fixed-sortie §4; core/episodes.ts
// episodeEntries, those whose companion and whole cast have joined: castJoined): after a tab's 결속 cards, when the
// tab has any, a header row "이벤트" with "본 이벤트 n / m" on the right, then the episode cards in the
// same grid. 전체 lists every 결속 card, then every episode; a member's tab his 결속 cards, then his
// episodes; the 이벤트 tab (shown when some episode is of no one, always among the tabs: before the
// 전체 명단 button when the members fill the row) only the episodes of no one. A seen episode card
// plays like a seen 결속 card and names its kind (이야기, 장소, 습격 이벤트) on its picture; a locked
// one is hatched with "아직 못 본 이벤트", where it is met (the hunt it follows) and its next
// condition, and a tap lists them all (a popup under the episode's title, with no eyebrow). One the
// save has seen whose replay waits (a stand-in, core/standIn.ts) is locked too, headed "잠긴 이벤트"
// with what it waits for, and counts as seen in "본 이벤트 n / m" (seenScenes). The "n / m 해금"
// count counts 결속 장면 only, as the lobby's 회상 tile does.
// A button's tap 회상 does not take (메뉴 or 앨범 with a popup up or sliding out, the tab shown, while
// leaving) does nothing and sounds no tap.
import * as Phaser from 'phaser';
import { EVENT_LIMITED_TEXT } from '../core/events';
import { galleryVisible, limitedScenes } from '../core/eventViews';
import { EPISODE_TYPE_NAMES, castJoined, episodeEntries, type EpisodeEntry } from '../core/episodes';
import { galleryEntries, onRoster, type GalleryEntry } from '../core/gallery';
import { characterName, formatCondition, type ConditionView } from '../core/labels';
import { isImplemented } from '../startup';
import { faceArt, textureResolver, type ArtPick } from '../ui/art';
import { addCoverArt } from '../ui/artImage';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { SAFE, centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { addNewTag, drawBar, drawCheck, drawHatch, drawLock } from '../ui/marks';
import { Modal } from '../ui/Modal';
import { ResourceBar } from '../ui/ResourceBar';
import { soundCue } from '../ui/soundCue';
import { canSoften, lockedArtCandidates, softCover, softTexels, type LockedArtKind } from '../ui/softArt';
import { addVeiledStage } from '../ui/stage';
import { addText, fitText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { getCtx, statsOf } from './ctx';
import { screenMusic } from './screenMusic';
import { addPill, pillWidth } from './eventLook';
import { GameMenu } from './GameMenu';
import { publishState } from './hookState';
import { setClip, uiBounds } from './uiBounds';

// §3.1 / §3.12 layout (world px).
const BACK = { x: 72, y: 16 } as const;
const TITLE = { x: 184, cy: 48 } as const;
const TABS = { x: 72, y: 120, w: 160, h: 64, pitch: 168 } as const;
const COUNT_RIGHT = 1848;
const GRID = { x: 72, y: 216, pitchX: 456, pitchY: 332, cols: 4, bottom: 1040 } as const;
const CARD = { w: 408, h: 300, thumbH: 230 } as const;
const NEW_TAG = { w: 96, h: 38 } as const;
/** The locked card's lock mark: its size and distance from the thumbnail's top-right corner. */
const LOCK = { size: 40, right: 30, top: 26 } as const;
const COND_BAR_W = 200;
/** The locked card's teaser: at most this many lines of `body`. */
const TEASER_LINES = 2;
/** The full condition list popup. */
const COND_MODAL = { x: 480, w: 960 } as const;
/** The 이벤트 header row over a tab's episode cards: its height and the gap under it to the cards. */
const EVENTS_HEAD = { h: 56, gap: 16 } as const;
/** The 앨범 plate in the top band, left of the wallet. */
const ALBUM_PLATE = { w: 200, h: 64 } as const;
/** The 이벤트 tab's filter id (episodes of no one). */
const EVENTS_TAB = 'events';
/** How many tab places the row has (the last one goes to the 전체 명단 button when they do not all fit). */
const TAB_ROOM = 8;
/**
 * The head of a locked episode card: `unseen`, one the save has not seen; `waiting`, one it has
 * seen whose replay waits for its content (a stand-in: episodes.ts gives it `locked`).
 */
const EPISODE_LOCKED = { unseen: '아직 못 본 이벤트', waiting: '잠긴 이벤트' } as const;
/** Draw order: the grid scrolls under the header and the bottom band. */
const DEPTH = { grid: 1, cover: 5, header: 6 } as const;

/** What a locked card teases with: the picture it softens (null: the hatch) and its kind, and the teaser line (null: none). */
type LockedLook = { preview: LockedArtKind; art: ArtPick | null; teaser: string | null };

/** The look of a card that teases nothing: a seen or new card, or any card with 잠긴 장면 예고 off. */
const PLAIN: LockedLook = { preview: 'none', art: null, teaser: null };

/** A card of the grid: a 결속 장면 (gallery.ts) or an 이벤트 장면 (episodes.ts). */
type CardEntry = GalleryEntry | EpisodeEntry;

/** The episode behind a card, or null for a 결속 card. */
const episodeOf = (e: CardEntry): EpisodeEntry | null => ('type' in e ? e : null);

/** The recollection gallery. */
export class GalleryScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private filter = 'all';
  private entries: GalleryEntry[] = [];
  /** The episodes whose companion and whole cast have joined, and of no one (episodes.ts episodeEntries, castJoined). */
  private episodes: EpisodeEntry[] = [];
  /** The entries tagged 기간 한정 (their event is open or in its reward days). */
  private limited = new Set<string>();
  /** Each entry's locked-card tease (PLAIN for an open card or with the setting off). */
  private looks = new Map<string, LockedLook>();
  private grid!: Phaser.GameObjects.Container;
  private cards = new Map<string, Rect>();
  /** The picture each open card of the tab shows, by scene id: its thumbnail, his bust or the placeholder (published for the checks). */
  private faces = new Map<string, string>();
  /** Where the tab's 이벤트 header row is in the grid (unscrolled), or null when the tab has no episodes. */
  private eventsHead: Rect | null = null;
  private tabs = new Map<string, Button>();
  /** Opens the whole roster when 전체, the members and 이벤트 together need more than TAB_ROOM places. */
  private picker: Button | null = null;
  private back!: Button;
  /** 앨범: the memory album of the CGs seen (AlbumScene). */
  private album!: Button;
  private menu!: Button;
  private wallet!: ResourceBar;
  private modal: Modal | null = null;
  private gameMenu: GameMenu | null = null;
  private scrollMax = 0;

  constructor() { super('Gallery'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    screenMusic(this, 'gallery');
    this.ready = false;
    this.leaving = false;
    this.filter = 'all';
    this.modal = null;
    this.gameMenu = null;
    this.cards = new Map();
    this.faces = new Map();
    this.eventsHead = null;
    this.tabs = new Map();
    this.picker = null;
    this.scrollMax = 0;
    this.input.enabled = true;
    const now = ctx.clock.now();
    this.entries = onRoster(galleryVisible(galleryEntries(ctx.pack, ctx.progress, statsOf(ctx)), ctx.pack, ctx.progress, now), ctx.progress);
    this.episodes = castJoined(onRoster(episodeEntries(ctx.pack, ctx.progress, statsOf(ctx)), ctx.progress), ctx.progress);
    const tagged = limitedScenes(ctx.pack, now);
    this.limited = new Set(this.entries.filter(e => tagged.has(e.id)).map(e => e.id));
    this.looks = new Map();
    this.lookAgain();
    centerCamera(this);
    addVeiledStage(this, t, this.textures.exists('bg_gallery') ? 'gallery' : 'dorm', 0.68);

    // The grid, and covers over it as it scrolls: the header band and the strip under y 1040, both to
    // the view edges. The checks read only what shows between them (uiBounds setClip).
    this.grid = this.add.container(0, 0).setDepth(DEPTH.grid);
    setClip(this.grid, { y: this.gridTop(), h: GRID.bottom - this.gridTop() }); // the covers hide it above and below only
    const cover = this.add.graphics().setDepth(DEPTH.cover);
    const paintCover = (): void => {
      const v = viewArea(this);
      cover.clear().fillStyle(hexToInt(col.bg));
      cover.fillRect(v.x, v.y, v.w, this.gridTop() - v.y).fillRect(v.x, GRID.bottom, v.w, v.y + v.h - GRID.bottom);
      cover.fillStyle(hexToInt(col.panelEdge)).fillRect(v.x, this.gridTop() - t.shape.edge, v.w, t.shape.edge).fillRect(v.x, GRID.bottom, v.w, t.shape.edge);
    };
    paintCover();
    this.scale.on('resize', paintCover);
    this.events.once('shutdown', () => this.scale.off('resize', paintCover));

    // Top band (§3.1): back plate, title, wallet, menu plate.
    this.back = new Button(this, BACK.x, BACK.y, { label: '뒤로', variant: 'plate', icon: 'back', theme: t, onTap: () => this.leave() })
      .setName('back').setDepth(DEPTH.header);
    addText(this, t, 'subheading', '회상', col.text).setOrigin(0, 0.5).setPosition(TITLE.x, TITLE.cy).setDepth(DEPTH.header);
    this.wallet = new ResourceBar(this, { currency: ctx.progress.currency, theme: t }).setDepth(DEPTH.header);
    // 앨범, left of the wallet: the CGs of the scenes seen (통합 할 일 9 §3).
    const res = slots(t).resource;
    this.album = new Button(this, res.x - sp[5] - ALBUM_PLATE.w, BACK.y, {
      label: '앨범', variant: 'secondary', width: ALBUM_PLATE.w, height: ALBUM_PLATE.h, theme: t,
      disabled: !isImplemented('Album'), onTap: () => this.openAlbum(),
    }).setName('album').setDepth(DEPTH.header);
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, theme: t, onTap: () => this.openMenu(),
    }).setName('menu').setDepth(DEPTH.header);

    // Filter tabs: 전체, every member who has joined and 이벤트 (episodes of no one), the selected one framed in gold.
    // When they do not all fit, the last place goes to 전체 명단 and 이벤트 keeps the place before it.
    const members = Object.keys(ctx.pack.characters).filter(id => ctx.progress.roster.includes(id));
    const events = this.episodes.some(e => e.char === null) ? [EVENTS_TAB] : [];
    const ids = ['all', ...members, ...events];
    const crowded = ids.length > TAB_ROOM;
    if (crowded) {
      // False (nothing, no tap sound) while the member list is up already.
      this.picker = new Button(this, TABS.x + (TAB_ROOM - 1) * TABS.pitch, TABS.y, {
        label: '전체 명단', variant: 'secondary', width: 240, height: TABS.h, theme: t,
        onTap: () => {
          if (rosterOpen(this)) return false;
          openRoster(this, members, this.filter, id => this.setFilter(id));
          return true;
        },
      }).setName('roster-picker').setDepth(DEPTH.header);
    }
    const shownTabs = crowded ? [...ids.slice(0, TAB_ROOM - 1 - events.length), ...events] : ids;
    shownTabs.forEach((id, i) => {
      const label = id === 'all' ? '전체' : id === EVENTS_TAB ? '이벤트' : characterName(ctx.pack, id);
      const b = new Button(this, TABS.x + i * TABS.pitch, TABS.y, {
        label, variant: 'secondary', width: TABS.w, height: TABS.h, theme: t,
        onTap: () => this.setFilter(id),
      }).setName(`tab-${id}`).setDepth(DEPTH.header);
      this.tabs.set(id, b);
    });

    // "n / m 해금" (결속 장면 only), right-aligned on the tabs' line.
    const unlocked = this.entries.filter(e => e.state !== 'locked').length;
    const cy = TABS.y + TABS.h / 2;
    const word = addText(this, t, 'caption', '해금', col.textDim).setOrigin(1, 0.5).setPosition(COUNT_RIGHT, cy).setDepth(DEPTH.header);
    const total = addText(this, t, 'numberStat', `/ ${this.entries.length}`, col.textDim).setOrigin(1, 0.5).setPosition(word.x - word.width - sp[3], cy).setDepth(DEPTH.header);
    addText(this, t, 'numberStat', String(unlocked), col.text).setOrigin(1, 0.5).setPosition(total.x - total.width - sp[2], cy).setDepth(DEPTH.header);

    this.setupScroll();
    this.setFilter('all', true);
    wipeIn(this, t);
  }

  // --- grid ----------------------------------------------------------------------------------

  /**
   * Shows the cards of one character (or all), dealing them in one after another; false when `id`
   * is the tab shown already (nothing happens, and its tab sounds no tap).
   */
  private setFilter(id: string, first = false): boolean {
    if (!first && id === this.filter) return false;
    this.filter = id;
    for (const [key, b] of this.tabs) b.setSelected(key === id);
    // The list's button names a member who has no tab of his own.
    this.picker?.setLabel(this.tabs.has(id) ? '전체 명단' : characterName(getCtx(this).pack, id)).setSelected(!this.tabs.has(id));
    this.grid.y = 0;
    this.drawCards(true);
    return true;
  }

  /**
   * The cards of the tab shown, built again: its 결속 cards, then (when it has episodes) the 이벤트
   * header row and its episode cards; dealt in one after another (`deal`), or at once where the grid
   * is scrolled now (a setting changed under the menu).
   */
  private drawCards(deal: boolean): void {
    const t = this.theme, m = t.motion, id = this.filter;
    this.grid.removeAll(true);
    this.cards.clear();
    this.faces.clear();
    this.eventsHead = null;
    this.ready = false;
    const bonds = id === EVENTS_TAB ? [] : this.entries.filter(e => id === 'all' || e.char === id);
    const eps = this.episodes.filter(e => id === 'all' || (id === EVENTS_TAB ? e.char === null : e.char === id));
    if (bonds.length === 0 && eps.length === 0) {
      this.grid.add(addText(this, t, 'body', '이 동료의 결속 장면은 아직 없습니다.', t.colors.textDim).setPosition(GRID.x, GRID.y));
    }
    // What deals in, in order: each card and the header row, at the y it comes to rest on.
    const dealt: { obj: Phaser.GameObjects.Container; y: number }[] = [];
    const place = (list: readonly CardEntry[], top: number): number => {
      list.forEach((e, i) => {
        const x = GRID.x + (i % GRID.cols) * GRID.pitchX, y = top + Math.floor(i / GRID.cols) * GRID.pitchY;
        dealt.push({ obj: this.makeCard(e, x, y), y });
        this.cards.set(e.id, { x, y, w: CARD.w, h: CARD.h });
      });
      // The bottom edge of the last row.
      return top + Math.ceil(list.length / GRID.cols) * GRID.pitchY - (GRID.pitchY - CARD.h);
    };
    let bottom = bonds.length > 0 ? place(bonds, GRID.y) : GRID.y;
    if (eps.length > 0) {
      const headY = bonds.length > 0 ? bottom + (GRID.pitchY - CARD.h) : GRID.y;
      dealt.push({ obj: this.makeEventsHead(eps, headY), y: headY });
      this.eventsHead = { x: GRID.x, y: headY, w: COUNT_RIGHT - GRID.x, h: EVENTS_HEAD.h };
      bottom = place(eps, headY + EVENTS_HEAD.h + EVENTS_HEAD.gap);
    }
    if (deal) {
      dealt.forEach(({ obj, y }, i) => {
        obj.setAlpha(0).setY(y + t.space[5]);
        this.tweens.add({
          targets: obj, alpha: 1, y, duration: m.cardDeal.ms, ease: m.cardDeal.ease, delay: i * m.stagger.ms,
          onComplete: i === dealt.length - 1 ? () => { this.ready = true; this.publish(); } : undefined,
        });
      });
    }
    this.scrollMax = Math.max(0, bottom - GRID.bottom);
    this.grid.y = Math.max(-this.scrollMax, Math.min(0, this.grid.y));
    if (dealt.length === 0 || !deal) this.ready = true;
    this.publish();
  }

  /**
   * The 이벤트 header row at grid y `y`: "이벤트" on the left, "본 이벤트 n / m" (the tab's episodes
   * the save has seen, a stand-in's too, of all its episodes) right-aligned with the grid, in the type
   * of the "n / m 해금" count, over a hairline.
   */
  private makeEventsHead(eps: readonly EpisodeEntry[], y: number): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space, cy = EVENTS_HEAD.h / 2;
    const head = this.add.container(0, y);
    this.grid.add(head);
    const g = this.add.graphics().fillStyle(hexToInt(col.panelEdge)).fillRect(GRID.x, EVENTS_HEAD.h - t.shape.edge, COUNT_RIGHT - GRID.x, t.shape.edge);
    const label = addText(this, t, 'labelSmall', '이벤트', col.text).setOrigin(0, 0.5).setPosition(GRID.x, cy);
    const seen = eps.filter(e => this.seenBefore(e.id)).length;
    const total = addText(this, t, 'numberStat', `/ ${eps.length}`, col.textDim).setOrigin(1, 0.5).setPosition(COUNT_RIGHT, cy);
    const n = addText(this, t, 'numberStat', String(seen), col.text).setOrigin(1, 0.5).setPosition(total.x - total.width - sp[2], cy);
    const word = addText(this, t, 'caption', '본 이벤트', col.textDim).setOrigin(1, 0.5).setPosition(n.x - n.width - sp[3], cy);
    head.add([g, label, word, n, total]);
    return head;
  }

  /** Works out every entry's locked-card tease again for the settings now (lockedLook). */
  private lookAgain(): void {
    for (const e of [...this.entries, ...this.episodes]) this.looks.set(e.id, this.lockedLook(e));
  }

  /**
   * How a locked card of `e` (a 결속 or an episode card) teases with 잠긴 장면 예고 on: the first picture of the scene's thumbnail
   * and the character's face whose pixels can be read (softArt.ts), and the script's teaser line.
   * PLAIN for an open card, with the setting off, or under 공공장소 가리기 (spec 2026-12-28-cg-viewing-design §4).
   */
  private lockedLook(e: CardEntry): LockedLook {
    const ctx = getCtx(this);
    if (e.state !== 'locked' || ctx.settings.lockedPreview !== 'on' || ctx.settings.cover === 'on') return PLAIN;
    const art = lockedArtCandidates(textureResolver(this.textures), e.id, e.char).find(c => canSoften(this, c.pick.key)) ?? null;
    const script = ctx.pack.scenes[e.id]?.script;
    const raw = script ? ctx.pack.scriptTeasers?.[script] : undefined;
    const teaser = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
    return { preview: art?.kind ?? 'none', art: art?.pick ?? null, teaser };
  }

  /** The settings changed under the menu: every tease worked out again, the cards drawn again on the same tab and scroll. */
  private redraw(): void {
    this.lookAgain();
    this.drawCards(false);
  }

  /**
   * One card at (x, y), its state drawn as §3.12 describes; tapping plays it or lists its conditions.
   * An episode card is seen or locked (never NEW): seen, its kind on the picture's top-left corner;
   * locked, the "아직 못 본 이벤트" face, or "잠긴 이벤트" for one seen whose replay waits.
   */
  private makeCard(e: CardEntry, x: number, y: number): Phaser.GameObjects.Container {
    const t = this.theme, col = t.colors, sp = t.space, ep = episodeOf(e);
    const card = this.add.container(x, y);
    this.grid.add(card);
    const g = this.add.graphics();
    card.add(g);
    const playable = e.state !== 'locked';
    if (playable) {
      g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.3))).fillRect(0, 0, CARD.w, CARD.thumbH);
      // His bust stands in for the scene's thumbnail until scene art exists, or while 공공장소 가리기 hides
      // it (spec 2026-12-28-cg-viewing-design §4); the placeholder label without one.
      const resolve = textureResolver(this.textures);
      const thumb = getCtx(this).settings.cover === 'on' ? null : resolve('thumb_' + e.id);
      const face = thumb ? { key: thumb, focusY: 0.38 } : e.char ? faceArt(resolve, e.char) : null;
      this.faces.set(e.id, face?.key ?? 'city_lounge');
      if (face) {
        card.add(addCoverArt(this, face, { x: 0, y: 0, w: CARD.w, h: CARD.thumbH }));
        const fade = this.add.graphics();
        fade.fillGradientStyle(hexToInt(col.bg), hexToInt(col.bg), hexToInt(col.bg), hexToInt(col.bg), 0, 0, 0.7, 0.7)
          .fillRect(0, CARD.thumbH / 2, CARD.w, CARD.thumbH / 2);
        card.add(fade);
      } else {
        card.add(addCoverArt(this, { key: 'city_lounge', focusY: 0.45 }, { x: 0, y: 0, w: CARD.w, h: CARD.thumbH }));
      }
      if (!isImplemented('Story')) {
        card.add(addText(this, t, 'caption', '재생 준비 중', col.textDim).setOrigin(1, 0).setPosition(CARD.w - sp[5], sp[5]));
      }
      // An episode names its kind on the picture, clear of the lock's and 재생 준비 중's corner.
      if (ep?.type) card.add(addPill(this, t, sp[5], sp[5], EPISODE_TYPE_NAMES[ep.type], col.text, 'line'));
    } else {
      // The tease's soft picture under everything else, or the hatch when there is none (or it cannot be painted).
      const look = this.looks.get(e.id) ?? PLAIN;
      const soft = look.art ? softCover(this, t, look.art, CARD.w, CARD.thumbH) : null;
      if (soft) card.addAt(this.add.image(0, 0, soft).setOrigin(0).setScale(1 / softTexels), 0);
      else {
        if (look.art) this.looks.set(e.id, { ...look, preview: 'none', art: null });
        g.fillStyle(hexToInt(col.panel)).fillRect(0, 0, CARD.w, CARD.thumbH);
        drawHatch(g, t, { x: 0, y: 0, w: CARD.w, h: CARD.thumbH }, sp[3] + sp[1] / 2);
      }
      drawLock(g, t, CARD.w - LOCK.right - LOCK.size, LOCK.top, LOCK.size, col.textDim);
      this.lockedFace(card, g, e, look.teaser, ep ? EPISODE_LOCKED[this.seenBefore(e.id) ? 'waiting' : 'unseen'] : null);
    }

    // Name row: title (with 기간 한정 after it for a season scene), then a check (seen) or 미열람 (new) on the right.
    const nameY = CARD.thumbH + (CARD.h - CARD.thumbH) / 2;
    const pad = e.state === 'new' ? sp[4] : 0;
    const unread = e.state === 'new' ? addText(this, t, 'caption', '미열람', col.accent).setOrigin(1, 0.5).setPosition(CARD.w - sp[4], nameY) : null;
    const end = e.state === 'seen' ? CARD.w - sp[4] - sp[6] - sp[4] : unread ? unread.x - unread.width - sp[4] : CARD.w;
    const tag = this.limited.has(e.id) ? addPill(this, t, 0, 0, EVENT_LIMITED_TEXT, col.accent, 'solid') : null;
    const title = addText(this, t, 'labelSmall', '', playable ? col.text : col.textDim).setOrigin(0, 0.5).setPosition(pad, nameY);
    fitText(title, e.title, { w: end - pad - (tag ? pillWidth(tag) + sp[3] : 0), h: CARD.h - CARD.thumbH }, 1);
    card.add(title);
    if (tag) card.add(tag.setPosition(pad + title.displayWidth + sp[3], nameY - (tag.getData('pillH') as number) / 2));
    if (e.state === 'seen') drawCheck(g, t, CARD.w - sp[4] - sp[6], nameY - sp[3], sp[6], col.gold);
    if (unread) {
      card.add(unread);
      card.add(addNewTag(this, t, { x: 0, y: 0, ...NEW_TAG }));
      // The gold frame flashes in once (rewardReveal), then stays.
      const frame = this.add.graphics().lineStyle(t.shape.edge, hexToInt(col.gold)).strokeRect(0, 0, CARD.w, CARD.h).setAlpha(0);
      card.add(frame);
      const m = t.motion.rewardReveal;
      this.tweens.add({ targets: frame, alpha: 1, duration: m.ms, ease: m.ease, delay: t.motion.cardDeal.ms });
    }

    const hit = this.add.zone(0, 0, CARD.w, CARD.h).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p.getDistance() > t.space[4]) return; // a drag scrolled the grid: not a tap
      if (p.worldY < this.gridTop() || p.worldY >= GRID.bottom) return; // the card is under a cover there
      // A tap the screen takes (the scene starts, the conditions open) sounds the button tap.
      const took = playable ? this.play(e.id) : this.openConditions(e, ep ? undefined : `LOCKED · 조건 ${e.conditions.length}`);
      if (took) soundCue(this, 'ui.tap');
    });
    card.add(hit);
    return card;
  }

  /**
   * "LOCKED · 조건 N" (an episode: `episodeHead`, EPISODE_LOCKED), then the teaser in quotes (on at
   * most two lines) when there is one, then the conditions (missing first): a 결속 card up to two
   * lines, or one and a line that points at the popup; an episode up to two lines (its first is
   * where it is met), and a line that points at the popup for the rest; only the first one under a
   * teaser.
   */
  private lockedFace(
    card: Phaser.GameObjects.Container, g: Phaser.GameObjects.Graphics, e: CardEntry, teaser: string | null, episodeHead: string | null,
  ): void {
    const t = this.theme, col = t.colors, sp = t.space, episode = episodeHead !== null;
    const head = addText(this, t, 'numberSmall', episodeHead ?? `LOCKED · 조건 ${e.conditions.length}`, col.textDim).setPosition(sp[6] - sp[1], sp[5] + sp[1]);
    card.add(head);
    let y = head.y + head.height + sp[4];
    if (teaser !== null) {
      const line = addText(this, t, 'body', '', col.paper).setPosition(head.x, head.y + head.height + sp[3]);
      const linesH = line.setText(Array.from({ length: TEASER_LINES }, () => '가').join('\n')).height;
      fitText(line, `“${teaser}”`, { w: CARD.w - 2 * head.x, h: linesH }, 1, { breakWords: true });
      card.add(line);
      y = line.y + line.displayHeight + sp[3];
    }
    const ordered = [...e.conditions.filter(c => !c.met), ...e.conditions.filter(c => c.met)];
    const lines: (ConditionView | string)[] = teaser !== null ? ordered.slice(0, 1)
      : ordered.length <= 2 ? ordered
      : episode ? [ordered[0], ordered[1], `외 ${ordered.length - 2}개는 눌러서 보기`]
      : [ordered[0], `외 ${ordered.length - 1}개 — 눌러서 보기`];
    for (const c of lines) {
      const met = typeof c !== 'string' && c.met;
      const dot = typeof c === 'string' ? col.danger : met ? col.accent2 : col.danger;
      const text = addText(this, t, 'caption', typeof c === 'string' ? c : c.text, met ? col.textDim : col.text).setPosition(head.x + sp[3] + sp[3], y);
      // An episode's where-line names a hunt: kept on its one line inside the card (shrunk: its drawn height counts).
      if (episode) fitText(text, text.text, { w: CARD.w - text.x - head.x, h: text.height }, 0.8);
      g.fillStyle(hexToInt(dot)).fillRect(head.x, y + (text.displayHeight - sp[3]) / 2, sp[3], sp[3]);
      card.add(text);
      y += text.displayHeight;
      if (typeof c !== 'string' && c.progress && !c.met) {
        const barY = y + sp[1];
        drawBar(g, t, { x: text.x, y: barY, w: COND_BAR_W, h: sp[1] + sp[1] / 2 }, c.progress.ratio, col.danger);
        card.add(addText(this, t, 'numberSmall', `${c.progress.current} / ${c.progress.target}`, col.text).setOrigin(0, 0.5).setPosition(text.x + COND_BAR_W + sp[3], barY + sp[1]));
        y += sp[5];
      }
      y += sp[2];
    }
  }

  /**
   * True when the save has seen scene `id` (seenScenes), whatever its card's state: an episode seen
   * whose replay waits for its content is `locked` (episodes.ts) but has been seen.
   */
  private seenBefore(id: string): boolean {
    return getCtx(this).progress.seenScenes.includes(id);
  }

  /** Where the grid shows from: the header cover's bottom edge (the bottom band starts at GRID.bottom). */
  private gridTop(): number {
    return GRID.y - this.theme.space[5];
  }

  /** Drag or wheel scrolls the grid between its top and its last row (not while the popup is open). */
  private setupScroll(): void {
    let from: number | null = null;
    const scrollTo = (y: number): void => {
      const to = Math.max(-this.scrollMax, Math.min(0, y));
      if (to === this.grid.y) return;
      this.grid.y = to;
      this.publish();
    };
    // Nothing scrolls under the condition popup, the menu or the member list.
    const open = (): boolean => this.modal !== null || this.gameMenu !== null || rosterOpen(this);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!open() && p.worldY >= GRID.y && p.worldY < GRID.bottom) from = this.grid.y;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (from !== null && p.isDown && this.scrollMax > 0 && !open()) scrollTo(from + (p.y - p.downY));
    });
    this.input.on('pointerup', () => { from = null; });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      if (!open()) scrollTo(this.grid.y - dy);
    });
  }

  // --- actions -------------------------------------------------------------------------------

  /** Plays a scene in Story, which comes back here when it ends; false when it cannot now (nothing happens). */
  private play(sceneId: string): boolean {
    if (this.leaving || this.modal || this.gameMenu || !isImplemented('Story')) return false;
    this.leaving = true;
    this.publish();
    wipeTo(this, this.theme, 'Story', { sceneId, from: 'Gallery' });
    return true;
  }

  /**
   * The full condition list of a locked scene under its title, with `eyebrow` over the title when
   * given ("LOCKED · 조건 N" for a 결속 card; none for an episode, whose title names it). False when
   * something is open or the screen is leaving (nothing happens).
   */
  private openConditions(e: CardEntry, eyebrow?: string): boolean {
    if (this.modal || this.gameMenu || this.leaving) return false;
    const t = this.theme, col = t.colors, sp = t.space;
    const line = (k: 'numberSmall' | 'subheading' | 'body'): number => Math.round(t.text[k].size * t.text[k].lineHeight);
    const rowH = line('body') + sp[5];
    const over = eyebrow ? line('numberSmall') + sp[2] : 0;
    const h = 2 * sp[6] + over + line('subheading') + sp[5] + e.conditions.length * rowH;
    const modal = this.modal = new Modal(this, { x: COND_MODAL.x, y: Math.round((SAFE.h - h) / 2), w: COND_MODAL.w, h }, {
      title: e.title, eyebrow, theme: t,
      onClose: () => { this.modal = null; this.publish(); },
    });
    const b = modal.contentRect();
    const g = this.add.graphics();
    modal.panel.add(g);
    e.conditions.forEach((c, i) => {
      const y = b.y + i * rowH;
      const text = addText(this, t, 'body', c.text, c.met ? col.textDim : col.text).setPosition(b.x + sp[6], y);
      g.fillStyle(hexToInt(c.met ? col.accent2 : col.danger)).fillRect(b.x, y + (text.height - sp[3]) / 2, sp[3], sp[3]);
      modal.panel.add(text);
      const note = c.met ? '충족' : c.progress ? `${c.progress.current} / ${c.progress.target}` : '미충족';
      modal.panel.add(addText(this, t, c.progress && !c.met ? 'numberStat' : 'caption', note, c.met ? col.accent2 : col.danger)
        .setOrigin(1, 0.5).setPosition(b.x + b.w, y + text.height / 2));
    });
    this.time.delayedCall(t.motion.panelIn.ms, () => this.publish());
    this.publish();
    return true;
  }

  /**
   * The menu popup (settings, help); a changed setting draws the cards again (잠긴 장면 예고). False
   * when it does not open (a popup up or sliding out, leaving): nothing happens, and the 메뉴 plate
   * sounds no tap.
   */
  private openMenu(): boolean {
    if (this.modal || this.gameMenu || this.leaving) return false;
    this.gameMenu = new GameMenu(this, this.theme, {
      onSettings: () => this.redraw(),
      onChange: () => this.publish(),
      onClose: () => { this.gameMenu = null; this.publish(); },
    });
    this.publish();
    return true;
  }

  /**
   * 앨범: the memory album, which comes back here. False when it does not go (a popup up or sliding
   * out, leaving): nothing happens, and the plate sounds no tap.
   */
  private openAlbum(): boolean {
    if (this.modal || this.gameMenu || this.leaving) return false;
    this.leaving = true;
    this.publish();
    wipeTo(this, this.theme, 'Album');
    return true;
  }

  /** Back to the lobby; false when 회상 is leaving already (nothing happens, no tap sound). */
  private leave(): boolean {
    if (this.leaving) return false;
    this.leaving = true;
    this.modal?.close();
    this.gameMenu?.close();
    this.publish();
    wipeTo(this, this.theme, 'Lobby');
    return true;
  }

  // --- checks --------------------------------------------------------------------------------

  private publish(): void {
    publishState(this, 'gallery', {
      ready: this.ready && !this.leaving,
      filter: this.filter,
      entries: this.entries.map(e => ({
        id: e.id, char: e.char, title: e.title, state: e.state, limited: this.limited.has(e.id),
        missing: e.conditions.filter(c => !c.met).map(formatCondition),
        preview: (this.looks.get(e.id) ?? PLAIN).preview, teaser: (this.looks.get(e.id) ?? PLAIN).teaser,
      })),
      // The episodes of the gallery (all tabs), in the order 전체 lists them.
      episodes: this.episodes.map(e => ({
        id: e.id, char: e.char, title: e.title, type: e.type, state: e.state,
        missing: e.conditions.filter(c => !c.met).map(formatCondition),
      })),
      // The picture of each open card of the tab shown (its thumbnail, his bust, or the placeholder).
      faces: Object.fromEntries(this.faces),
      unlocked: this.entries.filter(e => e.state !== 'locked').length,
      total: this.entries.length,
      targets: {
        back: this.back.bounds(),
        album: { rect: this.album.bounds(), enabled: !this.album.disabled },
        menu: { rect: this.menu.bounds(), enabled: !this.menu.disabled },
        wallet: this.wallet.bounds(),
        tabs: Object.fromEntries([...this.tabs].map(([id, b]) => [id, b.bounds()])),
        // Where each card (결속 and episode) is on screen now (the grid scrolled by `scroll`), and the 이벤트 header row.
        cards: Object.fromEntries([...this.cards].map(([id, r]) => [id, { ...r, y: r.y + this.grid.y }])),
        eventsHead: this.eventsHead ? { ...this.eventsHead, y: this.eventsHead.y + this.grid.y } : null,
      },
      scroll: this.grid.y === 0 ? 0 : -this.grid.y,
      scrollMax: this.scrollMax,
      modal: this.modal ? 'conditions' : this.gameMenu ? 'menu' : null,
      gameMenu: this.gameMenu ? this.gameMenu.view() : null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
