// Battle frame-time instrument (tools/perf/README.md). Injected before the game bundle as a
// Playwright init script by battle-perf.cjs; it can also be pasted into a device's DevTools console
// (debug APK -> chrome://inspect) before a battle, then read from window.__perf. Pasted after the
// game started, it finds the game through window.__phaserGame; window.__perf.marks then holds
// 'hooks.installed', or 'hooks.failed' (and a console warning) when no game was found.
//
// What it records, all in window.__perf:
//   frames   every displayed frame's rAF timestamp (its own rAF loop, independent of Phaser)
//   steps    [prestep t, postrender t, frameNo, draw calls] per Phaser step (update + render JS)
//   marks    {n: name, t, d: duration, f: frameNo, ph: phase, a: extra} for every hooked call:
//            Battle.* methods, fx.* effects, the cut-in (cutin.*), scene creates, factory adds, Text.updateText,
//            GameObject.destroy, gl.texImage2D, tweens, delayed calls, and battle state edges
//            (awaiting.on / awaiting.off when the player's turn opens or closes)
//   gl       texture upload / create / delete counts
//   track    [t, scene, depth, type, x, y, alpha, text, inLayer] per rendered frame for visible
//            overlay objects (depth >= 50: popups, the banner band, the wipe), inside Layers too;
//            alpha 0 included, so a popup made invisible is followed from where it was made
//
// ?perfclamp=N in the page URL is the GPU-light mode: the game canvas's backing store is 1/N per
// axis (Phaser still sees its own numbers), so software WebGL is not the bottleneck and rAF pacing
// shows main-thread cost. Same draw calls, N*N fewer pixels.
//
// Nothing here changes the game; it only wraps methods to time them. A method that does not
// exist (renamed or removed) is skipped, so the same instrument measures old and new builds.
(() => {
  const P = window.__perf = {
    frames: [], steps: [], marks: [], counts: {}, times: {}, track: [], cmdSamples: [],
    phase: 'boot', frameNo: 0, recording: true,
    gl: { texImage2D: 0, texImage2DMs: 0, texSubImage2D: 0, deleteTexture: 0, createTexture: 0, draws: 0 },
  };
  const now = () => performance.now();
  const inc = (k, ms) => { P.counts[k] = (P.counts[k] || 0) + 1; if (ms !== undefined) P.times[k] = (P.times[k] || 0) + ms; };
  P.mark = (n, a, d) => { if (P.recording) P.marks.push({ n, t: now(), d, f: P.frameNo, ph: P.phase, a }); };
  /** Empties everything recorded so far (the driver calls it once the lobby is up). */
  P.reset = () => { P.frames = []; P.steps = []; P.marks = []; P.cmdSamples = []; P.track = []; P.counts = {}; P.times = {}; };

  const clamp = Number(new URLSearchParams(location.search).get('perfclamp') || 0);
  if (clamp > 1) {
    const asked = new WeakMap();
    for (const k of ['width', 'height']) {
      const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, k);
      Object.defineProperty(HTMLCanvasElement.prototype, k, {
        configurable: true, enumerable: d.enumerable,
        get() { const a = asked.get(this); return this.id === 'game' && a && a[k] !== undefined ? a[k] : d.get.call(this); },
        set(v) {
          if (this.id === 'game') { const a = asked.get(this) || {}; a[k] = v; asked.set(this, a); d.set.call(this, Math.max(1, Math.round(v / clamp))); }
          else d.set.call(this, v);
        },
      });
    }
    P.clamp = clamp;
  }

  const raf = window.requestAnimationFrame.bind(window);
  const tick = ts => { if (P.recording) P.frames.push(ts); raf(tick); };
  raf(tick);

  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    const ti = C.prototype.texImage2D, ts = C.prototype.texSubImage2D, dt = C.prototype.deleteTexture, ct = C.prototype.createTexture;
    C.prototype.texImage2D = function (...args) {
      const t0 = now(); const r = ti.apply(this, args); const d = now() - t0;
      P.gl.texImage2D++; P.gl.texImage2DMs += d;
      if (P.recording) P.marks.push({ n: 'gl.texImage2D', t: t0, d, f: P.frameNo, ph: P.phase });
      return r;
    };
    for (const dn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const od = C.prototype[dn];
      if (!od) continue;
      C.prototype[dn] = function (...args) { P.gl.draws++; P.drawsThisFrame = (P.drawsThisFrame || 0) + 1; return od.apply(this, args); };
    }
    C.prototype.texSubImage2D = function (...args) { P.gl.texSubImage2D++; return ts.apply(this, args); };
    C.prototype.deleteTexture = function (...args) { P.gl.deleteTexture++; return dt.apply(this, args); };
    C.prototype.createTexture = function (...args) { P.gl.createTexture++; return ct.apply(this, args); };
  }

  // Capture the Phaser.Game: the game sets window.__phaserGame right after making it (src/main.ts),
  // which is there when this is pasted into a console after the game started (F-02). Injected
  // before the game, the Game constructor's first assignment (this.domContainer, unique to Game)
  // gives it too, also in builds older than window.__phaserGame.
  Object.defineProperty(Object.prototype, 'domContainer', {
    configurable: true,
    get() { return undefined; },
    set(v) {
      delete Object.prototype.domContainer;
      Object.defineProperty(this, 'domContainer', { value: v, writable: true, configurable: true, enumerable: true });
      window.__phaserGame = this;
    },
  });

  const wrap = (obj, name, label, opts = {}) => {
    const orig = obj && obj[name];
    if (typeof orig !== 'function' || orig.__wrapped) return;
    const w = function (...args) {
      const t0 = now();
      const a = opts.arg ? safe(() => opts.arg.call(this, args)) : undefined;
      let r;
      try { r = orig.apply(this, args); } finally {
        const d = now() - t0;
        inc(label, d);
        if (!opts.quiet && P.recording) P.marks.push({ n: label, t: t0, d, f: P.frameNo, ph: P.phase, a });
      }
      return r;
    };
    w.__wrapped = true;
    obj[name] = w;
  };
  const safe = fn => { try { return fn(); } catch { return undefined; } };
  P.wrap = wrap;


  let hooked = false;
  const hookGame = () => {
    const g = window.__phaserGame;
    if (g && !P.captured) { P.captured = true; P.mark('game.captured'); }
    if (!g || !g.isBooted || hooked) return false;
    const battle = g.scene.keys.Battle;
    if (!battle || !battle.sys || !battle.sys.add) return false;
    hooked = true;
    P.renderer = { type: g.renderer.type, canvasW: g.canvas.width, canvasH: g.canvas.height, cssW: g.canvas.clientWidth, cssH: g.canvas.clientHeight, dpr: window.devicePixelRatio };
    let t0 = 0;
    g.events.on('prestep', () => { t0 = now(); P.frameNo++; });
    g.events.on('postrender', () => { if (P.recording) P.steps.push([t0, now(), P.frameNo, P.drawsThisFrame || 0]); P.drawsThisFrame = 0; });

    const fac = Object.getPrototypeOf(battle.sys.add);
    for (const k of ['text', 'bitmapText', 'graphics', 'container', 'zone', 'particles', 'image', 'rectangle', 'layer']) {
      const orig = fac[k];
      if (typeof orig !== 'function') continue;
      fac[k] = function (...args) {
        const t = now(); const r = orig.apply(this, args); const d = now() - t;
        inc(`add.${k}`, d);
        if (P.recording) P.marks.push({ n: `add.${k}`, t, d, f: P.frameNo, ph: P.phase });
        return r;
      };
    }
    const tmp = battle.sys.add.text(0, 0, 'x');
    let p = Object.getPrototypeOf(tmp);
    while (p && !Object.prototype.hasOwnProperty.call(p, 'updateText')) p = Object.getPrototypeOf(p);
    wrap(p, 'updateText', 'Text.updateText');
    let q = Object.getPrototypeOf(tmp);
    while (q && !(Object.prototype.hasOwnProperty.call(q, 'destroy') && Object.prototype.hasOwnProperty.call(q, 'setActive'))) q = Object.getPrototypeOf(q);
    if (q) wrap(q, 'destroy', 'GameObject.destroy');
    tmp.destroy();

    const tw = Object.getPrototypeOf(battle.sys.tweens);
    const twAdd = tw.add;
    tw.add = function (cfg) { if (P.recording) P.marks.push({ n: 'tween', t: now(), f: P.frameNo, ph: P.phase }); return twAdd.call(this, cfg); };
    const clk = Object.getPrototypeOf(battle.sys.time);
    const dc = clk.delayedCall;
    clk.delayedCall = function (...a) { if (P.recording) P.marks.push({ n: 'delayedCall', t: now(), f: P.frameNo, ph: P.phase }); return dc.apply(this, a); };

    // Battle scene methods. Missing ones are skipped (wrap checks), so old and new builds both work.
    const bp = Object.getPrototypeOf(battle);
    const actorSide = function () { const s = this.state; const u = s && s.units.find(x => x.uid === s.turnQueue[0]); return u && u.side; };
    for (const m of ['create', 'refresh', 'paintIntents', 'paintOrder', 'paintBoard', 'next', 'finish', 'publish', 'tapSkill', 'tapUnit', 'setAuto', 'openAugment', 'cutin']) wrap(bp, m, `Battle.${m}`);
    wrap(bp, 'play', 'Battle.play', { arg: actorSide });
    // The hit landing; an ultimate's (the cut-in's end) is marked 'ultimate'.
    wrap(bp, 'impact', 'Battle.impact', { arg(args) { return args[3] === true ? 'ultimate' : undefined; } });
    wrap(bp, 'turnBand', 'Battle.turnBand', { arg(args) { return args[0]; } });
    const bcreate = bp.create;
    bp.create = function (...a) {
      const r = bcreate.apply(this, a);
      if (this.fx) {
        const fp = Object.getPrototypeOf(this.fx);
        for (const m of ['popup', 'burst', 'shake', 'banner']) wrap(fp, m, `fx.${m}`, { arg(args) { return m === 'banner' ? args[0] : undefined; } });
      }
      if (this.cutIn) {
        // The ultimate cut-in (CutIn): its start, its end (arg: skipped) and its per-frame face building.
        const cp = Object.getPrototypeOf(this.cutIn);
        wrap(cp, 'play', 'cutin.play');
        wrap(cp, 'end', 'cutin.end', { arg(args) { return args[0] === true ? 'skipped' : 'played'; } });
        wrap(cp, 'update', 'cutin.update', { quiet: true });
      }
      return r;
    };
    for (const k of ['Run', 'Augment', 'Party', 'Lobby', 'Result']) {
      const s = g.scene.keys[k];
      if (s) wrap(Object.getPrototypeOf(s), 'create', `${k}.create`);
    }

    // Battle state edges: the player's turn opening and closing, read once per rendered frame.
    let awaiting = false;
    g.events.on('postrender', () => {
      const b = g.scene.keys.Battle;
      const on = !!(b && b.sys.isActive() && b.awaiting);
      if (on !== awaiting) { awaiting = on; P.mark(on ? 'awaiting.on' : 'awaiting.off'); }
    });

    // Census every 15 frames: Graphics command buffers and object counts of the active scenes,
    // counting only what is drawn (a hidden object, or anything in a hidden container, is skipped).
    P.census = () => {
      const scenes = g.scene.getScenes(true);
      let graphics = 0, cmds = 0, objs = 0, texts = 0;
      const shown = list => { for (const o of list) { if (!o.visible) continue; objs++; if (o.commandBuffer) { graphics++; cmds += o.commandBuffer.length; } if (o.type === 'Text') texts++; if (o.list) shown(o.list); } };
      for (const s of scenes) shown(s.children.list);
      return { scenes: scenes.map(s => s.sys.settings.key).join(','), graphics, cmds, objs, texts };
    };
    let k = 0;
    g.events.on('postrender', () => { if (P.recording && ++k % 15 === 0) P.cmdSamples.push({ t: now(), ph: P.phase, ...P.census() }); });

    // Motion sampler: overlay objects (depth >= 50) that are visible, every rendered frame. An
    // overlay container that holds no text itself (a group of popups) is looked into: its children
    // are sampled at the group's depth and world offset. Layers are looked into too.
    g.events.on('postrender', () => {
      if (!P.recording) return;
      const t = now();
      for (const sc of g.scene.getScenes(true)) {
        const key = sc.sys.settings.key;
        const visit = (list, depth, ox, oy, inLayer) => {
          for (const o of list) {
            if (o.type === 'Layer') { visit(o.list, depth, ox, oy, true); continue; }
            const d = Math.max(o.depth || 0, depth);
            if (d < 50 || !o.visible) continue;
            const text = o.list ? o.list.find(c => c.type === 'Text' || c.type === 'BitmapText') : null;
            if (o.list && !text) { visit(o.list, d, ox + o.x, oy + o.y, inLayer); continue; }
            P.track.push([t, key, d, o.type, Math.round((ox + o.x) * 10) / 10, Math.round((oy + o.y) * 10) / 10, Math.round(o.alpha * 100) / 100, text ? text.text || '' : '', inLayer ? 1 : 0]);
          }
        };
        visit(sc.children.list, 0, 0, 0, false);
      }
    });
    P.mark('hooks.installed');
    return true;
  };
  // F-02: no game after 10 s means nothing below will be recorded; say so instead of leaving a
  // recording of browser callbacks only (analyze.cjs refuses one without steps).
  const began = now();
  const poll = setInterval(() => {
    if (hookGame()) { clearInterval(poll); return; }
    if (!P.hookFailed && now() - began > 10000) {
      P.hookFailed = true;
      P.mark('hooks.failed');
      console.warn('[perf] instrument.js: no Phaser game found after 10 s. Paste it before the game starts, or use a build that sets window.__phaserGame. Steps are not being recorded.');
    }
  }, 5);
})();
