const test = require('node:test');
const assert = require('node:assert/strict');
const { findNearbyBoss, BOSS_HUD_RANGE } = require('../utils/bossHudTarget.mjs');

test('hides map bosses outside encounter range and chooses the nearest active boss', () => {
    const player = { x: 100, y: 200 };
    const farBoss = { id: 'far', active: true, hp: 100, x: 1000, y: 200 };
    const nearBoss = { id: 'near', active: true, hp: 100, x: 200, y: 200 };
    assert.equal(findNearbyBoss([farBoss], player), null);
    assert.equal(findNearbyBoss([farBoss, nearBoss], player), nearBoss);
    assert.equal(findNearbyBoss([{ ...nearBoss, hp: 0 }], player), null);
    assert.equal(findNearbyBoss([nearBoss], null), null);
    assert.equal(BOSS_HUD_RANGE, 640);
});
