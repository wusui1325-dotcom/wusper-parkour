// Wusper Parkour - Real-Time Multiplayer Cloudflare Worker + Durable Objects
// Routes:
//   GET  /api/health
//   GET  /api/rooms           -> List open public rooms waiting for players
//   POST /api/rooms           -> Create a new room and return its 4-char code
//   GET  /ws/room/:code       -> WebSocket endpoint for a ParkourRoom Durable Object

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS },
  });
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (path === '/api/health') {
      return jsonResponse({ ok: true, service: 'wusper-parkour-mp', ts: Date.now() });
    }

    if (path === '/api/rooms' && request.method === 'GET') {
      const lobbyId = env.LOBBY_REGISTRY.idFromName('global');
      const lobby = env.LOBBY_REGISTRY.get(lobbyId);
      const res = await lobby.fetch('https://internal/list');
      const data = await res.json();
      return jsonResponse(data);
    }

    if (path === '/api/rooms' && request.method === 'POST') {
      let body = {};
      try {
        body = await request.json();
      } catch (_) {}
      const code = generateRoomCode();
      const mode = body.mode === 'survival' ? 'survival' : 'race';
      const targetDistance = Number(body.targetDistance) === 3000 ? 3000 : 1500;
      const isPublic = body.isPublic !== false;
      const hostName = String(body.hostName || 'Runner').slice(0, 16);

      const roomId = env.PARKOUR_ROOMS.idFromName(code);
      const room = env.PARKOUR_ROOMS.get(roomId);
      await room.fetch('https://internal/init', {
        method: 'POST',
        body: JSON.stringify({ code, mode, targetDistance, isPublic, hostName }),
      });

      return jsonResponse({ code, mode, targetDistance, isPublic });
    }

    const wsMatch = path.match(/^\/ws\/room\/([A-Za-z0-9]{4,8})$/);
    if (wsMatch) {
      const code = wsMatch[1].toUpperCase();
      const roomId = env.PARKOUR_ROOMS.idFromName(code);
      const room = env.PARKOUR_ROOMS.get(roomId);
      const forwardUrl = new URL(request.url);
      forwardUrl.pathname = '/ws';
      forwardUrl.searchParams.set('code', code);
      return room.fetch(new Request(forwardUrl.toString(), request));
    }

    return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
  },
};

export class LobbyRegistry {
  constructor(state) {
    this.state = state;
    this.rooms = new Map();
  }

  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    // Prune stale entries older than 10 minutes
    for (const [code, info] of this.rooms.entries()) {
      if (now - info.updatedAt > 600000 || info.playerCount <= 0 || info.status !== 'waiting') {
        this.rooms.delete(code);
      }
    }

    if (url.pathname === '/update' && request.method === 'POST') {
      const data = await request.json();
      if (!data.isPublic || data.playerCount <= 0 || data.status !== 'waiting') {
        this.rooms.delete(data.code);
      } else {
        this.rooms.set(data.code, {
          code: data.code,
          hostName: data.hostName,
          mode: data.mode,
          targetDistance: data.targetDistance,
          playerCount: data.playerCount,
          maxPlayers: 6,
          status: data.status,
          updatedAt: now,
        });
      }
      return new Response('ok');
    }

