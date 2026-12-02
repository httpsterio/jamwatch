# jamwatch

Tracks one entry's ranking in an itch.io game jam (set up for GitHub Game Off 2026) and keeps a
pair of digest images up to date on Discord. The game, jam and voting window are constants in
`src/ranks.js` (`GAME_ID`, `JAM_URL`, `VOTING_STARTS`, `VOTING_ENDS`); the day boundary is `TZ` in
`src/time.js`.

Every hour at :05 it:

1. fetches the jam's `entries.json`
2. computes the entry's **Most rated** rank (by `rating_count`) and **Karma** rank
   (`ln(1+coolness) - ln(1+rating_count)/ln(5)`), using competition rank (1 + number strictly better)
3. appends a line to `data/snapshots.jsonl`
4. renders two PNGs (at 2× scale):
   - **Today** strip (2000×360): current ranks and ratings with changes since midnight, and a
     sparkline of today (00:00–24:00)
   - **Voting period** card (2000×1250): "Day N of 31" with a progress bar, changes since the first
     snapshot, and a rank chart on a fixed axis spanning the whole voting period (today shaded)
5. picks the 5 entries that most need ratings, in itch's own karma order (authors who rate a lot but
   have few ratings first; our game excluded) and saves them to `data/to-rate.json`. Rating any game
   raises our karma by the same amount, so this is about where a rating helps most.
6. edits the three Discord messages:

   ```
   [Today strip]          image; at midnight it just starts showing the new day
   [Voting period card]   image
   Rate these next        text: 5 links to the games' rating pages, link previews off
   ```

   Past days aren't kept in the channel; render any of them locally with `scripts/render-day.js`.
   If a message was deleted, it's reposted in its place: the messages after it are deleted and
   reposted too, so the order always holds. State is saved after every step, so a run that fails halfway is finished by
   the next one. Lock the channel (`@everyone`: no Send Messages) so nobody else's messages land
   between them; the webhook doesn't need that permission.

If the fetch fails or the game is missing from the list, it logs the problem and exits without
writing anything or posting.

**Voting ends 2027-01-01 21:37 UTC.** The timer has one extra run a minute later that records the
final standings. From ten minutes after the deadline, runs exit without fetching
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
node src/jamwatch.js --redraw    # no fetch: redraw both from data/snapshots.jsonl and update Discord (reposts if deleted)
node src/jamwatch.js --dry-run   # everything except Discord; writes data/daily.png, data/overall.png and data/rate.md
node src/jamwatch.js --fake-history  # both cards from made-up data ~12 days into voting; no fetch, writes or posting
```

To look at any day (e.g. one that's already gone from the channel), from stored snapshots only:

```sh
node scripts/render-day.js 2026-12-02   # writes data/day-2026-12-02.png and data/overall-2026-12-02.png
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
| `data/state.json` | `{ daily_id, overall_id, rate_id }`: the three Discord messages |
| `data/to-rate.json` | the latest "Rate these next" picks (used by `--redraw`) |
| `data/daily.png`, `data/overall.png` | last images (dry runs only) |

To post a fresh pair of messages, delete them in Discord (or delete `data/state.json`, which leaves the old ones behind) and run `--redraw`.
