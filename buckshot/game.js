'use strict';
(function () {
  var MAX_HP = 4;
  var START_HP = 3;
  var ITEMS = {
    magnifier: { name: '放大镜', icon: '🔍', desc: '查看当前弹壳是实弹还是空包' },
    cigarette: { name: '香烟', icon: '🚬', desc: '恢复 1 点生命（不超过上限）' },
    saw: { name: '手锯', icon: '🪚', desc: '下一发实弹伤害 ×2' },
    beer: { name: '啤酒', icon: '🍺', desc: '退出当前弹壳，让下一发顶上' },
    handcuffs: { name: '手铐', icon: '⛓️', desc: '让庄家跳过下一回合' },
    inverter: { name: '逆转器', icon: '🔄', desc: '反转当前弹壳的类型' }
  };
  var ITEM_KEYS = Object.keys(ITEMS);

  var els = {
    startOverlay: document.getElementById('startOverlay'),
    endOverlay: document.getElementById('endOverlay'),
    startBtn: document.getElementById('startBtn'),
    restartBtn: document.getElementById('restartBtn'),
    endRestartBtn: document.getElementById('endRestartBtn'),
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
    muteBtn: document.getElementById('muteBtn')
  };

  var state = null;
  var busy = false;
  var audioCtx = null;

  function makeState() {
    return {
      started: true, over: false, playerTurn: true,
      playerHp: START_HP, dealerHp: START_HP,
      playerItems: [], dealerItems: [],
      shells: [], round: 0,
      playerKnows: false, dealerKnows: false,
      sawActive: false, skipDealer: false, skipPlayer: false
    };
  }

  function sleep(fn, ms) { return setTimeout(fn, ms); }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function countLive() { return state.shells.filter(function (x) { return !!x; }).length; }
  function addLog(text) {
    var p = document.createElement('p');
    p.textContent = text;
    els.log.insertBefore(p, els.log.firstChild);
    while (els.log.children.length > 24) els.log.removeChild(els.log.lastChild);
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

  function hearts(hp) {
    var html = '';
    for (var i = 0; i < MAX_HP; i++) html += '<span class="heart' + (i < hp ? '' : ' empty') + '"></span>';
    return html;
  }
  function itemSlot(key, isButton, extra) {
    var it = ITEMS[key] || { name: key, icon: '?', desc: '' };
    var tag = isButton ? 'button' : 'div';
    var attrs = isButton ? ' type="button" data-item-index="' + extra + '"' : '';
    return '<' + tag + ' class="item-slot"' + attrs + ' title="' + it.desc + '">' +
      '<span class="icon">' + it.icon + '</span><span class="nm">' + it.name + '</span></' + tag + '>';
  }
  function render() {
    if (!state) return;
    els.playerHealth.innerHTML = hearts(state.playerHp);
    els.dealerHealth.innerHTML = hearts(state.dealerHp);
    els.dealerItems.innerHTML = state.dealerItems.map(function (k) { return itemSlot(k, false); }).join('');
    els.itemBar.innerHTML = state.playerItems.length
      ? state.playerItems.map(function (k, i) { return itemSlot(k, true, i); }).join('')
      : '<div class="item-slot" style="opacity:.4;pointer-events:none"><span class="icon">·</span><span class="nm">暂无道具</span></div>';
    var total = state.shells.length;
    var live = countLive();
    els.shellCounter.innerHTML = '弹仓 <b>' + total + '</b> 发 · 实弹 <b class="live">' + live + '</b> · 空包 <b class="blank">' + (total - live) + '</b>';
    els.roundLabel.textContent = '第 ' + state.round + ' 轮';
    var tips = [];
    if (state.playerKnows && total) tips.push('你看到当前弹壳：' + (state.shells[0] ? '实弹' : '空包'));
    if (state.sawActive) tips.push('手锯生效：下一发伤害 ×2');
    if (state.skipDealer) tips.push('庄家被手铐锁住');
    els.knowLine.textContent = tips.join(' · ');
    var disabled = !state.started || busy || !state.playerTurn || state.over;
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
  function newBatch(first) {
    state.round = first ? 1 : state.round + 1;
    var total = Math.max(2, Math.min(8, state.playerHp + state.dealerHp));
    var live = Math.max(1, Math.min(total - 1, Math.ceil(total / 2)));
    var arr = [];
    for (var i = 0; i < live; i++) arr.push(true);
    for (var j = live; j < total; j++) arr.push(false);
    state.shells = shuffle(arr);
    state.playerKnows = false;
    state.dealerKnows = false;
    state.sawActive = false;
    if (first) { giveItems(2); } else { giveItems(2); }
    sfx('rack');
    addLog('新弹仓：' + total + ' 发（实弹 ' + live + '，空包 ' + (total - live) + '）。');
    setMsg('弹仓重新装填：' + live + ' 发实弹、' + (total - live) + ' 发空包。');
    render();
  }

  function canAct() {
    return state && state.started && !state.over && !busy && state.playerTurn;
  }
  function startGame() {
    state = makeState();
    busy = false;
    els.startOverlay.classList.add('hidden');
    els.endOverlay.classList.add('hidden');
    els.log.innerHTML = '';
    addLog('游戏开始，轮到你先手。');
    newBatch(true);
    setMsg('轮到你行动：选择开枪对象，或使用道具。');
    render();
    if (els.bgm) {
      els.bgm.volume = 0.35;
      var p = els.bgm.play();
      if (p && p.catch) p.catch(function () {});
    }
  }
  function finish() {
    if (!state) return;
    state.over = true;
    state.started = false;
    busy = true;
    var win = state.dealerHp <= 0 && state.playerHp > 0;
    els.endKicker.textContent = win ? 'WINNER' : 'GAME OVER';
    els.endTitle.textContent = win ? '你赢了' : '你输了';
    els.endTitle.className = win ? 'win' : 'lose';
    els.endText.textContent = win ? '庄家倒在了桌子对面。' : '你倒在了桌子对面。';
    addLog(win ? '你击败了庄家！' : '你输掉了这一局。');
    els.endOverlay.classList.remove('hidden');
    sfx(win ? 'win' : 'lose');
    render();
  }

  function playerShoot(target) {
    if (!canAct()) return;
    busy = true;
    render();
    var shell = state.shells.shift();
    var wasLive = !!shell;
    var dmg = state.sawActive ? 2 : 1;
    state.sawActive = false;
    state.playerKnows = false;
    state.dealerKnows = false;
    sfx(wasLive ? 'shot' : 'blank');
    animateGun();
    if (wasLive && target === 'self') {
      state.playerHp = Math.max(0, state.playerHp - dmg);
      addLog('你朝自己开枪——实弹！你受到 ' + dmg + ' 点伤害。');
      setMsg('砰！是实弹，你受到 ' + dmg + ' 点伤害。');
    } else if (wasLive && target === 'dealer') {
      state.dealerHp = Math.max(0, state.dealerHp - dmg);
      addLog('你朝庄家开枪——实弹！庄家受到 ' + dmg + ' 点伤害。');
      setMsg('砰！实弹命中庄家，造成 ' + dmg + ' 点伤害。');
    } else if (target === 'self') {
      addLog('你朝自己开枪——空包。你保留了回合。');
      setMsg('咔哒——空包。你保留了回合。');
    } else {
      addLog('你朝庄家开枪——空包。回合交给庄家。');
      setMsg('咔哒——空包。轮到庄家了。');
    }
    if (state.shells.length === 0 && state.playerHp > 0 && state.dealerHp > 0) newBatch(false);
    render();
    sleep(function () {
      if (state.playerHp <= 0 || state.dealerHp <= 0) { finish(); return; }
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
      if (state.skipDealer) {
        state.skipDealer = false;
        addLog('庄家被手铐锁住，跳过这一回合。');
        setMsg('庄家被手铐锁住了，跳过他的回合。');
        state.playerTurn = true;
        busy = false;
        render();
        return;
      }
      dealerTurn();
    }, 650);
  }
  function goPlayer() {
    state.playerTurn = true;
    render();
    sleep(function () {
      if (state.skipPlayer) {
        state.skipPlayer = false;
        addLog('你被手铐锁住，跳过这一回合。');
        setMsg('你被铐住了，跳过这一回合。');
        state.playerTurn = false;
        render();
        sleep(goDealer, 600);
        return;
      }
      busy = false;
      addLog('轮到你行动。');
      setMsg('轮到你行动。');
      render();
    }, 650);
  }

  function hasItem(list, key) { return list.indexOf(key) >= 0; }
  function removeItem(list, key) {
    var i = list.indexOf(key);
    if (i >= 0) list.splice(i, 1);
  }
  function chooseDealerItem() {
    var it = state.dealerItems;
    if (!it.length || !state.shells.length) return null;
    var total = state.shells.length;
    var live = countLive();
    var p = live / total;
    if (state.dealerHp < MAX_HP && hasItem(it, 'cigarette')) return 'cigarette';
    if (!state.dealerKnows && hasItem(it, 'magnifier')) return 'magnifier';
    if (!state.shells.length) return null;
    if (state.dealerKnows) {
      var cur = state.shells[0];
      if (cur && hasItem(it, 'saw') && !state.sawActive) return 'saw';
      if (!cur && total > 1 && hasItem(it, 'beer')) return 'beer';
      if (!cur && hasItem(it, 'inverter')) return 'inverter';
      if (!state.skipPlayer && hasItem(it, 'handcuffs')) return 'handcuffs';
    } else {
      if (!state.skipPlayer && hasItem(it, 'handcuffs') && Math.random() < 0.3) return 'handcuffs';
      if (hasItem(it, 'inverter') && Math.random() < 0.35) return 'inverter';
      if (p < 0.5 && total > 1 && hasItem(it, 'beer') && Math.random() < 0.45) return 'beer';
    }
    return null;
  }
  function useDealerItem(key) {
    removeItem(state.dealerItems, key);
    if (key === 'magnifier') {
      state.dealerKnows = true;
      addLog('庄家使用了放大镜，看了看弹仓。');
    } else if (key === 'cigarette') {
      state.dealerHp = Math.min(MAX_HP, state.dealerHp + 1);
      addLog('庄家点了一根香烟，恢复 1 点生命。');
    } else if (key === 'saw') {
      state.sawActive = true;
      addLog('庄家装上了手锯，下一发伤害翻倍。');
    } else if (key === 'beer') {
      var s = state.shells.shift();
      state.playerKnows = false; state.dealerKnows = false;
      addLog('庄家喝下啤酒，退掉了一发' + (s ? '实弹' : '空包') + '。');
      if (state.shells.length === 0) newBatch(false);
    } else if (key === 'handcuffs') {
      state.skipPlayer = true;
      addLog('庄家给你铐上了手铐，你下回合将被跳过。');
    } else if (key === 'inverter') {
      if (state.shells.length) state.shells[0] = !state.shells[0];
      if (state.dealerKnows) state.dealerKnows = !state.dealerKnows;
      if (state.playerKnows) state.playerKnows = !state.playerKnows;
      addLog('庄家使用了逆转器，当前弹壳被反转。');
    }
    sfx('item');
    render();
  }
  function dealerTurn() {
    if (!state || state.over) return;
    busy = true;
    render();
    dealerStep(0);
  }
  function dealerStep(step) {
    if (!state || state.over) return;
    if (state.playerHp <= 0 || state.dealerHp <= 0) { finish(); return; }
    if (step >= 2) { sleep(dealerShoot, 650); return; }
    var choice = chooseDealerItem();
    if (!choice) { sleep(dealerShoot, 650); return; }
    useDealerItem(choice);
    sleep(function () { dealerStep(step + 1); }, 700);
  }
  function dealerShoot() {
    if (!state || state.over) return;
    if (!state.shells.length) newBatch(false);
    var total = state.shells.length;
    var live = countLive();
    var p = live / total;
    var target;
    if (state.dealerKnows) target = state.shells[0] ? 'player' : 'self';
    else target = p >= 0.5 ? 'player' : 'self';
    var shell = state.shells.shift();
    var wasLive = !!shell;
    var dmg = state.sawActive ? 2 : 1;
    state.sawActive = false;
    state.playerKnows = false;
    state.dealerKnows = false;
    sfx(wasLive ? 'shot' : 'blank');
    animateGun();
    if (wasLive && target === 'player') {
      state.playerHp = Math.max(0, state.playerHp - dmg);
      addLog('庄家朝你开枪——实弹！你受到 ' + dmg + ' 点伤害。');
      setMsg('砰！庄家命中了你，你受到 ' + dmg + ' 点伤害。');
    } else if (wasLive && target === 'self') {
      state.dealerHp = Math.max(0, state.dealerHp - dmg);
      addLog('庄家朝自己开枪——实弹！庄家受到 ' + dmg + ' 点伤害。');
      setMsg('庄家误判了：实弹打中他自己，受到 ' + dmg + ' 点伤害。');
    } else if (target === 'self') {
      addLog('庄家朝自己开枪——空包，庄家保留回合。');
      setMsg('咔哒——庄家朝自己开了一枪空包，他保留回合。');
    } else {
      addLog('庄家朝你开枪——空包。回合回到你手里。');
      setMsg('咔哒——空包。轮到你了。');
    }
    if (state.shells.length === 0 && state.playerHp > 0 && state.dealerHp > 0) newBatch(false);
    render();
    sleep(function () {
      if (state.playerHp <= 0 || state.dealerHp <= 0) { finish(); return; }
      if (target === 'self' && !wasLive) {
        addLog('庄家保留了回合。');
        dealerTurn();
        return;
      }
      goPlayer();
    }, 750);
  }

  function usePlayerItem(index) {
    if (!canAct()) return;
    var key = state.playerItems[index];
    if (!key) return;
    var it = ITEMS[key];
    if (key === 'cigarette' && state.playerHp >= MAX_HP) {
      addLog('生命已经满了，先留着香烟吧。');
      return;
    }
    if (key === 'handcuffs' && state.skipDealer) {
      addLog('庄家已经被手铐锁住了，不能叠加。');
      return;
    }
    if (!state.shells.length) newBatch(false);
    removeItem(state.playerItems, key);
    sfx('item');
    if (key === 'magnifier') {
      state.playerKnows = true;
      addLog('你使用了放大镜：当前弹壳是' + (state.shells[0] ? '实弹' : '空包') + '。');
      setMsg('放大镜：当前弹壳是' + (state.shells[0] ? '实弹' : '空包') + '。');
    } else if (key === 'cigarette') {
      state.playerHp = Math.min(MAX_HP, state.playerHp + 1);
      addLog('你抽了一根香烟，恢复 1 点生命。');
      setMsg('你恢复 1 点生命。');
    } else if (key === 'saw') {
      state.sawActive = true;
      addLog('你装上了手锯：下一发实弹伤害 ×2。');
      setMsg('手锯已装上，下一发伤害 ×2。');
    } else if (key === 'beer') {
      var s = state.shells.shift();
      state.playerKnows = false; state.dealerKnows = false;
      addLog('你喝下啤酒，退出了当前弹壳：' + (s ? '实弹' : '空包') + '。');
      setMsg('啤酒：退掉了一发' + (s ? '实弹' : '空包') + '。');
      if (state.shells.length === 0) newBatch(false);
    } else if (key === 'handcuffs') {
      state.skipDealer = true;
      addLog('你铐住了庄家：他下一回合无法行动。');
      setMsg('手铐生效：庄家下一回合将被跳过。');
    } else if (key === 'inverter') {
      if (state.shells.length) state.shells[0] = !state.shells[0];
      if (state.playerKnows) state.playerKnows = !state.playerKnows;
      if (state.dealerKnows) state.dealerKnows = !state.dealerKnows;
      addLog('你使用了逆转器：当前弹壳被翻转。' + (state.playerKnows ? '现在它是' + (state.shells[0] ? '实弹' : '空包') + '。' : ''));
      setMsg('逆转器：当前弹壳类型已翻转。');
    }
    render();
  }

  els.startBtn.addEventListener('click', function () {
    ensureAudio();
    startGame();
  });
  els.restartBtn.addEventListener('click', function () { ensureAudio(); startGame(); });
  els.endRestartBtn.addEventListener('click', function () { ensureAudio(); startGame(); });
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
