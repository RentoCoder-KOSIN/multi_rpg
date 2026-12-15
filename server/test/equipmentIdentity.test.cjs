const test = require("node:test");
const assert = require("node:assert/strict");

test("migrates old gear entries to unique UIDs and preserves stackable items", async () => {
    const { migrateEquipmentIdentity } = await import("../../client/utils/equipmentIdentity.mjs");
    let seq = 0;
    const result = migrateEquipmentIdentity({
        inventory: ["iron_sword", { id: "iron_sword", count: 1 }, { id: "potion", count: 7 }],
        equipment: { weapon: "iron_sword" },
        items: { iron_sword: { type: "weapon" }, potion: { type: "consumable" } },
        uidFactory: label => `${label}_${++seq}`,
    });

    assert.notEqual(result.inventory[0].uid, result.inventory[1].uid);
    assert.equal(result.equipmentUid.weapon, result.inventory[0].uid);
    assert.equal(result.inventory[2].uid, undefined);
    assert.equal(result.inventory[2].count, 7);
});

test("copies legacy item or slot enhancement to the equipped UID without deleting old values", async () => {
    const { migrateEquipmentIdentity } = await import("../../client/utils/equipmentIdentity.mjs");
    const byItem = migrateEquipmentIdentity({
        inventory: [{ id: "sword", uid: "gear-a" }],
        equipment: { weapon: "sword" },
        itemEnhanceLevels: { sword: 8 },
        items: { sword: { type: "weapon" } },
    });
    assert.equal(byItem.itemEnhanceLevels["gear-a"], 8);
    assert.equal(byItem.itemEnhanceLevels.sword, 8);

    const bySlot = migrateEquipmentIdentity({
        inventory: [{ id: "armor", uid: "gear-b" }],
        equipment: { armor: "armor" },
        slotEnhanceLevels: { armor: 5 },
        items: { armor: { type: "armor" } },
    });
    assert.equal(bySlot.itemEnhanceLevels["gear-b"], 5);
});
