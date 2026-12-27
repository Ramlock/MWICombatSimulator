# What-if: the ability loadout search

The search over whole sets of abilities (one special and one ability in every other unlocked slot), in place of swapping one slot at a time. Planets only. Built so far: which abilities a character may use, the sets, the cast orders, and the trigger values. No box in the window and no search stage uses them yet.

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
| everything else (a no-cooldown ability, Quick Aid, buffs, auras, Revive, Taunt, Provoke) | the game's own |

- One enemy (`meanEnemyHp`): the mean over the monsters of the zone's normal fights, each type by how many of it a fight brings (`zoneMonsters` `perFight`, worked out exactly from the zone's spawn table: a strong monster comes less often than its rate says, since a fight's total strength is capped). The boss is left out.
- An ability's mean hit and mean heal come from short runs, one per ability (`levers/loadout.mjs` `measureRuns`, `engine.mjs` `measureAbility`): the character's own loadout with every ability at the first look's level, the measured one in its place, or in the first empty slot, else the last one, casting by the game's own trigger. A hit is what it took from the target, misses left out; a heal is the roll before the cut at full health. An ability that never landed or healed there keeps the game's trigger.
- `firstLookLevel(setup)`: the median level of the abilities the character holds, rounded down; 1 when it holds none.

Tests: `tools/test/whatif-loadout-triggers.mjs` (each ability's rule by name, the values, the measuring runs); `tools/test/whatif-loadout-pool.mjs` (each class against a table written by hand, the counts of sets, the orders).
