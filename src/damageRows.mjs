// The rows of the results' damage table for one target (showDamageDone in main.js): each source's casts, misses and damage, with Echo's repeats and
// the damage Overkill carried over taken out of the ability that caused them and shown as rows of their own. The sums over the rows stay the ones of the record.
// hits: SimResult.attacks[source][target], { <ability>: { <damage or "miss">: count } }; talisman: SimResult.talismanHits[source][target],
// { <ability>: { echo: { <damage or "miss">: count }, overkill: damage } }, or undefined when nothing of the kind happened.
// Returns { <ability, "echo" or "overkill">: { casts, misses, damage } }. Overkill is no attack of its own: its casts stay 0.
const sum = (hits) => {
    const row = { casts: 0, misses: 0, damage: 0 };
    for (const [hit, count] of Object.entries(hits)) {
        row.casts += count;
        if (hit === 'miss') row.misses += count; else row.damage += Number(hit) * count;
    }
    return row;
};
const add = (to, row, sign = 1) => { for (const k of ['casts', 'misses', 'damage']) to[k] += sign * row[k]; };

export function damageRows(hits, talisman) {
    const rows = {};
    const own = (name) => (rows[name] ??= { casts: 0, misses: 0, damage: 0 });
    for (const [ability, counts] of Object.entries(hits)) {
        rows[ability] = sum(counts);
        const part = talisman?.[ability];
        if (!part) continue;
        const echo = sum(part.echo);
        if (echo.casts > 0) { add(rows[ability], echo, -1); add(own('echo'), echo); }
        if (part.overkill > 0) { rows[ability].damage -= part.overkill; own('overkill').damage += part.overkill; }
    }
    return rows;
}
