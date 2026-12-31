// The game's sound player (통합 할 일 13, spec docs/superpowers/specs/2026-12-30-sound-design.md):
// music and sound effects from the installed content pack (R2 funch/upload/sound/, never the
// repository), through its own Web Audio graph. Phaser's sound manager stays off (main.ts
// `noAudio: true`), so a screen can never throw on a sound that is not there.
//
// - No device until it is needed: an AudioContext is made once, the first time a sound that is
//   installed is asked for, kept or prepared while 소리 is not 끄기. Boot's `keep` therefore makes it
//   at launch whenever an effect is installed; with no sound installed (today), none is ever made.
// - Music plays compressed: one looping media element per piece, on a blob URL of the installed
//   file, joined to the graph (a decoded three-minute piece would be about 66 MB). The files read
//   are kept up to knobs.musicCacheMb for a screen to come back to.
// - Effects are decoded ahead (`keep`: Boot's every moment's, for the launch; `prepare`: a screen's),
//   kept up to knobs.sfxCacheMb of samples, and an effect not decoded yet is dropped, never played
//   late. A file over knobs.sfxMaxKb is no effect.
// - 끄기 suspends the device (never closes it) and drops effects; the wanted music, the last
//   screen's prepared effects and the kept ones are remembered for when 소리 comes back.
// - Going away (visibilitychange, the document's pause, the app's pause) stops every sound, and
//   coming back starts them again unless 끄기; each reason is kept apart.
// - On the web a device made before any gesture starts suspended: the first pointerup, touchend,
//   mousedown or key (not Escape) on the document resumes it.
// - Every promise is caught and each kind of trouble is warned about once per name: checks fail on
//   a console error or an unhandled rejection (tests/integration/game.ts).
// Everything it needs comes in through SoundDeps, so it runs under Vitest with stand-ins.
import { levelGain, SfxGate, SoundCache, type SoundKnobs } from '../core/sound';
import type { Sound } from '../core/settings';

/** An installed sound: its size in bytes (the manifest's) and its type (its file extension). */
export type InstalledSound = { size: number; type: string };

/** What the player publishes for checks (window.game.state.sound). */
export type SoundState = {
  level: Sound;
  /** 'none' until a device is made, then its state ('suspended', 'running', …). */
  device: string;
  /** The music the current screen or story asked for and that is installed (null: none). */
  wanted: string | null;
  /** The music playing now (null: none, or 끄기). */
  music: string | null;
  /** How many times each effect and each piece of music started. */
  plays: Record<string, number>;
  /**
   * How many times each moment (data/sounds.json `sfx` key) asked for its effect, sounded or not
   * (nothing installed, 끄기, not decoded yet, the gap): what the screens asked, for checks.
   */
  cues: Record<string, number>;
  /** True while the game is away (hidden, paused). */
  away: boolean;
};

/** What the player needs from the page; BootScene passes the real ones, tests pass stand-ins. */
export type SoundDeps = {
  /** Makes the device, at most once (hook.ts audioContext: a check injects window.GAME_AUDIO). */
  makeContext: () => AudioContext;
  /** Makes the element a piece of music plays from. */
  makeMedia: () => HTMLAudioElement;
  /** The installed sounds by name (BootScene: the installed manifest's sound/ paths). */
  installed: ReadonlyMap<string, InstalledSound>;
  /** Each moment's effect by its key (core/sound.ts SOUND_TABLE.sfx), for `cue`. */
  cues: Readonly<Record<string, string>>;
  /** Reads and checks the installed bytes of `name`; null when they cannot be read. */
  read: (name: string) => Promise<Uint8Array | null>;
  /** A URL for `bytes` of `mime`, and its release. */
  url: (bytes: Uint8Array, mime: string) => string;
  revoke: (url: string) => void;
  /** Hears the state after each change. */
  publish: (state: SoundState) => void;
  /** Where gestures and going away are heard (the page's document). */
  doc: EventTarget & { readonly visibilityState?: string };
  /** On Android, hears the app's pause (true) and resume (false) (@capacitor/app); absent on the web. */
  watchApp?: (away: (yes: boolean) => void) => void;
  knobs: SoundKnobs;
  level: Sound;
  /** Ms now, for the effects' gap. */
  now: () => number;
  /** Runs `fn` after `ms` (a fade's end). */
  later: (fn: () => void, ms: number) => void;
  warn: (...args: unknown[]) => void;
};

/** A started effect: stop() fades it out over `fadeMs` (default knobs.sfxCutMs: a skipped cut-in's). */
export type SfxHandle = { stop: (fadeMs?: number) => void };

