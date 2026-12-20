// The protagonist in script text (R24: a blank character the player names). Scripts stay raw and
// carry two placeholders; the story screen fills them at display time:
//   {{user}}   the player's name (progress.playerName) — the honorific when no name is set
//   {{title}}  the honorific, config meta.playerTitle ("담당관")
// Both work in a line's text, its speaker (a line the protagonist speaks) and its choice texts.
// A writer avoids a particle right after a placeholder (은/는, 이/가 depend on the name's last
// syllable): "{{user}}, …", "{{title}} 일지" read right with any name. Pure: no Phaser.
import type { ScriptLine } from './types';

/** A line's `speaker` when the protagonist speaks: the name plate then shows the player's name. */
export const PLAYER_SPEAKER = '{{user}}';

/** Who the protagonist is: the name the player gave and the honorific others use. */
export type PlayerNames = { name: string; title: string };

const PLACEHOLDER = /\{\{(user|title)\}\}/g;

/**
 * `s` with every `{{user}}` replaced by the name (the honorific when the name is empty or blank)
 * and every `{{title}}` by the honorific. One pass, so a name is inserted literally, even one
 * that looks like a placeholder.
 * @example fillNames('왔구나, {{user}}.', { name: '한결', title: '담당관' }) // '왔구나, 한결.'
 */
export function fillNames(s: string, who: PlayerNames): string {
  const name = who.name.trim() === '' ? who.title : who.name;
  return s.replace(PLACEHOLDER, (_m, key: string) => (key === 'user' ? name : who.title));
}

/**
 * A script line as the player sees it: text, speaker, direction and choice texts with the names filled in.
 * Returns a new line; the script's own line is never changed.
 * @example box.show(personalizeLine(current(cur, pack), { name: progress.playerName, title: ctx.playerTitle }))
 */
export function personalizeLine(line: ScriptLine, who: PlayerNames): ScriptLine {
  const out: ScriptLine = { ...line, text: fillNames(line.text, who) };
  if (line.speaker !== undefined) out.speaker = fillNames(line.speaker, who);
  if (line.direction !== undefined) out.direction = fillNames(line.direction, who);
  if (line.choice) out.choice = line.choice.map((c) => ({ ...c, text: fillNames(c.text, who) }));
  return out;
}
