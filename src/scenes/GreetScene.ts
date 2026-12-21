// Greet — 접속 인사 (spec docs/superpowers/specs/2026-12-21-lobby-care-overheat.md §1). Between the
// title and the lobby, once a launch: one of the characters on the roster (core pickGreeter, drawn
// from its own stream of the launch's seed so the game's rolls stay as they were) stands in the
// dormitory and says one line of his greeting pool (greet_<char>; heat_<char> while he is
// overheated). The line types out in the dialogue window with no controls; a tap finishes it, the
// next tap goes on to the lobby, where he is the featured character for this launch. With nobody
// to greet (no pool) the scene goes straight on to the lobby.
import * as Phaser from 'phaser';
import { characterName } from '../core/labels';
import { pickGreeter, wordOf } from '../core/lines';
import { makeRng } from '../core/rng';
import { personalizeLine } from '../core/text';
import type { ScriptLine } from '../core/types';
import { textureResolver } from '../ui/art';
import { hexToInt, mix } from '../ui/color';
import { DialogueBox } from '../ui/DialogueBox';
import { centerCamera, viewArea } from '../ui/layout';
import { StoryStage } from '../ui/StoryStage';
import { addText } from '../ui/text';
import type { Theme } from '../ui/theme';
import { wipeIn, wipeTo } from '../ui/wipe';
import { getCtx } from './ctx';
import { publishState } from './hookState';
import { LOBBY_CHAR_KEY } from './lobbyChar';
import { uiBounds } from './uiBounds';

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
    const ctx = getCtx(this), t = this.theme = ctx.theme, col = t.colors;
    this.ready = false;
    this.leaving = false;
    this.complete = false;
    this.input.enabled = true;
    centerCamera(this);
    const rng = makeRng((ctx.seed ^ GREET_SALT) >>> 0);
    const char = pickGreeter(ctx.pack, ctx.progress, rng);
    const raw = char ? wordOf(ctx.pack, ctx.progress, char, ctx.tuning, rng) : null;
    if (!char || !raw) {
      this.scene.start('Lobby');
      return;
    }
    this.char = char;
    this.registry.set(LOBBY_CHAR_KEY, char);
    this.line = personalizeLine(raw, { name: ctx.progress.playerName, title: ctx.playerTitle });

    const stage = new StoryStage(this, t, textureResolver(this.textures));
    // The dormitory's tone over the night, as the lobby has it, until the room's art exists.
    const room = this.add.graphics();
    const paint = (): void => { const v = viewArea(this); room.clear().fillStyle(hexToInt(mix(col.bg, col.panelEdge, 0.08)), 1).fillRect(v.x, v.y, v.w, v.h); };
    paint();
    this.scale.on('resize', paint);
    this.events.once('shutdown', () => this.scale.off('resize', paint));
    stage.addAt(room, 0);
    stage.set({ bg: null, cg: null, portraits: [{ char, name: characterName(ctx.pack, char), pose: null, pos: 'center', lit: true }] }, false);
    addText(this, t, 'caption', '협회 숙소', col.textDim).setPosition(t.space[9], t.space[6]);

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
