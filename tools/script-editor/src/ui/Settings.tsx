import { useEffect, useState } from 'preact/hooks';
import { descriptionsIn } from '../core/docs';
import { parse } from '../core/parse';
import type { CastEntry, Settings } from '../core/settings';
import type { ServerConn } from '../server/client';
import type { Store } from '../store/store';
import { AppVersion } from './AppUpdate';
import { Icon } from './icons';
import { ServerSettings } from './ServerSettings';
import { toast } from './Sheet';

const KEY = /^[a-z0-9_]*$/;

/** The script server, the cast table, the picture-key table and the preview name. Saved on the device with the scripts (the server's key apart from the rest). */
export function SettingsPage({ store, settings, onSave, conn, onConn }: {
  store: Store; settings: Settings; onSave: (s: Settings) => Promise<void>; conn: ServerConn | null; onConn: (c: ServerConn | null) => void;
}) {
  const [cast, setCast] = useState<CastEntry[]>(settings.cast);
  const [keys, setKeys] = useState<[string, string][]>(Object.entries(settings.artKeys));
  const [hero, setHero] = useState(settings.heroName);
  const [found, setFound] = useState<{ tag: string; text: string }[]>([]);

  useEffect(() => {
    void (async () => {
      const all: { tag: string; text: string }[] = [];
      const seen = new Set<string>();
      for (const m of await store.list()) {
        const d = await store.get(m.id);
        for (const x of descriptionsIn(parse(d?.md ?? ''))) if (!seen.has(x.text)) { seen.add(x.text); all.push(x); }
      }
      setFound(all);
    })();
  }, []);

  const badKey = keys.some(([, k]) => k && !KEY.test(k) && k !== '닫기');
  const badId = cast.some(c => !c.charId || !KEY.test(c.charId));
  const save = async () => {
    await onSave({
      cast: cast.map(c => ({ ...c, names: c.names.map(n => n.trim()).filter(Boolean) })).filter(c => c.names.length),
      artKeys: Object.fromEntries(keys.filter(([d, k]) => d.trim() && k.trim()).map(([d, k]) => [d.trim(), k.trim()])),
      heroName: hero.trim() || '담당관',
    });
    toast('설정을 저장했습니다');
  };
  const mapped = new Set(keys.map(([d]) => d));
  const missing = found.filter(f => !mapped.has(f.text));

  return (
    <div class="page">
      <div class="bar">
        <button class="ib" aria-label="뒤로" onClick={() => history.back()}><Icon name="back" /></button>
        <h1>설정</h1>
        <button class="btn primary" disabled={badKey || badId} onClick={save}>저장</button>
      </div>
      <div class="set">
        <ServerSettings store={store} conn={conn} onConn={onConn} />
        <h2>등장인물</h2>
        <p class="help">대사의 화자 이름을 게임 캐릭터 id로 바꾸고, 이름표 색을 정합니다. 이름이 여럿이면 쉼표로 나눕니다.</p>
        {cast.map((c, k) => (
          <div class="cast-row" key={k}>
            <input aria-label="이름들" value={c.names.join(', ')} onInput={e => setCast(cast.map((x, j) => (j === k ? { ...x, names: e.currentTarget.value.split(',') } : x)))} />
            <input aria-label="캐릭터 id" value={c.charId} style={KEY.test(c.charId) && c.charId ? undefined : { borderColor: 'var(--danger)' }} onInput={e => setCast(cast.map((x, j) => (j === k ? { ...x, charId: e.currentTarget.value.trim() } : x)))} />
            <input aria-label="이름표 색" type="color" value={c.color} onInput={e => setCast(cast.map((x, j) => (j === k ? { ...x, color: e.currentTarget.value } : x)))} />
            <button class="ib" aria-label="이 줄 지우기" onClick={() => setCast(cast.filter((_, j) => j !== k))}><Icon name="close" /></button>
          </div>
        ))}
        <button class="btn quiet" onClick={() => setCast([...cast, { names: [''], charId: '', color: '#7a6a55' }])}><Icon name="plus" />등장인물 추가</button>

        <h2>그림 키</h2>
        <p class="help">배경·연출 설명을 게임 그림 키로 바꿉니다. 배경은 bg_로, CG는 cg_로 시작합니다. 연출에 "닫기"를 적으면 CG를 닫습니다. 영문 소문자·숫자·_만 씁니다.</p>
        {keys.map(([d, k], i) => (
          <div class="key-row" key={i}>
            <input aria-label="설명" value={d} onInput={e => setKeys(keys.map((x, j) => (j === i ? [e.currentTarget.value, x[1]] : x)))} />
            <input aria-label="그림 키" value={k} placeholder="bg_…" style={!k || KEY.test(k) || k === '닫기' ? undefined : { borderColor: 'var(--danger)' }} onInput={e => setKeys(keys.map((x, j) => (j === i ? [x[0], e.currentTarget.value.trim()] : x)))} />
            <button class="ib" aria-label="이 줄 지우기" onClick={() => setKeys(keys.filter((_, j) => j !== i))}><Icon name="close" /></button>
          </div>
        ))}
        {missing.length > 0 && (
          <>
            <p class="help" style="margin-top:14px">대본에 나온, 아직 키가 없는 설명입니다. 누르면 위 표에 넣습니다.</p>
            <div style="display:flex;flex-wrap:wrap;gap:6px">
              {missing.map(m => <button key={m.text} class="chip add" onClick={() => setKeys([...keys, [m.text, m.tag === '배경' ? 'bg_' : '']])}>{m.tag}: {m.text}</button>)}
            </div>
          </>
        )}
        <h2>미리보기</h2>
        <p class="help">미리보기에서 🅄 자리에 보일 이름입니다.</p>
        <input aria-label="주인공 이름" value={hero} onInput={e => setHero(e.currentTarget.value)} maxLength={8} />
        <AppVersion />
      </div>
    </div>
  );
}
