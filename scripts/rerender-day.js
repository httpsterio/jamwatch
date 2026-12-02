#!/usr/bin/env node
// One-off: re-render a past day's daily card from that day's snapshots and replace the image on that day's message.
// usage: node scripts/rerender-day.js <YYYY-MM-DD> <message_id> [--dry-run]
//   The card shows the day as its final hourly run left it: snapshots up to the end of that Helsinki day,
//   "Updated" = that day's last snapshot. Nothing is fetched or written to snapshots/state.
//   --dry-run writes data/rerender-<date>.png instead of editing the message.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFonts } from '../src/fonts.js'; // first: registers fonts before any canvas exists
import { renderCard } from '../src/card.js';
import { readSnapshots, dayBaseline, buildDailyCard } from '../src/digest.js';
import { editMessage } from '../src/discord.js';
import { hkDate } from '../src/time.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.JAMWATCH_DATA_DIR || path.join(ROOT, 'data');

const [day, messageId] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const dryRun = process.argv.includes('--dry-run');
if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') || !/^\d+$/.test(messageId ?? '')) {
  console.error('usage: node scripts/rerender-day.js <YYYY-MM-DD> <message_id> [--dry-run]');
  process.exit(2);
}

const problems = checkFonts();
if (problems.length) {
  for (const p of problems) console.error(`font problem: ${p}`);
  process.exit(1);
}

const all = readSnapshots(path.join(DATA, 'snapshots.jsonl'));
const upToDay = all.filter((s) => hkDate(new Date(s.ts)) <= day);
const snap = upToDay.at(-1);
if (!snap || hkDate(new Date(snap.ts)) !== day) {
  console.error(`no snapshots on ${day}`);
  process.exit(1);
}
const at = new Date(snap.ts);
const base = dayBaseline(upToDay, day);
const png = renderCard(buildDailyCard(upToDay, at));
console.log(`${day}: ${upToDay.length} snapshots, last ${snap.ts}: rated #${snap.rated_rank}, ` +
  `karma #${snap.karma_rank}, ${snap.rating_count} ratings (day start: #${base.rated_rank}, #${base.karma_rank}, ${base.rating_count})`);

if (dryRun) {
  const out = path.join(DATA, `rerender-${day}.png`);
  fs.writeFileSync(out, png);
  console.log(`dry run: wrote ${out}`);
} else {
  process.loadEnvFile(path.join(ROOT, '.env'));
  const msg = await editMessage(process.env.DISCORD_WEBHOOK_URL, messageId, png, 'daily.png');
  console.log(`edited message ${msg.id}: ${msg.attachments.length} attachment(s), ${msg.embeds.length} embed(s), ` +
    `content ${JSON.stringify(msg.content)}`);
}
