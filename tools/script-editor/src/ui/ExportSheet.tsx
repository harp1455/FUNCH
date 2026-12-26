import { useMemo, useState } from 'preact/hooks';
import { frameSlots } from '../core/docs';
import { toGame, type WarningCode } from '../core/game';
import { checkForGame, type GameCheck } from '../core/gameCheck';
import type { ScriptDoc } from '../core/model';
import { serialize, type Owner } from '../core/serialize';
import type { Settings } from '../core/settings';
import { canShareFiles, copyText, downloadFile, isNative, shareFile } from '../io/io';
import { fileNames } from '../io/names';
import { Icon } from './icons';
import { Sheet, toast } from './Sheet';

const LABEL: Record<WarningCode, string> = {
  overLimit: '글자 수 초과',
  noBgKey: '그림 키 없는 배경',
  unknownSpeaker: '등장인물 표에 없음',
  big: '줄이 많음',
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

/** Whether the game reads this md as it is, and if not, the first line it stops on. */
function GameCheckView({ r, onJump }: { r: GameCheck; onJump: (at: Owner) => void }) {
  if (r.ok) {
    return <p class="check ok" data-check="ok"><Icon name="check" />게임이 그대로 읽습니다. {r.scripts.map((s) => `${s.id} ${s.lines}줄`).join(', ')}</p>;
  }
  return (
    <div class="check bad" data-check="bad">
      <p><b>게임이 {r.line}번째 줄에서 멈춥니다.</b> {r.message}</p>
      {r.text.trim() !== '' && <p class="check-line">{r.text}</p>}
      <p class="check-detail">{r.detail}</p>
      {r.at && <button class="btn secondary" onClick={() => onJump(r.at!)}>그 줄로 가기</button>}
    </div>
  );
}

/** md for Claude and the game (checked with the game's own reader), JSON for a downloadable pack. */
export function ExportSheet({ doc, name, settings, onClose, onJump }: {
  doc: ScriptDoc; name: string; settings: Settings; onClose: () => void; onJump: (at: Owner) => void;
}) {
  const names = fileNames(doc, name);
  const md = useMemo(() => serialize(doc), [doc]);
  const check = useMemo(() => checkForGame(doc, settings), [doc, settings]);
  const frames = useMemo(() => frameSlots(doc).length, [doc]);
  // the pack JSON is what the game reads from this md, so it exists only once the game check passes
  const game = useMemo(() => {
    if (!check.ok) return { ok: false as const, error: '게임 검사를 통과하면 만들 수 있습니다.' };
    try { return { ok: true as const, ...toGame(doc, settings) }; } catch (e) { return { ok: false as const, error: (e as Error).message }; }
  }, [doc, settings, check]);
  const [open, setOpen] = useState(false);
  const json = game.ok ? `${JSON.stringify(game.scripts, null, 2)}\n` : '';
  const groups = game.ok ? Object.entries(game.warnings.reduce<Record<string, number>>((a, w) => ({ ...a, [w.code]: (a[w.code] ?? 0) + 1 }), {})) : [];
  return (
    <Sheet title="내보내기" onClose={onClose}>
      <h3>md: Claude와 주고받기, 게임에 넣기</h3>
      <p class="sub" style="margin:0 0 10px">{names.md}</p>
      <GameCheckView r={check} onJump={onJump} />
      {frames > 0 && <p class="check frames" data-check="frames">✎ 남은 줄 {frames}개. 아직 쓰지 않은 줄이 있어도 올릴 수 있습니다.</p>}
      <Outs name={names.md} text={md} mime="text/markdown" />
      <section>
        <h3>꾸러미용 JSON</h3>
        <p class="sub" style="margin:0 0 8px">게임은 md를 바로 읽습니다. 이 JSON은 게임이 이 md를 읽은 결과 그대로이며, 서버에서 내려받는 콘텐츠 꾸러미에 넣을 때만 씁니다.</p>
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
