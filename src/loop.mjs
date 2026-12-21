import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { port } from './port.mjs';
import { gate } from './gate.mjs';
import { HINTS } from './compare.mjs';
import { lockFile } from './integrity.mjs';
import { appendEvent, gateSummary } from './confidence.mjs';

// claude and codex are run headless with the prompt on stdin; anything else is a shell command that reads stdin.
export function agentCommand(agent, model) {
  if (agent === 'claude') return ['claude', ['-p', '--permission-mode', 'acceptEdits', ...(model ? ['--model', model] : [])]];
  if (agent === 'codex') return ['codex', ['exec', '--full-auto', ...(model ? ['-m', model] : []), '-']];
  return [agent, [], { shell: true }];
}

function runAgent(agent, model, prompt, cwd) {
  const [cmd, args, extra = {}] = agentCommand(agent, model);
  const r = spawnSync(cmd, args, { cwd, input: prompt, stdio: ['pipe', 'inherit', 'inherit'], maxBuffer: 1 << 26, ...extra });
  if (r.error) throw new Error(`could not start ${cmd}: ${r.error.message}`);
  return r.status ?? 1;
}

// What the agent must not change: the recording and everything that says how it is compared.
function fingerprint(recording) {
  const h = crypto.createHash('sha256');
  for (const f of [recording, lockFile(recording), `${recording}.noise.json`]) h.update(f).update(fs.existsSync(f) ? fs.readFileSync(f) : '-');
  return h.digest('hex');
}

// The failing gate, as the agent should read it: distinct differences with one example each, then failed checks.
export function feedback(result) {
  const lines = [`${result.passed}/${result.total} recorded cases match.`];
  for (const g of result.groups.slice(0, 8)) {
    const f = g.example;
    lines.push(
      `- ${g.kind}${g.class && g.class !== g.kind ? ` (${g.class})` : ''} at ${g.at}, ${g.count} case(s)${f.heldOut ? ', on a fresh request the recording does not have' : ''}. Example: ${f.method} ${f.url}: expected ${JSON.stringify(f.diff.expected)}, got ${JSON.stringify(f.diff.got)}.${HINTS[g.class] ? ` ${HINTS[g.class]}` : ''}`,
    );
  }
  for (const k of result.checks.filter((k) => k.status === 'fail')) lines.push(`- check ${k.name} failed: ${k.detail}`);
  return lines.join('\n');
}

async function waitUp(target, ms = 60_000, child) {
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 300))) {
    if (child && child.exitCode !== null) throw new Error(`--start command exited with code ${child.exitCode}`);
    try {
      await fetch(target, { signal: AbortSignal.timeout(1000) });
      return;
    } catch {}
  }
  throw new Error(`${target} did not answer within ${ms / 1000}s`);
}

function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
}

// port -> agent -> (re)start Nest -> gate -> feed the differences back, for up to `rounds` turns.
// Stops early on a pass, on two identical failures in a row, or if the agent touched the recording.
export async function portLoop({ route, legacy, nest, recording, agent, model, rounds = 3, target, start, legacyUrl, heldOut, log = console.log, ...stack }) {
  const { task } = port({ route, legacy, nest, recording, ...stack });
  if (!agent) return { ok: true, status: 'task-written' };
  if (!target || !recording) {
    // Without a running Nest app to check, this is a single hand-off, as before.
    const code = runAgent(agent, model, task, nest);
    log(`agent finished (exit ${code}); pass --target <nest url> --recording <file> to have it checked and retried`);
    return { ok: code === 0, status: 'unchecked' };
  }
  const before = fingerprint(recording);
  const run = `${Date.now().toString(36)}`;
  const routeKey = `${route.method} ${route.path}`;
  const event = (e) => {
    try {
      appendEvent({ run, route: routeKey, agent, model: model ?? null, rounds, ...e });
    } catch {}
  };
  const finish = (r) => (event({ type: 'done', status: r.status, round: r.round, reason: r.reason ?? null }), r);
  event({ type: 'start' });
  let prompt = task;
  let last = null;
  let child = null;
  try {
    for (let round = 1; round <= rounds; round++) {
      log(`\n== round ${round}/${rounds}: ${agent}${model ? ` (${model})` : ''}`);
      event({ type: 'round', round, phase: 'agent' });
      runAgent(agent, model, prompt, nest);
      if (fingerprint(recording) !== before) return finish({ ok: false, status: 'tampered', round, reason: 'the agent changed the recording, its lock or its noise file' });
      event({ type: 'round', round, phase: 'gate' });
      if (start) {
        stopChild(child);
        child = spawn(start, { cwd: nest, shell: true, detached: true, stdio: 'ignore' });
        await new Promise((r) => setTimeout(r, 500));
      } else await new Promise((r) => setTimeout(r, 2000)); // watch mode: give the rebuild a moment
      await waitUp(target, 60_000, child);
      const result = await gate({ recording, target, route, nest, legacy: legacyUrl, heldOut });
      log(`gate: ${result.passed}/${result.total} cases match${result.ok ? ', all checks pass' : ''}`);
      const fb = result.ok ? '' : feedback(result);
      event({ type: 'gate', round, ...gateSummary(result), feedback: fb });
      if (result.ok) return finish({ ok: true, status: 'passed', round, result });
      log(fb);
      if (fb === last) return finish({ ok: false, status: 'no-progress', round, result });
      last = fb;
      prompt = `${task}\n\n## Your last port does not pass yet. Fix it\n\n${fb}\n`;
    }
    return finish({ ok: false, status: 'out-of-rounds', round: rounds });
  } finally {
    stopChild(child);
  }
}
