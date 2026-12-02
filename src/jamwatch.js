#!/usr/bin/env node
// One run: fetch jam entries, append a snapshot, render the daily strip and the overall card, update Discord.
// Channel layout: exactly three messages, edited in place every hour: the daily strip ("Today"), the
// overall card ("Voting period"), and a "Rate these next" text list. At midnight the strip simply starts
// showing the new day. Past days aren't kept in the channel; render any day locally with scripts/render-day.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFonts } from './fonts.js'; // first: registers fonts before any canvas exists
import { renderCard, renderStrip } from './card.js';
import { fetchEntries, computeSnapshot, pickToRate, GAME_ID, VOTING_ENDS, STOP_AFTER } from './ranks.js';
import { readSnapshots, buildDailyStrip, buildOverallCard, buildRateText } from './digest.js';
import { createMessage, editMessage, deleteMessage, DiscordError } from './discord.js';
import { fakeHistory } from './fake.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.JAMWATCH_DATA_DIR || path.join(ROOT, 'data');
const SNAPSHOTS = path.join(DATA, 'snapshots.jsonl');
const STATE = path.join(DATA, 'state.json');
const DAILY_PNG = path.join(DATA, 'daily.png');
const OVERALL_PNG = path.join(DATA, 'overall.png');
const TO_RATE = path.join(DATA, 'to-rate.json'); // latest "Rate these next" picks, for --redraw
const RATE_MD = path.join(DATA, 'rate.md');

const USAGE = `usage: jamwatch.js [--now] [--redraw] [--dry-run] [--fake-history [--post]]
  --now           one normal run (the default)
  --redraw        no fetch: redraw both from the stored snapshots and update Discord (reposts if deleted)
  --dry-run       fetch and record a snapshot, but write data/daily.png + data/overall.png instead of posting
  --fake-history  render both from made-up data for the whole voting period; no fetch, no writes, no posting
                  add --post to put the fake images on the live Discord messages (undo with --redraw)`;
const args = new Set(process.argv.slice(2));
for (const a of args) {
  if (!['--dry-run', '--now', '--redraw', '--fake-history', '--post'].includes(a)) {
    console.error(`unknown argument: ${a}\n${USAGE}`);
    process.exit(2);
  }
}
const FAKE = args.has('--fake-history');
const REDRAW = args.has('--redraw');
const POST_FAKE = FAKE && args.has('--post');
if (args.has('--post') && !FAKE) {
  console.error(`--post only goes with --fake-history\n${USAGE}`);
  process.exit(2);
}
const DRY_RUN = args.has('--dry-run') || (FAKE && !POST_FAKE);

const log = (...m) => console.log(...m);

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; }
}

function writeJson(file, obj) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(`${file}.tmp`, file);
}

function readToRate() {
  try { return JSON.parse(fs.readFileSync(TO_RATE, 'utf8')); } catch { return null; }
}

function writeState(state) {
  const tmp = `${STATE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, STATE);
}

async function main() {
  const fontProblems = checkFonts();
  for (const p of fontProblems) console.error(`font problem: ${p}`);

  let now = new Date();
  let snap, snapshots;

  if (FAKE) {
    ({ snapshots, now } = fakeHistory());
    snap = snapshots.at(-1);
    log(`fake history: ${snapshots.length} made-up snapshots up to ${now.toISOString()}, nothing fetched or written`);
  } else if (REDRAW) {
    snapshots = readSnapshots(SNAPSHOTS);
    if (!snapshots.length) {
      console.error(`no snapshots in ${SNAPSHOTS}`);
      return 1;
    }
    snap = snapshots.at(-1);
    now = new Date(snap.ts); // the cards show the data as of the latest stored snapshot
    log(`redraw: ${snapshots.length} stored snapshots, latest ${snap.ts}; nothing fetched`);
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
    writeJson(TO_RATE, { ts: snap.ts, games: pickToRate(data) });
    log(`snapshot: rated #${snap.rated_rank}/${snap.total}, karma #${snap.karma_rank}, ` +
        `${snap.rating_count} ratings, coolness ${snap.coolness}, median ${snap.jam_median_ratings}`);
    snapshots = readSnapshots(SNAPSHOTS);
  }

  const daily = renderStrip(buildDailyStrip(snapshots, now));
  const overall = renderCard(buildOverallCard(snapshots, now));
  const toRate = readToRate();
  const rate = buildRateText(toRate, toRate ? new Date(toRate.ts) : now);

  if (DRY_RUN) {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(DAILY_PNG, daily);
    fs.writeFileSync(OVERALL_PNG, overall);
    fs.writeFileSync(RATE_MD, rate + '\n');
    log(`dry run: wrote ${DAILY_PNG}, ${OVERALL_PNG} and ${RATE_MD}`);
    return fontProblems.length ? 1 : 0;
  }

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.error('DISCORD_WEBHOOK_URL is not set (see .env.example)');
    return 1;
  }
  await publish(webhook, [
    { key: 'daily_id', what: 'daily strip', msg: { png: daily, filename: 'daily.png' } },
    { key: 'overall_id', what: 'overall card', msg: { png: overall, filename: 'overall.png' } },
    { key: 'rate_id', what: 'rate list', msg: { text: rate } },
  ]);
  return 0;
}

/** Edit a message; returns false if it no longer exists. */
async function tryEdit(webhook, id, m, what) {
  try {
    const msg = await editMessage(webhook, id, m);
    const n = msg.attachments?.length ?? 0;
    log(`edited ${what} ${msg.id}` + (m.png ? `: ${n} attachment(s) [${(msg.attachments ?? []).map((a) => a.id).join(', ')}]` : ''));
    if (m.png && n !== 1) console.warn(`expected exactly one attachment on ${what} after edit`);
    return true;
  } catch (err) {
    if (err instanceof DiscordError && err.status === 404) {
      console.warn(`${what} ${id} is gone (404)`);
      return false;
    }
    throw err;
  }
}

/**
 * state.json: { daily_id, overall_id, rate_id } (older versions called the daily one message_id).
 * `items` is the channel's messages in order. Each is edited in place. If one is missing (deleted by
 * hand, or new), every message after it is deleted and it and the rest are posted again, so the order
 * always holds. State is saved after every step, so a run that fails halfway is finished by the next.
 */
async function publish(webhook, items) {
  const prev = readState();
  const ids = Object.fromEntries(items.map((it) => [it.key, prev[it.key] ?? null]));
  if (!ids.daily_id && prev.message_id) ids.daily_id = prev.message_id;
  const save = () => writeState({ ...ids });

  let i = 0;
  for (; i < items.length; i++) {
    const it = items[i];
    if (!ids[it.key] || !(await tryEdit(webhook, ids[it.key], it.msg, it.what))) break;
  }
  save();
  if (i === items.length) return;

  for (const it of items.slice(i + 1)) {
    if (!ids[it.key]) continue;
    const deleted = await deleteMessage(webhook, ids[it.key]);
    log(deleted ? `deleted ${it.what} ${ids[it.key]} to repost it in order` : `${it.what} ${ids[it.key]} was already gone`);
    ids[it.key] = null;
    save();
  }
  for (const it of items.slice(i)) {
    const m = await createMessage(webhook, it.msg);
    ids[it.key] = m.id;
    save();
    log(`posted ${it.what} ${m.id}`);
  }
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
