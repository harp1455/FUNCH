// UiKit: a dev-only gallery of the themed UI kit (Task 11), reached with ?scene=UiKit. Players
// never see it. It shows the four Button variants (exactly four Buttons are registered; the
// ghost one toggles the primary's disabled state), both Panel variants, the ResourceBar and a
// DialogueBox playing a three-line sample, with the Backlog behind its 로그 control. Everything
// sits inside SAFE; only the background bleeds to the view edges. What happens is published as
// window.game.state.uiKit for the Playwright checks. Buttons and the default Panel are made at
// the origin and then moved, with setPosition or with copyPosition from a Vector4, as a screen
// may: Phaser's Transform writes a position axis named `w` either way, and the checks see that
// the face sizes (faceW / faceH) come through untouched.
import * as Phaser from 'phaser';
import { vecs } from '../ui/draw';
import type { ScriptLine } from '../core/types';
import { Backlog } from '../ui/Backlog';
import { Button, type ButtonVariant } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { DialogueBox } from '../ui/DialogueBox';
import { SAFE, centerCamera, gridSpan, gridX, slots, viewArea, type Rect } from '../ui/layout';
import { Panel } from '../ui/Panel';
import { ResourceBar } from '../ui/ResourceBar';
import { HAIRLINE } from '../ui/shapes';
import { addText, formatNumber } from '../ui/text';
import { loadTheme, type Theme } from '../ui/theme';
import { publishState } from './hookState';

/** Dev fixture, not game content: a short, non-explicit exchange to exercise the box. */
const SAMPLE: readonly ScriptLine[] = [
  { speaker: '카이', text: '늦었군. 오늘 밤 토벌은 셋이서 간다. 뒤처지면 내가 업고 뛸 테니, 숨 고르는 소리만 내지 마.' },
  { text: '폐역 지하에서 바람이 거꾸로 불어 올라왔다. 누군가 먼저 불을 켜 둔 것 같았다. 녹슨 개찰구 너머, 꺼졌어야 할 안내등 하나가 아직 깜박이고 있었다.' },
  { speaker: '렌', text: '선봉은 내가 선다. 너는 뒤에서 숫자나 세고 있어.' },
];
const TITLES: Record<string, string> = { 카이: '토벌대 선봉', 렌: '토벌대 후위' };
/** Dev fixture: the wallet the gallery starts with and what one primary tap adds. */
const START_CURRENCY = 12480;
const TAP_REWARD = 1200;

/** The four variants this gallery shows (the plate lives in the top bands of real screens). */
type KitVariant = Exclude<ButtonVariant, 'plate'>;
type Taps = Record<KitVariant, number>;

/** The UI kit gallery. */
export class UiKitScene extends Phaser.Scene {
  private theme!: Theme;
  private buttons!: Record<KitVariant, Button>;
  private registered: Button[] = [];
  private taps: Taps = { primary: 0, secondary: 0, ghost: 0, danger: 0 };
  private panels!: { default: Panel; selected: Panel; inset: Panel };
  private wallet!: ResourceBar;
  private box!: DialogueBox;
  private log!: Backlog;
  private readout!: Record<'primary' | 'secondary' | 'danger', Phaser.GameObjects.Text>;
  private labels: Phaser.GameObjects.Text[] = [];
  private bg?: Phaser.GameObjects.Graphics;
  private line = 0;
  private seen: ScriptLine[] = [];

  constructor() { super('UiKit'); }

  create(): void {
    this.theme = loadTheme();
    this.registered = [];
    this.labels = [];
    this.taps = { primary: 0, secondary: 0, ghost: 0, danger: 0 };
    this.line = 0;
    this.seen = [];
    this.bg = undefined; // a restart destroyed the last one
    const t = this.theme, col = t.colors, sp = t.space;
    centerCamera(this);
    this.drawBackground();
    this.scale.on('resize', this.drawBackground, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.drawBackground, this));

    // Top band: the screen title on the left, the wallet in its fixed slot on the right.
    const title = this.label('subheading', 'UI 부품', col.text, gridX(t, 0), 20);
    this.label('caption', '개발용 갤러리 · 야간 단련장 v0.1', col.textDim, title.x + title.width + sp[7], 36);
    this.wallet = new ResourceBar(this, { currency: START_CURRENCY, theme: t });

