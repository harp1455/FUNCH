// How sizes are written for the player (the content and app downloads). Pure: no Phaser.

const KB = 1024;
const MB = 1024 * 1024;

/**
 * A byte count as the player reads it: whole kilobytes under 1 MB ('512 KB'; anything under 1 KB
 * that is not empty is '1 KB'), megabytes with one decimal from there ('23.4 MB').
 * @example formatBytes(24_536_679) // '23.4 MB'
 */
export function formatBytes(bytes: number): string {
  const n = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (n === 0) return '0 KB';
  // 1023.5 KB and up would round to '1024 KB': it is shown as megabytes instead.
  if (Math.round(n / KB) < KB) return `${Math.max(1, Math.round(n / KB))} KB`;
  return `${(n / MB).toFixed(1)} MB`;
}

/**
 * How far a download is, as '12.3 / 23.4 MB': both numbers in the total's unit, so the line does
 * not change its unit halfway.
 * @example formatProgress(12_897_485, 24_536_679) // '12.3 / 23.4 MB'
 */
export function formatProgress(done: number, total: number): string {
  const t = Number.isFinite(total) && total > 0 ? total : 0;
  const d = Math.min(Math.max(Number.isFinite(done) ? done : 0, 0), t);
  if (Math.round(t / KB) < KB) return `${Math.round(d / KB)} / ${formatBytes(t)}`;
  return `${(d / MB).toFixed(1)} / ${(t / MB).toFixed(1)} MB`;
}

/** A download's percentage, 0..100, whole; 0 when the total is unknown. */
export function percent(done: number, total: number): number {
  if (!(total > 0) || !(done > 0)) return 0;
  return Math.min(100, Math.floor((done * 100) / total));
}
