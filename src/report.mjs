import { targetUrl } from './lib.mjs';
const CURL_SKIP = new Set(['host', 'content-length', 'connection', 'accept-encoding', 'user-agent', 'accept', 'accept-language', 'sec-fetch-mode']);
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export function toCurl(target, c) {
  if (c.type === 'socketio') return `# socket.io ${new URL(c.url, target)}: ${c.packets.filter((p) => p.dir === 'out').length} client packet(s) to send, ${c.packets.filter((p) => p.dir === 'in').length} expected back`;
  if (c.type === 'ws') {
    const u = new URL(c.url, target);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return `# WebSocket ${u}: ${c.messages.filter((m) => m.dir === 'out').length} client message(s) to send, ${c.messages.filter((m) => m.dir === 'in').length} expected back`;
  }
  const parts = ['curl', c.response?.events ? '-iN' : '-i', '-X', c.method, sq(targetUrl(c.url, target))];
  for (const [k, v] of Object.entries(c.headers ?? {})) if (!CURL_SKIP.has(k.toLowerCase())) parts.push('-H', sq(`${k}: ${v}`));
  if (c.body) parts.push('--data-raw', sq(c.body));
  else if (c.bodyBase64) parts.push(`# binary body (${Buffer.from(c.bodyBase64, 'base64').length} bytes) omitted`);
  return parts.join(' ');
}

const x = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]);
const diffText = (d) => `at ${d.at}: expected ${JSON.stringify(d.expected)}, got ${JSON.stringify(d.got)}`;

export function toJunit(result) {
  const replay = result.cases
    .map((c) => {
      const name = x(`${c.method} ${c.url} (case ${c.line})`);
      const cls = x(`${c.method} ${c.url.split('?')[0]}`);
      return c.diff
        ? `    <testcase classname="${cls}" name="${name}"><failure type="${x(c.diff.kind)}" message="${x(diffText(c.diff))}">${x(c.curl)}</failure></testcase>`
        : `    <testcase classname="${cls}" name="${name}"/>`;
    })
    .join('\n');
  const checks = result.checks
    .map((k) => {
      const body = k.status === 'fail' ? `<failure message="${x(k.detail)}"/>` : k.status === 'warn' ? `<system-out>${x(k.detail)}</system-out>` : '';
      return `    <testcase classname="checks" name="${x(k.name)}">${body}</testcase>`;
    })
    .join('\n');
  const failedChecks = result.checks.filter((k) => k.status === 'fail').length;
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="nestjs-anything gate" tests="${result.total + result.checks.length}" failures="${result.failures.length + failedChecks}">
  <testsuite name="replay" tests="${result.total}" failures="${result.failures.length}">
${replay}
  </testsuite>
  <testsuite name="checks" tests="${result.checks.length}" failures="${failedChecks}">
${checks}
  </testsuite>
</testsuites>
`;
}

export function toHtml(result, { target, recording }) {
  const ok = result.failures.length === 0 && !result.checks.some((k) => k.status === 'fail') && result.total > 0;
  const checks = result.checks.map((k) => `<li class="${k.status}"><b>${k.status}</b> ${x(k.name)}: ${x(k.detail)}</li>`).join('');
  const fails = result.failures
    .map(
      (f, i) => `<article>
  <h3>${x(f.method)} ${x(f.url)} <span class="tag">${x(f.diff.kind)}</span> <small>case ${f.line}</small></h3>
  <p class="diff">at <code>${x(f.diff.at)}</code>: expected <code>${x(JSON.stringify(f.diff.expected))}</code>, got <code>${x(JSON.stringify(f.diff.got))}</code></p>
  <div class="curl"><pre id="c${i}">${x(f.curl)}</pre><button data-c="c${i}">Copy as curl</button></div>
</article>`,
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>nestjs-anything gate: ${result.passed}/${result.total}</title>
<style>
body{margin:0;font:15px/1.55 system-ui,sans-serif;background:#0d0f14;color:#e8ebf1}main{max-width:960px;margin:0 auto;padding:32px 20px}
h1{margin:0 0 4px;font-size:26px}.meta{color:#9aa3b5;margin:0 0 24px}.verdict{display:inline-block;padding:4px 12px;border-radius:6px;font-weight:700;background:${ok ? '#14532d' : '#7f1d1d'}}
ul{list-style:none;padding:0}li{padding:6px 10px;border-left:3px solid #3a4150;margin:4px 0;background:#141821}li.pass{border-color:#3ecf8e}li.warn{border-color:#f5b14c}li.fail{border-color:#ff4d73}
article{background:#141821;border:1px solid #262d3b;border-radius:10px;padding:14px 16px;margin:12px 0}h3{margin:0 0 6px;font-size:15px;font-family:ui-monospace,Menlo,monospace}
.tag{font:600 11px system-ui;text-transform:uppercase;background:#3a1420;color:#ff4d73;padding:2px 6px;border-radius:4px}small{color:#9aa3b5}code,pre{font-family:ui-monospace,Menlo,monospace}
.curl{display:flex;gap:8px;align-items:flex-start}pre{flex:1;margin:0;padding:10px;background:#0a0c10;border-radius:6px;overflow-x:auto;font-size:12.5px}
button{background:#e0234e;color:#fff;border:0;border-radius:6px;padding:8px 10px;cursor:pointer;font-weight:600}
</style></head><body><main>
<h1>Gate report <span class="verdict">${ok ? 'passed' : 'failed'}</span></h1>
<p class="meta">${result.passed}/${result.total} cases match · target ${x(target)} · recording ${x(recording)} · ${x(new Date().toISOString())}</p>
<p class="meta">${result.loosened?.length ? `comparison loosened: ${x(result.loosened.join('; '))}` : 'comparison: exact'}</p>
<h2>Checks</h2><ul>${checks}</ul>
<h2>Failures (${result.failures.length})</h2>
${fails || '<p>None.</p>'}
</main>
<script>document.querySelectorAll('button[data-c]').forEach(b=>b.onclick=async()=>{await navigator.clipboard.writeText(document.getElementById(b.dataset.c).textContent);b.textContent='Copied';setTimeout(()=>b.textContent='Copy as curl',1500)})</script>
</body></html>
`;
}
