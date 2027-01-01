import { useEffect, useState } from 'preact/hooks';
import { frameSlots, lineCount, newDocMarkdown } from '../core/docs';
import { parse } from '../core/parse';
import type { Settings } from '../core/settings';
import type { ServerConn } from '../server/client';
import { allLinks, type Link } from '../server/sync';
import { canShareFiles, downloadFile, isNative, pickTextFile, shareFile } from '../io/io';
import { backupName } from '../io/names';
import { makeBackup, readBackup, restore } from '../store/backup';
import type { DocMeta, Store, StoredDoc } from '../store/store';
import { go } from './App';
import { Icon } from './icons';
import { LibraryTabs } from './Notices';
import { ServerScripts } from './ServerScripts';
import { Confirm, Sheet, toast } from './Sheet';

/** A listed doc: `frames` = its lines still to write (✎). */
type Meta = DocMeta & { lines: number; frames: number; scriptId: string | null };

/** A fresh id for a stored doc. */
export function docId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Saves md as a new doc and opens it. */
export async function addDoc(store: Store, md: string, fallbackName: string): Promise<void> {
  const doc = parse(md);
  const now = Date.now();
  const id = docId();
  await store.put({ id, name: doc.title || fallbackName, md, createdAt: now, updatedAt: now });
  go(`#/doc/${id}`);
}

function when(t: number): string {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  const d = new Date(t);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export function Library({ store, conn, settings, onRestored }: { store: Store; conn: ServerConn | null; settings: Settings; onRestored: () => void }) {
  const [docs, setDocs] = useState<Meta[] | null>(null);
  const [full, setFull] = useState<StoredDoc[]>([]);
  const [links, setLinks] = useState<Map<string, Link>>(new Map());
  const [paste, setPaste] = useState(false);
  const [pasted, setPasted] = useState('');
  const [pendingRestore, setPendingRestore] = useState<ReturnType<typeof readBackup> | null>(null);

  const load = async () => {
    const metas = await store.list();
    const stored = (await Promise.all(metas.map(m => store.get(m.id)))).filter((d): d is StoredDoc => !!d);
    setDocs(stored.map(d => {
      const p = parse(d.md);
      const { md: _md, ...m } = d;
      return { ...m, lines: lineCount(p), frames: frameSlots(p).length, scriptId: p.scripts[0]?.scriptId ?? null };
    }));
    setFull(stored);
    setLinks(await allLinks(store, conn?.url));
  };
  useEffect(() => { void load(); }, []);

  const openFile = async () => {
    const f = await pickTextFile();
    if (!f) return;
    if (f.text.trimStart().startsWith('{"app":"funch-script-editor"')) {
      toast('백업 파일입니다. 아래 "백업 되살리기"로 여세요');
      return;
    }
    await addDoc(store, f.text, f.name.replace(/\.(md|txt)$/i, ''));
  };

  const saveBackup = async () => {
    const json = JSON.stringify(await makeBackup(store));
    const name = backupName(new Date());
    if (isNative()) {
      const r = await shareFile(name, json, 'application/json');
      if (r === 'shared') toast('백업 파일을 보냈습니다');
    } else {
      downloadFile(name, json, 'application/json');
      toast('백업 파일을 내려받았습니다');
    }
  };

  const pickBackup = async () => {
    const f = await pickTextFile();
    if (!f) return;
    try {
      setPendingRestore(readBackup(f.text));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  // with a server, docs opened from it are listed there; the rest are this device's own
  const mine = docs && (conn ? docs.filter(d => !links.has(d.id)) : docs);

  return (
    <div class="page">
      <div class="lib-head">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <h1>FUNCH 대본</h1>
          <button class="ib" aria-label="설정" onClick={() => go('#/settings')}><Icon name="gear" /></button>
        </div>
        <LibraryTabs active="scripts" />
        <p>{conn ? '대본은 대본 서버(R2)에 있습니다. 고친 글은 이 기기에 임시 저장되고, 수정 완료나 모두 올리기로 서버에 올라가 게임에 반영됩니다.' : '대본은 이 기기 안에만 저장됩니다.'}</p>
      </div>
      <div class="lib-actions">
        <button class="btn primary" onClick={openFile}><Icon name="file" />파일 열기</button>
        <button class="btn secondary" onClick={() => setPaste(true)}><Icon name="paste" />붙여넣기</button>
        <button class="btn secondary" onClick={() => addDoc(store, newDocMarkdown(new Date()), '새 대본')}><Icon name="plus" />새 대본</button>
      </div>
      {conn && <ServerScripts store={store} conn={conn} settings={settings} docs={full} links={links} onChanged={load} />}
      {conn && mine && mine.length > 0 && <h2 class="lib-sub">이 기기에만 있는 대본</h2>}
      {!conn && docs && docs.length === 0 && (
        <p class="empty">아직 대본이 없습니다. Claude가 준 md 파일을 열거나, 대본 글을 통째로 복사해 붙여 넣으세요.</p>
      )}
      {mine && mine.length > 0 && (
        <ul class="doc-list" aria-label={conn ? '이 기기에만 있는 대본' : '내 대본'}>
          {mine.map(d => (
            <li key={d.id}>
              <a href={`#/doc/${d.id}`}>
                <span class="doc-name">{d.name || '제목 없음'}</span>
                <span class="doc-meta">{d.scriptId && <code>{d.scriptId}</code>}<span>{d.lines}줄</span>{d.frames > 0 && <span class="frames" data-frames={d.frames}>✎ {d.frames}줄 남음</span>}</span>
                <span class="doc-when">{when(d.updatedAt)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <div class="lib-foot">
        <button class="btn quiet" onClick={saveBackup}><Icon name={isNative() || canShareFiles() ? 'share' : 'download'} />전체 백업</button>
        <button class="btn quiet" onClick={pickBackup}><Icon name="restore" />백업 되살리기</button>
        {!conn && <button class="btn quiet" onClick={() => go('#/settings')}><Icon name="gear" />대본 서버 연결</button>}
      </div>

      {paste && (
        <Sheet title="붙여넣기" sub="Claude가 준 대본 md를 통째로 붙여 넣으세요." onClose={() => setPaste(false)}>
          <textarea rows={10} value={pasted} onInput={e => setPasted((e.target as HTMLTextAreaElement).value)} aria-label="대본 md" />
          <div class="acts">
            <button class="btn quiet" onClick={() => setPaste(false)}>취소</button>
            <button class="btn primary" disabled={!pasted.trim()} onClick={() => { setPaste(false); void addDoc(store, pasted, '붙여 넣은 대본'); setPasted(''); }}>대본 만들기</button>
          </div>
        </Sheet>
      )}
      {pendingRestore && (
        <Confirm
          title="백업 되살리기"
          sub={`대본 ${pendingRestore.docs.length}개와 설정을 되살립니다. 같은 대본이 있으면 백업 내용으로 바뀝니다.`}
          yes="되살리기"
          onClose={() => setPendingRestore(null)}
          onYes={async () => {
            const r = await restore(store, pendingRestore);
            toast(`새 대본 ${r.added}개, 바뀐 대본 ${r.replaced}개`);
            onRestored();
            void load();
          }}
        />
      )}
    </div>
  );
}
