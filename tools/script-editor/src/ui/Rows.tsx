// The script as rows (대본 목록형): name tag, text, UTF-16 count. Tap = edit in place,
// long press = select, tag tap = change speaker or kind.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { LIMITS, level, particleAfterUser, toChip, u16 } from '../core/count';
import { isFrameItem, isFrameText, textOf } from '../core/docs';
import type { Choice, Item } from '../core/model';
import { castOf, type Settings } from '../core/settings';

/** What rows need from the editor. */
export type RowCtx = {
  editing: string | null;
  /** The rows picked by a long press (and the taps after it). */
  selected: string[];
  /** The row (or `o:` option) opened by Backspace from below: caret at the end even on a ✎ line. */
  caretEnd: string | null;
  settings: Settings;
  /** Holds the text of the open edit box as it is typed (read when the editor must save it first). */
  live: { current: string };
  /** Called after each change to the open edit box, so the line being typed is saved too. */
  typed: () => void;
  tap: (it: Item) => void;
  hold: (it: Item) => void;
  tagTap: (it: Item) => void;
  /** Ends a row's edit box: Enter (`how`) goes on to a new line, `back` (Backspace in an empty box) removes the line. */
  commit: (id: string, text: string, how: 'enter' | 'blur' | 'back', rest?: string[]) => void;
  editOption: (optionId: string) => void;
  /** Ends an option's edit box; Enter (`how`) goes on to the next option of the choice. */
  commitOption: (optionId: string, text: string, how: 'enter' | 'blur' | 'back', rest?: string[]) => void;
  openChoice: (c: Choice) => void;
  openEffects: (optionId: string) => void;
  addToBranch: (optionId: string) => void;
};

/**
 * Tap vs. long press (450 ms) on one element; moving the finger cancels both. A tap acts on the
 * click that follows the finger lifting, not on the lifting itself: a sheet opened on the lifting
 * would be under the finger when the phone sends that click, and its backdrop would close it.
 */
function usePress(onTap: () => void, onLong: () => void) {
  const st = useRef<{ t?: ReturnType<typeof setTimeout>; x: number; y: number; long: boolean; on: boolean; tap: boolean }>({ x: 0, y: 0, long: false, on: false, tap: false });
  const cancel = () => { clearTimeout(st.current.t); st.current.on = false; };
  return {
    onPointerDown: (e: PointerEvent) => {
      const s = st.current;
      s.tap = false;
      if ((e.target as HTMLElement).closest('textarea,button,input')) return;
      if (e.button !== 0) return;
      s.x = e.clientX; s.y = e.clientY; s.long = false; s.on = true;
      clearTimeout(s.t);
      s.t = setTimeout(() => { s.long = true; s.on = false; navigator.vibrate?.(12); onLong(); }, 450);
    },
    onPointerMove: (e: PointerEvent) => {
      const s = st.current;
      if (s.on && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) cancel();
    },
    onPointerUp: (e: PointerEvent) => {
      const s = st.current;
      if (!s.on) return;
      cancel();
      s.tap = !s.long && !(e.target as HTMLElement).closest('textarea,button,input');
    },
    onClick: () => {
      const s = st.current;
      if (!s.tap) return;
      s.tap = false;
      onTap();
    },
    onPointerCancel: cancel,
    onContextMenu: (e: Event) => e.preventDefault(),
  };
}

