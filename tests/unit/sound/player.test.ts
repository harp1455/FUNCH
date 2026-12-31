// Vitest: the sound player (src/platform/sound.ts, spec 2026-12-30-sound-design rules 2, 5-7):
// no device until an installed sound is asked for with 소리 on, music that keeps playing across
// screens and fades to the next, effects only once decoded, 끄기 and going away, the web's
// gesture, and every trouble warned once. A stand-in AudioContext and media element record what
// would sound; nothing here plays.
import { describe, expect, it, vi } from 'vitest';
import { SoundPlayer, type InstalledSound, type SoundDeps, type SoundState } from '../../../src/platform/sound';
import { defaultTuning } from '../../../src/core/tuning';
import type { Sound } from '../../../src/core/settings';

class Param {
  value: number;
  constructor(v: number) { this.value = v; }
  cancelScheduledValues(): void {}
  setValueAtTime(v: number): void { this.value = v; }
  linearRampToValueAtTime(v: number): void { this.value = v; }
}

class Node {
  to: Node[] = [];
  connect<T extends Node>(n: T): T { this.to.push(n); return n; }
  disconnect(): void { this.to = []; }
}

class Gain extends Node { gain = new Param(1); }

class Source extends Node {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  started = 0;
  stoppedAt: number | null = null;
  constructor(private readonly log: string[]) { super(); }
  start(): void { this.started++; this.log.push(`sfx:${(this.buffer as { name: string }).name}`); }
  stop(when = 0): void { this.stoppedAt = when; this.onended?.(); }
}

/** A stand-in AudioContext: starts `state`, and resumes only while `allowed` (a gesture on the web). */
class Ctx {
  state: string;
  currentTime = 0;
  destination = new Node();
  onstatechange: (() => void) | null = null;
  allowed = true;
  sources: Source[] = [];
  media: unknown[] = [];
  decodes = 0;
  failDecode = false;
  failResume = false;
  log: string[] = [];
  constructor(state = 'running') { this.state = state; }
  createGain(): Gain { return new Gain(); }
  createBufferSource(): Source { const s = new Source(this.log); this.sources.push(s); return s; }
  createMediaElementSource(el: unknown): Node { this.media.push(el); return new Node(); }
  decodeAudioData(buf: ArrayBuffer): Promise<unknown> {
    this.decodes++;
    if (this.failDecode) return Promise.reject(new Error('EncodingError'));
    const name = new TextDecoder().decode(buf);
    return Promise.resolve({ name, length: buf.byteLength, numberOfChannels: 2 });
  }
  resume(): Promise<void> {
    if (this.failResume) return Promise.reject(new Error('no'));
    if (this.allowed) { this.state = 'running'; this.onstatechange?.(); }
    return Promise.resolve();
  }
  suspend(): Promise<void> { this.state = 'suspended'; this.onstatechange?.(); return Promise.resolve(); }
  close(): Promise<void> { throw new Error('the player never closes the device'); }
}

class Media {
  private source = '';
  /** The last source the player gave it (kept after the player takes the source away). */
  given = '';
  /** How many times load() ran (with no source: the browser drops the element's player). */
  loads = 0;
  get src(): string { return this.source; }
  set src(v: string) { this.source = v; if (v) this.given = v; }
  removeAttribute(name: string): void { if (name === 'src') this.source = ''; }
  load(): void { this.loads++; }
  loop = false;
  preload = '';
  paused = true;
  plays = 0;
  refuse: string | null = null;
  listeners: Record<string, () => void> = {};
  play(): Promise<void> {
    if (this.refuse) return Promise.reject(Object.assign(new Error(this.refuse), { name: this.refuse }));
    this.paused = false;
    this.plays++;
    return Promise.resolve();
  }
  pause(): void { this.paused = true; }
  addEventListener(type: string, f: () => void): void { this.listeners[type] = f; }
}

class Doc extends EventTarget { visibilityState = 'visible'; }

const flush = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });

