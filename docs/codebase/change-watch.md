# The change watch

`tools/watch/change-watch.mjs` tells a session when upstream or the game moved, so a change that can make the simulator wrong (or break the Combat Tracker userscript) is known before a player meets it. It runs on a schedule; each run is one `git fetch` and two small page reads, plus a 2 MB download per server only when that server deployed a new client.

```
node tools/watch/change-watch.mjs --config <settings.json>                       # a scheduled run
node tools/watch/change-watch.mjs --config <settings.json> --report-file <path>  # a baseline: write the message to a file, do not send it
```

## What it compares

- **Upstream:** after `git fetch upstream` and `git fetch origin`, every `upstream/*` branch (not the `HEAD` alias): its commits not in `origin/main`, cherry-pick aware (`git log --cherry-pick --right-only --no-merges origin/main...<branch>`). A commit not reported before fires. The message lists the new commits and the files they touch: data files under `src/combatsimulator/data/`, other files under `src/`, and a count of the rest by top folder (upstream's `testing` commits are mostly its built `Test/` bundle). A reported commit leaves the seen list once it is no longer pending (merged into `origin/main`), so a later branch that brings it again is told again.
- **The game, per server** (live `https://www.milkywayidle.com/`, test `https://test.milkywayidle.com/`), with no login: the page names its client bundle `static/js/main.<hash>.chunk.js`, whose hash changes on every client deploy. An unchanged hash fetches nothing more. A new one fires: the bundle is downloaded and two things are read from it (`readBundle`):
  - the newest timestamp of the game's own patch-note list (`patchNotes:[{timestamp:...`);
  - the English name bundle's keys: the hrids of every item (`itemNames`), monster (`monsterNames`), ability (`abilityNames`) and combat zone (`actionNames`, `/actions/combat/` only).
  The message names the old and new bundle, the patch note if it moved, the hrids added or removed since the last run, and the standing gap against the fork's own maps on `origin/main` (read with `git show`, so the working tree never matters), both ways: live against a map's live copy in `src/combatsimulator/data/live/` where there is one (`git ls-tree`; only a test patch gives a map one), else `src/combatsimulator/data/`, test against `src/combatsimulator/data/`, the way `dataSet.js` and `tools/whatif/gameData.mjs` read them. The message names the folders it read.
- **Not visible:** stats of an existing item, monster or ability. The game sends its data maps (`init_client_data`) only over the logged-in connection; the bundle has the handler and no data. A message with a client build says so. The bundle's `gameVersion` constant (`v1.20260927.0` on both servers, 2026-12-16) does not move per deploy, so it is not read. The public `game_data/marketplace.json` and `market_values.json` are prices only, and the Steam news feed lags the in-game patch notes, so neither is used.

## Messages and state

- A fire writes one message to `outbox/` beside the settings and sends it with the relay the settings name (`--send-message <recipient> --body-file <file> --from <from>`, plus `--task` when the settings have one, and always `--future-time`: every time in the body is a dated past event, but the relay refuses a clock time later than now, so a patch note's `22:00` sent at `00:19` would be refused). A change on the live server sends it normally; any other change (upstream only, the test server, a failed read) is sent held (`--with-next-turn`). The message's first line carries `{now}`, which the relay stamps at send.
- A failed read (git, a page, a bundle) is named once, held, and then only logged until it reads again, which clears it quietly.
- The state (`state.json`) is saved only after the send worked, so a failed send is retried next run. Nothing moved: no message, one log line per source and `quiet: nothing moved`. Every line in `watch.log` has a timestamp.
- The settings file holds `relay`, `recipient`, `from` and an optional `task`; it, `state.json`, `watch.log` and `outbox/` live outside this repo, beside each other.

## Test

`tools/test/change-watch.mjs` (through `node tools/test/run-tests.mjs change-watch`), with a fake git and a fake web: reading the bundle (patch note, hrid sets past a brace inside a name, combat zones only, an unrecognised bundle); a first run fires normal with the whole picture; the same world again is quiet; a new upstream commit alone fires held and lists only itself; a new test build fires held with what was added and the new gap; a new live build fires normal even with no hrid change; a failed read fires once, is quiet while it lasts and clears on recovery; a merged commit leaves the seen list.
