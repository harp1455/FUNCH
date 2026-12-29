// A seen CG behind the lobby and the care room (통합 할 일 9 §4, spec
// docs/superpowers/specs/2026-12-28-cg-viewing-design.md). The album's 배경으로 picks one
// (Settings.stageCg); a room stands on it while it is in the album and 공공장소 가리기 is off
// (core/album.ts albumStage), else on its own place (ui/stage.ts).
//
// The rooms never hold the whole CG (2560x1440): they show a copy of it, STAGE_COPY, no larger than
// STAGE_MAX, the one picture kept for the backdrop. The copy is drawn from the whole CG when that is
// a texture (the album viewer shows it as the player picks it), else from the picture read off the
// device with the story's two waits (ui/storyArtLoad.ts) into an Image of its own, which is let go as
// soon as it is drawn. One copy is made at a time; a read or a picture that comes back after its
// wait, or once the pick has changed, makes nothing, and every address read is let go. Until the
// copy is ready the room shows its own place. Only the lobby and the care room show the copy, and
// only one scene runs at a time, so a copy is only ever replaced while nothing shows it.
import * as Phaser from 'phaser';
import { albumEntries, albumStage } from '../core/album';
import { params } from '../hook';
import { coverScale, shrinkInto } from '../ui/art';
import type { ArtLoadResult } from '../ui/artLoad';
import { viewArea } from '../ui/layout';
import { stageTexture } from '../ui/stage';
import { loadStoryArt, wallClock } from '../ui/storyArtLoad';
import { getCtx } from './ctx';

/** The texture key of the backdrop's copy; its customData `of` names the CG it was drawn from. */
export const STAGE_COPY = 'stage~cg';

/**
 * The copy's largest size, the CG's shape kept: the safe area's width and a 4:3 tablet's height, so a
 * 2560x1440 CG keeps 1920x1080 (shown about 1.25 times on a 20:9 phone, under the room's veil).
 */
const STAGE_MAX = { w: 1920, h: 1440 } as const;

/** A picture the copy can be drawn from. */
type Source = HTMLImageElement | HTMLCanvasElement;

/**
 * The CG the backdrop's copy holds now, or null when there is none.
 * @example stageCopyOf(this.textures) === 'cg_taeho_gym_01'
 */
export function stageCopyOf(textures: Phaser.Textures.TextureManager): string | null {
  if (!textures.exists(STAGE_COPY)) return null;
  const of = (textures.get(STAGE_COPY).customData as { of?: unknown }).of;
  return typeof of === 'string' ? of : null;
}

/**
 * The CG the rooms stand on now (core/album.ts albumStage over this save's album on this device), or
 * null for the room's own place.
 * @example stagePick(this) // 'cg_taeho_gym_01'
 */
export function stagePick(scene: Phaser.Scene): string | null {
  const ctx = getCtx(scene);
  const entries = albumEntries(ctx.pack, ctx.progress.seenScenes, key => ctx.storyArt.keys.includes(key));
  return albumStage(ctx.settings.stageCg, ctx.settings.cover === 'on', entries);
}

/**
 * Draws the backdrop's copy of CG `key` from `src`, in place of any copy before it (nothing may show
 * that one: see the top of this file). False when `src` has no size or cannot be drawn.
 * @example bakeStageCopy(this.textures, key, this.textures.get(key).getSourceImage() as HTMLImageElement)
 */
export function bakeStageCopy(textures: Phaser.Textures.TextureManager, key: string, src: Source): boolean {
  const w = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const h = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  if (w <= 0 || h <= 0) return false;
  const size = shrinkInto(w, h, STAGE_MAX), canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  const c = canvas.getContext('2d');
  if (!c) return false;
  try {
    c.drawImage(src, 0, 0, canvas.width, canvas.height);
  } catch (e: unknown) {
    console.warn(`stage: no copy of '${key}':`, e);
    return false;
  }
  if (textures.exists(STAGE_COPY)) textures.remove(STAGE_COPY);
  const tex = textures.addCanvas(STAGE_COPY, canvas);
  if (!tex) return false;
  tex.customData = { of: key };
  return true;
}

/** The copy being made, if any: the next one waits for it (one at a time). */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Makes the backdrop's copy of CG `key` (see the top of this file), after any copy being made now.
 * True once the copy holds `key`; false when it is no longer the pick or its picture did not come.
 * Never rejects.
 * @example if (await makeStageCopy(this, 'cg_taeho_gym_01')) show()
 */
export function makeStageCopy(scene: Phaser.Scene, key: string): Promise<boolean> {
  const job = queue.then(() => copyJob(scene, key)).catch((e: unknown) => {
    console.warn('stage: the copy stopped:', e);
    return false;
  });
  queue = job;
  return job;
}