type Rig = {
  player: SoundPlayer;
  ctx: () => Ctx | null;
  made: () => number;
  media: Media[];
  reads: string[];
  warns: unknown[][];
  states: SoundState[];
  doc: Doc;
  timers: (() => void)[];
  revoked: string[];
  app: { away: (yes: boolean) => void };
  clock: { t: number };
};

/** A player over `installed` (name → bytes), with stand-ins recording what it does. */
function rig(opts: {
  installed?: Record<string, string>;
  level?: Sound;
  ctxState?: string;
  allowed?: boolean;
  failResume?: boolean;
  read?: (name: string) => Promise<Uint8Array | null>;
  knobs?: Partial<SoundDeps['knobs']>;
  sizes?: Record<string, number>;
  /** The first media element refuses to play with this error name (a browser before any gesture). */
  refuseFirst?: string;
  /** The moments' effects by key (default: battle.hit.crit → sfx_hit, ui.tap → sfx_door). */
  cues?: Record<string, string>;
} = {}): Rig {
  const enc = new TextEncoder();
  const files = opts.installed ?? {};
  const installed = new Map<string, InstalledSound>(Object.entries(files).map(([k, v]) => [k, { size: opts.sizes?.[k] ?? v.length, type: 'mp3' }]));
  let ctx: Ctx | null = null, made = 0;
  const media: Media[] = [], reads: string[] = [], warns: unknown[][] = [], states: SoundState[] = [], timers: (() => void)[] = [], revoked: string[] = [];
  const doc = new Doc();
  const app = { away: (_yes: boolean): void => undefined };
  const clock = { t: 1000 };
  const player = new SoundPlayer({
    makeContext: () => {
      made++;
      ctx = new Ctx(opts.ctxState);
      ctx.allowed = opts.allowed ?? true;
      ctx.failResume = opts.failResume ?? false;
      return ctx as unknown as AudioContext;
    },
    makeMedia: () => {
      const m = new Media();
      if (media.length === 0 && opts.refuseFirst) m.refuse = opts.refuseFirst;
      media.push(m);
      return m as unknown as HTMLAudioElement;
    },
    installed,
    cues: opts.cues ?? { 'battle.hit.crit': 'sfx_hit', 'ui.tap': 'sfx_door' },
    read: opts.read ?? (async (name) => { reads.push(name); return files[name] === undefined ? null : enc.encode(files[name]); }),
    url: (bytes) => `blob:${new TextDecoder().decode(bytes)}`,
    revoke: (url) => revoked.push(url),
    publish: (s) => states.push(s),
    doc,
    watchApp: (away) => { app.away = away; },
    knobs: { ...defaultTuning.sound, ...opts.knobs },
    level: opts.level ?? 'normal',
    now: () => clock.t,
    later: (fn) => { timers.push(fn); },
    warn: (...args) => warns.push(args),
  });
  return { player, ctx: () => ctx, made: () => made, media, reads, warns, states, doc, timers, revoked, app, clock };
}

const LOBBY = { bgm_lobby: 'lobby', bgm_battle: 'battle', sfx_hit: 'hit', sfx_door: 'door' };

