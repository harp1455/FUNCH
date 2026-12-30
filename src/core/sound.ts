// The rules of the game's sound (통합 할 일 13, spec docs/superpowers/specs/2026-12-30-sound-design.md):
// how loud each setting plays, which screen plays what (data/sounds.json),
// how many effects may sound at once, and how much decoded sound is kept. The sound files themselves
// come only as content (R2 funch/upload/sound/, src/core/distribution.ts packSound), never in the
// repository; with none installed the game is silent. Pure: no Phaser, no Web Audio; the player that
// plays them is src/platform/sound.ts.
import table from '../../data/sounds.json' with { type: 'json' };
import type { Sound } from './settings';

// A sound's name, and the word that stops the music: kept in the script parser, which the script
// editor copies whole (it may import nothing but types), so the game and the editor read them alike.
export { MUSIC_OFF, SOUND_NAME, soundKey } from './scriptMd';

/**
 * The screens, each with its music (spec rule 7): every screen asks for its own on entry, so what
 * plays never depends on the way there. The augment pick (over the battle) and UiKit ask for none.
 * The story's (`story`) plays while the lines read name none (rule 10, core/story.ts musicAt).
 */
export type MusicScreen = 'title' | 'greet' | 'lobby' | 'party' | 'gallery' | 'album' | 'event' | 'care' | 'run' | 'battle' | 'result' | 'story';

/**
 * The game's moments that sound an effect (spec rule 12; data/sounds.json `sfx`), each by its key; a
 * group's keys share their first word. Several keys may name one file (the two 차례 띠).
 */
export const SFX_KEYS = [
  // the battle: its bands, each landed blow by its kind, the 막기 ring, the cut-ins, 자세 붕괴, a fall
  'battle.start', 'battle.turn.ally', 'battle.turn.enemy',
  'battle.hit.normal', 'battle.hit.crit', 'battle.hit.weak', 'battle.hit.rush', 'battle.hit.block', 'battle.hit.perfect', 'battle.hit.finish',
  'battle.ring', 'battle.ring.miss', 'battle.ult', 'battle.ult.out', 'battle.rally', 'battle.break', 'battle.ko',
  'battle.win', 'battle.lose',
  // the result screen's reveal
  'result.win', 'result.lose', 'result.levelup', 'result.medal', 'result.unlock',
  // the augment pick
  'augment.deal', 'augment.take',
  // a button's tap
  'ui.tap',
] as const;

/** A moment that sounds an effect (`SFX_KEYS`). */
export type SfxKey = (typeof SFX_KEYS)[number];

/** The groups of `SFX_KEYS`: what one screen prepares. */
export type SfxGroup = 'battle' | 'result' | 'augment' | 'ui';

/** What each screen plays and each game moment sounds, by sound name (data/sounds.json: the names to upload). */
export type SoundTable = { music: Record<MusicScreen, string>; sfx: Record<SfxKey, string> };

/** The shipped table (APK base data, never a pack's: a renamed entry needs a new APK). */
export const SOUND_TABLE: SoundTable = table as SoundTable;

/**
 * The sound names of the moments in `groups`, each once, and always the button tap's (every screen's
 * list holds it, so turning 소리 on from 끄기 on any screen decodes it; platform/sound.ts prepare).
 * @example ctx.sound.prepare(cueNames(['battle', 'augment']))
 */
export function cueNames(groups: readonly SfxGroup[], t: Pick<SoundTable, 'sfx'> = SOUND_TABLE): string[] {
  const want = new Set<string>([...groups, 'ui']);
  const out = new Set<string>();
  for (const key of SFX_KEYS) if (want.has(key.slice(0, key.indexOf('.')))) out.add(t.sfx[key]);
  return [...out];
}

