// The current chapter as the lobby shows it (docs/ui/ui-direction.md §3.5): each node with its
// kind, title and state, the next thing to do (spec 2026-12-26-chapter-advance-design §1: the
// lobby's main button, the goal card's 다음 line and the list's ember marker all read nextStep),
// and the main-path and 결속 장면 counts. Pure: no Phaser.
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
  /** Short kind label: 이야기 / 결속 장면 / 토벌 / 의뢰 (a companion's 전담 의뢰, RunDef `commission`) / 케어 / 미니게임. */
  kind: string;
  /** Display title, e.g. "제1장 1화", "제1장 토벌", "카이 케어". */
  title: string;
  state: NodeState;
  /** The node's conditions (and, for a scene node, the scene's own), met or not, in data order. */
  conditions: ConditionView[];
  /**
   * On the main path (본편): a run that is no 전담 의뢰 (RunDef `commission`, 통합 14), or a scene
   * node whose scene is a story (`kind: 'story'`). Nothing else is: not a 의뢰, a 결속 장면, a care
   * node, or a scene of any other kind (통합 8 adds `episode`); the next step, its replay, sortieRun
   * and earlierRuns never point at them.
   */
  main: boolean;
  /** A 결속 장면: a scene node whose scene is an adult scene (`kind: 'adult'`). chapterCounts counts these apart. */
  bond: boolean;
  /**
   * A story scene that a run node of the same chapter plays first (RunDef `intro`, e.g. 「첫 출동」
   * before 머슬팩토리): that run's id. The party screen's 출격 plays it, so nextStep points at the run
   * instead; the list keeps its row and its replay.
   */
  introOf?: string;
};

/** What nextStep reads besides the nodes. */
export type NextStepOptions = {
  /** A companion who calls the player to the care room (spec §5: 태호's guide), or null for none. */
  lead?: string | null;
  /** The run nodes of the chapters before this one, in pack order: where a replay is found when this chapter has no run won. */
  earlier?: readonly NodeView[];
  /**
   * The fixed companion (고정 출격) of run `runId` who is overheated, or null for none (the lobby
   * passes core care.ts hotFixed over core party.ts fixedMembers): such a run does not start, so the
   * step calls him to the care room instead (통합 8, 정하실 것 8).
   */
  calm?: (runId: string) => string | null;
};

