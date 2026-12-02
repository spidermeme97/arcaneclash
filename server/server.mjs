// Server del duello: serve il gioco compilato (dist/) e fa da relay WebSocket su /ws.
//   npm start            → build + server su http://localhost:8080
//   npm run dev          → solo WebSocket su :8787 (Vite fa da proxy per /ws)
// Variabili: PORT (default 8080, o 8787 con --dev)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { RoomServer } from './rooms.mjs';

const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT ?? (DEV ? 8787 : 8080));
const ROOT = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.task': 'application/octet-stream', '.data': 'application/octet-stream', '.ico': 'image/x-icon',
};

const http = createServer(async (req, res) => {
  if (DEV) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ArcaneClash duel server (dev). Apri il gioco da Vite: http://localhost:5173');
  }
  try {
    const url = new URL(req.url ?? '/', 'http://x');
    let path = normalize(join(ROOT, decodeURIComponent(url.pathname)));
    if (!path.startsWith(ROOT)) return void res.writeHead(403).end();
    let info = await stat(path).catch(() => null);
    if (!info || info.isDirectory()) {
      path = join(ROOT, 'index.html');
      info = await stat(path).catch(() => null);
      if (!info) return void res.writeHead(404).end('Esegui prima "npm run build"');
    }
    const body = await readFile(path);
    res.writeHead(200, {
      'content-type': MIME[extname(path)] ?? 'application/octet-stream',
      'cache-control': path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(500).end();
  }
});

const rooms = new RoomServer();
const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 32 * 1024 });
let nextId = 1;
const clients = new Set();

wss.on('connection', (ws) => {
  /** @type {any} */
  const client = {
    id: String(nextId++),
    alive: true,
    budget: 120, // messaggi al secondo
    send: (obj) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
    },
  };
  rooms.connect(client);
  ws.on('pong', () => (client.alive = true));
  ws.on('message', (data) => {
    if (--client.budget < 0) return; // limite di frequenza: i messaggi in eccesso si scartano
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    rooms.message(client, msg);
  });
  const bye = () => {
    clients.delete(client);
    rooms.disconnect(client);
  };
  ws.on('close', bye);
  ws.on('error', bye);
  client.ws = ws;
  clients.add(client);
});

// ricarica il budget dei messaggi e chiude le connessioni morte (heartbeat)
setInterval(() => {
  for (const c of clients) c.budget = 120;
}, 1000).unref();
setInterval(() => {
  for (const c of clients) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    c.ws.ping();
  }
}, 15000).unref();

http.listen(PORT, () => {
  console.log(DEV ? `[duel] WebSocket di sviluppo su ws://localhost:${PORT}/ws` : `[arcaneclash] http://localhost:${PORT}  (duello su /ws)`);
});
