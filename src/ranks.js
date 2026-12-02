export const JAM_URL = 'https://itch.io/jam/417834/entries.json';
export const GAME_ID = 5481927; // Redshift Transit. Match on id, never title.
export const GAME_TITLE = 'Redshift Transit';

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
