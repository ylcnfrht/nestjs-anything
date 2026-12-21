import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { STATE_DIR, caseMatches, readJsonl, readPorted } from './lib.mjs';
import { analyze } from './analyze.mjs';
import { readLock, sourceHash } from './integrity.mjs';
import { gqlSucceeded } from './graphql.mjs';

// Every gate and mutate result is appended here with fingerprints of what it checked, so `confidence` can tell
// a current result from one that no longer describes the recording or the port.
export const AUDIT = path.join(STATE_DIR, 'audit.jsonl');
export const WAIVERS = path.join(STATE_DIR, 'waivers.json');

const fileSha = (f) => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16) : null);
export const fingerprints = ({ recording, nest }) => ({
  recording: recording ? fileSha(recording) : null,
  nest: nest && fs.existsSync(path.join(nest, 'src')) ? sourceHash(path.join(nest, 'src')).slice(0, 16) : null,
});

const clip = (v) => (v === undefined ? undefined : (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 400));
// What the live UI shows about one gate run: counts, checks and the first failures.
export const gateSummary = (result) => ({
  ok: result.ok, passed: result.passed, total: result.total, heldOut: result.heldOut, loosened: result.loosened,
  checks: result.checks.map(({ name, status, detail }) => ({ name, status, detail })),
  failures: result.failures.slice(0, 200).map((f) => ({ method: f.method, url: f.url, ...(f.graphql ? { graphql: f.graphql } : {}), heldOut: !!f.heldOut, kind: f.diff.kind, class: f.diff.class, at: f.diff.at, expected: clip(f.diff.expected), got: clip(f.diff.got) })),
});

