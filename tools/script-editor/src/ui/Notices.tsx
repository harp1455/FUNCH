import { useEffect, useState } from 'preact/hooks';
import { koreaDate, koreaInput, koreaTime, POST_LIMITS, type Board, type Edit, type Post } from '../../../../src/core/bulletins';
import { serverApi, type ServerConn } from '../server/client';
import { go } from './App';
import { Icon } from './icons';
import { Confirm, Sheet, toast } from './Sheet';

/** Top-level navigation shared by the script library and the operator board. */
export function LibraryTabs({ active }: { active: 'scripts' | 'notices' }) {
  return <nav class="lib-tabs" aria-label="작업 선택">
    <a href="#/" aria-current={active === 'scripts' ? 'page' : undefined}>대본</a>
    <a href="#/notices" aria-current={active === 'notices' ? 'page' : undefined}>공지</a>
  </nav>;
}

const kind = (p: Pick<Post, 'kind'>) => p.kind === 'event' ? '이벤트 안내' : '공지사항';
const phase = (p: Post, now: number) => p.start > now ? '예약' : p.end !== null && p.end <= now ? '종료' : '게시 중';

type Draft = {
  original?: Post; title: string; body: string; kind: Post['kind']; pinned: boolean; popup: boolean;
  start: string; end: string;
};

function draft(p?: Post): Draft {
  return {
    original: p, title: p?.title ?? '', body: p?.body ?? '', kind: p?.kind ?? 'notice',
    pinned: !!p?.pinned, popup: !!p?.popup, start: p ? koreaInput(p.start) : '', end: p?.end ? koreaInput(p.end) : '',
  };
}

/** The server is the source of posting times. Keeping the original minute also preserves seconds. */
function change(d: Draft, now: number): Edit | string {
  const old = d.original;
  const start = old && d.start === koreaInput(old.start) ? old.start : koreaTime(d.start);
  const end = koreaTime(d.end);
  if (!d.title.trim() || !d.body.trim()) return '제목과 본문을 입력하세요.';
  if (d.start && (!start || (start !== old?.start && start <= now))) return '예약 시각은 현재보다 나중으로 지정하거나 지금 게시를 선택하세요.';
  if (d.end && (!end || end <= Math.max(start ?? now, now))) return '종료 시각은 현재와 게시 시각보다 뒤여야 합니다.';
  return { post: {
    id: old?.id, kind: d.kind, title: d.title.trim(), body: d.body.trim(),
    start, end, pinned: d.pinned, popup: d.popup,
  } };
}

