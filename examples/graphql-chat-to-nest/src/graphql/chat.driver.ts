// ported from: server/server.go (transport.POST, transport.SSE, transport.Websocket, cors)
// The legacy endpoint's transports on one engine. A Nest GraphQL driver of its own instead of Apollo's: the legacy
// server answers the same operation over POST, server-sent events and two WebSocket protocols on one path.
import { AbstractGraphQLDriver, type GqlModuleOptions } from '@nestjs/graphql';
import type { NextFunction, Request, Response } from 'express';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import { Engine, type Params, goJson, numbersAsText, refused } from './engine';
import { PROTOCOLS, serveSocket } from './socket';

const ORIGIN = 'http://localhost:3000'; // the only origin the legacy CORS and WebSocket settings allow

export class ChatDriver extends AbstractGraphQLDriver<GqlModuleOptions> {
  private wss!: WebSocketServer;

  async start(options: GqlModuleOptions) {
    const engine = new Engine(options.schema!);
    this.httpAdapterHost.httpAdapter.getInstance().use(options.path, (req: Request, res: Response, next: NextFunction) => void this.http(engine, req, res).catch(next));
    this.wss = new WebSocketServer({ noServer: true, handleProtocols: (offered) => PROTOCOLS.find((p) => offered.has(p)) ?? false });
    this.wss.on('headers', (headers) => headers.push('Vary: Origin'));
    const server = this.httpAdapterHost.httpAdapter.getHttpServer() as Server;
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const own = req.headers.origin === undefined || [ORIGIN, `http://${req.headers.host}`].includes(req.headers.origin);
      if (req.url?.split('?')[0] !== options.path || !own) return socket.end(`HTTP/1.1 ${own ? '404 Not Found' : '403 Forbidden'}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
      this.wss.handleUpgrade(req, socket, head, (ws) => serveSocket(ws, engine));
    });
  }

  async stop() {
    for (const ws of this.wss.clients) ws.terminate();
  }

  private async http(engine: Engine, req: Request, res: Response) {
    res.setHeader('vary', 'Origin');
    if (req.headers.origin === ORIGIN) res.setHeader('access-control-allow-origin', ORIGIN).setHeader('access-control-allow-credentials', 'true');
    const json = /^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '');
    if (req.method !== 'POST' || !json) return void res.status(400).type('text/plain').end(goJson(refused([{ message: 'transport not supported' }])));
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('utf8');
    const events = req.headers.accept?.includes('text/event-stream');
    if (events) res.setHeader('cache-control', 'no-cache');
    let params: Params = {};
    let undecodable = '';
    try {
      params = JSON.parse(body, numbersAsText) ?? {};
      if (Array.isArray(params)) undecodable = 'json: cannot unmarshal array into Go value of type graphql.RawParams';
    } catch {
      undecodable = body ? 'unexpected EOF' : 'EOF';
    }
    if (undecodable) return void res.status(400).setHeader('content-type', 'application/json').end(goJson(refused([{ message: `json request body could not be decoded: ${undecodable} body:${body}` }])));
    const op = engine.prepare(params);
    if (!events) {
      res.setHeader('content-type', 'application/json');
      if ('errors' in op) return void res.status(422).end(goJson(refused(op.errors)));
      for await (const answer of engine.run(params, op)) return void res.end(goJson(answer));
      return;
    }
    res.setHeader('content-type', 'text/event-stream');
    res.write(':\n\n');
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    if ('errors' in op) res.write(`event: next\ndata: ${goJson(refused(op.errors))}\n\n`);
    else for await (const answer of engine.run(params, op, gone.signal)) res.write(`event: next\ndata: ${goJson(answer)}\n\n`);
    res.end('event: complete\n\n');
  }
}
