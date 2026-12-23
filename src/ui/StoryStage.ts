// StoryStage: everything behind the dialogue window on the story screen (docs/ui/ui-direction.md
// §3.11) — the background, up to three standing portraits and the CG — drawn from a StageView at
// each page turn.
//   background      fills the whole view (it bleeds past SAFE, §6 rule 2) and repaints on resize.
//   CG              shown whole: as large as the view allows with nothing cut (art containRect), so the
//                   man in it is seen from head to foot on every screen shape. Where the view is wider
//                   or taller than the picture, a soft, darkened copy of it (cgSurroundDim) fills the
//                   rest. A CG covers the standings: a CG scene is the whole picture, no standing shows.
//                   (The story screen makes the dialogue window lighter over it, DialogueBox.setSheer.)
//   standings       slots at centre x 520 / 960 / 1400, top y 80, 720 x 1000, the bottom running
//                   off the screen; each breathes (idleBreath) from its feet. Two on stage stand
//                   left and right, three across (core stageAt). When the speaker stands on
//                   stage, everyone else darkens toward `bg` by shape.standingDim and the speaker
//                   is drawn on top; narration and off-stage voices dim nobody.
// Changes come only at a page turn [§2, 16]: a new background or CG fades in over the old one, a
// standing that enters fades in, one that leaves fades out, one whose slot changed (someone came
// or went) slides over, and the dimming eases — all at once while skipping (animate off); a new
// pose or expression swaps in place at once (the art's variants differ only in the face).
// Pictures come through an ArtResolver (src/ui/art.ts). Until the art arrives each one is a
// placeholder in theme colours that names what goes there: the CG as its 2560x1440 canvas, shown whole
// like the picture with its corners marked, and its key, and each standing as the drawn stand-in
// with the character's name and pose on the chest. A background is the picture its words name
// (ui/storyArt.ts backdropArt), else the drawing of that place (stagePaint placeOf, the street when
// there is none), and '검은 화면' or '암전' is just dark.
import * as Phaser from 'phaser';
import { containRect, coverScale, portraitKey, type ArtResolver } from './art';
import { addBackdrop } from './backdrop';
import { addFigure } from './bake';
import { hexToInt, mix, rgba } from './color';
import { vecs } from './draw';
import { SAFE, viewArea, type Rect } from './layout';
import { stageTexture } from './stage';
import { isDark, placeOf } from './stagePaint';
import { backdropArt } from './storyArt';
import { addText } from './text';
import type { Theme } from './theme';

/** A standing slot (§3.11). */
export type StandingPos = 'left' | 'center' | 'right';

/** One standing as the stage shows it. */
export type StandingView = {
  /** Character id (picks the art: `<char>_<pose>`). */
  char: string;
  /** Display name (the placeholder's label). */
  name: string;
  /** `<pose>_<expr>`, or null for the reference standing. */
  pose: string | null;
  pos: StandingPos;
  /** False: covered with `bg` at shape.standingDim (someone else on stage is speaking). */
  lit: boolean;
};

/** What the stage shows for one page. */
export type StageView = {
  bg: string | null;
  cg: string | null;
  /** The page's stage direction, shown as a caption at the top left; null or absent for none. */
  direction?: string | null;
  portraits: readonly StandingView[];
};

/** §3.11 standing slots (world px): centre x per position, top, size. */
const SLOT = { y: 80, w: 720, h: 1000, cx: { left: 520, center: 960, right: 1400 } } as const;
/** Guide 02 §4.5: a CG or background is a 2560x1440 canvas centred on the safe area. */
const CANVAS = { w: 2560, h: 1440 } as const;
/** §3.3 idleBreath: a standing breathes between 1.0 and this scale. */
const IDLE_BREATH_SCALE = 1.008;
/** Where the placeholder's label sits on a standing's chest, as a fraction of the slot height. */
const CHEST = 0.55;
/** Where the direction caption starts (world px): under the scene's title. */
const CAPTION_Y = 84;
/** The CG placeholder's canvas: `bg` mixed toward `panelEdge` by this much. */
const CG_TONE = 0.24;
/**
 * The soft copy round a CG: the picture shrunk to SOFT.small px across, which loses its detail, then
 * drawn back up to SOFT.w across with a blur of SOFT.blur px on top where the browser has canvas
 * filters. Shown stretched over the view, it reads as the picture's own colours, out of focus.
 */