describe('SoundPlayer: the device', () => {
  it('makes none while no sound is installed, whatever the screens ask for', async () => {
    // Arrange
    const r = rig();

    // Act
    r.player.music('bgm_title');
    r.player.prepare(['sfx_hit']);
    r.player.sfx('sfx_hit');
    await flush();

    // Assert
    expect(r.made()).toBe(0);
    expect(r.player.state()).toMatchObject({ device: 'none', wanted: null, music: null });
  });

  it('makes none under 끄기, remembers the music asked for, and plays it when 소리 comes on', async () => {
    // Arrange
    const r = rig({ installed: LOBBY, level: 'off' });

    // Act
    r.player.music('bgm_lobby');
    await flush();
    const before = r.made();
    r.player.setLevel('low');
    await flush();

    // Assert
    expect(before).toBe(0);
    expect(r.made()).toBe(1);
    expect(r.media.map((m) => [m.src, m.loop, m.paused])).toEqual([['blob:lobby', true, false]]);
    expect(r.player.state()).toMatchObject({ level: 'low', wanted: 'bgm_lobby', music: 'bgm_lobby' });
  });

  it('decodes, when 소리 comes on, the effects the screen prepared under 끄기, so its next cue sounds at once', async () => {
    // Arrange: a screen (the story) opened under 끄기 prepares its effects.
    const r = rig({ installed: LOBBY, level: 'off' });
    r.player.prepare(['sfx_hit', 'sfx_door']);
    await flush();
    const before = [...r.reads];

    // Act: 소리 is turned on from that screen's menu, then the screen cues an effect.
    r.player.setLevel('normal');
    await flush();
    const cue = r.player.sfx('sfx_door');

    // Assert
    expect(before).toEqual([]);
    expect(r.reads.sort()).toEqual(['sfx_door', 'sfx_hit']);
    expect(cue).not.toBeNull();
    expect(r.ctx()!.log).toEqual(['sfx:door']);
  });

  it('decodes again, when 소리 comes on, of the screens\' lists only what the last screen prepared', async () => {
    // Arrange: two screens prepare under 끄기, one after the other.
    const r = rig({ installed: LOBBY, level: 'off' });
    r.player.prepare(['sfx_hit']);
    r.player.prepare(['sfx_door']);

    // Act
    r.player.setLevel('low');
    await flush();

    // Assert
    expect(r.reads).toEqual(['sfx_door']);
  });

  it('decodes, when 소리 comes on, every effect kept for the launch under 끄기 at boot, whatever screen prepared since', async () => {
    // Arrange: 끄기 at boot, which keeps every moment's effects (BootScene: keep); a story then
    // prepares its script's effect and the tap. Nothing is read under 끄기.
    const r = rig({ installed: { ...LOBBY, sfx_cue: 'cue', sfx_band: 'band' }, level: 'off', cues: { 'result.win': 'sfx_band', 'ui.tap': 'sfx_door' } });
    r.player.keep(['sfx_band', 'sfx_hit', 'sfx_door']);
    r.player.prepare(['sfx_cue', 'sfx_door']);
    await flush();
    const before = [...r.reads];

    // Act: 소리 is turned on from the story's menu; later a screen that prepares none of its own
    // (the result after a 소탕) cues the band at once.
    r.player.setLevel('normal');
    await flush();
    const read = [...r.reads].sort();
    const band = r.player.cue('result.win');

    // Assert: the kept effects and the story's, each read once as 소리 came on; the band sounds.
    expect(before).toEqual([]);
    expect(read).toEqual(['sfx_band', 'sfx_cue', 'sfx_door', 'sfx_hit']);
    expect(r.ctx()!.decodes).toBe(4);
    expect(band).not.toBeNull();
    expect(r.ctx()!.log).toEqual(['sfx:band']);
  });

  it('decodes the kept effects once with 소리 on at boot: a screen\'s list that holds them, and 끄기 and back, read none again', async () => {
    // Arrange
    const r = rig({ installed: { ...LOBBY, sfx_cue: 'cue' } });
    r.player.keep(['sfx_hit', 'sfx_door']);
    await flush();
    const atBoot = [...r.reads].sort();

    // Act: a screen prepares two of the kept and one of its own, then 끄기 and 보통.
    r.player.prepare(['sfx_door', 'sfx_hit', 'sfx_cue']);
    await flush();
    r.player.setLevel('off');
    r.player.setLevel('normal');
    await flush();

    // Assert
    expect(atBoot).toEqual(['sfx_door', 'sfx_hit']);
    expect([...r.reads].sort()).toEqual(['sfx_cue', 'sfx_door', 'sfx_hit']);
    expect(r.ctx()!.decodes).toBe(3);
  });

  it('under 끄기 suspends the device it has (never closes it), stops a playing effect and sounds no new one; 켜기 starts it again', async () => {
    // Arrange: the lobby's piece plays and an effect is sounding.
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    r.player.prepare(['sfx_hit']);
    await flush();
    r.player.sfx('sfx_hit');

    // Act
    r.player.setLevel('off');
    await flush();
    const offState = r.ctx()!.state, offMusic = r.media[0].paused, offSfx = r.player.sfx('sfx_hit');
    const stopped = r.ctx()!.sources[0].stoppedAt;
    r.player.setLevel('normal');
    await flush();
    r.clock.t += 1000;

    // Assert
    expect(offState).toBe('suspended');
    expect(offMusic).toBe(true);
    expect(stopped).not.toBeNull();
    expect(offSfx).toBeNull();
    expect(r.ctx()!.state).toBe('running');
    expect(r.media[0].paused).toBe(false);
    expect(r.made()).toBe(1);
    expect(r.player.sfx('sfx_hit')).not.toBeNull();
  });
});

