// Made-up snapshot history for previewing the cards (--fake-history). Deterministic.
// Covers the whole voting period (the bot starting a day late, like the real one) up to just before the end.
import { VOTING_STARTS, VOTING_ENDS } from './ranks.js';

const HOUR = 3600e3;

export function fakeHistory() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const start = VOTING_STARTS + 25.5 * HOUR;
  const end = VOTING_ENDS - 0.6 * HOUR;
  const snapshots = [];
  let rated = 14, karma = 61, ratings = 2;
  for (let t = start; t <= end; t += HOUR) {
    if (rand() < 0.3) ratings += 1;
    rated = Math.max(1, rated - (rand() < 0.06 ? 1 : 0) + (rand() < 0.03 ? 1 : 0));
    karma = Math.max(1, Math.round(karma + (rand() - 0.58) * 3));
    snapshots.push({ ts: new Date(t).toISOString(), total: 860, rated_rank: rated, karma_rank: karma, rating_count: ratings });
  }
  // A clump of manual test runs a couple of minutes apart: the charts should collapse these into one point.
  const at = snapshots.length - 3;
  for (let i = 1; i <= 3; i++) {
    const s = snapshots[at];
    snapshots.splice(at + i, 0, { ...s, ts: new Date(Date.parse(s.ts) + i * 2 * 60e3).toISOString() });
  }
  return { snapshots, now: new Date(Date.parse(snapshots.at(-1).ts)) };
}
