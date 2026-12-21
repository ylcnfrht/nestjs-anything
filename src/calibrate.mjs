import fs from 'node:fs';
import { decodeBody, forward, isSafeCase, isStreamCase, readJsonl, replayHeaders } from './lib.mjs';
import { noiseFile } from './gate.mjs';
import { Bindings } from './flows.mjs';
import { allDiffs, headerDiffs, listDiffs, tryParse } from './compare.mjs';
import { fieldPath, graphqlOf } from './graphql.mjs';
import { readLock } from './integrity.mjs';
import { LiveReplay } from './realtime.mjs';

// Replay safe requests against the legacy app `runs` times. Fields that differ between two replays of the
// same request (timestamps, random ids, nonces) are noise: gate then skips them for that case only.
// Replays are compared with each other, not with the recording: a field that changed because the app's
// state moved on since recording is a real difference and must not be hidden.
// shortcut: JSON bodies and headers only, and writes (POST/PUT/...) are not replayed unless `unsafe`; use --ignore for those.
export async function calibrate({ recording, target, runs = 2, unsafe = false, headers = {} }) {
  if (runs < 2) throw new Error('calibrate needs at least 2 runs to compare');
  const cases = readJsonl(recording);
  const noise = {};
  let checked = 0;
  for (const [i, c] of cases.entries()) {
    if (!unsafe && !isSafeCase(c)) continue; // GraphQL queries are safe, mutations are not
    if (isStreamCase(c)) continue; // streams are not replayed twice here
    checked++;
    const paths = new Set();
    let first = null;
    for (let r = 0; r < runs; r++) {
      const up = await forward(target, c.method, c.url, replayHeaders(c.headers, headers), decodeBody(c));
      const got = tryParse(up.body.toString('utf8'));
      const run = { status: up.status, headers: up.headers, value: got.ok ? got.value : undefined };
      if (!first) first = run;
      else if (up.status === first.status) {
        // A header that changes or comes and goes between two replays is noise (Set-Cookie session ids, request ids).
        for (const d of headerDiffs(first.headers, run.headers)) paths.add(d.at);
        if (first.value !== undefined && run.value !== undefined) for (const d of allDiffs(first.value, run.value)) paths.add(d.at);
      }
    }
    if (paths.size) noise[i + 1] = [...paths].sort();
  }
  fs.writeFileSync(noiseFile(recording), JSON.stringify(noise, null, 2) + '\n');
  return { checked, noisy: Object.keys(noise).length, noise };
}

// calibrate --fresh: noise in writes and in everything time-based. `target` is a legacy app started fresh, from the
// same empty state the recording started from. The whole recording is replayed to it once, in order (writes too),
// with generated values bound (--capture), and every field that answers differently from the recording is noise
// for that case: two runs of the same app on the same requests differ only where the app itself is not
// deterministic (createdAt, an error timestamp, a token's expiry). Merged into the noise of a plain calibrate.
// A case whose status differs is not made noise: it is returned in `unstable`, for the user to look at.
export async function calibrateFresh({ recording, target, capture = [], headers = {} }) {
  const cases = readJsonl(recording).map((c, i) => ({ ...c, line: i + 1 }));
  const { fresh: _, unordered: before = [], ...noise } = fs.existsSync(noiseFile(recording)) ? JSON.parse(fs.readFileSync(noiseFile(recording), 'utf8')) : {};
  const bindings = new Bindings(capture);
  const live = new LiveReplay(target, cases, { headers: (c) => bindings.substHeaders(replayHeaders(c.headers, headers)), bindings });
  // Lists with the same values in another order: random in the legacy app, so no port can match it index by index,
  // and two runs may agree by chance. Remembered by field for every case; their values still have to match.
  const unordered = new Set(before);
  const cut = []; // lists whose values differ too
  const unstable = [];
  let checked = 0;
  let noisy = 0;
  // The fresh app runs on another port: its own address in answers (a redirect's Location) stands for the recorded
  // app's address, as gate does for the port; otherwise the port number alone would make Location noise.
  const lock = readLock(recording);
  const [recordedHost, freshHost] = [lock?.target ? new URL(lock.target).host : null, new URL(target).host];
  const echo = (v) => (recordedHost && recordedHost !== freshHost ? (Array.isArray(v) ? v.map(echo) : String(v).replaceAll(freshHost, recordedHost)) : v);
  for (const [i, c] of cases.entries()) {
    if (c.type === 'socketio') continue; // shortcut: socket.io sessions are not replayed here
    await live.before(c);
    if (isStreamCase(c)) {
      // Values that differ are noise; a message too many or too few is not.
      const diffs = (await live.diffs(c)).filter((d) => !bindings.explains(d));
      checked++;
      const odd = diffs.find((d) => /^(missing|extra)-(message|event)$|^(handshake|status|content-type|close-code)$/.test(d.class));
      if (odd) unstable.push({ line: c.line, method: c.type === 'ws' ? 'WS' : c.method, url: c.url, expected: odd.expected, got: odd.got });
      const paths = new Set([...(noise[c.line] ?? []), ...diffs.filter((d) => d !== odd).map((d) => d.at)]);
      if (paths.size > (noise[c.line]?.length ?? 0)) noisy++;
      if (!odd && paths.size) noise[c.line] = [...paths].sort();
      continue;
    }
    const body = c.bodyBase64 == null ? Buffer.from(bindings.substBody(c.body ?? ''), 'utf8') : decodeBody(c);
    const up = await forward(target, c.method, bindings.substUrl(c.url), bindings.substHeaders(replayHeaders(c.headers, headers)), body);
    const text = echo(up.body.toString('utf8'));
    up.headers = Object.fromEntries(Object.entries(up.headers).map(([k, v]) => [k, echo(v)]));
    bindings.learn(c.response.body, text);
    checked++;
    if (up.status !== c.response.status) {
      unstable.push({ line: i + 1, method: c.method, url: c.url, expected: c.response.status, got: up.status });
      continue;
    }
    const paths = new Set(noise[i + 1] ?? []);
    const had = paths.size;
    if (c.response.headers) for (const d of headerDiffs(c.response.headers, up.headers)) if (!bindings.explains(d)) paths.add(d.at);
    const [e, g] = [tryParse(c.response.body ?? ''), tryParse(text)];
    if (e.ok && g.ok) for (const d of allDiffs(e.value, g.value)) if (!bindings.explains(d)) paths.add(d.at);
    if (e.ok && g.ok) for (const d of listDiffs(e.value, g.value)) {
      const field = (graphqlOf(c) ? fieldPath(c, d.at) : d.at).replace(/\[\d+\]/g, '[]');
      if (d.same) unordered.add(field);
      else cut.push({ line: i + 1, field, ...d });
    }
    if (paths.size > had) noisy++;
    if (paths.size) noise[i + 1] = [...paths].sort();
  }
  // Marks the file: header noise is now known per case, so gate stops applying one case's header noise to all.
  // A page that cuts a randomly ordered list holds random values of it: the whole list is noise for that case.
  for (const { line, field, at, length } of cut)
    if (unordered.has(field)) noise[line] = [...new Set([...(noise[line] ?? []), `${at}.length`, ...Array.from({ length }, (_, k) => `${at}[${k}]`)])].sort();
  if (unordered.size) noise.unordered = [...unordered].sort();
  noise.fresh = ['every case replayed to a fresh legacy app'];
  fs.writeFileSync(noiseFile(recording), JSON.stringify(noise, null, 2) + '\n');
  return { checked, noisy, unstable, noise };
}
