# What-if: the ability loadout search

The search over whole sets of abilities (one special and one ability in every other unlocked slot), in place of swapping one slot at a time. On planets for one character after the other, in a dungeon for the whole party together ("In a dungeon"). In order: which abilities a character may use, the sets, the cast orders, the trigger values, the search over them, the final check of its best at real levels with books and payback, and its box in the window. On the command line it is `--levers loadout`; `--levers all` leaves it out.

**The older kinds stay:** `abilities` (swaps), `order` and `books` (a new ability by its book) still serve what this search does not: the Experience goal outside a dungeon, a zone with a single monster, the survival search of a run over places (`placeKey.mjs` `SURVIVAL_LEVERS`) and the run in level 95 gear, which buys nothing (`gearrun.mjs` `FREE_LEVERS`).

## The pool (`tools/whatif/stylefit.mjs`)

- `playerFit(setup, items)` also answers `role`: `mage`, `ranged`, `melee` or `tank`. A tank is a melee player whose weapon has a positive `defensiveDamage` (every Bulwark); armor with that stat does not count.
- `poolContext(setups, name, items, { monsters, learned })` reads what the rules need from the party: every member's role, the auras the others hold, the character's levels, and the abilities it knows (held, or learned in its export).
- `abilityPool(fit, ctx)` answers `{ normals, fillers, specials, last, dropped }`. `last` is a mage's no-cooldown ability. `dropped` names each ability left out and why (`poolMisfit`): `noBook`, `style`, `class`, `party`, `aura`, `auraNoUse`, `skill`. Learned or not makes no difference, except that an unlearned one needs the levels its book asks.
- An ability's effects decide its kind (`abilityKind`), and the class decides the kinds:

| Class | Kinds beside its own damage abilities | Specials left out |
|---|---|---|
| mage | accuracy, element amplify, heals | none |
| ranged, melee | accuracy, physical amplify, attack speed | Revive, Invincible, Guardian Aura |
| tank | the same, thorns and retaliation, defences, threat buffs | Revive, Invincible |

- Party: no aura another member holds; Mystic Aura only with a mage in the party, Fierce Aura only with someone who is not one (a character alone is a party of one). Taunt only beside another member; Provoke also alone, since it lowers its attackers' armor and resistances too.
- Fillers (`FILLERS`: Quick Shot, the two elemental arrows, Poke) come in only when the other abilities cannot fill the slots. It is the one list by name: the data does not tell Poke from Scratch. An elemental arrow is a regular ability where most of the zone's monster types, the boss being one, have that resistance below their armor (`zoneWeakTo` over `engine.mjs` `zoneMonsters(zone, tier)`): at tier 0 Flame Arrow in Jungle Planet and Bear With It.

## Sets and orders (`tools/whatif/levers/loadout.mjs`)

- `abilitySets(pool, slots)`: every set that fills the slots; a mage's no-cooldown ability in each, never two threat buffs. `loadoutsOf(setup, pool)`: each set with each special, in its first order.
- `orderPlace` (`stylefit.mjs`) gives an ability's place: 0 threat buffs; 1 damage raisers that buff the holder or the party, or that hit every enemy; 2 other abilities that hit several enemies (piercing counts); 3 single-target damage raisers; 4 other single-target debuffs; 5 plain single-target damage; 6 fillers; 7 the no-cooldown ability. Inside a group one that buffs, debuffs or damages over time goes before plain damage, and Elemental Affinity before the damage abilities of group 1. Heals and defences are free: anywhere after group 0 and before group 6; heals stand together, the one for the whole party first.
- `firstOrder(set, held, pool)`: the one order the first stage casts a set in. Heals and defences stand right after group 1. What the rules leave open keeps the order the character holds now, else the game's ability order.
- `allowedOrders(set, pool)`: every order the rules allow, for the later stage that tries them.

## Trigger values (`tools/whatif/triggers.mjs` `loadoutTriggers`)

Triggers are not searched: `triggerBasis` (`stylefit.mjs`) gives each ability one rule, and the value is worked out for the zone and tier.

