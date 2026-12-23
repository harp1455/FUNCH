// The note shown once after the game reloaded to show a new content release (src/core/contentApply.ts):
// one quiet line at the top of the screen for a few seconds. Plain HTML over the canvas like the
// save notice (src/platform/saveNotice.ts), a little lower so the two never cover each other; it
// never takes a tap.
import type { Theme } from '../ui/theme';

/** What the note says. */
export const CONTENT_NOTE_TEXT = '새 콘텐츠를 적용했어요';

/** How long the note stays (ms) before it goes. */
const SHOW_MS = 3000;

const NOTE_ID = 'content-note';

/**
 * Shows the note for SHOW_MS, then removes it. Colours and type come from the theme.
 * @example showContentNote(theme);
 */
export function showContentNote(theme: Theme): void {
  document.getElementById(NOTE_ID)?.remove();
  const el = document.createElement('div');
  el.id = NOTE_ID;
  el.setAttribute('role', 'status');
  const c = theme.colors;
  Object.assign(el.style, {
    position: 'fixed', left: '50%', top: 'calc(48px + env(safe-area-inset-top))', transform: 'translateX(-50%)',
    zIndex: '21', pointerEvents: 'none', padding: '6px 14px 6px 12px', maxWidth: '86vw',
    font: `600 13px/1.4 ${theme.fonts.body}`, color: c.text, background: `${c.panel}EE`,
    border: `1px solid ${c.panelEdge}`, borderLeft: `3px solid ${c.accent}`, whiteSpace: 'nowrap',
  });
  el.textContent = CONTENT_NOTE_TEXT;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), SHOW_MS);
}

/**
 * True while the note is on screen (a notice over the game waits until it has gone).
 * @example if (!contentNoteShowing()) openNotice();
 */
export function contentNoteShowing(): boolean {
  return document.getElementById(NOTE_ID) !== null;
}