/** The MIME type of each sound type the content brings. */
const MIME: Readonly<Record<string, string>> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' };

/** The events that count as a gesture for starting audio on the web. */
const GESTURES = ['pointerup', 'touchend', 'mousedown', 'keydown'] as const;

/** One piece of music on its media element. */
type Track = { name: string; el: HTMLAudioElement; node: MediaElementAudioSourceNode; gain: GainNode; released: boolean };

/** Why the game is away: each is set and cleared by its own event. */
type Away = { hidden: boolean; paused: boolean; app: boolean };

/**
 * Plays the installed music and effects at the player's 소리 setting.
 * @example
 * const sound = new SoundPlayer({ makeContext: audioContext, makeMedia: () => new Audio(), installed, cues: SOUND_TABLE.sfx, read, url, revoke, publish, doc: document, knobs: tuning.sound, level: settings.sound, now: () => performance.now(), later: (f, ms) => setTimeout(f, ms), warn: console.warn });
 * sound.keep(['sfx_hit', 'sfx_tap']);
 * sound.music('bgm_lobby');
 * sound.prepare(['sfx_hit']);
 * sound.sfx('sfx_hit');
 */
export class SoundPlayer {
  private readonly d: SoundDeps;
  private level: Sound;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private wanted: string | null = null;
  /** The effects the last screen prepared, decoded again when 소리 comes back from 끄기. */
  private ahead: readonly string[] = [];
  /** The effects kept for the launch (Boot's `keep`), decoded again with `ahead` when 소리 comes back from 끄기. */
  private standing: readonly string[] = [];
  private track: Track | null = null;
  /** Pieces fading out, still pinned in the music cache. */
  private readonly fading = new Set<Track>();
  /** Counts music asks, so a piece read after a newer ask never starts. */
  private ask = 0;
  private readonly files: SoundCache<string>;
  private readonly decoded: SoundCache<AudioBuffer>;
  private readonly loading = new Map<string, Promise<void>>();
  /** Music reads under way, so a second ask for the same piece waits for the first read. */
  private readonly reading = new Map<string, Promise<string | null>>();
  /** Names that could not be read, decoded or played: never tried again this launch. */
  private readonly bad = new Set<string>();
  private readonly warned = new Set<string>();
  private readonly gate: SfxGate;
  private readonly voices = new Set<AudioBufferSourceNode>();
  private readonly plays: Record<string, number> = {};
  private readonly asked: Record<string, number> = {};
  private readonly away: Away = { hidden: false, paused: false, app: false };
  private unlocking = false;
  private readonly unlock = (e: Event): void => {
    if (e.type === 'keydown' && (e as KeyboardEvent).key === 'Escape') return;
    this.wake();
  };

  constructor(deps: SoundDeps) {
    this.d = deps;
    this.level = deps.level;
    this.files = new SoundCache<string>(deps.knobs.musicCacheMb * 1024 * 1024, (_k, url) => deps.revoke(url));
    this.decoded = new SoundCache<AudioBuffer>(deps.knobs.sfxCacheMb * 1024 * 1024);
    this.gate = new SfxGate(deps.knobs.sfxGapMs, deps.knobs.sfxVoices);
    this.watchAway();
    this.publish();
  }

  /** The state as checks read it. */
  state(): SoundState {
    return {
      level: this.level,
      device: this.ctx ? this.ctx.state : 'none',
      wanted: this.wanted,
      music: this.track && this.level !== 'off' ? this.track.name : null,
      plays: { ...this.plays },
      cues: { ...this.asked },
      away: this.isAway(),
    };
  }

  /** The player's 소리 setting changed (ctx.ts commitSettings). */
  setLevel(level: Sound): void {
    if (level === this.level) return;
    const was = this.level;
    this.level = level;
    if (level === 'off') {
      this.setGain(this.master, 0, 0);
      this.stopVoices();
      this.pauseMusic();
      this.suspend();
    } else {
      this.setGain(this.master, levelGain(level, this.d.knobs), 0);
      if (was === 'off') {
        // A piece held from before 끄기 that the screen no longer wants goes (its successor's read
        // may have ended under 끄기 and been dropped); the device 끄기 suspended starts again, with
        // or without a piece; then the wanted piece is asked for if none is held.
        if (this.track && this.track.name !== this.wanted) this.fadeOut();
        this.wake();
        if (!this.track && this.wanted !== null) this.music(this.wanted);
        // the screen's effects, which its prepare under 끄기 left unread, then the launch's (Boot's
        // keep, whatever screen came after it): those not decoded
        this.preload(this.ahead);
        this.preload(this.standing);
      }
    }
    this.publish();
  }

