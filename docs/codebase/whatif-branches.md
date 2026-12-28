# The tree of a What-if search

A developer's page that shows a running or a saved search as a tree: the setup, then one column per change with what joined it, what is still weighed against it, and how many were ruled out. It reads what the search saves and adds no simulation.

**Open it:** start the runner with `--branches` (`node tools/whatif/runner/server.mjs --branches`) and open `http://127.0.0.1:8787/branches`. Without the switch the address does not exist and its code is never loaded. The public page has no button for it. A search made inside the public page (no runner) has no tree.

| File | What it does |
|---|---|
| `tools/whatif/branches/routes.mjs` | The runner's side: `/branches` (the page), `/branches/list`, `/branches/tree`, `/branches/step`. Reads the running search from the runner's memory and a saved one from its folder; writes nothing |
| `tools/whatif/branches/model.mjs` | The tree as data, pure (`branchModel`) |
| `tools/whatif/branches/view.mjs` | Html, style and the page's script. Names, figures and reasons are worded by the What-if window's own functions (`src/whatif/panel.mjs`) |
| `tools/whatif/branches/words.mjs` | The page's own words in en, pt and zh (not in `locales/`: no player sees them) |
| `tools/whatif/step-lists.mjs` | The full list of changes of every step, kept by the search |

## What a column shows

- **A step** is the screen or a greedy step: column `i` holds `result.steps[i]` and the rounds of its stage. Foods and drinks come before the first column; the budget groups of a set are drawn in their step's column.
- **Green:** the change that joined, by its fresh reading. Several that joined together share one card. From the second step on, **Whole branch** adds up the steps so far: the gains, the root of the squares of their margins, and the whole cost over what the buyers gain a day.
- **Blue:** in the step that runs (or was stopped), the leaders of the last finished round, in the search's own order (free ones by gain, then the shorter payback), at most `WEIGHED`. The first look at a step stands in until its first round ends.
- **Dashed:** in a step that is over, up to `CLOSE` changes with a clear gain that lost and were not ruled out, and that the next step races again. In a search saved without its lists they are the changes that were ever among the step's leaders, less those about the same slot as what joined.
- **Ruled out:** every other change of the step, a count that opens the list.
- Every ± is a 99 % range.

The page asks every 2 s while a search runs (5 s otherwise), and gets the tree only when it changed. Columns wrap into rows as wide as the window, so the page scrolls down only.

## The changes of every step

`result.changes` keeps one entry per change, its latest, so a step's reasons are gone once the next step races the same change. `createStepLists` (called from `core.mjs`: `round` after each finished round, `refuse` when a pick check leaves a change out, `end` when a step ends) keeps the step's entries and hands them over once, at the step's end, through `sink.changes`. The Node shell appends them to `<out>/changes.jsonl`, one line per step: `{ stage, changes: [entry], unfinished? }`, each entry `changeEntry`'s (`rounds.mjs`) with figures to 6 digits, `taken: true` on what joined, and `goesOn` on the others (is it in the next step's race). About 400 bytes per change.

- **Stop** writes the step's list as its last finished round left it, marked `unfinished`. **Resume** replays the steps and writes them again; the reader (`stepLists`) keeps the later line of a step, and never half a step over its whole list.
- A search saved before the file existed opens as before; its count says the list was not kept.

Tests: `tools/test/whatif-branches.mjs` (made-up searches: two steps, stopped and resumed, without the lists, the page's answers), `tools/test/whatif-branches-page.mjs` (the page in Chrome, following a live search; `--shots <dir>`).
