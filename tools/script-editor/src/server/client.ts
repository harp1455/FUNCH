// Talks to the script server (tools/script-server), the Cloudflare Worker that holds the scripts
// in R2. The app sends only the editor key the user typed into the settings; the server alone
// holds the bucket and the GitHub token. Spec: docs/superpowers/specs/2026-12-21-script-server-design.md §4
import { validPosts, type Board, type Edit } from '../../../../src/core/bulletins';
import type { Store } from '../store/store';

/** Where the server is and the editor key, as the user typed them in the settings. */
export type ServerConn = { url: string; key: string };
/** A script file on the server. `uploaded` is ms since 1970. */
export type RemoteScript = { name: string; etag: string; size: number; uploaded: number };
/** The content workflow's latest run: it publishes the pack the game downloads. */
export type PublishRun = { status: string; conclusion: string | null; number: number; created: string };
/** ok = written; otherwise the server holds another version (`current`), or nothing when it was deleted. */
export type PutOutcome = { ok: true; etag: string } | { ok: false; current: { etag: string; md: string } | null };

/** A request the server did not answer as asked; `message` is Korean, for a toast. */
export class ServerError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'ServerError';
  }
}

/** A script's file name on the server (the Worker's NAME). */
export const SCRIPT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.md$/;

/** The address as typed, with https:// added and no trailing slash; null when it is not an address. */
export function serverUrl(typed: string): string | null {
  let s = typed.trim().replace(/\/+$/, '');
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

function why(status: number): string {
  if (status === 401) return '편집 열쇠가 맞지 않습니다. 설정에서 확인하세요';
  if (status === 503) return '서버에 편집 열쇠가 아직 없습니다. 서버 배포가 끝났는지 확인하세요';
  if (status === 404) return '서버에 그 대본이 없습니다';
  if (status === 413) return '대본이 너무 큽니다 (1 MB 넘음)';
  if (status === 429) return '오늘 서버 사용 한도를 넘었습니다. 오전 9시(한국 시간)에 다시 열립니다';
  if (status === 502) return '서버가 GitHub에 배포를 맡기지 못했습니다';
  return `서버가 요청을 받지 않았습니다 (HTTP ${status})`;
}

/**
 * A client for one server.
 * @example const api = serverApi(conn); const list = await api.list();
 */
export function serverApi(conn: ServerConn, f: typeof fetch = (...a) => fetch(...a)) {
  const call = async (method: string, path: string, body?: unknown, ok: number[] = [200]): Promise<{ status: number; json: unknown }> => {
    let r: Response;
    try {
      r = await f(`${conn.url}${path}`, {
        method,
        headers: { Authorization: `Bearer ${conn.key}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        signal: path === '/notices' ? AbortSignal.timeout?.(20000) : undefined,
      });
    } catch {
      if (path === '/notices' && method === 'PUT') throw new ServerError(0, '저장 결과를 확인하지 못했습니다. 재시도 전에 공지 목록을 새로고침하세요.');
      throw new ServerError(0, '서버에 닿지 못했습니다. 인터넷 연결과 서버 주소를 확인하세요');
    }
    if (path === '/notices' && !ok.includes(r.status)) {
      if (r.status === 409) throw new ServerError(409, '다른 기기에서 공지를 변경했습니다. 새로고침한 뒤 변경된 글을 확인하세요.');
      if (r.status === 400) throw new ServerError(400, '제목, 본문과 게시 기간을 확인하세요.');
      if (r.status === 404) throw new ServerError(404, '연결된 서버가 아직 공지 기능을 지원하지 않습니다.');
      if (r.status === 413) throw new ServerError(413, '게시판이 가득 찼습니다. 종료된 글을 정리하세요.');
    }
    if (!ok.includes(r.status)) throw new ServerError(r.status, why(r.status));
    let json: unknown = null;
    try { json = await r.json(); } catch { /* an empty body */ }
    return { status: r.status, json };
  };
  const path = (name: string) => `/scripts/${encodeURIComponent(name)}`;
  return {
    /** Read the board or commit one change, without publishing a content pack. */
    async notices(edit?: Edit & { base: string | null }): Promise<Board> {
      const result = (await call(edit ? 'PUT' : 'GET', '/notices', edit)).json as Board;
      if (!result || !validPosts(result.posts) || !Number.isFinite(result.now)
        || !(result.etag === null || typeof result.etag === 'string')) throw new ServerError(0, '공지 목록을 읽지 못했습니다.');
      return result;
    },
    /** Which server this is (its address): doc links are kept per server (review E-11). */
    server: conn.url,
    /** Every script file on the server. */
    async list(): Promise<RemoteScript[]> {
      return ((await call('GET', '/scripts')).json as { scripts: RemoteScript[] }).scripts;
    },
    /** One script's text and version. */
    async get(name: string): Promise<{ etag: string; md: string }> {
      const j = (await call('GET', path(name))).json as { etag: string; md: string };
      return { etag: j.etag, md: j.md };
    },
    /** Writes `md` over version `base` (null: only if the server has no file of that name). */
    async put(name: string, md: string, base: string | null): Promise<PutOutcome> {
      const r = await call('PUT', path(name), { md, base }, [200, 409]);
      const j = r.json as { etag: string; current: { etag: string; md: string } | null };
      return r.status === 200 ? { ok: true, etag: j.etag } : { ok: false, current: j.current };
    },
    /** Deletes version `base` of a script. Not ok when the server holds another version; a file already gone is ok. */
    async remove(name: string, base: string): Promise<{ ok: boolean }> {
      const r = await call('DELETE', `${path(name)}?base=${encodeURIComponent(base)}`, undefined, [200, 404, 409]);
      return { ok: r.status !== 409 };
    },
    /**
     * The names of the pictures and sounds uploaded (R2 funch/upload/art/, sound/), for the directive
     * picker. A server from before that list (404) has none.
     */
    async assets(): Promise<{ art: string[]; sound: string[] }> {
      const r = await call('GET', '/assets', undefined, [200, 404]);
      const j = r.json as { art?: unknown; sound?: unknown } | null;
      const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
      return r.status === 200 ? { art: names(j?.art), sound: names(j?.sound) } : { art: [], sound: [] };
    },
    /** Starts publishing the pack (the content workflow on main). */
    async publish(): Promise<void> {
      await call('POST', '/publish', undefined, [200, 202]);
    },
    /** The latest publish, or null before the first. */
    async status(): Promise<PublishRun | null> {
      return ((await call('GET', '/publish')).json as { run: PublishRun | null }).run;
    },
  };
}

export type ServerApi = Omit<ReturnType<typeof serverApi>, 'notices'>;

const CONN = 'server';

/** The saved connection, or null. Kept in `kv`, never in a backup file. */
export async function loadConn(store: Store): Promise<ServerConn | null> {
  const c = await store.kvGet<ServerConn>(CONN);
  return c && typeof c.url === 'string' && typeof c.key === 'string' && c.url && c.key ? c : null;
}

/** Saves the connection; null forgets it. */
export function saveConn(store: Store, c: ServerConn | null): Promise<void> {
  return store.kvPut(CONN, c ?? undefined);
}