/** One copy: drawn from the whole CG when it is a texture, else read and decoded for it. */
async function copyJob(scene: Phaser.Scene, key: string): Promise<boolean> {
  const textures = scene.textures;
  if (stageCopyOf(textures) === key) return true;
  const wanted = (): boolean => stagePick(scene) === key;
  if (!wanted()) return false;
  if (textures.exists(key)) return bakeStageCopy(textures, key, textures.get(key).getSourceImage() as Source);
  const { storyArt, tuning } = getCtx(scene);
  const artWait = Number(params.get('artWait')) || 0;
  let waiting = true;
  const still = (): boolean => waiting && wanted();
  try {
    await loadStoryArt({
      keys: [key], clock: wallClock, warn: (...args: unknown[]) => console.warn(...args),
      timeoutMs: artWait > 0 ? artWait : tuning.storyArtTimeoutMs,
      retryMs: artWait > 0 ? artWait : tuning.storyArtRetryMs,
      has: k => stageCopyOf(textures) === k,
      read: async some => {
        // The test seam for a slow device (src/env.d.ts); players have none.
        await window.__funchArtDelay?.(some);
        if (!still()) return {};
        const urls = await storyArt.read(some), keep: Record<string, string> = {};
        for (const [k, url] of Object.entries(urls)) {
          if (still()) keep[k] = url;
          else URL.revokeObjectURL(url); // too late, or no longer the pick
        }
        return keep;
      },
      load: (files, waitMs) => decodeInto(textures, files, waitMs, still),
      drop: url => URL.revokeObjectURL(url),
    });
  } finally {
    waiting = false;
  }
  return stageCopyOf(textures) === key;
}

/**
 * Decodes `files` (key to address) in Images of their own and draws each into the backdrop's copy
 * while `wanted` says so, waited on at most `waitMs`; a picture still decoding then is stopped. Each
 * address is let go once its picture is drawn, has failed or was given up, and each Image's picture
 * once it is drawn.
 */
function decodeInto(textures: Phaser.Textures.TextureManager, files: Record<string, string>, waitMs: number, wanted: () => boolean): Promise<ArtLoadResult> {
  const keys = Object.keys(files);
  if (keys.length === 0) return Promise.resolve({ loaded: [], failed: [], timedOut: false });
  return new Promise(resolve => {
    const loaded: string[] = [], failed: string[] = [];
    const decoding = new Map<string, HTMLImageElement>();
    let left = keys.length, over = false;
    const finish = (timedOut: boolean): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      for (const [key, img] of decoding) {
        img.onload = img.onerror = null;
        img.src = '';
        URL.revokeObjectURL(files[key]);
      }
      decoding.clear();
      resolve({ loaded: [...loaded], failed: [...failed], timedOut });
    };
    const timer = setTimeout(() => finish(true), waitMs);
    for (const key of keys) {
      const img = new Image();
      decoding.set(key, img);
      const end = (ok: boolean): void => {
        decoding.delete(key);
        img.onload = img.onerror = null;
        if (!ok) {
          failed.push(key);
          console.warn(`stage: '${key}' did not become a picture`);
        } else if (!over && wanted() && bakeStageCopy(textures, key, img)) loaded.push(key);
        img.src = '';
        URL.revokeObjectURL(files[key]);
        if (--left === 0) finish(false);
      };
      img.onload = () => end(true);
      img.onerror = () => end(false);
      img.src = files[key];
    }
  });
}

/**
 * Stands room backdrop `img` (ui/stage.ts addVeiledStage of place `place`) on the picked CG's copy,
 * or on the place itself: at once when the copy is ready, else the place first and the copy once it
 * is made, while `img` is still up and the pick is still that CG (then `changed` is called). Call
 * it again when the settings change under the room's menu.
 * @example dressStage(this, backdrop, 'dorm', () => this.publish())
 */
export function dressStage(scene: Phaser.Scene, img: Phaser.GameObjects.Image, place: string, changed: () => void): void {
  const up = (): boolean => img.active && img.scene !== undefined;
  const put = (key: string): void => {
    if (!up() || img.texture.key === key) return;
    img.setTexture(key);
    img.setScale(coverScale(img.width, img.height, viewArea(scene)));
  };
  const pick = stagePick(scene);
  if (pick !== null && stageCopyOf(scene.textures) === pick) { put(STAGE_COPY); return; }
  put(stageTexture(scene, place));
  if (pick === null) return;
  void makeStageCopy(scene, pick).then(ok => {
    if (!ok || !up() || stagePick(scene) !== pick || stageCopyOf(scene.textures) !== pick) return;
    put(STAGE_COPY);
    changed();
  });
}

/**
 * What room backdrop `img` shows, for the checks: its texture, the CG when that is the copy, and the
 * CG it should stand on now (stagePick).
 */
export function stageView(scene: Phaser.Scene, img: Phaser.GameObjects.Image): { texture: string; cg: string | null; pick: string | null } {
  const texture = img.texture.key;
  return { texture, cg: texture === STAGE_COPY ? stageCopyOf(scene.textures) : null, pick: stagePick(scene) };
}
