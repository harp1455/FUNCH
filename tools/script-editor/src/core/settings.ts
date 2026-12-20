// App-wide tables the md does not carry (spec §5): who is who, and which picture key a
// background or direction description stands for. Stored on the device (src/store).

/** One cast member: the names used in scripts, the game character id and the name tag colour. */
export type CastEntry = { names: string[]; charId: string; color: string };

/** `artKeys` maps a `[배경: …]`/`[연출: …]` description (text after the colon) to a picture key.
 * `heroName` stands in for {{user}} in the preview. */
export type Settings = { cast: CastEntry[]; artKeys: Record<string, string>; heroName: string };

/** The current cast (world doc §5, names provisional). Ids follow the art draft file names. */
export const DEFAULT_SETTINGS: Settings = {
  cast: [
    { names: ['태호', '강태호'], charId: 'taeho', color: '#c4532d' },
    { names: ['이준', '백이준'], charId: 'ijun', color: '#2f7d8c' },
    { names: ['도윤', '서도윤'], charId: 'doyun', color: '#6b7b2f' },
    { names: ['무진'], charId: 'mujin', color: '#8a5a2b' },
    { names: ['기석', '한기석'], charId: 'giseok', color: '#5b5f97' },
  ],
  artKeys: {},
  heroName: '담당관',
};

/** The cast entry a script name belongs to, or undefined. */
export function castOf(s: Settings, name: string): CastEntry | undefined {
  const n = name.trim();
  return s.cast.find(c => c.names.includes(n));
}
