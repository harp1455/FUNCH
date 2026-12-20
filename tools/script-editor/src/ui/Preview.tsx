import { useEffect, useState } from 'preact/hooks';
import { USER_TOKEN } from '../core/count';
import type { Script } from '../core/model';
import { parse } from '../core/parse';
import { next, start, view, type Cursor } from '../core/play';
import type { Settings } from '../core/settings';
import type { Store } from '../store/store';
import { Icon } from './icons';

/** Reads a script like the game's dialogue box: tap to go on, buttons for choices. */
export function Preview({ store, id, script, from, settings }: { store: Store; id: string; script: number; from?: string; settings: Settings }) {
  const [s, setS] = useState<Script | null>(null);
  const [cur, setCur] = useState<Cursor | null>(null);
  const [past, setPast] = useState<Cursor[]>([]);
  useEffect(() => {
    void store.get(id).then(d => {
      const doc = parse(d?.md ?? '');
      const sc = doc.scripts[script] ?? doc.scripts[0];
      setS(sc);
      setCur(start(sc, from));
    });
  }, [id, script, from]);
  if (!s || !cur) return <div class="play" />;

  const name = (t: string) => t.split(USER_TOKEN).join(settings.heroName || '담당관');
  const it = view(cur);
  const step = (choose?: number) => { setPast([...past, cur]); setCur(next(cur, choose)); };
  const aff = Object.entries(cur.affection).filter(([, v]) => v !== 0);
  const tap = () => { if (it && it.kind !== 'choice') step(); };

  return (
    <div class="play">
      <div class="bar">
        <button class="ib" aria-label="편집으로" onClick={() => history.back()}><Icon name="close" /></button>
        <h1>미리보기</h1>
        <button class="ib" aria-label="한 줄 뒤로" disabled={!past.length} onClick={() => { setCur(past[past.length - 1]); setPast(past.slice(0, -1)); }}><Icon name="back" /></button>
        <button class="ib" aria-label="처음부터" onClick={() => { setPast([]); setCur(start(s)); }}><Icon name="restore" /></button>
      </div>
      <div class="stage" onClick={tap}>
        {cur.bg && <div class="bgline">배경: {cur.bg}</div>}
        {cur.note && <div class="noteline">{cur.note}</div>}
        {aff.length > 0 && <div class="aff">호감도 {aff.map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}</div>}
      </div>
      <div class="dlg" onClick={tap} aria-live="polite">
        {!it && (
          <>
            <p class="end">장면 끝</p>
            <button class="btn secondary" style="border-color:#f0e8d8" onClick={() => { setPast([]); setCur(start(s)); }}>처음부터 다시</button>
          </>
        )}
        {it?.kind === 'speech' && <><div class="who">{name(it.speaker)}</div><p class="say">{name(it.text)}</p></>}
        {it?.kind === 'player' && <><div class="who">{settings.heroName || '담당관'}</div><p class="say">{name(it.text)}</p></>}
        {(it?.kind === 'narration' || it?.kind === 'direction') && <p class="say narr">{name(it.text)}</p>}
        {it?.kind === 'choice' && (
          <div class="choices">
            {it.options.map((o, k) => <button key={o.id} onClick={e => { e.stopPropagation(); step(k); }}>{name(o.text.replace(/^["“](.*)["”]$/, '$1'))}</button>)}
          </div>
        )}
      </div>
    </div>
  );
}
