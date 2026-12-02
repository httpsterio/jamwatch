#!/usr/bin/env node
// One run: fetch jam entries, append a snapshot, render the chart, create/update today's Discord digest.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchEntries, computeSnapshot, GAME_ID, GAME_TITLE, VOTING_ENDS, STOP_AFTER } from './ranks.js';
import { renderChart } from './chart.js';
import { createMessage, editMessage, DiscordError } from './discord.js';
import { hkDate, hkTime, hkTitleDate } from './time.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.JAMWATCH_DATA_DIR || path.join(ROOT, 'data');
const SNAPSHOTS = path.join(DATA, 'snapshots.jsonl');
const STATE = path.join(DATA, 'state.json');
const CHART = path.join(DATA, 'chart.png');

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
for (const a of args) {
  if (!['--dry-run', '--now'].includes(a)) {
    console.error(`unknown argument: ${a}\nusage: jamwatch.js [--now] [--dry-run]`);
    process.exit(2);
  }
}

const log = (...m) => console.log(...m);

function readSnapshots() {
  if (!fs.existsSync(SNAPSHOTS)) return [];
  return fs.readFileSync(SNAPSHOTS, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .flatMap((l, i) => {
      try { return [JSON.parse(l)]; } catch { console.warn(`skipping bad snapshot line ${i + 1}`); return []; }
    });
}

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; }
}

function writeState(state) {
  const tmp = `${STATE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, STATE);
}

/** Last snapshot from before today's Helsinki midnight, else the first one from today. */
function dayBaseline(snapshots, today) {
  let before = null;
  for (const s of snapshots) if (hkDate(new Date(s.ts)) < today) before = s;
  return before ?? snapshots.find((s) => hkDate(new Date(s.ts)) === today);
}

function rankDelta(now, start) {
  const d = start - now; // lower rank number = better
  if (d === 0) return '=';
  return d > 0 ? `▲${d}` : `▼${-d}`;
}

function countDelta(now, start) {
  const d = now - start;
  if (d === 0) return '=';
  return d > 0 ? `+${d}` : `−${-d}`;
}

const COLOR = { green: 0x57f287, red: 0xed4245, grey: 0x99aab5 };

function buildEmbed(snap, base, now) {
  const ratedOk = snap.rated_rank <= base.rated_rank;
  const karmaOk = snap.karma_rank <= base.karma_rank;
  const color = ratedOk && karmaOk ? COLOR.green : !ratedOk && !karmaOk ? COLOR.red : COLOR.grey;
  return {
    title: `${GAME_TITLE}: ${hkTitleDate(now)}`,
    color,
    fields: [
      { name: 'Most rated', value: `#${snap.rated_rank}  ${rankDelta(snap.rated_rank, base.rated_rank)} today`, inline: true },
      { name: 'Karma', value: `#${snap.karma_rank}  ${rankDelta(snap.karma_rank, base.karma_rank)} today`, inline: true },
      { name: 'Ratings', value: `${snap.rating_count}  ${countDelta(snap.rating_count, base.rating_count)} today`, inline: true },
    ],
    footer: { text: `Updated ${hkTime(now)}` },
  };
}

async function main() {
  const now = new Date();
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
  const snap = computeSnapshot(data, now);
  if (!snap) {
    console.error(`game ${GAME_ID} not found among ${data.jam_games.length} entries, nothing written`);
    return 1;
  }

  fs.mkdirSync(DATA, { recursive: true });
  fs.appendFileSync(SNAPSHOTS, JSON.stringify(snap) + '\n');
  log(`snapshot: rated #${snap.rated_rank}/${snap.total}, karma #${snap.karma_rank}, ` +
      `${snap.rating_count} ratings, coolness ${snap.coolness}, median ${snap.jam_median_ratings}`);

  const snapshots = readSnapshots();
  const today = hkDate(now);
  const base = dayBaseline(snapshots, today) ?? snap;
  const embed = buildEmbed(snap, base, now);
  const png = await renderChart(snapshots, now);

  if (DRY_RUN) {
    fs.writeFileSync(CHART, png);
    log(`dry run: chart written to ${CHART}; embed that would be sent:`);
    log(JSON.stringify(embed, null, 2));
    return 0;
  }

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.error('DISCORD_WEBHOOK_URL is not set (see .env.example)');
    return 1;
  }

  const state = readState();
  if (state.date === today && state.message_id) {
    try {
      const msg = await editMessage(webhook, state.message_id, embed, png);
      // Discord omits embed-referenced files from msg.attachments, so anything listed there is stray.
      const image = msg.embeds?.[0]?.image?.url?.split('?')[0].split('/').slice(-2).join('/');
      log(`edited message ${msg.id} (image ${image}, ${msg.attachments?.length ?? 0} stray attachment(s))`);
      return 0;
    } catch (err) {
      if (!(err instanceof DiscordError && err.status === 404)) throw err;
      console.warn(`message ${state.message_id} is gone (404), posting a new one`);
    }
  }
  const msg = await createMessage(webhook, embed, png);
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
