import { useMemo, useState } from 'preact/hooks';
import { toGame, type WarningCode } from '../core/game';
import type { ScriptDoc } from '../core/model';
import { serialize } from '../core/serialize';
import type { Settings } from '../core/settings';
import { canShareFiles, copyText, downloadFile, isNative, shareFile } from '../io/io';
import { fileNames } from '../io/names';
import { Icon } from './icons';
import { Sheet, toast } from './Sheet';

const LABEL: Record<WarningCode, string> = {
  overLimit: '글자 수 초과',
  tempKey: '임시 배경 키',
  unknownSpeaker: '등장인물 표에 없음',
  multiAffection: '호감도 둘 이상',
  emptyPath: '빈 갈래',
  big: '줄이 많음',
  noScriptId: '스크립트 ID 없음',
  dropped: '게임용에서 빠지는 지시문',
};

function Outs({ name, text, mime }: { name: string; text: string; mime: string }) {
  const native = isNative();
  const share = async () => {
    const r = await shareFile(name, text, mime);
    if (r === 'unsupported') toast('이 브라우저는 공유를 지원하지 않습니다. 내려받기를 쓰세요');
  };
  return (
    <div class="grid">
      {(native || canShareFiles()) && <button class="btn primary" onClick={share}><Icon name="share" />공유</button>}
      {!native && <button class="btn secondary" onClick={() => { downloadFile(name, text, mime); toast(`${name} 내려받음`); }}><Icon name="download" />내려받기</button>}
      <button class="btn secondary" onClick={async () => toast((await copyText(text)) ? '복사했습니다' : '복사하지 못했습니다')}><Icon name="copy" />복사</button>
    </div>
  );
}

/** md for Claude, JSON for the game. The game export lists what to check first. */
export function ExportSheet({ doc, name, settings, onClose }: { doc: ScriptDoc; name: string; settings: Settings; onClose: () => void }) {
  const names = fileNames(doc, name);
  const md = useMemo(() => serialize(doc), [doc]);
  const game = useMemo(() => {
    try { return { ok: true as const, ...toGame(doc, settings) }; } catch (e) { return { ok: false as const, error: (e as Error).message }; }
  }, [doc, settings]);
  const [open, setOpen] = useState(false);
  const json = game.ok ? `${JSON.stringify(game.scripts, null, 2)}\n` : '';
  const groups = game.ok ? Object.entries(game.warnings.reduce<Record<string, number>>((a, w) => ({ ...a, [w.code]: (a[w.code] ?? 0) + 1 }), {})) : [];
  return (
    <Sheet title="내보내기" onClose={onClose}>
      <h3>md: Claude와 주고받기</h3>
      <p class="sub" style="margin:0 0 10px">{names.md}</p>
      <Outs name={names.md} text={md} mime="text/markdown" />
      <section>
        <h3>게임용 JSON</h3>
        {game.ok ? (
          <>
            <p class="sub" style="margin:0 0 8px">{names.json}, {Object.entries(game.scripts).map(([k, v]) => `${k} ${v.length}줄`).join(', ')}</p>
            {groups.length > 0 && (
              <>
                <ul class="warns">
                  {groups.map(([code, n]) => <li key={code}><b>{n}</b>{LABEL[code as WarningCode]}</li>)}
                </ul>
                <button class="btn quiet" onClick={() => setOpen(!open)}>{open ? '자세히 닫기' : '자세히 보기'}</button>
                {open && <ul class="warns">{game.warnings.map((w, k) => <li key={k}>{w.detail}</li>)}</ul>}
              </>
            )}
            <Outs name={names.json} text={json} mime="application/json" />
          </>
        ) : <p class="sub">{game.error}</p>}
      </section>
    </Sheet>
  );
}
