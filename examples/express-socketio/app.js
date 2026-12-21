// A small chat on socket.io v4: the default namespace answers `hello` with an ack; the `/chat` namespace
// (token required) has rooms, acks and broadcasts.
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
app.get('/health', (req, res) => res.json({ ok: true, service: 'chat', transport: 'socket.io' }));

const server = http.createServer(app);
const io = new Server(server);
let nextId = 1;

io.on('connection', (socket) => {
  socket.on('hello', (name, ack) => typeof ack === 'function' && ack({ greeting: `hello ${name}` }));
});

const chat = io.of('/chat');
chat.use((socket, next) => (socket.handshake.auth?.token === 'secret' ? next() : next(new Error('unauthorized'))));
chat.on('connection', (socket) => {
  let room = 'lobby';
  socket.join(room);
  socket.emit('welcome', { room, users: chat.adapter.rooms.get(room).size });

  socket.on('join', (next, ack) => {
    if (typeof ack !== 'function') return;
    if (typeof next !== 'string' || !next.trim()) return ack({ ok: false, error: 'invalid room' });
    socket.leave(room);
    room = next.trim();
    socket.join(room);
    ack({ ok: true, room });
  });

  socket.on('say', (msg) => {
    const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
    if (!text) return socket.emit('error_message', { error: 'empty message' });
    chat.to(room).emit('message', { id: nextId++, text, len: text.length });
  });
});

server.listen(process.env.PORT || 3000);