describe('SoundPlayer: 끄기 and back (review of PR 72)', () => {
  /** A read of `slow` that waits until `go()`; others answer at once. */
  function slowRead(slow: string): { read: (name: string) => Promise<Uint8Array | null>; go: () => void; count: Record<string, number> } {
    const enc = new TextEncoder(), count: Record<string, number> = {};
    let go = (): void => undefined;
    const held = new Promise<void>((done) => { go = done; });
    return {
      count,
      go: () => go(),
      read: async (name) => {
        count[name] = (count[name] ?? 0) + 1;
        if (name === slow) await held;
        return enc.encode((LOBBY as Record<string, string>)[name]);
      },
    };
  }

  it('turning 소리 back on plays the piece the screen asked for while its read was under way, not the last screen\'s', async () => {
    // Arrange: the lobby's piece plays; the battle's is still being read when 끄기 is picked.
    const slow = slowRead('bgm_battle');
    const r = rig({ installed: LOBBY, read: slow.read });
    r.player.music('bgm_lobby');
    await flush();
    r.player.music('bgm_battle');
    r.player.setLevel('off');
    slow.go();
    await flush();

    // Act
    r.player.setLevel('normal');
    await flush();

    // Assert: the battle's piece plays, the lobby's does not.
    expect(r.player.state()).toMatchObject({ wanted: 'bgm_battle', music: 'bgm_battle', device: 'running' });
    expect(r.media.map((m) => [m.given, m.paused])).toEqual([['blob:lobby', true], ['blob:battle', false]]);
  });

  it('turning 소리 back on starts the device again when the screen changed under 끄기', async () => {
    // Arrange: 끄기 in the lobby, then a screen with another piece.
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.player.setLevel('off');
    r.player.music('bgm_battle');
    await flush();

    // Act
    r.player.setLevel('normal');
    await flush();

    // Assert: the device runs again and the new piece plays (and effects can sound).
    r.player.prepare(['sfx_hit']);
    await flush();
    expect(r.ctx()!.state).toBe('running');
    expect(r.player.state()).toMatchObject({ device: 'running', music: 'bgm_battle' });
    expect(r.player.sfx('sfx_hit')).not.toBeNull();
  });

  it('reads a piece once when two screens ask for it before its read ends (접속 인사 then the lobby)', async () => {
    // Arrange
    const slow = slowRead('bgm_lobby');
    const r = rig({ installed: LOBBY, read: slow.read });

    // Act
    r.player.music('bgm_lobby');
    r.player.music('bgm_lobby');
    slow.go();
    await flush();

    // Assert: one read, one element, nothing freed.
    expect(slow.count).toEqual({ bgm_lobby: 1 });
    expect(r.media.map((m) => [m.src, m.paused])).toEqual([['blob:lobby', false]]);
    expect(r.revoked).toEqual([]);
    expect(r.player.state()).toMatchObject({ music: 'bgm_lobby', plays: { bgm_lobby: 1 } });
  });

  it('lets go of a faded-out piece\'s element: its source is taken away, and a late error from it bans nothing', async () => {
    // Arrange: the lobby's piece, then the battle's; the fade ends.
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.player.music('bgm_battle');
    await flush();

    // Act
    r.timers.splice(0).forEach((f) => f());
    r.media[0].listeners.error?.();
    r.player.music('bgm_lobby');
    await flush();

    // Assert: the released element has no source left and was loaded empty (the browser frees its
    // player); the playing one keeps its own; the lobby's piece still plays again, with no warning.
    expect(r.media.map((m) => [m.given, m.src, m.loads])).toEqual([['blob:lobby', '', 1], ['blob:battle', 'blob:battle', 0], ['blob:lobby', 'blob:lobby', 0]]);
    expect(r.player.state()).toMatchObject({ music: 'bgm_lobby' });
    expect(r.warns).toEqual([]);
  });

  it('an effect whose decoded samples would not fit the effects\' cache is left out with one warning, not decoded again', async () => {
    // Arrange: a cache too small for any decoded effect.
    const r = rig({ installed: LOBBY, knobs: { sfxCacheMb: 0 } });

    // Act: prepared, then cued three times.
    r.player.prepare(['sfx_hit']);
    await flush();
    for (let i = 0; i < 3; i++) {
      r.player.sfx('sfx_hit');
      await flush();
    }

    // Assert
    expect(r.ctx()!.decodes).toBe(1);
    expect(r.warns).toHaveLength(1);
    expect(r.ctx()!.sources).toHaveLength(0);
  });
});

