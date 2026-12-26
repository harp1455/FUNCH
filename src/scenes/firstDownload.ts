// The first launch's content download on Boot's card (critique 34): what each state of
// src/core/firstRun.ts says and which buttons it has. While the server's list is awaited there is
// no card (the page's boot mark says 불러오는 중).
import { formatBytes, formatProgress, percent } from '../core/format';
import type { FirstRun, FirstRunState } from '../core/firstRun';
import type { BootCard, CardContent, CardView } from './bootCard';

/** What Boot publishes while the first-run screen is up (window.game.state.boot). */
export type FirstDownloadView = { step: 'content'; phase: FirstRunState['kind']; card: CardView | null };

/** The first-run screen's words. */
export const FIRST_COPY = {
  title: '콘텐츠 받기',
  ask: (size: string): string => `이야기와 그림을 받습니다. 받을 크기 ${size}.`,
  askNote: 'Wi-Fi 연결을 권합니다. 받지 않으면 일부 이야기와 그림이 빠진 채로 시작합니다.',
  downloading: '이야기와 그림을 받고 있습니다.',
  stopping: '받던 파일까지만 받고 멈춥니다.',
  failed: '받지 못했습니다. 연결을 확인하고 다시 받아 주세요. 받은 데까지는 남아 있어 이어서 받습니다.',
  offline: '서버에 연결하지 못했습니다. 연결을 확인해 주세요.',
  invalid: '이 버전의 앱에서는 새 콘텐츠를 쓸 수 없습니다.',
  needAppUpdate: '새 콘텐츠를 받으려면 앱을 먼저 업데이트해야 합니다.',
  done: '받았습니다. 시작하는 중입니다.',
  get: '받기', later: '나중에', stop: '그만 받기', again: '다시 받기', retry: '다시 시도', go: '계속',
} as const;

/** The progress line under the bar: "12.3 / 23.4 MB · 52%". */
export function progressLine(done: number, total: number): string {
  return `${formatProgress(done, total)} · ${percent(done, total)}%`;
}

/** The card for `state`, or null when the state has no card (checking). */
function cardFor(state: FirstRunState, run: FirstRun): CardContent | null {
  const c = FIRST_COPY;
  const later = { name: 'first-later', label: c.later, onTap: () => run.skip() };
  switch (state.kind) {
    case 'checking': return null;
    case 'ask': return {
      title: c.title, body: c.ask(formatBytes(state.bytes)), note: c.askNote,
      buttons: [later, { name: 'first-get', label: c.get, primary: true, onTap: () => run.download() }],
    };
    case 'downloading': return {
      title: c.title, body: state.stopping ? c.stopping : c.downloading,
      progress: { pct: percent(state.done, state.total), line: progressLine(state.done, state.total) },
      buttons: [{ name: 'first-stop', label: c.stop, disabled: state.stopping, onTap: () => run.stop() }],
    };
    case 'failed': return {
      title: c.title, body: c.failed,
      buttons: [later, { name: 'first-get', label: c.again, primary: true, onTap: () => run.download() }],
    };
    case 'offline': return {
      title: c.title, body: c.offline,
      buttons: [later, { name: 'first-retry', label: c.retry, primary: true, onTap: () => run.retry() }],
    };
    case 'invalid': return { title: c.title, body: c.invalid, buttons: [{ name: 'first-go', label: c.go, primary: true, onTap: () => run.skip() }] };
    case 'needAppUpdate': return { title: c.title, body: c.needAppUpdate, buttons: [{ name: 'first-go', label: c.go, primary: true, onTap: () => run.skip() }] };
    case 'done': return { title: c.title, body: c.done, buttons: [] };
  }
}

/**
 * Draws the first-run screen: returns what the run calls with every state (its `onChange`). The
 * run is asked for lazily, as it is made with this function as its listener. While a download
 * goes on only the bar and its line move; any other change rebuilds the card.
 * @example
 * let run: FirstRun;
 * const render = firstDownloadCard(card, () => run, view => publishState(this, 'boot', view));
 * run = startFirstRun({ ..., onChange: render });
 */
export function firstDownloadCard(
  card: BootCard,
  run: () => FirstRun,
  publish: (view: FirstDownloadView) => void,
): (state: FirstRunState) => void {
  let last: FirstRunState | null = null;
  return (state) => {
    const moving = state.kind === 'downloading' && last?.kind === 'downloading' && last.stopping === state.stopping;
    if (moving && state.kind === 'downloading') card.setProgress(percent(state.done, state.total), progressLine(state.done, state.total));
    else {
      const content = cardFor(state, run());
      if (content) card.show(content);
      else card.clear();
    }
    last = state;
    publish({ step: 'content', phase: state.kind, card: card.view() });
  };
}
