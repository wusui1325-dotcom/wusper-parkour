// Wusper Parkour - Main UI & Mode Controller
// Coordinates Solo, Real-Time Online Multiplayer, AI Race, 2P Split-Screen, Shop & Controls

(function () {
  const STORAGE_KEY = 'wusper_parkour_save_v1';

  const defaultSave = {
    name: '跑者' + Math.floor(100 + Math.random() * 899),
    coins: 120,
    bestScore: 0,
    boards: 3,
    selectedChar: 'kai',
    unlockedChars: ['kai'],
    upgrades: { jetpack: 0, magnet: 0, sneakers: 0, multiplier: 0 },
  };

  let save = loadSave();
  function loadSave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultSave, upgrades: { ...defaultSave.upgrades } };
      const parsed = JSON.parse(raw);
      return {
        ...defaultSave,
        ...parsed,
        upgrades: { ...defaultSave.upgrades, ...(parsed.upgrades || {}) },
        unlockedChars: Array.isArray(parsed.unlockedChars) ? parsed.unlockedChars : ['kai'],
      };
    } catch (_) {
      return { ...defaultSave, upgrades: { ...defaultSave.upgrades } };
    }
  }

  function persistSave() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    refreshHomeWallet();
  }

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const show = (el) => el.classList.remove('hidden');
  const hide = (el) => el.classList.add('hidden');

  let bannerTimer = null;
  function showHudBanner(text) {
    const el = $('hud-banner');
    if (!el) return;
    el.textContent = text;
    show(el);
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => hide(el), 1600);
  }

  // Active engine(s)
  let engine = null;
  let splitEngines = [];
  let activeMode = 'solo'; // solo | race | survival | ai | split
  let mpSelectedMode = 'race';
  let mpSelectedDist = 1500;
  let mpStateTimer = null;
  let mpRoomPlayers = [];
  let mpReady = false;
  let lastSessionConfig = null;

  function refreshHomeWallet() {
    $('home-best').textContent = save.bestScore.toLocaleString();
    $('home-coins').textContent = save.coins.toLocaleString();
    $('home-boards').textContent = save.boards;
    $('hud-boards').textContent = save.boards;
    $('shop-coins').textContent = save.coins.toLocaleString();
    const charDef = window.CHARACTERS.find((c) => c.id === save.selectedChar) || window.CHARACTERS[0];
    $('home-avatar').src = charDef.avatar;
    $('player-name-input').value = save.name;
  }

  function updateMuteIcons() {
    const m = window.ParkourAudio.isMuted();
    if (m) {
      hide($('icon-sound-on'));
      show($('icon-sound-off'));
    } else {
      show($('icon-sound-on'));
      hide($('icon-sound-off'));
    }
  }

  // Clean up any active game engines
  function teardownEngines() {
    if (mpStateTimer) {
      clearInterval(mpStateTimer);
      mpStateTimer = null;
    }
    if (engine) {
      engine.destroy();
      engine = null;
    }
    splitEngines.forEach((e) => e.destroy());
    splitEngines = [];
    window.ParkourAudio.stopBgm();
  }

  // Launch Single-Viewport Game (Solo, AI Race, Online Race, Online Survival)
  function startSingleViewportGame(config) {
    teardownEngines();
    activeMode = config.mode;
    lastSessionConfig = config;

    hide($('screen-home'));
    hide($('modal-mp'));
    hide($('modal-result'));
    hide($('modal-pause'));
    hide($('viewport-split'));
    show($('viewport-single'));
    show($('hud'));

    if (config.mode === 'race' || config.mode === 'ai' || config.mode === 'survival') {
      show($('race-bar'));
      show($('race-standings'));
      $('race-mode-tag').textContent =
        config.mode === 'survival' ? '無盡生存淘汰賽' : `${config.targetDistance || 1500}m 競速賽`;
      if (config.mode === 'race' || config.mode === 'survival') {
        show($('race-ping'));
      } else {
        hide($('race-ping'));
      }
    } else {
      hide($('race-bar'));
      hide($('race-standings'));
    }

    engine = new window.ParkourEngine($('viewport-single'), {
      charId: save.selectedChar,
      upgrades: save.upgrades,
      mode: config.mode,
      targetDistance: config.targetDistance || 1500,
      seed: config.seed || Math.floor(Math.random() * 999999) + 1,
      playerName: save.name,
      callbacks: {
        onTick: (snap) => updateHud(snap),
        onBanner: (txt) => showHudBanner(txt),
        onGameOver: (res) => handleGameOver(res),
        onFinish: (res) => handleFinish(res),
        onRaceStumble: (res) => {
          if (activeMode === 'race' && window.ParkourNetwork.isConnected()) {
            window.ParkourNetwork.send({ type: 'crash', ...res });
          }
        },
      },
    });

    if (config.countdownMs) {
      runCountdown(config.countdownMs, () => {
        if (!engine) return;
        engine.start();
        window.ParkourAudio.startBgm();
        if (activeMode === 'race' || activeMode === 'survival') startMpStateSync();
      });
    } else {
      engine.start();
      window.ParkourAudio.startBgm();
      if (activeMode === 'race' || activeMode === 'survival') startMpStateSync();
    }
  }

  function runCountdown(durationMs, onDone) {
    show($('countdown-overlay'));
    const endAt = Date.now() + durationMs;
    let lastNum = -1;
    const tick = () => {
      const rem = endAt - Date.now();
      if (rem <= 0) {
        $('countdown-num').textContent = 'GO!';
        window.ParkourAudio.countdown(true);
        setTimeout(() => {
          hide($('countdown-overlay'));
          onDone();
        }, 420);
        return;
      }
      const num = Math.ceil(rem / 1000);
      if (num !== lastNum) {
        lastNum = num;
        $('countdown-num').textContent = String(num);
        window.ParkourAudio.countdown(false);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Launch 2-Player Local Split-Screen
  function startSplitScreenGame() {
    teardownEngines();
    activeMode = 'split';
    lastSessionConfig = { mode: 'split' };
    const sharedSeed = Math.floor(Math.random() * 999999) + 1;

    hide($('screen-home'));
    hide($('modal-result'));
    hide($('modal-pause'));
    hide($('viewport-single'));
    hide($('hud'));
    show($('viewport-split'));

    let p1Res = null;
    let p2Res = null;

    const checkBothDone = () => {
      if (p1Res && p2Res) {
        const winner = p1Res.score >= p2Res.score ? '玩家 1 獲勝！' : '玩家 2 獲勝！';
        showResultModal({
          title: '同機雙人對戰結算',
          subtitle: winner,
          score: Math.max(p1Res.score, p2Res.score),
          distance: Math.max(p1Res.distance, p2Res.distance),
          coins: p1Res.coins + p2Res.coins,
          rankings: [
            { name: '玩家 1 (WASD)', score: p1Res.score, distance: p1Res.distance },
            { name: '玩家 2 (方向鍵)', score: p2Res.score, distance: p2Res.distance },
          ].sort((a, b) => b.score - a.score),
        });
      }
    };

    const e1 = new window.ParkourEngine($('viewport-p1'), {
      charId: 'kai',
      mode: 'split',
      seed: sharedSeed,
      soundEnabled: true,
      callbacks: {
        onTick: (s) => {
          $('split-hud-1').textContent = `${s.distance} m · ${s.score} 分`;
        },
        onGameOver: (res) => {
          p1Res = res;
          $('split-hud-1').textContent = `已出局 · ${res.score} 分`;
          checkBothDone();
        },
      },
    });

    const e2 = new window.ParkourEngine($('viewport-p2'), {
      charId: 'mei',
      mode: 'split',
      seed: sharedSeed,
      soundEnabled: false,
      callbacks: {
        onTick: (s) => {
          $('split-hud-2').textContent = `${s.distance} m · ${s.score} 分`;
        },
        onGameOver: (res) => {
          p2Res = res;
          $('split-hud-2').textContent = `已出局 · ${res.score} 分`;
          checkBothDone();
        },
      },
    });

    splitEngines = [e1, e2];
    e1.start();
    e2.start();
    window.ParkourAudio.startBgm();
  }

  function updateHud(snap) {
    $('hud-score').textContent = snap.score.toLocaleString();
    $('hud-coins').textContent = snap.coins.toLocaleString();
    $('hud-dist').textContent = `${snap.distance} m`;

    // Active powerup chips
    const puBar = $('powerup-bar');
    const items = [
      { key: 'jetpack', label: '噴射背包', icon: 'assets/icon-jetpack.png' },
      { key: 'magnet', label: '金幣磁鐵', icon: 'assets/icon-magnet.png' },
      { key: 'sneakers', label: '彈簧跳鞋', icon: 'assets/icon-sneakers.png' },
      { key: 'multiplier', label: '雙倍積分', icon: 'assets/icon-multiplier.png' },
      { key: 'hoverboard', label: '滑板護盾', icon: 'assets/icon-hoverboard.png' },
    ];
    let html = '';
    items.forEach((it) => {
      const t = snap.timers[it.key];
      if (t > 0.05) {
        html += `<div class="pu-chip"><img src="${it.icon}" alt="${it.label}" /><span>${it.label} ${t.toFixed(1)}s</span></div>`;
      }
    });
    puBar.innerHTML = html;

    // Multiplayer / AI race bar
    if (activeMode === 'ai' || activeMode === 'race' || activeMode === 'survival') {
      const target = engine ? engine.targetDistance : 1500;
      const racers = [{ id: 'me', name: save.name, distance: snap.distance, isMe: true }];

      if (activeMode === 'ai') {
        snap.aiRacers.forEach((a) => racers.push({ id: a.id, name: a.name, distance: a.distance, isMe: false }));
      } else if (engine) {
        for (const [pid, peer] of engine.peers.entries()) {
          racers.push({ id: pid, name: peer.data.name, distance: peer.data.distance || 0, isMe: false });
        }
      }

      racers.sort((a, b) => b.distance - a.distance);
      const myRank = racers.findIndex((r) => r.isMe) + 1;
      $('race-rank-badge').textContent = `第 ${myRank} / ${racers.length} 名`;

      const maxD = activeMode === 'survival' ? Math.max(500, racers[0].distance + 100) : target;
      const rsEl = $('race-standings');
      if (rsEl) {
        rsEl.innerHTML = racers.slice(0, 4).map((r, idx) => {
          const diff = r.distance - snap.distance;
          const gapTxt = r.isMe ? `${r.distance}m` : (diff >= 0 ? `+${diff}m` : `${diff}m`);
          return `<div class="rs-row ${r.isMe ? 'me' : ''}"><span>#${idx + 1} ${r.name}</span><span class="rs-gap">${gapTxt}</span></div>`;
        }).join('');
      }
      $('race-track-line').innerHTML = racers
        .map((r) => {
          const pct = Math.min(100, Math.max(0, (r.distance / maxD) * 100));
          return `<div class="race-dot ${r.isMe ? 'me' : 'peer'}" style="left:${pct}%" title="${r.name} (${r.distance}m)"></div>`;
        })
        .join('');
    }
  }

  function startMpStateSync() {
    if (mpStateTimer) clearInterval(mpStateTimer);
    mpStateTimer = setInterval(() => {
      if (!engine || !window.ParkourNetwork.isConnected()) return;
      const s = engine.getSnapshot();
      window.ParkourNetwork.send({
        type: 'state',
        x: s.x,
        y: s.y,
        distance: s.distance,
        score: s.score,
        coins: s.coins,
        rolling: s.rolling,
        jumping: s.jumping,
        jetpack: s.jetpack,
        hoverboard: s.hoverboard,
      });
    }, 65);
  }

  function handleGameOver(res) {
    save.coins += res.coins;
    if (res.score > save.bestScore) save.bestScore = res.score;
    persistSave();
    window.ParkourAudio.stopBgm();

    if (activeMode === 'survival' && window.ParkourNetwork.isConnected()) {
      window.ParkourNetwork.send({ type: 'crash', ...res });
      showResultModal({
        title: '生存賽出局',
        subtitle: '等待其他跑者完成本局結算...',
        score: res.score,
        distance: res.distance,
        coins: res.coins,
      });
      return;
    }

    showResultModal({
      title: '跑酷結束',
      subtitle: res.score >= save.bestScore ? '恭喜締造全新最高紀錄！' : '表現很棒，再衝一次突破極限！',
      score: res.score,
      distance: res.distance,
      coins: res.coins,
    });
  }

  function handleFinish(res) {
    save.coins += res.coins + 50;
    if (res.score > save.bestScore) save.bestScore = res.score;
    persistSave();
    window.ParkourAudio.stopBgm();

    if (activeMode === 'race' && window.ParkourNetwork.isConnected()) {
      window.ParkourNetwork.send({ type: 'finish', ...res });
      showResultModal({
        title: '抵達終點！',
        subtitle: `完賽時間 ${(res.timeMs / 1000).toFixed(2)} 秒，等待最終名次...`,
        score: res.score,
        distance: res.distance,
        coins: res.coins + 50,
      });
      return;
    }

    if (activeMode === 'ai' && engine) {
      const snap = engine.getSnapshot();
      const board = [
        { name: `${save.name} (你)`, distance: res.distance, score: res.score, finishTime: res.timeMs },
        ...snap.aiRacers.map((a) => ({
          name: a.name,
          distance: a.distance,
          score: a.score,
          finishTime: a.finishTime,
        })),
      ].sort((a, b) => {
        if (a.finishTime && b.finishTime) return a.finishTime - b.finishTime;
        if (a.finishTime) return -1;
        if (b.finishTime) return 1;
        return b.distance - a.distance;
      });
      const rank = board.findIndex((r) => r.name.includes('(你)')) + 1;
      showResultModal({
        title: rank === 1 ? '奪得冠軍！' : `第 ${rank} 名完賽！`,
        subtitle: `完賽時間 ${(res.timeMs / 1000).toFixed(2)} 秒（額外獲得 50 完賽金幣）`,
        score: res.score,
        distance: res.distance,
        coins: res.coins + 50,
        rankings: board,
      });
    }
  }

  function showResultModal({ title, subtitle, score, distance, coins, rankings = null }) {
    $('result-title').textContent = title;
    $('result-subtitle').textContent = subtitle || '';
    $('res-score').textContent = (score || 0).toLocaleString();
    $('res-dist').textContent = `${distance || 0} m`;
    $('res-coins').textContent = `+${coins || 0}`;

    const rkEl = $('result-rankings');
    if (rankings && rankings.length > 0) {
      show(rkEl);
      rkEl.innerHTML = rankings
        .map((r, i) => {
          const detail = r.finishTime ? `${(r.finishTime / 1000).toFixed(2)}s` : `${r.distance} m · ${r.score} 分`;
          return `<div class="rank-row ${i === 0 ? 'top1' : ''}"><span>#${i + 1} ${r.name}</span><span>${detail}</span></div>`;
        })
        .join('');
    } else {
      hide(rkEl);
    }

    show($('modal-result'));
  }

  function returnHome() {
    teardownEngines();
    window.ParkourNetwork.disconnect();
    hide($('hud'));
    hide($('viewport-split'));
    hide($('modal-pause'));
    hide($('modal-result'));
    hide($('modal-mp'));
    show($('screen-home'));
    refreshHomeWallet();
  }

  // Shop Rendering
  function renderShop() {
    $('shop-coins').textContent = save.coins.toLocaleString();
    const charGrid = $('shop-char-grid');
    charGrid.innerHTML = window.CHARACTERS.map((c) => {
      const unlocked = save.unlockedChars.includes(c.id);
      const selected = save.selectedChar === c.id;
      let btnHtml = '';
      if (selected) {
        btnHtml = `<button class="btn-arcade btn-green btn-sm" disabled>使用中</button>`;
      } else if (unlocked) {
        btnHtml = `<button class="btn-arcade btn-blue btn-sm" data-select-char="${c.id}">選擇</button>`;
      } else {
        btnHtml = `<button class="btn-arcade btn-amber btn-sm" data-buy-char="${c.id}">${c.cost} 金幣解鎖</button>`;
      }
      return `
        <div class="char-card ${selected ? 'selected' : ''}">
          <img src="${c.avatar}" alt="${c.name}" />
          <div class="char-name">${c.name}</div>
          <div class="char-desc">${c.desc}</div>
          ${btnHtml}
        </div>
      `;
    }).join('');

    const upgradeDefs = [
      { id: 'board', name: '街頭滑板 x1', desc: `目前庫存 ${save.boards} 個，可抵擋一次致命碰撞`, icon: 'assets/icon-hoverboard.png', cost: 40, isConsumable: true },
      { id: 'jetpack', name: '噴射背包強化', desc: `等級 ${save.upgrades.jetpack} / 5（延長空中飛行時間）`, icon: 'assets/icon-jetpack.png', cost: 80 + save.upgrades.jetpack * 60 },
      { id: 'magnet', name: '金幣磁鐵強化', desc: `等級 ${save.upgrades.magnet} / 5（延長磁吸時間）`, icon: 'assets/icon-magnet.png', cost: 80 + save.upgrades.magnet * 60 },
      { id: 'sneakers', name: '彈簧跳鞋強化', desc: `等級 ${save.upgrades.sneakers} / 5（延長高跳時間）`, icon: 'assets/icon-sneakers.png', cost: 80 + save.upgrades.sneakers * 60 },
      { id: 'multiplier', name: '雙倍積分強化', desc: `等級 ${save.upgrades.multiplier} / 5（延長 2X 計分時間）`, icon: 'assets/icon-multiplier.png', cost: 90 + save.upgrades.multiplier * 70 },
    ];

    $('shop-upgrade-grid').innerHTML = upgradeDefs
      .map((u) => {
        const maxed = !u.isConsumable && save.upgrades[u.id] >= 5;
        return `
          <div class="upgrade-card">
            <img src="${u.icon}" alt="${u.name}" />
            <div class="upgrade-info">
              <div class="upgrade-title">${u.name}</div>
              <div class="upgrade-sub">${u.desc}</div>
            </div>
            <button class="btn-arcade ${maxed ? 'btn-cream' : 'btn-amber'} btn-sm" data-buy-up="${u.id}" data-cost="${u.cost}" ${maxed ? 'disabled' : ''}>
              ${maxed ? '已滿級' : `${u.cost} 金幣`}
            </button>
          </div>
        `;
      })
      .join('');
  }

  // Multiplayer UI Handlers
  function setMpError(msg) {
    const el = $('mp-error-msg');
    if (!msg) {
      hide(el);
      return;
    }
    el.textContent = msg;
    show(el);
  }

  async function refreshPublicRooms() {
    const listEl = $('mp-public-list');
    listEl.innerHTML = `<div class="empty-note">讀取公開房間中...</div>`;
    try {
      const rooms = await window.ParkourNetwork.listPublicRooms();
      if (rooms.length === 0) {
        listEl.innerHTML = `<div class="empty-note">目前沒有等待中的公開房間，立即建立一個吧！</div>`;
        return;
      }
      listEl.innerHTML = rooms
        .map((r) => {
          const modeLabel = r.mode === 'survival' ? '生存賽' : `${r.targetDistance}m 競速`;
          return `
            <div class="public-room-item">
              <div>
                <strong>${r.code}</strong> · ${r.hostName}（${modeLabel}，${r.playerCount}/${r.maxPlayers} 人）
              </div>
              <button class="btn-small" data-join-code="${r.code}">加入</button>
            </div>
          `;
        })
        .join('');
    } catch (e) {
      listEl.innerHTML = `<div class="empty-note">無法取得公開房間列表</div>`;
    }
  }

  async function joinRoomByCode(code) {
    setMpError('');
    const clean = String(code || '').trim().toUpperCase();
    if (clean.length < 4) {
      setMpError('請輸入 4 碼房間代碼');
      return;
    }
    try {
      await window.ParkourNetwork.connect(clean, save.name, save.selectedChar);
      mpReady = false;
      hide($('mp-lobby-view'));
      show($('mp-room-view'));
      $('room-code-display').textContent = window.ParkourNetwork.getRoomCode();
    } catch (err) {
      setMpError(err.message || '連線失敗');
    }
  }

  function renderRoomState(data) {
    mpRoomPlayers = data.players || [];
    $('room-code-display').textContent = data.code || window.ParkourNetwork.getRoomCode() || '----';
    $('room-mode-pill').textContent =
      data.mode === 'survival' ? '無盡生存淘汰賽' : `${data.targetDistance || 1500}m 競速賽`;

    const isHost = window.ParkourNetwork.isHost();
    if (isHost) {
      show($('btn-mp-start'));
    } else {
      hide($('btn-mp-start'));
    }

    $('room-players-list').innerHTML = mpRoomPlayers
      .map((p) => {
        const cDef = window.CHARACTERS.find((c) => c.id === p.charId) || window.CHARACTERS[0];
        const hostTag = p.id === data.hostId ? '（房主）' : '';
        const statusText = p.ready || p.id === data.hostId ? '已準備' : '等待準備';
        const readyCls = p.ready || p.id === data.hostId ? 'ready' : '';
        return `
          <div class="room-player-card">
            <img src="${cDef.avatar}" alt="${p.name}" />
            <div>
              <div class="rp-name">${p.name}${hostTag}</div>
              <div class="rp-status ${readyCls}">${statusText}</div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Bind Network Events
  window.ParkourNetwork.on('room_update', (data) => {
    renderRoomState(data);
  });

  window.ParkourNetwork.on('ping', (ms) => {
    $('race-ping').textContent = `${ms} ms`;
  });

  window.ParkourNetwork.on('countdown', (data) => {
    const delay = Math.max(1500, (data.startAt || Date.now() + 3000) - Date.now());
    startSingleViewportGame({
      mode: data.mode === 'survival' ? 'survival' : 'race',
      targetDistance: data.targetDistance || 1500,
      seed: data.seed,
      countdownMs: delay,
    });
  });

  window.ParkourNetwork.on('peer_state', (data) => {
    if (engine) engine.updatePeerState(data);
  });

  window.ParkourNetwork.on('match_over', (data) => {
    if (engine) engine.stop();
    window.ParkourAudio.stopBgm();
    const myId = window.ParkourNetwork.getPlayerId();
    const rankings = (data.rankings || []).map((r) => ({
      name: r.id === myId ? `${r.name} (你)` : r.name,
      distance: r.distance,
      score: r.score,
      finishTime: r.finishTime,
    }));
    const myRank = (data.rankings || []).findIndex((r) => r.id === myId) + 1;
    const me = (data.rankings || []).find((r) => r.id === myId) || {};
    showResultModal({
      title: myRank === 1 ? '線上多人冠軍！' : `線上第 ${myRank || '-'} 名`,
      subtitle: '本場多人對戰已全部結算完成',
      score: me.score || 0,
      distance: me.distance || 0,
      coins: me.coins || 0,
      rankings,
    });
  });

  // Keyboard Controls
  window.addEventListener('keydown', (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

    if (activeMode === 'split' && splitEngines.length === 2) {
      const [p1, p2] = splitEngines;
      if (e.code === 'KeyA') p1.moveLeft();
      else if (e.code === 'KeyD') p1.moveRight();
      else if (e.code === 'KeyW') p1.jump();
      else if (e.code === 'KeyS') p1.roll();
      else if (e.code === 'Space') { e.preventDefault(); p1.activateHoverboard(); }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); p2.moveLeft(); }
      else if (e.code === 'ArrowRight') { e.preventDefault(); p2.moveRight(); }
      else if (e.code === 'ArrowUp') { e.preventDefault(); p2.jump(); }
      else if (e.code === 'ArrowDown') { e.preventDefault(); p2.roll(); }
      else if (e.code === 'Enter') { e.preventDefault(); p2.activateHoverboard(); }
      else if (e.code === 'Escape') returnHome();
      return;
    }

    if (!engine || !engine.running) return;

    if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
      e.preventDefault();
      engine.moveLeft();
    } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
      e.preventDefault();
      engine.moveRight();
    } else if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      e.preventDefault();
      engine.jump();
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
      e.preventDefault();
      engine.roll();
    } else if (e.code === 'Space') {
      e.preventDefault();
      triggerHoverboard();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    }
  });

  // Mobile Touch Swipe Controls
  let touchStartX = 0;
  let touchStartY = 0;
  window.addEventListener('touchstart', (e) => {
    if (!engine || !engine.running || engine.paused) return;
    const t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
  }, { passive: true });

  window.addEventListener('touchend', (e) => {
    if (!engine || !engine.running || engine.paused) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (dx > 0) engine.moveRight();
      else engine.moveLeft();
    } else {
      if (dy < 0) engine.jump();
      else engine.roll();
    }
  }, { passive: true });

  function triggerHoverboard() {
    if (!engine) return;
    engine.activateHoverboard(() => {
      if (save.boards <= 0) return false;
      save.boards--;
      persistSave();
      return true;
    });
  }

  function togglePause() {
    if (!engine || activeMode === 'race' || activeMode === 'survival') return;
    if (engine.paused) {
      engine.pause(false);
      hide($('modal-pause'));
    } else {
      engine.pause(true);
      show($('modal-pause'));
    }
  }

  // Event Listeners
  $('player-name-input').addEventListener('change', (e) => {
    const val = e.target.value.trim().slice(0, 14);
    if (val) {
      save.name = val;
      persistSave();
    }
  });

  $('btn-play-solo').addEventListener('click', () => {
    window.ParkourAudio.unlock();
    startSingleViewportGame({ mode: 'solo' });
  });

  $('btn-play-ai').addEventListener('click', () => {
    window.ParkourAudio.unlock();
    startSingleViewportGame({ mode: 'ai', targetDistance: 1500, countdownMs: 2600 });
  });

  $('btn-play-split').addEventListener('click', () => {
    window.ParkourAudio.unlock();
    startSplitScreenGame();
  });

  $('btn-open-mp').addEventListener('click', () => {
    window.ParkourAudio.unlock();
    setMpError('');
    show($('mp-lobby-view'));
    hide($('mp-room-view'));
    show($('modal-mp'));
    refreshPublicRooms();
  });

  $('btn-open-shop').addEventListener('click', () => {
    window.ParkourAudio.unlock();
    renderShop();
    show($('modal-shop'));
  });

  document.querySelectorAll('.modal-close').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-close');
      if (target === 'modal-mp' && window.ParkourNetwork.isConnected()) {
        window.ParkourNetwork.disconnect();
      }
      hide($(target));
    });
  });

  // Shop clicks
  $('modal-shop').addEventListener('click', (e) => {
    const selChar = e.target.getAttribute('data-select-char');
    const buyChar = e.target.getAttribute('data-buy-char');
    const buyUp = e.target.getAttribute('data-buy-up');

    if (selChar) {
      save.selectedChar = selChar;
      persistSave();
      renderShop();
      window.ParkourAudio.lane();
    } else if (buyChar) {
      const def = window.CHARACTERS.find((c) => c.id === buyChar);
      if (def && save.coins >= def.cost) {
        save.coins -= def.cost;
        save.unlockedChars.push(def.id);
        save.selectedChar = def.id;
        persistSave();
        renderShop();
        window.ParkourAudio.powerup();
      }
    } else if (buyUp) {
      const cost = Number(e.target.getAttribute('data-cost'));
      if (save.coins >= cost) {
        save.coins -= cost;
        if (buyUp === 'board') {
          save.boards++;
        } else if (save.upgrades[buyUp] < 5) {
          save.upgrades[buyUp]++;
        }
        persistSave();
        renderShop();
        window.ParkourAudio.powerup();
      }
    }
  });

  // Multiplayer Modal Controls
  document.querySelectorAll('[data-mp-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mp-mode]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      mpSelectedMode = btn.getAttribute('data-mp-mode');
      if (mpSelectedMode === 'survival') hide($('mp-dist-group'));
      else show($('mp-dist-group'));
    });
  });

  document.querySelectorAll('[data-mp-dist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mp-dist]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      mpSelectedDist = Number(btn.getAttribute('data-mp-dist'));
    });
  });

  $('btn-mp-create').addEventListener('click', async () => {
    setMpError('');
    try {
      const res = await window.ParkourNetwork.createRoom({
        mode: mpSelectedMode,
        targetDistance: mpSelectedDist,
        isPublic: $('mp-public-check').checked,
        hostName: save.name,
      });
      await joinRoomByCode(res.code);
    } catch (err) {
      setMpError(err.message || '建立房間失敗');
    }
  });

  $('btn-mp-join').addEventListener('click', () => joinRoomByCode($('mp-code-input').value));
  $('btn-mp-refresh').addEventListener('click', refreshPublicRooms);
  $('mp-public-list').addEventListener('click', (e) => {
    const code = e.target.getAttribute('data-join-code');
    if (code) joinRoomByCode(code);
  });

  $('btn-copy-invite').addEventListener('click', () => {
    const code = window.ParkourNetwork.getRoomCode();
    const link = `${window.location.origin}/?room=${code}`;
    navigator.clipboard.writeText(link).then(() => {
      $('btn-copy-invite').textContent = '已複製連結';
      setTimeout(() => {
        $('btn-copy-invite').textContent = '複製邀請連結';
      }, 1800);
    }).catch(() => {});
  });

  $('btn-leave-room').addEventListener('click', () => {
    window.ParkourNetwork.disconnect();
    hide($('mp-room-view'));
    show($('mp-lobby-view'));
    refreshPublicRooms();
  });

  $('btn-mp-ready').addEventListener('click', () => {
    mpReady = !mpReady;
    $('btn-mp-ready').textContent = mpReady ? '取消準備' : '準備就緒';
    window.ParkourNetwork.send({ type: 'ready', ready: mpReady, charId: save.selectedChar });
  });

  $('btn-mp-start').addEventListener('click', () => {
    window.ParkourNetwork.send({ type: 'start' });
  });

  // HUD & Result Buttons
  $('btn-pause').addEventListener('click', togglePause);
  $('btn-mute').addEventListener('click', () => {
    window.ParkourAudio.toggleMute();
    updateMuteIcons();
  });
  $('btn-hoverboard').addEventListener('click', triggerHoverboard);

  $('btn-resume').addEventListener('click', togglePause);
  $('btn-restart-pause').addEventListener('click', () => {
    if (lastSessionConfig) startSingleViewportGame({ ...lastSessionConfig, seed: Math.floor(Math.random() * 999999) + 1 });
  });
  $('btn-quit-home').addEventListener('click', returnHome);
  $('btn-result-home').addEventListener('click', returnHome);

  $('btn-play-again').addEventListener('click', () => {
    if (activeMode === 'split') {
      startSplitScreenGame();
    } else if ((activeMode === 'race' || activeMode === 'survival') && window.ParkourNetwork.isConnected()) {
      hide($('modal-result'));
      show($('modal-mp'));
      hide($('mp-lobby-view'));
      show($('mp-room-view'));
      if (window.ParkourNetwork.isHost()) {
        window.ParkourNetwork.send({ type: 'rematch' });
      }
    } else if (lastSessionConfig) {
      startSingleViewportGame({ ...lastSessionConfig, seed: Math.floor(Math.random() * 999999) + 1 });
    }
  });

  // Init
  refreshHomeWallet();
  updateMuteIcons();

  // Auto-open room if ?room=XXXX is present in URL
  const params = new URLSearchParams(window.location.search);
  const autoStart = params.get('autostart');
  if (autoStart === 'solo') {
    startSingleViewportGame({ mode: 'solo', seed: 2026 });
  } else if (autoStart === 'ai') {
    startSingleViewportGame({ mode: 'ai', targetDistance: 1500, seed: 2026 });
  }
  const inviteRoom = params.get('room');
  if (inviteRoom && inviteRoom.length >= 4) {
    show($('modal-mp'));
    joinRoomByCode(inviteRoom);
  }
})();