/** The sound's tuning (data/config.json; tuning.ts `sound`). */
export type SoundKnobs = {
  /** The master gain at 보통, and at 작게. */
  volume: number;
  volumeLow: number;
  /** The music's and the effects' gain under the master. */
  musicVolume: number;
  sfxVolume: number;
  /** How long one piece of music fades out and the next in (ms). */
  musicFadeMs: number;
  /** The most music files (MiB as stored, played without decoding) kept read for a screen to come back to. */
  musicCacheMb: number;
  /** The most decoded effects kept (MiB of samples: length × channels × 4 bytes). */
  sfxCacheMb: number;
  /** A file bigger than this (KiB, the manifest's size) is never decoded as an effect. */
  sfxMaxKb: number;
  /** An effect does not sound again sooner than this after it last started (ms), and no more than `sfxVoices` sound at once. */
  sfxGapMs: number;
  sfxVoices: number;
  /** How long a cut-short effect (a skipped cut-in's) fades out (ms). */
  sfxCutMs: number;
};

/**
 * The master gain of setting `level`: 0 for 끄기, else config volumeLow or volume.
 * @example levelGain('low', knobs) // knobs.volumeLow
 */
export function levelGain(level: Sound, k: SoundKnobs): number {
  return level === 'off' ? 0 : level === 'low' ? k.volumeLow : k.volume;
}

/**
 * Whether effect `key` may start at `now` (ms): not within `gapMs` of its own last start, and with
 * fewer than `voices` effects still sounding. Effects that ended are taken off by the caller
 * (`ended`). Allocates nothing per call once each key is known.
 * @example const gate = new SfxGate(60, 6); if (gate.allows('sfx_hit', now)) gate.started('sfx_hit', now);
 */
export class SfxGate {
  private readonly last = new Map<string, number>();
  private sounding = 0;
  private readonly gapMs: number;
  private readonly voices: number;

  constructor(gapMs: number, voices: number) {
    this.gapMs = gapMs;
    this.voices = voices;
  }

  /** Whether `key` may start now. */
  allows(key: string, now: number): boolean {
    if (this.sounding >= this.voices) return false;
    const at = this.last.get(key);
    return at === undefined || now - at >= this.gapMs;
  }

  /** Marks `key` as started at `now`. */
  started(key: string, now: number): void {
    this.last.set(key, now);
    this.sounding++;
  }

  /** Marks one effect as ended. */
  ended(): void {
    if (this.sounding > 0) this.sounding--;
  }

  /** How many effects are sounding. */
  get count(): number {
    return this.sounding;
  }
}

/**
 * Sounds kept for reuse (decoded effects, or music files read for a screen to come back to), up to
 * `limitBytes` in all: putting one more drops the least recently used that is not `pinned` (the
 * music playing, the one fading out), and `dropped` hears of each (to free a URL). One bigger than
 * the limit is kept only while it is pinned.
 * @example const cache = new SoundCache<AudioBuffer>(32 * 1024 * 1024); cache.put('sfx_hit', buf, buf.length * buf.numberOfChannels * 4, () => false);
 */
export class SoundCache<T> {
  private readonly items = new Map<string, { value: T; bytes: number }>();
  private total = 0;
  private readonly limitBytes: number;
  private readonly dropped: (key: string, value: T) => void;

  constructor(limitBytes: number, dropped: (key: string, value: T) => void = () => undefined) {
    this.limitBytes = limitBytes;
    this.dropped = dropped;
  }

  /** Whether `key` is kept (without marking it used). */
  has(key: string): boolean {
    return this.items.has(key);
  }

  /** The sound kept under `key`, marked as just used; undefined if none. */
  get(key: string): T | undefined {
    const it = this.items.get(key);
    if (!it) return undefined;
    this.items.delete(key);
    this.items.set(key, it);
    return it.value;
  }

  /** Keeps `value` (`bytes` of samples) under `key`, then drops the oldest unpinned ones past the limit. */
  put(key: string, value: T, bytes: number, pinned: (key: string) => boolean): void {
    const had = this.items.get(key);
    if (had) {
      this.total -= had.bytes;
      this.items.delete(key);
      if (had.value !== value) this.dropped(key, had.value);
    }
    this.items.set(key, { value, bytes });
    this.total += bytes;
    for (const [k, it] of this.items) {
      if (this.total <= this.limitBytes) break;
      if (pinned(k)) continue;
      this.items.delete(k);
      this.total -= it.bytes;
      this.dropped(k, it.value);
    }
  }

  /** The bytes kept. */
  get size(): number {
    return this.total;
  }

  /** The keys kept, oldest first. */
  keys(): string[] {
    return [...this.items.keys()];
  }
}
