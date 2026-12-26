import { useEffect, useMemo, useState } from 'preact/hooks';
import { frameSlots } from '../core/docs';
import { parse } from '../core/parse';
import type { Settings } from '../core/settings';
import { serverApi, type PublishRun, type RemoteScript, type ServerConn } from '../server/client';
import { lastAsked, noteAsked, noteRun, publishing } from '../server/publishWatch';
import { adoptLinks, deleteRemote, openRemote, syncRows, uploadAll, type BatchResult, type Link, type SyncRow, type SyncState } from '../server/sync';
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
  dupId: '같은 대본 ID가 서버의 다른 파일에 있음',
  error: '서버에 닿지 못함',
};

const POLL_MS = 15_000;

function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 0) || s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

/**
 * The library's server part (spec 2026-12-21-script-server-design §6): the server's scripts with
 * how this device's copy stands, "모두 올리기" for every temporary save, deleting a script from the
 * server, and how the last publish went.
 */
export function ServerScripts({ store, conn, settings, docs, links, onChanged }: {
  store: Store; conn: ServerConn; settings: Settings; docs: StoredDoc[]; links: Map<string, Link>; onChanged: () => Promise<void>;
}) {
  const api = useMemo(() => serverApi(conn), [conn]);
  const [remote, setRemote] = useState<RemoteScript[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<PublishRun | null>(null);
  const [asked, setAsked] = useState(lastAsked);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<SyncRow | null>(null);
  const [removing, setRemoving] = useState(false);
  const [result, setResult] = useState<BatchResult | null>(null);
  const [unpublished, setUnpublished] = useState(false);

  const loadRun = async () => {
    try {
      const r = await api.status();
      noteRun(r);
      setRun(r);
    } catch { /* the status line is a convenience */ }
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

  // while a publish goes on (this app's or another's), ask again now and then; a request that
  // failed is asked again too
  const waiting = publishing(asked, run);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void loadRun(), POLL_MS);
    return () => clearInterval(t);
  }, [waiting, api]);

  // lines still to write (✎) in each doc on this device; a script not downloaded has none to show
  const frames = useMemo(() => new Map(docs.map(d => [d.id, frameSlots(parse(d.md)).length])), [docs]);
  const left = (r: SyncRow) => (r.docId ? frames.get(r.docId) ?? 0 : 0);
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
      noteAsked();
      setAsked(lastAsked());
      setUnpublished(false);
      toast('게임 반영을 시작했습니다');
    } catch (e) {
      toast((e as Error).message);
    }
  };

  /** Deletes the version the list showed from the server, then publishes. The text stays on this device. */
  const remove = async (r: SyncRow) => {
    if (busy || !r.remote) return;
    setBusy(r.name);
    setRemoving(true);
    try {
      const done = await deleteRemote(store, api, r.name, r.remote.etag);
      if (done.kind === 'changed') toast('다른 곳에서 먼저 고쳐 올린 대본이라 지우지 않았습니다');
      else if (done.kind === 'gone') toast('이미 서버에서 지워진 대본입니다');
      else {
        try {
          await api.publish();
          noteAsked();
          setAsked(lastAsked());
          setUnpublished(false);
          toast('서버에서 지웠습니다. 글은 이 기기에 남아 있습니다');
        } catch {
          setUnpublished(true);
          toast('서버에서 지웠지만 게임 반영을 시작하지 못했습니다');
        }
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      await onChanged();
      await refresh();
      setRemoving(false);
      setBusy(null);
    }
  };

  const all = async () => {
    setBusy('all');
    try {
      const r = await uploadAll(store, api, toUpload.map(x => x.docId!), settings);
      if (r.published) { noteAsked(); setAsked(lastAsked()); }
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
      : `게임 반영 실패: 1.0.${run.number}, ${ago(run.created)}. 게임이 읽지 못하는 대본이나, 지운 대본을 쓰는 장면이 있을 수 있습니다.`;
  }
  const failed = !waiting && run?.status === 'completed' && run.conclusion !== 'success';
  if (unpublished && !waiting) pub = '서버에서 바뀐 대본이 아직 게임에 반영되지 않았습니다.';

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
        <ul class="doc-list srv-list" aria-label="서버 대본 목록">
          {rows.map(r => (
            <li key={r.name}>
              <button class="doc-row" data-name={r.name} data-state={r.state} disabled={busy === r.name} onClick={() => void open(r.name, r.docId, r.state)}>
                <span class="doc-name">{r.title || r.name}</span>
                <span class="doc-meta"><code>{r.name}</code>{left(r) > 0 && <span class="frames" data-frames={left(r)}>✎ {left(r)}줄 남음</span>}</span>
                <span class={`sync s-${r.state}`}>{busy === r.name ? (removing ? '지우는 중…' : '받는 중…') : STATE[r.state]}</span>
              </button>
              {r.remote && <button class="ib" aria-label={`${r.title || r.name} 서버에서 지우기`} disabled={!!busy} onClick={() => setAsking(r)}><Icon name="trash" /></button>}
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <Sheet title="서버에서 지우기" sub={asking.title === asking.name.replace(/\.md$/, '') ? asking.name : `${asking.title} (${asking.name})`} onClose={() => setAsking(null)}>
          <p class="help">서버와 게임에서 빠집니다. 글은 이 기기에 남고, 열어서 수정 완료를 누르면 다시 올라갑니다.</p>
          {(asking.state === 'edited' || asking.state === 'both') && <p class="help">올리지 않은 고침은 그대로 두고, 서버에 있던 글은 그 대본의 판 기록에 남깁니다.</p>}
          <p class="help">게임에 기본판이 들어 있는 대본은 기본판으로 돌아갑니다.</p>
          <div class="acts">
            <button class="btn quiet" onClick={() => setAsking(null)}>취소</button>
            <button class="btn danger" onClick={() => { const r = asking; setAsking(null); void remove(r); }}>서버에서 지우기</button>
          </div>
        </Sheet>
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
