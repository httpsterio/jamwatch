#!/usr/bin/env node
// Render any day's cards locally from stored snapshots (past days aren't kept in the Discord channel).
// usage: node scripts/render-day.js <YYYY-MM-DD>
//   Writes data/day-<date>.png (that day's strip as its last hourly run left it) and
//   data/overall-<date>.png (the voting-period card as of that moment). Fetches and posts nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFonts } from '../src/fonts.js'; // first: registers fonts before any canvas exists
import { renderCard, renderStrip } from '../src/card.js';
import { readSnapshots, buildDailyStrip, buildOverallCard } from '../src/digest.js';
import { hkDate } from '../src/time.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.JAMWATCH_DATA_DIR || path.join(ROOT, 'data');

const day = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) {
  console.error('usage: node scripts/render-day.js <YYYY-MM-DD>');
  process.exit(2);
}

const problems = checkFonts();
if (problems.length) {
  for (const p of problems) console.error(`font problem: ${p}`);
  process.exit(1);
}

const upToDay = readSnapshots(path.join(DATA, 'snapshots.jsonl')).filter((s) => hkDate(new Date(s.ts)) <= day);
const snap = upToDay.at(-1);
if (!snap || hkDate(new Date(snap.ts)) !== day) {
  console.error(`no snapshots on ${day}`);
  process.exit(1);
}
const at = new Date(snap.ts);
const dayFile = path.join(DATA, `day-${day}.png`);
const overallFile = path.join(DATA, `overall-${day}.png`);
fs.writeFileSync(dayFile, renderStrip(buildDailyStrip(upToDay, at)));
fs.writeFileSync(overallFile, renderCard(buildOverallCard(upToDay, at)));
console.log(`${day} as of ${snap.ts}: rated #${snap.rated_rank}, karma #${snap.karma_rank}, ${snap.rating_count} ratings`);
console.log(`wrote ${dayFile}\nwrote ${overallFile}`);