describe('SoundPlayer: music', () => {
  it('keeps the same piece playing when the next screen asks for it, and fades to another', async () => {
    // Arrange
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();

    // Act
    r.player.music('bgm_lobby'); // the party screen, also bgm_lobby
    await flush();
    const sameElements = r.media.length;
    r.player.music('bgm_battle');
    await flush();

    // Assert
    expect(sameElements).toBe(1);
    expect(r.media.map((m) => m.given)).toEqual(['blob:lobby', 'blob:battle']);
    expect(r.media[0].paused).toBe(false); // still fading out
    r.timers.forEach((f) => f());
    expect(r.media[0].paused).toBe(true);
    expect(r.player.state()).toMatchObject({ music: 'bgm_battle', plays: { bgm_lobby: 1, bgm_battle: 1 } });
  });

  it('stops the music on a screen whose piece is not installed', async () => {
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.player.music('bgm_result');
    r.timers.forEach((f) => f());
    expect(r.player.state()).toMatchObject({ wanted: null, music: null });
    expect(r.media[0].paused).toBe(true);
  });

  it('reads a piece once, and a screen coming back to it takes the kept file', async () => {
    const r = rig({ installed: LOBBY });
    for (const m of ['bgm_lobby', 'bgm_battle', 'bgm_lobby']) {
      r.player.music(m);
      await flush();
    }
    expect(r.reads).toEqual(['bgm_lobby', 'bgm_battle']);
    expect(r.media.map((m) => m.given)).toEqual(['blob:lobby', 'blob:battle', 'blob:lobby']);
  });

  it('frees the file of a piece no longer kept, but never the one starting, playing or fading out', async () => {
    // Arrange: room for one five-byte piece only
    const r = rig({ installed: { bgm_a: 'aaaaa', bgm_b: 'bbbbbb', bgm_c: 'ccccc' }, knobs: { musicCacheMb: 5 / (1024 * 1024) } });

    // Act
    r.player.music('bgm_a');
    await flush();
    r.player.music('bgm_b'); // a fades out: both kept, over the limit
    await flush();
    const whileFading = [...r.revoked];
    r.timers.forEach((f) => f());
    r.player.music('bgm_c'); // b fades out, c starts: a goes
    await flush();

    // Assert
    expect(whileFading).toEqual([]);
    expect(r.revoked).toEqual(['blob:aaaaa']);
    expect(r.media.map((m) => m.given)).toEqual(['blob:aaaaa', 'blob:bbbbbb', 'blob:ccccc']);
    expect(r.player.state().music).toBe('bgm_c');
  });

  it('never starts a piece read after a newer ask', async () => {
    // Arrange: the lobby piece reads slowly, the battle piece at once
    let giveLobby = (): void => undefined;
    const enc = new TextEncoder();
    const r = rig({
      installed: LOBBY,
      read: (name) => (name === 'bgm_lobby'
        ? new Promise((done) => { giveLobby = () => done(enc.encode('lobby')); })
        : Promise.resolve(enc.encode('battle'))),
    });

    // Act
    r.player.music('bgm_lobby');
    r.player.music('bgm_battle');
    await flush();
    giveLobby();
    await flush();

    // Assert
    expect(r.media.map((m) => m.given)).toEqual(['blob:battle']);
    expect(r.player.state().music).toBe('bgm_battle');
  });

  it('a piece the device cannot play is left out with one warning, and the music stops', async () => {
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.media[0].listeners.error();
    r.player.music('bgm_lobby');
    await flush();
    expect(r.media).toHaveLength(1);
    expect(r.player.state().music).toBeNull();
    expect(r.warns).toHaveLength(1);
  });
});