    if (url.pathname === '/list') {
      const list = Array.from(this.rooms.values())
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 20);
      return new Response(JSON.stringify({ rooms: list }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not Found', { status: 404 });
  }
}

export class ParkourRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.code = '';
    this.mode = 'race';
    this.targetDistance = 1500;
    this.isPublic = true;
    this.status = 'waiting'; // waiting | racing | finished
    this.seed = 0;
    this.hostId = null;
    this.players = new Map(); // playerId -> { ws, id, name, charId, ready, alive, finished, distance, score, coins, finishTime }
  }

  async syncLobby() {
    if (!this.code || !this.env.LOBBY_REGISTRY) return;
    try {
      const lobbyId = this.env.LOBBY_REGISTRY.idFromName('global');
      const lobby = this.env.LOBBY_REGISTRY.get(lobbyId);
      const host = this.players.get(this.hostId);
      await lobby.fetch('https://internal/update', {
        method: 'POST',
        body: JSON.stringify({
          code: this.code,
          hostName: host ? host.name : 'Runner',
          mode: this.mode,
          targetDistance: this.targetDistance,
          playerCount: this.players.size,
          isPublic: this.isPublic,
          status: this.status,
        }),
      });
    } catch (_) {}
  }

  serializePlayers() {
    return Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      charId: p.charId,
      ready: p.ready,
      alive: p.alive,
      finished: p.finished,
      distance: Math.round(p.distance || 0),
      score: Math.round(p.score || 0),
      coins: p.coins || 0,
      finishTime: p.finishTime || null,
    }));
  }

  broadcast(payload, excludeId = null) {
    const msg = JSON.stringify(payload);
    for (const [id, p] of this.players.entries()) {
      if (id === excludeId) continue;
      try {
        p.ws.send(msg);
      } catch (_) {}
    }
  }

  broadcastRoomUpdate() {
    this.broadcast({
      type: 'room_update',
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      mode: this.mode,
      targetDistance: this.targetDistance,
      players: this.serializePlayers(),
    });
    this.syncLobby();
  }

  checkMatchEnd() {
    if (this.status !== 'racing' || this.players.size === 0) return;
    const list = Array.from(this.players.values());
    let shouldEnd = false;

    if (this.mode === 'race') {
      const allDone = list.every((p) => p.finished || !p.alive);
      if (allDone) shouldEnd = true;
    } else {
      // Survival mode: ends when 0 alive, or 1 alive in multi-player room
      const aliveCount = list.filter((p) => p.alive).length;
      if (list.length > 1 && aliveCount <= 1) shouldEnd = true;
      if (list.length === 1 && aliveCount === 0) shouldEnd = true;
    }

    if (shouldEnd) {
      this.status = 'finished';
      const rankings = this.serializePlayers().sort((a, b) => {
        if (this.mode === 'race') {
          if (a.finished && !b.finished) return -1;
          if (!a.finished && b.finished) return 1;
          if (a.finished && b.finished) return (a.finishTime || 9e9) - (b.finishTime || 9e9);
          return b.distance - a.distance;
        } else {
          if (a.alive && !b.alive) return -1;
          if (!a.alive && b.alive) return 1;
          return b.score - a.score;
        }
      });
      this.broadcast({ type: 'match_over', rankings });
      this.syncLobby();
    }
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/init' && request.method === 'POST') {
      const data = await request.json();
      this.code = data.code || this.code;
      this.mode = data.mode === 'survival' ? 'survival' : 'race';
      this.targetDistance = Number(data.targetDistance) === 3000 ? 3000 : 1500;
      this.isPublic = data.isPublic !== false;
      return new Response('ok');
    }

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected WebSocket', { status: 426 });
      }
      if (!this.code) {
        this.code = (url.searchParams.get('code') || 'ROOM').toUpperCase();
      }
      if (this.players.size >= 6) {
        return new Response('Room full', { status: 403 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();

      const playerId = 'p_' + Math.random().toString(36).slice(2, 9);
      const player = {
        ws: server,
        id: playerId,
        name: 'Runner',
        charId: 'kai',
        ready: false,
        alive: true,
        finished: false,
        distance: 0,
        score: 0,
        coins: 0,
        finishTime: null,
      };
      this.players.set(playerId, player);
      if (!this.hostId) this.hostId = playerId;

      server.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch (_) {
          return;
        }

        if (msg.type === 'ping') {
          try {
            server.send(JSON.stringify({ type: 'pong', t: msg.t }));
          } catch (_) {}
          return;
        }

        if (msg.type === 'join') {
          player.name = String(msg.name || 'Runner').trim().slice(0, 16) || 'Runner';
          player.charId = ['kai', 'mei', 'leo', 'hana'].includes(msg.charId) ? msg.charId : 'kai';
          try {
            server.send(JSON.stringify({
              type: 'welcome',
              playerId,
              code: this.code,
              hostId: this.hostId,
              status: this.status,
              mode: this.mode,
              targetDistance: this.targetDistance,
              players: this.serializePlayers(),
            }));
          } catch (_) {}
          this.broadcastRoomUpdate();
          return;
        }

        if (msg.type === 'ready') {
          player.ready = !!msg.ready;
          if (msg.charId && ['kai', 'mei', 'leo', 'hana'].includes(msg.charId)) {
            player.charId = msg.charId;
          }
          this.broadcastRoomUpdate();
          return;
        }

        if (msg.type === 'config' && playerId === this.hostId && this.status === 'waiting') {
          if (msg.mode === 'race' || msg.mode === 'survival') this.mode = msg.mode;
          if (msg.targetDistance === 1500 || msg.targetDistance === 3000) {
            this.targetDistance = msg.targetDistance;
          }
          this.broadcastRoomUpdate();
          return;
        }

        if (msg.type === 'start' && playerId === this.hostId && this.status !== 'racing') {
          this.status = 'racing';
          this.seed = Math.floor(Math.random() * 2147483647) + 1;
          for (const p of this.players.values()) {
            p.alive = true;
            p.finished = false;
            p.distance = 0;
            p.score = 0;
            p.coins = 0;
            p.finishTime = null;
          }
          this.broadcast({
            type: 'countdown',
            seed: this.seed,
            mode: this.mode,
            targetDistance: this.targetDistance,
            startAt: Date.now() + 3000,
            players: this.serializePlayers(),
          });
          this.syncLobby();
          return;
        }

        if (msg.type === 'state' && this.status === 'racing') {
          player.distance = Number(msg.distance) || 0;
          player.score = Number(msg.score) || 0;
          player.coins = Number(msg.coins) || 0;
          this.broadcast({
            type: 'peer_state',
            playerId,
            name: player.name,
            charId: player.charId,
            x: Number(msg.x) || 0,
            y: Number(msg.y) || 0,
            distance: player.distance,
            score: player.score,
            coins: player.coins,
            rolling: !!msg.rolling,
            jumping: !!msg.jumping,
            jetpack: !!msg.jetpack,
            hoverboard: !!msg.hoverboard,
            alive: player.alive,
            finished: player.finished,
          }, playerId);
          return;
        }

        if (msg.type === 'finish' && this.status === 'racing') {
          player.finished = true;
          player.distance = Number(msg.distance) || this.targetDistance;
          player.score = Number(msg.score) || player.score;
          player.coins = Number(msg.coins) || player.coins;
          player.finishTime = Number(msg.timeMs) || Date.now();
          this.broadcastRoomUpdate();
          this.checkMatchEnd();
          return;
        }

        if (msg.type === 'crash' && this.status === 'racing') {
          player.distance = Number(msg.distance) || player.distance;
          player.score = Number(msg.score) || player.score;
          player.coins = Number(msg.coins) || player.coins;
          if (this.mode === 'survival') {
            player.alive = false;
            this.broadcastRoomUpdate();
            this.checkMatchEnd();
          } else {
            this.broadcast({
              type: 'peer_stumble',
              playerId,
              name: player.name,
            }, playerId);
          }
          return;
        }

        if (msg.type === 'rematch' && playerId === this.hostId) {
          this.status = 'waiting';
          for (const p of this.players.values()) {
            p.ready = false;
            p.alive = true;
            p.finished = false;
            p.distance = 0;
            p.score = 0;
            p.coins = 0;
            p.finishTime = null;
          }
          this.broadcastRoomUpdate();
        }
      });

      const handleDisconnect = () => {
        this.players.delete(playerId);
        if (this.hostId === playerId) {
          const next = this.players.keys().next();
          this.hostId = next.done ? null : next.value;
        }
        if (this.players.size === 0) {
          this.status = 'waiting';
        }
        this.broadcastRoomUpdate();
        if (this.status === 'racing') {
          this.checkMatchEnd();
        }
      };

      server.addEventListener('close', handleDisconnect);
      server.addEventListener('error', handleDisconnect);

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not Found', { status: 404 });
  }
}
