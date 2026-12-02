export const JAM_URL = 'https://itch.io/jam/417834/entries.json';
export const GAME_ID = 5481927; // Redshift Transit. Match on id, never title.
// From the jam page: submissions closed (voting opened) 2026-12-01 21:37 UTC,
// "Voting will end on January 1, 2027, at 13:37 PST" (23:37 Helsinki).
export const VOTING_STARTS = Date.parse('2026-12-01T21:37:00Z');
export const VOTING_ENDS = Date.parse('2027-01-01T21:37:00Z');
// Runs are allowed until shortly after the deadline so the extra 23:38 timer run can record final standings.
export const STOP_AFTER = VOTING_ENDS + 10 * 60e3;

const USER_AGENT =
  'jamwatch/1.0 (hourly ranking tracker for one GitHub Game Off 2026 entry; Node fetch)';

export async function fetchEntries() {
  const res = await fetch(JAM_URL, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`GET ${JAM_URL} -> HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.jam_games) || typeof data.generated_on !== 'number') {
    throw new Error('unexpected entries.json shape');
  }
  return data;
}

export const karmaScore = (e) =>
  Math.log(1 + e.coolness) - Math.log(1 + e.rating_count) / Math.log(5);

/** Competition rank: 1 + number of entries strictly better. */
function rankBy(entries, me, score) {
  const mine = score(me);
  let better = 0;
  for (const e of entries) if (score(e) > mine) better++;
  return 1 + better;
}

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Returns snapshot fields, or null if our game is not in the list. */
export function computeSnapshot(data, fetchedAt) {
  const entries = data.jam_games;
  const me = entries.find((e) => e.game?.id === GAME_ID);
  if (!me) return null;
  return {
    ts: fetchedAt.toISOString(),
    generated_on: data.generated_on,
    total: entries.length,
    rated_rank: rankBy(entries, me, (e) => e.rating_count),
    karma_rank: rankBy(entries, me, karmaScore),
    rating_count: me.rating_count,
    coolness: me.coolness,
    jam_median_ratings: median(entries.map((e) => e.rating_count)),
  };
}

/**
 * The entries that most need ratings, in itch's own karma order (the order its rating queue uses):
 * authors who rate a lot but have few ratings come first. Excludes our game. Rating any game raises
 * our karma by the same amount, so this picks where a rating helps most (and is likeliest returned).
 */
export function pickToRate(data, n = 5) {
  return data.jam_games
    .filter((e) => e.game?.id !== GAME_ID)
    .sort((a, b) => karmaScore(b) - karmaScore(a) || a.rating_count - b.rating_count)
    .slice(0, n)
    .map((e) => ({
      id: e.game.id,
      title: e.game.title,
      url: new URL(e.url, 'https://itch.io').href, // the entry's rating page
      rating_count: e.rating_count,
      coolness: e.coolness,
    }));
}
