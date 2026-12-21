import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsResponse,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';

// NEST_VARIANT=wrong counts code points instead of UTF-16 units (a typical porting slip): only
// scripts/try-socketio.mjs sets it, to show the gate catches a wrong port.
const wrong = process.env.NEST_VARIANT === 'wrong';

@WebSocketGateway({ namespace: 'chat' })
export class ChatGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server!: Namespace;
  private nextId = 1;

  // Namespace middleware, like the legacy chat.use(): a bad token becomes a connect_error packet.
  afterInit(nsp: Namespace) {
    nsp.use((socket, next) => (socket.handshake.auth?.token === 'secret' ? next() : next(new Error('unauthorized'))));
  }

  handleConnection(client: Socket) {
    client.data.room = 'lobby';
    client.join('lobby');
    client.emit('welcome', { room: 'lobby', users: this.server.adapter.rooms.get('lobby')?.size ?? 0 });
  }

  // Returning a value answers the ack; the legacy app sent nothing when the client asked for no ack.
  @SubscribeMessage('join')
  join(@ConnectedSocket() client: Socket, @MessageBody() next: unknown) {
    if (typeof next !== 'string' || !next.trim()) return { ok: false, error: 'invalid room' };
    client.leave(client.data.room);
    client.data.room = next.trim();
    client.join(client.data.room);
    return { ok: true, room: client.data.room };
  }

  @SubscribeMessage('say')
  say(@ConnectedSocket() client: Socket, @MessageBody() msg: { text?: unknown } | undefined): WsResponse | void {
    const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
    if (!text) return { event: 'error_message', data: { error: 'empty message' } };
    this.server.to(client.data.room).emit('message', { id: this.nextId++, text, len: wrong ? [...text].length : text.length });
  }
}
