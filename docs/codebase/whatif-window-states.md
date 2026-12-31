# The states of the What-if window, and the walk through them

Most faults of the window sat in a state no test visited: a stage skipped before its first round, a runner the browser does not allow yet. This page lists the states, says which test visits each, and which rules hold in all of them.

## The walk

- Three page tests drive real searches of an invented party in the built page. Each looks at every state of every kind of row once, in the three languages, presses each open-and-close button twice, and opens and closes every row of Search progress by its button and by a click on the row.
  - `tools/test/whatif-walk-page.mjs`: a search of several players in the page, stopped, resumed and reloaded.
  - `tools/test/whatif-walk-earlier-page.mjs`: a search of one player with a winner accepted, an earlier search opened while it runs and after.
  - `tools/test/whatif-walk-runner-page.mjs`: the same window with a runner on a free port: not allowed yet, connected, stopped, resumed, gone in the middle of a search and back, the page reloaded and a second tab while a search runs, a dungeon, a run of places. The runner's runs are stand-ins (`synthetic`), so its figures say nothing about the game.
- `tools/test/window-walk/rules.mjs` holds the rules, written once and put in the page before its own scripts. They read what is on show, never the window's code. A sampler also holds them every 150 ms, so a state between two looks counts too.
- `tools/test/window-walk/drive.mjs` takes a search from stage to stage: `plan(row, nth)` says how each row ends (`skip0`: Skip before its first round, `skip`, `accept`, `natural`).
- `--root <folder>` runs the same rules on another built page (a folder with `dist/` and `locales/`). `--shots <folder>` saves a picture of every state: look at them after a change of the window, since a rule finds only what somebody thought of.
- A new state needs a line in a walk's plan and no rule of its own. A new rule goes in `RULES` and holds in every state from then on.

## The rules

| Rule | What holds in every state |
| --- | --- |
| `owner` | Every chart and every list on show is of a row that is open, and an open row shows its own: a picture and a list with changes in it. |
| `opens` | A row that ran opens its chart and list, or says in words why there are none; one that has not run opens nothing. |
| `follows` | With nothing opened by hand, the row that runs is the open one. |
| `listOpen` | The running part's list is on show, never behind See details. |
| `press` | A button that opens something changes the window, and a second press puts it back. A row's button and the row itself open its chart and list and nothing of another row, close them again, and the button keeps the keyboard's focus. |
| `greyed` | A greyed control says why, in a tooltip on it or on its label. |
| `tables` | No table with a head and no row, or with figure columns and no figure; a row with no figure gives its reason. |
| `said` | A part that is done has runs or words why it has none. A chart on show has a picture or a line in its place. |
| `order` | The rows of Search progress stand in the order they run; none waits over one that has run; no two have one name. |
| `agree` | The badge, the one button and the rows say the same; one row runs at a time. With a run of places on show it counts once it has held for 2 s: the run and the search in it are asked for one after the other. |
| `chips` | At rest, the chips over a chart count that chart's changes. |
| `runsFall` | The runs of a part never fall, in any state: over a resume, a reload and a race that goes on after a failed check. |
| `touch` | Two figures or chips of one line never touch. |
| `record` | The rows, the runs, the hours and the number of chosen changes are those of the search's stored record. |
| `connect` | Connect is on show whenever the browser still has to allow the runner. |
| `earlier` | Show is off while there is no earlier search. |
| `words` | No text key, no hole, no broken value, and nothing left in English in another language. |
| `errorBox` | The page's Error box never opens. |
| `shape` | Links lead somewhere; nothing scrolls sideways. |
| `console` | No error and no warning in the console. |

## The states

**W**: the walk visits it (the last line of each walk, `states seen`, lists them). **T**: another page test does. Empty: the walk does not see it.

### A row of Search progress

| Row | Waiting | Runs, no round | Rounds | Winner checked | Done | Accept | Skip | Skip before its first round | Not run |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Best foods | W | W | W | W | W | W | T | W | |
| Best drinks | W | W | W | W | W | W | W | | |
| Loadouts: every set | W | W | W | n/a | W | | | W | |
| Loadouts: rare specials (only a player who holds one) | | | | n/a | | | | | n/a |
| Loadouts: cast orders | W | | | n/a | | | | | W |
| Loadouts: real levels, with books | W | W | n/a | n/a | W | n/a | n/a | n/a | W |
| Change 1 | W | W | W | W | W | | | | |
| Change 2 and on | W | W | W | W | W | | W | W | |
| Setup as it is, longer runs | n/a | W | n/a | n/a | W | n/a | n/a | n/a | n/a |
| Final check of the whole set | W | W | n/a | n/a | W | n/a | n/a | n/a | |

### The window

| State | In the page | With the runner |
| --- | --- | --- |
| Before the first Start, no earlier search | W | W |
| Runs | W | W |
| Stop pressed; stopped | W | W |
| Resumed | W | W |
| Page reloaded while it runs; Resume after it (with the runner the search runs on, and the window follows it) | W | W |
| Finished | W | W |
| An earlier search on show while another runs; back | W | T |
| An earlier search on show, none runs | W | T |
| A second tab while one searches | T | W |
| The runner not allowed by the browser yet | W | n/a |
| The runner goes away during its search; back | n/a | W |
| Places: runs, stopped, resumed, finished, a place's own search opened | n/a | W |
| A dungeon | | W |
| One player searched / several | W / W | T / W |
