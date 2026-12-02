# jamwatch

Tracks **Redshift Transit** (itch game id `5481927`) in the GitHub Game Off 2026 jam and keeps a
daily digest message up to date on Discord.

Every hour at :05 it:

1. fetches `https://itch.io/jam/417834/entries.json`
2. computes our **Most rated** rank (by `rating_count`) and **Karma** rank
   (`ln(1+coolness) - ln(1+rating_count)/ln(5)`), using competition rank (1 + number strictly better)
3. appends a line to `data/snapshots.jsonl`
4. renders a 2000×1250 "scoreboard card" PNG: header, three stat tiles with today's deltas, and the
   rank-history chart for the whole jam (today shaded)
5. posts that image (no text, no embed) as a new Discord message on the first run of each Helsinki day,
   and edits that message on later runs, replacing the image

If the fetch fails or our game is missing from the list, it logs the problem and exits without
writing anything or posting.

**Voting ends Fri 1 Jan 2027, 23:37 Helsinki (21:37 UTC).** The timer has one extra run at 23:38 that
records the final standings into that day's message. From 23:47 on, runs exit without fetching or posting;
disable the timer at your leisure with `sudo systemctl disable --now jamwatch.timer`.
The deadline is `VOTING_ENDS` in `src/ranks.js`.

## Setup

Needs Node ≥ 21.7 (uses built-in `fetch` and `process.loadEnvFile`). `canvas` ships prebuilt
binaries for Linux x64.

```sh
npm install
scripts/fetch-fonts.sh  # only if assets/fonts/*.ttf are missing (they're committed)
cp .env.example .env    # then paste the webhook URL
```

### Fonts

Baloo 2 and Figtree (SIL OFL 1.1, from google/fonts; licences in `assets/fonts/`). They are variable
fonts, and node-canvas only renders their default weight, so `scripts/fetch-fonts.sh` downloads them
and uses fontTools' instancer (in a throwaway venv) to make static Baloo 2 600/700 and Figtree 500,
each renamed to its own family (`JW Baloo2 SemiBold`, `JW Baloo2 Bold`, `JW Figtree Medium`).
`src/fonts.js` registers them before any canvas exists. Every run checks that each family actually
renders with its own file and not a fallback, and logs `font problem: ...` if not (dry runs then exit 1).

`.env`:

```
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/<id>/<token>
```

## Running by hand

```sh
node src/jamwatch.js --now       # one real run (the flag is optional)
node src/jamwatch.js --dry-run   # everything except Discord; writes the card to data/chart.png
node src/jamwatch.js --fake-history  # card from made-up multi-day data; no fetch, no writes, no posting
```

To re-render a past day's message (e.g. after a style change), from that day's snapshots only:

```sh
node scripts/rerender-day.js 2026-12-02 <message_id> --dry-run   # writes data/rerender-2026-12-02.png
node scripts/rerender-day.js 2026-12-02 <message_id>             # replaces that message's image
```

A dry run still appends a snapshot, the same as a real run. `--fake-history` touches nothing but
`data/chart.png`.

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
| `data/chart.png` | last card (dry runs only) |

To reset the digest for today, for example to force a fresh message, delete `data/state.json`.
