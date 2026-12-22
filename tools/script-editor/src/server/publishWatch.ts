// Which publish this app asked for last (spec 2026-12-21-script-server-design §6). The editor's
// 수정 완료 and the library's 모두 올리기 both start one, and the library shows how it goes, so what
// was asked is kept here, not in either screen. Lives as long as the page.
import type { PublishRun } from './client';

/** When a publish was asked for (ms), and the newest run seen before that (null: none seen). */
export type Asked = { at: number; after: number | null };

/** A publish counts as ours when GitHub made it after we asked, give or take clock drift. */
const DRIFT_MS = 120_000;
/** How long the library waits for a publish it asked for. */
export const GIVE_UP_MS = 15 * 60_000;

let asked: Asked | null = null;
let seen: number | null = null;

/** Notes a run the server told of, so a publish asked for later is not taken for it. */
export function noteRun(run: PublishRun | null): void {
  if (run && (seen === null || run.number > seen)) seen = run.number;
}

/** Notes that a publish was just started. */
export function noteAsked(now = Date.now()): void {
  asked = { at: now, after: seen };
}

/** The publish asked for last, or null. */
export function lastAsked(): Asked | null {
  return asked;
}

/**
 * True while the library should keep asking how the publish goes: the newest run is still going, or
 * the one asked for has not shown up yet (GitHub lists it a few seconds after it was asked for).
 * @example publishing({ at: now, after: 10 }, { number: 10, status: 'completed', … }, now) // true: run 11 is not there yet
 */
export function publishing(a: Asked | null, run: PublishRun | null, now = Date.now()): boolean {
  if (run && run.status !== 'completed') return true;
  if (!a || now - a.at >= GIVE_UP_MS) return false;
  const ours = run !== null && (a.after !== null ? run.number > a.after : Date.parse(run.created) >= a.at - DRIFT_MS);
  return !ours;
}

/** Forgets everything (tests). */
export function resetPublishWatch(): void {
  asked = null;
  seen = null;
}
