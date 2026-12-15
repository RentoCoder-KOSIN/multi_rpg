const test = require("node:test");
const assert = require("node:assert/strict");
const { CURRENT_SAVE_VERSION, migrateSave } = require("../utils/saveSchema");

test("adds the current version to a legacy save without changing player progress", () => {
    const legacy = {
        stats: { level: 87, gold: 1200, inventory: [{ id: "old_sword", uid: "item-1" }] },
        quests: { first_boss: { status: "completed" } },
    };
    const result = migrateSave(legacy);

    assert.equal(result.ok, true);
    assert.equal(result.save.schemaVersion, CURRENT_SAVE_VERSION);
    assert.deepEqual(result.save.stats, legacy.stats);
    assert.deepEqual(result.save.quests, legacy.quests);
    assert.equal(legacy.schemaVersion, undefined, "migration must not mutate the caller's object");
});

test("preserves custom save fields and defaults missing quests", () => {
    const result = migrateSave({ schemaVersion: 1, stats: { customItems: { relic: { id: "relic" } } }, extension: { keep: true } });
    assert.equal(result.ok, true);
    assert.deepEqual(result.save.quests, {});
    assert.deepEqual(result.save.extension, { keep: true });
});

test("rejects malformed and future-version saves", () => {
    assert.equal(migrateSave(null).ok, false);
    assert.equal(migrateSave({ stats: [] }).ok, false);
    assert.equal(migrateSave({ schemaVersion: CURRENT_SAVE_VERSION + 1, stats: {} }).ok, false);
});
