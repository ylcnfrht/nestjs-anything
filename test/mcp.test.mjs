import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function session(messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const replies = [];
    let buf = '';
    const want = messages.filter((m) => m.id !== undefined).length;
    child.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) replies.push(JSON.parse(buf.slice(0, i)));
      // JSON-RPC answers may arrive out of order: match them by id
      if (replies.length === want) child.kill(), resolve(replies.sort((a, b) => a.id - b.id));
    });
    child.on('error', reject);
    for (const m of messages) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
  });
}

test('mcp: stdout carries only JSON-RPC; tools list and a call work; unknown tools error', async () => {
  const [init, list, call, bad] = await session([
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name: 'analyze', arguments: { dir: fileURLToPath(new URL('../examples/express', import.meta.url)), framework: 'express' } } },
    { id: 4, method: 'tools/call', params: { name: 'nope' } },
  ]);
  assert.equal(init.result.serverInfo.name, 'nestjs-anything');
  assert.deepEqual(list.result.tools.map((t) => t.name), ['analyze', 'port_task', 'calibrate', 'gate', 'traps', 'mutate', 'confidence', 'filter', 'selftest']);
  assert.ok(list.result.tools.every((t) => t.inputSchema?.type === 'object' && t.description.length > 40));
  assert.equal(JSON.parse(call.result.content[0].text).length, 4);
  assert.equal(bad.error.code, -32602);
});