| Ability | Trigger |
|---|---|
| damage to several enemies (piercing counts) | Enemies' Total Current Hp ≥ 2/3 of one enemy's maximum health |
| single-target damage with a cooldown, debuffs included | Target Enemy's Current Hp ≥ half the ability's mean hit |
| Rejuvenate, Heal, Minor Heal | two candidates, for the search to keep the better in each loadout: Allies' Lowest HP % ≤ 50; or missing health ≥ one mean heal (Rejuvenate: the allies together, party size × the mean heal of one ally; the other two: the holder's own) |
| a stun or a silence with a cooldown (Silencing Shot, Stunning Blow), in a zone where a monster charges | a second candidate beside the one its row above gives, for the search to keep the better in each loadout: Target Enemy's Charging Status is active |
| everything else (a no-cooldown ability, Quick Aid, buffs, auras, Revive, Taunt, Provoke) | the game's own |

- **Kept for a charge:** a stun or a silence stops an attack that charges up. Which abilities (`stylefit.mjs` `endsCharge`: the effect on an enemy and a cooldown) and which zones (`zoneCharges`: a monster with a charged ability at that tier, `zoneMonsters` `charges`) are read from the game data. In every other zone nothing is added. The two candidates are measured, since the better one changes with the zone and tier. In the first stage this is one row more for each loadout that holds such an ability: in Dragon Planet, 525 rows in place of 350 for an archer or a mace, 1,639 in place of 1,287 for a tank, none for a mage (every slot open). The Triggers search (`triggerCands`, `chargingCands`) tries it for the same abilities in the same zones: beside the ability's present trigger, and alone; alone only where the present trigger always passes (the target has health).
- **Entangle** stuns too, but has no cooldown, so it gets no charging candidate: it is ready anyway when a charge starts, and on that trigger alone it would not be cast in between. This was left out by reasoning, not measured.
- One enemy (`meanEnemyHp`): the mean over the monsters of the zone's normal fights, each type by how many of it a fight brings (`zoneMonsters` `perFight`, worked out exactly from the zone's spawn table: a strong monster comes less often than its rate says, since a fight's total strength is capped). The boss is left out.
- An ability's mean hit and mean heal come from short runs, one per ability (`levers/loadout.mjs` `measureRuns`, `engine.mjs` `measureAbility`): the character's own loadout with every ability at the first look's level, the measured one in its place, or in the first empty slot, else the last one, casting by the game's own trigger. A hit is what it took from the target, misses left out; a heal is the roll before the cut at full health. An ability that never landed or healed there keeps the game's trigger.
- `firstLookLevel(setup)`: the median level of the abilities the character holds, rounded down; 1 when it holds none.

## The search (`tools/whatif/loadoutsearch.mjs` `searchLoadout`)

`core.mjs` runs it for each searched character, after the foods and drinks stages and on their baseline, the other characters held. It runs nothing itself: the race is `core.mjs` `race()` with `several`, so rounds, run store, stop, resume, runs ahead and the stage buttons are the ones every stage has.

- **A candidate** (`levers/loadout.mjs` `loadoutCands`) is a whole loadout: the special, the other slots in order, every ability at `firstLookLevel`, and each ability's trigger. A heal has two trigger candidates, and so has a stun or silence where a monster charges, so a loadout has one row per combination of them.
- **Stages**, each a race of its own:

