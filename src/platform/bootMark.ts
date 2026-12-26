// The boot mark: the FUNCH wordmark and '불러오는 중' that index.html draws on the navy before any
// script runs (#boot-mark), so the wait from the first paint to the first screen is never a black
// page (design 2026-12-26 §3.1). It lies over the canvas and takes the taps while it is up.
//   - Boot hides it right before it draws something of its own (the 19+ question, the first
//     download, the error line) and right before it starts the first screen.
//   - Boot shows it again while it waits with nothing of its own on screen.
// It is hidden, never taken out of the page, and hidden at once: every screen wipes in from the
// same navy, so nothing has to fade. The page's own inline script watches `hidden`: after 20 s up
// the words change to say the wait is long, and that count starts over each time the mark shows
// again. A page without the mark (a unit test, another page) is left alone.

/** The mark's element id in index.html. */
export const BOOT_MARK_ID = 'boot-mark';

/** Where the mark is looked for: the page's document, or a stand-in in a test. */
export type BootMarkPage = Pick<Document, 'getElementById'>;

/** The page this code runs in, or undefined where there is none (Node). */
function ownPage(): BootMarkPage | undefined {
  return typeof document === 'undefined' ? undefined : document;
}

/** Sets the mark's `hidden`; nothing happens on a page without the mark. */
function setHidden(page: BootMarkPage | undefined, hidden: boolean): void {
  const mark = page?.getElementById(BOOT_MARK_ID);
  if (mark) mark.hidden = hidden;
}

/**
 * Hides the boot mark at once. Call it right before Boot draws a screen of its own or starts the
 * first scene. Safe to call twice, and where the page has no mark.
 * @example hideBootMark(); this.scene.start('Title');
 */
export function hideBootMark(page: BootMarkPage | undefined = ownPage()): void {
  setHidden(page, true);
}

/**
 * Shows the boot mark again, with its first words and its 20 s count started anew (the page's
 * inline script does both when `hidden` comes off). Call it when Boot goes back to waiting with
 * nothing of its own on screen. Safe to call twice, and where the page has no mark.
 * @example await confirmAdult(store); showBootMark(); // Boot loads on, under the mark
 */
export function showBootMark(page: BootMarkPage | undefined = ownPage()): void {
  setHidden(page, false);
}