const SOFT = { small: 48, w: 320, blur: 6 } as const;

/**
 * A full-view picture (background or CG): its root and how to repaint it for the current view; for a
 * CG, `area` is where the whole picture (or its placeholder canvas) lies now.
 */
type Piece = { root: Phaser.GameObjects.Container; paint: () => void; tex: string | null; own: boolean; area: Rect | null };

/** A standing on stage; `dim` is how far it is darkened now (0 lit .. 1 fully standingDim). */
type Standing = {
  view: StandingView; root: Phaser.GameObjects.Container; paint: (dim: number) => void; dim: { v: number };
  /** The slide to a new slot while it plays. */
  slide: Phaser.Tweens.Tween | null;
};

/**
 * The stage. Make one per story screen, below the dialogue window; call set() at every page.
 *
 * @example
 * const stage = new StoryStage(this, theme, textureResolver(this.textures));
 * stage.set({ bg: 'bg_village', cg: null, portraits: [{ char: 'kai', name: '카이', pose: 'default_smile', pos: 'left', lit: true }] }, true);
 */
export class StoryStage extends Phaser.GameObjects.Container {
  private readonly theme: Theme;
  private readonly art: ArtResolver;
  private readonly bgLayer: Phaser.GameObjects.Container;
  private readonly standLayer: Phaser.GameObjects.Container;
  private readonly cgLayer: Phaser.GameObjects.Container;
  private readonly pieces = new Set<Piece>();
  /** The standings on stage, by character id. */
  private readonly standings = new Map<string, Standing>();
  private bg: Piece | null = null;
  private cg: Piece | null = null;
  private current: StageView | null = null;
  private readonly caption: Phaser.GameObjects.Text;

  /** Makes the (empty) stage over the night backdrop and adds it to the scene. */
  constructor(scene: Phaser.Scene, theme: Theme, art: ArtResolver) {
    super(scene, 0, 0);
    this.theme = theme;
    this.art = art;
    addBackdrop(scene, theme);
    this.bgLayer = scene.add.container(0, 0);
    this.standLayer = scene.add.container(0, 0);
    this.cgLayer = scene.add.container(0, 0);
    this.add([this.bgLayer, this.standLayer, this.cgLayer]);
    // The direction caption: under the scene's title (StoryScene), above the pictures.
    this.caption = addText(scene, theme, 'caption', '', theme.colors.text, { wrapWidth: SAFE.w / 2 });
    this.caption.setPosition(theme.space[9], CAPTION_Y).setShadow(1, 2, theme.colors.ink, 4);
    this.add(this.caption);
    scene.add.existing(this);
    scene.scale.on('resize', this.repaint, this);
    this.once('destroy', () => {
      scene.scale.off('resize', this.repaint, this);
      for (const s of this.standings.values()) { scene.tweens.killTweensOf(s.root); scene.tweens.killTweensOf(s.dim); }
      for (const p of this.pieces) scene.tweens.killTweensOf(p.root);
    });
  }

  /** What the stage shows now, or null before the first set(). */
  get view(): StageView | null { return this.current; }

  /** The texture behind the page (the script's own picture or the place standing in for it), or null: dark. */
  get backdrop(): string | null { return this.bg?.tex ?? null; }

  /** True when the background is not the script's own picture, so its words are not yet shown. */
  get standIn(): boolean { return this.bg !== null && this.bg.tex !== null && !this.bg.own; }

  /** How many pictures each layer holds now, those still fading out included (published for the checks). */
  get layerCounts(): { bg: number; standings: number; cg: number } {
    return { bg: this.bgLayer.length, standings: this.standLayer.length, cg: this.cgLayer.length };
  }

  /** Where the CG lies whole now (world px), or null while no CG is up (published for the checks). */
  get cgArea(): Rect | null {
    return this.cg?.area ? { ...this.cg.area } : null;
  }

  /** layerCounts packed into one number (8 bits a layer), so a per-frame change check allocates nothing. */
  get layerKey(): number {
    return this.bgLayer.length | (this.standLayer.length << 8) | (this.cgLayer.length << 16);
  }

