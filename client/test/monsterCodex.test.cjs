const test = require("node:test");
const assert = require("node:assert/strict");

test("monster discovery, kills, and observed drops persist without duplicate drop entries", async () => {
    const { loadEnemyStats, getAllEnemyStats } = await import("../data/enemyStats.js");
    const { recordMonsterEncounter } = await import("../systems/monsterCodex.js");
    global.fetch = async () => ({ ok: true, json: async () => ({
        slime: { displayName: "スライム", element: "water", level: 1 },
    }) });
    await loadEnemyStats();

    let saves = 0;
    const player = { isLocal: true, stats: {}, saveStats() { saves += 1; }, scene: {} };
    assert.equal(recordMonsterEncounter(player, "unknown_enemy"), false);
    assert.equal(recordMonsterEncounter(player, "slime"), true);
    assert.equal(recordMonsterEncounter(player, "slime"), false);
    assert.equal(recordMonsterEncounter(player, "slime", { defeated: true, drops: ["potion", "potion"] }), true);
    assert.deepEqual(player.stats.monsterCodex.slime, { seen: true, kills: 1, drops: ["potion"] });
    assert.equal(saves, 2);
    assert.ok(Object.hasOwn(getAllEnemyStats(), "slime"));
});
