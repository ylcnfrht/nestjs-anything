import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DEFAULT_REDACT, caseMatches, encodeBody, forward, isSafeCase, readBody, readPorted, redactHeaders, routeMatches, sendResponse } from './lib.mjs';
import { graphqlOf, isGqlRoute, tagCase } from './graphql.mjs';
import { keptHeaders } from './compare.mjs';
import { compare } from './gate.mjs';
import { isSse } from './sse.mjs';
import { proxyUpgrade } from './ws.mjs';
import { isSocketIo } from './socketio.mjs';

// One exchange in recording format, so a journal or a mismatch file can be gated like any recording.
const asCase = (req, body, up, extra = {}) =>
  JSON.stringify(tagCase({
    method: req.method,
    url: req.url,
    headers: redactHeaders(req.headers, DEFAULT_REDACT).headers,
    ...encodeBody(body),
    response: { status: up.status, contentType: up.headers['content-type'] ?? null, headers: keptHeaders(up.headers), ...encodeBody(up.body) },
    ...extra,
  })) + '\n';

// Strangler front door: ported routes go to Nest, everything else falls back to legacy.
// journal: every fallback is appended (recording format): real traffic the recording may not have.
// shadow: safe fallbacks are also sent to Nest after the client got the legacy answer; mismatches are appended to
//   shadowFile. Writes are never shadowed: they would change Nest's data.
// Kill switch: NESTJS_ANYTHING_FORCE_LEGACY=1, or "disabled": true on a route in ported.json, sends it to legacy.
// 127.0.0.1 by default; pass host '0.0.0.0' to put the front door on the network.
export function serve({ host = '127.0.0.1', nest, legacy, port, cwd = '.', journal, shadow = false, shadowFile = '.nestjs-anything/shadow-mismatches.jsonl', sample = 1 }) {
  const stats = { nest: 0, fallback: 0, shadow: { matched: 0, mismatched: 0, errors: 0 } };
  const mismatches = path.join(cwd, shadowFile);
  // The live UI reads the counts from a file, written at most twice a second.
  const doorFile = path.join(cwd, '.nestjs-anything', 'door.json');
  let pendingWrite = null;
  const saveStats = () =>
    (pendingWrite ??= setTimeout(() => {
      pendingWrite = null;
      try {
        fs.mkdirSync(path.dirname(doorFile), { recursive: true });
        fs.writeFileSync(doorFile, JSON.stringify({ ...stats, nestUrl: nest, legacyUrl: legacy, at: new Date().toISOString() }));
      } catch {}
    }, 500)).unref?.();
  if (shadow) fs.mkdirSync(path.dirname(mismatches), { recursive: true });
  // Re-read so routes passed by `gate --mark` go live without a restart.
  const routesToNest = (req, ws = false, body) => {
    if (process.env.NESTJS_ANYTHING_FORCE_LEGACY === '1') return false;
    const ported = readPorted(cwd).filter((r) => !r.disabled);
    // GraphQL: the request goes to Nest only when every root field it touches is ported ("QUERY article").
    const g = !ws && body && graphqlOf({ method: req.method, url: req.url, headers: req.headers, body: body.toString('utf8') });
    if (g?.op && g.fields.length) return g.fields.every((f) => ported.some((r) => isGqlRoute(r) && r.method === g.op.toUpperCase() && r.path === f));
    // socket.io polling requests follow their WebSocket route, so a session never splits between the two apps.
    return ported.some((r) => !isGqlRoute(r) && (ws || isSocketIo(req.url) ? caseMatches(r, { type: 'ws', url: req.url }) : routeMatches(r, req.method, req.url)));
  };
  const server = http.createServer(async (req, res) => {
    if (req.url === '/__nestjs-anything/stats') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(stats));
    }
    let body, up, toNest;
    try {
      body = await readBody(req);
      toNest = routesToNest(req, false, body);
      const s = await forward(toNest ? nest : legacy, req.method, req.url, req.headers, body, { stream: true });
      stats[toNest ? 'nest' : 'fallback']++;
      saveStats();
      if (isSse(s.headers['content-type'])) {
        // Event streams pass through as they come; they are not journaled or shadowed.
        res.writeHead(s.status, Object.fromEntries(Object.entries(s.headers).filter(([k]) => !['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(k))));
        res.flushHeaders();
        res.on('close', s.abort);
        for await (const chunk of s.res.body) res.write(chunk);
        return res.end();
      }
      up = { status: s.status, headers: s.headers, body: Buffer.from(await s.res.arrayBuffer()) };
      sendResponse(res, up);
    } catch (err) {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
      return res.end(`nestjs-anything serve: upstream error: ${err.message}`);
    }
    if (toNest) return;
    if (journal) fs.appendFileSync(journal, asCase(req, body, up));
    if (shadow && isSafeCase({ method: req.method, url: req.url, headers: req.headers, body: body.toString('utf8') }) && Math.random() < sample) {
      try {
        const n = await forward(nest, req.method, req.url, req.headers, body);
        const expected = { status: up.status, contentType: up.headers['content-type'] ?? null, headers: keptHeaders(up.headers), ...encodeBody(up.body) };
        const diff = compare(expected, { status: n.status, contentType: n.headers['content-type'] ?? null, headers: keptHeaders(n.headers), ...encodeBody(n.body) });
        if (diff) {
          stats.shadow.mismatched++;
          saveStats();
          fs.appendFileSync(mismatches, asCase(req, body, up, { source: 'shadow', diff }));
        } else (stats.shadow.matched++, saveStats());
      } catch {
        stats.shadow.errors++;
      }
    }
  });
  // WebSocket upgrades follow the same rule (mark the route as "WS /path").
  server.on('upgrade', (req, socket, head) => {
    const toNest = routesToNest(req, true);
    stats[toNest ? 'nest' : 'fallback']++;
    saveStats();
    proxyUpgrade(toNest ? nest : legacy, req, socket, head);
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({ server, stats })));
}
