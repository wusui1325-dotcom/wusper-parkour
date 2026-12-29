// Wusper Parkour - Real-Time WebSocket Multiplayer Client
// Connects to Cloudflare Workers + Durable Objects at /api/* and /ws/room/:code

window.ParkourNetwork = (function () {
  let ws = null;
  let playerId = null;
  let roomCode = null;
  let hostId = null;
  let pingMs = 0;
  let pingTimer = null;
  let listeners = {};

  function emit(event, data) {
    (listeners[event] || []).forEach((fn) => {
      try {
        fn(data);
      } catch (e) {
        console.error('Network listener error', e);
      }
    });
  }

  function apiBase() {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'https://parkour.wusper.com';
    }
    return window.location.origin;
  }

  function wsBase() {
    const base = apiBase();
    return base.replace(/^http/, 'ws');
  }

  return {
    on(event, fn) {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(fn);
    },
    off(event, fn) {
      if (!listeners[event]) return;
      listeners[event] = listeners[event].filter((f) => f !== fn);
    },
    getPlayerId() {
      return playerId;
    },
    getRoomCode() {
      return roomCode;
    },
    isHost() {
      return !!playerId && playerId === hostId;
    },
    getPing() {
      return pingMs;
    },
    isConnected() {
      return ws && ws.readyState === WebSocket.OPEN;
    },

    async listPublicRooms() {
      const res = await fetch(`${apiBase()}/api/rooms`, { cache: 'no-store' });
      if (!res.ok) throw new Error('無法取得房間列表');
      const data = await res.json();
      return data.rooms || [];
    },

    async createRoom({ mode = 'race', targetDistance = 1500, isPublic = true, hostName = 'Runner' }) {
      const res = await fetch(`${apiBase()}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, targetDistance, isPublic, hostName }),
      });
      if (!res.ok) throw new Error('建立房間失敗');
      return res.json();
    },

    connect(code, playerName, charId) {
      this.disconnect();
      roomCode = String(code || '').trim().toUpperCase();
      const url = `${wsBase()}/ws/room/${encodeURIComponent(roomCode)}`;

      return new Promise((resolve, reject) => {
        let settled = false;
        try {
          ws = new WebSocket(url);
        } catch (err) {
          reject(err);
          return;
        }

        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.disconnect();
            reject(new Error('連線逾時，請確認房間代碼或稍後重試'));
          }
        }, 8000);

        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({ type: 'join', name: playerName, charId }));
          pingTimer = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
            }
          }, 2500);
        });

        ws.addEventListener('message', (event) => {
          let msg;
          try {
            msg = JSON.parse(event.data);
          } catch (_) {
            return;
          }
          if (msg.type === 'pong') {
            pingMs = Math.round(performance.now() - msg.t);
            emit('ping', pingMs);
            return;
          }
          if (msg.type === 'welcome') {
            playerId = msg.playerId;
            hostId = msg.hostId;
            roomCode = msg.code || roomCode;
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              resolve(msg);
            }
            emit('room_update', msg);
            return;
          }
          if (msg.type === 'room_update') {
            hostId = msg.hostId;
            emit('room_update', msg);
            return;
          }
          emit(msg.type, msg);
        });

        ws.addEventListener('error', () => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(new Error('無法連線至多人伺服器'));
          }
        });

        ws.addEventListener('close', () => {
          if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          emit('disconnected', { code: roomCode });
        });
      });
    },

    send(payload) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    },

    disconnect() {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (ws) {
        try {
          ws.close();
        } catch (_) {}
        ws = null;
      }
      playerId = null;
      roomCode = null;
      hostId = null;
    },
  };
})();
