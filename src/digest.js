// Shared between the hourly run and one-off scripts: snapshot loading and card data.
import fs from 'node:fs';
import { GAME_TITLE } from './ranks.js';
import { hkDate, hkTime, hkTitleDate } from './time.js';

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

function rankDelta(now, start) {
  const d = start - now; // lower rank number = better
  if (d === 0) return { kind: 'same', text: '= today' };
  return d > 0 ? { kind: 'up', text: `${d} today` } : { kind: 'down', text: `${-d} today` };
}

function countDelta(now, start) {
  const d = now - start;
  if (d === 0) return { kind: 'same', text: '= today' };
  return d > 0 ? { kind: 'plus', text: `+${d} today` } : { kind: 'minus', text: `−${-d} today` };
}

/** Card data for `snap`, with deltas against `base` and the chart drawn from `snapshots`. */
export function buildCard(snap, base, snapshots, now) {
  return {
    title: GAME_TITLE,
    date: hkTitleDate(now),
    updated: hkTime(now),
    total: snap.total,
    snapshots,
    now,
    tiles: [
      { label: 'Most rated', value: `#${snap.rated_rank}`, color: '#F5C74A', delta: rankDelta(snap.rated_rank, base.rated_rank) },
      { label: 'Karma', value: `#${snap.karma_rank}`, color: '#C3A6FF', delta: rankDelta(snap.karma_rank, base.karma_rank) },
      { label: 'Ratings', value: `${snap.rating_count}`, color: '#F4F1FF', delta: countDelta(snap.rating_count, base.rating_count) },
    ],
  };
}