describe('SoundPlayer: effects', () => {
  it('drops an effect cued before it is decoded, then sounds it once it is', async () => {
    // Arrange
    const r = rig({ installed: LOBBY });

    // Act
    const early = r.player.sfx('sfx_hit');
    await flush();
    const later = r.player.sfx('sfx_hit');

    // Assert
    expect(early).toBeNull();
    expect(later).not.toBeNull();
    expect(r.ctx()!.log).toEqual(['sfx:hit']);
    expect(r.player.state().plays).toEqual({ sfx_hit: 1 });
  });

  it('decodes ahead what a screen prepares, each name once', async () => {
    const r = rig({ installed: LOBBY });
    r.player.prepare(['sfx_hit', 'sfx_door', 'sfx_hit', 'sfx_none']);
    r.player.prepare(['sfx_hit']);
    await flush();
    expect(r.reads.sort()).toEqual(['sfx_door', 'sfx_hit']);
    expect(r.ctx()!.decodes).toBe(2);
    expect(r.player.sfx('sfx_door')).not.toBeNull();
  });

  it('keeps an effect from sounding again within the gap, and no more than the voice limit at once', async () => {
    // Arrange
    const r = rig({ installed: LOBBY, knobs: { sfxGapMs: 60, sfxVoices: 2 } });
    r.player.prepare(['sfx_hit', 'sfx_door']);
    await flush();

    // Act
    const first = r.player.sfx('sfx_hit');
    r.clock.t += 30;
    const tooSoon = r.player.sfx('sfx_hit');
    const door = r.player.sfx('sfx_door');
    r.clock.t += 60;
    const full = r.player.sfx('sfx_hit');
    r.ctx()!.sources[0].onended!();
    const room = r.player.sfx('sfx_hit');

    // Assert
    expect([first !== null, tooSoon, door !== null, full, room !== null]).toEqual([true, null, true, null, true]);
  });

  it('never decodes as an effect a file bigger than an effect may be', async () => {
    const r = rig({ installed: LOBBY, sizes: { sfx_hit: 2 * 1024 * 1024 } });
    r.player.prepare(['sfx_hit']);
    r.player.sfx('sfx_hit');
    await flush();
    expect(r.reads).toEqual([]);
    expect(r.player.sfx('sfx_hit')).toBeNull();
    expect(r.warns).toHaveLength(1);
  });

  it('warns once about an effect that does not decode, and does not read it again', async () => {
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.ctx()!.failDecode = true;
    r.player.prepare(['sfx_hit']);
    await flush();
    r.player.prepare(['sfx_hit']);
    r.player.sfx('sfx_hit');
    await flush();
    expect(r.reads).toEqual(['bgm_lobby', 'sfx_hit']);
    expect(r.warns).toHaveLength(1);
  });

  it('a started effect can be cut short (a skipped cut-in)', async () => {
    const r = rig({ installed: LOBBY });
    r.player.prepare(['sfx_hit']);
    await flush();
    r.ctx()!.currentTime = 3;
    const h = r.player.sfx('sfx_hit')!;
    h.stop(100);
    expect(r.ctx()!.sources[0].stoppedAt).toBeCloseTo(3.1);
  });
});

