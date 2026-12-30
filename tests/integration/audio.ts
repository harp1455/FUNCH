// Playwright helpers: a stand-in audio device and media element for the sound checks (통합 할 일 13,
// spec docs/superpowers/specs/2026-12-30-sound-design.md; src/platform/sound.ts SoundPlayer). Nothing
// really decodes or plays: what is checked is what the player asks of them. The sounds are bytes made
// in the check (contentServer.ts mp3(n), whose n is byte 10): no sound file is in the repository.
import type { Page } from '@playwright/test';

/** What the stand-in media element keeps on the page: every src it was given and the elements playing now. */
export type Media = { srcs: string[]; playing: number };

/**
 * What the stand-in device keeps on the page: by mp3(n)'s n, each effect decoded, started, and
 * stopped while still sounding (cut short).
 */
export type Voices = { decoded: number[]; started: number[]; stopped: number[] };

/**
 * The n of an mp3(n) whose effect "lasts" thirty seconds (a cut-in's), so a skip can cut it short
 * while it still rings; lower ones last a tenth. The voice ends by the page's wall clock, and a
 * loaded box's game clock ran several times slower, so five seconds once ran out before a skip landed.
 */
export const LONG = 200;

/**
 * A stand-in audio device (as window.GAME_AUDIO) and media element, on this and every later load.
 * The device starts suspended, as a browser's does before a gesture, and resume() starts it. An
 * effect "decodes" to a tenth of a second (thirty for mp3(n ≥ LONG)) and ends on its own after that,
 * or soon after stop(), as a browser's does, so the player's voice limit frees again.
 */
export async function fakeAudio(page: Page): Promise<void> {
  await page.addInitScript((long) => {
    const node = (): object => ({ connect: () => undefined, disconnect: () => undefined });
    const param = (): object => {
      const p = { value: 1, cancelScheduledValues: () => p, setValueAtTime: (v: number) => { p.value = v; return p; }, linearRampToValueAtTime: (v: number) => { p.value = v; return p; } };
      return p;
    };
    const voices = { decoded: [] as number[], started: [] as number[], stopped: [] as number[] };
    (window as unknown as { __voices: typeof voices }).__voices = voices;
    type Buf = { id: number; length: number; numberOfChannels: number; sampleRate: number; duration: number };
    const source = (): object => {
      let over = false, timer = 0;
      const src = {
        ...node(), buffer: null as Buf | null, onended: null as null | (() => void),
        end(): void { if (over) return; over = true; window.clearTimeout(timer); src.onended?.(); },
        start(): void { voices.started.push(src.buffer!.id); timer = window.setTimeout(() => src.end(), src.buffer!.duration * 1000); },
        stop(): void { if (!over) voices.stopped.push(src.buffer!.id); window.setTimeout(() => src.end(), 0); },
      };
      return src;
    };
    const ctx = {
      state: 'suspended', currentTime: 0, destination: node(), onstatechange: null as null | (() => void),
      createGain: () => ({ ...node(), gain: param() }),
      createMediaElementSource: () => node(),
      decodeAudioData: (buf: ArrayBuffer): Promise<Buf> => {
        const id = new Uint8Array(buf)[10] ?? 0;
        voices.decoded.push(id);
        return Promise.resolve({ id, length: 4410, numberOfChannels: 1, sampleRate: 44100, duration: id >= long ? 30 : 0.1 });
      },
      createBufferSource: source,
      resume(): Promise<void> { ctx.state = 'running'; ctx.onstatechange?.(); return Promise.resolve(); },
      suspend(): Promise<void> { ctx.state = 'suspended'; ctx.onstatechange?.(); return Promise.resolve(); },
    };
    window.GAME_AUDIO = ctx as unknown as AudioContext;
    const media = { srcs: [] as string[], playing: 0 };
    (window as unknown as { __media: typeof media }).__media = media;
    type El = HTMLMediaElement & { __src?: string; __on?: boolean };
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      get(this: El) { return this.__src ?? ''; },
      set(this: El, v: string) { this.__src = v; media.srcs.push(v); },
    });
    HTMLMediaElement.prototype.play = function (this: El) {
      if (!this.__on) media.playing += 1;
      this.__on = true;
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function (this: El) {
      if (this.__on) media.playing -= 1;
      this.__on = false;
    };
  }, LONG);
}

/** What the stand-in device kept (fakeAudio). */
export const voices = (page: Page): Promise<Voices> => page.evaluate(() => (window as unknown as { __voices: Voices }).__voices);
