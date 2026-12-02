# jamwatch

Tracks one entry's ranking in an itch.io game jam (set up for GitHub Game Off 2026) and keeps a
daily digest message up to date on Discord. The game, jam and deadline are constants in `src/ranks.js`
(`GAME_ID`, `GAME_TITLE`, `JAM_URL`, `VOTING_ENDS`); the day boundary is `TZ` in `src/time.js`.

Every hour at :05 it:

1. fetches the jam's `entries.json`
2. computes the entry's **Most rated** rank (by `rating_count`) and **Karma** rank
   (`ln(1+coolness) - ln(1+rating_count)/ln(5)`), using competition rank (1 + number strictly better)
3. appends a line to `data/snapshots.jsonl`
4. renders two 2000×1250 "scoreboard card" PNGs:
   - **daily**: today's values and changes since midnight, chart of today only (00:00–24:00)
   - **overall**: changes since the first snapshot, chart on a fixed axis spanning the whole voting
     period (today shaded), so it fills in day by day
5. updates Discord (image-only messages, no text or embed):

   ```
   Wed 2 Dec  [daily]     frozen after its day ends
   Thu 3 Dec  [daily]     frozen
   Fri 4 Dec  [daily]     edited every hour
              [overall]   edited every hour, always the last message
   ```

   On the first run of each local day the overall card is deleted, the new daily card is posted, and a
   fresh overall card is posted below it. Messages can't be reordered, so this keeps the overall card
   last. State is saved after every step; if a run fails halfway, the next run finishes the job.
   Lock the channel (`@everyone`: no Send Messages) so nobody else's messages land below it; the
   webhook doesn't need that permission.

If the fetch fails or the game is missing from the list, it logs the problem and exits without
writing anything or posting.

**Voting ends 2027-01-01 21:37 UTC.** The timer has one extra run a minute later that records the
final standings into that day's message. From ten minutes after the deadline, runs exit without fetching
or posting; disable the timer at your leisure with `sudo systemctl disable --now jamwatch.timer`.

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
node src/jamwatch.js --redraw    # no fetch: redraw both current cards from data/snapshots.jsonl (e.g. after a style change)
node src/jamwatch.js --dry-run   # everything except Discord; writes data/chart.png and data/overall.png
node src/jamwatch.js --fake-history  # both cards from made-up data ~12 days into voting; no fetch, writes or posting
```

To re-render a past day's daily card (e.g. after a style change), from that day's snapshots only:

```sh
node scripts/rerender-day.js <YYYY-MM-DD> <message_id> --dry-run   # writes data/rerender-<date>.png
node scripts/rerender-day.js <YYYY-MM-DD> <message_id>             # replaces that message's image
```

A dry run still appends a snapshot, the same as a real run. `--fake-history` touches nothing but the
two PNGs.

## systemd

The unit files are in `systemd/`. The service runs as a normal (non-root) user: set `User`, `Group`,
`WorkingDirectory` and the node path in `jamwatch.service` for your machine first.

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
| `data/state.json` | `{ date, message_id, overall_id }`: today's daily card and the current overall card |
| `data/chart.png`, `data/overall.png` | last cards (dry runs only) |

To start today's pair of messages afresh, delete `data/state.json` (the old ones stay in the channel).