/** Operator board. No request here calls the script publishing workflow. */
export function Notices({ conn }: { conn: ServerConn | null }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(Date.now);
  const now = tick + offset;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Draft | null>(null);
  const [remove, setRemove] = useState<Post | null>(null);
  const [preview, setPreview] = useState(false);
  const [conflict, setConflict] = useState(false);

  const update = async (edit?: Edit) => {
    if (busy || !conn || (edit && !board)) return;
    setBusy(true);
    setError('');
    try {
      const next = await serverApi(conn).notices(edit && { ...edit, base: board!.etag });
      setBoard(next);
      const time = Date.now();
      setOffset(next.now - time);
      setTick(time);
      setConflict(false);
      if (edit) {
        setEditing(null);
        setPreview(false);
        toast(next.pending ? '저장했습니다. 서버가 게시판 반영을 다시 시도합니다.' :
          'remove' in edit ? '공지를 삭제했습니다.' : (edit.post.start ?? 0) > next.now ? '게시를 예약했습니다.' : '게시판에 반영했습니다.');
      }
    } catch (e) {
      setError((e as Error).message);
      if ((e as { status?: number }).status === 409) setConflict(true);
    } finally { setBusy(false); }
  };
  useEffect(() => {
    void update();
    const t = setInterval(() => setTick(Date.now()), 15000);
    return () => clearInterval(t);
  }, [conn]);

  const begin = (post?: Post) => {
    setEditing(draft(post));
    setPreview(false);
    setError('');
  };
  const d = editing;
  const patch = (field: Partial<Draft>) => {
    if (!busy && d) { setEditing({ ...d, ...field }); setError(''); }
  };
  const close = () => {
    if (busy || !d) return;
    if (preview) { setPreview(false); return; }
    if (JSON.stringify(d) !== JSON.stringify(draft(d.original)) && !confirm('작성 중인 내용을 버릴까요?')) return;
    setEditing(null);
    setError('');
    if (conflict) void update();
  };
  const save = () => {
    if (!d) return;
    const result = change(d, Date.now() + offset);
    if (typeof result === 'string') { setError(result); return; }
    if (!preview) setPreview(true);
    else void update(result);
  };
  const scheduled = !!d?.start && (koreaTime(d.start) ?? 0) > now;
  const items = board?.posts.slice().sort((a,b) => b.start - a.start) ?? [];
  return <div class="page">
    <div class="lib-head">
      <div class="news-tools"><h1>FUNCH 공지</h1>
        <button class="ib" aria-label="설정" onClick={() => go('#/settings')}><Icon name="gear" /></button></div>
      <LibraryTabs active="notices" />
      <p>게임 로비의 공지 게시판에만 올립니다. 대본 배포와 이벤트 진행·보상에는 영향을 주지 않습니다.</p>
    </div>
    {!conn ? <div class="news-editor"><p>공지 작성에는 대본 서버 연결이 필요합니다.</p>
      <button class="btn primary" onClick={() => go('#/settings')}>대본 서버 연결</button></div> :
      <div class="news-editor">
        <div class="news-tools">
          <button class="btn primary" onClick={() => begin()} disabled={busy || !board || conflict}><Icon name="plus" />새 공지</button>
          <button class="btn quiet" disabled={busy} onClick={() => void update()}>새로고침</button>
        </div>
        {busy && !d && <p role="status">불러오는 중…</p>}
        {!d && error && <p role="alert">{error}</p>}
        {board && <p class="news-meta">한국 시간 기준 · {items.length} / {POST_LIMITS.count}건</p>}
        {board && !items.length && <p class="empty">등록된 공지가 없습니다.</p>}
        {items.map(p => <section key={p.id}>
          <div class="news-meta"><b data-phase={phase(p, now)}>{phase(p, now)}</b> {kind(p)}{p.pinned && ' · 상단 고정'}{p.popup && ' · 팝업'}</div>
          <h3>{p.title}</h3>
          <div class="news-meta">{koreaDate(p.start)} ~ {p.end ? koreaDate(p.end) : '종료 없음'}</div>
          <div class="news-tools">
            <button class="btn quiet" disabled={busy || conflict} onClick={() => setRemove(p)}>{p.start > now ? '예약 취소' : '삭제'}</button>
            <button class="btn secondary" disabled={busy || conflict} onClick={() => begin(p)}>보기·수정</button>
          </div>
        </section>)}
      </div>}
    {d && <Sheet title={preview ? '게시 전 확인' : d.original ? '공지 수정' : '새 공지'} onClose={close}>
      {preview ? <div class="news-preview">
        <b>{kind(d)}{d.pinned && ' · 상단 고정'}{d.popup && ' · 로비 팝업'}</b>
        <h3>{d.title}</h3><p>{d.body}</p>
        <div class="news-meta">한국 시간 · {d.start.replace('T',' ') || '즉시'} ~ {d.end.replace('T',' ') || '종료 없음'}</div>
        {d.popup && <p>이 글을 처음 보는 기기에서는 로비에 한 번 표시됩니다. 수정한 글은 다시 표시됩니다.</p>}
      </div> : <>
        <label>분류<select value={d.kind} onChange={e => patch({ kind: e.currentTarget.value as Post['kind'] })}>
          <option value="notice">공지사항</option><option value="event">이벤트 안내</option>
        </select></label>
        <label>제목<input maxLength={POST_LIMITS.title} value={d.title} onInput={e => patch({ title: e.currentTarget.value })} /></label>
        <label>본문<textarea rows={6} maxLength={POST_LIMITS.body} value={d.body} onInput={e => patch({ body: e.currentTarget.value })} /></label>
        <p class="news-meta">{d.body.length} / {POST_LIMITS.body}자 · 줄바꿈이 그대로 표시됩니다.</p>
        <label>게시 시각 (한국 시간)<input type="datetime-local" value={d.start} onInput={e => patch({ start: e.currentTarget.value })} /></label>
        {d.start ? <button class="btn quiet" onClick={() => patch({ start: '' })}>지금 게시로 변경</button> : <p class="help">비워 두면 확인 후 바로 게시합니다.</p>}
        <label>종료 시각 (선택)<input type="datetime-local" value={d.end} onInput={e => patch({ end: e.currentTarget.value })} /></label>
        {d.end && <button class="btn quiet" onClick={() => patch({ end: '' })}>종료 시각 해제</button>}
        <label class="news-check"><input type="checkbox" checked={d.pinned} onChange={e => patch({ pinned: e.currentTarget.checked })} />목록 상단에 고정</label>
        <label class="news-check"><input type="checkbox" checked={d.popup} onChange={e => patch({ popup: e.currentTarget.checked })} />로비에서 한 번 팝업으로 표시</label>
      </>}
      {error && <p role="alert">{error}</p>}
      {conflict && <p>필요한 내용은 복사해 두세요. 작성 창을 닫으면 최신 공지를 다시 받습니다.</p>}
      <div class="acts">
        <button class="btn quiet" disabled={busy} onClick={close}>{preview ? '다시 편집' : '닫기'}</button>
        <button class="btn primary" disabled={busy || conflict} onClick={save}>{busy ? '반영 중…' : !preview ? '미리보기' : scheduled ? '예약 확정' : d.original ? '수정 반영' : '지금 게시'}</button>
      </div>
    </Sheet>}
    {remove && <Confirm title={remove.start > now ? '예약을 취소할까요?' : '공지를 삭제할까요?'} sub={remove.title}
      danger yes={remove.start > now ? '예약 취소' : '삭제'} onClose={() => setRemove(null)} onYes={() => void update({ remove: remove.id })} />}
  </div>;
}
