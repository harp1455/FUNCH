// The save notice: one quiet line at the top of the screen while the game cannot save (G-01, G-02).
// It is plain HTML over the canvas, so every screen shows it without each scene drawing it, and it
// never takes a tap. It shows while writes fail (the saver keeps retrying) and goes away when a
// write works again; when the stored save could not be read at boot it stays for the whole launch.
import type { Theme } from '../ui/theme';

/** Why the notice shows: writes are failing (retrying), or this launch does not save at all. */
export type SaveNoticeState = 'failing' | 'locked';

/** The notice's words for each state. */
export const SAVE_NOTICE_TEXT: Record<SaveNoticeState, string> = {
  failing: '저장하지 못했습니다 · 잠시 뒤 다시 저장합니다',
  locked: '저장 데이터를 읽지 못해 이번 실행은 저장하지 않습니다 · 앱을 다시 켜 주세요',
};

const NOTICE_ID = 'save-notice';

/**
 * Shows the notice for `state`, or removes it for null. Colours and type come from the theme.
 * @example setSaveNotice('failing', theme); setSaveNotice(null, theme);
 */
export function setSaveNotice(state: SaveNoticeState | null, theme: Theme): void {
  let el = document.getElementById(NOTICE_ID);
  if (state === null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = NOTICE_ID;
    el.setAttribute('role', 'status');
    const c = theme.colors;
    Object.assign(el.style, {
      position: 'fixed', left: '50%', top: 'calc(10px + env(safe-area-inset-top))', transform: 'translateX(-50%)',
      zIndex: '21', pointerEvents: 'none', padding: '6px 14px 6px 12px', maxWidth: '86vw',
      font: `600 13px/1.4 ${theme.fonts.body}`, color: c.text, background: `${c.panel}EE`,
      border: `1px solid ${c.panelEdge}`, borderLeft: `3px solid ${c.danger}`, whiteSpace: 'nowrap',
      overflow: 'hidden', textOverflow: 'ellipsis',
    });
    document.body.appendChild(el);
  }
  el.dataset.state = state;
  el.textContent = SAVE_NOTICE_TEXT[state];
}
