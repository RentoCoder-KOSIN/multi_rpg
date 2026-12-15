const test = require('node:test');
const assert = require('node:assert/strict');

test('equipment discovery is persistent and only records equipment categories', async () => {
    const { recordEquipmentDiscovery, getEquipmentDiscoveryCount } = await import('../systems/equipmentCodex.js');
    const stats = {};
    const items = {
        sword: { type: 'weapon' }, armor: { type: 'armor' }, charm: { type: 'accessory' }, potion: { type: 'consumable' },
    };
    assert.equal(recordEquipmentDiscovery(stats, 'sword', items), true);
    assert.equal(recordEquipmentDiscovery(stats, 'sword', items), false);
    assert.equal(recordEquipmentDiscovery(stats, 'potion', items), false);
    assert.equal(recordEquipmentDiscovery(stats, 'missing', items), false);
    assert.equal(getEquipmentDiscoveryCount(stats), 1);
    assert.ok(Number.isFinite(stats.equipmentCodex.sword.discoveredAt));
});
