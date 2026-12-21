/* Letter Sudoku – game screen, controls and saved progress. */
(function () {
  'use strict';

  const G = window.SudokuGen;
  const L = G.LETTERS;
  const MAX_MISTAKES = 3;
  const STORE_KEY = 'letter-sudoku-v1';

  // ---------- Saved data ----------
  // level: the level the next new game uses; completed / best: per level.
  const saved = load();
  if (Object.keys(saved).length && !saved.version) migrateFromV1(saved);
  const store = Object.assign(
    { level: 1, completed: {}, best: {}, welcomed: false, game: null },
    saved,
    { version: 2 }
  );

  // Version 1 had 6 levels per difficulty (30 levels). Version 2 has 10 per
  // difficulty, so move saved progress to the same spot in the same difficulty:
  // e.g. old level 9 (Easy #3) becomes new level 13 (Easy #3).
  function migrateFromV1(data) {
    const move = l => {
      const n = Number(l) - 1;
      return Math.floor(n / 6) * G.LEVELS_PER_TIER + (n % 6) + 1;
    };
    const remap = obj => Object.fromEntries(Object.entries(obj || {}).map(([l, v]) => [move(l), v]));
    data.level = move(data.level || 1);
    data.completed = remap(data.completed);
    data.best = remap(data.best);
    if (data.game) data.game.level = move(data.game.level);
  }

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; }
    catch (e) { return {}; }
  }
  function save() {
    store.game = game;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* ignore */ }
  }

  // ---------- Game state ----------
  // game = { level, tier, puzzle[81], solution[81], board[81], notes[81] (bitmask),
  //          hinted[81], mistakes, elapsed (s), hints, history[], status }
  let game = store.game;
  let selected = -1;
  let notesMode = false;
  let paused = false;

  const $ = id => document.getElementById(id);
  const boardEl = $('board');
  const padEl = $('pad');
  const cells = [];
  const padBtns = [];

  // ---------- Build board and pad ----------
  for (let i = 0; i < 81; i++) {
    const el = document.createElement('div');
    el.className = `cell row-${G.ROW_OF[i]} col-${G.COL_OF[i]}`;
    el.setAttribute('role', 'gridcell');
    el.addEventListener('pointerdown', () => select(i));
    boardEl.appendChild(el);
    cells.push(el);
  }
  for (let d = 1; d <= 9; d++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pad-btn';
    b.innerHTML = `<span>${L[d - 1]}</span><span class="count"></span>`;
    b.addEventListener('click', () => input(d));
    padEl.appendChild(b);
    padBtns.push(b);
  }

  // ---------- Starting / ending games ----------
  // ---------- Making puzzles ----------
  // Hard puzzles can take a few seconds to build, so they are made in a
  // background worker, and the next level's puzzle is prepared while you play.
  let worker = null;
  let jobs = 0;
  const waiting = new Map();
  try {
    if (/^https?:$/.test(location.protocol)) {
      worker = new Worker('js/worker.js');
      worker.onmessage = e => {
        const done = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (done) done.resolve(e.data.puzzle);
      };
      worker.onerror = () => {
        // Worker unavailable: finish waiting jobs here instead.
        worker = null;
        for (const [id, job] of waiting) { waiting.delete(id); job.resolve(G.generatePuzzle(job.level)); }
      };
    }
  } catch (e) { worker = null; }

  function makePuzzle(level) {
    return new Promise(resolve => {
      if (worker) {
        const id = ++jobs;
        waiting.set(id, { level, resolve });
        worker.postMessage({ id, level });
      } else {
        setTimeout(() => resolve(G.generatePuzzle(level)), 40); // let the message paint first
      }
    });
  }

  // Next-level puzzle made in advance: { level, version, puzzle } in store.next.
  let nextJob = null;
  function prepareNext() {
    if (!game || !worker) return;
    const level = Math.min(G.MAX_LEVEL, game.level + 1);
    const ready = store.next && store.next.version === G.VERSION && store.next.level === level;
    if (ready || (nextJob && nextJob.level === level)) return;
    const job = { level, promise: makePuzzle(level) };
    nextJob = job;
    job.promise.then(p => {
      if (nextJob === job) nextJob = null;
      store.next = { level, version: G.VERSION, puzzle: p };
      save();
    });
  }

  function takePuzzle(level) {
    if (store.next && store.next.version === G.VERSION && store.next.level === level) {
      const p = store.next.puzzle;
      store.next = null;
      return Promise.resolve(p);
    }
    if (nextJob && nextJob.level === level) {
      const job = nextJob;
      nextJob = null;
      return job.promise.then(p => { store.next = null; return p; });
    }
    return makePuzzle(level);
  }

  // ---------- Starting / ending games ----------
  let loading = 0; // ticket of the puzzle being waited for (0 = none)
  let tickets = 0;

  function startNewGame(level) {
    level = G.clampLevel(level);
    store.level = level;
    const ticket = ++tickets;
    loading = ticket;
    $('board-overlay-text').textContent = 'Creating puzzle…';
    $('btn-resume').classList.add('hidden');
    $('board-overlay').classList.remove('hidden');
    showScreen('game');
    takePuzzle(level).then(p => {
      if (loading !== ticket) return; // a newer request replaced this one
      loading = 0;
      game = {
        level: p.level,
        tier: p.tier,
        puzzle: p.puzzle,
        solution: p.solution,
        board: p.puzzle.slice(),
        notes: new Array(81).fill(0),
        hinted: new Array(81).fill(false),
        mistakes: 0,
        elapsed: 0,
        hints: 0,
        history: [],
        status: 'playing',
      };
      selected = -1;
      paused = false;
      boardEl.classList.remove('won');
      $('board-overlay').classList.add('hidden');
      save();
      render();
      prepareNext();
    });
  }

  function restartPuzzle() {
    Object.assign(game, {
      board: game.puzzle.slice(),
      notes: new Array(81).fill(0),
      hinted: new Array(81).fill(false),
      mistakes: 0, elapsed: 0, hints: 0, history: [], status: 'playing',
    });
    selected = -1;
    save();
    render();
  }

  function checkWin() {
    if (!game.board.every((v, i) => v === game.solution[i])) return;
    game.status = 'won';
    const lvl = game.level;
    store.completed[lvl] = true;
    if (!store.best[lvl] || game.elapsed < store.best[lvl]) store.best[lvl] = game.elapsed;
    store.level = Math.min(G.MAX_LEVEL, lvl + 1);
    selected = -1;
    save();
    render();
    boardEl.classList.add('won');

    const isLast = lvl >= G.MAX_LEVEL;
    setTimeout(() => showModal({
      title: isLast ? '🏆 You beat the final level!' : '🎉 Level complete!',
      body: `Level ${lvl} · ${game.tier}` + statsHtml(),
      buttons: isLast
        ? [{ label: `Play level ${G.MAX_LEVEL} again`, primary: true, action: () => startNewGame(G.MAX_LEVEL) },
           { label: 'Choose a level', action: () => showScreen('levels') }]
        : [{ label: `Next: Level ${lvl + 1}`, primary: true, action: () => startNewGame(lvl + 1) },
           { label: 'Choose a level', action: () => showScreen('levels') }],
    }), 650);
  }

  function gameOver() {
    game.status = 'lost';
    save();
    render();
    showModal({
      title: 'Game over',
      body: `You made ${MAX_MISTAKES} mistakes on level ${game.level}.`,
      buttons: [
        { label: 'Try this puzzle again', primary: true, action: restartPuzzle },
        { label: 'New puzzle, same level', action: () => startNewGame(game.level) },
        { label: 'Choose a level', action: () => showScreen('levels') },
      ],
    });
  }

  function statsHtml() {
    return `<div class="stats">
      <div><b>${fmtTime(game.elapsed)}</b>Time</div>
      <div><b>${game.mistakes}</b>Mistakes</div>
      <div><b>${game.hints}</b>Hints</div>
    </div>`;
  }

  // ---------- Player actions ----------
  function playable() {
    return game && game.status === 'playing' && !paused && !loading;
  }

  function select(i) {
    if (!playable()) return;
    selected = i;
    render();
  }

  function pushHistory() {
    game.history.push({ board: game.board.slice(), notes: game.notes.slice(), hinted: game.hinted.slice() });
    if (game.history.length > 200) game.history.shift();
  }

  // A cell can be changed unless it is a clue or already holds the right letter.
  function editable(i) {
    return game.puzzle[i] === 0 && game.board[i] !== game.solution[i];
  }

  function input(d) {
    if (!playable() || selected < 0) return;
    const i = selected;
    if (!editable(i)) return;

    if (notesMode) {
      if (game.board[i]) return;
      pushHistory();
      game.notes[i] ^= 1 << (d - 1);
      save();
      render();
      return;
    }

    if (game.board[i] === d) return;
    pushHistory();
    game.board[i] = d;
    game.notes[i] = 0;

    if (d !== game.solution[i]) {
      game.mistakes++;
      flash(i, 'shake');
      save();
      render();
      if (game.mistakes >= MAX_MISTAKES) gameOver();
      return;
    }

    clearPeerNotes(i, d);
    flash(i, 'pop');
    save();
    render();
    checkWin();
  }

  function clearPeerNotes(i, d) {
    const bit = 1 << (d - 1);
    for (const p of G.PEERS[i]) game.notes[p] &= ~bit;
  }

  function erase() {
    if (!playable() || selected < 0 || !editable(selected)) return;
    const i = selected;
    if (!game.board[i] && !game.notes[i]) return;
    pushHistory();
    game.board[i] = 0;
    game.notes[i] = 0;
    save();
    render();
  }

  function undo() {
    if (!playable() || !game.history.length) return;
    const h = game.history.pop();
    game.board = h.board;
    game.notes = h.notes;
    game.hinted = h.hinted;
    save();
    render();
  }

  function hint() {
    if (!playable()) return;
    let i = selected;
    if (i < 0 || !editable(i)) {
      const open = [];
      for (let k = 0; k < 81; k++) if (editable(k)) open.push(k);
      if (!open.length) return;
      i = open[Math.floor(Math.random() * open.length)];
    }
    pushHistory();
    const d = game.solution[i];
    game.board[i] = d;
    game.notes[i] = 0;
    game.hinted[i] = true;
    game.hints++;
    clearPeerNotes(i, d);
    selected = i;
    flash(i, 'pop');
    save();
    render();
    checkWin();
  }

  function toggleNotes() {
    notesMode = !notesMode;
    render();
  }

  function setPaused(p) {
    if (!game || game.status !== 'playing' || loading) return;
    paused = p;
    $('board-overlay-text').textContent = 'Paused';
    $('btn-resume').classList.remove('hidden');
    $('board-overlay').classList.toggle('hidden', !paused);
    render();
  }

  function flash(i, cls) {
    const el = cells[i];
    el.classList.remove('pop', 'shake');
    void el.offsetWidth; // restart animation
    el.classList.add(cls);
  }

  // ---------- Rendering ----------
  function render() {
    if (!game) return;
    $('st-level').textContent = game.level;
    $('st-tier').textContent = game.tier;
    $('st-mistakes').textContent = `${game.mistakes}/${MAX_MISTAKES}`;
    $('st-mistakes').classList.toggle('bad', game.mistakes > 0);
    $('st-time').textContent = fmtTime(game.elapsed);
    $('btn-pause').textContent = paused ? '▶' : '⏸';
    $('notes-badge').textContent = notesMode ? 'ON' : 'OFF';
    $('btn-notes').classList.toggle('active', notesMode);
    padEl.classList.toggle('notes-mode', notesMode);

    const selVal = selected >= 0 ? game.board[selected] : 0;
    for (let i = 0; i < 81; i++) {
      const el = cells[i];
      const v = game.board[i];
      const related = selected >= 0 && i !== selected && (
        G.ROW_OF[i] === G.ROW_OF[selected] ||
        G.COL_OF[i] === G.COL_OF[selected] ||
        G.BOX_OF[i] === G.BOX_OF[selected]);

      el.classList.toggle('selected', i === selected);
      el.classList.toggle('related', related);
      el.classList.toggle('same', !!selVal && v === selVal && i !== selected);
      el.classList.toggle('given', game.puzzle[i] !== 0);
      el.classList.toggle('wrong', v !== 0 && v !== game.solution[i]);
      el.classList.toggle('hinted', !!game.hinted[i]);

      if (v) {
        el.textContent = L[v - 1];
      } else if (game.notes[i]) {
        let html = '<div class="notes">';
        for (let d = 1; d <= 9; d++) {
          const on = game.notes[i] & (1 << (d - 1));
          html += `<span class="${on && d === selVal ? 'match' : ''}">${on ? L[d - 1] : ''}</span>`;
        }
        el.innerHTML = html + '</div>';
      } else {
        el.textContent = '';
      }
    }

    // Letters left to place (only correct placements count).
    for (let d = 1; d <= 9; d++) {
      let placed = 0;
      for (let i = 0; i < 81; i++) if (game.board[i] === d && game.solution[i] === d) placed++;
      const left = 9 - placed;
      padBtns[d - 1].querySelector('.count').textContent = left;
      padBtns[d - 1].classList.toggle('done', left === 0);
    }
  }

  function fmtTime(s) {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  // ---------- Level screen ----------
  const TIER_NOTES = {
    Beginner: 'Solve with singles: the only letter that fits a cell, or the only cell for a letter.',
    Easy: 'Still singles, with fewer letters given.',
    Medium: 'Needs locked candidates: a letter confined to one row or column of a box.',
    Hard: 'Needs pairs and triples of letters that lock up the same cells.',
    Expert: 'Levels 41–45 need X-wings and swordfish; 46–50 need chains or trial and error.',
  };
  function renderLevels() {
    const list = $('levels-list');
    list.innerHTML = '';
    const current = game && game.status === 'playing' ? game.level : store.level;
    for (const t of G.TIERS) {
      const sec = document.createElement('div');
      sec.className = 'tier';
      const done = Object.keys(store.completed).filter(l => l >= t.from && l <= t.to).length;
      sec.innerHTML = `<h3 class="tier-title">${t.name} <small>${done}/${t.to - t.from + 1} done</small></h3>`;
      sec.innerHTML += `<p class="tier-note">${TIER_NOTES[t.name] || ''}</p>`;
      const grid = document.createElement('div');
      grid.className = 'level-grid';
      for (let lvl = t.from; lvl <= t.to; lvl++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'level-btn';
        if (store.completed[lvl]) b.classList.add('completed');
        if (lvl === current) b.classList.add('current');
        b.innerHTML = `${lvl}<small>${store.best[lvl] ? fmtTime(store.best[lvl]) : G.levelConfig(lvl).clues + ' clues'}</small>`;
        b.addEventListener('click', () => chooseLevel(lvl));
        grid.appendChild(b);
      }
      sec.appendChild(grid);
      list.appendChild(sec);
    }
  }

  function chooseLevel(lvl) {
    const inProgress = game && game.status === 'playing' && game.board.some((v, i) => v && !game.puzzle[i]);
    if (inProgress && lvl === game.level) { showScreen('game'); return; }
    if (inProgress) {
      showModal({
        title: `Start level ${lvl}?`,
        body: `Your current puzzle (level ${game.level}) will be lost.`,
        buttons: [
          { label: `Start level ${lvl}`, primary: true, action: () => startNewGame(lvl) },
          { label: 'Cancel', action: () => {} },
        ],
      });
    } else {
      startNewGame(lvl);
    }
  }

  function showScreen(name) {
    $('screen-game').classList.toggle('hidden', name !== 'game');
    $('screen-levels').classList.toggle('hidden', name !== 'levels');
    $('btn-back').classList.toggle('hidden', !game);
    if (name === 'levels') renderLevels();
  }

  // ---------- Modal ----------
  function showModal({ title, body, buttons }) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = body;
    const wrap = $('modal-buttons');
    wrap.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = b.primary ? 'primary' : 'secondary';
      el.textContent = b.label;
      el.addEventListener('click', () => { hideModal(); b.action(); });
      wrap.appendChild(el);
    }
    $('modal').classList.remove('hidden');
  }
  function hideModal() { $('modal').classList.add('hidden'); }

  function showWelcome() {
    const choices = G.TIERS.map(t =>
      `<button type="button" data-level="${t.from}">${t.name}<small>Level ${t.from}</small></button>`).join('');
    showModal({
      title: 'Welcome to Letter Sudoku',
      body: `Fill the grid so every row, column and 3×3 box contains the letters
        <b style="white-space:nowrap">${L.join(' ')}</b> exactly once.<br><br>
        New to Sudoku? Start at level 1. Experienced? Pick where to start:
        <div class="start-choices">${choices}
          <button type="button" data-pick="1">Pick a level…<small>1 to ${G.MAX_LEVEL}</small></button></div>`,
      buttons: [{ label: 'Start at level 1', primary: true, action: () => startNewGame(1) }],
    });
    $('modal-body').querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => {
      hideModal();
      startNewGame(Number(b.dataset.level));
    }));
    $('modal-body').querySelector('[data-pick]').addEventListener('click', () => {
      hideModal();
      showScreen('levels');
    });
    store.welcomed = true;
    save();
  }

  // ---------- Wiring ----------
  $('btn-undo').addEventListener('click', undo);
  $('btn-erase').addEventListener('click', erase);
  $('btn-notes').addEventListener('click', toggleNotes);
  $('btn-hint').addEventListener('click', hint);
  $('btn-pause').addEventListener('click', () => setPaused(!paused));
  $('btn-resume').addEventListener('click', () => setPaused(false));
  $('btn-levels').addEventListener('click', () => showScreen('levels'));
  $('btn-back').addEventListener('click', () => showScreen('game'));
  $('btn-new').addEventListener('click', () => {
    if (!game || game.status !== 'playing') { startNewGame(store.level); return; }
    showModal({
      title: 'New puzzle?',
      body: `Start a fresh level ${game.level} puzzle. Your current progress will be lost.`,
      buttons: [
        { label: `New level ${game.level} puzzle`, primary: true, action: () => startNewGame(game.level) },
        { label: 'Choose a different level', action: () => showScreen('levels') },
        { label: 'Cancel', action: () => {} },
      ],
    });
  });

  document.addEventListener('keydown', e => {
    if (!$('modal').classList.contains('hidden')) return;
    if ($('screen-game').classList.contains('hidden')) return;
    if (e.metaKey || e.altKey) return;
    const k = e.key;
    if ((e.ctrlKey && k.toLowerCase() === 'z')) { e.preventDefault(); undo(); return; }
    if (e.ctrlKey) return;

    const letter = L.indexOf(k.toUpperCase());
    if (letter >= 0 && k.length === 1) { input(letter + 1); return; }
    if (/^[1-9]$/.test(k)) { input(Number(k)); return; }
    if (k === 'Backspace' || k === 'Delete') { e.preventDefault(); erase(); return; }
    if (k === 'n' || k === 'N') { toggleNotes(); return; }
    if (k === ' ') { e.preventDefault(); setPaused(!paused); return; }

    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
    if (k in moves && playable()) {
      e.preventDefault();
      if (selected < 0) { select(40); return; }
      const r = G.ROW_OF[selected], c = G.COL_OF[selected];
      const nr = (r + (k === 'ArrowUp' ? 8 : k === 'ArrowDown' ? 1 : 0)) % 9;
      const nc = (c + (k === 'ArrowLeft' ? 8 : k === 'ArrowRight' ? 1 : 0)) % 9;
      select(nr * 9 + nc);
    }
  });

  // Timer: counts only while the puzzle is visible and being played.
  setInterval(() => {
    if (!playable() || document.hidden) return;
    if ($('screen-game').classList.contains('hidden')) return;
    if (!$('modal').classList.contains('hidden')) return;
    game.elapsed++;
    $('st-time').textContent = fmtTime(game.elapsed);
    if (game.elapsed % 5 === 0) save();
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (document.hidden && game) save(); });

  // ---------- Boot ----------
  if (game && game.status === 'playing') {
    showScreen('game');
    render();
    prepareNext();
  } else if (!store.welcomed) {
    showScreen('game');
    showWelcome();
  } else {
    startNewGame(store.level);
  }
})();
