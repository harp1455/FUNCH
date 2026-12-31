import type * as Phaser from 'phaser';
import { fatigueOf, heatLevel } from '../core/care';
import type { ContentPack } from '../core/types';
import { characterName } from '../core/labels';
import { faceArt, textureResolver } from '../ui/art';
import { BAKE, portraitTexture } from '../ui/bake';
import { Button } from '../ui/Button';
import { hexToInt } from '../ui/color';
import { soundCue } from '../ui/soundCue';
import { HEAT_TONE } from '../ui/marks';
import { viewArea } from '../ui/layout';
import { addText, fitText } from '../ui/text';
import { TextField } from '../ui/TextField';
import { closeOnBack } from './backRoute';
import { getCtx } from './ctx';
import { publishState } from './hookState';

const roles = ['전체', '공격', '방어', '지원'] as const;
const pageSize = 12;
/** The state tag of a 고정 출격 member: his card here, and on the party screen his slot and chip. */
export const FIXED_LABEL = '고정';
/** The open picker's name among the scene's objects, and its key in window.game.state (hookState). */
const NAME = 'roster';

/**
 * What the open picker publishes as window.game.state.roster (null once it closes): each card of
 * the page it shows, in order, with where it is and the words after his role on it, such as
 * ['편성 중'], ['고정'] or ['고정', '과열'] (drawn joined by "   /   ").
 */
export type RosterCardView = { id: string; status: string[]; rect: { x: number; y: number; w: number; h: number } };

/** Presentation categories, independent of the combat rules. */
export function roleOf(id: string, pack: ContentPack): string {
  if (id === 'taeho' || id === 'giseok') return '방어';
  if (id === 'ijun' || id === 'mujin') return '공격';
  const skills = pack.characters[id]?.skills.map(skill => pack.skills[skill]?.kind) ?? [];
  if (id === 'doyun' || skills.includes('heal')) return '지원';
  return skills.includes('guard') ? '방어' : '공격';
}

/** True while the picker is open over `scene`: nothing under it may scroll or take a tap. */
export function rosterOpen(scene: Phaser.Scene): boolean {
  return scene.children.getByName(NAME) !== null;
}

/**
 * The searchable member list over a screen (편성, 케어, 회상); only the visible page has portrait cards.
 * A tap on a card closes it, gives the member to `pick` and sounds the button tap (`pick` sounds
 * none of its own). With `party` each card says whether he
 * is in it; without, his 히트. A member of `fixed` (고정 출격, core party.ts fixedMembers)
 * says "고정" (and "과열" after it while he is overheated); what a tap on him does is `pick`'s (the
 * party screen keeps him). While it is open, the page it shows is published as
 * window.game.state.roster ({ cards: RosterCardView[] }), and null once it closes. Returns false
 * (nothing opens) when the picker is open already, so a button that opens it can sound no tap then.
 * @example openRoster(this, roster, this.selected, id => this.tapChip(id), this.draft, this.fixed)
 */