function autosize(el: HTMLTextAreaElement) {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

/**
 * The in-place edit box. Uncontrolled (Korean IME composes undisturbed); Enter or a typed/pasted newline ends it.
 * The caret goes to the end; `selectAll` (a line that still carries ✎) selects the whole text but the quotes around
 * it, so typing replaces the direction and an option keeps its quotes.
 */
export function EditBox({ initial, label, live, onTyped, onDone, selectAll = false }: { initial: string; label: string; live: { current: string }; onTyped: () => void; onDone: (text: string, how: 'enter' | 'blur' | 'back', rest?: string[]) => void; selectAll?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  // layout effect: the value and focus are in place before anything can type into the box
  useLayoutEffect(() => {
    const el = ref.current!;
    el.value = initial;
    live.current = initial;
    autosize(el);
    el.focus({ preventScroll: true });
    const q = selectAll && /^["“].*["”]$/.test(el.value) ? 1 : 0;
    el.setSelectionRange(selectAll ? q : el.value.length, el.value.length - q);
    el.scrollIntoView({ block: 'nearest' });
  }, []);
  const finish = (text: string, how: 'enter' | 'blur' | 'back', rest?: string[]) => {
    if (done.current) return;
    // Backspace may leave the box open (an option that keeps its branch): it does not end the box;
    // the editor's own check that this line is still the one being edited stops a second end
    if (how !== 'back') done.current = true;
    onDone(text, how, rest);
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={label}
      enterkeyhint="next"
      onInput={e => {
        const el = e.currentTarget;
        if (el.value.includes('\n')) {
          const [first, ...rest] = el.value.split('\n');
          finish(first, 'enter', rest.filter(r => r.trim()));
          return;
        }
        live.current = el.value;
        autosize(el);
        onTyped();
      }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.shiftKey) {
          e.preventDefault();
          finish(e.currentTarget.value, 'enter');
        }
        // Backspace in an empty box takes the line away (spec 2026-12-31-script-editor-polish §3)
        if (e.key === 'Backspace' && !e.isComposing && e.currentTarget.value === '') {
          e.preventDefault();
          finish('', 'back');
        }
      }}
      onBlur={e => finish(e.currentTarget.value, 'blur')}
    />
  );
}

function Count({ n, lim }: { n: number; lim: { warn: number; max: number } }) {
  const lv = level(n, lim);
  return <span class={`count ${lv === 'ok' ? '' : lv}`} aria-label={`${n}자${lv === 'over' ? ', 최대 초과' : lv === 'warn' ? ', 권장 초과' : ''}`}>{n}</span>;
}

function Tag({ it, ctx }: { it: Item; ctx: RowCtx }) {
  const tap = (e: Event) => { e.stopPropagation(); ctx.tagTap(it); };
  // the open edit box keeps its focus, so tagTap (not a blur first) saves it: an empty new line stays (review)
  const keep = (e: Event) => e.preventDefault();
  switch (it.kind) {
    case 'speech': {
      const c = castOf(ctx.settings, it.speaker);
      const over = level(u16(it.speaker), LIMITS.speaker) === 'over';
      return <button class={`tag plate${over ? ' over' : ''}`} style={c ? { '--c': c.color } : undefined} onMouseDown={keep} onClick={tap} aria-label={`화자 ${it.speaker}, 바꾸기`}>{it.speaker || '이름 없음'}</button>;
    }
    case 'player': return <button class="tag hero" onMouseDown={keep} onClick={tap} aria-label="담당관 대사, 바꾸기">🅄</button>;
    case 'narration': return <button class="tag note" onMouseDown={keep} onClick={tap} aria-label="지문, 바꾸기">지문</button>;
    case 'direction': return <button class="tag" onMouseDown={keep} onClick={tap} aria-label={`${it.tag}, 바꾸기`}>{it.tag}</button>;
    case 'flow': return <span class="tag">끝</span>;
    case 'memo': return <span class="tag note">메모</span>;
    default: return null;
  }
}

/** One non-choice line. */
export function Row({ it, ctx }: { it: Exclude<Item, Choice>; ctx: RowCtx }) {
  const press = usePress(() => ctx.tap(it), () => ctx.hold(it));
  const text = textOf(it);
  const editing = ctx.editing === it.id;
  const counted = it.kind === 'speech' || it.kind === 'player' || it.kind === 'narration';
  const rule = it.kind === 'direction' || it.kind === 'flow';
  const frame = isFrameItem(it);
  const cls = ['row', it.gap > 0 ? 'gap' : '', rule ? 'rule' : '', it.kind === 'memo' ? 'memo' : '', frame ? 'frame' : '', editing ? 'editing' : '', ctx.selected.includes(it.id) ? 'sel' : ''].filter(Boolean).join(' ');
  return (
    <div class={cls} data-id={it.id} data-kind={it.kind} data-frame={frame ? '' : undefined} {...press}>
      <Tag it={it} ctx={ctx} />
      {editing
        ? <EditBox initial={toChip(text)} label="줄 고치기" live={ctx.live} onTyped={ctx.typed} onDone={(t, how, rest) => ctx.commit(it.id, t, how, rest)} selectAll={frame && ctx.caretEnd !== it.id} />
        : <div class={`text${it.kind === 'narration' ? '' : ''}${text ? '' : ' blank'}`}>{toChip(text)}</div>}
      {counted ? <Count n={u16(text)} lim={LIMITS.text} /> : <span />}
      {counted && particleAfterUser(text) && <span class="dot" title="🅄 바로 뒤 조사는 이름에 따라 바뀝니다" />}
    </div>
  );
}

