'use strict';
// Keep the original chapter engines. Both sets of controls dispatch through this adapter.
(() => {
  const n = Number(document.currentScript.dataset.chapter);
  const { pool, data, routes } = window.__mirrorPool;
  const levels = data.levels ?? data;
  const ids = levels.map(row => row.id);
  const layer = n === 3, gates = [7, 8, 10, 11].includes(n), bridge = n === 12, optics = n === 17;
  const embedded = !!window.frameElement;
  const demoButton = document.querySelector('#btnPlaySolution, #demo, #playBtn');
  let source = 'manual', timer = null, listener = null, acting = false;
  const boardGroup = document.querySelector('.boards-container');
  let fittedLevel;
  function fitBoards() {
    if (!boardGroup) return;
    for (const grid of boardGroup.querySelectorAll('.grid')) {
      // Scale the canvas and tiles together, without changing the legacy pixel coordinates.
      const container = grid.closest('.grid-container') ?? grid;
      const card = container.closest('.board-card');
      const available = boardGroup.clientWidth - (card ? 26 : 0);
      if (available > 0 && grid.offsetWidth) container.style.zoom = String(Math.min(1, (available - 2) / grid.offsetWidth));
    }
  }

  function snapshot() {
    if (optics) return getOpticsChapterState();
    const i = layer ? currentIndex : gates || bridge ? game.index : n === 9 ? curIdx : currentLevelIndex;
    const steps = layer ? game.history.length : gates ? game.inputs.length : bridge ? game.count : history.length - 1;
    const done = layer ? game.complete : gates ? game.won : bridge ? game.done :
      n === 6 || n === 9 ? isSolved(config, state) : solved(config, state);
    return { pool, levelIndex: i, levelId: ids[i], steps, solved: Boolean(done),
      attemptSource: source, replaying: timer !== null };
  }
  function solution() {
    if (optics) return getReferenceSolution();
    const row = levels[snapshot().levelIndex];
    const path = row.solution ?? routes?.[row.id];
    if (layer && Array.isArray(path) && path.length && path.every(k => /^(?:[UDLR]|E:[A-Z]+)$/.test(k))) return path;
    return typeof path === 'string' && /^[UDLR]+$/.test(path) ? path : null;
  }
  function notify(cause = 'sync') {
    const s = snapshot();
    if (s.levelId !== fittedLevel) { fittedLevel = s.levelId; fitBoards(); }
    if (demoButton && !optics) {
      demoButton.hidden = embedded || !solution();
      if (!demoButton.hidden) demoButton.textContent = s.replaying ? '停止演示' : '参考演示';
    }
    listener?.(s, cause);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    if (optics) stopReplay();
  }
  function start(i, attempt) {
    if (!Number.isInteger(i) || !ids[i]) throw Error('无此关卡');
    stop();
    source = attempt;
    if (layer || gates || bridge) selectLevel(i);
    else loadLevel(i);
  }
  function load(i) {
    start(i, 'manual');
    notify('select');
  }
  function play() {
    if (optics) { playSolution(); return; }
    if (timer !== null) { stop(); return; }
    const path = solution();
    if (!path) return;
    const i = snapshot().levelIndex;
    start(i, 'replay');
    let pos = 0;
    const handle = timer = setInterval(() => {
      if (handle !== timer) return;
      if (snapshot().levelIndex !== i) { stop(); notify(); return; }
      const before = snapshot().steps;
      action(path[pos++], true);
      const after = snapshot();
      if (after.steps <= before || pos >= path.length || after.solved) { stop(); notify(); }
    }, 280);
  }
  function action(key, automatic = false) {
    const before = snapshot();
    if (before.replaying && !automatic && !['reset','play','stop'].includes(key)) return;
    // Optics also reports animation ticks. Coalesce its synchronous render event with the command.
    acting = true;
    try {
      if (key === 'stop') stop();
      else if (key === 'reset') start(before.levelIndex, 'manual');
      else if (key === 'play') play();
      else if (key === 'undo') {
        if (!before.steps) return;
        if (layer || gates) { game.undo(); render(); }
        else if (bridge) game.undo();
        else undo();
      } else if (layer && key === 'E') useLift();
      else if (!before.solved && (['U','D','L','R'].includes(key) || (layer && /^E:[A-Z]+$/.test(key)))) {
        if (optics) handleMove(key);
        else if (layer) act(key);
        else if (gates) {
          const replay = source === 'replay';
          if (n === 7 || n === 8) game.mode = replay ? 'demo' : 'play';
          else game.demo = replay;
          game.move(key, replay);
          render();
        } else if (bridge) game.move(key);
        else doMove(key);
      } else return;
    } finally { acting = false; }
    notify(key);
  }
  function changePool(next) {
    if (next === pool || !['primary','secondary'].includes(next)) return;
    stop();
    if (embedded && listener) {
      window.dispatchEvent(new CustomEvent('mirror-pool', { detail: next }));
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('pool', next);
    url.hash = '';
    location.assign(url.href);
  }

  // Read the requested level before the chapter's pool initializer rewrites the URL.
  const linkedIndex = () => {
    const id = location.hash.slice(1).toLowerCase();
    return id ? ids.findIndex(key => key.toLowerCase() === id) : -1;
  };
  const initial = linkedIndex();
  if (!bridge && typeof window.switchPool === 'function') window.switchPool(pool);
  if (initial >= 0 && initial !== snapshot().levelIndex) start(initial, 'manual');
  // Only one pool is downloaded. Legacy in-place switches would reuse the same data.
  window.switchPool = changePool;
  for (const el of document.querySelectorAll('#btnPoolPrimary,#btnPoolSecondary')) el.hidden = embedded;
  for (const el of document.querySelectorAll('#demo-step,#btnStep,#btnSpeed,button[onclick^="setSpeed"]')) el.hidden = true;
  const style = document.createElement('style');
  style.textContent = `button[hidden],.controls-bar div:has(>button[onclick^="setSpeed"]){display:none!important}
    .boards-container .grid{width:max-content}
    @media(max-width:680px){.main-stage{padding:12px 8px}.boards-container{gap:14px}.board-title{margin-bottom:5px}}`;
  document.head.append(style);
  if (boardGroup) {
    new ResizeObserver(fitBoards).observe(boardGroup);
    let sx = 0, sy = 0, swiping = false;
    boardGroup.style.touchAction = 'none';
    boardGroup.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') return;
      swiping = true; sx = e.clientX; sy = e.clientY;
    });
    boardGroup.addEventListener('pointerup', e => {
      if (!swiping || e.pointerType !== 'touch') return;
      swiping = false;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.3) action(dx > 0 ? 'R' : 'L');
      else if (Math.abs(dy) > Math.abs(dx) * 1.3) action(dy > 0 ? 'D' : 'U');
    });
    boardGroup.addEventListener('pointercancel', () => { swiping = false; });
  }

  const navButtons = '#btnNext,#btnPrev,#btnBannerNext,#next-level,[data-tier],[data-scheme],[data-group],[onclick="nextLevel()"]';
  const commands = new Map([
    ['btnUndo','undo'], ['undo','undo'], ['btnReset','reset'], ['reset','reset'], ['restart','reset'],
    ['btnPlaySolution','play'], ['demo','play'], ['playBtn','play']
  ]);
  function consume(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  window.addEventListener('click', event => {
    const btn = event.target.closest?.('button,[data-lift]');
    if (!btn || btn.disabled) return;
    if (btn.id === 'btnPoolPrimary' || btn.id === 'btnPoolSecondary') {
      consume(event);
      changePool(btn.id === 'btnPoolSecondary' ? 'secondary' : 'primary');
      return;
    }
    const key = commands.get(btn.id) ?? btn.dataset.move ?? btn.dataset.direction ??
      (btn.dataset.lift ? 'E:' + btn.dataset.lift : null);
    if (key) { consume(event); action(key); return; }
    if (btn.dataset.levelId) {
      const i = ids.indexOf(btn.dataset.levelId);
      if (i >= 0) { consume(event); load(i); return; }
    }
    // Let each chapter choose the next level in its own tier or group.
    if (btn.matches(navButtons)) stop();
  }, true);
  // Bubble after the legacy handler. A microtask in the capture phase can run before it.
  window.addEventListener('click', event => {
    if (!event.target.closest?.(navButtons)) return;
    if (!snapshot().steps) source = 'manual';
    notify('select');
  });
  window.addEventListener('change', event => {
    if (event.target.id !== 'level-range') return;
    consume(event);
    load(Number(event.target.value));
  }, true);
  window.addEventListener('hashchange', () => {
    // A chapter can write its own hash during load. Only a different level is navigation.
    const index = linkedIndex();
    if (index >= 0 && index !== snapshot().levelIndex) load(index);
  });
  window.addEventListener('msokoban:optics-state', () => { if (!acting) notify(); });
  const keys = { ArrowUp:'U', ArrowDown:'D', ArrowLeft:'L', ArrowRight:'R', KeyW:'U', KeyS:'D', KeyA:'L', KeyD:'R',
    KeyR:'reset', KeyZ:'undo', Space:'play', BracketLeft:'prev', BracketRight:'next', ...(layer ? { KeyE:'E' } : {}) };
  window.addEventListener('keydown', event => {
    const key = keys[event.code];
    if (!key) return;
    // Reserve native select, text editing, shortcuts and keyboard button activation for the browser.
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing ||
        event.target?.closest?.('input,textarea,select,[contenteditable]') ||
        (event.code === 'Space' && event.target?.closest?.('button,a,summary'))) {
      event.stopImmediatePropagation();
      return;
    }
    consume(event);
    if (event.repeat && key.length > 1) return;
    if (key === 'prev' || key === 'next') load((snapshot().levelIndex + (key === 'prev' ? -1 : 1) + ids.length) % ids.length);
    else action(key);
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden && snapshot().replaying) action('stop'); });
  window.addEventListener('pagehide', stop);
  window.mirrorChapter = { load, action, snapshot, solution, subscribe(fn) {
    listener = fn;
    notify('init');
    return () => { listener = null; stop(); };
  } };
  notify('init');
})();