  /**
   * Asks for music `name` (a screen's, data/sounds.json; or a script's): the same piece keeps
   * playing, another fades in over the last, and one that is not installed (or null) fades the
   * music out. Under 끄기 the ask is remembered for when 소리 comes back.
   */
  music(name: string | null): void {
    const want = name !== null && this.d.installed.has(name) && !this.bad.has(name) ? name : null;
    this.wanted = want;
    const ask = ++this.ask;
    if (want !== null && this.track?.name === want) {
      this.publish();
      return;
    }
    if (want === null || this.level === 'off') {
      this.fadeOut();
      this.publish();
      return;
    }
    if (!this.device()) {
      this.publish();
      return;
    }
    void this.musicUrl(want).then((url) => {
      if (ask !== this.ask || this.level === 'off') return;
      if (url === null) {
        // not readable: as with a piece that is not there, the music stops
        this.wanted = null;
        this.fadeOut();
        this.publish();
        return;
      }
      this.start(want, url);
    }, (e: unknown) => this.warnOnce(`read:${want}`, `sound: could not read ${want}`, e));
  }

  /**
   * Keeps effects `names` decoded for the launch (Boot: every moment's, so the first of each is ready
   * on whatever screen it comes): read and decoded now (under 끄기: when 소리 comes back), and each
   * time 소리 comes back from 끄기 any the effects' cache let go is read again. Names not installed
   * are passed over. A screen's `prepare` never replaces this list; a later `keep` does.
   */
  keep(names: readonly string[]): void {
    this.standing = [...names];
    this.preload(names);
  }

  /**
   * Reads and decodes effects `names` ahead, so they sound at once when cued. Names not installed
   * are passed over. A screen's list replaces the last one's (never the `keep` list); under 끄기 it
   * is remembered and decoded when 소리 comes back.
   */
  prepare(names: readonly string[]): void {
    this.ahead = [...names];
    this.preload(names);
  }

  /** Reads and decodes those of `names` not decoded, loading or bad; nothing under 끄기 or with no device. */
  private preload(names: readonly string[]): void {
    for (const name of names) {
      if (!this.d.installed.has(name) || this.bad.has(name) || this.decoded.has(name) || this.loading.has(name)) continue;
      if (this.level === 'off' || !this.device()) return;
      this.load(name);
    }
  }

  /**
   * Plays the effect of moment `key` (data/sounds.json `sfx`, through the scenes' soundCue event:
   * BootScene) as `sfx` does, and counts the ask; a key the table does not name sounds nothing.
   * @example sound.cue('battle.hit.crit')?.stop();
   */
  cue(key: string): SfxHandle | null {
    this.asked[key] = (this.asked[key] ?? 0) + 1;
    const name = Object.hasOwn(this.d.cues, key) ? this.d.cues[key] : undefined;
    const out = name === undefined ? null : this.sfx(name);
    // sfx publishes only what started
    if (out === null) this.publish();
    return out;
  }

