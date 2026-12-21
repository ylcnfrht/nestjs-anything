// ported from: Infrastructure/ConduitContext.cs (UTC timestamps), Features/Articles/Create.cs (DateTime.UtcNow)
// Timestamps as the database stores them ("2026-12-18 12:20:32.284948", 7 fraction digits at most, trailing zeros
// dropped) and as clients get them ("2026-12-18T12:20:32.284948Z"). Microsecond clock, strictly increasing: lists
// sort by creation time.
const startUs = BigInt(Date.now()) * 1000n;
const startHr = process.hrtime.bigint();
let lastUs = 0n;

export function utcNow(): string {
  let us = startUs + (process.hrtime.bigint() - startHr) / 1000n;
  if (us <= lastUs) us = lastUs + 1n;
  lastUs = us;
  const iso = new Date(Number(us / 1000n)).toISOString().slice(0, 19).replace('T', ' ');
  const fraction = ((us % 1_000_000n) * 10n).toString().padStart(7, '0').replace(/0+$/, '');
  return fraction ? `${iso}.${fraction}` : iso;
}
export const toJsonTime = (stored: string) => stored.replace(' ', 'T') + 'Z';
