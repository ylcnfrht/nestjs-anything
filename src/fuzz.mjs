import fs from 'node:fs';
import { isSafeCase, isStreamCase, readJsonl } from './lib.mjs';
import { caseLabel, graphqlOf, tagCase } from './graphql.mjs';
import { toCurl } from './report.mjs';
import { compare, readBindings, readNoise, unorderedIn } from './gate.mjs';
import { ask, asLegacyHost, learnVarying, perturb, rng, routeNoise, stableAnswer } from './probe.mjs';
import { lockRecording } from './integrity.mjs';

const key = (c) => `${c.method} ${c.url} ${c.body ?? ''}`;

// For `seconds`, keep sending fresh variants of recorded safe requests (one to three random changes each) to the
// legacy app and the port, and collect those they answer differently. Variants the legacy app answers
// differently twice are dropped. With keep, the findings join the recording (legacy answers) and it is re-locked.
export async function fuzz({ recording, target, legacy, seconds = 30, keep = false, headers = {}, maxFindings = 50, seed = Date.now() % 1e9, log = () => {} }) {
  const all = readJsonl(recording).map((c, i) => ({ ...c, line: i + 1 }));
  // The ids and tokens the port issued during the last gate against it, and the calibrated noise of each case.
  const bindings = readBindings(recording, target);
  const noise = readNoise(recording);
  const noiseOf = routeNoise(all, noise);
  const unordered = unorderedIn(noise);
  const safe = all.filter((c) => isSafeCase(c) && !isStreamCase(c));
  if (!safe.length) throw new Error('fuzz needs recorded GET/HEAD/OPTIONS requests or GraphQL queries to vary');
  learnVarying(all);
  const r = rng(seed);
  const seen = new Set(all.map(key));
  const findings = new Map(); // one per kind of difference
  let tried = 0;
  let unstable = 0;
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until && findings.size < maxFindings) {
    let v = safe[Math.floor(r() * safe.length)];
    for (let n = 1 + Math.floor(r() * 3); n > 0 && v; n--) v = perturb(v, r);
    if (!v || seen.has(key(v))) continue;
    seen.add(key(v));
    tried++;
    let expected;
    try {
      expected = await stableAnswer(legacy, v, headers, noiseOf(v));
    } catch {
      continue;
    }
    if (!expected) {
      unstable++;
      continue;
    }
    let got;
    try {
      got = asLegacyHost(await ask(target, v, headers, bindings), target, legacy);
    } catch (err) {
      got = { status: 0, contentType: null, headers: {}, body: err.message };
    }
    const isNoise = noiseOf(v);
    const diff = compare(expected, got, { explains: (d) => isNoise(d.at) || bindings.explains(d), graphql: !!graphqlOf(v), unordered: unordered(v) });
    if (!diff) continue;
    const group = `${diff.kind}|${diff.class}|${String(diff.at).replace(/\[\d+\]/g, '[]')}`;
    if (!findings.has(group)) {
      findings.set(group, { method: v.method, url: v.url, ...(graphqlOf(v) ? { graphql: graphqlOf(v) } : {}), curl: toCurl(target, v), diff, request: v, expected, count: 0 });
      log(`found: ${caseLabel(v)}  ${diff.kind}/${diff.class} at ${diff.at}`);
    }
    findings.get(group).count++;
  }
  const list = [...findings.values()];
  let locked = null;
  if (keep && list.length) {
    const lines = list.map(({ request, expected }) => {
      const { response: _r, line: _l, source: _s, ...req } = request;
      return JSON.stringify({ ...tagCase(req), source: 'fuzz', response: expected });
    });
    fs.appendFileSync(recording, lines.join('\n') + '\n');
    locked = lockRecording(recording, {});
  }
  return { seed, tried, unstable, findings: list.map(({ request: _q, expected: _e, ...f }) => f), kept: keep ? list.length : 0, locked };
}
