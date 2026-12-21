// The dashboard's numbers in the terminal: `nestjs-anything status [--watch]`.
import { snapshot } from './ui.mjs';

const C = { g: 32, r: 31, y: 33, b: 34, m: 35, d: 2, B: 1 };
const paint = (on) => (k, s) => (on ? `\x1b[${C[k]}m${s}\x1b[0m` : String(s));
const ST_COL = { ported: 'g', passing: 'g', failing: 'r', recorded: 'b', 'no-case': 'y', waived: 'd' };
const pct = (v) => (v == null ? '–' : `${v}%`);
const bar = (v, w, c) => {
  const n = Math.round(((v ?? 0) / 100) * w);
  return c(v >= 100 ? 'g' : v >= 80 ? 'y' : 'r', '█'.repeat(n)) + c('d', '░'.repeat(w - n));
};

export function renderStatus(s, { color = false, width = 100, routes = 30, recent = 6 } = {}) {
  const c = paint(color);
  const p = s.progress ?? {};
  const R = p.routes ?? { total: 0, ported: 0, failing: 0, waived: 0 };
  const fw = (s.stack ?? []).find?.((r) => r.layer === 'Framework')?.from;
  const g = s.lastGate;
  const out = [];
  out.push(`${c('B', `${fw || 'legacy'} → NestJS`)}  ${bar(p.migrated, 24, c)} ${c('B', pct(p.migrated))} migrated · ${R.ported}/${R.total - (R.waived ?? 0)} routes ported` + (R.failing ? ` · ${c('r', `${R.failing} failing`)}` : ''));
  out.push(`${c('d', 'stage')}  ${s.stage ?? '–'}` + (g ? `  ·  last gate ${g.ok ? c('g', `passed ${g.passed}/${g.total}`) : c('r', `failed ${g.passed}/${g.total}`)}` : ''));
  const rec = s.recording;
  const tiles = [
    ['routes', R.total || '–'],
    ['recorded', rec ? `${rec.cases}${rec.locked != null ? ' locked' : ''}` : '–'],
    ['traps', rec?.counts?.trap ?? '–'],
    ['cases', p.cases ? `${p.cases.passed}/${p.cases.total}` : '–'],
    ['held-out', p.heldOut ? `${p.heldOut.ok}/${p.heldOut.total}` : '–'],
    ['mutants', p.mutate ? `${p.mutate.detected}/${p.mutate.total}` : '–'],
    ['on Nest', p.door ? `${p.door.pct}%` : '–'],
  ];
  out.push(tiles.map(([k, v]) => `${c('d', k)} ${c('B', v)}`).join('   '));
  const rows = s.routes ?? [];
  if (rows.length) {
    out.push('');
    const order = { failing: 0, recorded: 1, 'no-case': 2, passing: 3, ported: 4, waived: 5 };
    const sorted = [...rows].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
    const pw = Math.min(56, Math.max(...rows.map((r) => r.path.length)));
    for (const r of sorted.slice(0, routes)) {
      const path = r.path.length > pw ? r.path.slice(0, pw - 1) + '…' : r.path.padEnd(pw);
      out.push(`  ${r.method.padEnd(7)} ${path}  ${c(ST_COL[r.status] ?? 'd', r.status.padEnd(8))} ${c('d', `${r.cases} case${r.cases === 1 ? '' : 's'}`)}`);
    }
    if (sorted.length > routes) out.push(c('d', `  … ${sorted.length - routes} more`));
  }
  const act = [...(s.activity ?? [])].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, recent);
  if (act.length) {
    out.push('');
    for (const a of act) out.push(`  ${c('d', String(a.at).slice(11, 16))} ${c('m', a.kind.padEnd(4))} ${(a.text ?? a.file ?? '').slice(0, width - 14)}`);
  }
  return out.join('\n');
}

export function printStatus(opts, { watch = false, interval = 2000 } = {}) {
  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  process.stdout.on('error', () => process.exit(0)); // closed pipe (| head) ends the watch quietly
  const draw = () => {
    const text = renderStatus(snapshot(opts), { color, width: process.stdout.columns || 100 });
    process.stdout.write(watch ? `\x1b[H\x1b[2J${text}\n\n${color ? '\x1b[2m' : ''}refreshing every ${interval / 1000}s · Ctrl+C to stop${color ? '\x1b[0m' : ''}\n` : text + '\n');
  };
  draw();
  if (watch) setInterval(draw, interval);
}