export function openRoster(scene: Phaser.Scene, ids: readonly string[], selected: string,
  pick: (id: string) => void, party?: readonly string[], fixed: readonly string[] = []): boolean {
  if (rosterOpen(scene)) return false;
  const { theme: t, pack, progress, tuning } = getCtx(scene), col = t.colors, v = viewArea(scene);
  const box = scene.add.container(0, 0).setDepth(800).setName(NAME);
  const content = scene.add.container(0, 0);
  const block = scene.add.rectangle(v.x, v.y, v.w, v.h, hexToInt(col.bg), 0.98).setOrigin(0).setInteractive();
  const title = addText(scene, t, 'subheading', party ? '편성할 대원' : '대원 선택', col.paper).setPosition(92, 70);
  const search = scene.add.rectangle(410, 54, 460, 88, hexToInt(col.blue)).setOrigin(0);
  box.add([block, title, search, content]);
  const art = textureResolver(scene.textures);
  let filter = 0, page = Math.max(0, Math.floor(ids.indexOf(selected) / pageSize));
  const refit = () => { const now = viewArea(scene); block.setPosition(now.x, now.y).setSize(now.w, now.h); };
  scene.scale.on('resize', refit);
  box.once('destroy', () => scene.scale.off('resize', refit));
  const close = () => {
    input.destroy();
    box.destroy();
    publishState(scene, NAME, null);
  };

  const btn = (x: number, y: number, width: number, label: string, onTap: () => void | boolean) => {
    const b = new Button(scene, x, y, { width, height: 88, theme: t, label, variant: 'secondary', onTap });
    box.add(b);
    return b;
  };
  // A role tab shows its members from the first page; the tab shown on its first page already does
  // nothing and sounds no tap (false).
  const tabs = roles.map((label, i) => btn(904 + i * 174, 54, 156, label, () => {
    if (filter === i && page === 0) return false;
    filter = i; page = 0; paint();
    return true;
  }).setName(`roster-tab-${i}`));
  btn(1640, 54, 184, '닫기', close);
  closeOnBack(box, close); // the back button closes the list as its 닫기 does
  const prev = btn(604, 922, 180, '이전', () => { page--; paint(); });
  const next = btn(1136, 922, 180, '다음', () => { page++; paint(); });
  const count = addText(scene, t, 'cue', '', col.paper).setOrigin(0.5).setPosition(960, 966);
  box.add(count);
  const input = new TextField(scene, { x: 432, y: 54, w: 420, h: 88 }, {
    id: 'roster-search', theme: t, token: 'labelSmall', maxLength: 40,
    onInput: () => { page = 0; paint(); }, onSubmit: () => input.el.blur(),
  });
  input.el.placeholder = '이름 검색';
  input.el.setAttribute('aria-label', '대원 이름 검색');
  function paint(): void {
    content.removeAll(true);
    const q = input.value.normalize().trim().toLowerCase();
    const matches = ids.filter(id => (!filter || roleOf(id, pack) === roles[filter]) && characterName(pack, id).normalize().toLowerCase().includes(q));
    const n = Math.max(1, Math.ceil(matches.length / pageSize));
    tabs.forEach((b, i) => b.setSelected(i === filter));
    prev.setDisabled(page <= 0);
    next.setDisabled(page + 1 >= n);
    count.setText((page + 1) + ' / ' + n);
    if (!matches.length) content.add(addText(scene, t, 'label', '조건에 맞는 대원이 없습니다', col.textDim).setPosition(960, 520).setOrigin(0.5));
    const cards: RosterCardView[] = [];
    matches.slice(page * pageSize, (page + 1) * pageSize).forEach((id, i) => {
      const x = 92 + i % 6 * 292, y = 194 + Math.floor(i / 6) * 352;
      const face = faceArt(art, id);
      const key = portraitTexture(scene, t, 'picker', 268, 324, {
        char: id, art: face?.key ?? null, focusY: face?.focusY ?? 0, band: 0.56,
        shape: (w, h) => [{x: 0, y: 0}, {x: w, y: 0}, {x: w, y: h}, {x: 0, y: h}],
      });
      const image = scene.add.image(x, y, key).setOrigin(0).setScale(1 / BAKE).setInteractive({ useHandCursor: true });
      // A tap only: a press that began here and hardly moved, never the end of a drag. It sounds the
      // button tap (here, not in `pick`: the party screen's own chips sound theirs).
      let pressed = false;
      image.on('pointerdown', () => { pressed = true; }).on('pointerout', () => { pressed = false; });
      image.on('pointerup', (p: Phaser.Input.Pointer) => {
        if (!pressed || p.getDistance() > t.space[4]) return;
        close();
        pick(id);
        soundCue(scene, 'ui.tap');
      });
      const name = addText(scene, t, 'cue', '', col.paper).setPosition(x + 16, y + 222);
      fitText(name, characterName(pack, id), { w: 232, h: 44 });
      const level = heatLevel(progress, id, tuning), hot = level === 'over', heat = `히트 ${fatigueOf(progress, id)}`;
      const status = fixed.includes(id) ? (hot ? [FIXED_LABEL, '과열'] : [FIXED_LABEL])
        : [party?.includes(id) ? '편성 중' : hot ? '과열' : party ? '편성 추가' : heat];
      // A tag that shows his 히트 (or 과열) takes its level's colour, as his bar in the lobby and care room.
      const tone = hot || status.includes(heat) ? col[HEAT_TONE[level]] : col.flare;
      const tag = addText(scene, t, 'caption', '', tone).setPosition(x + 16, y + 274);
      fitText(tag, [roleOf(id, pack), ...status].join('   /   '), { w: 236, h: 32 });
      content.add([image, name, tag]);
      if (id === selected) content.add(scene.add.graphics().lineStyle(4, hexToInt(col.surge)).strokeRoundedRect(x, y, 268, 324, 6));
      cards.push({ id, status, rect: { x, y, w: 268, h: 324 } });
    });
    publishState(scene, NAME, { cards } satisfies { cards: RosterCardView[] });
  }
  paint();
  return true;
}
