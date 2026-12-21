import { useState } from 'preact/hooks';
import { saveConn, serverApi, serverUrl, type ServerConn } from '../server/client';
import type { Store } from '../store/store';
import { toast } from './Sheet';

/**
 * The script server's address and editor key (spec 2026-12-21-script-server-design §6). They are
 * kept on this device only, apart from the settings, so a backup file never carries the key.
 */
export function ServerSettings({ store, conn, onConn }: { store: Store; conn: ServerConn | null; onConn: (c: ServerConn | null) => void }) {
  const [url, setUrl] = useState(conn?.url ?? '');
  const [key, setKey] = useState(conn?.key ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(conn ? `연결되어 있습니다 (${new URL(conn.url).host}).` : null);

  const connect = async () => {
    const u = serverUrl(url);
    const k = key.trim();
    if (!u) { setNote('서버 주소가 올바르지 않습니다. https://로 시작하는 workers.dev 주소를 넣으세요.'); return; }
    if (k.length < 20) { setNote('편집 열쇠를 통째로 붙여 넣으세요.'); return; }
    setBusy(true);
    setNote('서버에 묻는 중…');
    try {
      const list = await serverApi({ url: u, key: k }).list();
      const c = { url: u, key: k };
      await saveConn(store, c);
      onConn(c);
      setUrl(u);
      // links are kept per server (review E-11): scripts from the other server stay on this device
      const moved = conn && conn.url !== u;
      setNote(`연결했습니다. 서버 대본 ${list.length}편.${moved ? ' 전에 쓰던 서버에서 받은 대본은 "이 기기에만 있는 대본"으로 남습니다.' : ''}`);
      toast('대본 서버에 연결했습니다');
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    await saveConn(store, null);
    onConn(null);
    setKey('');
    setNote('연결을 끊었습니다. 이 기기에 받은 대본은 그대로 남습니다.');
  };

  return (
    <section class="srv-set" aria-label="대본 서버">
      <h2>대본 서버</h2>
      <p class="help">R2에 있는 대본을 바로 열고, 고친 대본을 올려 게임에 반영합니다. 주소는 Cloudflare 대시보드의 Workers &amp; Pages → funch-scripts 화면에 있습니다. 열쇠는 이 기기에만 저장되고 백업 파일에는 들어가지 않습니다.</p>
      <label for="srv-url">서버 주소</label>
      <input id="srv-url" inputMode="url" autoComplete="off" autoCapitalize="off" spellcheck={false} placeholder="https://funch-scripts.….workers.dev" value={url} onInput={e => setUrl(e.currentTarget.value)} />
      <label for="srv-key">편집 열쇠</label>
      <input id="srv-key" type="password" autoComplete="off" value={key} onInput={e => setKey(e.currentTarget.value)} />
      <div class="srv-set-acts">
        <button class="btn secondary" disabled={busy} onClick={connect}>{conn ? '다시 연결' : '연결하기'}</button>
        {conn && <button class="btn quiet" disabled={busy} onClick={disconnect}>연결 끊기</button>}
      </div>
      {note && <p class="help" role="status">{note}</p>}
    </section>
  );
}
