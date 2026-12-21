// Lobby (docs/ui/ui-direction.md §3.5) — the association dormitory, 협회 숙소. The featured
// character (party[0]) stands large on the left (his reference standing when it is loaded, cut by
// the screen's bottom edge; else a labelled placeholder)
// with the name band and affection under him; the right column holds the chapter goal card, four
// menu tiles (편성 / 회상 / 이야기 / 케어) and the fixed primary 출격; the top band holds the player
// plate, the wallet and the menu plate (disabled: there is no menu to open yet). Eye path (Z):
// face → name and affection → goal card → 출격. 케어 adds config talkAffection to the featured
// character, with no daily limit, and saves — unless the current chapter has a care (interact)
// node for that character that is still locked: then the tile is disabled and its caption says
// what the node waits on (R25). 이야기 (and the goal card) opens the chapter's node list.
// Ways into scenes later tasks build (Party, Story) show "준비 중" and are disabled (R1).
// Like the title, the lobby applies a content release and offers a newer APK build the moment one
// comes in while nothing is open (src/scenes/contentWatch.ts).
import * as Phaser from 'phaser';
import type { UpdateOffer } from '../core/appUpdate';
import { chapterIdOf, chapterNodes, chapterNumber, nextNode, sortieRun, type NodeView } from '../core/chapter';
import { galleryEntries, galleryHasNew, nextAffectionGoal } from '../core/gallery';
import { characterName, formatCondition, runSummary } from '../core/labels';
import { addAffection } from '../core/progress';
import { isImplemented } from '../startup';
import { portraitKey, textureResolver } from '../ui/art';
import { addBackdrop, drawBust } from '../ui/backdrop';
import { Button } from '../ui/Button';
import { hexToInt, mix } from '../ui/color';
import { vecs } from '../ui/draw';
import { centerCamera, slots, viewArea, type Rect } from '../ui/layout';
import { addNewTag, drawBar, drawDiamond } from '../ui/marks';
import { Panel } from '../ui/Panel';
import { ResourceBar } from '../ui/ResourceBar';
import { slantOffset } from '../ui/shapes';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { ChapterList, type NodeAction } from './ChapterList';
import { applyContentWhenSafe, offerAppUpdateWhenSafe } from './contentWatch';
import { commitProgress, getCtx, statsOf, type GameCtx } from './ctx';
import { publishState } from './hookState';
import { uiBounds } from './uiBounds';
import { UpdatePopup } from './updatePopup';

// §3.5 layout (world px).
const STANDING = { x: 120, y: 40, w: 980, h: 1040 } as const;
/** The standing picture's width on the lobby (world px): its head near the top of the slot, cut at the hips by the screen. */
const STANDING_ART_W = 880;
const PLAYER_PLATE = { x: 72, y: 16, w: 400, h: 64 } as const;
const NAME_BAND = { y: 848, right: 760, h: 168 } as const;
const EMBER_BAR = { x: 72, y: 848, w: 120, h: 6 } as const;
const NAMEPLATE = { x: 72, y: 872 } as const;
const AFFECTION_BAR_W = 260;
const GOAL_CARD = { x: 1272, y: 144, w: 576, h: 216 } as const;
const TILE = { w: 276, h: 120, xs: [1272, 1572], ys: [392, 528] } as const;
const NEW_TAG = { w: 88, h: 34, inset: 12 } as const;

type TileKey = 'party' | 'gallery' | 'story' | 'care';

