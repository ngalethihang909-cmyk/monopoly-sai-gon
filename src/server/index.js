import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { createStore } from './store.js';
import { createRooms, newToken, publicId } from './rooms.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function startServer({
  port = Number(process.env.PORT) || 3000,
  databaseUrl = process.env.DATABASE_URL,
  dataDir = process.env.DATA_DIR || path.join(root, 'data'),
  timing,
} = {}) {
  const store = await createStore({ databaseUrl, dataDir });
  const rooms = createRooms({ store, timing });
  const restored = await rooms.restore();

  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    next();
  });
  app.get('/healthz', (_req, res) => res.json({ ok: true, store: store.kind, ...rooms.stats() }));
  app.get('/data.js', (_req, res) => res.sendFile(path.join(root, 'src/engine/data.js')));
  app.use(express.static(path.join(root, 'public')));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });
  wss.on('connection', (ws) => {
    let id = null;
    let budget = 40;
    const refill = setInterval(() => { budget = 40; }, 5000);
    const conn = {
      send: (msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); },
      close: () => ws.close(4000, 'Đã mở ở nơi khác'),
    };
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});
    ws.on('message', (raw) => {
      if (--budget < 0) return;
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello') {
        if (id) return;
        const token = /^[a-f0-9]{48}$/.test(msg.token) ? msg.token : newToken();
        id = publicId(token);
        conn.send({ type: 'welcome', token, id });
        rooms.connect(id, conn);
        rooms.handle(id, { type: 'profile', name: msg.name, avatar: msg.avatar });
        return;
      }
      if (id) rooms.handle(id, msg);
    });
    ws.on('close', () => { clearInterval(refill); if (id) rooms.disconnect(id, conn); });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
    rooms.sweep();
  }, 25_000);

  await new Promise((resolve) => server.listen(port, resolve));
  const actualPort = server.address().port;
  console.log(`Máy chủ chạy tại http://localhost:${actualPort} (lưu ván: ${store.kind}, khôi phục ${restored} phòng)`);

  return {
    port: actualPort,
    async close() {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      rooms.close();
      await rooms.flush();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const app = await startServer();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => { await app.close(); process.exit(0); });
  }
}
