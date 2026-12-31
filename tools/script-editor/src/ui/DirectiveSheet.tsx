// The directive sheets (spec 2026-12-31-script-editor-polish §2): which kind of `[이름: 값]` line to
// put in, and the value of one, picked from what the scripts on this device use, the game's tables
// and the server's picture and sound names, or typed.
import { useState } from 'preact/hooks';
import {
  ALL_OUT, castName, filterGroups, namesOnly, soundFilter, groupsFor, isOn, isPicked, KINDS, lookParts, looksFor, MAY_BE_EMPTY, toggleName, TOGGLED, withLook, withSound,
  type Assets, type Used,
} from '../core/picks';
import type { Settings } from '../core/settings';
import { Sheet } from './Sheet';

/** The sheet of the 지시 tool: every kind of directive the game reads. */
export function KindSheet({ onPick, onClose }: { onPick: (tag: string) => void; onClose: () => void }) {
  return (
    <Sheet title="어떤 지시문인가요" onClose={onClose}>
      <div class="grid kinds">
        {KINDS.map(k => (
          <button key={k.tag} class="btn secondary pick kind" onClick={() => onPick(k.tag)}>
            <b>{k.tag}</b><small>{k.hint}</small>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** How the server's name list stands, for the line under the picks. */
export type AssetState = { assets: (Assets & { at: number }) | null; busy: boolean; error: string | null; server: boolean };

const SAYS: Record<string, string> = {
  배경: '장소와 시간대로 적으면 게임이 맞는 그림을 고릅니다. 그림 키를 그대로 적어도 됩니다.',
  CG: '다음 줄부터 그림을 띄웁니다. 닫기로 걷습니다.',
  등장: '누를 때마다 켜고 끕니다. 켜진 사람이 쉼표로 이어집니다.',
  퇴장: '누를 때마다 켜고 끕니다. 모두는 혼자만 씁니다.',
  모습: '사람을 고른 뒤 모습을 누릅니다.',
  효과음: '다음 줄이 나올 때 한 번 냅니다. 이름 뒤의 글은 메모로 남습니다.',
  음악: '다음 줄부터 틉니다. 끄기는 음악을 멈춥니다.',
  화면: '다음 줄이 나올 때의 화면 효과입니다.',
  연출: '다음 줄과 함께 자막으로 뜨는 짧은 글입니다.',
  시스템: '그 자리에 시스템 알림 한 줄로 나옵니다.',
  메모: '화면에 나오지 않는 메모입니다.',
};

/**
 * Picks or types the value of one directive. `isNew`: the line is put in on 넣기 (or a pick);
 * otherwise the row's kind and value change. The kind can change here too (종류 바꾸기).
 */
export function DirectiveSheet({ tag: tag0, value: value0, isNew, settings, used, assets, onRefresh, onApply, onRemove, onClose }: {
  tag: string; value: string; isNew: boolean; settings: Settings; used: Used; assets: AssetState;
  onRefresh: () => void; onApply: (tag: string, value: string) => void; onRemove?: () => void; onClose: () => void;
}) {
  const [tag, setTag] = useState(tag0.trim());
  const [value, setValue] = useState(value0);
  /** Typed since the sheet opened: only then does the box filter the lists. */
  const [typed, setTyped] = useState(false);
  // only a cast name makes a person picked (a 배경 value turned into 모습 picks nobody: review)
  const [who, setWho] = useState<string | null>(() => (tag0.trim() === '모습' ? castName(settings, lookParts(value0).name) : null));
  const v = value.trim();
  const ok = (v !== '' || MAY_BE_EMPTY.has(tag)) && !v.includes(']') && (isNew || v !== value0.trim() || tag !== tag0.trim());
  const apply = (val: string) => onApply(tag, val.trim());
  const cast = settings.cast.map(c => ({ name: c.names[0], color: c.color }));
  const fromServer = assets.server && ['배경', 'CG', '효과음', '음악', '모습'].includes(tag);
  /** What the box filters the lists by: what was typed, or for 효과음/음악 its first word when it is part of a name. */
  const sound = tag === '효과음' || tag === '음악';
  const filter = !typed ? '' : sound ? soundFilter(value) : value;
  const groups = TOGGLED.has(tag) || tag === '모습' ? [] : filterGroups(groupsFor(tag, used, assets.assets), filter);

  return (
    <Sheet title={isNew ? `${tag} 넣기` : `${tag} 고르기`} sub={SAYS[tag]} onClose={onClose}>
      <div class="valrow">
        <input value={value} aria-label="지시문 글" autoCapitalize="off" autoCorrect="off" spellcheck={false} placeholder={tag === '배경' ? '예: 숙소 공용실, 밤' : ''} onInput={e => { setValue(e.currentTarget.value); setTyped(true); }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.isComposing && ok) apply(value); }} />
        <button class="btn primary" disabled={!ok} onClick={() => apply(value)}>{isNew ? '넣기' : '바꾸기'}</button>
      </div>

      {TOGGLED.has(tag) && (
        <div class="grid" style="margin-top:12px">
          {[...cast, ...(tag === '퇴장' ? [{ name: ALL_OUT, color: '' }] : [])].map(c => {
            const on = isOn(settings, value, c.name);
            return <button key={c.name} class={`btn ${on ? 'primary' : 'secondary'} pick`} aria-pressed={on} onClick={() => setValue(toggleName(settings, value, c.name))}>{c.name}</button>;
          })}
        </div>
      )}

      {tag === '모습' && (
        <>
          <label>사람</label>
          <div class="grid">
            {cast.map(c => <button key={c.name} class={`btn ${who === c.name ? 'primary' : 'secondary'} pick`} aria-pressed={who === c.name} onClick={() => setWho(c.name)}>{c.name}</button>)}
          </div>
          {who && (
            <>
              <label>모습</label>
              <div class="grid">
                {looksFor(settings, who, assets.assets).map(l => <button key={l} class="btn secondary pick" onClick={() => apply(withLook(settings, value, who, l))}>{l}</button>)}
              </div>
            </>
          )}
        </>
      )}

      {groups.map(g => (
        <section key={g.title} class="picks">
          <h3>{g.title}</h3>
          <div class="grid">
            {g.picks.map(p => (
              <button key={p.value} class="btn secondary pick val" onClick={() => apply(sound ? withSound(value, p.value, filter !== '') : p.value)}>
                <span>{p.label}</span>{p.note && <small>{p.note}</small>}
              </button>
            ))}
          </div>
        </section>
      ))}

      {fromServer && (
        <p class="help">
          {assets.busy ? '서버 목록을 받는 중…' : assets.error ? `서버 목록을 받지 못했습니다: ${assets.error}` : assets.assets ? `서버의 그림 ${assets.assets.art.length}개, 소리 ${assets.assets.sound.length}개` : ''}
          {' '}<button class="btn quiet" disabled={assets.busy} onClick={onRefresh}>서버 목록 새로 받기</button>
        </p>
      )}

      <section>
        <h3>종류 바꾸기</h3>
        <div class="grid">
          {KINDS.map(k => (
            <button key={k.tag} class={`chip${k.tag === tag ? '' : ' add'}`} aria-pressed={k.tag === tag} onClick={() => {
              if (k.tag === tag) return;
              setTag(k.tag); setTyped(false);
              if (k.tag === '모습') setWho(castName(settings, lookParts(value).name));
              // a place or a caption carried over is no name the game reads there (review)
              if (TOGGLED.has(k.tag) && !TOGGLED.has(tag)) setValue(namesOnly(settings, value, k.tag));
            }}>{k.tag}</button>
          ))}
        </div>
        {!isPicked(tag) && !isNew && <p class="help">이 종류는 줄의 글을 눌러 그 자리에서 고칠 수 있습니다.</p>}
      </section>
      {onRemove && (
        <div class="acts">
          <button class="btn danger" onClick={onRemove}>이 줄 지우기</button>
        </div>
      )}
    </Sheet>
  );
}