  /**
   * Shows a page's stage. Only what changed moves: with `animate`, pictures and standings that
   * come or go fade (panelIn / panelOut); without it (skip), everything changes at once.
   */
  set(view: StageView, animate: boolean): this {
    const was = this.current;
    if (!was || view.bg !== was.bg) this.bg = this.putPiece(this.bgLayer, this.bg, view.bg === null ? null : this.picture('bg', view.bg), animate);
    if (!was || view.cg !== was.cg) this.cg = this.putPiece(this.cgLayer, this.cg, view.cg === null ? null : this.picture('cg', view.cg), animate);

    const m = this.theme.motion, tw = this.scene.tweens;
    const next = new Map(view.portraits.map(p => [p.char, p] as const));
    for (const [char, s] of this.standings) {
      if (next.has(char)) continue;
      this.standings.delete(char);
      tw.killTweensOf(s.root);
      tw.killTweensOf(s.dim);
      if (animate) tw.add({ targets: s.root, alpha: 0, duration: m.panelOut.ms, ease: m.panelOut.ease, onComplete: () => s.root.destroy() });
      else s.root.destroy();
    }
    for (const v of view.portraits) {
      let s = this.standings.get(v.char);
      const x = SLOT.cx[v.pos];
      const dim = v.lit ? 0 : 1;
      if (!s) {
        s = this.standing(v);
        this.standings.set(v.char, s);
        s.dim.v = dim;
        if (animate) {
          s.root.setAlpha(0);
          tw.add({ targets: s.root, alpha: 1, duration: m.panelIn.ms, ease: m.panelIn.ease });
        }
      } else if (s.view.pos !== v.pos) {
        // someone came or went: slide to the new slot (breathing keeps going: it tweens scale)
        s.slide?.remove();
        s.slide = null;
        if (animate) s.slide = tw.add({ targets: s.root, x, duration: m.panelIn.ms, ease: m.panelIn.ease });
        else s.root.setX(x);
      }
      if (v.pose !== s.view.pose) s.paint = this.dress(s.root, v); // a new pose or face: swapped at once
      s.view = v;
      const st = s;
      tw.killTweensOf(st.dim);
      if (animate && st.dim.v !== dim) {
        tw.add({ targets: st.dim, v: dim, duration: m.panelOut.ms, ease: m.panelOut.ease, onUpdate: () => st.paint(st.dim.v) });
      } else st.dim.v = dim;
      st.paint(st.dim.v);
    }
    // The speaker in front: lit standings are brought up after the dimmed ones.
    for (const v of view.portraits) if (v.lit) this.standLayer.bringToTop(this.standings.get(v.char)!.root);
    this.standLayer.setVisible(view.cg === null);
    this.caption.setText(view.direction ?? '');
    this.current = { bg: view.bg, cg: view.cg, direction: view.direction ?? null, portraits: view.portraits.map(p => ({ ...p })) };
    return this;
  }

  // --- pieces --------------------------------------------------------------------------------

  /**
   * Puts `next` over `old`: `next` fades in and then `old` goes; with no `next`, `old` fades out.
   * `old` may still be fading in over the pictures before it, whose drop waits on that fade's
   * onComplete — which killTweensOf never fires. So `old` is shown whole at once and every other
   * picture in the layer goes now: all of them lie under `old`, so nothing visible is lost and
   * no picture is left behind, however fast the pages turn. (Without `old`, the layer holds only
   * pictures fading out, and each of those drops itself.)
   */
  private putPiece(layer: Phaser.GameObjects.Container, old: Piece | null, next: Piece | null, animate: boolean): Piece | null {
    const m = this.theme.motion, tw = this.scene.tweens;
    const drop = (p: Piece): void => { this.pieces.delete(p); tw.killTweensOf(p.root); p.root.destroy(); };
    if (old) {
      tw.killTweensOf(old.root);
      old.root.setAlpha(1);
      for (const p of this.pieces) if (p !== old && p.root.parentContainer === layer) drop(p);
    }
    if (next) {
      layer.add(next.root);
      if (animate && old) {
        next.root.setAlpha(0);
        tw.add({ targets: next.root, alpha: 1, duration: m.panelIn.ms, ease: m.panelIn.ease, onComplete: () => drop(old) });
      } else if (animate) {
        next.root.setAlpha(0);
        tw.add({ targets: next.root, alpha: 1, duration: m.panelIn.ms, ease: m.panelIn.ease });
      } else if (old) {
        drop(old);
      }
    } else if (old) {
      if (animate) tw.add({ targets: old.root, alpha: 0, duration: m.panelOut.ms, ease: m.panelOut.ease, onComplete: () => drop(old) });
      else drop(old);
    }
    return next;
  }

