// The seals ticked on the simulator page (Personal Buffs), as a What-if search carries them: { "<player name>": "seal_of_damage+seal_of_wisdom" }, only the players that
// have one, null when nobody has. One text per player, so the request, the runner's argument (--seals "<player>=<seals>,...") and the run key hold the same value.
// Seals are part of the party a search starts from, as MooPass is; they are no change it tries.

const SEAL = /^seal_of_[a-z_]+$/;
// slots: [{ id: "1", name }], the players in the simulation; hridsOf("player1"): the seal items ticked for that player (simSetup.js personalBuffHrids).
export function sealsOf(slots, hridsOf) {
    const out = Object.fromEntries(slots.map((s) => [s.name, hridsOf('player' + s.id).map((h) => h.split('/').pop()).join('+')]).filter(([, seals]) => seals));
    return Object.keys(out).length ? out : null;
}
// The runner's argument read back; null when there is none. An unknown player or something that is no seal is refused, so a search never runs without a seal it was asked for.
export function parseSeals(text, names) {
    if (typeof text !== 'string' || !text) return null;
    return Object.fromEntries(text.split(',').map((entry) => {
        const at = entry.lastIndexOf('='), name = entry.slice(0, at), seals = entry.slice(at + 1);
        if (at < 1 || !names.includes(name) || !seals.split('+').every((s) => SEAL.test(s))) throw new Error('--seals: ' + entry + ' is not "<player>=<seal>+<seal>"');
        return [name, seals];
    }));
}
export const sealHrids = (seals, name) => (seals?.[name] ? seals[name].split('+').map((s) => '/items/' + s) : []);