  /**
   * Plays effect `name` once, if it is decoded, the device runs, the game is not away and the gap
   * and the voice limit allow it; otherwise nothing sounds (one not decoded yet starts loading).
   */
  sfx(name: string): SfxHandle | null {
    if (this.level === 'off' || !this.d.installed.has(name) || this.bad.has(name)) return null;
    const buffer = this.decoded.get(name);
    if (!buffer) {
      this.preload([name]);
      return null;
    }
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || ctx.state !== 'running' || this.isAway()) return null;
    const now = this.d.now();
    if (!this.gate.allows(name, now)) return null;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(this.sfxBus);
    this.voices.add(src);
    src.onended = () => {
      if (!this.voices.delete(src)) return;
      this.gate.ended();
      gain.disconnect();
    };
    src.start();
    this.gate.started(name, now);
    this.count(name);
    return {
      stop: (fadeMs = this.d.knobs.sfxCutMs) => {
        if (!this.voices.has(src)) return;
        this.setGain(gain, 0, fadeMs);
        try {
          src.stop(ctx.currentTime + fadeMs / 1000);
        } catch (e) {
          this.warnOnce(`stop:${name}`, `sound: could not stop ${name}`, e);
        }
      },
    };
  }

  /** The device, made now if 소리 is on (null when it cannot be). */
  private device(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (this.level === 'off') return null;
    let ctx: AudioContext;
    try {
      ctx = this.d.makeContext();
    } catch (e) {
      this.warnOnce('device', 'sound: no audio device', e);
      return null;
    }
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.master.gain.value = levelGain(this.level, this.d.knobs);
    this.musicBus.gain.value = this.d.knobs.musicVolume;
    this.sfxBus.gain.value = this.d.knobs.sfxVolume;
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.master.connect(ctx.destination);
    ctx.onstatechange = () => this.publish();
    if (this.isAway()) this.suspend();
    else if (ctx.state !== 'running') this.wake();
    this.publish();
    return ctx;
  }

  /** The URL of music `name`, read now unless kept or being read; null when it cannot be read. */
  private musicUrl(name: string): Promise<string | null> {
    const kept = this.files.get(name);
    if (kept !== undefined) return Promise.resolve(kept);
    const under = this.reading.get(name);
    if (under) return under;
    const job = this.readMusic(name).finally(() => this.reading.delete(name));
    this.reading.set(name, job);
    return job;
  }

  /** Reads music `name` and keeps its URL; null when it cannot be read. */
  private async readMusic(name: string): Promise<string | null> {
    const bytes = await this.d.read(name).catch((e: unknown) => {
      this.warnOnce(`read:${name}`, `sound: could not read ${name}`, e);
      return null;
    });
    if (bytes === null) {
      this.bad.add(name);
      this.warnOnce(`read:${name}`, `sound: could not read ${name}; it is left out this launch`);
      return null;
    }
    const type = this.d.installed.get(name)?.type ?? '';
    const url = this.d.url(bytes, MIME[type] ?? '');
    // the piece about to start is pinned too, or a full cache would free the URL it plays from
    this.files.put(name, url, bytes.length, (k) => k === name || this.pinned(k));
    return url;
  }

  /** Starts music `name` from `url`, fading it in over the one playing. */
  private start(name: string, url: string): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    let track: Track;
    try {
      const el = this.d.makeMedia();
      el.loop = true;
      el.preload = 'auto';
      el.src = url;
      const node = ctx.createMediaElementSource(el);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      node.connect(gain);
      gain.connect(this.musicBus);
      track = { name, el, node, gain, released: false };
      el.addEventListener('error', () => this.broken(track));
    } catch (e) {
      this.bad.add(name);
      this.warnOnce(`start:${name}`, `sound: could not play ${name}`, e);
      return;
    }
    this.fadeOut();
    this.track = track;
    this.count(name);
    this.setGain(track.gain, 1, this.d.knobs.musicFadeMs);
    if (!this.isAway()) this.playEl(track);
    this.publish();
  }

  /** A piece whose file the element could not play: it goes, and is not asked for again. */
  private broken(track: Track): void {
    // a released element's own late trouble (its source taken away) says nothing of the file
    if (track.released) return;
    this.bad.add(track.name);
    this.warnOnce(`media:${track.name}`, `sound: ${track.name} could not be played; it is left out this launch`);
    if (this.track === track) {
      this.track = null;
      this.release(track);
      this.publish();
    }
  }

  /** Fades the music playing out, then lets it go. */
  private fadeOut(): void {
    const track = this.track;
    if (!track) return;
    this.track = null;
    this.fading.add(track);
    this.setGain(track.gain, 0, this.d.knobs.musicFadeMs);
    this.d.later(() => {
      this.fading.delete(track);
      this.release(track);
    }, this.d.knobs.musicFadeMs);
  }

  /**
   * Stops a piece, unhooks it and takes its element's source away (its file stays kept for a
   * screen to come back to). Without a source, load() makes the browser drop the element's media
   * player and what it buffered, even while its source node keeps the element alive (Chromium keeps
   * such a node, and so its element, while the device runs). `src = ''` would fire an error instead.
   */
  private release(track: Track): void {
    if (track.released) return;
    track.released = true;
    track.el.pause();
    try {
      track.node.disconnect();
      track.gain.disconnect();
    } catch {
      // already unhooked
    }
    try {
      track.el.removeAttribute('src');
      track.el.load();
    } catch (e) {
      this.warnOnce(`unload:${track.name}`, `sound: could not let go of ${track.name}`, e);
    }
  }

  private pinned(name: string): boolean {
    if (this.track?.name === name) return true;
    for (const t of this.fading) if (t.name === name) return true;
    return false;
  }

  /** Starts the device and the music again, if 소리 is on and the game is not away (a gesture, a return). */
  private wake(): void {
    const ctx = this.ctx;
    if (!ctx || this.level === 'off' || this.isAway()) return;
    if (ctx.state !== 'running') {
      this.listenForGesture(true);
      ctx.resume().then(() => {
        if (ctx.state === 'running') this.listenForGesture(false);
        this.publish();
      }, (e: unknown) => this.warnOnce('resume', 'sound: the audio device did not start', e));
    }
    if (this.track) this.playEl(this.track);
  }

  private suspend(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    ctx.suspend().then(() => this.publish(), (e: unknown) => this.warnOnce('suspend', 'sound: the audio device did not stop', e));
  }

  private playEl(track: Track): void {
    let started: Promise<void> | undefined;
    try {
      started = track.el.play();
    } catch (e) {
      this.warnOnce(`play:${track.name}`, `sound: could not play ${track.name}`, e);
      return;
    }
    started?.then(() => {
      if (this.ctx?.state === 'running') this.listenForGesture(false);
    }, (e: unknown) => {
      const why = (e as { name?: string } | null)?.name;
      // Before any gesture a browser refuses; the first gesture plays it (wake).
      if (why === 'NotAllowedError') this.listenForGesture(true);
      // the player's own pause() or load() (끄기, going away, release) cut it short; wake plays it again
      else if (why !== 'AbortError') this.warnOnce(`play:${track.name}`, `sound: could not play ${track.name}`, e);
    });
  }

  private pauseMusic(): void {
    if (this.track) this.track.el.pause();
    for (const t of this.fading) t.el.pause();
  }

  private stopVoices(): void {
    for (const v of [...this.voices]) {
      try {
        v.stop();
      } catch {
        // already stopped
      }
    }
  }

  private listenForGesture(on: boolean): void {
    if (on === this.unlocking) return;
    this.unlocking = on;
    for (const type of GESTURES) {
      if (on) this.d.doc.addEventListener(type, this.unlock, { capture: true });
      else this.d.doc.removeEventListener(type, this.unlock, { capture: true });
    }
  }

  private watchAway(): void {
    const doc = this.d.doc;
    doc.addEventListener('visibilitychange', () => this.setAway('hidden', doc.visibilityState === 'hidden'));
    doc.addEventListener('pause', () => this.setAway('paused', true));
    doc.addEventListener('resume', () => this.setAway('paused', false));
    this.d.watchApp?.((yes) => this.setAway('app', yes));
  }

  private setAway(why: keyof Away, yes: boolean): void {
    if (this.away[why] === yes) return;
    const was = this.isAway();
    this.away[why] = yes;
    const now = this.isAway();
    if (now && !was) {
      this.stopVoices();
      this.pauseMusic();
      this.suspend();
    } else if (!now && was) {
      this.wake();
    }
    this.publish();
  }

  private isAway(): boolean {
    return this.away.hidden || this.away.paused || this.away.app;
  }

  /** Reads and decodes effect `name` (a file bigger than an effect may be is left out). */
  private load(name: string): void {
    const ctx = this.ctx;
    const size = this.d.installed.get(name)?.size ?? 0;
    if (!ctx) return;
    if (size > this.d.knobs.sfxMaxKb * 1024) {
      this.bad.add(name);
      this.warnOnce(`big:${name}`, `sound: ${name} is too big for a sound effect; it is left out`);
      return;
    }
    const job = this.d.read(name)
      .then((bytes) => {
        if (bytes === null) throw new Error('not readable');
        // decodeAudioData takes the buffer over, so it gets a copy of its own
        return ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
      })
      .then((buffer) => {
        const bytes = buffer.length * buffer.numberOfChannels * 4;
        if (bytes > this.d.knobs.sfxCacheMb * 1024 * 1024) {
          // the cache would drop it at once, and every cue would decode it again
          this.bad.add(name);
          this.warnOnce(`big:${name}`, `sound: ${name} is too long for a sound effect; it is left out`);
          return;
        }
        this.decoded.put(name, buffer, bytes, () => false);
      })
      .catch((e: unknown) => {
        this.bad.add(name);
        this.warnOnce(`decode:${name}`, `sound: ${name} could not be read or decoded; it is left out this launch`, e);
      })
      .finally(() => {
        this.loading.delete(name);
      });
    this.loading.set(name, job);
  }

  private setGain(node: GainNode | null, to: number, ms: number): void {
    if (!node || !this.ctx) return;
    const p = node.gain, t = this.ctx.currentTime;
    p.cancelScheduledValues(t);
    if (ms <= 0) {
      p.value = to;
      return;
    }
    p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(to, t + ms / 1000);
  }

  private count(name: string): void {
    this.plays[name] = (this.plays[name] ?? 0) + 1;
    this.publish();
  }

  private warnOnce(key: string, ...args: unknown[]): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.d.warn(...args);
  }

  private publish(): void {
    this.d.publish(this.state());
  }
}
