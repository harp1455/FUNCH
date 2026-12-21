import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../core/settings';
import { serverApi, type PublishRun, type RemoteScript, type ServerConn } from '../server/client';
import { adoptLinks, openRemote, syncRows, uploadAll, type BatchResult, type Link, type SyncState } from '../server/sync';
import type { Store, StoredDoc } from '../store/store';
import { go } from './App';
import { Icon } from './icons';
import { Sheet, toast } from './Sheet';

const STATE: Record<SyncState, string> = {
  synced: '최신',
  edited: '임시 저장',
  behind: '서버 바뀜',
  both: '양쪽 바뀜',
  new: '받지 않음',
  gone: '서버에 없음',
};

const WHY: Record<BatchResult['blocked'][number]['why'], string> = {
  check: '게임 검사에서 막힘',
  noName: '대본 ID가 없음',
  conflict: '서버에서 먼저 바뀜',
  changed: '그 사이 이 기기에서 바뀜',
  error: '서버에 닿지 못함',
};

/** A publish counts as ours when GitHub made it after we asked, give or take clock drift. */
const DRIFT_MS = 120_000;
const POLL_MS = 15_000;
const GIVE_UP_MS = 15 * 60_000;

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0) || s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

/**
 * The library's server part (spec 2026-12-21-script-server-design §6): the server's scripts with
 * how this device's copy stands, "모두 올리기" for every temporary save, and how the last publish went.
 */
export function ServerScripts({ store, conn, settings, docs, links, onChanged }: {
  store: Store; conn: ServerConn; settings: Settings; docs: StoredDoc[]; links: Map<string, Link>; onChanged: () => Promise<void>;
}) {
  const api = useMemo(() => serverApi(conn), [conn]);
  const [remote, setRemote] = useState<RemoteScript[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<PublishRun | null>(null);
  const [asked, setAsked] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [unpublished, setUnpublished] = useState(false);

  const loadRun = async () => {
    try { setRun(await api.status()); } catch { /* the status line is a convenience */ }
  };
  const refresh = async () => {
    try {
      const list = await api.list();
      // links made before servers were told apart: tie those this server really holds (review E-11)
      if (await adoptLinks(store, api.server, list)) await onChanged();
      setRemote(list);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    void loadRun();
  };

  useEffect(() => {
    void refresh();
    const back = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [api]);

  // ours = the run GitHub made for the publish we asked for; until it ends, ask again now and then
  const ours = asked !== null && run !== null && Date.parse(run.created) >= asked - DRIFT_MS;
  const waiting = asked !== null && (!ours || run?.status !== 'completed') && Date.now() - asked < GIVE_UP_MS;
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => void loadRun(), POLL_MS);
    return () => clearTimeout(t);
  }, [waiting, run]);

  const rows = remote ? syncRows(remote, docs, links) : [];
  const toUpload = rows.filter(r => r.docId && (r.state === 'edited' || r.state === 'both'));

  const open = async (name: string, docId: string | null, state: SyncState) => {
    if (busy) return;
    if (state === 'gone' && docId) { go(`#/doc/${docId}`); return; }
    setBusy(name);
    try {
      go(`#/doc/${await openRemote(store, api, name)}`);
    } catch (e) {
      toast((e as Error).message);
      setBusy(null);
    }
  };

  const publishAgain = async () => {
    try {
      await api.publish();
      setAsked(Date.now());
      setUnpublished(false);
      toast('게임 반영을 시작했습니다');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const all = async () => {
    setBusy('all');
    try {
      const r = await uploadAll(store, api, toUpload.map(x => x.docId!), settings);
      if (r.published) setAsked(Date.now());
      if (r.uploaded.length && !r.published) setUnpublished(true);
      if (r.blocked.length) setResult(r);
      else if (r.published) toast(`${r.uploaded.length}편을 올리고 게임 반영을 시작했습니다`);
      else toast('올렸지만 게임 반영을 시작하지 못했습니다. 아래에서 다시 반영하세요');
      await onChanged();
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  let pub: string | null = null;
  if (waiting) pub = '게임에 반영하는 중…';
  else if (run?.status === 'completed') {
    pub = run.conclusion === 'success'
      ? `게임 반영 끝: 1.0.${run.number}, ${ago(run.created)}`
      : `게임 반영 실패: 1.0.${run.number}, ${ago(run.created)}. 게임 검사를 통과하지 못한 대본이 있을 수 있습니다.`;
  } else if (run) pub = '게임에 반영하는 중…';
  const failed = !waiting && run?.status === 'completed' && run.conclusion !== 'success';
  if (unpublished && !waiting) pub = '올린 대본이 아직 게임에 반영되지 않았습니다.';

  return (
    <section class="srv" aria-label="서버 대본">
      <div class="srv-head">
        <h2>서버 대본</h2>
        <button class="ib" aria-label="서버 목록 새로 고침" disabled={!!busy} onClick={() => void refresh()}><Icon name="restore" /></button>
      </div>
      {(toUpload.length > 0 || pub || unpublished) && (
        <div class="srv-acts">
          {toUpload.length > 0 && (
            <button class="btn primary" disabled={!!busy} onClick={all}><Icon name="up" />{busy === 'all' ? '올리는 중…' : `모두 올리기 (${toUpload.length})`}</button>
          )}
          {pub && <p class={`pub${failed ? ' bad' : ''}`} role="status">{pub}</p>}
          {(failed || (unpublished && !waiting)) && <button class="btn quiet" onClick={publishAgain}>다시 반영</button>}
        </div>
      )}
      {error && (
        <p class="srv-err" role="alert">{error} <button class="btn quiet" onClick={() => void refresh()}>다시 시도</button></p>
      )}
      {!remote && !error && <p class="srv-note">서버 목록을 받는 중…</p>}
      {remote && rows.length === 0 && <p class="srv-note">서버에 대본이 없습니다. 이 기기 대본을 열어 수정 완료를 누르면 올라갑니다.</p>}
      {rows.length > 0 && (
        <ul class="doc-list" aria-label="서버 대본 목록">
          {rows.map(r => (
            <li key={r.name}>
              <button class="doc-row" data-name={r.name} data-state={r.state} disabled={busy === r.name} onClick={() => void open(r.name, r.docId, r.state)}>
                <span class="doc-name">{r.title || r.name}</span>
                <span class="doc-meta"><code>{r.name}</code></span>
                <span class={`sync s-${r.state}`}>{busy === r.name ? '받는 중…' : STATE[r.state]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {result && (
        <Sheet title="올리지 못한 대본" sub={`${result.uploaded.length}편은 올렸습니다${result.uploaded.length ? (result.published ? '. 게임 반영을 시작했습니다' : '. 게임 반영은 시작하지 못했습니다') : ''}. 아래 대본을 열어 고친 뒤 수정 완료를 누르세요.`} onClose={() => setResult(null)}>
          <ul class="warns">
            {result.blocked.map(b => (
              <li key={b.docId}><button class="btn quiet" onClick={() => { setResult(null); go(`#/doc/${b.docId}`); }}><b>{WHY[b.why]}</b>{b.title}</button></li>
            ))}
          </ul>
          <div class="acts"><button class="btn primary" onClick={() => setResult(null)}>닫기</button></div>
        </Sheet>
      )}
    </section>
  );
}
