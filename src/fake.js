// Made-up snapshot history for previewing the card (--fake-history). Deterministic.
const HOUR = 3600e3;

export function fakeHistory(now, days = 4) {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const end = now.getTime();
  const out = [];
  let rated = 14, karma = 61, ratings = 2;
  for (let t = end - days * 24 * HOUR; t <= end; t += HOUR) {
    if (rand() < 0.35) ratings += 1;
    rated = Math.max(1, Math.round(rated - (rand() < 0.3 ? 1 : 0) + (rand() < 0.08 ? 1 : 0)));
    karma = Math.max(1, Math.round(karma + (rand() - 0.62) * 4));
    out.push({ ts: new Date(t).toISOString(), total: 860, rated_rank: rated, karma_rank: karma, rating_count: ratings });
  }
  // A clump of manual test runs a couple of minutes apart: the chart should collapse these into one point.
  const clumpAt = out.length - 3;
  for (let i = 1; i <= 3; i++) {
    const s = out[clumpAt];
    out.splice(clumpAt + i, 0, { ...s, ts: new Date(Date.parse(s.ts) + i * 2 * 60e3).toISOString() });
  }
  return out;
}
