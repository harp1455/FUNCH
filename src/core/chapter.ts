// The current chapter as the lobby shows it (docs/ui/ui-direction.md §3.5): each node with its
// kind, title and state, and the next node on the main path. Pure: no Phaser.
import { evaluate, onceEach } from './conditions';
import { SCENE_KIND_NAMES, characterName, describeCondition, runTitle, sceneTitle, type ConditionView } from './labels';
import type { Progress } from './progress';
import { standInCondition } from './standIn';
import type { ChapterDef, ContentPack, StatBlock } from './types';

/** A node's state: finished, playable now, or waiting on conditions. */
export type NodeState = 'done' | 'open' | 'locked';

/** One chapter node as the lobby lists it. */
export type NodeView = {
  id: string;
  type: ChapterDef['nodes'][number]['type'];
  /** What the node points at: a SceneDef id, a RunDef id, a character id (interact) or a minigame id. */
  ref: string;
  /** Short kind label: 이야기 / 결속 장면 / 토벌 / 케어 / 미니게임. */
  kind: string;
  /** Display title, e.g. "제1장 1화", "제1장 토벌", "카이 케어". */
  title: string;
  state: NodeState;
  /** The node's conditions (and, for a scene node, the scene's own), met or not, in data order. */
  conditions: ConditionView[];
};

/**
 * The chapter the lobby shows: the save's `p.chapter` when the pack has it, else the pack's first
 * chapter (G-03). A save's chapter can belong to a pack that is missing at this boot (a bad
 * download boots with the base pack), so the save keeps its own id and only this view falls back;
 * with no chapters at all it is `p.chapter`.
 * @example const ch = pack.chapters[chapterIdOf(pack, progress)];
 */
export function chapterIdOf(pack: ContentPack, p: Progress): string {
  if (Object.hasOwn(pack.chapters, p.chapter)) return p.chapter;
  return Object.keys(pack.chapters)[0] ?? p.chapter;
}

/**
 * Every node of the lobby's chapter (chapterIdOf) in order. A scene node is done once seen and a run node once its
 * quest is done; care and minigame nodes repeat, so they are never done. A node that is not
 * done is open when its conditions — the node's `requires` plus, for a scene node, the scene's
 * own `requires`, each counted once — are all met and its scene stands in for nothing (SceneDef
 * `standIn`), else locked. A stand-in's reason ends the conditions, of a done node too (whose
 * scene the lobby then offers no replay of: it would show the stand-in's text). A pack with no
 * chapters gives an empty list.
 * @example chapterNodes(pack, progress, c => effectiveStats(c, progress, pack))
 */
export function chapterNodes(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock): NodeView[] {
  const ch = pack.chapters[chapterIdOf(pack, p)];
  if (!ch) return [];
  return ch.nodes.map((n) => {
    const scene = n.type === 'scene' ? pack.scenes[n.ref] : undefined;
    const conds = onceEach([...n.requires, ...(scene?.requires ?? [])]);
    const quest = n.type === 'run' ? pack.runs[n.ref]?.completesQuest : undefined;
    const done = n.type === 'scene' ? p.seenScenes.includes(n.ref) : quest !== undefined && p.questsDone.includes(quest);
    const stand = standInCondition(scene);
    const state: NodeState = done ? 'done' : !stand && evaluate(conds, p, statsOf).ok ? 'open' : 'locked';
    const views = conds.map((c) => describeCondition(c, pack, p, statsOf));
    return {
      id: n.id, type: n.type, ref: n.ref, ...labelsOf(pack, n.type, n.ref), state,
      conditions: stand ? [...views, stand] : views,
    };
  });
}

function labelsOf(pack: ContentPack, type: NodeView['type'], ref: string): { kind: string; title: string } {
  switch (type) {
    case 'scene': return { kind: SCENE_KIND_NAMES[pack.scenes[ref]?.kind === 'adult' ? 'adult' : 'story'], title: sceneTitle(pack, ref) };
    case 'run': return { kind: '토벌', title: runTitle(pack, ref) };
    case 'interact': return { kind: '케어', title: `${characterName(pack, ref)} 케어` };
    case 'minigame': return { kind: '미니게임', title: '미니게임' };
  }
}

/** The first scene or run node that is not done (the lobby's "다음 —" line), or null when all are. */
export function nextNode(nodes: readonly NodeView[]): NodeView | null {
  return nodes.find((n) => (n.type === 'scene' || n.type === 'run') && n.state !== 'done') ?? null;
}

/** The chapter's 1-based position in the pack ("CHAPTER 01"), or 0 when the pack has no such chapter. */
export function chapterNumber(pack: ContentPack, chapterId: string): number {
  return Object.keys(pack.chapters).indexOf(chapterId) + 1;
}

/**
 * The run the lobby's 출격 heads for: the first run node not done, else the last run (a replay),
 * with its 1-based place among the chapter's runs. Null when the chapter has no run.
 * @example const r = sortieRun(chapterNodes(pack, progress, statsOf)); // r.node.ref, `토벌 ${r.n}/${r.of}`
 */
export function sortieRun(nodes: readonly NodeView[]): { node: NodeView; n: number; of: number } | null {
  const runs = nodes.filter((n) => n.type === 'run');
  if (runs.length === 0) return null;
  const open = runs.findIndex((n) => n.state !== 'done');
  const k = open < 0 ? runs.length - 1 : open;
  return { node: runs[k], n: k + 1, of: runs.length };
}
