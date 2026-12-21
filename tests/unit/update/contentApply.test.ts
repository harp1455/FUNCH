// Vitest: a content release installed during a launch is shown in that launch (src/core/contentApply.ts):
// once asked on a safe screen it saves and reloads the page once; a release already applied this
// session never reloads again; with nothing installed, or when saving is not working, nothing reloads.
import { describe, expect, it, vi } from 'vitest';
import { APPLIED_KEY, NOTE_KEY, RESUME_KEY, createContentApply, type SessionStore } from '../../../src/core/contentApply';

function memSession(init: Record<string, string> = {}): SessionStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return {
    data,
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: k => { data.delete(k); },
  };
}

function setup(opts: { session?: SessionStore | null; canReload?: () => boolean } = {}) {
  const session = opts.session === undefined ? memSession() : opts.session;
  const reload = vi.fn();
  const order: string[] = [];
  const flush = vi.fn(async () => { order.push('flush'); });
  reload.mockImplementation(() => { order.push('reload'); });
  const apply = createContentApply({ session, reload, flush, canReload: opts.canReload ?? (() => true) });
  return { apply, session, reload, flush, order };
}

describe('createContentApply', () => {
  it('has nothing pending and does not reload before a release is installed', async () => {
    const { apply, reload } = setup();
    expect(apply.pending).toBeNull();
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('holds an installed release until asked, then saves first and reloads once', async () => {
    const { apply, reload, order, session } = setup();
    apply.installed('1.0.2');
    expect(apply.pending).toBe('1.0.2');
    expect(reload).not.toHaveBeenCalled();
    expect(await apply.apply('Title')).toBe(true);
    expect(order).toEqual(['flush', 'reload']);
    expect(session!.getItem(APPLIED_KEY)).toBe('1.0.2');
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('tells a screen that is waiting when a release comes in', () => {
    const { apply } = setup();
    const seen: (string | null)[] = [];
    const off = apply.onChange(() => seen.push(apply.pending));
    apply.installed('1.0.2');
    off();
    apply.installed('1.0.3');
    expect(seen).toEqual(['1.0.2']);
  });

  it('never reloads again for a release already applied in this session (no reload loop)', async () => {
    const { apply, reload } = setup({ session: memSession({ [APPLIED_KEY]: '1.0.2' }) });
    apply.installed('1.0.2');
    expect(apply.pending).toBeNull();
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('applies a newer release than the one applied before', async () => {
    const { apply, reload } = setup({ session: memSession({ [APPLIED_KEY]: '1.0.2' }) });
    apply.installed('1.0.3');
    expect(await apply.apply('Title')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload while saving is not working (progress would be lost); the release shows next launch', async () => {
    let ok = false;
    const { apply, reload } = setup({ canReload: () => ok });
    apply.installed('1.0.2');
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    ok = true;
    expect(await apply.apply('Title')).toBe(true);
  });

  it('stays when a save write fails while saving first, and leaves no note', async () => {
    let ok = true;
    const session = memSession();
    const reload = vi.fn();
    const apply = createContentApply({ session, reload, flush: async () => { ok = false; }, canReload: () => ok });
    apply.installed('1.0.2');
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(session.getItem(NOTE_KEY)).toBeNull();
    expect(apply.pending).toBe('1.0.2');
  });

  it('does not reload without a session store (nothing would stop a second reload)', async () => {
    const { apply, reload } = setup({ session: null });
    apply.installed('1.0.2');
    expect(await apply.apply('Title')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves a note for the next load with the screen to come back to, read once', async () => {
    const { apply, session } = setup();
    apply.installed('1.0.2');
    await apply.apply('Lobby');
    expect(session!.getItem(NOTE_KEY)).toBe('1.0.2');
    const after = createContentApply({ session, reload: vi.fn(), flush: async () => {}, canReload: () => true });
    expect(after.takeNote()).toEqual({ version: '1.0.2', resume: 'Lobby' });
    expect(after.takeNote()).toBeNull();
    expect(session!.getItem(RESUME_KEY)).toBeNull();
  });
});
