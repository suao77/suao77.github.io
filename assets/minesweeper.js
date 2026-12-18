(function () {
  'use strict';
  var board = document.getElementById('msBoard');
  if (!board) return;
  var minesEl = document.getElementById('msMines');
  var timeEl = document.getElementById('msTime');
  var bestEl = document.getElementById('msBest');
  var progressEl = document.getElementById('msProgress');
  var statusEl = document.getElementById('msStatus');
  var restartBtn = document.getElementById('msRestart');
  var flagModeBtn = document.getElementById('msFlagMode');
  var segBtns = Array.prototype.slice.call(document.querySelectorAll('.ms-seg button[data-level]'));

  var LEVELS = {
    beginner: { rows: 9, cols: 9, mines: 10, label: '初级' },
    intermediate: { rows: 16, cols: 16, mines: 40, label: '中级' },
    expert: { rows: 16, cols: 30, mines: 99, label: '高级' }
  };
  var STORE_KEY = 'suao77-minesweeper-best';

  var levelKey = 'beginner';
  var level = LEVELS[levelKey];
  var cells = [];
  var status = 'ready';
  var flagMode = false;
  var flagsUsed = 0;
  var revealedCount = 0;
  var startedAt = 0;
  var elapsed = 0;
  var timerId = null;
  var cellEls = [];
  var longPressTimer = null;
  var suppressClickUntil = 0;

  function loadBest() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' ? obj : {};
    } catch (e) { return {}; }
  }
  function saveBest() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(best)); } catch (e) { /* ignore */ }
  }
  var best = loadBest();

  function padTime(n) { return String(Math.min(999, Math.max(0, Math.floor(n)))).padStart(3, '0'); }
  function formatBest(sec) {
    if (sec == null) return '--';
    return String(sec) + 's';
  }
  function updateStats() {
    if (minesEl) minesEl.textContent = String(Math.max(0, level.mines - flagsUsed));
    if (timeEl) timeEl.textContent = padTime(elapsed);
    if (progressEl) {
      var safe = level.rows * level.cols - level.mines;
      var pct = safe > 0 ? Math.round((revealedCount / safe) * 100) : 0;
      progressEl.textContent = Math.min(100, pct) + '%';
    }
    var b = best[levelKey];
    if (bestEl) bestEl.textContent = formatBest(b);
  }
  function setStatus(text, cls) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = 'ms-status' + (cls ? ' ' + cls : '');
  }
  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }
  function startTimer() {
    if (timerId) return;
    startedAt = Date.now() - elapsed * 1000;
    timerId = setInterval(function () {
      elapsed = (Date.now() - startedAt) / 1000;
      if (timeEl) timeEl.textContent = padTime(elapsed);
    }, 250);
  }

  function newGame() {
    stopTimer();
    status = 'ready';
    elapsed = 0;
    revealedCount = 0;
    flagsUsed = 0;
    cellEls = [];
    cells = [];
    var total = level.rows * level.cols;
    for (var i = 0; i < total; i++) {
      var r = Math.floor(i / level.cols), c = i % level.cols;
      cells.push({ mine: false, revealed: false, flagged: false, adjacent: 0, r: r, c: c });
    }
    board.style.setProperty('--cols', String(level.cols));
    board.style.gridTemplateColumns = 'repeat(' + level.cols + ', minmax(0, 1fr))';
    board.setAttribute('aria-label', level.label + '扫雷棋盘，' + level.rows + ' 行 ' + level.cols + ' 列');
    var html = '';
    for (var j = 0; j < total; j++) {
      html += '<button type="button" class="ms-cell" data-i="' + j + '" role="gridcell" aria-label="第 ' + (Math.floor(j / level.cols) + 1) + ' 行第 ' + (j % level.cols + 1) + ' 列"></button>';
    }
    board.innerHTML = html;
    cellEls = Array.prototype.slice.call(board.children);
    setStatus('左键翻开，右键 / 长按插旗。');
    updateStats();
  }

  function neighbors(i) {
    var c = cells[i], out = [];
    for (var dr = -1; dr <= 1; dr++) {
      for (var dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        var r = c.r + dr, col = c.c + dc;
        if (r >= 0 && r < level.rows && col >= 0 && col < level.cols) out.push(r * level.cols + col);
      }
    }
    return out;
  }

  function placeMines(safeIndex) {
    var safe = {};
    safe[safeIndex] = true;
    neighbors(safeIndex).forEach(function (n) { safe[n] = true; });
    var total = level.rows * level.cols;
    var pool = [];
    for (var i = 0; i < total; i++) if (!safe[i]) pool.push(i);
    for (var k = pool.length - 1; k > 0; k--) {
      var j = Math.floor(Math.random() * (k + 1));
      var tmp = pool[k]; pool[k] = pool[j]; pool[j] = tmp;
    }
    var need = Math.min(level.mines, pool.length);
    for (var m = 0; m < need; m++) cells[pool[m]].mine = true;
    for (var n = 0; n < total; n++) {
      cells[n].adjacent = neighbors(n).filter(function (x) { return cells[x].mine; }).length;
    }
  }

  function iconHtml(id) {
    return '<svg class="cell-icon" aria-hidden="true"><use href="assets/icons.svg#' + id + '"></use></svg>';
  }
  function paint(i) {
    var cell = cells[i], el = cellEls[i];
    if (!el) return;
    var cls = 'ms-cell';
    var inner = '';
    var label = '第 ' + (cell.r + 1) + ' 行第 ' + (cell.c + 1) + ' 列';
    if (cell.revealed) {
      cls += ' revealed';
      if (cell.mine) {
        cls += ' mine' + (cell.exploded ? ' exploded' : '');
        inner = iconHtml('i-mine');
        label += '，地雷';
      } else if (cell.adjacent > 0) {
        cls += ' n' + cell.adjacent;
        inner = String(cell.adjacent);
        label += '，周围 ' + cell.adjacent + ' 颗雷';
      } else {
        label += '，空白';
      }
      if (status === 'playing' && !cell.mine && cell.adjacent > 0) cls += ' chordable';
    } else if (cell.flagged) {
      cls += ' flag';
      inner = iconHtml('i-flag');
      label += '，已插旗';
      if (status === 'won' && cell.mine) cls += ' mine';
    }
    if (status === 'lost' && cell.flagged && !cell.mine && !cell.revealed) {
      cls += ' wrong';
      inner = iconHtml('i-close');
      label += '，错误的旗';
    }
    el.className = cls;
    el.innerHTML = inner;
    el.setAttribute('aria-label', label);
  }
  function repaintAll() { for (var i = 0; i < cells.length; i++) paint(i); }

  function revealCell(start) {
    var stack = [start];
    while (stack.length) {
      var i = stack.pop();
      var cell = cells[i];
      if (cell.revealed || cell.flagged) continue;
      cell.revealed = true;
      revealedCount++;
      if (!cell.mine && cell.adjacent === 0) {
        neighbors(i).forEach(function (n) {
          if (!cells[n].revealed && !cells[n].flagged) stack.push(n);
        });
      }
    }
  }

  function checkWin() {
    var safe = level.rows * level.cols - level.mines;
    if (revealedCount >= safe) {
      status = 'won';
      stopTimer();
      cells.forEach(function (c) {
        if (c.mine && !c.flagged) { c.flagged = true; flagsUsed++; }
      });
      elapsed = Math.round((Date.now() - startedAt) / 1000);
      var prev = best[levelKey];
      if (prev == null || elapsed < prev) {
        best[levelKey] = elapsed;
        saveBest();
      }
      repaintAll();
      updateStats();
      setStatus('扫雷完成！用时 ' + elapsed + ' 秒。', 'win');
      return true;
    }
    return false;
  }

  function lose(hitIndex) {
    status = 'lost';
    stopTimer();
    cells[hitIndex].exploded = true;
    cells.forEach(function (c) { if (c.mine) c.revealed = true; });
    elapsed = Math.round((Date.now() - startedAt) / 1000);
    repaintAll();
    updateStats();
    setStatus('踩雷了。按「重开」再来一局。', 'lose');
  }

  function revealAt(i) {
    if (status === 'won' || status === 'lost') return;
    var cell = cells[i];
    if (!cell) return;
    if (cell.flagged) return;
    if (cell.revealed) {
      if (cell.adjacent > 0) chord(i);
      return;
    }
    if (status === 'ready') {
      placeMines(i);
      status = 'playing';
      startTimer();
      setStatus('小心一点，别踩到雷。');
    }
    if (cell.mine) {
      lose(i);
      return;
    }
    revealCell(i);
    repaintAll();
    updateStats();
    checkWin();
  }

  function chord(i) {
    var cell = cells[i];
    var ns = neighbors(i);
    var flags = ns.filter(function (n) { return cells[n].flagged; }).length;
    if (flags !== cell.adjacent) return;
    var hidden = ns.filter(function (n) { return !cells[n].revealed && !cells[n].flagged; });
    if (!hidden.length) return;
    for (var k = 0; k < hidden.length; k++) {
      var n = hidden[k];
      if (cells[n].mine) { lose(n); return; }
      revealCell(n);
    }
    repaintAll();
    updateStats();
    checkWin();
  }

  function toggleFlag(i) {
    if (status === 'won' || status === 'lost') return;
    var cell = cells[i];
    if (!cell || cell.revealed) return;
    if (!cell.flagged && flagsUsed >= level.mines) return;
    cell.flagged = !cell.flagged;
    flagsUsed += cell.flagged ? 1 : -1;
    paint(i);
    updateStats();
    if (status === 'ready') setStatus('已插旗。第一次翻开之后开始计时。');
  }

  board.addEventListener('click', function (ev) {
    var el = ev.target.closest('.ms-cell');
    if (!el) return;
    if (Date.now() < suppressClickUntil) return;
    var i = Number(el.getAttribute('data-i'));
    if (flagMode) toggleFlag(i);
    else revealAt(i);
  });
  board.addEventListener('contextmenu', function (ev) {
    var el = ev.target.closest('.ms-cell');
    if (!el) return;
    ev.preventDefault();
    toggleFlag(Number(el.getAttribute('data-i')));
  });
  board.addEventListener('pointerdown', function (ev) {
    if (ev.pointerType === 'mouse' || ev.button !== 0) return;
    var el = ev.target.closest('.ms-cell');
    if (!el) return;
    var i = Number(el.getAttribute('data-i'));
    var sx = ev.clientX, sy = ev.clientY;
    clearTimeout(longPressTimer);
    longPressTimer = setTimeout(function () {
      longPressTimer = null;
      suppressClickUntil = Date.now() + 700;
      toggleFlag(i);
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* ignore */ } }
    }, 420);
    var cancel = function (e) {
      if (e && e.clientX != null && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) {
        clearTimeout(longPressTimer); longPressTimer = null;
      } else if (!e || e.type === 'pointercancel' || e.type === 'pointerup') {
        clearTimeout(longPressTimer); longPressTimer = null;
      }
    };
    el.addEventListener('pointermove', cancel, { passive: true });
    el.addEventListener('pointerup', cancel, { passive: true });
    el.addEventListener('pointercancel', cancel, { passive: true });
    el.addEventListener('pointerleave', cancel, { passive: true });
  });

  if (segBtns.length) {
    segBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-level');
        if (!LEVELS[key]) return;
        levelKey = key;
        level = LEVELS[key];
        segBtns.forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        newGame();
      });
    });
  }
  if (restartBtn) restartBtn.addEventListener('click', newGame);
  if (flagModeBtn) {
    flagModeBtn.setAttribute('aria-pressed', 'false');
    flagModeBtn.addEventListener('click', function () {
      flagMode = !flagMode;
      flagModeBtn.classList.toggle('active', flagMode);
      flagModeBtn.setAttribute('aria-pressed', flagMode ? 'true' : 'false');
      setStatus(flagMode ? '插旗模式：点格子插旗 / 取消旗。' : '左键翻开，右键 / 长按插旗。');
    });
  }

  newGame();
})();