  /** A background or CG: the art when it is loaded, else its placeholder. */
  private picture(kind: 'bg' | 'cg', key: string): Piece {
    const scene = this.scene, t = this.theme, col = t.colors, sp = t.space;
    const root = scene.add.container(0, 0);
    let paint: () => void;
    let area: Rect | null = null;
    const own = kind === 'bg' ? backdropArt(key, this.art) : this.art(key);
    const tex = own ?? (kind === 'bg' && !isDark(key) ? stageTexture(scene, placeOf(key) ?? 'redevelopment') : null);
    if (tex && kind === 'cg') {
      // The soft copy fills the view; the picture lies whole on it.
      const soft = scene.add.image(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h / 2, this.softCopy(tex));
      const img = scene.add.image(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h / 2, tex);
      root.add([soft, img]);
      paint = () => {
        const v = viewArea(scene), r = area = containRect(img.width, img.height, v);
        img.setPosition(r.x + r.w / 2, r.y + r.h / 2).setScale(r.w / img.width);
        soft.setPosition(v.x + v.w / 2, v.y + v.h / 2).setScale(Math.max(v.w / soft.width, v.h / soft.height));
      };
    } else if (tex) {
      const img = scene.add.image(SAFE.x + SAFE.w / 2, SAFE.y + SAFE.h / 2, tex);
      root.add(img);
      paint = () => { img.setScale(coverScale(img.width, img.height, viewArea(scene))); };
    } else {
      const g = scene.add.graphics();
      root.add(g);
      if (kind === 'cg') {
        const label = addText(scene, t, 'caption', `CG · ${key}`, col.gold).setPosition(sp[9], CAPTION_Y + sp[7]);
        const size = addText(scene, t, 'numberSmall', `${CANVAS.w} × ${CANVAS.h}`, col.textDim)
          .setPosition(sp[9], label.y + label.height);
        root.add([label, size]);
      }
      paint = () => { if (kind === 'bg') this.paintBg(g); else area = this.paintCg(g); };
    }
    const piece: Piece = { root, paint: () => { paint(); piece.area = area; }, tex, own: own !== null, area };
    piece.paint();
    this.pieces.add(piece);
    return piece;
  }

  /** A dark page: the night over the whole view. */
  private paintBg(g: Phaser.GameObjects.Graphics): void {
    const v = viewArea(this.scene), col = this.theme.colors;
    g.clear().fillStyle(hexToInt(col.ink)).fillRect(v.x, v.y, v.w, v.h);
  }

