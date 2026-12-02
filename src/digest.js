// Shared between the hourly run and one-off scripts: snapshot loading and card data.
import fs from 'node:fs';
import { GAME_TITLE, VOTING_STARTS, VOTING_ENDS } from './ranks.js';
import { hkDate, hkTime, hkTitleDate, hkShortDate, hkMidnight, hkNextMidnight } from './time.js';

export function readSnapshots(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .flatMap((l, i) => {
      try { return [JSON.parse(l)]; } catch { console.warn(`skipping bad snapshot line ${i + 1}`); return []; }
    });
}

/** Last snapshot from before the given Helsinki day, else the first one from that day. */
export function dayBaseline(snapshots, day) {
  let before = null;
  for (const s of snapshots) if (hkDate(new Date(s.ts)) < day) before = s;
  return before ?? snapshots.find((s) => hkDate(new Date(s.ts)) === day);
}

function rankDelta(now, start, suffix) {
  const d = start - now; // lower rank number = better
  if (d === 0) return { kind: 'same', text: `= ${suffix}` };
  return d > 0 ? { kind: 'up', text: `${d} ${suffix}` } : { kind: 'down', text: `${-d} ${suffix}` };
}

function countDelta(now, start, suffix) {
  const d = now - start;
  if (d === 0) return { kind: 'same', text: `= ${suffix}` };
  return d > 0 ? { kind: 'plus', text: `+${d} ${suffix}` } : { kind: 'minus', text: `−${-d} ${suffix}` };
}

function tiles(snap, base, suffix) {
  return [
    { label: 'Most rated', value: `#${snap.rated_rank}`, color: '#F5C74A', delta: rankDelta(snap.rated_rank, base.rated_rank, suffix) },
    { label: 'Karma', value: `#${snap.karma_rank}`, color: '#C3A6FF', delta: rankDelta(snap.karma_rank, base.karma_rank, suffix) },
    { label: 'Ratings', value: `${snap.rating_count}`, color: '#F4F1FF', delta: countDelta(snap.rating_count, base.rating_count, suffix) },
  ];
}

/**
 * The day's card: deltas since the day started, chart of that Helsinki day only (00:00-24:00).
 * `snapshots` is the full history up to `now`; `now` is the time of the latest snapshot shown.
 */
export function buildDailyCard(snapshots, now) {
  const day = hkDate(now);
  const snap = snapshots.at(-1);
  const base = dayBaseline(snapshots, day) ?? snap;
  const start = hkMidnight(now);
  return {
    variant: 'daily',
    progress: null,
    title: GAME_TITLE,
    subtitle: hkTitleDate(now),
    updated: hkTime(now),
    total: snap.total,
    tiles: tiles(snap, base, 'today'),
    chart: {
      snapshots: snapshots.filter((s) => hkDate(new Date(s.ts)) === day),
      range: [start, hkNextMidnight(start)],
      band: null,
    },
  };
}

/**
 * The whole-voting-period card: deltas since the first snapshot, chart on a fixed voting-period axis
 * with today shaded.
 */
export function buildOverallCard(snapshots, now) {
  const DAY = 24 * 3600e3;
  const days = Math.round((VOTING_ENDS - VOTING_STARTS) / DAY);
  const day = Math.min(days, Math.max(1, Math.floor((now - VOTING_STARTS) / DAY) + 1));
  const snap = snapshots.at(-1);
  const first = snapshots[0];
  return {
    variant: 'overall',
    progress: (now - VOTING_STARTS) / (VOTING_ENDS - VOTING_STARTS),
    title: GAME_TITLE,
    subtitle: `Day ${day} of ${days}`,
    updated: `${hkTitleDate(now)}, ${hkTime(now)}`,
    total: snap.total,
    tiles: tiles(snap, first, `since ${hkShortDate(new Date(first.ts))}`),
    chart: {
      snapshots,
      range: [VOTING_STARTS, VOTING_ENDS],
      band: [hkMidnight(now), now.getTime()],
      resolution: 3 * 3600e3,
      area: true,
    },
  };
}
