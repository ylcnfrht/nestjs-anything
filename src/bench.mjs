import { caseMatches, isSafeCase, isStreamCase, readJsonl } from './lib.mjs';
import { readBindings } from './gate.mjs';
import { graphqlOf } from './graphql.mjs';
import { ask } from './probe.mjs';

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null);
const round = (ms) => (ms == null ? null : Math.round(ms * 100) / 100);
const summary = (times, spentMs) => {
  const s = [...times].sort((a, b) => a - b);
  return { requests: s.length, rps: spentMs ? Math.round((s.length / spentMs) * 1000) : 0, p50: round(pct(s, 50)), p95: round(pct(s, 95)), p99: round(pct(s, 99)) };
};

// How fast each app answers the recorded safe requests (GET/HEAD/OPTIONS and GraphQL queries; writes would change
// data). Both apps get the same requests in the same order, in short alternating slices, so a busy moment on the
// machine hits both. Run it after gate passed: a wrong answer can be a fast one, so answers whose status differs
// from the recording are counted apart (`wrong`).
// shortcut: one machine, a closed loop of `concurrency` clients, no think time: good for "is the port slower, and
// where", not for capacity planning. Use a load tool (k6, autocannon) against a production-like setup for that.
// routes: the legacy app's routes (from analyze), to name the groups; without them, the path with ids blanked.
export async function bench({ recording, target, legacy, seconds = 10, concurrency = 4, route, routes = [], headers = {}, slowerBy = 1.25, sliceMs = 500 }) {
  const all = readJsonl(recording);
  const groupOf = (c) => {
    const g = graphqlOf(c); // by root field, not by the one endpoint they all share
    if (g) return `${(g.op ?? 'query').toUpperCase()} ${g.fields.join(',')}`;
    const r = routes.find((x) => caseMatches(x, c));
    if (r) return `${r.method} ${r.path}`;
    return `${c.method} ${c.url.split('?')[0].split('/').map((s) => (/\d/.test(s) ? ':id' : s)).join('/')}`;
  };
  const cases = all.filter((c) => isSafeCase(c) && !isStreamCase(c) && c.response?.status < 500 && (!route || caseMatches(route, c)));
  if (!cases.length) throw new Error('bench needs recorded GET/HEAD/OPTIONS requests or GraphQL queries');
  // The port's own ids and tokens from the last gate against it, as in fuzz.
  const apps = { legacy: { url: legacy, bindings: undefined }, nest: { url: target, bindings: readBindings(recording, target) } };
  for (const a of Object.values(apps)) Object.assign(a, { times: [], byRoute: new Map(), wrong: 0, failed: 0, spent: 0, next: 0 });

  const one = async (app, c, timed) => {
    const t0 = performance.now();
    let status;
    try {
      status = (await ask(app.url, c, headers, app.bindings)).status;
    } catch {
      return void (timed && app.failed++);
    }
    if (!timed) return;
    const ms = performance.now() - t0;
    if (status !== c.response.status) return void app.wrong++;
    app.times.push(ms);
    const g = groupOf(c);
    if (!app.byRoute.has(g)) app.byRoute.set(g, []);
    app.byRoute.get(g).push(ms);
  };
  // Warm-up, not timed: connections, JIT, caches.
  for (const app of Object.values(apps)) for (const c of cases.slice(0, 200)) await one(app, c, false);

  const until = performance.now() + seconds * 1000;
  for (let i = 0; performance.now() < until; i++) {
    const app = i % 2 ? apps.nest : apps.legacy;
    const t0 = performance.now();
    const end = Math.min(until, t0 + sliceMs);
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (performance.now() < end) await one(app, cases[app.next++ % cases.length], true);
    }));
    app.spent += performance.now() - t0;
  }

  const of = (app) => ({ ...summary(app.times, app.spent), wrong: app.wrong, failed: app.failed });
  const rows = [...apps.legacy.byRoute.keys()].filter((g) => apps.nest.byRoute.has(g)).map((g) => {
    const [l, n] = [summary(apps.legacy.byRoute.get(g)), summary(apps.nest.byRoute.get(g))];
    const ratio = l.p50 ? Math.round((n.p50 / l.p50) * 100) / 100 : null;
    // A real slowdown: by the factor, by at least a millisecond, on enough samples to mean it.
    const slower = ratio != null && ratio >= slowerBy && n.p50 - l.p50 >= 1 && Math.min(l.requests, n.requests) >= 20;
    return { route: g, requests: Math.min(l.requests, n.requests), legacy: { p50: l.p50, p95: l.p95 }, nest: { p50: n.p50, p95: n.p95 }, ratio, slower };
  }).sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0));
  return { seconds, concurrency, cases: cases.length, legacy: of(apps.legacy), nest: of(apps.nest), routes: rows, slower: rows.filter((r) => r.slower) };
}

export function printBench(r, log = console.log) {
  const row = (name, a) => `  ${name.padEnd(7)} ${String(a.requests).padStart(8)} ${String(a.rps).padStart(8)} ${String(a.p50 ?? '-').padStart(9)} ${String(a.p95 ?? '-').padStart(9)} ${String(a.p99 ?? '-').padStart(9)}${a.wrong ? `   ${a.wrong} with another status than recorded (not timed)` : ''}${a.failed ? `   ${a.failed} failed` : ''}`;
  log(`bench: ${r.cases} recorded safe requests, ${r.concurrency} at a time, ${r.seconds}s in alternating slices\n`);
  log(`  ${'APP'.padEnd(7)} ${'REQUESTS'.padStart(8)} ${'REQ/S'.padStart(8)} ${'P50 ms'.padStart(9)} ${'P95 ms'.padStart(9)} ${'P99 ms'.padStart(9)}`);
  log(row('legacy', r.legacy));
  log(row('NestJS', r.nest));
  const w = Math.min(48, Math.max(5, ...r.routes.map((x) => x.route.length)));
  log(`\n  ${'ROUTE'.padEnd(w)} ${'LEGACY P50'.padStart(10)} ${'NEST P50'.padStart(9)} ${'NEST/LEGACY'.padStart(11)}`);
  for (const x of r.routes.slice(0, 25)) log(`${x.slower ? '!' : ' '} ${x.route.slice(0, w).padEnd(w)} ${String(x.legacy.p50).padStart(10)} ${String(x.nest.p50).padStart(9)} ${`${x.ratio ?? '-'}x`.padStart(11)}`);
  if (r.routes.length > 25) log(`  ... ${r.routes.length - 25} more (--json for all)`);
  const overall = r.legacy.p50 && r.nest.p50 ? Math.round((r.nest.p50 / r.legacy.p50) * 100) / 100 : null;
  log(`\n${overall == null ? 'No timed requests.' : overall <= 1 ? `NestJS answers in ${overall}x the legacy time (median): not slower.` : `NestJS answers in ${overall}x the legacy time (median).`}${r.slower.length ? ` ${r.slower.length} route(s) clearly slower, marked "!".` : ' No route is clearly slower.'}`);
  // Both answer faster than one client process can ask: the numbers then say more about the client than the apps.
  if (r.legacy.p50 != null && r.nest.p50 != null && Math.max(r.legacy.p50, r.nest.p50) < 0.5) log('Both apps answer in under half a millisecond here, so this client is the limit: requests/s are not their maximum. Use a load tool (autocannon, k6) to compare throughput.');
  if (r.nest.wrong || r.legacy.wrong) log('Some answers had another status than recorded: run gate first, and start both apps from the state the recording ended in.');
}
