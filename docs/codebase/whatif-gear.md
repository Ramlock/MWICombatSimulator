# What-if in level 95 gear (invented setups)

A run in level 95 gear puts invented gear on every searched player and asks what to eat, drink and set up with it. It buys nothing. It runs twice: once with the gear at +5, once at +8.

| File | What it does |
|---|---|
| `tools/whatif/topgear.mjs` | Pure: the gear rule. One player's setup, the item map and an enhancement in; what he wears, the levels raised and the changes (`ops`) out. |
| `tools/whatif/gearrun.mjs` | Pure: the repeat loop as a state machine over a record (`newGearRecord`, `nextGearStep`, `foldGearStep`). |
| `tools/whatif/runner/gear-job.mjs` | The run as a plan of the runner's job driver, `chain-job.mjs`, which a run of places uses too (`whatif-places.md`). |

The window's side: `whatif-window.md`, "Search in level 95 gear". Test: `tools/test/whatif-gear.mjs`.

## The gear rule (`topGear`)

Level 95 is the highest level a piece asks for. The ★ pieces ask for 110 (capes 100), so they are out.

| Slot | Gear |
|---|---|
| Weapon | The same slot (one hand or two), attack kind and damage type as the weapon worn |
| Off-hand | Only beside a one-hand weapon |
| Head, body, legs, feet, hands, back | The pieces that fit the player's style and element (`stylefit.mjs`, `misfit`) |
| Neck, earrings, ring | Philosopher's, +0 |
| Everything else (pouch, charm, trinket, belt, talismans) | As worn; nothing is added |

- **Which piece:** of those that fit, the one that asks for the highest level up to 95. A slot with no level 95 piece gets the best one below it, at the same enhancement, marked `below` (since the 2026-12-23 patch only the back: level 80).
- **Two at the same level** (the two level 95 plates): the one with the most armor when the weapon deals defensive damage (a bulwark), else the most damage of the player's attack kind.
- **Never picked:** a piece that asks for a skill that is not a combat skill (a crafter's cape).
- **Levels:** a combat level below what the new gear asks for is raised to it (`raised`). Other levels stay. The simulator does not check gear requirements, so without this a run could wear what nobody can.
- **No weapon:** the style is unknown, so the answer is `{ error: 'noWeapon' }`, never a guess.

## The repeat loop

**Budgets:** the run buys nothing, but the search refuses a request with no budget, so `gear-job.mjs` gives every searched player "no limit" (0) in each search. The window leaves its own budgets out (`gearBody`).

For each enhancement (`GEAR_PLUS`: 5, then 8):

1. An ordinary search runs on the party in the invented gear, with only the kinds of change that buy nothing (`FREE_LEVERS`: foods, drinks, abilities, ability order, triggers).
2. Its changes are put in and it runs again, until a run changes nothing, at most `MAX_RUNS` (3) runs. Foods and drinks are chosen before abilities and triggers, so a later choice can change the best food.
3. A run whose confirmation measured no gain (`gain` 0 or less) counts as changing nothing (`keptOps`): what only looked good in the search is not carried on.
4. A closing look measures the total on the last run that changed something, on its confirmation's own seeds, so its runs are reused. When no run changed anything, it measures the bare gear.

A player the window does not search keeps his own gear and setup.

## The record and the interface

The folder is `<results>/gear/<id>/`, laid out as a run of places' (`gear.json` is the record). `POST /api/gear` `{ request, levers? }`, `GET /api/gear`, `GET /api/gear/<id>` and `POST /api/gear/<id>/stop` answer as the places calls do. `request` is a `/api/search` body; its own `levers` are not read, and `levers` beside it may name some of `FREE_LEVERS`.

- **One at a time:** a run in level 95 gear, a run of places and a window search exclude each other. The 409 names what runs: `gear`, `places` or `running`.
- **No weapon:** 400 `{ error, noWeapon: [names] }`, and nothing is written.

**Record:** `version`, `goal`, `level`, `players`, `levers`, `maxRuns`, `confirm`, `zone`, `tier`, `order` (`+5`, `+8`) and `rows`. A row holds `plus`, `status` (`waiting`, `running`, `done`), `gearOps`, `players` (`{ <name>: { wears, raised } }`), `runs` (one search outcome per run: `id`, `ops`, `gain`, `se`, `accepted`, `cost`), `total` (a look's figure), `ops` (the whole change from the party as it stood) and `changed` (true when the last allowed run still changed something).
