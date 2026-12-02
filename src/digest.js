// Shared between the hourly run and one-off scripts: snapshot loading and card data.
import fs from 'node:fs';
import { VOTING_STARTS, VOTING_ENDS } from './ranks.js';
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

const withSuffix = (text, suffix) => (suffix ? `${text} ${suffix}` : text);

function rankDelta(now, start, suffix) {
  const d = start - now; // lower rank number = better
  if (d === 0) return { kind: 'same', text: withSuffix('=', suffix) };
  return d > 0 ? { kind: 'up', text: withSuffix(`${d}`, suffix) } : { kind: 'down', text: withSuffix(`${-d}`, suffix) };
}

function countDelta(now, start, suffix) {
  const d = now - start;
  if (d === 0) return { kind: 'same', text: withSuffix('=', suffix) };
  return d > 0 ? { kind: 'plus', text: withSuffix(`+${d}`, suffix) } : { kind: 'minus', text: withSuffix(`−${-d}`, suffix) };
}

function tiles(snap, base, suffix) {
  return [
    { label: 'Most rated', value: `#${snap.rated_rank}`, color: '#F5C74A', delta: rankDelta(snap.rated_rank, base.rated_rank, suffix) },
    { label: 'Karma', value: `#${snap.karma_rank}`, color: '#C3A6FF', delta: rankDelta(snap.karma_rank, base.karma_rank, suffix) },
    { label: 'Ratings', value: `${snap.rating_count}`, color: '#F4F1FF', delta: countDelta(snap.rating_count, base.rating_count, suffix) },
  ];
}

/**
 * The daily strip: today's values with changes since midnight, sparkline of today (00:00-24:00).
 * `snapshots` is the full history up to `now`; `now` is the time of the latest snapshot shown.
 */
export function buildDailyStrip(snapshots, now) {
  const day = hkDate(now);
  const snap = snapshots.at(-1);
  const base = dayBaseline(snapshots, day) ?? snap;
  const start = hkMidnight(now);
  return {
    title: 'Today',
    subtitle: hkTitleDate(now),
    updated: hkTime(now),
    tiles: tiles(snap, base, ''),
    spark: {
      snapshots: snapshots.filter((s) => hkDate(new Date(s.ts)) === day),
      range: [start, hkNextMidnight(start)],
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
    title: 'Voting period',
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

const escapeMd = (s) => s.replace(/[\\[\]*_~`|]/g, (c) => `\\${c}`); // chars that change formatting inside link text

/** The "Rate these next" message: plain Discord markdown, one line per game, links to rating pages. */
export function buildRateText(toRate, updatedAt) {
  if (!toRate?.games?.length) return '**Rate these next**\nNo list yet; it appears after the next successful fetch.';
  const lines = toRate.games.map((g, i) => {
    const r = g.rating_count === 1 ? '1 rating' : `${g.rating_count} ratings`;
    return `${i + 1}. [${escapeMd(g.title)}](<${g.url}>) · ${r}`;
  });
  return [
    '**Rate these next**',
    'Every game you rate raises our karma. These need ratings most:',
    ...lines,
    `-# Updated ${hkTime(updatedAt)} · itch's own karma order: authors who rate a lot but have few ratings come first`,
  ].join('\n');
}
