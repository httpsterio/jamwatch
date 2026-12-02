#!/usr/bin/env node
// One run: fetch jam entries, append a snapshot, render the scoreboard card, create/update today's Discord message.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFonts } from './fonts.js'; // first: registers fonts before any canvas exists
import { renderCard } from './card.js';
import { fetchEntries, computeSnapshot, GAME_ID, VOTING_ENDS, STOP_AFTER } from './ranks.js';
import { readSnapshots, dayBaseline, buildCard } from './digest.js';
import { createMessage, editMessage, DiscordError } from './discord.js';
import { hkDate } from './time.js';
import { fakeHistory } from './fake.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.JAMWATCH_DATA_DIR || path.join(ROOT, 'data');
const SNAPSHOTS = path.join(DATA, 'snapshots.jsonl');
const STATE = path.join(DATA, 'state.json');
const CHART = path.join(DATA, 'chart.png');

const USAGE = `usage: jamwatch.js [--now] [--dry-run] [--fake-history]
  --now           one normal run (the default)
  --dry-run       fetch and record a snapshot, but write data/chart.png instead of posting
  --fake-history  render data/chart.png from made-up multi-day data; no fetch, no writes, no posting`;
const args = new Set(process.argv.slice(2));
for (const a of args) {
  if (!['--dry-run', '--now', '--fake-history'].includes(a)) {
    console.error(`unknown argument: ${a}\n${USAGE}`);
    process.exit(2);
  }
}
const FAKE = args.has('--fake-history');
const DRY_RUN = args.has('--dry-run') || FAKE;

const log = (...m) => console.log(...m);

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; }
}

function writeState(state) {
  const tmp = `${STATE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, STATE);
}

async function main() {
  const fontProblems = checkFonts();
  for (const p of fontProblems) console.error(`font problem: ${p}`);

  const now = new Date();
  let snap, snapshots;

  if (FAKE) {
    snapshots = fakeHistory(now);
    snap = snapshots.at(-1);
    log(`fake history: ${snapshots.length} made-up snapshots, nothing fetched or written`);
  } else {
    if (now.getTime() >= STOP_AFTER) {
      log(`voting ended ${new Date(VOTING_ENDS).toISOString()}; not fetching. ` +
          'Disable the timer: sudo systemctl disable --now jamwatch.timer');
      return 0;
    }
    let data;
    try {
      data = await fetchEntries();
    } catch (err) {
      console.error(`fetch failed, nothing written: ${err.message}`);
      return 1;
    }
    snap = computeSnapshot(data, now);
    if (!snap) {
      console.error(`game ${GAME_ID} not found among ${data.jam_games.length} entries, nothing written`);
      return 1;
    }
    fs.mkdirSync(DATA, { recursive: true });
    fs.appendFileSync(SNAPSHOTS, JSON.stringify(snap) + '\n');
    log(`snapshot: rated #${snap.rated_rank}/${snap.total}, karma #${snap.karma_rank}, ` +
        `${snap.rating_count} ratings, coolness ${snap.coolness}, median ${snap.jam_median_ratings}`);
    snapshots = readSnapshots(SNAPSHOTS);
  }

  const today = hkDate(now);
  const base = dayBaseline(snapshots, today) ?? snap;
  const png = renderCard(buildCard(snap, base, snapshots, now));

  if (DRY_RUN) {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(CHART, png);
    log(`dry run: card written to ${CHART} (${png.length} bytes)`);
    return fontProblems.length ? 1 : 0;
  }

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.error('DISCORD_WEBHOOK_URL is not set (see .env.example)');
    return 1;
  }

  const state = readState();
  if (state.date === today && state.message_id) {
    try {
      const msg = await editMessage(webhook, state.message_id, png);
      const files = (msg.attachments ?? []).map((a) => a.id).join(', ');
      log(`edited message ${msg.id}: ${msg.attachments?.length ?? 0} attachment(s) [${files}]`);
      if ((msg.attachments?.length ?? 0) !== 1) console.warn('expected exactly one attachment after edit');
      return 0;
    } catch (err) {
      if (!(err instanceof DiscordError && err.status === 404)) throw err;
      console.warn(`message ${state.message_id} is gone (404), posting a new one`);
    }
  }
  const msg = await createMessage(webhook, png);
  writeState({ date: today, message_id: msg.id });
  log(`posted new message ${msg.id} for ${today}`);
  return 0;
}

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}

main().then(
  (code) => process.exit(code),
  (err) => { console.error(err.stack ?? err); process.exit(1); },
);
