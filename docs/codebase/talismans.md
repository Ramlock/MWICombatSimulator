# Talismans in the engine

One module, one setup step, two call sites. A later swap for another implementation (upstream's, when it has one) replaces `src/combatsimulator/talismans.js` and the body of `applyTalismans`.

## The field

A player DTO (and a what-if setup) may carry `talismans: { power, lines: [{ modifier, grade, slot }] }`:

- `power`: the belt's Talisman Power as a fraction (0.2 = +20 %); absent = the equipped belt's own, else 0.
- `slot` (optional): the slot, 1 to 3, of the line's talisman; a line in a slot the belt lacks does not count (`countedLines`).
- `modifier`: an id of `TALISMAN_MODIFIERS` (the game's `/talisman_modifiers/<id>` without the prefix); `grade`: 1 to 6. An unknown id or a grade outside 1..6 throws.
- Absent field (or `null`): the player is left exactly as before. An empty `lines` gives no stat either.

The Tracker's character export and the self slot of its party export write this field (`talismansForSim` in `userscript/mwics-exporter.user.js`); the page keeps it in the slot's JSON and shows it read-only (`src/talismanView.mjs`). A line of Smite, Fortify or Consistency (`FROM_TEXT_MODIFIERS`) carries a `*` mark, and the block one muted note under the list, `common:talismans.fromText` (en "Simulated from the in-game text, not checked against fights", pt and zh beside it); Echo, Shatter and Overkill, which are checked against fights (below), and every other line carry none.

Upstream's exports carry `slottedTalismans` instead, at the top level (since its 43ef8bb) or under `player` (before it): `importedTalismans(importSet)` in `src/combatsimulator/talismans.js` is the one reader of all three places, for the Solo import, the group import and the kept group. This page never writes `slottedTalismans`.

A saved equipment set carries the field too (`getEquipmentSetFromUI`, `loadEquipmentSetIntoUI`): `null` when it was saved with none, which clears the ones on screen; a set saved before the field existed has no key and leaves them. Test: `tools/test/page-bugs.mjs`.

The names shown: a modifier the game's bundle in `js/i18n.js` has (`TALISMAN_NAME_KEYS`) uses its key there; every other one (melee and elemental lines, Thorns, the six unique ones), the label and Talisman Power use `common:talismans.*` in `locales/{en,pt,zh}/common.json`, the game's own words taken 2026-11-15 from the game's test client (not yet in the live one): `test.milkywayidle.com/static/js/main.60d0d5b1.chunk.js` (en), `7.4277e30d.chunk.js` (pt), `10.14d8a4bb.chunk.js` (zh), keys `talismanModifierNames./talisman_modifiers/*`, `combatStats.talismanPower|smite|overkill|echo|shatter|fortify`, `characterManagement.talismans`. Consistency's name was taken 2026-12-01 from the test client's `main.a03e75d5.chunk.js` (en), `7.7fc3fcae.chunk.js` (pt) and `10.d6842ee1.chunk.js` (zh), key `combatStats.consistency`.

## The table (`src/combatsimulator/talismans.js`)

- `TALISMAN_MODIFIERS`: per modifier its name, its six grade values (the game's `talismanModifierDetailMap`) and the engine stats it adds to (the names `Player.updateCombatDetails` sums from equipment; melee lines go to stab, slash and smash, elemental lines to water, nature and fire).
- The unique modifiers: Smite, Shatter, Fortify, Overkill, Echo and Consistency each have one effect under their own id (below, "The unique modifiers").
- **The 2026-12-23 talisman patch** (values from upstream's test builds of 2026-11-21 and 2026-11-23, third-party: the game's public client holds no grade values, they come from the server at login): Auto Attack Damage 1.5 % to 6 %, Cast Speed 1 % to 4 %, Elemental Amplify 2 % to 8 %, Overkill 10 % to 40 %, Consistency new at 3 % to 12 %. The final build (`febf252` on) also has Armor and Elemental Resistance at +3 to +12 (were +2 to +8) and Smite at 2 % to 8 % (was 3 % to 12 %). Threat Reduction is gone: the test client's `main.a03e75d5.chunk.js` (2026-12-01) lists no `/talisman_modifiers/threat_reduction` and no longer has `talismansPanel.reducedThreat`; a line of it now throws like any unknown id.
- `SKILLING_MODIFIER_IDS`: the 40 ids upstream's table marks `/talisman_types/skilling` (the five skilling specials Abundance, Prosperity, Invigoration, Conservation, Epiphany, the per-skill efficiency, experience and speed lines, and the lines for every skill). They change nothing in combat; they are listed so that a setup or export holding a skilling talisman's line runs, its line giving no effect, while an id in neither list still throws with its name.
- `scaleByPower`: grade value x (1 + power), the one line with the formula; checked against the game's own combat stats at two talisman powers.
- `talismanEffects(talismans, belt)` -> `[{ modifier, stat, value }]`; `talismanStats(talismans, belt)` -> `{ stat: summed value }`.

## The one setup step

`applyTalismans(simPlayer, talismans)` in `src/simSetup.js` sets `Player.talismanStats` from `talismanStats`. `Player.updateCombatDetails` adds each to the equipment sum of that stat (the unique ids `smite`, `shatter`, `fortify`, `overkill`, `echo`, `consistency` are no gear stat, so it leaves them alone and the engine reads them from `talismanStats`); `damageTaken` is kept as `CombatUnit.gearDamageTaken` and added to the buffs' damage taken in `CombatUnit.updateCombatDetails`.

Call sites (nothing else computes a talisman stat):

1. `src/simSetup.js` `createSimPlayer`: the page's worker (`src/worker.js`) and every caller of `createSimPlayer`.
2. `tools/whatif/engine-pure.mjs` `runParty` (called through `tools/whatif/engine.mjs` in Node): the what-if search and batch runs; `buildDtos` puts the setup's talismans onto the DTO, in this fork's shape or upstream's (`importedTalismans`); the worn belt comes with the rest of the gear (`tools/calibration/setupDto-pure.mjs` `buildDto`). Test: `tools/test/setup-dto.mjs`.

The calibration and attribution tools build players from setups that carry no talisman field, so they do not call it.

## The unique modifiers

**Smite and Fortify come from the in-game text and upstream's reading of the 2026-12-23 patch, and are not checked against fights.** (The game's client data holds the grade values only.) **Shatter and Overkill come from the same text, and their basic rule is checked against fights** (below, "Shatter and Overkill against fights"). **Echo is checked against a test-server recording** (below, "Echo"). The texts:

- Smite: before the patch "Deals 3% more damage to bosses." (G1); since the patch it works on any foe, by its max HP
- Shatter: "Critical hits gain 4% armor and resistance penetration." (G1)
- Fortify: "When hit, gain 2.5% armor and resistances for 5s, stacking up to 4 times." (G4; up to 3 times since the patch)
- Overkill: "On a killing blow, stores 22.5% of the excess damage and adds it as true damage to the first target of your next successful direct attack." (G2)
- Echo: "On ability cast, 3% chance to repeat the ability's damage or healing at half strength." (G1)

A line's value is its grade value x (1 + Talisman Power), as for every other modifier. The engine reads it with `uniqueValue(unit, id)` (0 for a monster). The helpers live in `src/combatsimulator/talismans.js`; the engine calls them from one place each, so the page's simulation and the what-if search (`tools/whatif/engine-pure.mjs`, which runs the same `CombatSimulator`) get them by the same path.

- **Smite:** `CombatUtilities.processAttack` multiplies the damage roll by 1 + value x min(1, the target's max HP / 10,000), on any foe, next to the task damage and damage-taken factors; the player's thorns and retaliation take it too. Damage over time is a share of the hit's damage, so it carries Smite with no extra code.
- **Shatter:** in `processAttack`, after the crit roll, `shatterPenetration` adds the value to that hit's penetration of its damage type (armor penetration for physical, that element's penetration otherwise), for that hit only.
- **Fortify:** `CombatSimulator.applyFortify(target)`, called after each attack on a unit (auto attack or ability, landed or missed; not Echo's repeat or a parry's counter), gives it one stack: four engine buffs (`/buff_types/armor` and the three resistances) of ratio boost stacks x value, i.e. a share of the base armor and resistances as every % armor buff in the engine, from `fortifyBuffs`. It schedules a `CheckBuffExpirationEvent` 5 s later, and the buffs run out through `removeExpiredBuffs` like any other. At most 3 stacks (`FORTIFY_MAX_STACKS`).
- **Overkill:** in `processAttack`, the unit's store (`unit.overkillStore = { amount, attack }`) is spent by `overkillSpend` on the first landed hit of a later attack: the whole amount, floored to whole HP, added to that hit's damage with no armor, resistance, crit or multiplier, capped at the target's HP; the store empties. A killing blow fills it with `overkillStore`: value x (damage beyond the target's HP). The callers pass one `attack` object per attack (an auto attack event with all the targets its pierce reaches, an ability's damage effect with all its targets), so the same attack's later targets do not spend the store it just filled. Life steal and an ability's damage over time take the whole hit, the true damage included (`damageDone`); HP drain and mana leech take the hit without it (`attackResult.hitDamageDone`).

- **Consistency:** in-game text "Consistency: Auto attacks roll at least {{value}} of their maximum damage." (test client, 2026-12-01). Auto attacks only, from that text (client `main.a03e75d5.chunk.js`), NOT checked against fights. Auto attacks are every auto attack, melee and ranged alike; nothing here is melee-only. The amount is upstream's formula: `consistencyMinDamage` lifts the hit's minimum to at least value x its maximum, before the damage multiplier (a crit already rolls at the maximum); an ability's minimum stays.
- **Echo:** see the next section.

### Echo

Checked against a test-server recording of one player's fights (abilities on single targets and areas, a heal ability, Life Drain, monsters with thorns); the source of every reading below.

- **The roll** (`echoProcs` in `talismans.js`): one per ability cast, at the line's value, which is grade value x (1 + Talisman Power) like every line. `CombatSimulator.tryUseAbility` collects the cast's own damage and heal effects (`echoPlan`) and calls `processEcho` after the cast's effects (Blaze and Bloom included), in the same update. The roll is made only when the cast struck or healed a unit that is still alive, and never for a unit without the line, so a run without Echo makes the same random calls as before.
- **The repeat** (`CombatSimulator.processEcho`): on a success the cast's damage effects come once more on the targets the cast struck (every target it attacked, hit or miss) that are still alive, and its heal effects once more on the units it healed. It is not a cast: no mana, no cooldown, it does not pass through `tryUseAbility` (no use counted), and it rolls no Blaze, Bloom or Ripple. A player killed in the cast repeats nothing; a cast that killed every target repeats on nothing. No parry check (the repeat is not a new attack choice).
- **Damage:** each target goes through `processAbilityHit`, the same per-target code as the cast (the cast's loop calls it too), with `echo = { strength, roll }`. `CombatUtilities.processAttack` rolls the repeat's own hit, crit and damage, with the strength (half) on the ability's damage and armor / Overall Resistance ratios before the roll (upstream's Echo), so the "+1" of the lowest roll stays whole; halving the roll instead would differ by under one point per hit, which the recording cannot tell apart (its mean repeat is half a hit either way). Everything `processAttack` does follows: the target's thorns and retaliation on the player, Life Drain's HP drain on the repeat's own damage at the full rate, Smite, Shatter, Overkill. The results' damage table shows the repeats' damage in a row of its own, Echo (`src/damageRows.mjs`, `results-and-profit.md`); the drain is counted under the ability's own name.
- **Healing:** `processAbilityHealEffect` with the strength: `CombatUtilities.processHeal` halves the heal's ratios before the roll, so the repeat rolls its own heal.
- **A bare hit:** the repeat sets off no on-hit effect (Curse, Fury, the target's Weaken and Fortify, Expose) and does not spend the Overkill store. The target's thorns and retaliation still follow (verified in the recording: the thorns came twice on every repeated cast).
- **Never on an auto attack** (the text says "on ability cast").

| Setting | Default | Status | Reading |
| --- | --- | --- | --- |
| `ECHO_STRENGTH` | 0.5 | verified | the repeat's size on the damage roll and the heal roll (the mean repeat is half a normal hit at two grades, full size rejected; a heal ability's repeat heals half) |
| `ECHO_OWN_DAMAGE_ROLL` | true | inferred | the repeat rolls its own damage (the spread of the repeats fits an own roll at half, not half of the original's roll); off = the original's roll on that target, its crit included, at half |
| `ECHO_ON_MISSED_TARGETS` | true | verified | the repeat strikes every target the cast attacked, the ones it missed included (repeated targets where both the cast and the repeat missed come as often as own hit rolls give, far below a shared outcome); off = only the targets the cast landed on |
| `ECHO_REPEATS_ABILITY_EFFECTS` | false | from the text | the repeat does not apply the ability's debuffs, stun, blind or silence again (the text names damage and healing; the recording cannot show them) |
| `ECHO_REPEAT_STARTS_DOT` | false | from the text | the repeat's hit starts no damage over time (no damage over time was seen in the recording) |
| `ECHO_CAN_REPEAT_ITSELF` | false | from the text | one roll per cast; a repeat is no cast (on: each repeat rolls again) |
| `ECHO_REPEATS_BLAZE` | false | inferred | a Blaze that came with the cast is not repeated (Bloom is not repeated, verified; Blaze was not in the recording) |
| `ECHO_HEAL_SAME_TARGETS` | true | from the text | a heal's repeat heals the units the cast healed (the recording had one player, always the target); off = it picks its target again |

Readings with no setting: the chance is scaled by Talisman Power (verified at G1: the rate fits the scaled value and the game's own stat shows it; at G4 the measured rate sits between the raw and the scaled value, both rejected, and the scaled one is kept, inferred); one roll per cast, all targets repeated or none (verified); the repeat's own crit roll (verified); Life Drain drains on the repeat at the full rate (verified); Bloom is not repeated and not rolled again (verified).

### The open questions: one setting each

`UNIQUE_SETTINGS` at the top of `src/combatsimulator/talismans.js`. For the four from the text, each default is the plainest reading of the text; flip it there once a recording answers it. Echo's are in the table above.

| Setting | Default | Reading |
| --- | --- | --- |
| `SHATTER_ADDS_TO_PENETRATION` | true | the value is added to the hit's penetration, as a penetration line is; off = (1 + penetration) x (1 + value) - 1 |
| `SHATTER_ON_ABILITIES` | true | an ability's crit counts ("critical hits" names no kind) |
| `FORTIFY_NEW_STACK_RESTARTS_ALL` | true | a new stack restarts the 5 s of all stacks, as the engine's Fury does; off = each stack runs its own 5 s and a hit at 3 stacks renews the oldest |
| `OVERKILL_CARRIES_ACROSS_FIGHTS` | true | the store keeps across encounters, waves and deaths (the text names no expiry); off = it empties at each encounter's end |
| `OVERKILL_KILLS_ADD_UP` | true | two kills before the store is spent add up; off = the later overwrites |
| `OVERKILL_AREA_KILLS` | true | every kill of an area ability is a killing blow |
| `OVERKILL_DOT_KILLS` | false | a damage-over-time tick is not a blow |
| `OVERKILL_REFLECT_KILLS` | false | a kill by the player's thorns or retaliation is not a blow |
| `OVERKILL_EXCESS_AFTER_MITIGATION` | true | the excess is the damage after armor or resistance; off = the raw roll |
| `OVERKILL_PARRY_IS_DIRECT` | true | a parry's counterattack is a direct attack |
| `SPECIAL_ONCE_AT_BEST_GRADE` | true | each unique modifier counts once across all talismans, at its best grade, and a talisman carrying one modifier twice counts it once (upstream's reading, not checked); off = every line counts |

Readings with no setting: Fortify's share is of the base armor and resistances (the engine's ratio buffs all are); "direct attack" is every `processAttack` call (auto attacks, ability damage, parries), never a damage-over-time tick, thorns or retaliation; "the first target" is the first target the attack lands on; a Fortify stack is gained only while the unit is alive.

### Shatter and Overkill against fights

Checked 2026-12-27 on test-server fights of November 2026, before the patch: one mage, 5257 fights, 11740 crits. The Combat Tracker's own damage formula (`createDamageModel` in `userscript/mwics-exporter.user.js`, the same basic rule as the engine's: Shatter added to a crit's penetration, Overkill's store added whole to a later hit) forecasts each crit from the recorded stats; the table gives the share of crits within 1 point of the forecast, +- its 99 % margin. The engine's own code was not run against these fights.

| Formula | Crits that fit |
| --- | --- |
| As it is | 83.8 % +- 0.9 |
| Without Shatter | 3.7 % +- 0.4 |
| Without Overkill | 79.7 % +- 1.0 |

Of 503 crits whose store was known from a crit kill, 96.0 % +- 2.2 carry exactly the stored amount (within 1 point).

**Not shown:** whether Shatter adds to the penetration or multiplies it (`SHATTER_ADDS_TO_PENETRATION`); Overkill from area kills and from damage over time, and its store across fights (`OVERKILL_*`); the values since the patch; why the other 16 % of the crits do not fit; anything on Smite and Fortify. To repeat: `userscript/test/damage-recorded.test.mjs --match combat-test-2026-11 --tail-mb 150`, then the same with `shatter` or `overkill` read as 0 in the script.

## Packing

`tools/whatif/engine-pure.mjs` imports `src/simSetup.js`, so `tools/runner-zip/build-zip.ps1` archives it; `tools/test/runner-zip-files.mjs` follows the runner's imports and fails when one is missing.

## Tests

`tools/test/talismans.mjs`: the table, the effects, the scaling, the player's sums, the absent field changing nothing, and a what-if run with and without the field; for the unique modifiers, direct `processAttack` calls with `Math.random` fixed (Smite in full from 10,000 max HP and in proportion below, Shatter on a crit and not on a plain hit, Overkill's store, spend and settings), Fortify's stacks and run-out through `applyFortify`, every setting's default, and a page run and a what-if run that the four change. Echo: the scaled chance (a roll just under and just over it), one roll per cast on an area ability (one random call more than without Echo; all targets repeated or none), nothing after a cast that killed every target, the repeat's half size, own hit and crit, Life Drain's drain on it, nothing on an auto attack (a byte-equal run), a heal ability at half and Bloom not repeated, no mana and no cooldown, each setting both ways, a page run and a what-if run that Echo changes, and a run without Echo byte-equal with Echo's step taken out and pinned to its hash before Echo was built. The patch: the four new values, Threat Reduction gone, Consistency in the table, the skilling ids known with no effect (a grade still checked), Consistency's raised lowest roll on an auto attack, the top roll unchanged, and an ability hit left as it is.
