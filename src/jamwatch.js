#!/usr/bin/env node
// One run: fetch jam entries, append a snapshot, render the daily and overall cards, update Discord.
// Channel layout: one daily card per day (edited hourly, frozen after midnight), then the overall
// (whole voting period) card, which is deleted and reposted each new day so it stays the last message.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFonts } from './fonts.js'; // first: registers fonts before any canvas exists
import { renderCard } from './card.js';
import { fetchEntries, computeSnapshot, GAME_ID, VOTING_ENDS, STOP_AFTER } from './ranks.js';
import { readSnapshots, buildDailyCard, buildOverallCard } from './digest.js';
import { createMessage, editMessage, deleteMessage, DiscordError } from './discord.js';
import { hkDate } from './time.js';
import { fakeHistory } from './fake.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.JAMWATCH_DATA_DIR || path.join(ROOT, 'data');
const SNAPSHOTS = path.join(DATA, 'snapshots.jsonl');
const STATE = path.join(DATA, 'state.json');
const DAILY_PNG = path.join(DATA, 'chart.png');
const OVERALL_PNG = path.join(DATA, 'overall.png');

const USAGE = `usage: jamwatch.js [--now] [--redraw] [--dry-run] [--fake-history]
  --now           one normal run (the default)
  --redraw        no fetch: redraw both cards from the stored snapshots and edit the current messages
  --dry-run       fetch and record a snapshot, but write data/chart.png + data/overall.png instead of posting
  --fake-history  render both cards from made-up data ~12 days into voting; no fetch, no writes, no posting`;
const args = new Set(process.argv.slice(2));
for (const a of args) {
  if (!['--dry-run', '--now', '--redraw', '--fake-history'].includes(a)) {
    console.error(`unknown argument: ${a}\n${USAGE}`);
    process.exit(2);
  }
}
const FAKE = args.has('--fake-history');
const REDRAW = args.has('--redraw');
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
    log(`snapshot: rated #${snap.rated_rank}/${snap.total}, karma #${snap.karma_rank}, ` +
        `${snap.rating_count} ratings, coolness ${snap.coolness}, median ${snap.jam_median_ratings}`);
    snapshots = readSnapshots(SNAPSHOTS);
  }

  const today = hkDate(now);
  const daily = renderCard(buildDailyCard(snapshots, now));
  const overall = renderCard(buildOverallCard(snapshots, now));

  if (DRY_RUN) {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(DAILY_PNG, daily);
    fs.writeFileSync(OVERALL_PNG, overall);
    log(`dry run: cards written to ${DAILY_PNG} and ${OVERALL_PNG}`);
    return fontProblems.length ? 1 : 0;
  }

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) {
    console.error('DISCORD_WEBHOOK_URL is not set (see .env.example)');
    return 1;
  }
  if (REDRAW) return redraw(webhook, today, daily, overall);
  await publish(webhook, today, daily, overall);
  return 0;
}

/** Edit the existing messages in place; never posts or deletes, so the channel order is untouched. */
async function redraw(webhook, day, daily, overall) {
  const state = readState();
  let ok = true;
  if (state.date === day && state.message_id) {
    ok = (await tryEdit(webhook, state.message_id, daily, 'daily.png', 'daily card')) && ok;
  } else {
    console.warn(`no daily card recorded for ${day} (state is for ${state.date ?? 'nothing'}); skipped it`);
    ok = false;
  }
  if (state.overall_id) ok = (await tryEdit(webhook, state.overall_id, overall, 'overall.png', 'overall card')) && ok;
  else { console.warn('no overall card recorded; skipped it'); ok = false; }
  return ok ? 0 : 1;
}

/** Edit a message's image; returns false if the message no longer exists. */
async function tryEdit(webhook, id, png, filename, what) {
  try {
    const msg = await editMessage(webhook, id, png, filename);
    const n = msg.attachments?.length ?? 0;
    log(`edited ${what} ${msg.id}: ${n} attachment(s) [${(msg.attachments ?? []).map((a) => a.id).join(', ')}]`);
    if (n !== 1) console.warn(`expected exactly one attachment on ${what} after edit`);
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
 * state.json: { date, message_id (today's daily card), overall_id }.
 * State is saved after every step, so a run that dies halfway is finished by the next one:
 * a missing daily card for today triggers the new-day sequence, a missing overall card is reposted.
 */
async function publish(webhook, today, daily, overall) {
  const state = readState();
  const sameDay = state.date === today && state.message_id;

  if (sameDay && (await tryEdit(webhook, state.message_id, daily, 'daily.png', 'daily card'))) {
    if (state.overall_id && (await tryEdit(webhook, state.overall_id, overall, 'overall.png', 'overall card'))) return;
    // Overall card missing (first run after upgrade, or deleted): post it; it lands last.
    const msg = await createMessage(webhook, overall, 'overall.png');
    writeState({ ...state, overall_id: msg.id });
    log(`posted overall card ${msg.id}`);
    return;
  }

  // New day (or today's daily card vanished): move the overall card below a fresh daily card.
  if (state.overall_id) {
    const deleted = await deleteMessage(webhook, state.overall_id);
    log(deleted ? `deleted overall card ${state.overall_id}` : `overall card ${state.overall_id} was already gone`);
    writeState({ ...state, overall_id: null });
  }
  const d = await createMessage(webhook, daily, 'daily.png');
  writeState({ date: today, message_id: d.id, overall_id: null });
  log(`posted daily card ${d.id} for ${today}`);
  const o = await createMessage(webhook, overall, 'overall.png');
  writeState({ date: today, message_id: d.id, overall_id: o.id });
  log(`posted overall card ${o.id}`);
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