  /** CG placeholder: the 2560x1440 canvas shown whole as a CG is (containRect), its corners marked in gold. */
  private paintCg(g: Phaser.GameObjects.Graphics): Rect {
    const v = viewArea(this.scene), t = this.theme, col = t.colors, sh = t.shape;
    const canvas: Rect = containRect(CANVAS.w, CANVAS.h, v);
    g.clear();
    g.fillStyle(hexToInt(col.bg)).fillRect(v.x, v.y, v.w, v.h);
    g.fillStyle(hexToInt(mix(col.bg, col.panelEdge, CG_TONE))).fillRect(canvas.x, canvas.y, canvas.w, canvas.h);
    // Corner marks of the canvas, a gap in from its edge.
    const k = t.space[5], arm = t.space[6];
    g.lineStyle(sh.edge, hexToInt(col.gold), 1 - sh.frameLineAlpha);
    const r = { x: canvas.x + k, y: canvas.y + k, w: canvas.w - 2 * k, h: canvas.h - 2 * k };
    for (const [x, y, dx, dy] of [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]]) {
      g.strokePoints(vecs([{ x: x + dx * arm, y }, { x, y }, { x, y: y + dy * arm }]), false);
    }
    return canvas;
  }

  /**
   * The soft, darkened copy of CG `key` that fills the view round it (SOFT), painted once while the
   * story is open and named `<key>~soft`; the scene that loaded the CG lets it go with the CG
   * (StoryScene). Falls back to the plain night when the picture's pixels cannot be read.
   */
  private softCopy(key: string): string {
    const name = `${key}~soft`, textures = this.scene.textures;
    if (textures.exists(name)) return name;
    const src = textures.get(key).getSourceImage() as CanvasImageSource & { width: number; height: number };
    const w = src.width, h = src.height;
    if (!(w > 0 && h > 0)) return '__DEFAULT';
    const small = document.createElement('canvas'), big = document.createElement('canvas');
    small.width = SOFT.small;
    small.height = Math.max(1, Math.round((SOFT.small * h) / w));
    big.width = SOFT.w;
    big.height = Math.max(1, Math.round((SOFT.w * h) / w));
    const sc = small.getContext('2d')!, bc = big.getContext('2d')!;
    sc.imageSmoothingQuality = 'high';
    sc.drawImage(src, 0, 0, small.width, small.height);
    bc.imageSmoothingQuality = 'high';
    bc.filter = `blur(${SOFT.blur}px)`;
    // Drawn a little past the edges so the blur does not pull the night in at the sides.
    const m = SOFT.blur * 2;
    bc.drawImage(small, -m, -m, big.width + 2 * m, big.height + 2 * m);
    bc.filter = 'none';
    bc.fillStyle = rgba(this.theme.colors.bg, this.theme.shape.cgSurroundDim);
    bc.fillRect(0, 0, big.width, big.height);
    textures.addCanvas(name, big);
    return name;
  }

  /** Repaints the full-view pictures for a new view size. */
  private repaint(): void {
    for (const p of this.pieces) p.paint();
  }

  // --- standings -----------------------------------------------------------------------------

  /** A standing in its slot, breathing from its feet. */
  private standing(v: StandingView): Standing {
    const root = this.scene.add.container(SLOT.cx[v.pos], SLOT.y + SLOT.h);
    this.standLayer.add(root);
    const m = this.theme.motion.idleBreath;
    this.scene.tweens.add({ targets: root, scale: IDLE_BREATH_SCALE, duration: m.ms / 2, ease: m.ease, yoyo: true, repeat: -1 });
    return { view: v, root, paint: this.dress(root, v), dim: { v: 0 }, slide: null };
  }

  /**
   * Fills a standing's root with its picture for `v` — the art when loaded, else a labelled bust —
   * replacing what it held. Returns how to draw it darkened by `dim` (0 lit .. 1 standingDim).
   */
  private dress(root: Phaser.GameObjects.Container, v: StandingView): (dim: number) => void {
    const scene = this.scene, t = this.theme, col = t.colors, sh = t.shape;
    root.removeAll(true);
    const tex = this.art(portraitKey(v.char, v.pose ?? undefined)) ?? this.art(portraitKey(v.char));
    if (tex) {
      const img = scene.add.image(0, -SLOT.h, tex).setOrigin(0.5, 0);
      img.setScale(SLOT.w / img.width);
      root.add(img);
      // Covered with bg at standingDim: a multiply tint from white (Phaser's "no tint", not a
      // palette colour) toward bg.
      return dim => { img.setTint(hexToInt(mix('#FFFFFF', col.bg, dim * sh.standingDim))); };
    }
    const g = addFigure(scene, t, v.char, -SLOT.w / 2, -SLOT.h, SLOT.w, SLOT.h);
    const cy = -SLOT.h + CHEST * SLOT.h;
    const name = addText(scene, t, 'labelSmall', v.name, col.text).setOrigin(0.5, 1).setPosition(0, cy);
    const pose = addText(scene, t, 'caption', '', col.textDim).setOrigin(0.5, 0).setPosition(0, cy + t.space[1]);
    root.add([g, name, pose]);
    return dim => {
      const k = dim * sh.standingDim;
      g.setTint(hexToInt(mix('#FFFFFF', col.bg, k)));
      name.setColor(mix(col.text, col.bg, k));
      pose.setColor(mix(col.textDim, col.bg, k));
    };
  }
}
