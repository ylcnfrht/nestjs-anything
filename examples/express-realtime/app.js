// A small chat: rooms over a plain WebSocket (the `ws` package) and a ticker over server-sent events.
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const app = express();
app.get('/health', (req, res) => res.json({ ok: true, service: 'chat' }));

// SSE: one `tick` event every 50 ms until the client leaves.
app.get('/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  let n = 0;
  const timer = setInterval(() => {
    n++;
    res.write(`event: tick\nid: ${n}\ndata: ${JSON.stringify({ n, even: n % 2 === 0 })}\n\n`);
  }, 50);
  req.on('close', () => clearInterval(timer));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/chat' });
const rooms = new Map(); // room -> Set of sockets
let nextId = 1;

wss.on('connection', (ws, req) => {
  const room = new URL(req.url, 'http://x').searchParams.get('room') || 'lobby';
  if (!rooms.has(room)) rooms.set(room, new Set());
  const members = rooms.get(room);
  members.add(ws);
  ws.send(JSON.stringify({ type: 'welcome', room, users: members.size }));

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return ws.send(JSON.stringify({ type: 'error', error: 'invalid json' }));
    }
    if (msg.type !== 'say') return ws.send(JSON.stringify({ type: 'error', error: 'unknown type' }));
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text) return ws.send(JSON.stringify({ type: 'error', error: 'empty message' }));
    const out = JSON.stringify({ type: 'message', id: nextId++, text, len: text.length });
    for (const m of members) m.send(out);
  });
  ws.on('close', () => members.delete(ws));
});

server.listen(process.env.PORT || 3000);