    // 01 Buttons: one row, centred on one line, each with what it is above it.
    const mid = 208 + t.sizes.buttonH / 2;
    this.section('01', '버튼 — 모양이 위계다', 112);
    const place = (variant: KitVariant, x: number, label: string, note: string, onTap: () => void): Button => {
      this.label('caption', note, col.textDim, x, 168);
      const b = new Button(this, 0, 0, { label, variant, onTap, theme: t, ...(variant === 'primary' ? { sub: '토벌 2/3' } : {}) });
      const y = mid - b.faceH / 2;
      if (variant === 'secondary' || variant === 'danger') b.copyPosition(new Phaser.Math.Vector4(x, y, 0, 0));
      else b.setPosition(x, y);
      this.registered.push(b);
      return b;
    };
    this.buttons = {
      primary: place('primary', gridX(t, 0), '출격', '주 · 칼날', () => {
        this.taps.primary += 1;
        this.wallet.setCurrency(this.wallet.currency + TAP_REWARD);
      }),
      secondary: place('secondary', gridX(t, 0) + t.sizes.primaryW + sp[7], '다시 토벌', '보조 · 꼬리표', () => { this.taps.secondary += 1; }),
      ghost: place('ghost', gridX(t, 0) + t.sizes.primaryW + t.sizes.secondaryW + 2 * sp[7], '잠금', '고스트 · 밑줄', () => {
        this.taps.ghost += 1;
        this.buttons.primary.setDisabled(!this.buttons.primary.disabled);
        this.buttons.ghost.setSelected(this.buttons.primary.disabled);
      }),
      danger: place('danger', gridX(t, 0) + t.sizes.primaryW + t.sizes.secondaryW + t.sizes.ghostW + 3 * sp[7] + sp[8], '토벌 포기', '위험 · 홈 — 길게 눌러 확정', () => { this.taps.danger += 1; }),
    };

    // 02 Panels: a goal card in the default frame; a selected (gold) frame with an inset well
    // sunk into it, holding the input readout.
    this.section('02', '판 — 기본 · 선택 · 오목', 352);
    const py = 408, ph = 216;
    const record = new Panel(this, gridX(t, 4), py, gridSpan(t, 8), ph, { variant: 'default', selected: true, theme: t });
    this.panels = {
      default: new Panel(this, 0, 0, gridSpan(t, 4), ph, { variant: 'default', theme: t }).copyPosition(new Phaser.Math.Vector4(gridX(t, 0), py, 0, 0)),
      selected: record,
      inset: this.fillRecord(record),
    };
    this.fillGoalCard(this.panels.default);

    // The dialogue box at its fixed place. Its controls sit just above it here, clear of the
    // wallet that shares their top-band spot in this gallery.
    const s = slots(t);
    this.box = new DialogueBox(this, t, {
      titleOf: speaker => TITLES[speaker],
      controlsAt: { x: s.dialogueControls.x, y: s.dialogue.y - sp[5] - t.sizes.ghostH },
      onNext: () => this.nextLine(),
      onBacklog: () => { this.box.setPaused(true); this.log.open(this.seen); },
    });
    this.log = new Backlog(this, t);
    this.log.onClose = () => this.box.setPaused(false);
    this.showLine(0);

