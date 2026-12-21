// Preloaded into a Node test run (NODE_OPTIONS=--require .../capture.cjs) by `nestjs-anything inputs --from-tests`:
// every request any node:http server in the process receives (supertest included) is appended to
// $NESTJS_ANYTHING_CAPTURE as one JSON line. Only requests are kept: they become inputs, replayed later against the
// running legacy app so the answers come from one consistent state.
'use strict';
const fs = require('node:fs');
const http = require('node:http');

const file = process.env.NESTJS_ANYTHING_CAPTURE;
if (file) {
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function (event, req, res) {
    if (event === 'request' && req && res) {
      const chunks = [];
      // The parser pushes body chunks into the request after this event: watching push sees them without
      // consuming the stream the app reads.
      const push = req.push;
      req.push = function (chunk, enc) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc));
        return push.call(this, chunk, enc);
      };
      res.once('finish', () => {
        const body = Buffer.concat(chunks);
        try {
          fs.appendFileSync(
            file,
            JSON.stringify({ method: req.method, url: req.url, headers: req.headers, ...(body.length ? { bodyBase64: body.toString('base64') } : {}), status: res.statusCode }) + '\n',
          );
        } catch {}
      });
    }
    return emit.apply(this, arguments);
  };
}