/** A choice block: head, options (with effects), each option's branch, and the join. */
export function ChoiceView({ c, ctx }: { c: Choice; ctx: RowCtx }) {
  // while rows are picked, a tap on the head picks the choice too
  const press = usePress(() => (ctx.selected.length ? ctx.tap(c) : ctx.openChoice(c)), () => ctx.hold(c));
  return (
    <div class={`choice${ctx.selected.includes(c.id) ? ' sel' : ''}`} data-id={c.id} data-kind="choice">
      <div class="choice-head" role="button" tabIndex={0} {...press} onKeyDown={e => e.key === 'Enter' && ctx.openChoice(c)}>{c.title}</div>
      {c.options.map((o, k) => {
        const editing = ctx.editing === `o:${o.id}`;
        const n = u16(o.text.replace(/^["“](.*)["”]$/, '$1'));
        const frame = isFrameText(o.text);
        return (
          // the whole option line opens its edit box, so an empty option is as easy to tap as a written one
          <div class={`opt${frame ? ' frame' : ''}`} key={o.id} data-option={o.id} data-frame={frame ? '' : undefined} onClick={e => { if (!editing && !(e.target as HTMLElement).closest('button,textarea')) ctx.editOption(o.id); }}>
            <span class="opt-n">{k + 1}</span>
            {editing
              ? <EditBox initial={toChip(o.text)} label={`선택지 ${k + 1} 고치기`} live={ctx.live} onTyped={ctx.typed} onDone={(t, how, rest) => ctx.commitOption(o.id, t, how, rest)} selectAll={frame && ctx.caretEnd !== `o:${o.id}`} />
              : <div class={`text${o.text ? '' : ' blank'}`} role="button" tabIndex={0} aria-label={o.text ? undefined : `선택지 ${k + 1} 쓰기`} onKeyDown={e => e.key === 'Enter' && ctx.editOption(o.id)}>{toChip(o.text)}</div>}
            <div class="fx">
              <Count n={n} lim={LIMITS.choice} />
              <button class={`chip${o.effects ? '' : ' add'}`} onClick={() => ctx.openEffects(o.id)}>{o.effects ?? '효과'}</button>
            </div>
          </div>
        );
      })}
      {c.options.map((o, k) => (
        <div class="branch" key={`b${o.id}`}>
          <div class="branch-head">
            <span>{o.branch === null ? `${k + 1}을 고르면 바로 다음 줄로` : `${k + 1}을 고르면`}</span>
            <button class="chip add" onClick={() => ctx.addToBranch(o.id)}>{o.branch === null ? '갈래 만들기' : '맨 앞에 줄'}</button>
          </div>
          {o.branch && o.branch.length > 0 && <div class="rows-in"><Items items={o.branch} ctx={ctx} /></div>}
        </div>
      ))}
      {c.join ? <div class="join">합류: 여기서 다시 이어집니다</div> : c.options.some(o => o.branch) ? <div class="join">합류 없음: 마지막 갈래가 끝까지 이어집니다</div> : null}
    </div>
  );
}

/** A list of items (a script or a branch). */
export function Items({ items, ctx }: { items: Item[]; ctx: RowCtx }) {
  return <>{items.map(it => (it.kind === 'choice' ? <ChoiceView key={it.id} c={it} ctx={ctx} /> : <Row key={it.id} it={it} ctx={ctx} />))}</>;
}
