// Greet — 접속 인사 (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §1). Between the
// title and the lobby, once a launch: one of the characters on the roster (core pickGreeter, drawn
// from its own stream of the launch's seed so the game's rolls stay as they were) stands in the
// dormitory and says one line of his greeting pool (greet_<char>; heat_<char> while he is
// overheated). The line types out in the dialogue window with no controls; a tap finishes it, the
// next tap goes on to the lobby, where he is the featured character for this launch. With nobody
// to greet (no pool) the scene goes straight on to the lobby. The 대표 동료 the player keeps
// (Settings.lobbyRep, a lobby team chip tap) greets instead of the drawn one when he is on the
// roster with a greeting line (lobbyChar.ts repGreeter); the draw still happens first, so the
// line comes from the same place in the stream either way.
// Once a launch means once: a launch that has greeted (GREETED_KEY in the game registry, which a
// reload empties) goes from the title straight on to the lobby (critique 52).
import * as Phaser from 'phaser';
import { characterName } from '../core/labels';
import { pickGreeter, wordOf } from '../core/lines';
import { makeRng } from '../core/rng';
import { personalizeLine } from '../core/text';
import type { ScriptLine } from '../core/types';
import { textureResolver } from '../ui/art';
import { DialogueBox } from '../ui/DialogueBox';
import { centerCamera, viewArea } from '../ui/layout';
import { StoryStage } from '../ui/StoryStage';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { getCtx } from './ctx';
import { screenMusic } from './screenMusic';
import { publishState } from './hookState';
import { LOBBY_CHAR_KEY, repGreeter } from './lobbyChar';
import { uiBounds } from './uiBounds';

/** The game registry key set once this launch has shown its greeting. */
export const GREETED_KEY = 'greeted';

/** Mixed into the launch's seed for the greeting's own random stream. */
const GREET_SALT = 0x6a09e667;

/** The greeting screen. */
export class GreetScene extends Phaser.Scene {
  private theme!: Theme;
  private ready = false;
  private leaving = false;
  private char = '';
  private line: ScriptLine | null = null;
  private box!: DialogueBox;
  /** The window's `complete` as last published. */
  private complete = false;

  constructor() { super('Greet'); }

  create(): void {
    const ctx = getCtx(this), t = this.theme = ctx.theme;
    screenMusic(this, 'greet');
    this.ready = false;
    this.leaving = false;
    this.complete = false;
    this.input.enabled = true;
    centerCamera(this);
    if (this.registry.get(GREETED_KEY) === true) {
      this.scene.start('Lobby');
      return;
    }
    const rng = makeRng((ctx.seed ^ GREET_SALT) >>> 0);
    const drawn = pickGreeter(ctx.pack, ctx.progress, rng);
    const char = drawn === null ? null : repGreeter(ctx.pack, ctx.progress, ctx.settings.lobbyRep) ?? drawn;
    const raw = char ? wordOf(ctx.pack, ctx.progress, char, ctx.tuning, rng) : null;
    if (!char || !raw) {
      this.scene.start('Lobby');
      return;
    }
    this.char = char;
    this.registry.set(LOBBY_CHAR_KEY, char);
    this.registry.set(GREETED_KEY, true);
    this.line = personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle });

    const stage = new StoryStage(this, t, textureResolver(this.textures));
    // The words name the dormitory, so the stage hangs its picture (or the drawn room) with them.
    stage.set({ bg: '협회 숙소', cg: null, portraits: [{ char, name: characterName(ctx.pack, char), pose: null, pos: 'center', lit: true }] }, false);

    const tap = this.add.zone(0, 0, 1, 1).setOrigin(0).setInteractive();
    const fit = (): void => { const v = viewArea(this); tap.setPosition(v.x, v.y).setSize(v.w, v.h); };
    fit();
    this.scale.on('resize', fit);
    this.events.once('shutdown', () => this.scale.off('resize', fit));
    tap.on('pointerdown', () => { if (this.ready) this.box.advance(); });
    this.box = new DialogueBox(this, t, { tuning: ctx.tuning, controls: false, onNext: () => this.leave() });
    wipeIn(this, t, () => {
      this.ready = true;
      this.box.show(this.line!);
      this.publish();
    });
    this.events.on('update', this.watch, this);
    this.events.once('shutdown', () => this.events.off('update', this.watch, this));
    this.publish();
  }

  /** The second tap: on to the lobby. */
  private leave(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.publish();
    wipeTo(this, this.theme, 'Lobby');
  }

  private watch(): void {
    if (this.box && this.box.complete !== this.complete) {
      this.complete = this.box.complete;
      this.publish();
    }
  }

  private publish(): void {
    publishState(this, 'greet', {
      ready: this.ready && !this.leaving,
      char: this.char,
      speaker: this.line?.speaker ?? null,
      text: this.line?.text ?? '',
      complete: this.box?.complete ?? false,
      dialogue: this.box?.bounds() ?? null,
    });
    publishState(this, 'bounds', uiBounds(this));
  }
}
