const test = require("node:test");
const assert = require("node:assert/strict");
const floors = require("../data/abyssFloors");

test("returns three distinct run-only boon choices and combines their server definitions", () => {
    const choices = floors.rollRunBoonChoices();
    assert.equal(choices.length, 3);
    assert.equal(new Set(choices.map(choice => choice.id)).size, 3);
    assert.ok(choices.every(choice => choice.description && choice.effects));

    const power = floors.getRunBoonBonuses([{ id: "abyss_power" }, { id: "abyss_focus" }, { id: "unknown" }]);
    assert.equal(power.attackMultiplier, 1.12);
    assert.equal(power.cooldownMultiplier, 0.92);
    assert.equal(power.damageReduction, 0);
    assert.equal(power.critChance, 0);
});