/** The lobby's next step (nextStep): call to the care room, a story, a run (new or again), or nothing yet. */
export type NextStep =
  | { kind: 'care'; char: string; why: 'lead' | 'calm' }
  | { kind: 'scene'; node: NodeView }
  | { kind: 'run'; node: NodeView; replay: boolean }
  | { kind: 'wait'; node: NodeView | null };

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
 * Every node of chapter `chapterId` (default: the lobby's, chapterIdOf) in order, less its
 * minigame nodes: the node type stays valid in packs (old APKs and R2 packs still carry it) but no
 * minigame is built, so its row would only ever say 준비 중 (critique 39). A 전담 의뢰 (RunDef
 * `commission`) is left out too while its companion is not on the roster: its row would name him
 * before the story does (as 회상 leaves his cards out, gallery.ts onRoster). A scene node is done once
 * seen and a run node once its quest is done; care nodes repeat, so they are never done. A node
 * that is not done is open when its conditions — the node's `requires` plus, for a scene node, the
 * scene's own `requires`, each counted once — are all met and its scene stands in for nothing
 * (SceneDef `standIn`), else locked. A stand-in's reason ends the conditions, of a done node too
 * (whose scene the lobby then offers no replay of: it would show the stand-in's text). A chapter
 * the pack does not have, or a pack with no chapters, gives an empty list.
 * @example chapterNodes(pack, progress, c => effectiveStats(c, progress, pack))
 */
export function chapterNodes(
  pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, chapterId: string = chapterIdOf(pack, p),
): NodeView[] {
  const ch = Object.hasOwn(pack.chapters, chapterId) ? pack.chapters[chapterId] : undefined;
  if (!ch) return [];
  // The runs of this chapter by the story scene each plays first (RunDef `intro`).
  const intros = new Map<string, string>();
  for (const n of ch.nodes) {
    const intro = n.type === 'run' && Object.hasOwn(pack.runs, n.ref) ? pack.runs[n.ref].intro?.scene : undefined;
    if (intro !== undefined && !intros.has(intro)) intros.set(intro, n.ref);
  }
  const away = (n: (typeof ch.nodes)[number]): boolean => n.type === 'run' && isCommission(pack, n.ref) && !p.roster.includes(pack.runs[n.ref].commission as string);
  return ch.nodes.filter((n) => n.type !== 'minigame' && !away(n)).map((n) => {
    const scene = n.type === 'scene' ? pack.scenes[n.ref] : undefined;
    const conds = onceEach([...n.requires, ...(scene?.requires ?? [])]);
    const quest = n.type === 'run' ? pack.runs[n.ref]?.completesQuest : undefined;
    const done = n.type === 'scene' ? p.seenScenes.includes(n.ref) : quest !== undefined && p.questsDone.includes(quest);
    const stand = standInCondition(scene);
    const state: NodeState = done ? 'done' : !stand && evaluate(conds, p, statsOf).ok ? 'open' : 'locked';
    const views = conds.map((c) => describeCondition(c, pack, p, statsOf));
    // By the scene's kind, never by "not adult": a kind added later is neither (spec §1).
    const main = (n.type === 'run' && !isCommission(pack, n.ref)) || (n.type === 'scene' && scene?.kind === 'story');
    const bond = n.type === 'scene' && scene?.kind === 'adult';
    const introOf = n.type === 'scene' && main ? intros.get(n.ref) : undefined;
    return {
      id: n.id, type: n.type, ref: n.ref, ...labelsOf(pack, n.type, n.ref), state,
      conditions: stand ? [...views, stand] : views, main, bond, ...(introOf !== undefined ? { introOf } : {}),
    };
  });
}

/** Whether run `runId` is a companion's 전담 의뢰 (RunDef `commission`), off the main path. */
function isCommission(pack: ContentPack, runId: string): boolean {
  return Object.hasOwn(pack.runs, runId) && typeof pack.runs[runId].commission === 'string';
}

/** The kind label of a 전담 의뢰 row (NodeView `kind`). */
export const COMMISSION_KIND = '의뢰';

function labelsOf(pack: ContentPack, type: NodeView['type'], ref: string): { kind: string; title: string } {
  switch (type) {
    case 'scene': return { kind: SCENE_KIND_NAMES[pack.scenes[ref]?.kind === 'adult' ? 'adult' : 'story'], title: sceneTitle(pack, ref) };
    case 'run': return { kind: isCommission(pack, ref) ? COMMISSION_KIND : '토벌', title: runTitle(pack, ref) };
    case 'interact': return { kind: '케어', title: `${characterName(pack, ref)} 케어` };
    case 'minigame': return { kind: '미니게임', title: '미니게임' };
  }
}

/**
 * What the lobby's main button does next (spec 2026-12-26-chapter-advance-design §1):
 * - `care`: a companion calls the player to the care room. `why: 'lead'` (`opts.lead`, his id) is
 *   태호's first guide there (spec §5), before anything else. `why: 'calm'` stands in for a `run`
 *   step (new or a replay) whose run has a fixed companion overheated (`opts.calm`, 통합 8): the
 *   hunt would not start, so the step sends him to 과열 진정 first.
 * - `scene`: the first open main-path story scene, in list order.
 * - `run` with `replay: false`: the first open main-path run. A story scene that is a run's intro (NodeView
 *   `introOf`) is the target only once its run is won (an older save won the run before the intro
 *   existed): while the intro is open and not seen and its run is open, the step is that run (the
 *   party screen's 출격 plays the intro first); while its run is locked it is passed over.
 * - `run` with `replay: true`: with nothing open on the main path, the last main-path run of this
 *   chapter already won; when this chapter has none won, the last won among `opts.earlier` (earlier
 *   chapters' run nodes in pack order, so the nearest earlier chapter with a run won).
 * - `wait`: nothing to play or replay; `node` is the first main-path node still locked (the one
 *   whose condition the button names), else the first one not done, else null (blockedNode).
 * The list's order picks, not "the first not done": an open story is the target even while the
 * next run still waits. Only main-path nodes (NodeView `main`) are ever a step or a replay: a 결속
 * 장면, a care node, an episode and a 전담 의뢰 run (통합 14) never are. Options are an object so
 * later steps can add theirs.
 * @example const step = nextStep(chapterNodes(pack, progress, statsOf), { lead: null, earlier: [] });
 */
export function nextStep(nodes: readonly NodeView[], opts: NextStepOptions = {}): NextStep {
  if (opts.lead) return { kind: 'care', char: opts.lead, why: 'lead' };
  const run = (node: NodeView, replay: boolean): NextStep => {
    const hot = opts.calm?.(node.ref) ?? null;
    return hot ? { kind: 'care', char: hot, why: 'calm' } : { kind: 'run', node, replay };
  };
  for (const n of nodes) {
    if (!n.main || n.state !== 'open') continue;
    if (n.introOf !== undefined) {
      const intro = nodes.find((r) => r.type === 'run' && r.ref === n.introOf);
      if (intro?.state === 'open') return run(intro, false);
      if (intro?.state === 'done') return { kind: 'scene', node: n };
      continue;
    }
    return n.type === 'run' ? run(n, false) : { kind: 'scene', node: n };
  }
  const lastWon = (list: readonly NodeView[]): NodeView | undefined => list.filter((n) => n.type === 'run' && n.main && n.state === 'done').at(-1);
  const again = lastWon(nodes) ?? lastWon(opts.earlier ?? []);
  if (again) return run(again, true);
  return { kind: 'wait', node: blockedNode(nodes) };
}

/**
 * The main-path node that holds the chapter up when nothing on it can be played: the first one
 * still locked, else the first one not done, else null (every main-path node done).
 */
function blockedNode(nodes: readonly NodeView[]): NodeView | null {
  const waiting = nodes.filter((n) => n.main && n.state !== 'done');
  return waiting.find((n) => n.state === 'locked') ?? waiting[0] ?? null;
}

/**
 * The node the lobby's goal card names on its 다음 line and the chapter list marks with the ember:
 * the one nextStep points at when it is a story scene or a run not yet won; on a replay or a wait,
 * the main-path node that holds the chapter up (the first still locked), so a story still to come
 * is named although the button replays a hunt. Null only when every main-path node is done (the
 * goal card then says the chapter's story is done). It reads the nodes alone, with no care call
 * (NextStepOptions `lead`): while a companion calls to the care room, it still names the main path.
 * @example const next = nextNode(nodes); next ? `다음 — ${next.title}` : '이 장의 이야기를 모두 마쳤습니다'
 */
export function nextNode(nodes: readonly NodeView[]): NodeView | null {
  const s = nextStep(nodes);
  if (s.kind === 'scene' || (s.kind === 'run' && !s.replay)) return s.node;
  return blockedNode(nodes);
}

/** How far a chapter has come: its main path (본편: stories and runs other than a 전담 의뢰, NodeView `main`) and its 결속 장면, each done of all. */
export type ChapterCounts = { main: { done: number; total: number }; bond: { done: number; total: number } };

/**
 * The chapter's main-path nodes (NodeView `main`) and its 결속 장면 (adult scene nodes), each counted
 * done of all; care nodes, 전담 의뢰 runs (RunDef `commission`) and scenes of any other kind count in
 * neither.
 * @example const c = chapterCounts(nodes); `제1장 · ${c.main.done} / ${c.main.total}`
 */
export function chapterCounts(nodes: readonly NodeView[]): ChapterCounts {
  const count = (list: readonly NodeView[]): { done: number; total: number } => ({ done: list.filter((n) => n.state === 'done').length, total: list.length });
  return { main: count(nodes.filter((n) => n.main)), bond: count(nodes.filter((n) => n.bond)) };
}

/** The chapter's 1-based position in the pack ("CHAPTER 01"), or 0 when the pack has no such chapter. */
export function chapterNumber(pack: ContentPack, chapterId: string): number {
  return Object.keys(pack.chapters).indexOf(chapterId) + 1;
}

/**
 * The run the lobby's 출격 heads for: the first main-path run node not done, else the last one (a
 * replay), with its 1-based place among the chapter's main-path runs; a 전담 의뢰 is never it. Null
 * when the chapter has no such run.
 * @example const r = sortieRun(chapterNodes(pack, progress, statsOf)); // r.node.ref, `토벌 ${r.n}/${r.of}`
 */
export function sortieRun(nodes: readonly NodeView[]): { node: NodeView; n: number; of: number } | null {
  const runs = nodes.filter((n) => n.type === 'run' && n.main);
  if (runs.length === 0) return null;
  const open = runs.findIndex((n) => n.state !== 'done');
  const k = open < 0 ? runs.length - 1 : open;
  return { node: runs[k], n: k + 1, of: runs.length };
}

/**
 * Progress moved on to the next chapter in pack order while the one it is in is finished (spec
 * 2026-12-26-chapter-advance-design §4): a chapter ends only when it has nodes and a `nextRequires`
 * that is not empty and is all met, and only when a chapter follows it in the pack; the move
 * repeats while the chapter it lands in is finished too. A chapter with no node (준비 중) and one
 * with no `nextRequires` never end, so the last chapter, an empty one and a chapter whose end is
 * not written yet all hold the player. A `p.chapter` the pack does not have stays as it is (G-03:
 * the lobby shows the pack's first chapter for it, chapterIdOf, and the save keeps its own id).
 * Only `chapter` changes, so the save format is the same; `p` itself comes back when nothing moves.
 * commitProgress (src/scenes/ctx.ts) calls it on every commit, after withJoined.
 * @example
 * const moved = advanceChapter(pack, progress, (c) => effectiveStats(c, progress, pack));
 * if (moved.chapter !== progress.chapter) console.log(`${progress.chapter} -> ${moved.chapter}`); // 'ch1 -> ch2'
 */
export function advanceChapter(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock): Progress {
  const order = Object.keys(pack.chapters);
  let at = p.chapter;
  for (;;) {
    if (!Object.hasOwn(pack.chapters, at)) break;
    const ch = pack.chapters[at], ends = Array.isArray(ch.nextRequires) ? ch.nextRequires : [];
    const after = order[order.indexOf(at) + 1];
    if (!Array.isArray(ch.nodes) || ch.nodes.length === 0 || ends.length === 0 || after === undefined) break;
    if (!evaluate(ends, p, statsOf).ok) break;
    at = after;
  }
  return at === p.chapter ? p : { ...p, chapter: at };
}

/**
 * The chapters the story list has tabs for: from the pack's first chapter up to the lobby's
 * (chapterIdOf), in pack order. Just the first chapter while the player is in it, and empty for a
 * pack with no chapters.
 * @example chapterTabs(pack, progress) // ['ch1', 'ch2'] once chapter 2 has opened
 */
export function chapterTabs(pack: ContentPack, p: Progress): string[] {
  const order = Object.keys(pack.chapters), at = order.indexOf(chapterIdOf(pack, p));
  return at < 0 ? [] : order.slice(0, at + 1);
}

/**
 * The main-path run nodes (no 전담 의뢰) of every chapter before `chapterId` in pack order (NextStepOptions `earlier`):
 * where nextStep finds a replay when this chapter has no run won yet, as a chapter that is 준비 중
 * has none. Empty for the first chapter and for one the pack does not have.
 * @example nextStep(chapterNodes(pack, p, statsOf), { earlier: earlierRuns(pack, p, statsOf, chapterIdOf(pack, p)) })
 */
export function earlierRuns(pack: ContentPack, p: Progress, statsOf: (char: string) => StatBlock, chapterId: string): NodeView[] {
  const order = Object.keys(pack.chapters), at = order.indexOf(chapterId);
  return at <= 0 ? [] : order.slice(0, at).flatMap((id) => chapterNodes(pack, p, statsOf, id).filter((n) => n.type === 'run' && n.main));
}
