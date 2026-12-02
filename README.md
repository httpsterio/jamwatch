# jamwatch

Tracks **Redshift Transit** (itch game id `5481927`) in the GitHub Game Off 2026 jam and keeps a
daily digest message up to date on Discord.

Every hour at :05 it:

1. fetches `https://itch.io/jam/417834/entries.json`
2. computes our **Most rated** rank (by `rating_count`) and **Karma** rank
   (`ln(1+coolness) - ln(1+rating_count)/ln(5)`), using competition rank (1 + number strictly better)
3. appends a line to `data/snapshots.jsonl`
4. renders `chart.png` (rank history for the whole jam, today shaded)
5. posts a new Discord message on the first run of each Helsinki day, and edits that message on later runs

If the fetch fails or our game is missing from the list, it logs the problem and exits without
writing anything or posting.

**Voting ends Fri 1 Jan 2027, 23:37 Helsinki (21:37 UTC).** The timer has one extra run at 23:38 that
records the final standings into that day's message. From 23:47 on, runs exit without fetching or posting;
disable the timer at your leisure with `sudo systemctl disable --now jamwatch.timer`.
The deadline is `VOTING_ENDS` in `src/ranks.js`.

## Setup

Needs Node ≥ 21.7 (uses built-in `fetch` and `process.loadEnvFile`). `canvas` ships prebuilt
binaries for Linux x64, and it uses the system's cairo/pango plus a font (DejaVu Sans):

```sh
sudo apt install fonts-dejavu-core fontconfig   # already present on this server
npm install
cp .env.example .env    # then paste the webhook URL
```

`.env`:

```
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/<id>/<token>
```

## Running by hand

```sh
node src/jamwatch.js --now       # one real run (the flag is optional)
node src/jamwatch.js --dry-run   # everything except Discord; writes data/chart.png and prints the embed
```

A dry run still appends a snapshot, the same as a real run.

## systemd (runs as user `sami`)

The unit files are in `systemd/`. Check `WorkingDirectory` and the node path in
`jamwatch.service` first.

```sh
sudo cp systemd/jamwatch.service systemd/jamwatch.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now jamwatch.timer

systemctl list-timers jamwatch.timer     # next/last run
sudo systemctl start jamwatch.service    # trigger a run now
```

## Logs

```sh
journalctl -u jamwatch.service -n 50         # recent runs
journalctl -u jamwatch.service -f            # follow
journalctl -u jamwatch.service --since today
```

## Files

| path | what |
| --- | --- |
| `data/snapshots.jsonl` | one JSON line per run: `ts, generated_on, total, rated_rank, karma_rank, rating_count, coolness, jam_median_ratings` |
| `data/state.json` | `{ date, message_id }` of today's Discord message |
| `data/chart.png` | last chart (dry runs only) |

To reset the digest for today, for example to force a fresh message, delete `data/state.json`.
