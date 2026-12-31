// The new-event notice over the lobby (spec D10): once per event on a device, the lobby says a
// season has opened. The event's picture on a wide card with its phase and the time left over the
// card's foot, its title, its line and its period in Korean time, then 닫기 and 보러 가기 (the
// event hub for it). Which events were announced already is kept apart from the save
// (src/platform/eventsSeen.ts); when it may show is contentWatch.ts announceEventWhenSafe's.
import type * as Phaser from 'phaser';
import { PHASE_NAMES } from '../core/eventHub';
import { eventPhase, timeLeftText } from '../core/events';
import { eventPeriodText } from '../core/eventViews';
import type { ContentPack, EventDef } from '../core/types';
import { Button } from '../ui/Button';
import { SAFE, type Rect } from '../ui/layout';
import { Modal } from '../ui/Modal';
import { addText, ellipsize } from '../ui/text';
import type { Theme } from '../ui/theme';
import { addEventCard, addPill, phaseColor, pillWidth } from './eventLook';

/** What the lobby publishes about the notice (window.game.state.lobby.notice). */
export type EventNoticeView = {
  eventId: string;
  title: string;
  period: string;
  left: string;
  /** 보러 가기 and 닫기. */
  go: { rect: Rect; enabled: boolean };
  close: { rect: Rect; enabled: boolean };
};

/** The popup's left edge and width, the card's height, and its two buttons' widths. */
const RECT = { x: 440, w: 1040 } as const;
const CARD_H = 400;
const BUTTONS = { closeW: 280, goW: 360 } as const;

/** The notice for one event. */
export class EventNoticePopup {
  readonly modal: Modal;
  private readonly go: Button;
  private readonly close: Button;
  private readonly title: string;
  private readonly period: string;
  private readonly left: string;

  /**
   * Opens the notice for `ev` at `now` (ctx.clock.now()).
   * @param onGo 보러 가기: the caller opens the event hub (the popup has started closing)
   * @param onClose called once the popup has closed, by either button
   * @example this.notice = new EventNoticePopup(this, theme, pack, ev, ctx.clock.now(), () => this.go('Event', { eventId: ev.id }), () => { this.notice = null; });
   */
  constructor(
    scene: Phaser.Scene,
    theme: Theme,
    pack: ContentPack,
    private readonly ev: EventDef,
    now: number,
    onGo: () => void,
    onClose: () => void,
  ) {
    const t = theme, col = t.colors, sp = t.space;
    const line = (token: keyof Theme['text']): number => Math.round(t.text[token].size * t.text[token].lineHeight);
    const words = (ev.text ? line('body') + sp[1] : 0) + line('caption');
    const h = 2 * sp[6] + line('caption') + sp[2] + line('subheading') + sp[5] + CARD_H + sp[5] + words + sp[6] + t.sizes.buttonH;
    const inner = RECT.w - 2 * sp[6];
    this.title = ellipsize(scene, t, 'subheading', ev.title, inner);
    this.period = eventPeriodText(ev);
    this.left = timeLeftText(ev, now);
    this.modal = new Modal(scene, { x: RECT.x, y: Math.round((SAFE.h - h) / 2), w: RECT.w, h }, {
      title: this.title, eyebrow: '새 이벤트', closeLabel: null, theme: t, onClose,
    });
    const c = this.modal.contentRect();

    // The picture, with the phase and the time left over its foot.
    const card = addEventCard(scene, t, pack, ev, c.x, c.y, c.w, CARD_H);
    const phase = eventPhase(ev, now), tone = phaseColor(t, phase);
    const pill = addPill(scene, t, sp[5], 0, PHASE_NAMES[phase], tone, 'solid', 'labelSmall');
    const pillH = pill.getData('pillH') as number;
    pill.setY(CARD_H - sp[5] - pillH);
    const left = addText(scene, t, 'numberStat', this.left, tone).setOrigin(0, 0.5)
      .setPosition(sp[5] + pillWidth(pill) + sp[4], pill.y + pillH / 2).setShadow(1, 2, col.ink, 4);
    card.add([pill, left]);

    // Its line and its period.
    let y = c.y + CARD_H + sp[5];
    const parts: Phaser.GameObjects.GameObject[] = [card];
    if (ev.text) {
      const text = addText(scene, t, 'body', ellipsize(scene, t, 'body', ev.text, c.w), col.text).setPosition(c.x, y);
      parts.push(text);
      y += line('body') + sp[1];
    }
    parts.push(addText(scene, t, 'caption', this.period, col.textDim).setPosition(c.x, y));

    // 닫기 and 보러 가기 at the foot, right-aligned. Either returns false (nothing happens, no tap
    // sound) while the popup is closing.
    const by = c.y + c.h - t.sizes.buttonH;
    this.go = new Button(scene, c.x + c.w - BUTTONS.goW, by, {
      label: '보러 가기', variant: 'primary', width: BUTTONS.goW, theme: t,
      onTap: () => { if (this.modal.closing) return false; this.modal.close(); onGo(); return true; },
    }).setName('notice-go');
    this.close = new Button(scene, this.go.x - sp[5] - BUTTONS.closeW, by, {
      label: '닫기', variant: 'secondary', width: BUTTONS.closeW, height: t.sizes.buttonH, theme: t,
      onTap: () => { if (this.modal.closing) return false; this.modal.close(); return true; },
    }).setName('notice-close');
    parts.push(this.go, this.close);
    this.modal.panel.add(parts);
  }

  /** What the lobby publishes. */
  view(): EventNoticeView {
    return {
      eventId: this.ev.id, title: this.title, period: this.period, left: this.left,
      go: { rect: this.go.bounds(), enabled: !this.go.disabled && !this.modal.closing },
      close: { rect: this.close.bounds(), enabled: !this.close.disabled && !this.modal.closing },
    };
  }
}
