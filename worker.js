const INITIAL_MOBS = [
  { id: 1, x: 520, y: 360, hp: 100 },
  { id: 2, x: 760, y: 470, hp: 100 },
  { id: 3, x: 300, y: 520, hp: 100 },
];

export class GameRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('WebSocket connection required', { status: 426 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);

    const id = crypto.randomUUID().slice(0, 8);
    const player = {
      id,
      name: `侠客${id.slice(0, 3)}`,
      x: 420 + Math.random() * 100,
      y: 300 + Math.random() * 100,
      hp: 100,
      level: 1,
      exp: 0,
      gold: 0,
      weapon: '木棍',
    };
    server.serializeAttachment(player);
    server.send(JSON.stringify({ type: 'welcome', id }));
    await this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    let m;
    try {
      m = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }
    const p = ws.deserializeAttachment();
    if (!p) return;

    if (m.type === 'move') {
      p.x = Math.max(30, Math.min(970, Number(m.x) || p.x));
      p.y = Math.max(30, Math.min(670, Number(m.y) || p.y));
    }
    if (m.type === 'name' && typeof m.name === 'string') p.name = m.name.slice(0, 12);
    if (m.type === 'weapon' && ['木棍', '西瓜刀', '铁管', '双刀'].includes(m.weapon)) p.weapon = m.weapon;

    if (m.type === 'attack') {
      const mobs = await this.getMobs();
      const mob = mobs.find(v => v.id === Number(m.id));
      if (mob && Math.hypot(p.x - mob.x, p.y - mob.y) < 95 && mob.hp > 0) {
        mob.hp -= 35;
        if (mob.hp <= 0) {
          mob.hp = 100;
          p.exp += 20;
          p.gold += 5;
          if (p.exp >= 100) {
            p.level += 1;
            p.exp -= 100;
          }
        }
        await this.ctx.storage.put('mobs', mobs);
      }
    }

    ws.serializeAttachment(p);
    if (m.type === 'chat' && typeof m.text === 'string') {
      this.broadcastChat(p.name, m.text.slice(0, 120));
    }
    await this.broadcast();
  }

  async webSocketClose() {
    await this.broadcast();
  }

  async webSocketError() {
    await this.broadcast();
  }

  async getMobs() {
    let mobs = await this.ctx.storage.get('mobs');
    if (!mobs) {
      mobs = INITIAL_MOBS.map(m => ({ ...m }));
      await this.ctx.storage.put('mobs', mobs);
    }
    return mobs;
  }

  async broadcast() {
    const sockets = this.ctx.getWebSockets();
    const players = [];
    for (const socket of sockets) {
      const player = socket.deserializeAttachment();
      if (player) players.push(player);
    }
    const payload = JSON.stringify({ type: 'state', players, mobs: await this.getMobs() });
    for (const socket of sockets) {
      try { socket.send(payload); } catch {}
    }
  }

  broadcastChat(name, text) {
    const payload = JSON.stringify({ type: 'chat', name, text });
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send(payload); } catch {}
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      const id = env.GAME_ROOM.idFromName('jianghu-global-world');
      return env.GAME_ROOM.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
