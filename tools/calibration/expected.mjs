// The loot recorded kills are worth on average, by an engine's own drop code (its metrics(), which prices expectedDrops): the recorded side of the
// profit measure (profit.mjs) without drop luck. No drop arithmetic here: only the kills go in, under the multipliers the engine's players have.

// The multipliers a party's kills are made under in this engine: one run of the day's setup and fight, read once it is over.
// opts: runParty's (setups, tier, zone, comdrop, prices, seed). Returns the parts of a run's result the drop code reads, and the run's own uses of
// foods and drinks with its hours (consumablesUsed, hours).
export async function killRules(engine, { hours = 24, ...opts }) {
    let sim;
    await engine.runParty({ seed: 1, ...opts, checkpoints: [hours], onPlayers: (players, names, s) => { sim = s; } });
    const r = sim.simResult;
    for (const p of sim.players) r.setDropRateMultipliers(p);
    return structuredClone({
        dropRateMultiplier: r.dropRateMultiplier, rareFindMultiplier: r.rareFindMultiplier, combatDropQuantity: r.combatDropQuantity,
        killMultipliers: r.killMultipliers, debuffOnLevelGap: r.debuffOnLevelGap, numberOfPlayers: r.numberOfPlayers, difficultyTier: r.difficultyTier,
        consumablesUsed: r.consumablesUsed, hours: sim.simulationTime / engine.ONE_HOUR,
    });
}

// A run's result that holds these kills ({ monsterHrid: count }) in place of the run's own. A player's kills are shared among the multipliers of the
// run (a coffee up or down) as the run's kills of that monster were, or as all its kills were for a monster the run did not meet.
export function resultOfKills(rules, kills) {
    const killMultipliers = {};
    for (const [player, groups] of Object.entries(rules.killMultipliers)) {
        const total = (g) => Object.values(g.deaths).reduce((a, b) => a + b, 0), all = Object.values(groups).reduce((a, g) => a + total(g), 0);
        if (!all) continue; // no kill in the run: the drop code falls back to the player's current multipliers
        killMultipliers[player] = Object.fromEntries(Object.entries(groups).map(([key, g]) => [key, { ...g, deaths: Object.fromEntries(Object.entries(kills).map(([m, n]) => {
            const met = Object.values(groups).reduce((a, x) => a + (x.deaths[m] || 0), 0);
            return [m, n * (met ? (g.deaths[m] || 0) / met : total(g) / all)];
        })) }]));
    }
    const { consumablesUsed, hours, ...rest } = rules;
    return { ...rest, killMultipliers, deaths: { ...kills } };
}

// The mean value after tax of the loot of these kills, per player in the setups' order, at these prices (engine.loadPrices).
export function lootValueOfKills(engine, rules, kills, names, prices) {
    const day = 24 * engine.ONE_HOUR; // metrics() gives values a day: over one day they are the sums
    const m = engine.metrics({ ...resultOfKills(rules, kills), simulatedTime: day, lastEncounterFinishTime: day, encounters: 0, experienceGained: {}, consumablesUsed: {} }, names, prices);
    return names.map((name) => m.players[name].profitAfterTaxPerDay);
}