describe('SoundPlayer: a moment\'s cue (data/sounds.json sfx)', () => {
  it('plays the effect the table names for the key, and counts the ask', async () => {
    // Arrange
    const r = rig({ installed: LOBBY });
    r.player.prepare(['sfx_hit']);
    await flush();

    // Act
    const h = r.player.cue('battle.hit.crit');

    // Assert
    expect(h).not.toBeNull();
    expect(r.ctx()!.log).toEqual(['sfx:hit']);
    expect(r.player.state()).toMatchObject({ plays: { sfx_hit: 1 }, cues: { 'battle.hit.crit': 1 } });
  });

  it('counts an ask that sounds nothing, and makes no device for it, when nothing is installed', async () => {
    // Arrange
    const r = rig();

    // Act
    const a = r.player.cue('battle.hit.crit');
    const b = r.player.cue('battle.hit.crit');
    await flush();

    // Assert
    expect([a, b]).toEqual([null, null]);
    expect(r.made()).toBe(0);
    expect(r.player.state()).toMatchObject({ device: 'none', plays: {}, cues: { 'battle.hit.crit': 2 } });
    expect(r.states.at(-1)!.cues).toEqual({ 'battle.hit.crit': 2 });
  });

  it('sounds nothing for a key the table does not name, nor for one named like an object\'s own property', async () => {
    // Arrange
    const r = rig({ installed: LOBBY });
    r.player.prepare(['sfx_hit', 'sfx_door']);
    await flush();
    const sfx = vi.spyOn(r.player, 'sfx');

    // Act
    const out = [r.player.cue('battle.nothing'), r.player.cue('toString'), r.player.cue('constructor')];

    // Assert: no name is looked up at all (an inherited toString would reach sfx and fail quietly there)
    expect(out).toEqual([null, null, null]);
    expect(sfx).not.toHaveBeenCalled();
    expect(r.ctx()!.log).toEqual([]);
    expect(r.warns).toEqual([]);
  });

  it('cuts a cued effect short over config sfxCutMs when stopped with no fade given', async () => {
    // Arrange
    const r = rig({ installed: LOBBY, knobs: { sfxCutMs: 250 } });
    r.player.prepare(['sfx_hit']);
    await flush();
    r.ctx()!.currentTime = 2;

    // Act
    r.player.cue('battle.hit.crit')!.stop();

    // Assert
    expect(r.ctx()!.sources[0].stoppedAt).toBeCloseTo(2.25);
  });
});

describe('SoundPlayer: going away and coming back', () => {
  it('stops every sound while the page is hidden and starts them again when it shows', async () => {
    // Arrange
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    r.player.prepare(['sfx_hit']);
    await flush();
    r.player.sfx('sfx_hit');

    // Act
    r.doc.visibilityState = 'hidden';
    r.doc.dispatchEvent(new Event('visibilitychange'));
    await flush();
    r.clock.t += 1000;
    const hidden = { device: r.ctx()!.state, paused: r.media[0].paused, sfx: r.player.sfx('sfx_hit'), away: r.player.state().away, stopped: r.ctx()!.sources[0].stoppedAt !== null };
    r.doc.visibilityState = 'visible';
    r.doc.dispatchEvent(new Event('visibilitychange'));
    await flush();

    // Assert
    expect(hidden).toEqual({ device: 'suspended', paused: true, sfx: null, away: true, stopped: true });
    expect(r.ctx()!.state).toBe('running');
    expect(r.media[0].paused).toBe(false);
  });

  it('comes back only once every reason to be away has passed (hidden, the document pause, the app pause)', async () => {
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.app.away(true);
    r.doc.dispatchEvent(new Event('pause'));
    r.app.away(false);
    await flush();
    expect(r.media[0].paused).toBe(true);
    r.doc.dispatchEvent(new Event('resume'));
    await flush();
    expect(r.media[0].paused).toBe(false);
  });

  it('does not start sound again on coming back under 끄기', async () => {
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.doc.dispatchEvent(new Event('pause'));
    r.player.setLevel('off');
    r.doc.dispatchEvent(new Event('resume'));
    await flush();
    expect(r.ctx()!.state).toBe('suspended');
    expect(r.media[0].paused).toBe(true);
  });

  it('a piece asked for while away waits, and plays on coming back', async () => {
    const r = rig({ installed: LOBBY });
    r.doc.dispatchEvent(new Event('pause'));
    r.player.music('bgm_battle');
    await flush();
    expect(r.media[0].paused).toBe(true);
    r.doc.dispatchEvent(new Event('resume'));
    await flush();
    expect(r.media[0].paused).toBe(false);
  });
});