| Stage name | Races | Goes on |
|---|---|---|
| `loadout sets N` | every set with every special, in its first order | the 10 best loadouts |
| `loadout specials N` | a tank only: its first stage has every set with one special (the one held, else the pool's first), and its 20 best sets race here with every special | the 10 best loadouts |
| `loadout orders N` | the survivors in every allowed order, with the triggers they won with | the 10 best loadouts, each in its best order |

  N is the character's number in the search. A tank playing alone gets the same two passes as one in a party (`TANK_ALONE_TWO_PASSES`; false gives it the full count in one stage): with six specials, 1,001 sets and then 20 x 6 rows, in place of 6,006. **The two passes can miss a set that is good only with another special ability** than the one the first pass has: it must be among the 20 best sets with that one to be tried with the others.
- **The cut:** a loadout leaves only when its best case is under another loadout's worst case. The setup as it is is no candidate (its abilities stand at their real levels, the loadouts at one common level), and there is no bar (the smallest gain worth showing), tie rule, payback limit, run limit (`--near-runs`), accept together or fresh seed check. A gain below 0 here is against another loadout, so it does not count as a loss for the party (`partyLoses` cuts only where the current setup is a candidate). `eliminate()` takes this as `current: false` and `oneBeater: true` (a beaten one names only the best that beat it).
- **A stage ends** (`rounds.mjs` `severalEnd`) when 10 loadouts or fewer stand, or when each one standing has 4 runs of 50 h; no loadout ever gets a fifth. `severalBest` then takes the 10 best standing. Fewer than 10 go on when fewer stand. The trigger rows of one loadout count as one; in the orders stage each order counts.
- **The buttons:** Accept current winner ends the stage with the best 10 as they stand; Skip leaves the stage out, so what stood before it goes on (nothing, for the first).
- **What it leaves:** `result.loadout[<player>]` = `{ role, level, loadouts, stages, inputs, best }`, a section in `result.md`, every row a stage tried with what beat it in `<out>/loadouts.json`, and the measured hits and heals in `<out>/loadout-inputs.json`. **The gains of these stages are no figure to show or judge:** they compare a loadout at the common level with the setup at its real levels, and only their order counts. The final check below measures the figures.
- **Options:** `--loadout-keep` 10, `--loadout-runs` 4 (at least `--first-seeds`), `--loadout-tank-sets` 20.

## The final check (`tools/whatif/loadoutfinal.mjs` `finalCheck`)

The best loadouts of the search, each at the character's own levels, with the books worth buying. It is the last part of the books stage in `core.mjs`, for each character: same start (after foods and drinks), same seeds, same precisions. Profit goal only, since its rule is the payback; with another goal the list of the first stages stands.

One loadout is one change against the setup as it stands, as `payback()` takes it (`changeOf`):

| Part | What |
|---|---|
| cost | the books it takes over what the character has (`booksChange`): the first book of an ability it does not know, and the levels bought |
| gain | on the day bought: the loadout with those levels against the setup, measured as one state, so abilities that work together or against each other are in it |
| leads | each of its abilities growing by casting from the level bought, less the growth of every held ability (what the setup would have gained by itself) |

- **Levels:** an ability the character knows starts at its own level, one it does not know at level 1. Each ability's levels are walked by `books.mjs` `abilityLadder` (the loop of the books stage), one ability at a time, the rest of the loadout at the known levels: a level is bought while it pays back by itself within the limit.
- **No list of learned abilities** (no export): an ability not held counts as unknown, so the cost is an upper figure (`costBound: 'upper'`, "≤").
- **Status** (`sureOf`, 2 errors each way, or the search's own level, `--sure`: whatif-runner.md; the error is that of the summed difference, the day bought's gain and the gains per level together):

| Status | When |
|---|---|
| `in` | pays back within the limit even at the low end; the only one that is bought |
| `small` | even the high end earns less a day than the pick check's smallest gain |
| `out` | even the high end does not pay back |
| `unsettled` | none of them at the last precision it was read at |
| `noSeller` | nothing sells the first book of an ability it needs; not measured |
| `castsUnknown` | the runs hold no casts a day; not measured |

- **One precision at a time:** every ability of every loadout has a ladder of its own, 50 for 10 loadouts, so all are read at the first precision only (16 seeds of 75 hours). Then the one to recommend, and each whose high end could still take its place (`couldBeat`, on the seeds they share, plus what more books could add over their price: `roomOf`), get one precision more, and the question is asked again after each. The one to recommend ends with every precision, so its books are settled as a row of the books stage is. A loadout that can no longer win keeps its last reading and carries `quick: true` ("quick check" in the table and in `result.md`). Loadouts that cannot be told apart all go on to the last precision; nothing limits their number.
- **Read again** is only what could be recommended: the best of those standing until it is `in`; what makes its range wide is what is read (the day bought's gain, or the gains per level).
- **The one to recommend** (`bestOf`): from the cheapest up, a dearer loadout takes the place of the best so far only when what it costs more pays back by itself within the limit, the rule a next level is bought by.
- **In the plan** (`loadoutNow`, `core.mjs` `loadoutRow`): one step at most for each character, `kind: 'loadout'`, compared with the race's pick and the book rows by its payback, as a book row is (`payback.md`, "The books stage"). It is priced again after every step: books bought before it are taken off its price and off its growth, and the gain of a step it takes back (a trigger, another ability change) off its gain. One whose aura another member now holds is not bought. After it, the character's book rows are closed. With this lever the books stage builds no switch rows: a switch is a part of the loadout search.
- **Pays back in:** `breakEven`, 0 ("better today") for a free loadout that is better from the first day.
- **What it leaves:** `result.loadout[<player>].final`, one row per loadout (`levels` with `known` and `to`, `books`, `cost`, `gain` ± `gainSe`, `payback`, `status`, and `step` or `notTaken`: `unsettled`, `small`, `noPayback`, `noSeller`, `castsUnknown`, `overBudget`, `better`, `aura`, `stepLimit`), and its table in `result.md`. Its stage is `loadout final N`, its progress row `loadout-final`.
- **Checked before it is bought** (`confirmRow`): the runs above choose the best of several loadouts, and the best of several reads better on them than it is. So the one the plan is about to buy has its gain on the day bought read again on seeds of its own (40001 on, 16 to 64 of `--confirm-hours`), and that figure takes the place of the first one, in the row and in its payback. Still `in`: it is bought. Not: its row has the new status and the next one is asked for. The gains per level stay as the ladders read them. A row of the books stage has no such check.
- **Known limits:** a loadout with the quick check can still be bought when a later step of the plan changes which one is best, or another member brings the aura of the one read in full. A loadout whose books are over the budget is measured and offered at the levels the budget pays for (`levelsWithin`, `payback.md`; a level's `byBudget` is the one its gain alone would take it to); when a step of the plan has spent a part of the budget, at fewer still (`within`: its gain less the levels left out, read again on fresh runs before it is bought). `overBudget`: not even its first books fit. In a dungeon this holds for the abilities new in the chosen loadout; books on abilities the character has are offered up to the search's common level or not at all. Like a book row, it is measured once against the start, not on top of the steps before it.

## In a dungeon (`tools/whatif/loadoutparty.mjs`)

What one character brings (a heal, an aura) decides what the others should, so the party is searched together, for any goal. On a tier the party fails the waves rank (`whatif-dungeons.md`, "A tier the party fails").

- **The pool:** Toughness for everyone; Invincible and Guardian Aura for mages and tanks, Revive for mages; Rejuvenate has a third trigger to choose from, Allies' Lowest HP % ≤ 75. "One enemy" in a trigger's value is the average monster of the normal waves, bosses left out.

| Stage | What |
|---|---|
| `loadout auras 1` | who holds which special ability: every split the searched characters can make, no aura twice, none that a character who is not searched holds. The best one goes on |
| `loadout sets N`, `specials N`, `orders N` | each character's own search on top of the loadouts found before it: every set with the special the auras gave it, then its 20 best sets with every special, then the orders |
| `loadout again N` | the second pass: the character's 300 best rows once more, beside the others' new loadouts. Left out when nothing beside it changed |
| `loadout party 1` | the final check, below |

- **The final check** (`partyCheck`): the 5 best loadouts of each character, at the levels it has (an ability it does not know at 1) and with the books up to the level the search cast them at, against its setup as it is, the others at their choice. One character after the other, up to three times round, since an aura that moves is only worth something as one change of two characters. 16 seeds of 12 hours, then 25 and 50 for those it cannot tell apart; what is left then is shown as tied.
- **What is taken:** with a payback, from the cheapest up, a dearer loadout only when what it costs more pays back within the limit; without one, only a clearly better one.
- **Levels in between** (`stepsOf`), for the abilities that are new in the chosen loadouts: with a payback the planet's ladder (`books.mjs` `abilityLadder`); without one the lowest level that cannot be told from the best (`levelSteps`: 1, 11, 21, 41, ...).
- **One purchase:** the chosen loadouts are confirmed together on the pick check's fresh seeds and are the first step of the plan. Each player's own books, cost, gain and payback stay apart (`result.loadout[<player>].final`, the step's `members`): each pays from the own budget.
- **What it leaves:** `result.auras` (`ways`, `best`), and in `final` rows with `party: true`, `chosen` or `tied`, `rankedBy` where the waves ranked, and `notTaken`: `tied`, `better`, `noGain`, `unsettled`, `notConfirmed`, `noSeller`, `overBudget`.
- **Known limit:** a set that is only good with another special than the one the auras stage gave its character can be missed.
- Test: `tools/test/whatif-dungeon-party.mjs`.

## In the window (`src/whatif/loadoutPanel.mjs`)

One module, without the DOM, holds every block; `panel.mjs` and `main.js` only call it. It computes no figure.

- **The box** "Ability loadout" shows for the Profit goal on a planet, in place of Abilities, Ability order and New abilities (`leverShown`). In a dungeon it shows for every goal. With the Experience goal elsewhere, or in a zone with a single monster, those three show and it does not. Never all of them: they search the same slots. Ability levels always shows. `main.js` `whatIfShowLevers` follows the goal and the zone; a hidden box keeps its tick for when it shows again, and only a box that shows is sent (`whatIfTicked`) or named in the setup's summary bar. The box starts ticked: `LOADOUT_BOX_TICKED` is the one place that says so.
- **A run over places** sends the boxes of the window's own zone, so with this box ticked the loadout search runs at each place that is searched: the home place and at most `SEARCHED_PLACES` (5) more (`whatif-places.md`).
- **The notice above Start** (`noList`, `loadout.noList`): the searched players with no list of learned abilities. Here every ability is still tried, at an upper cost ("≤"), so its sentence is not the one of the Abilities box.
- **Progress rows** (`partLabel`): `loadout-sets`, `-specials`, `-orders` and `-final`, each with the player's name (`row.player`), in the order they run: every player's `-final` comes after all the other rows. A player with no loadout left to check has none, unless the search also looks at ability books: the runs of the setup with books that such a part would make are read by nobody, so they are not made. A done one says in Details how many of how many go on (`row.goOn`, `row.of`: `progress.loadoutKept`, set when a stage is saved). In a dungeon there are also `loadout-auras`, `loadout-again` (once it runs) and `loadout-party` in place of the final checks. The specials row, which on a planet only a tank has, says in its help mark that a rare set can be missed. Accept and Skip have their own tooltips here, since they end a stage with several left.
- **Rounds:** the first three stages show their order and hours, no gain, and one line saying why (`renderLoadoutRounds`). Their chart and their list show how far each loadout stands behind the best one (`whatif-window.md`, "A row's chart and list").
- **Results** (`renderLoadouts`, after the best foods and drinks): one table for each character, from `result.loadout[<player>].final`: cast order, what is new to the character, from the level it has now (0 for an ability it does not know), gain today ± error, books, cost, pays back in. The row the plan bought carries the chip "in the plan"; a free loadout that is better from day one says "better today"; a row not measured gives its reason in place of figures. A tank searched in two passes has the line about it under the table.
- **A party's table** (rows with `party`) says why each loadout was not taken, and its gain is in waves where the waves ranked it.
- **Kept for a charge:** an ability that won with the charging trigger has it named under the cast order in this table, and after the loadout in the plan's step, in `result.md` and in the rounds (`trigger-words.mjs` `chargeTexts`, `chargeNote`), in the words of a trigger change. The trigger is in the step's ops, so Apply and the export with the setup carry it.
- **In the plan:** a loadout step reads as its abilities in cast order (`loadoutText`), its help mark saying what it was bought before.

Tests: `tools/test/whatif-loadout-panel.mjs` (the blocks, in en, pt and zh), `whatif-loadout-page.mjs` (the built page in our own headless Chrome; `-- --shots <dir>` saves pictures).

Tests of the final check: `tools/test/whatif-loadout-final.mjs` (books, price, gain and payback of every row against a day-by-day simulation written in the test; the plan's step, stop and resume, the budget, the payback limit, no export, a learned ability, nothing better than today, books bought first, a loadout that is better only on the runs it was chosen by).

Tests of the search, on the synthetic pool with gains written by the test (`tools/test/synthetic/loadout-scenario.mjs`): `tools/test/whatif-loadout-search.mjs` (the cut, the candidates, a melee, the orders), `whatif-loadout-classes.mjs` (a mage, a tank in a party and alone), `whatif-loadout-stop.mjs` (stop, resume, the buttons).

Tests of the trigger kept for a charge, in this search and in the Triggers search: `tools/test/whatif-charging.mjs` (which zones and abilities, by name; one planted case where it wins and one where it loses, through the final check, the step, the table and Apply; the wording in en, pt and zh; the same candidates and runs as before where no monster charges).

Tests of the parts: `tools/test/whatif-loadout-triggers.mjs` (each ability's rule by name, the values, the measuring runs); `tools/test/whatif-loadout-pool.mjs` (each class against a table written by hand, the counts of sets, the orders).