// Progress of long-running work (the agent loop), for the live UI.
export const EVENTS = path.join(STATE_DIR, 'events.jsonl');
export function appendEvent(event, cwd = '.') {
  fs.mkdirSync(path.join(cwd, STATE_DIR), { recursive: true });
  fs.appendFileSync(path.join(cwd, EVENTS), JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n');
}

export function appendAudit(entry, cwd = '.') {
  fs.mkdirSync(path.join(cwd, STATE_DIR), { recursive: true });
  fs.appendFileSync(path.join(cwd, AUDIT), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
}
const readAudit = (cwd) => (fs.existsSync(path.join(cwd, AUDIT)) ? readJsonl(path.join(cwd, AUDIT)) : []);

export const readWaivers = (cwd = '.') => (fs.existsSync(path.join(cwd, WAIVERS)) ? JSON.parse(fs.readFileSync(path.join(cwd, WAIVERS), 'utf8')) : []);
// A person's decision, with a reason: this route needs no recorded case (dead code, admin-only, removed in Nest).
export function waive(route, reason, cwd = '.') {
  if (!reason?.trim()) throw new Error('waive needs --reason: say why this route needs no recorded case');
  const list = readWaivers(cwd).filter((w) => w.route !== route);
  list.push({ route, reason: reason.trim(), at: new Date().toISOString() });
  fs.mkdirSync(path.join(cwd, STATE_DIR), { recursive: true });
  fs.writeFileSync(path.join(cwd, WAIVERS), JSON.stringify(list, null, 2) + '\n');
  return list;
}

// blocked | incomplete | review | checked, the evidence behind it, and one next step.
export function confidence({ recording, nest, framework, cwd = '.' }) {
  const lock = readLock(recording);
  const cases = readJsonl(recording);
  const fp = fingerprints({ recording, nest });
  const audit = readAudit(cwd).filter((a) => a.recordingPath === path.resolve(recording));
  const current = (a) => a && a.fingerprints?.recording === fp.recording && (!fp.nest || a.fingerprints?.nest === fp.nest);
  const lastGate = audit.filter((a) => a.cmd === 'gate' && !a.route).at(-1);
  const lastMutate = audit.filter((a) => a.cmd === 'mutate').at(-1);
  const waivers = readWaivers(cwd);

  // Obligations: every route the legacy source declares needs a successful recorded case or a waiver.
  const routes = framework && lock?.legacy && fs.existsSync(lock.legacy) ? analyze(lock.legacy, framework) : [];
  const ported = readPorted(cwd);
  const obligations = routes.map((r) => {
    const key = `${r.method} ${r.path}`;
    const hits = cases.filter((c) => caseMatches(r, c));
    return {
      route: key,
      cases: hits.length,
      // GraphQL answers 200 with errors: a successful case is one with data and no errors.
      ok2xx: hits.some((c) => (c.type === 'ws' ? c.response.status === 101 : c.response.status >= 200 && c.response.status < 300) && (!r.graphql || gqlSucceeded(c, r.path))),
      waived: waivers.find((w) => w.route === key)?.reason ?? null,
      ported: ported.some((p) => p.method === r.method && p.path === r.path),
    };
  });
  const open = obligations.filter((o) => !o.ok2xx && !o.waived);
  const traps = cases.filter((c) => c.source === 'trap').length;

  const evidence = {
    lock: lock ? `${lock.lines} cases locked` : 'not locked',
    gate: !lastGate ? 'absent' : `${current(lastGate) ? 'current' : 'stale'}: ${lastGate.ok ? 'passed' : 'failed'} ${lastGate.passed}/${lastGate.total}`,
    heldOut: lastGate?.heldOut ? `${lastGate.heldOut.compared - lastGate.heldOut.failed}/${lastGate.heldOut.compared} (seed ${lastGate.heldOut.seed})` : 'not run (gate --legacy-url)',
    loosened: lastGate?.loosened?.length ? lastGate.loosened : [],
    traps: traps ? `${traps} trap cases` : 'none (run traps)',
    mutate: !lastMutate ? 'not run' : `${current(lastMutate) ? 'current' : 'stale'}: ${lastMutate.detected}/${lastMutate.tried - lastMutate.invalid} detected`,
    obligations: routes.length ? `${routes.length - open.length}/${routes.length} routes have a 2xx case or a waiver` : 'unknown (pass --from, record with --legacy)',
    ported: routes.length ? `${obligations.filter((o) => o.ported).length}/${routes.length} routes marked ported` : `${ported.length} routes marked ported`,
  };

  const q = (s) => JSON.stringify(s);
  let verdict, next;
  if (!lock) [verdict, next] = ['incomplete', `nestjs-anything record --target <legacy url> --out ${recording} --legacy <dir>`];
  else if (lastGate && current(lastGate) && !lastGate.ok) [verdict, next] = ['blocked', `nestjs-anything gate --recording ${recording} --target <nest url>  # fix the differences it lists`];
  else if (open.length) [verdict, next] = ['incomplete', `record a successful request to ${open[0].route}, or: nestjs-anything waive ${q(open[0].route)} --reason "..."`];
  else if (!lastGate || !current(lastGate)) [verdict, next] = ['incomplete', `nestjs-anything gate --recording ${recording} --target <nest url> --legacy-url <legacy url>${nest ? ` --nest ${nest}` : ''}`];
  else if (!traps) [verdict, next] = ['review', `nestjs-anything traps --recording ${recording} --target <legacy url>`];
  else if (!lastGate.heldOut) [verdict, next] = ['review', `nestjs-anything gate --recording ${recording} --target <nest url> --legacy-url <legacy url>`];
  else if (lastGate.loosened?.length) [verdict, next] = ['review', 'read the loosened comparison and confirm each item is intended'];
  else if (!lastMutate || !current(lastMutate)) [verdict, next] = ['review', `nestjs-anything mutate --nest ${nest ?? '<dir>'} --recording ${recording} --start "<build and start command>"`];
  else if (lastMutate.surviving) [verdict, next] = ['review', 'record cases that tell the surviving mutants apart, then run mutate again'];
  else [verdict, next] = ['checked', 'a person decides about cutover: callers, the fallback rate in serve, rollback'];
  return { verdict, next, evidence, obligations, fingerprints: fp };
}

export function printConfidence(r) {
  console.log(`confidence: ${r.verdict}\n`);
  for (const [k, v] of Object.entries(r.evidence)) console.log(`  ${k.padEnd(12)} ${Array.isArray(v) ? (v.length ? `loosened: ${v.join('; ')}` : 'exact') : v}`);
  const open = r.obligations.filter((o) => !o.ok2xx && !o.waived);
  if (open.length) console.log(`\nroutes without a successful recorded case:\n${open.slice(0, 10).map((o) => `  ${o.route}${o.cases ? ` (${o.cases} error case${o.cases > 1 ? 's' : ''} only)` : ''}`).join('\n')}`);
  console.log(`\nnext: ${r.next}`);
}
