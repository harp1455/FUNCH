import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/** A panel that rises from the bottom over a dimmed screen. Tapping outside or Esc closes it. */
export function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: ComponentChildren }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div class="scrim" onClick={e => e.target === e.currentTarget && onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {sub && <p class="sub">{sub}</p>}
        {children}
      </div>
    </div>
  );
}

/** A yes/no sheet. The confirm button carries the action's own name. */
export function Confirm({ title, sub, yes, danger, onYes, onClose }: { title: string; sub?: string; yes: string; danger?: boolean; onYes: () => void; onClose: () => void }) {
  return (
    <Sheet title={title} sub={sub} onClose={onClose}>
      <div class="acts">
        <button class="btn quiet" onClick={onClose}>취소</button>
        <button class={`btn ${danger ? 'danger' : 'primary'}`} onClick={() => { onYes(); onClose(); }}>{yes}</button>
      </div>
    </Sheet>
  );
}

let pushToast: ((msg: string) => void) | null = null;

/** Shows a short message near the bottom for 2.4 s. */
export function toast(msg: string): void {
  pushToast?.(msg);
}

/** Mount once at the app root. */
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    pushToast = m => {
      setMsg(m);
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), 2400);
    };
    return () => { pushToast = null; clearTimeout(t); };
  }, []);
  return msg ? <div class="toast" role="status">{msg}</div> : null;
}
