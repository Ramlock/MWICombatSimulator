# What-if: the ability loadout search

The search over whole sets of abilities (one special and one ability in every other unlocked slot), in place of swapping one slot at a time. Planets only. Built so far: which abilities a character may use, the sets, and the cast orders. No box in the window and no search stage uses them yet.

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

Test: `tools/test/whatif-loadout-pool.mjs` (each class against a table written by hand, the counts of sets, the orders).