describe('SoundPlayer: the web before any gesture', () => {
  it('starts the device on the first pointerup, not on Escape, and then stops listening', async () => {
    // Arrange: a browser that allows the device only after a gesture
    const r = rig({ installed: LOBBY, ctxState: 'suspended', allowed: false });
    r.player.music('bgm_lobby');
    await flush();
    const before = r.ctx()!.state;
    r.ctx()!.allowed = true;

    // Act
    r.doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    await flush();
    const afterEscape = r.ctx()!.state;
    r.doc.dispatchEvent(new Event('pointerup'));
    await flush();
    const afterTap = r.ctx()!.state;
    r.ctx()!.state = 'suspended'; // were it still listening, the next tap would start it again
    r.doc.dispatchEvent(new Event('pointerup'));
    await flush();

    // Assert
    expect([before, afterEscape, afterTap]).toEqual(['suspended', 'suspended', 'running']);
    expect(r.ctx()!.state).toBe('suspended');
    expect(r.media[0].plays).toBeGreaterThan(0);
  });

  it('plays music the browser refused before a gesture on the first gesture, without a warning', async () => {
    // Arrange: the browser refuses the piece's first play (no gesture yet).
    const r = rig({ installed: LOBBY, refuseFirst: 'NotAllowedError' });
    r.player.music('bgm_lobby');
    await flush();
    const refused = { paused: r.media[0].paused, plays: r.media[0].plays };

    // Act: the first gesture (the browser now allows it), then another once it plays.
    r.media[0].refuse = null;
    r.doc.dispatchEvent(new Event('pointerup'));
    await flush();
    const played = { paused: r.media[0].paused, plays: r.media[0].plays };
    r.doc.dispatchEvent(new Event('pointerup'));
    await flush();

    // Assert: refused quietly, played on the gesture, and no longer listening after it.
    expect(refused).toEqual({ paused: true, plays: 0 });
    expect(played).toEqual({ paused: false, plays: 1 });
    expect(r.media[0].plays).toBe(1);
    expect(r.warns).toEqual([]);
  });

  it('a play the player itself cut short (its own pause, 끄기 or going away) is no trouble: no warning, no waiting for a gesture', async () => {
    // Arrange: the first play() is interrupted (AbortError), as by the player's own pause().
    const r = rig({ installed: LOBBY, refuseFirst: 'AbortError' });

    // Act
    r.player.music('bgm_lobby');
    await flush();
    r.media[0].refuse = null;
    r.doc.dispatchEvent(new Event('pointerup'));
    await flush();

    // Assert: nothing warned, and no gesture was waited for (the tap played nothing).
    expect(r.warns).toEqual([]);
    expect(r.media[0].plays).toBe(0);
  });

  it('warns once, and throws nothing, when the device will not start', async () => {
    const r = rig({ installed: LOBBY, ctxState: 'suspended', failResume: true });
    r.player.prepare(['sfx_hit']);
    r.doc.dispatchEvent(new Event('pointerup'));
    r.doc.dispatchEvent(new Event('pointerup'));
    await flush();
    expect(r.warns).toHaveLength(1);
  });
});

describe('SoundPlayer: what checks read', () => {
  it('publishes each change: the level, the device, the music and the plays', async () => {
    const r = rig({ installed: LOBBY });
    r.player.music('bgm_lobby');
    await flush();
    r.player.setLevel('low');
    expect(r.states[0]).toMatchObject({ device: 'none', music: null });
    expect(r.states.at(-1)).toEqual({ level: 'low', device: 'running', wanted: 'bgm_lobby', music: 'bgm_lobby', plays: { bgm_lobby: 1 }, cues: {}, away: false });
  });
});
