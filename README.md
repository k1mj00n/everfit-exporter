# Everfit Exporter

Export training history from the English Everfit coach web app to private local JSON. Run the wizard yourself or give an agent this repository and a selection of clients. Unofficial, experimental and tested on simulated pages. Verify a small date range against your account before a full run.

## First run

Use Node.js 22+ and desktop Microsoft Edge. Download and unzip this repository or clone it, then open a terminal in its folder.

```sh
npm ci --ignore-scripts
node cli.js
```

Sign in yourself in the dedicated browser window. Open the full client directory in the same tab, clear filters, scroll to the top and return to the terminal. Choose exact names, IDs or ALL. Give the earliest possible training date. The end defaults to today on the computer. Both dates are inclusive scheduled dates.

For repeated exports, run `node cli.js --setup` once instead. Check the roster, confirm its size and set the first possible training date. This saves a clean directory URL, count and start date locally. Use a separate OS account per coach. Never share the browser profile under `~/.everfit-exporter`. Sign out in the dedicated browser to end the session. For Chrome add `--channel chrome` on every invocation. For Chromium run `npx playwright install chromium` and add `--channel chromium`.

## Commands after setup

```sh
node cli.js --saved --list --batch
node cli.js --saved --client "Sample One" --client "Sample Two" --batch
node cli.js --saved --all --batch
node cli.js --saved --client sample01 --from 2026-01-01 --to 2026-01-31 --out ../private --batch
```

Batch mode still opens a visible browser. Keep the tab untouched. Re-run setup after a session expires or the roster changes. Use a client ID for duplicate names. The count check alone cannot detect substitutions. Review the list before exporting.

## Ask an agent

> Follow AGENTS.md in this repository. Export all available workouts for Sample One and Sample Two to my current working directory. Report counts and any gaps.

Replace the names with “all clients” for the whole authorised roster. The agent needs a local terminal and a graphical browser on the same machine as the signed-in profile. A remote chat with only the repository URL cannot use a local session.

## Directory fallback

Discovery looks for visible profile links under /home/client/ and scrolls one list. Pagination, button-only rows, filters and different layouts may prevent accurate selection. If the detected list is wrong, make a private JSON file outside the repo using the IDs after /home/client/ in verified Training URLs.

```json
[{"id":"sample01","name":"Sample One"},{"id":"sample02","name":"Sample Two"}]
```

Run `node cli.js --roster ../private/clients.json --all --from 2026-01-01`. With a file, all means all entries in that file. The file supplies the names, so check each mapping. A direct directory URL can also be supplied with --directory and --expect N in place of saved settings.

## Reading the export

The default destination is ./everfit-exports/FROM_TO/. Each profile ID gets a JSON file and each run gets a status report. Keep these private. They include identifiers, workout titles, displayed summaries and potentially ratings. No credentials, cookies or browser storage are needed in the export.

- workouts → exercises → sets includes displayed actual_raw, status, repetitions, weight_value, weight_unit, duration_seconds and distance where recognised. Missing values stay null. Inspect parse_status and warnings before calculating totals. Assistance and per-side loads are never silently converted. Training minutes are uncapped.
- Counts include workouts and exercises with at least one recorded set. Missed sets stay marked. Excluded cards include missed and unclear assignments. Check unknowns separately. Duo participants need their own profiles.
- The exporter checks the route, calendar dates and visible card inventory twice per four-week window. Scanned means those checks passed. Slow loads, empty grids, hidden workouts and interface changes can still cause gaps. This tool does not independently verify server records or calendar bookings.
- Repeat the same command to resume. Saved workouts and scanned windows are reused. For updates, corrections or a changed account, use a fresh --out directory. Avoid concurrent runs. Exit code 1 indicates a failure. Inspect partial and pending profiles before relying on the results.

Only use accounts and records you are authorised to export. Check platform terms and local privacy requirements. Never commit exports, rosters, browser data, logs or real client fixtures. Do not upload data to public issue reports.

## Development

Run `npm test` for unit tests. For a simulated browser test install Chromium and set TEST_BROWSER to bundled before running npm test. In PowerShell use `$env:TEST_BROWSER='bundled'`. The test intercepts navigation with synthetic HTML. Live account compatibility still needs a coach-led check.

MIT licensed. Independent project, unaffiliated with Everfit.
