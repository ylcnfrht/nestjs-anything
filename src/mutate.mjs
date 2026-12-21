import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { gate } from './gate.mjs';

// Small, deterministic edits a wrong port could plausibly contain. If the recording still passes with one
// applied, it cannot tell that wrong port from the right one: record a case that does.
export const MUTATIONS = [
  [/===/, '!=='], [/!==/, '==='], [/ <= /, ' < '], [/ >= /, ' > '], [/ < /, ' <= '], [/ > /, ' >= '],
  [/&&/, '||'], [/\|\|/, '&&'], [/\.includes\(/, '.startsWith('], [/\.startsWith\(/, '.endsWith('], [/\.endsWith\(/, '.startsWith('],
  [/\+ 1\b/, '- 1'], [/- 1\b/, '+ 1'], [/\btrue\b/, 'false'], [/\bfalse\b/, 'true'], [/Math\.max\(/, 'Math.min('], [/Math\.min\(/, 'Math.max('],
  [/\.toLowerCase\(\)/, '.toUpperCase()'], [/\.toUpperCase\(\)/, '.toLowerCase()'], [/\.trim\(\)/, ''], [/\.slice\(1\)/, '.slice(0)'],
  [/(Exception\()(['"`])(?:(?!\2).)+\2/, '$1$2mutated$2'], [/if \(!/, 'if ('], [/@HttpCode\(\d+\)/, '@HttpCode(200)'], [/\.reverse\(\)/, ''], [/\.sort\(\)/, ''],
];

const isPortFile = (f) => /\.ts$/.test(f) && !/\.(spec|e2e-spec|test|d)\.ts$/.test(f) && !/(^|\/)(main|app\.module)\.ts$/.test(f);
const skipLine = (l) => /^\s*(import|export \* from|\/\/|\*|\/\*)/.test(l) || /^\s*@(Module|Controller|Injectable)\b/.test(l);

// Every place one mutation applies, in a stable order.
export function mutationSites(srcDir) {
  const files = fs.readdirSync(srcDir, { recursive: true }).map(String).filter(isPortFile).sort();
  const sites = [];
  for (const rel of files) {
    const lines = fs.readFileSync(path.join(srcDir, rel), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (skipLine(line)) return;
      for (const [re, to] of MUTATIONS) if (re.test(line)) sites.push({ file: rel, line: i + 1, from: line.trim(), to: line.replace(re, to).trim(), re, rep: to });
    });
  }
  return sites;
}

// Spread `limit` picks over all sites so every file gets a turn.
const spread = (list, limit) => (list.length <= limit ? list : Array.from({ length: limit }, (_, i) => list[Math.floor((i * list.length) / limit)]));

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function startApp(cmd, cwd, port, ms) {
  const child = spawn(cmd, { cwd, shell: true, detached: true, stdio: 'ignore', env: { ...process.env, PORT: String(port) } });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 300))) {
    if (child.exitCode !== null) return { child, url, up: false };
    try {
      await fetch(url, { signal: AbortSignal.timeout(1000) });
      return { child, url, up: true };
    } catch {}
  }
  return { child, url, up: false };
}
const stopApp = async (child) => {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
  if (child.exitCode === null && !child.signalCode) await new Promise((r) => child.once('exit', r));
};

// Run the app from a private copy (node_modules linked, never copied), once unchanged and once per mutant.
export async function mutate({ nest, recording, start, route, limit = 8, legacyUrl, heldOut, capture = [], startTimeout = 90_000, log = console.log }) {
  const src = path.join(nest, 'src');
  if (!fs.existsSync(src)) throw new Error(`${src} not found`);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-anything-mutate-'));
  try {
    fs.cpSync(nest, copy, { recursive: true, filter: (f) => !/(^|[/\\])(node_modules|\.git|dist)$/.test(f) });
    if (fs.existsSync(path.join(nest, 'node_modules'))) fs.symlinkSync(path.resolve(nest, 'node_modules'), path.join(copy, 'node_modules'), 'dir');
    // Fixed seed: a mutant is detected or not by the same requests as the baseline.
    // bail: stop at the first difference; a mutant that hangs (an endless loop) is caught by the first timeout,
    // instead of every remaining case waiting for its own.
    const opts = { recording, route, legacy: legacyUrl, heldOut, seed: 1, capture, bail: true }; // capture: generated ids, as in gate

    const run = async () => {
      const app = await startApp(start, copy, await freePort(), startTimeout);
      try {
        if (!app.up) return { up: false };
        const r = await gate({ ...opts, target: app.url });
        return { up: true, matched: r.failures.length === 0, failures: r.failures.length, total: r.total };
      } finally {
        await stopApp(app.child);
      }
    };

    log('baseline: the unchanged port must pass');
    const base = await run();
    if (!base.up) throw new Error(`the app did not start from the copy with: ${start} (it must listen on $PORT)`);
    if (!base.matched) throw new Error(`the unchanged port does not pass (${base.failures} failure(s)); run gate first`);

    const all = mutationSites(path.join(copy, 'src'));
    const picked = spread(all, limit);
    log(`${all.length} mutation sites, trying ${picked.length}`);
    const results = [];
    for (const m of picked) {
      const file = path.join(copy, 'src', m.file);
      const original = fs.readFileSync(file, 'utf8');
      const lines = original.split('\n');
      lines[m.line - 1] = lines[m.line - 1].replace(m.re, m.rep);
      fs.writeFileSync(file, lines.join('\n'));
      let outcome;
      try {
        const r = await run();
        outcome = !r.up ? 'invalid' : r.matched ? 'surviving' : 'detected';
        results.push({ file: m.file, line: m.line, from: m.from, to: m.to, outcome, failures: r.failures });
      } finally {
        fs.writeFileSync(file, original);
      }
      log(`  ${outcome.padEnd(9)} src/${m.file}:${m.line}  ${m.to}`);
    }
    const count = (o) => results.filter((r) => r.outcome === o).length;
    const valid = results.length - count('invalid');
    return { ok: valid > 0 && count('surviving') === 0, sites: all.length, tried: results.length, detected: count('detected'), surviving: count('surviving'), invalid: count('invalid'), results };
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}
