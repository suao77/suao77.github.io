'use strict';
(function () {
  /* Three acts from the original game. Each entry: starting HP, items per shell batch, and [live, blank] per batch. */
  var STAGES = [
    { num: 1, maxHp: 2, itemCount: 0, batches: [[1, 2], [3, 2]] },
    { num: 2, maxHp: 4, itemCount: 2, batches: [[1, 1], [2, 2], [3, 2], [3, 3], [5, 2]] },
    { num: 3, maxHp: 6, itemCount: 4, batches: [[1, 2], [4, 4], [3, 2], [4, 2]] }
  ];
  var ITEMS = {
    'magnifying glass': { name: '放大镜', icon: '🔍', desc: '查看当前弹壳是实弹还是空包' },
    'cigarettes': { name: '香烟', icon: '🚬', desc: '恢复 1 点生命（不超过上限）' },
    'beer': { name: '啤酒', icon: '🍺', desc: '退出当前弹壳并看到它的类型' },
    'handcuffs': { name: '手铐', icon: '⛓️', desc: '让对手跳过一次回合' },
    'handsaw': { name: '手锯', icon: '🪚', desc: '下一发实弹伤害 ×2' },
    'inverter': { name: '逆转器', icon: '🔄', desc: '反转当前弹壳的类型' },
    'burner phone': { name: '一次性手机', icon: '📱', desc: '查看后面某一发弹壳' },
    'expired medicine': { name: '过期药', icon: '💊', desc: '50% 恢复 2 点生命，50% 失去 1 点生命' },
    'adrenaline': { name: '肾上腺素', icon: '💉', desc: '偷取庄家一件道具并立刻使用' }
  };
  var ITEM_KEYS = Object.keys(ITEMS);
  var ITEM_ART = {
    'magnifying glass': 'item_magnifier.webp',
    'cigarettes': 'item_cigarettes.webp',
    'beer': 'item_beer.webp',
    'handcuffs': 'item_handcuffs.webp',
    'handsaw': 'item_handsaw.webp',
    'inverter': 'item_inverter.webp',
    'burner phone': 'item_burner_phone.webp',
    'expired medicine': 'item_expired_medicine.webp',
    'adrenaline': 'item_adrenaline.webp'
  };

  var els = {
    startOverlay: document.getElementById('startOverlay'),
    endOverlay: document.getElementById('endOverlay'),
    roundOverlay: document.getElementById('roundOverlay'),
    startBtn: document.getElementById('startBtn'),
    restartBtn: document.getElementById('restartBtn'),
    endRestartBtn: document.getElementById('endRestartBtn'),
    roundStartBtn: document.getElementById('roundStartBtn'),
    roundKicker: document.getElementById('roundKicker'),
    roundTitle: document.getElementById('roundTitle'),
    introDealerHealth: document.getElementById('introDealerHealth'),
    introPlayerHealth: document.getElementById('introPlayerHealth'),
    introDealerNum: document.getElementById('introDealerNum'),
    introPlayerNum: document.getElementById('introPlayerNum'),
    introShells: document.getElementById('introShells'),
    introAmmo: document.getElementById('introAmmo'),
    introNote: document.getElementById('introNote'),
    endTitle: document.getElementById('endTitle'),
    endText: document.getElementById('endText'),
    endKicker: document.getElementById('endKicker'),
    playerHealth: document.getElementById('playerHealth'),
    dealerHealth: document.getElementById('dealerHealth'),
    dealerItems: document.getElementById('dealerItems'),
    itemBar: document.getElementById('itemBar'),
    shellCounter: document.getElementById('shellCounter'),
    roundLabel: document.getElementById('roundLabel'),
    knowLine: document.getElementById('knowLine'),
    tableMsg: document.getElementById('tableMsg'),
    log: document.getElementById('log'),
    btnSelf: document.getElementById('btnSelf'),
    btnDealer: document.getElementById('btnDealer'),
    gunWrap: document.getElementById('gunWrap'),
    bgm: document.getElementById('bgm'),
    muteBtn: document.getElementById('muteBtn'),
    bloodFlash: document.getElementById('bloodFlash'),
    roundGlyph: document.getElementById('roundGlyph'),
    sceneBg: document.getElementById('sceneBg'),
    hudHp: document.getElementById('hudHp'),
    hudCrt: document.getElementById('hudCrt'),
    roundCrt: document.getElementById('roundCrt')
  };

  var state = null;
  var pendingBatch = null;
  var dealerCtx = null;
  var busy = false;
  var audioCtx = null;

  function sleep(fn, ms) { return setTimeout(fn, ms); }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function makeState() {
    return {
      started: true, over: false, phase: 'idle',
      stageIndex: 0, batchIndex: 0, stageMaxHp: 2,
      playerHp: 0, dealerHp: 0,
      playerItems: [], dealerItems: [],
      shells: [], playerKnown: [], phoneHint: null,
      sawActive: false,
      playerCuffed: false, dealerCuffed: false,
      playerAboutToBreakFree: false, dealerAboutToBreakFree: false,
      playerTurn: true
    };
  }
  function countLive() { return state.shells.filter(function (x) { return !!x; }).length; }
  function addLog(text) {
    var p = document.createElement('p');
    p.textContent = text;
    els.log.insertBefore(p, els.log.firstChild);
    while (els.log.children.length > 30) els.log.removeChild(els.log.lastChild);
  }
  function setMsg(text) {
    els.tableMsg.textContent = text;
    els.tableMsg.classList.remove('flash');
    void els.tableMsg.offsetWidth;
    els.tableMsg.classList.add('flash');
  }
  function animateGun() {
    els.gunWrap.classList.remove('fire');
    void els.gunWrap.offsetWidth;
    els.gunWrap.classList.add('fire');
  }

  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
  }
  function tone(freq, dur, type, gainValue, delay) {
    if (!audioCtx) return;
    var t = audioCtx.currentTime + (delay || 0);
    var o = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gainValue || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noiseBurst(dur, gainValue, lowpass) {
    if (!audioCtx) return;
    var t = audioCtx.currentTime;
    var len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
    var buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    var src = audioCtx.createBufferSource(); src.buffer = buf;
    var g = audioCtx.createGain(); g.gain.value = gainValue;
    var node = src;
    if (lowpass && audioCtx.createBiquadFilter) {
      var f = audioCtx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass;
      src.connect(f); node = f;
    }
    node.connect(g); g.connect(audioCtx.destination);
    src.start(t);
  }
  function sfx(kind) {
    ensureAudio();
    if (!audioCtx) return;
    if (kind === 'shot') {
      tone(170, 0.28, 'sawtooth', 0.5, 0);
      tone(70, 0.38, 'sine', 0.55, 0);
      noiseBurst(0.2, 0.5, 1600);
    } else if (kind === 'blank') {
      tone(900, 0.05, 'square', 0.14, 0);
      noiseBurst(0.035, 0.12, 2400);
    } else if (kind === 'rack') {
      tone(320, 0.045, 'square', 0.13, 0);
      tone(240, 0.05, 'square', 0.13, 0.09);
    } else if (kind === 'item') {
      tone(660, 0.08, 'triangle', 0.14, 0);
      tone(880, 0.12, 'triangle', 0.12, 0.06);
    } else if (kind === 'win') {
      tone(523, 0.18, 'triangle', 0.2, 0);
      tone(659, 0.18, 'triangle', 0.2, 0.14);
      tone(784, 0.35, 'triangle', 0.22, 0.28);
    } else if (kind === 'lose') {
      tone(261, 0.25, 'sawtooth', 0.22, 0);
      tone(185, 0.4, 'sawtooth', 0.22, 0.2);
    }
  }

  function hearts(hp, maxHp) {
    var html = '';
    for (var i = 0; i < maxHp; i++) html += '<span class="heart' + (i < hp ? '' : ' empty') + '"></span>';
    return html;
  }
  function itemSlot(key, isButton, index) {
    var it = ITEMS[key] || { name: key, desc: '' };
    var tag = isButton ? 'button' : 'div';
    var attrs = isButton ? ' type="button" data-item-index="' + index + '"' : '';
    var art = ITEM_ART[key] ? 'orig/' + ITEM_ART[key] : '';
    return '<' + tag + ' class="item-slot"' + attrs + ' title="' + it.desc + '">' +
      (art ? '<img class="item-art" src="' + art + '" alt="" loading="lazy">' : '<span class="icon">?</span>') +
      '<span class="nm">' + it.name + '</span></' + tag + '>';
  }
  function flashBlood() {
    if (!els.bloodFlash) return;
    els.bloodFlash.classList.remove('show');
    void els.bloodFlash.offsetWidth;
    els.bloodFlash.classList.add('show');
    setTimeout(function () { if (els.bloodFlash) els.bloodFlash.classList.remove('show'); }, 320);
  }
  function currentStage() { return STAGES[state ? state.stageIndex : 0]; }
  function crtHtml(dHp, pHp, maxHp) {
    function row(name, hp, cls) {
      var ticks = '';
      for (var i = 0; i < maxHp; i++) ticks += '<span class="crt-tick' + (i < hp ? ' on' : '') + '"></span>';
      return '<div class="crt-row ' + cls + '"><span class="crt-name">' + name + '</span><span class="crt-ticks">' + ticks + '</span><span class="crt-hp">' + hp + '/' + maxHp + '</span></div>';
    }
    return row('庄家', dHp, 'dealer') + row('你', pHp, 'player');
  }
  function render() {
    if (!state) return;
    var stage = currentStage();
    var maxHp = state.stageMaxHp || stage.maxHp;
    els.playerHealth.innerHTML = hearts(state.playerHp, maxHp);
    els.dealerHealth.innerHTML = hearts(state.dealerHp, maxHp);
    els.dealerItems.innerHTML = state.dealerItems.length
      ? state.dealerItems.map(function (k) { return itemSlot(k, false); }).join('')
      : '<div class="item-slot" style="opacity:.35;pointer-events:none"><span class="nm">无道具</span></div>';
    var emptyText = stage.itemCount === 0 ? '第一轮没有道具' : (state.playerItems.length ? '' : '暂无道具');
    els.itemBar.innerHTML = state.playerItems.length
      ? state.playerItems.map(function (k, i) { return itemSlot(k, true, i); }).join('')
      : '<div class="item-slot" style="opacity:.45;pointer-events:none"><span class="nm">' + emptyText + '</span></div>';
    var total, live;
    if (state.phase === 'intro' && pendingBatch) {
      total = pendingBatch.live + pendingBatch.blank; live = pendingBatch.live;
    } else {
      total = state.shells.length; live = countLive();
    }
    els.shellCounter.innerHTML = '弹仓 <b>' + total + '</b> 发 · 实弹 <b class="live">' + live + '</b> · 空包 <b class="blank">' + (total - live) + '</b>';
    els.roundLabel.textContent = '第 ' + stage.num + ' 轮 · 第 ' + (state.batchIndex + 1) + ' / ' + stage.batches.length + ' 回合';
    var tips = [];
    if (state.phase !== 'intro' && state.shells.length) {
      if (state.playerKnown[0]) tips.push('你看到当前弹壳：' + (state.shells[0] ? '实弹' : '空包'));
      if (state.phoneHint && state.phoneHint.index >= 1) tips.push('一次性手机：第 ' + (state.phoneHint.index + 1) + ' 发是' + state.phoneHint.type);
    }
    if (state.sawActive) tips.push('手锯生效：下一发伤害 ×2');
    if (state.dealerCuffed) tips.push('庄家被手铐锁住');
    if (state.playerCuffed) tips.push('你被手铐锁住');
    els.knowLine.textContent = tips.join(' · ');
    if (els.hudCrt) els.hudCrt.innerHTML = crtHtml(state.dealerHp, state.playerHp, maxHp);
    if (els.hudHp) els.hudHp.textContent = '庄家 ' + state.dealerHp + ' / ' + maxHp + ' · 你 ' + state.playerHp + ' / ' + maxHp;
    if (els.sceneBg) {
      var wantScene = state.phase === 'player' ? 'orig/scene_table.webp' : 'orig/scene_room.webp';
      if (els.sceneBg.getAttribute('src') !== wantScene) els.sceneBg.setAttribute('src', wantScene);
    }
    var disabled = !state || state.phase !== 'player' || busy || !state.playerTurn || state.over;
    els.btnSelf.disabled = disabled;
    els.btnDealer.disabled = disabled;
    Array.prototype.forEach.call(els.itemBar.querySelectorAll('button[data-item-index]'), function (b) {
      b.disabled = disabled;
    });
  }

  function randomItem() { return ITEM_KEYS[Math.floor(Math.random() * ITEM_KEYS.length)]; }
  function giveItems(n) {
    for (var i = 0; i < n; i++) {
      if (state.playerItems.length < 8) state.playerItems.push(randomItem());
      if (state.dealerItems.length < 8) state.dealerItems.push(randomItem());
    }
  }

  function renderRoundIntro() {
    var stage = currentStage();
    var batch = stage.batches[state.batchIndex];
    if (els.roundGlyph) { els.roundGlyph.src = 'orig/round_' + stage.num + '.png'; els.roundGlyph.alt = '第 ' + stage.num + ' 轮'; }
    if (els.roundCrt) els.roundCrt.innerHTML = crtHtml(state.dealerHp, state.playerHp, stage.maxHp);
    els.roundKicker.textContent = 'ROUND ' + stage.num + ' · BATCH ' + (state.batchIndex + 1);
    els.roundTitle.textContent = '第 ' + stage.num + ' 轮 · 第 ' + (state.batchIndex + 1) + ' / ' + stage.batches.length + ' 回合';
    els.introDealerHealth.innerHTML = hearts(state.dealerHp, stage.maxHp);
    els.introPlayerHealth.innerHTML = hearts(state.playerHp, stage.maxHp);
    els.introDealerNum.textContent = state.dealerHp + ' / ' + stage.maxHp;
    els.introPlayerNum.textContent = state.playerHp + ' / ' + stage.maxHp;
    var html = '';
    for (var i = 0; i < batch[0]; i++) html += '<span class="shell live"></span>';
    for (var j = 0; j < batch[1]; j++) html += '<span class="shell blank"></span>';
    els.introShells.innerHTML = html;
    els.introAmmo.innerHTML = '<b class="live">' + batch[0] + ' 实弹</b>，<b class="blank">' + batch[1] + ' 空包</b>（共 ' + (batch[0] + batch[1]) + ' 发，顺序随机）';
    var note = stage.itemCount > 0
      ? '本回合双方各获得 ' + stage.itemCount + ' 件新道具'
      : '第一轮双方都没有道具';
    if (state.batchIndex === 0) note = '第 ' + stage.num + ' 轮开始 · ' + note;
    else note = '上一弹仓已打空，重新装弹 · ' + note;
    els.introNote.textContent = note;
    els.roundStartBtn.textContent = '开始第 ' + (state.batchIndex + 1) + ' 回合';
  }
  function beginBatchIntro() {
    var stage = currentStage();
    var batch = stage.batches[state.batchIndex];
    state.phase = 'intro';
    busy = false;
    state.playerTurn = true;
    state.playerCuffed = false; state.dealerCuffed = false;
    state.playerAboutToBreakFree = false; state.dealerAboutToBreakFree = false;
    state.sawActive = false;
    state.shells = [];
    state.playerKnown = [];
    state.phoneHint = null;
    if (stage.itemCount > 0) giveItems(stage.itemCount);
    pendingBatch = { live: batch[0], blank: batch[1] };
    render();
    renderRoundIntro();
    els.roundOverlay.classList.remove('hidden');
    els.roundStartBtn.disabled = false;
  }
  function beginStage(stageIndex) {
    var stage = STAGES[stageIndex];
    state.stageIndex = stageIndex;
    state.batchIndex = 0;
    state.stageMaxHp = stage.maxHp;
    state.playerHp = stage.maxHp;
    state.dealerHp = stage.maxHp;
    state.playerItems = [];
    state.dealerItems = [];
    addLog('第 ' + stage.num + ' 轮开始：双方生命 ' + stage.maxHp + '。');
    beginBatchIntro();
  }
  function startBatch() {
    if (!state || state.phase !== 'intro' || busy || !pendingBatch) return;
    var total = pendingBatch.live + pendingBatch.blank;
    var arr = [];
    for (var i = 0; i < pendingBatch.live; i++) arr.push(true);
    for (var j = 0; j < pendingBatch.blank; j++) arr.push(false);
    state.shells = shuffle(arr);
    state.playerKnown = [];
    for (var k = 0; k < total; k++) state.playerKnown.push(false);
    state.phoneHint = null;
    state.sawActive = false;
    state.phase = 'player';
    state.playerTurn = true;
    busy = false;
    pendingBatch = null;
    els.roundOverlay.classList.add('hidden');
    sfx('rack');
    var stage = currentStage();
    addLog('第 ' + stage.num + ' 轮 · 第 ' + (state.batchIndex + 1) + ' 回合：弹仓装填完成（实弹 ' + countLive() + '，空包 ' + (total - countLive()) + '）。');
    setMsg('轮到你行动：选择开枪对象，或使用道具。');
    render();
  }
  function startGame() {
    ensureAudio();
    state = makeState();
    pendingBatch = null;
    dealerCtx = null;
    busy = true;
    els.startOverlay.classList.add('hidden');
    els.endOverlay.classList.add('hidden');
    els.roundOverlay.classList.add('hidden');
    els.log.innerHTML = '';
    addLog('游戏开始：共 3 轮（生命 2 / 4 / 6），第一轮没有道具。');
    if (els.bgm) {
      els.bgm.volume = 0.35;
      var p = els.bgm.play();
      if (p && p.catch) p.catch(function () {});
    }
    beginStage(0);
  }
  function finish(win) {
    if (!state) return;
    state.over = true;
    state.started = false;
    state.phase = 'ended';
    busy = true;
    els.roundOverlay.classList.add('hidden');
    els.endKicker.textContent = win ? 'WINNER' : 'GAME OVER';
    els.endTitle.textContent = win ? '你赢了' : '你输了';
    els.endTitle.className = win ? 'win' : 'lose';
    els.endText.textContent = win ? '你撑过了三轮，带着钱离开了。' : '你倒在了桌子对面。';
    addLog(win ? '你击败了庄家！' : '你输掉了这一局。');
    els.endOverlay.classList.remove('hidden');
    sfx(win ? 'win' : 'lose');
    render();
  }

  function shiftShellState() {
    state.playerKnown.shift();
    if (state.phoneHint) {
      state.phoneHint.index -= 1;
      if (state.phoneHint.index <= 0) state.phoneHint = null;
    }
  }
  function afterShellEmpty(delay) {
    sleep(function () {
      if (!state || state.over) return;
      if (afterDamageOutcome()) return;
      advanceAfterEmpty();
    }, delay || 800);
  }
  function afterDamageOutcome() {
    if (!state || state.over) return true;
    if (state.playerHp <= 0) { finish(false); return true; }
    if (state.dealerHp <= 0) {
      var stage = currentStage();
      if (state.stageIndex + 1 < STAGES.length) {
        var next = state.stageIndex + 1;
        busy = true; state.phase = 'transition'; render();
        addLog('第 ' + stage.num + ' 轮胜利！进入第 ' + STAGES[next].num + ' 轮。');
        setMsg('第 ' + stage.num + ' 轮胜利！准备进入下一轮。');
        sleep(function () { if (state && !state.over) beginStage(next); }, 900);
      } else {
        finish(true);
      }
      return true;
    }
    return false;
  }
  function advanceAfterEmpty() {
    if (!state || state.over) return;
    if (afterDamageOutcome()) return;
    var stage = currentStage();
    busy = true; state.phase = 'transition'; render();
    if (state.batchIndex + 1 < stage.batches.length) {
      state.batchIndex++;
      addLog('弹仓打空，进入下一回合。');
      sleep(beginBatchIntro, 900);
    } else if (state.stageIndex + 1 < STAGES.length) {
      var next = state.stageIndex + 1;
      addLog('第 ' + stage.num + ' 轮结束，进入第 ' + STAGES[next].num + ' 轮。');
      sleep(function () { beginStage(next); }, 900);
    } else {
      addLog('最终弹仓打空，双方都还站着——重新装填最后一组弹药。');
      state.batchIndex = stage.batches.length - 1;
      sleep(beginBatchIntro, 900);
    }
  }

  function canAct() {
    return state && state.started && !state.over && state.phase === 'player' && !busy && state.playerTurn;
  }
  function playerShoot(target) {
    if (!canAct()) return;
    busy = true;
    render();
    var wasLive = !!state.shells.shift();
    var dmg = state.sawActive ? 2 : 1;
    state.sawActive = false;
    shiftShellState();
    sfx(wasLive ? 'shot' : 'blank');
    animateGun();
    if (wasLive && target === 'self') {
      state.playerHp = Math.max(0, state.playerHp - dmg);
      flashBlood();
      addLog('你朝自己开枪——实弹！你受到 ' + dmg + ' 点伤害。');
      setMsg('砰！是实弹，你受到 ' + dmg + ' 点伤害。');
    } else if (wasLive && target === 'dealer') {
      state.dealerHp = Math.max(0, state.dealerHp - dmg);
      flashBlood();
      addLog('你朝庄家开枪——实弹！庄家受到 ' + dmg + ' 点伤害。');
      setMsg('砰！实弹命中庄家，造成 ' + dmg + ' 点伤害。');
    } else if (target === 'self') {
      addLog('你朝自己开枪——空包。你保留了回合。');
      setMsg('咔哒——空包。你保留了回合。');
    } else {
      addLog('你朝庄家开枪——空包。回合交给庄家。');
      setMsg('咔哒——空包。轮到庄家了。');
    }
    render();
    if (state.shells.length === 0) { afterShellEmpty(800); return; }
    sleep(function () {
      if (!state || state.over) return;
      if (afterDamageOutcome()) return;
      if (target === 'self' && !wasLive) {
        busy = false;
        addLog('空包打自己，还是你的回合。');
        setMsg('还是你的回合。');
        render();
        return;
      }
      goDealer();
    }, 750);
  }
  function goDealer() {
    state.playerTurn = false;
    render();
    sleep(function () {
      if (!state || state.over) return;
      if (state.dealerCuffed) {
        if (!state.dealerAboutToBreakFree) {
          state.dealerAboutToBreakFree = true;
          addLog('庄家戴着手铐，跳过这一回合。');
          setMsg('庄家被手铐锁住了，跳过他的回合。');
          state.playerTurn = true; busy = false; render();
          return;
        }
        state.dealerCuffed = false;
        state.dealerAboutToBreakFree = false;
        addLog('庄家挣脱了手铐！');
      }
      dealerTurn();
    }, 650);
  }
  function goPlayer() {
    state.playerTurn = true;
    render();
    sleep(function () {
      if (!state || state.over) return;
      if (state.playerCuffed) {
        if (!state.playerAboutToBreakFree) {
          state.playerAboutToBreakFree = true;
          addLog('你被手铐铐住，跳过这一回合。');
          setMsg('你被铐住了，跳过这一回合。');
          state.playerTurn = false; render();
          sleep(goDealer, 700);
          return;
        }
        state.playerCuffed = false;
        state.playerAboutToBreakFree = false;
        addLog('你挣脱了手铐！');
      }
      busy = false;
      state.phase = 'player';
      addLog('轮到你行动。');
      setMsg('轮到你行动。');
      render();
    }, 650);
  }

  /* ---------------- dealer AI (ported decision rules from DealerIntelligence.gd) ---------------- */
  function hasItem(list, key) { return list.indexOf(key) >= 0; }
  function removeItem(list, key) {
    var i = list.indexOf(key);
    if (i >= 0) list.splice(i, 1);
  }
  function dealerTurn() {
    if (!state || state.over) return;
    busy = true;
    state.phase = 'dealer';
    state.playerTurn = false;
    dealerCtx = { knownShell: '', dealerKnowsShell: false, dealerTarget: '', usingHandsaw: false, usingMedicine: false };
    if (state.shells.length === 1) {
      dealerCtx.knownShell = state.shells[0] ? 'live' : 'blank';
      dealerCtx.dealerKnowsShell = true;
      dealerCtx.dealerTarget = dealerCtx.knownShell === 'live' ? 'player' : 'self';
    }
    render();
    dealerDecisionStep();
  }
  function dealerChooseItem() {
    var hasCigs = hasItem(state.dealerItems, 'cigarettes');
    var arr = state.dealerItems.slice();
    for (var i = 0; i < arr.length; i++) {
      var it = arr[i];
      if (it === 'magnifying glass' && !dealerCtx.dealerKnowsShell && state.shells.length !== 1) {
        dealerCtx.knownShell = state.shells[0] ? 'live' : 'blank';
        dealerCtx.dealerTarget = dealerCtx.knownShell === 'live' ? 'player' : 'self';
        dealerCtx.dealerKnowsShell = true;
        return 'magnifying glass';
      }
      if (it === 'cigarettes' && state.dealerHp < state.stageMaxHp) return 'cigarettes';
      if (it === 'expired medicine' && state.dealerHp < state.stageMaxHp && !hasCigs && !dealerCtx.usingMedicine && state.dealerHp !== 1) return 'expired medicine';
      if (it === 'beer' && dealerCtx.knownShell !== 'live' && state.shells.length !== 1) return 'beer';
      if (it === 'handcuffs' && !state.playerCuffed && state.shells.length !== 1) return 'handcuffs';
      if (it === 'handsaw' && !state.sawActive && dealerCtx.knownShell === 'live') return 'handsaw';
      if (it === 'burner phone' && state.shells.length > 2) return 'burner phone';
      if (it === 'inverter' && dealerCtx.dealerKnowsShell && dealerCtx.knownShell === 'blank') return 'inverter';
    }
    return null;
  }
  function useDealerItem(key) {
    removeItem(state.dealerItems, key);
    var it = ITEMS[key] ? ITEMS[key].name : key;
    if (key === 'magnifying glass') {
      addLog('庄家使用了放大镜，看了看弹仓。');
    } else if (key === 'cigarettes') {
      state.dealerHp = Math.min(state.stageMaxHp, state.dealerHp + 1);
      addLog('庄家点了一根香烟，恢复 1 点生命。');
    } else if (key === 'expired medicine') {
      dealerCtx.usingMedicine = true;
      if (Math.random() < 0.5) {
        state.dealerHp = Math.max(0, state.dealerHp - 1);
        addLog('庄家吞下过期药，结果失去了 1 点生命。');
      } else {
        state.dealerHp = Math.min(state.stageMaxHp, state.dealerHp + 2);
        addLog('庄家吞下过期药，恢复了 2 点生命。');
      }
    } else if (key === 'beer') {
      var wasLive = !!state.shells.shift();
      dealerCtx.knownShell = '';
      dealerCtx.dealerKnowsShell = false;
      shiftShellState();
      addLog('庄家喝下啤酒，退掉了一发' + (wasLive ? '实弹' : '空包') + '。');
    } else if (key === 'handcuffs') {
      state.playerCuffed = true;
      state.playerAboutToBreakFree = false;
      addLog('庄家给你铐上了手铐，你下一回合将被跳过。');
    } else if (key === 'handsaw') {
      state.sawActive = true;
      dealerCtx.usingHandsaw = true;
      addLog('庄家装上了手锯：下一发实弹伤害 ×2。');
    } else if (key === 'burner phone') {
      var len = state.shells.length;
      if (len > 1) {
        var idx = 1 + Math.floor(Math.random() * (len - 1));
        if (idx === 8) idx -= 1;
        addLog('庄家拨通了一次性手机，查看了第 ' + (idx + 1) + ' 发弹壳。');
      }
    } else if (key === 'inverter') {
      if (state.shells.length) state.shells[0] = true;
      dealerCtx.knownShell = 'live';
      dealerCtx.dealerKnowsShell = true;
      dealerCtx.dealerTarget = 'player';
      addLog('庄家使用了逆转器，当前弹壳变成了实弹。');
    } else {
      addLog('庄家使用了「' + it + '」。');
    }
    sfx('item');
    render();
  }
  function dealerDecisionStep() {
    if (!state || state.over) return;
    if (!state.shells.length) { advanceAfterEmpty(); return; }
    if (state.shells.length === 1 && !dealerCtx.dealerKnowsShell) {
      dealerCtx.knownShell = state.shells[0] ? 'live' : 'blank';
      dealerCtx.dealerKnowsShell = true;
      dealerCtx.dealerTarget = dealerCtx.knownShell === 'live' ? 'player' : 'self';
    }
    var wants = dealerChooseItem();
    if (wants) {
      useDealerItem(wants);
      sleep(function () {
        if (!state || state.over) return;
        if (afterDamageOutcome()) return;
        dealerDecisionStep();
      }, 700);
      return;
    }
    var hasHandsaw = hasItem(state.dealerItems, 'handsaw');
    if (!dealerCtx.usingHandsaw && hasHandsaw && !state.sawActive && dealerCtx.knownShell !== 'blank') {
      var decision = Math.floor(Math.random() * 2);
      if (decision === 0) {
        dealerCtx.dealerTarget = 'self';
      } else {
        dealerCtx.dealerTarget = 'player';
        dealerCtx.usingHandsaw = true;
        removeItem(state.dealerItems, 'handsaw');
        state.sawActive = true;
        addLog('庄家掏出手锯，锯短了枪管：下一发实弹伤害 ×2。');
        sfx('item'); render();
        sleep(function () {
          if (!state || state.over) return;
          dealerDecisionStep();
        }, 650);
        return;
      }
    }
    if (!dealerCtx.dealerTarget) {
      dealerCtx.dealerTarget = Math.floor(Math.random() * 2) === 0 ? 'self' : 'player';
    }
    dealerShoot();
  }
  function dealerShoot() {
    if (!state || state.over) return;
    if (!state.shells.length) { advanceAfterEmpty(); return; }
    var target = dealerCtx.dealerTarget || (Math.floor(Math.random() * 2) === 0 ? 'self' : 'player');
    var wasLive = !!state.shells.shift();
    var dmg = state.sawActive ? 2 : 1;
    state.sawActive = false;
    shiftShellState();
    sfx(wasLive ? 'shot' : 'blank');
    animateGun();
    if (wasLive && target === 'player') {
      state.playerHp = Math.max(0, state.playerHp - dmg);
      flashBlood();
      addLog('庄家朝你开枪——实弹！你受到 ' + dmg + ' 点伤害。');
      setMsg('砰！庄家命中了你，你受到 ' + dmg + ' 点伤害。');
    } else if (wasLive && target === 'self') {
      state.dealerHp = Math.max(0, state.dealerHp - dmg);
      flashBlood();
      addLog('庄家朝自己开枪——实弹！庄家受到 ' + dmg + ' 点伤害。');
      setMsg('庄家误判了：实弹打中他自己，受到 ' + dmg + ' 点伤害。');
    } else if (target === 'self') {
      addLog('庄家朝自己开枪——空包，庄家保留回合。');
      setMsg('咔哒——庄家朝自己开了一枪空包，他保留回合。');
    } else {
      addLog('庄家朝你开枪——空包。回合回到你手里。');
      setMsg('咔哒——空包。轮到你了。');
    }
    render();
    if (state.shells.length === 0) { afterShellEmpty(800); return; }
    sleep(function () {
      if (!state || state.over) return;
      if (afterDamageOutcome()) return;
      if (target === 'self' && !wasLive) {
        addLog('庄家保留了回合。');
        dealerTurn();
        return;
      }
      goPlayer();
    }, 750);
  }

  /* ---------------- player items ---------------- */
  function usePlayerItem(index) {
    if (!canAct()) return;
    var key = state.playerItems[index];
    if (!key) return;
    if (key === 'cigarettes' && state.playerHp >= state.stageMaxHp) {
      addLog('生命已经满了，先留着香烟吧。');
      setMsg('生命已满，不需要使用香烟。');
      return;
    }
    if (key === 'handcuffs' && state.dealerCuffed) {
      addLog('庄家已经被手铐锁住了。');
      return;
    }
    if (key === 'handsaw' && state.sawActive) {
      addLog('枪管已经锯短了。');
      return;
    }
    if (key === 'burner phone' && state.shells.length <= 2) {
      addLog('一次性手机需要在弹壳多于 2 发时使用。');
      return;
    }
    if (key === 'adrenaline') {
      if (!state.dealerItems.length) {
        addLog('庄家没有道具可以偷。');
        setMsg('庄家没有道具可以偷。');
        return;
      }
      var candidates = state.dealerItems.filter(function (k) { return k !== 'adrenaline'; });
      if (!candidates.length) {
        addLog('庄家只有肾上腺素，不能继续连锁偷取。');
        return;
      }
      state.playerItems.splice(index, 1);
      var stolen = candidates[Math.floor(Math.random() * candidates.length)];
      removeItem(state.dealerItems, stolen);
      addLog('你注射肾上腺素，夺走了庄家的「' + ITEMS[stolen].name + '」并立刻使用！');
      sfx('item');
      applyPlayerItemEffect(stolen);
      return;
    }
    state.playerItems.splice(index, 1);
    sfx('item');
    applyPlayerItemEffect(key);
  }
  function applyPlayerItemEffect(key) {
    if (key === 'magnifying glass') {
      if (state.shells.length) state.playerKnown[0] = true;
      addLog('你使用了放大镜：当前弹壳是' + (state.shells[0] ? '实弹' : '空包') + '。');
      setMsg('放大镜：当前弹壳是' + (state.shells[0] ? '实弹' : '空包') + '。');
    } else if (key === 'cigarettes') {
      state.playerHp = Math.min(state.stageMaxHp, state.playerHp + 1);
      addLog('你抽了一根香烟，恢复 1 点生命。');
      setMsg('你恢复 1 点生命。');
    } else if (key === 'expired medicine') {
      if (Math.random() < 0.5) {
        state.playerHp = Math.max(0, state.playerHp - 1);
        addLog('你吞下过期药，结果失去了 1 点生命。');
        setMsg('过期药副作用：失去 1 点生命。');
      } else {
        state.playerHp = Math.min(state.stageMaxHp, state.playerHp + 2);
        addLog('你吞下过期药，恢复了 2 点生命。');
        setMsg('过期药：恢复 2 点生命。');
      }
    } else if (key === 'beer') {
      if (state.shells.length) {
        var wasLive = !!state.shells.shift();
        shiftShellState();
        addLog('你喝下啤酒，退出当前弹壳：' + (wasLive ? '实弹' : '空包') + '。');
        setMsg('啤酒：退掉了一发' + (wasLive ? '实弹' : '空包') + '。');
        if (state.shells.length === 0) {
          busy = true; state.phase = 'transition'; render();
          afterShellEmpty(700);
          return;
        }
      }
    } else if (key === 'handcuffs') {
      state.dealerCuffed = true;
      state.dealerAboutToBreakFree = false;
      addLog('你铐住了庄家：他下一回合无法行动，之后会挣脱。');
      setMsg('手铐生效：庄家下一回合将被跳过。');
    } else if (key === 'handsaw') {
      state.sawActive = true;
      addLog('你装上了手锯：下一发实弹伤害 ×2。');
      setMsg('手锯已装上，下一发伤害 ×2。');
    } else if (key === 'inverter') {
      if (state.shells.length) state.shells[0] = !state.shells[0];
      addLog('你使用了逆转器：当前弹壳被翻转。' + (state.playerKnown[0] ? '现在它是' + (state.shells[0] ? '实弹' : '空包') + '。' : ''));
      setMsg('逆转器：当前弹壳类型已翻转。');
    } else if (key === 'burner phone') {
      var len = state.shells.length;
      if (len > 2) {
        var idx = 1 + Math.floor(Math.random() * (len - 1));
        if (idx === 8) idx -= 1;
        state.playerKnown[idx] = true;
        state.phoneHint = { index: idx, type: state.shells[idx] ? '实弹' : '空包' };
        addLog('你使用一次性手机：第 ' + (idx + 1) + ' 发弹壳是' + state.phoneHint.type + '。');
        setMsg('一次性手机：第 ' + (idx + 1) + ' 发是' + state.phoneHint.type + '。');
      }
    }
    if (state.playerHp <= 0) {
      busy = true; state.phase = 'transition'; render();
      sleep(function () { finish(false); }, 700);
      return;
    }
    render();
  }

  els.startBtn.addEventListener('click', function () { startGame(); });
  els.restartBtn.addEventListener('click', function () { startGame(); });
  els.endRestartBtn.addEventListener('click', function () { startGame(); });
  els.roundStartBtn.addEventListener('click', function () { ensureAudio(); startBatch(); });
  els.btnSelf.addEventListener('click', function () { playerShoot('self'); });
  els.btnDealer.addEventListener('click', function () { playerShoot('dealer'); });
  els.itemBar.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-item-index]') : null;
    if (btn) usePlayerItem(Number(btn.getAttribute('data-item-index')));
  });
  els.muteBtn.addEventListener('click', function () {
    if (!els.bgm) return;
    els.bgm.muted = !els.bgm.muted;
    els.muteBtn.classList.toggle('off', els.bgm.muted);
  });
  document.addEventListener('keydown', function (e) {
    if (!canAct()) return;
    if (e.key === '1') playerShoot('self');
    else if (e.key === '2') playerShoot('dealer');
  });
  window.__buckshot = { get state() { return state; }, start: startGame };
})();
