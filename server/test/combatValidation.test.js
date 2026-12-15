const test = require("node:test");
const assert = require("node:assert/strict");
const { validateEnemyHit, sanitizeStatusDuration, MAX_PLAYER_ATTACK_RANGE } = require("../utils/combatValidation");

const base = {
    player: { x: 100, y: 100, hp: 100, map: "forest" },
    mapKey: "forest",
    enemy: { x: 200, y: 100, hp: 80, mapKey: "forest" },
    damage: 30,
};

test("accepts a valid in-range hit and caps overkill to remaining server HP", () => {
    assert.deepEqual(validateEnemyHit(base), { ok: true, damage: 30 });
    assert.deepEqual(validateEnemyHit({ ...base, damage: 200 }), { ok: true, damage: 80 });
});

test("rejects dead attackers, cross-map targets, out-of-range hits, and invalid damage", () => {
    assert.equal(validateEnemyHit({ ...base, player: { ...base.player, hp: 0 } }).reason, "player_down");
    assert.equal(validateEnemyHit({ ...base, mapKey: "abyss:other" }).reason, "invalid_target");
    assert.equal(validateEnemyHit({ ...base, enemy: { ...base.enemy, x: 100 + MAX_PLAYER_ATTACK_RANGE + 1 } }).reason, "out_of_range");
    assert.equal(validateEnemyHit({ ...base, damage: Infinity }).reason, "invalid_damage");
    assert.equal(validateEnemyHit({ ...base, damage: -1 }).reason, "invalid_damage");
});

test("clamps status duration and rejects malformed duration", () => {
    assert.equal(sanitizeStatusDuration(9000), 5000);
    assert.equal(sanitizeStatusDuration(1200), 1200);
    assert.equal(sanitizeStatusDuration("nope"), 0);
});