/** The lobby. */
export class LobbyScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private featured = '';
  /** The standing picture shown, or null for the placeholder. */
  private featuredArt: string | null = null;
  private wallet!: ResourceBar;
  private tiles!: Record<TileKey, Button>;
  private sortie!: Button;
  private menu!: Button;
  /** The 케어 tile's caption as last set (published for the checks). */
  private careCaption = '';
  private newTag!: Phaser.GameObjects.Container;
  private affection!: { value: Phaser.GameObjects.Text; goal: Phaser.GameObjects.Text; bar: Phaser.GameObjects.Graphics };
  private goal!: { next: Phaser.GameObjects.Text; marks: Phaser.GameObjects.Graphics; panel: Panel };
  private list: ChapterList | null = null;
  /** The app update popup, while it is open. */
  private updatePopup: UpdatePopup | null = null;

  constructor() { super('Lobby'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors, sp = t.space;
    this.ready = false;
    this.leaving = false;
    this.list = null;
    this.updatePopup = null;
    this.input.enabled = true;
    const p = ctx.progress;
    this.featured = p.party[0] ?? p.roster.find(id => id in ctx.pack.characters) ?? Object.keys(ctx.pack.characters)[0] ?? '';
    centerCamera(this);
    // A content release installed meanwhile is shown here once nothing is open (ctx.content), and a
    // newer APK build is offered (ctx.appUpdate).
    const free = (): boolean => this.ready && !this.leaving && this.list === null && this.updatePopup === null;
    applyContentWhenSafe(this, free);
    offerAppUpdateWhenSafe(this, free, (offer, up) => this.openUpdate(offer, up));
    // The room's background art slot (협회 숙소), full bleed: a shade lighter than the night, so
    // the name band's scrim reads over it as it will over the art.
    const room = mix(col.bg, col.panelEdge, 0.08);
    addBackdrop(this, t, (g, v) => { g.fillStyle(hexToInt(room), 1 - t.shape.frameLineAlpha).fillRect(v.x, v.y, v.w, v.h); });

    // The featured character's standing art slot, breathing from its bottom centre.
    const standing = this.add.container(STANDING.x + STANDING.w / 2, STANDING.y + STANDING.h);
    this.featuredArt = this.featured ? textureResolver(this.textures)(portraitKey(this.featured)) : null;
    if (this.featuredArt) {
      const img = this.add.image(0, -STANDING.h, this.featuredArt).setOrigin(0.5, 0);
      standing.add(img.setScale(STANDING_ART_W / img.width));
    } else {
      const art = this.add.graphics();
      art.fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.12))).fillRect(-STANDING.w / 2, -STANDING.h, STANDING.w, STANDING.h);
      drawBust(art, { x: -STANDING.w / 2, y: -STANDING.h, w: STANDING.w, h: STANDING.h }, mix(col.bg, col.panelEdge, 0.3));
      const artLabel = addText(this, t, 'caption', `${characterName(ctx.pack, this.featured)} · 스탠딩 일러스트 자리`, col.textDim)
        .setOrigin(1, 1).setPosition(STANDING.w / 2 - sp[5], -sp[5]).setAlpha(0.6);
      standing.add([art, artLabel]);
    }

    this.drawNameBand(ctx);
    this.drawTopBand(ctx);

    // Right column: goal card, four tiles (NEW tag on 회상), then the CTA.
    const column: Phaser.GameObjects.Container[] = [];
    const wrap = (...items: Phaser.GameObjects.GameObject[]): void => { column.push(this.add.container(0, 0, items)); };
    wrap(this.makeGoalCard(ctx));
    const tile = (key: TileKey, i: number, label: string, onTap: () => void): Button =>
      new Button(this, TILE.xs[i % 2], TILE.ys[Math.floor(i / 2)], {
        label, variant: 'secondary', width: TILE.w, height: TILE.h, caption: ' ', theme: t, onTap,
      }).setName(key);
    this.tiles = {
      party: tile('party', 0, '편성', () => this.go('Party')),
      gallery: tile('gallery', 1, '회상', () => this.go('Gallery')),
      story: tile('story', 2, '이야기', () => this.openChapter()),
      care: tile('care', 3, '케어', () => this.care(this.featured)),
    };
    this.newTag = addNewTag(this, t, {
      x: TILE.xs[1] + TILE.w - NEW_TAG.inset - NEW_TAG.w, y: TILE.ys[0] - NEW_TAG.inset, w: NEW_TAG.w, h: NEW_TAG.h,
    });
    wrap(this.tiles.party);
    wrap(this.tiles.gallery, this.newTag);
    wrap(this.tiles.story);
    wrap(this.tiles.care);
    const run = this.sortieNode(ctx);
    const partyReady = isImplemented('Party');
    const cta = slots(t).cta;
    this.sortie = new Button(this, cta.x, cta.y, {
      label: '출격', variant: 'primary', theme: t,
      sub: !partyReady ? '준비 중' : run ? run.sub : undefined,
      disabled: !partyReady || !run || run.node.state === 'locked',
      onTap: () => { if (run) this.go('Party', { runId: run.node.ref }); },
    }).setName('sortie');
    wrap(this.sortie);
    this.refresh();

    // Rhythm (§3.5): the character slides in from the left, the column follows top to bottom,
    // 출격 last; the character then breathes (idleBreath).
    const m = t.motion;
    standing.setAlpha(0).setX(standing.x - sp[5]);
    this.tweens.add({
      targets: standing, alpha: 1, x: standing.x + sp[5], duration: m.panelIn.ms, ease: m.panelIn.ease,
      onComplete: () => this.tweens.add({ targets: standing, scale: 1.008, duration: m.idleBreath.ms / 2, ease: m.idleBreath.ease, yoyo: true, repeat: -1 }),
    });
    column.forEach((c, i) => {
      c.setAlpha(0).setY(sp[5]);
      this.tweens.add({
        targets: c, alpha: 1, y: 0, duration: m.panelIn.ms, ease: m.panelIn.ease, delay: (i + 1) * m.stagger.ms,
        onComplete: i === column.length - 1 ? () => { this.ready = true; this.publish(); } : undefined,
      });
    });
    wipeIn(this, t);
    this.publish();
  }

  // --- drawing -------------------------------------------------------------------------------

  /** The name band (bleeds to the view's left edge), the ember bar, the name and the affection row. */
  private drawNameBand(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space;
    const band = this.add.graphics();
    const paint = (): void => {
      const v = viewArea(this), lean = slantOffset(NAME_BAND.h, t.shape.slantDeg);
      band.clear().fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillPoints(vecs([
        { x: v.x, y: NAME_BAND.y }, { x: NAME_BAND.right, y: NAME_BAND.y },
        { x: NAME_BAND.right - lean, y: NAME_BAND.y + NAME_BAND.h }, { x: v.x, y: NAME_BAND.y + NAME_BAND.h },
      ]), true);
    };
    paint();
    this.scale.on('resize', paint);
    this.events.once('shutdown', () => this.scale.off('resize', paint));
    const lean = slantOffset(EMBER_BAR.h, t.shape.slantDeg);
    this.add.graphics().fillStyle(hexToInt(col.accent)).fillPoints(vecs([
      { x: EMBER_BAR.x + lean, y: EMBER_BAR.y }, { x: EMBER_BAR.x + EMBER_BAR.w, y: EMBER_BAR.y },
      { x: EMBER_BAR.x + EMBER_BAR.w - lean, y: EMBER_BAR.y + EMBER_BAR.h }, { x: EMBER_BAR.x, y: EMBER_BAR.y + EMBER_BAR.h },
    ]), true);
    const name = addText(this, t, 'heading', characterName(ctx.pack, this.featured), col.text).setPosition(NAMEPLATE.x, NAMEPLATE.y);
    const rowY = name.y + name.height + sp[4] + t.text.numberStat.size / 2;
    const label = addText(this, t, 'caption', '호감도', col.gold).setOrigin(0, 0.5).setPosition(NAMEPLATE.x, rowY);
    const value = addText(this, t, 'numberStat', '0', col.text).setOrigin(0, 0.5).setPosition(label.x + label.width + sp[4], rowY);
    const bar = this.add.graphics();
    const goal = addText(this, t, 'numberSmall', '', col.textDim).setOrigin(0, 0.5);
    this.affection = { value, goal, bar };
  }

  /** The player plate (honorific, name, place), the wallet and the menu plate (disabled until a menu exists). */
  private drawTopBand(ctx: GameCtx): void {
    const t = this.theme, col = t.colors, sp = t.space, r = PLAYER_PLATE;
    this.add.graphics()
      .fillStyle(hexToInt(col.bg), t.shape.scrimAlpha).fillRect(r.x, r.y, r.w, r.h)
      .fillStyle(hexToInt(col.panelEdge)).fillRect(r.x, r.y + r.h - t.shape.edge, r.w, t.shape.edge);
    const cy = r.y + (r.h - t.shape.edge) / 2;
    const honor = addText(this, t, 'caption', ctx.playerTitle, col.gold).setOrigin(0, 0.5).setPosition(r.x + sp[4], cy);
    addText(this, t, 'labelSmall', ctx.progress.playerName || '이름 없음', col.text).setOrigin(0, 0.5).setPosition(honor.x + honor.width + sp[3], cy);
    addText(this, t, 'caption', '협회 숙소', col.textDim).setOrigin(1, 0.5).setPosition(r.x + r.w - sp[4], cy);
    this.wallet = new ResourceBar(this, { currency: ctx.progress.currency, theme: t });
    const m = slots(t).menu;
    this.menu = new Button(this, m.x, m.y, {
      label: '메뉴', variant: 'plate', icon: 'menu', width: m.w, height: m.h, disabled: true, theme: t, onTap: () => {},
    }).setName('menu');
  }

  /** The goal card: chapter number, title, the next node and a diamond per main-path node. Tapping it opens the list. */
  private makeGoalCard(ctx: GameCtx): Panel {
    const t = this.theme, col = t.colors, sp = t.space, r = GOAL_CARD;
    const chapterId = chapterIdOf(ctx.pack, ctx.progress), chapter = ctx.pack.chapters[chapterId];
    const panel = new Panel(this, r.x, r.y, r.w, r.h, { variant: 'default', theme: t });
    const c = panel.content();
    const no = addText(this, t, 'numberSmall', `CHAPTER ${String(chapterNumber(ctx.pack, chapterId)).padStart(2, '0')}`, col.gold).setPosition(c.x, c.y);
    const title = addText(this, t, 'subheading', chapter?.title ?? chapterId, col.text).setPosition(c.x, no.y + no.height + sp[3]);
    const next = addText(this, t, 'body', '', col.textDim).setPosition(c.x, title.y + title.height + sp[2]);
    const marks = this.add.graphics();
    panel.add([no, title, next, marks]);
    const hit = this.add.zone(0, 0, r.w, r.h).setOrigin(0).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => panel.setSelected(true));
    hit.on('pointerout', () => panel.setSelected(false));
    hit.on('pointerup', () => { panel.setSelected(false); this.openChapter(); });
    panel.add(hit);
    this.goal = { next, marks, panel };
    return panel;
  }

  // --- state ---------------------------------------------------------------------------------

  private nodes(ctx: GameCtx = getCtx(this)): NodeView[] {
    return chapterNodes(ctx.pack, ctx.progress, statsOf(ctx));
  }

  /** The run 출격 heads for (core sortieRun: the first run not done, else a replay), with its "토벌 i/n" note. */
  private sortieNode(ctx: GameCtx): { node: NodeView; sub: string } | null {
    const r = sortieRun(this.nodes(ctx));
    return r ? { node: r.node, sub: `토벌 ${r.n}/${r.of}` } : null;
  }

  /** Re-reads progress into every readout: affection, goal card, tile captions, NEW tag, wallet. */
  private refresh(): void {
    const ctx = getCtx(this), t = this.theme, col = t.colors, sp = t.space, p = ctx.progress;
    // Affection: the value, and the bar toward the next threshold a scene asks for.
    const have = p.affection[this.featured] ?? 0, target = nextAffectionGoal(ctx.pack, p, this.featured);
    const a = this.affection;
    a.value.setText(String(have));
    const barX = a.value.x + Math.max(a.value.width, t.text.numberStat.size) + sp[4];
    const barH = sp[2], barY = a.value.y - barH / 2;
    a.bar.clear();
    drawBar(a.bar, t, { x: barX, y: barY, w: AFFECTION_BAR_W, h: barH }, target === null ? 1 : have / target, col.gold);
    a.goal.setText(target === null ? '' : `${have} / ${target}`).setPosition(barX + AFFECTION_BAR_W + sp[4], a.value.y);

    // Goal card: what comes next, and one diamond per scene/run node (done filled, next outlined in gold).
    const nodes = this.nodes(ctx), next = nextNode(nodes), main = nodes.filter(n => n.type === 'scene' || n.type === 'run');
    this.goal.next.setText(next ? `다음 — ${next.title}` : '이 장의 이야기를 모두 마쳤습니다');
    const g = this.goal.marks.clear(), c = this.goal.panel.content(), r = sp[2];
    const cy = this.goal.next.y + this.goal.next.height / 2;
    const x0 = c.x + c.w - main.length * 2 * r - (main.length - 1) * sp[2];
    main.forEach((n, i) => {
      const done = n.state === 'done', isNext = n === next;
      drawDiamond(g, t, x0 + r + i * (2 * r + sp[2]), cy, r, done || isNext ? col.gold : col.panelEdge, done);
    });

    // Tiles.
    const entries = galleryEntries(ctx.pack, p, statsOf(ctx));
    const fresh = entries.filter(e => e.state === 'new').length, unlocked = entries.filter(e => e.state !== 'locked').length;
    const partyReady = isImplemented('Party');
    this.tiles.party.setCaption(partyReady ? `${p.party.length} / ${ctx.tuning.partyMax} 편성` : '준비 중').setDisabled(!partyReady);
    this.tiles.gallery.setCaption(fresh > 0 ? `새 장면 ${fresh}` : `해금 ${unlocked} / ${entries.length}`);
    this.newTag.setVisible(galleryHasNew(entries));
    const chapterId = chapterIdOf(ctx.pack, p), chapter = ctx.pack.chapters[chapterId];
    this.tiles.story.setCaption(`${chapter?.title ?? chapterId} · ${main.filter(n => n.state === 'done').length} / ${main.length}`);
    // 케어 (R25): locked while the chapter's care node for the featured character is locked.
    const careNode = nodes.find(n => n.type === 'interact' && n.ref === this.featured);
    const careLocked = careNode?.state === 'locked';
    const waitsOn = careNode?.conditions.find(c => !c.met);
    this.careCaption = !careLocked
      ? `${characterName(ctx.pack, this.featured)} 호감도 +${ctx.tuning.talkAffection}`
      : waitsOn ? formatCondition(waitsOn) : '잠김';
    this.tiles.care.setCaption(this.careCaption).setDisabled(careLocked);
    this.wallet.setCurrency(p.currency);
    this.list?.refresh();
  }

  // --- actions -------------------------------------------------------------------------------

  /** 케어: adds talkAffection to `char`, saves, and shows the gain rising off the value. */
  private care(char: string): void {
    if (this.leaving) return;
    const ctx = getCtx(this);
    void commitProgress(this, addAffection(ctx.progress, char, ctx.tuning.talkAffection));
    this.refresh();
    if (char === this.featured) {
      const t = this.theme, a = this.affection.value, m = t.motion.damagePop;
      const pop = addText(this, t, 'numberStat', `+${ctx.tuning.talkAffection}`, t.colors.accent2)
        .setOrigin(0, 1).setPosition(a.x, a.y - a.height / 2).setDepth(1);
      this.tweens.add({ targets: pop, y: pop.y - t.space[7], alpha: 0, duration: m.ms, ease: m.ease, onComplete: () => pop.destroy() });
    }
    this.publish();
  }

  /** Opens the chapter's node list (이야기 tile and goal card). */
  private openChapter(): void {
    if (this.list || this.leaving) return;
    const ctx = getCtx(this), t = this.theme;
    const chapterId = chapterIdOf(ctx.pack, ctx.progress), chapter = ctx.pack.chapters[chapterId];
    this.list = new ChapterList(this, {
      theme: t,
      eyebrow: `CHAPTER ${String(chapterNumber(ctx.pack, chapterId)).padStart(2, '0')}`,
      title: chapter?.title ?? chapterId,
      nodes: () => this.nodes(),
      nextId: () => nextNode(this.nodes())?.id ?? null,
      actionFor: n => this.actionFor(n),
      openText: n => this.openText(n),
      onClose: () => { this.list = null; this.publish(); },
    });
    this.time.delayedCall(t.motion.panelIn.ms, () => this.publish());
    this.publish();
  }

  /** A node row's button: scenes go to Story, runs to Party, care works here, minigames wait. */
  private actionFor(n: NodeView): NodeAction | null {
    if (n.state === 'locked') return null;
    const soon: NodeAction = { label: '준비 중', enabled: false, run: () => {} };
    const done = n.state === 'done';
    switch (n.type) {
      case 'scene': return isImplemented('Story') ? { label: done ? '다시 보기' : '보기', enabled: true, run: () => this.go('Story', { sceneId: n.ref }) } : soon;
      case 'run': return isImplemented('Party') ? { label: done ? '다시 토벌' : '출격', enabled: true, run: () => this.go('Party', { runId: n.ref }) } : soon;
      case 'interact': return { label: '케어', enabled: true, run: () => this.care(n.ref) };
      case 'minigame': return soon;
    }
  }

  private openText(n: NodeView): string {
    switch (n.type) {
      case 'scene': return n.kind === '회상' ? '회상 장면' : '이야기 장면';
      case 'run': return runSummary(getCtx(this).pack.runs[n.ref]);
      case 'interact': return `호감도 +${getCtx(this).tuning.talkAffection}`;
      case 'minigame': return '준비 중';
    }
  }

  /** Wipes to `key` when that scene exists (unbuilt ones are disabled before a tap can get here). */
  private go(key: 'Party' | 'Story' | 'Gallery', data?: object): void {
    if (this.leaving || !isImplemented(key)) return;
    this.leaving = true;
    this.list?.modal.close();
    this.publish();
    wipeTo(this, this.theme, key, data);
  }

  // --- checks --------------------------------------------------------------------------------

  /** Opens the update popup for `offer` (offerAppUpdateWhenSafe: the lobby is up with nothing open). */
  private openUpdate(offer: UpdateOffer, up: NonNullable<GameCtx['appUpdate']>): void {
    const popup = this.updatePopup = new UpdatePopup(this, this.theme, offer, up.updater, up.url, () => this.publish(), () => {
      if (this.updatePopup === popup) this.updatePopup = null;
      this.publish();
    });
    this.publish();
  }

  private publish(): void {
    const ctx = getCtx(this);
    const btn = (b: Button): { rect: Rect; enabled: boolean } => ({ rect: b.bounds(), enabled: !b.disabled });
    publishState(this, 'lobby', {
      ready: this.ready && !this.leaving,
      featured: {
        id: this.featured, name: characterName(ctx.pack, this.featured), affection: ctx.progress.affection[this.featured] ?? 0, art: this.featuredArt,
      },
      nodes: this.nodes(ctx).map(n => ({
        id: n.id, type: n.type, ref: n.ref, kind: n.kind, title: n.title, state: n.state,
        missing: n.conditions.filter(c => !c.met).map(formatCondition),
      })),
      buttons: {
        party: btn(this.tiles.party), gallery: { ...btn(this.tiles.gallery), isNew: this.newTag.visible },
        story: btn(this.tiles.story), care: { ...btn(this.tiles.care), caption: this.careCaption }, sortie: btn(this.sortie),
        menu: btn(this.menu),
      },
      wallet: this.wallet.bounds(),
      modal: this.updatePopup ? 'update' : this.list ? 'chapter' : null,
      update: this.updatePopup?.view() ?? null,
      nodeActions: this.list ? Object.fromEntries([...this.list.actions].map(([id, b]) => [id, btn(b)])) : {},
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
