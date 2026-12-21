import { OnGatewayConnection, OnGatewayDisconnect, WebSocketGateway } from '@nestjs/websockets';
import type { IncomingMessage } from 'http';
import type { WebSocket } from 'ws';

// NEST_VARIANT=wrong counts code points instead of UTF-16 units (a typical porting slip): only
// scripts/try-realtime.mjs sets it, to show the gate catches a wrong port.
const wrong = process.env.NEST_VARIANT === 'wrong';

// The legacy protocol is raw JSON ({ type: 'say', text }), not Nest's { event, data } shape, so messages are
// handled on the socket itself instead of with @SubscribeMessage.
@WebSocketGateway({ path: '/chat' })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private rooms = new Map<string, Set<WebSocket>>();
  private roomOf = new Map<WebSocket, string>();
  private nextId = 1;

  handleConnection(client: WebSocket, req: IncomingMessage) {
    const room = new URL(req.url ?? '/', 'http://x').searchParams.get('room') || 'lobby';
    const members = this.rooms.get(room) ?? new Set<WebSocket>();
    this.rooms.set(room, members);
    members.add(client);
    this.roomOf.set(client, room);
    client.send(JSON.stringify({ type: 'welcome', room, users: members.size }));
    client.on('message', (raw) => this.onMessage(client, members, raw.toString()));
  }

  handleDisconnect(client: WebSocket) {
    this.rooms.get(this.roomOf.get(client) ?? '')?.delete(client);
    this.roomOf.delete(client);
  }

  private onMessage(client: WebSocket, members: Set<WebSocket>, raw: string) {
    let msg: { type?: unknown; text?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return client.send(JSON.stringify({ type: 'error', error: 'invalid json' }));
    }
    if (msg?.type !== 'say') return client.send(JSON.stringify({ type: 'error', error: 'unknown type' }));
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text) return client.send(JSON.stringify({ type: 'error', error: 'empty message' }));
    const out = JSON.stringify({ type: 'message', id: this.nextId++, text, len: wrong ? [...text].length : text.length });
    for (const m of members) m.send(out);
  }
}
