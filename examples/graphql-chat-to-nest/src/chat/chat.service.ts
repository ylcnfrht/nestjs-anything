// ported from: resolvers.go, models_gen.go
import { Injectable } from '@nestjs/common';
import { EventEmitter, on } from 'node:events';

export interface Message {
  id: string;
  text: string;
  createdBy: string;
  createdAt: string;
}
export interface Chatroom {
  name: string;
  messages: Message[];
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const randomId = () => Array.from({ length: 8 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');

// Go's time.Time in JSON: local time with its offset ("2026-01-02T15:04:05.123+03:00", "Z" for UTC).
function now(): string {
  const d = new Date();
  const offset = -d.getTimezoneOffset();
  if (!offset) return d.toISOString();
  const two = (n: number) => String(Math.trunc(n)).padStart(2, '0');
  const abs = Math.abs(offset);
  return `${new Date(d.getTime() + offset * 60_000).toISOString().slice(0, -1)}${offset < 0 ? '-' : '+'}${two(abs / 60)}:${two(abs % 60)}`;
}

// Rooms live in memory, as in the legacy app.
@Injectable()
export class ChatService {
  private readonly rooms = new Map<string, Chatroom>();
  private readonly posted = new EventEmitter().setMaxListeners(0);

  room(name: string): Chatroom {
    let room = this.rooms.get(name);
    if (!room) this.rooms.set(name, (room = { name, messages: [] }));
    return room;
  }

  post(text: string, username: string, roomName: string): Message {
    const message = { id: randomId(), createdAt: now(), text, createdBy: username };
    this.room(roomName).messages.push(message);
    this.posted.emit(`room:${roomName}`, message);
    return message;
  }

  // A greeting, then the room's new messages; with a username, only the messages that user wrote.
  join(roomName: string, username: string): AsyncIterableIterator<Message> {
    const stop = new AbortController();
    // Listening starts here, not at the first next(): nothing posted after the greeting is lost.
    const events = on(this.posted, `room:${roomName}`, { signal: stop.signal });
    async function* messages(): AsyncGenerator<Message> {
      yield { id: randomId(), createdAt: now(), text: "You've joined the room", createdBy: 'system' };
      try {
        for await (const [message] of events) if (!username || username === message.createdBy) yield message;
      } catch (err) {
        if (!stop.signal.aborted) throw err;
      }
    }
    const it = messages();
    return {
      next: () => it.next(),
      // A generator waiting for an event ignores return(): aborting the listener ends it at once.
      return: async () => (stop.abort(), { done: true, value: undefined }),
      [Symbol.asyncIterator]() {
        return this;
      },
    };
  }
}