    this.events.on('update', this.publish, this);
    this.events.once('shutdown', () => this.events.off('update', this.publish, this));
    this.publish();
  }

  // --- gallery content ---------------------------------------------------------------------

  private nextLine(): void {
    this.showLine((this.line + 1) % SAMPLE.length);
  }

  private showLine(i: number): void {
    this.line = i;
    this.seen.push(SAMPLE[i]);
    this.box.show(SAMPLE[i]);
  }

  private fillGoalCard(p: Panel): void {
    const t = this.theme, col = t.colors, sp = t.space, c = p.content();
    const chapter = addText(this, t, 'numberSmall', 'CHAPTER 01', col.gold).setPosition(c.x, c.y);
    const name = addText(this, t, 'subheading', '잿빛 승강장', col.text).setPosition(c.x, chapter.y + chapter.height + sp[3]);
    const next = addText(this, t, 'body', '다음 — 토벌 2 / 3', col.textDim).setPosition(c.x, name.y + name.height + sp[2]);
    // Progress diamonds, right-aligned: done (filled gold), next (gold outline), later (edge outline).
    const g = this.add.graphics();
    const r = sp[2], cy = next.y + next.height / 2, steps = [col.gold, col.gold, col.panelEdge];
    const start = c.x + c.w - steps.length * 2 * r - (steps.length - 1) * sp[2];
    steps.forEach((hex, i) => {
      const cx = start + r + i * (2 * r + sp[2]);
      const pts = [{ x: cx, y: cy - r }, { x: cx + r, y: cy }, { x: cx, y: cy + r }, { x: cx - r, y: cy }];
      if (i === 0) g.fillStyle(hexToInt(hex)).fillPoints(vecs(pts), true);
      else g.lineStyle(t.shape.edge, hexToInt(hex)).strokePoints(vecs(pts), true, true);
    });
    p.add([chapter, name, next, g]);
  }

  /** The selected frame: a caption, then an inset well with one cell per counted input. */
  private fillRecord(frame: Panel): Panel {
    const t = this.theme, col = t.colors, sp = t.space, c = frame.content();
    const head = addText(this, t, 'caption', '입력 기록 — 이 갤러리에서 일어난 일', col.textDim).setPosition(c.x, c.y);
    const wy = head.y + head.height + sp[3];
    const well = new Panel(this, c.x, wy, c.w, c.y + c.h - wy, { variant: 'inset', theme: t });
    frame.add([head, well]);
    const cells: ['primary' | 'secondary' | 'danger', string][] = [['primary', '출격 탭'], ['secondary', '다시 토벌 탭'], ['danger', '토벌 포기 확정']];
    const wc = well.content(), cw = wc.w / cells.length, cy = well.faceH / 2;
    const rules = this.add.graphics().lineStyle(HAIRLINE, hexToInt(col.panelEdge));
    this.readout = {} as Record<'primary' | 'secondary' | 'danger', Phaser.GameObjects.Text>;
    cells.forEach(([key, name], i) => {
      // Cells split by hairlines, a gutter of space either side of each line.
      const x0 = wc.x + i * cw, pad = i > 0 ? sp[5] : 0;
      if (i > 0) rules.lineBetween(Math.round(x0) + HAIRLINE / 2, wc.y, Math.round(x0) + HAIRLINE / 2, wc.y + wc.h);
      const l = addText(this, t, 'body', name, col.textDim).setOrigin(0, 0.5).setPosition(x0 + pad, cy);
      this.readout[key] = addText(this, t, 'numberLarge', '0', col.accent2).setOrigin(1, 0.5).setPosition(x0 + cw - sp[5], cy);
      well.add([l, this.readout[key]]);
    });
    well.add(rules);
    return well;
  }

  private section(no: string, name: string, y: number): void {
    const t = this.theme, col = t.colors, x = gridX(t, 0);
    const n = this.label('numberStat', no, col.accent, x, y);
    this.label('label', name, col.text, x + n.width + t.space[4], y);
  }

  private label(token: Parameters<typeof addText>[2], text: string, color: string, x: number, y: number): Phaser.GameObjects.Text {
    const o = addText(this, this.theme, token, text, color).setPosition(x, y);
    this.labels.push(o);
    return o;
  }

  /** The night backdrop over the whole view, with faint 12° rules and the safe area's corners. */
  private drawBackground(): void {
    const t = this.theme, col = t.colors, sh = t.shape;
    const v = viewArea(this);
    this.bg ??= this.add.graphics().setDepth(-1);
    const g = this.bg.clear();
    g.fillStyle(hexToInt(col.bg)).fillRect(v.x, v.y, v.w, v.h);
    const lean = v.h * Math.tan((sh.slantDeg * Math.PI) / 180);
    const pitch = t.space[11];
    g.lineStyle(HAIRLINE, hexToInt(col.panelEdge), sh.frameLineAlpha / 2);
    for (let x = v.x - lean; x < v.x + v.w + lean; x += pitch) g.lineBetween(x + lean, v.y, x, v.y + v.h);
    const k = t.space[5];
    g.lineStyle(sh.edge, hexToInt(col.panelEdge));
    for (const [x, y, dx, dy] of [[0, 0, 1, 1], [SAFE.w, 0, -1, 1], [0, SAFE.h, 1, -1], [SAFE.w, SAFE.h, -1, -1]]) {
      g.strokePoints(vecs([{ x: x + dx * k, y }, { x, y }, { x, y: y + dy * k }]), false);
    }
  }

  // --- checks ------------------------------------------------------------------------------

  private publish(): void {
    const b = this.buttons, rect = (x: Button): Rect => ({ x: x.x, y: x.y, w: x.faceW, h: x.faceH });
    this.readout.primary.setText(formatNumber(this.taps.primary));
    this.readout.secondary.setText(formatNumber(this.taps.secondary));
    this.readout.danger.setText(formatNumber(this.taps.danger));
    const bounds: { name: string; rect: Rect }[] = [
      ...(Object.keys(b) as KitVariant[]).map(k => ({ name: `button.${k}`, rect: b[k].bounds() })),
      { name: 'panel.default', rect: this.panels.default.bounds() },
      { name: 'panel.selected', rect: this.panels.selected.bounds() },
      { name: 'panel.inset', rect: this.panels.inset.bounds() },
      { name: 'resourceBar', rect: this.wallet.bounds() },
      { name: 'dialogueBox', rect: this.box.bounds() },
      { name: 'backlog', rect: this.log.bounds() },
      ...this.labels.map((o, i) => {
        const r = o.getBounds();
        return { name: `label.${i}`, rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
      }),
    ];
    publishState(this, 'uiKit', {
      buttons: this.registered.length,
      taps: { ...this.taps },
      primaryDisabled: b.primary.disabled,
      currency: this.wallet.currency,
      targets: {
        primary: rect(b.primary), secondary: rect(b.secondary), ghost: rect(b.ghost), danger: rect(b.danger),
        dialogue: slots(this.theme).dialogue,
        backlog: this.box.controlBounds('log'),
        auto: this.box.controlBounds('auto'),
        skip: this.box.controlBounds('skip'),
        hide: this.box.controlBounds('hide'),
      },
      dialogue: { index: this.line, length: SAMPLE[this.line].text.length, ...this.box.status() },
      backlogOpen: this.log.isOpen,
      bounds,
    });
  }
}
