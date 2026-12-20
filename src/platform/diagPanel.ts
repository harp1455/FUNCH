// The diagnostics panel: five taps on the title's version label open it. It switches the frame
// meter (now) and the device experiments of diag.ts (MSAA, frame cap: kept at once, applied on the
// next start, which its 다시 시작 button does). Plain HTML over the canvas in the theme's colours;
// it stops every touch and mouse event at its edge, so no tap on it reaches the game.
import type { Theme } from '../ui/theme';
import { CAP_CHOICES, type DiagSettings, writeDiag } from './diag';

/** What the panel shows and changes. */
export type DiagPanelOptions = {
  theme: Theme;
  /** The settings this launch started with. */
  running: DiagSettings;
  /** The settings saved for the next start (where the choices begin); only 다시 시작 saves new ones. */
  kept: DiagSettings;
  defaults: DiagSettings;
  /** Whether the meter is on now. */
  meter: boolean;
  /** Turns the meter on or off now. */
  onMeter: (on: boolean) => void;
  /** Called once when the panel has closed. */
  onClose: () => void;
  /** Starts the game again (location.reload in the game). */
  restart: () => void;
};

const PANEL_ID = 'diag-panel';
const STOPPED = ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'wheel'];

/** One line of the running settings. @example settingsText({ msaa: true, cap: 60 }) // 'MSAA 켬 · 제한 60' */
export function settingsText(s: DiagSettings): string {
  return `MSAA ${s.msaa ? '켬' : '끔'} · 제한 ${s.cap === 0 ? '없음' : s.cap}`;
}

/**
 * Opens the panel (one at a time; a second call while it is open does nothing).
 * @example openDiagPanel({ theme, running, kept: readDiag(defaults), defaults, meter: meterOn(), onMeter: setMeter, onClose, restart: () => location.reload() });
 */
export function openDiagPanel(o: DiagPanelOptions): void {
  if (document.getElementById(PANEL_ID)) return;
  const c = o.theme.colors, body = o.theme.fonts.body;
  let chosen = { ...o.kept }, meter = o.meter;

  const shade = el('div', {
    position: 'fixed', inset: '0', zIndex: '30', background: 'rgba(0,0,0,0.55)', display: 'flex',
    alignItems: 'center', justifyContent: 'center', font: `500 15px/1.45 ${body}`, color: c.text,
  });
  shade.id = PANEL_ID;
  for (const type of STOPPED) shade.addEventListener(type, e => e.stopPropagation());
  const box = el('div', {
    background: c.panel, border: `1px solid ${c.panelEdge}`, borderTop: `3px solid ${c.gold}`,
    padding: '16px 20px', minWidth: '360px', maxWidth: '92vw', maxHeight: '92vh', overflowY: 'auto',
  });
  shade.appendChild(box);

  const render = (): void => {
    box.replaceChildren();
    box.appendChild(el('div', { font: `700 17px/1.3 ${body}`, color: c.gold, marginBottom: '10px' }, '진단'));
    row('측정기', [['켬', meter, () => { meter = true; o.onMeter(true); }], ['끔', !meter, () => { meter = false; o.onMeter(false); }]]);
    row('MSAA', [['켬', chosen.msaa, () => keep({ ...chosen, msaa: true })], ['끔', !chosen.msaa, () => keep({ ...chosen, msaa: false })]]);
    row('프레임 제한', CAP_CHOICES.map(cap => [cap === 0 ? '없음' : String(cap), chosen.cap === cap, () => keep({ ...chosen, cap })]));
    box.appendChild(el('div', { color: c.textDim, fontSize: '13px', margin: '8px 0 12px' },
      `MSAA와 프레임 제한은 다시 시작하면 바뀝니다. 지금 실행: ${settingsText(o.running)}`));
    const actions = el('div', { display: 'flex', gap: '8px', justifyContent: 'flex-end' });
    actions.appendChild(button('기본값', false, () => keep({ ...o.defaults })));
    actions.appendChild(button('다시 시작', true, () => { writeDiag(chosen, o.defaults); o.restart(); }));
    actions.appendChild(button('닫기', false, close));
    box.appendChild(actions);
  };
  // Kept only by 다시 시작: a stray tap that is closed away does not change the next launch.
  const keep = (s: DiagSettings): void => { chosen = s; render(); };
  const row = (name: string, choices: [string, boolean, () => void][]): void => {
    const r = el('div', { display: 'flex', alignItems: 'center', gap: '8px', margin: '6px 0' });
    r.appendChild(el('div', { width: '120px', color: c.textDim }, name));
    for (const [label, on, act] of choices) r.appendChild(button(label, on, () => { act(); render(); }));
    box.appendChild(r);
  };
  const button = (label: string, on: boolean, act: () => void): HTMLElement => {
    const b = el('button', {
      minWidth: '64px', minHeight: '40px', padding: '0 12px', font: `600 15px ${body}`, cursor: 'pointer',
      color: on ? c.bg : c.text, background: on ? c.gold : 'transparent', border: `1px solid ${on ? c.gold : c.panelEdge}`,
    }, label);
    b.addEventListener('click', act);
    return b;
  };
  const close = (): void => { shade.remove(); o.onClose(); };

  render();
  document.body.appendChild(shade);
}

function el(tag: string, style: Partial<CSSStyleDeclaration>, text?: string): HTMLElement {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  if (text !== undefined) e.textContent = text;
  return e;
}
