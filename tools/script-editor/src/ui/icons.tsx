// Line icons drawn for this app (no icon font, no emoji).
const paths: Record<string, string> = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12h-2',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12h2',
  play: 'M7 5v14l12-7z',
  share: 'M12 4v11M7 9l5-5 5 5M5 14v5h14v-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  close: 'M6 6l12 12M18 6L6 18',
  speech: 'M4 5h16v11H9l-5 4z',
  hero: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
  narr: 'M5 6h14M5 11h14M5 16h9',
  scene: 'M3 18h18M5 18l5-7 4 5 3-3 4 5',
  cue: 'M4 12h4l3-7 3 14 3-7h3',
  choice: 'M6 4v6a4 4 0 0 0 4 4h8M6 10v10M15 11l3 3-3 3',
  plus: 'M12 5v14M5 12h14',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  paste: 'M9 4h6v3H9zM7 5H5v16h14V5h-2',
  download: 'M12 4v11M7 10l5 5 5-5M5 19h14',
  restore: 'M4 12a8 8 0 1 0 3-6.2M4 4v5h5',
  check: 'M5 12l5 5 9-10',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
};

export type IconName = keyof typeof paths;

/** One line icon, 22px, currentColor. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
